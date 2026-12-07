const pool = require('../config/db');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const {
  dateOnly,
  dateTime,
  todayWib,
  isValidDateOnly,
} = require('../utils/datetime');
const { parseId, requireText, requireEnum } = require('../utils/validate');
const { parsePesertaIds, toJsonPeserta, normalizeIds } = require('../utils/peserta');

const SHIFTS = ['shift_1', 'shift_2'];
const STATUSES = ['terjadwal', 'selesai', 'dibatalkan'];
const SHIFT_LABELS = {
  shift_1: 'Shift 1 (21.00–24.00)',
  shift_2: 'Shift 2 (00.00–03.00)',
};

function serialize(row, peserta = []) {
  return {
    id: row.id,
    tanggal: dateOnly(row.tanggal),
    shift: row.shift,
    shiftLabel: SHIFT_LABELS[row.shift] || row.shift,
    pos: row.pos,
    status: row.status,
    createdBy: row.created_by,
    createdByName: row.created_by_nama || null,
    peserta,
    createdAt: dateTime(row.created_at),
    updatedAt: dateTime(row.updated_at),
  };
}

/**
 * Mengambil detail peserta untuk sekumpulan baris jadwal.
 * Peserta disimpan sebagai array ID pada kolom JSON `peserta_ids`.
 */
async function fetchPesertaMap(db, rows) {
  const map = new Map();
  const allIds = new Set();

  for (const row of rows) {
    for (const userId of parsePesertaIds(row.peserta_ids)) allIds.add(userId);
  }
  if (allIds.size === 0) return map;

  const [users] = await db.query(
    `SELECT id, nama, username, no_hp
       FROM users
      WHERE id IN (?)
      ORDER BY nama ASC`,
    [[...allIds]]
  );
  const userMap = new Map(users.map((user) => [Number(user.id), user]));

  for (const row of rows) {
    const peserta = parsePesertaIds(row.peserta_ids)
      .map((userId) => userMap.get(userId))
      .filter(Boolean)
      .map((user) => ({
        userId: user.id,
        nama: user.nama,
        username: user.username,
        noHp: user.no_hp,
      }))
      .sort((a, b) => a.nama.localeCompare(b.nama));
    map.set(row.id, peserta);
  }

  return map;
}

/**
 * Validasi daftar peserta: minimal satu warga aktif dan tidak bentrok
 * dengan jadwal lain pada tanggal + shift yang sama.
 */
async function validatePeserta(connection, rawIds, tanggal, shift, excludeJadwalId = null) {
  const ids = normalizeIds(Array.isArray(rawIds) ? rawIds : []);

  if (ids.length === 0) {
    throw new HttpError(400, 'Minimal satu warga harus ditugaskan pada jadwal.');
  }

  const [users] = await connection.query(
    `SELECT id, nama FROM users
      WHERE id IN (?) AND role = 'warga' AND is_active = 1`,
    [ids]
  );
  if (users.length !== ids.length) {
    throw new HttpError(
      400,
      'Salah satu warga tidak ditemukan, bukan warga, atau sudah dinonaktifkan.'
    );
  }

  const [rows] = await connection.execute(
    `SELECT id, peserta_ids
       FROM jadwal_ronda
      WHERE tanggal = ? AND shift = ?`,
    [tanggal, shift]
  );

  const bentrok = new Set();
  for (const row of rows) {
    if (excludeJadwalId && Number(row.id) === Number(excludeJadwalId)) continue;
    const pesertaIds = parsePesertaIds(row.peserta_ids);
    for (const userId of ids) {
      if (pesertaIds.includes(userId)) bentrok.add(userId);
    }
  }

  if (bentrok.size > 0) {
    const names = users
      .filter((user) => bentrok.has(Number(user.id)))
      .map((user) => user.nama)
      .join(', ');
    throw new HttpError(
      409,
      `Warga ${names} sudah bertugas pada tanggal dan shift yang sama.`
    );
  }

  return ids;
}

const list = asyncHandler(async (req, res) => {
  const conditions = [];
  const params = [];

  if (req.query.tanggal) {
    if (!isValidDateOnly(req.query.tanggal)) {
      throw new HttpError(400, 'Format tanggal harus YYYY-MM-DD.');
    }
    conditions.push('j.tanggal = ?');
    params.push(req.query.tanggal);
  }

  if (req.query.shift) {
    requireEnum(req.query.shift, SHIFTS, 'Shift');
    conditions.push('j.shift = ?');
    params.push(req.query.shift);
  }

  if (req.query.status) {
    requireEnum(req.query.status, STATUSES, 'Status');
    conditions.push('j.status = ?');
    params.push(req.query.status);
  }

  let sql = `SELECT j.*, c.nama AS created_by_nama
               FROM jadwal_ronda j
               JOIN users c ON c.id = j.created_by`;
  if (conditions.length > 0) sql += ` WHERE ${conditions.join(' AND ')}`;
  sql += ' ORDER BY j.tanggal DESC, j.shift ASC';

  const [rows] = await pool.execute(sql, params);
  const pesertaMap = await fetchPesertaMap(pool, rows);
  let data = rows.map((row) => serialize(row, pesertaMap.get(row.id) || []));

  const search = String(req.query.search || '').trim().toLowerCase();
  if (search) {
    data = data.filter((row) => {
      const haystack = [
        row.pos,
        row.tanggal,
        row.shift,
        ...row.peserta.map((peserta) => `${peserta.nama} ${peserta.username}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(search);
    });
  }

  return res.json({ status: 'ok', data });
});

const listOwn = asyncHandler(async (req, res) => {
  const userId = Number(req.user.sub);
  const [rows] = await pool.execute(
    `SELECT j.*, c.nama AS created_by_nama
       FROM jadwal_ronda j
       JOIN users c ON c.id = j.created_by
      ORDER BY j.tanggal DESC, j.shift ASC`
  );

  const ownRows = rows.filter((row) =>
    parsePesertaIds(row.peserta_ids).includes(userId)
  );
  const pesertaMap = await fetchPesertaMap(pool, ownRows);

  return res.json({
    status: 'ok',
    data: ownRows.map((row) => serialize(row, pesertaMap.get(row.id) || [])),
  });
});

const detail = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID jadwal');
  const [rows] = await pool.execute(
    `SELECT j.*, c.nama AS created_by_nama
       FROM jadwal_ronda j
       JOIN users c ON c.id = j.created_by
      WHERE j.id = ? LIMIT 1`,
    [id]
  );
  const row = rows[0];
  if (!row) throw new HttpError(404, 'Jadwal ronda tidak ditemukan.');

  if (req.user.role === 'warga') {
    const pesertaIds = parsePesertaIds(row.peserta_ids);
    if (!pesertaIds.includes(Number(req.user.sub))) {
      throw new HttpError(403, 'Anda tidak berhak melihat jadwal ini.');
    }
  }

  const pesertaMap = await fetchPesertaMap(pool, [row]);
  return res.json({
    status: 'ok',
    data: serialize(row, pesertaMap.get(id) || []),
  });
});

const create = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const tanggal = requireText(body.tanggal, 'Tanggal');
  if (!isValidDateOnly(tanggal)) {
    throw new HttpError(400, 'Format tanggal harus YYYY-MM-DD.');
  }
  if (tanggal < todayWib()) {
    throw new HttpError(400, 'Tanggal jadwal tidak boleh sebelum hari ini.');
  }

  const shift = requireEnum(body.shift, SHIFTS, 'Shift');
  const pos = requireText(body.pos, 'Pos ronda', { max: 100 });
  const status = body.status
    ? requireEnum(body.status, STATUSES, 'Status')
    : 'terjadwal';

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const ids = await validatePeserta(
      connection,
      body.peserta ?? body.pesertaIds,
      tanggal,
      shift
    );

    const [result] = await connection.execute(
      `INSERT INTO jadwal_ronda (tanggal, shift, pos, peserta_ids, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [tanggal, shift, pos, toJsonPeserta(ids), status, req.user.sub]
    );
    const jadwalId = result.insertId;

    await connection.commit();

    const [rows] = await pool.execute(
      `SELECT j.*, c.nama AS created_by_nama
         FROM jadwal_ronda j JOIN users c ON c.id = j.created_by
        WHERE j.id = ?`,
      [jadwalId]
    );
    const pesertaMap = await fetchPesertaMap(pool, rows);

    return res.status(201).json({
      status: 'ok',
      message: 'Jadwal ronda berhasil dibuat.',
      data: serialize(rows[0], pesertaMap.get(jadwalId) || []),
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

const update = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID jadwal');
  const body = req.body || {};

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      'SELECT * FROM jadwal_ronda WHERE id = ? FOR UPDATE',
      [id]
    );
    const existing = rows[0];
    if (!existing) throw new HttpError(404, 'Jadwal ronda tidak ditemukan.');

    const oldTanggal = dateOnly(existing.tanggal);
    const tanggal =
      body.tanggal === undefined
        ? oldTanggal
        : requireText(body.tanggal, 'Tanggal');
    if (!isValidDateOnly(tanggal)) {
      throw new HttpError(400, 'Format tanggal harus YYYY-MM-DD.');
    }
    // Tanggal baru tidak boleh lampau; tanggal lama tetap boleh diubah
    // status/posnya meskipun jadwal sudah lewat.
    if (tanggal !== oldTanggal && tanggal < todayWib()) {
      throw new HttpError(400, 'Tanggal jadwal tidak boleh sebelum hari ini.');
    }

    const shift =
      body.shift === undefined
        ? existing.shift
        : requireEnum(body.shift, SHIFTS, 'Shift');
    const pos =
      body.pos === undefined
        ? existing.pos
        : requireText(body.pos, 'Pos ronda', { max: 100 });
    const status =
      body.status === undefined
        ? existing.status
        : requireEnum(body.status, STATUSES, 'Status');

    const existingIds = parsePesertaIds(existing.peserta_ids);
    let ids = null;
    if (body.peserta !== undefined || body.pesertaIds !== undefined) {
      ids = await validatePeserta(
        connection,
        body.peserta ?? body.pesertaIds,
        tanggal,
        shift,
        id
      );
    } else if (tanggal !== oldTanggal || shift !== existing.shift) {
      ids = await validatePeserta(
        connection,
        existingIds,
        tanggal,
        shift,
        id
      );
    }

    if (ids !== null) {
      const removed = existingIds.filter((userId) => !ids.includes(userId));
      if (removed.length > 0) {
        await connection.query(
          'DELETE FROM kehadiran WHERE jadwal_id = ? AND user_id IN (?)',
          [id, removed]
        );
      }
      await connection.execute(
        `UPDATE jadwal_ronda
            SET tanggal = ?, shift = ?, pos = ?, status = ?, peserta_ids = ?
          WHERE id = ?`,
        [tanggal, shift, pos, status, toJsonPeserta(ids), id]
      );
    } else {
      await connection.execute(
        `UPDATE jadwal_ronda
            SET tanggal = ?, shift = ?, pos = ?, status = ?
          WHERE id = ?`,
        [tanggal, shift, pos, status, id]
      );
    }

    await connection.commit();

    const [updated] = await pool.execute(
      `SELECT j.*, c.nama AS created_by_nama
         FROM jadwal_ronda j JOIN users c ON c.id = j.created_by
        WHERE j.id = ?`,
      [id]
    );
    const pesertaMap = await fetchPesertaMap(pool, updated);

    return res.json({
      status: 'ok',
      message: 'Jadwal ronda berhasil diperbarui.',
      data: serialize(updated[0], pesertaMap.get(id) || []),
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

const remove = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID jadwal');

  const [rows] = await pool.execute(
    'SELECT id FROM jadwal_ronda WHERE id = ? LIMIT 1',
    [id]
  );
  if (!rows[0]) throw new HttpError(404, 'Jadwal ronda tidak ditemukan.');

  await pool.execute('DELETE FROM jadwal_ronda WHERE id = ?', [id]);
  return res.json({
    status: 'ok',
    message: 'Jadwal ronda beserta kehadiran dan tukar giliran terkait berhasil dihapus.',
  });
});

module.exports = { list, listOwn, detail, create, update, remove };
