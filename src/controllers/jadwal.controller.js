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

async function fetchPesertaMap(db, jadwalIds) {
  const map = new Map();
  if (!jadwalIds.length) return map;

  const [rows] = await db.query(
    `SELECT jp.jadwal_id, jp.user_id, u.nama, u.username, u.no_hp
       FROM jadwal_peserta jp
       JOIN users u ON u.id = jp.user_id
      WHERE jp.jadwal_id IN (?)
      ORDER BY u.nama ASC`,
    [jadwalIds]
  );

  for (const row of rows) {
    if (!map.has(row.jadwal_id)) map.set(row.jadwal_id, []);
    map.get(row.jadwal_id).push({
      userId: row.user_id,
      nama: row.nama,
      username: row.username,
      noHp: row.no_hp,
    });
  }
  return map;
}

async function validatePeserta(connection, rawIds, tanggal, shift, excludeJadwalId = null) {
  const ids = [
    ...new Set(
      (Array.isArray(rawIds) ? rawIds : [])
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0)
    ),
  ];

  if (ids.length === 0) {
    throw new HttpError(400, 'Minimal satu warga harus ditugaskan pada jadwal.');
  }

  const [users] = await connection.query(
    `SELECT id FROM users
      WHERE id IN (?) AND role = 'warga' AND is_active = 1`,
    [ids]
  );
  if (users.length !== ids.length) {
    throw new HttpError(
      400,
      'Salah satu warga tidak ditemukan, bukan warga, atau sudah dinonaktifkan.'
    );
  }

  const params = [ids, tanggal, shift];
  let sql = `SELECT u.nama
               FROM jadwal_peserta jp
               JOIN users u ON u.id = jp.user_id
              WHERE jp.user_id IN (?) AND jp.tanggal = ? AND jp.shift = ?`;
  if (excludeJadwalId) {
    sql += ' AND jp.jadwal_id <> ?';
    params.push(excludeJadwalId);
  }
  const [conflicts] = await connection.query(sql, params);

  if (conflicts.length > 0) {
    const names = [...new Set(conflicts.map((row) => row.nama))].join(', ');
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

  const search = String(req.query.search || '').trim();
  if (search) {
    conditions.push(
      `(j.pos LIKE ? OR p.nama LIKE ? OR p.username LIKE ? OR DATE_FORMAT(j.tanggal, '%Y-%m-%d') LIKE ?)`
    );
    const keyword = `%${search}%`;
    params.push(keyword, keyword, keyword, keyword);
  }

  let sql = `SELECT DISTINCT j.*, c.nama AS created_by_nama
               FROM jadwal_ronda j
               JOIN users c ON c.id = j.created_by
               LEFT JOIN jadwal_peserta jp ON jp.jadwal_id = j.id
               LEFT JOIN users p ON p.id = jp.user_id`;
  if (conditions.length > 0) sql += ` WHERE ${conditions.join(' AND ')}`;
  sql += ' ORDER BY j.tanggal DESC, j.shift ASC';

  const [rows] = await pool.execute(sql, params);
  const pesertaMap = await fetchPesertaMap(pool, rows.map((row) => row.id));

  return res.json({
    status: 'ok',
    data: rows.map((row) => serialize(row, pesertaMap.get(row.id) || [])),
  });
});

const listOwn = asyncHandler(async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT DISTINCT j.*, c.nama AS created_by_nama
       FROM jadwal_ronda j
       JOIN jadwal_peserta jp ON jp.jadwal_id = j.id
       JOIN users c ON c.id = j.created_by
      WHERE jp.user_id = ?
      ORDER BY j.tanggal DESC, j.shift ASC`,
    [req.user.sub]
  );
  const pesertaMap = await fetchPesertaMap(pool, rows.map((row) => row.id));

  return res.json({
    status: 'ok',
    data: rows.map((row) => serialize(row, pesertaMap.get(row.id) || [])),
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
    const [participant] = await pool.execute(
      'SELECT 1 FROM jadwal_peserta WHERE jadwal_id = ? AND user_id = ? LIMIT 1',
      [id, req.user.sub]
    );
    if (participant.length === 0) {
      throw new HttpError(403, 'Anda tidak berhak melihat jadwal ini.');
    }
  }

  const pesertaMap = await fetchPesertaMap(pool, [id]);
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
      `INSERT INTO jadwal_ronda (tanggal, shift, pos, status, created_by)
       VALUES (?, ?, ?, ?, ?)`,
      [tanggal, shift, pos, status, req.user.sub]
    );
    const jadwalId = result.insertId;

    const values = ids.map((userId) => [jadwalId, userId, tanggal, shift]);
    await connection.query(
      `INSERT INTO jadwal_peserta (jadwal_id, user_id, tanggal, shift)
       VALUES ?`,
      [values]
    );

    await connection.commit();

    const [rows] = await pool.execute(
      `SELECT j.*, c.nama AS created_by_nama
         FROM jadwal_ronda j JOIN users c ON c.id = j.created_by
        WHERE j.id = ?`,
      [jadwalId]
    );
    const pesertaMap = await fetchPesertaMap(pool, [jadwalId]);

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
      const [participants] = await connection.query(
        'SELECT user_id FROM jadwal_peserta WHERE jadwal_id = ?',
        [id]
      );
      ids = await validatePeserta(
        connection,
        participants.map((row) => row.user_id),
        tanggal,
        shift,
        id
      );
    }

    await connection.execute(
      `UPDATE jadwal_ronda SET tanggal = ?, shift = ?, pos = ?, status = ?
        WHERE id = ?`,
      [tanggal, shift, pos, status, id]
    );

    if (ids !== null) {
      const [existingRows] = await connection.query(
        'SELECT user_id FROM jadwal_peserta WHERE jadwal_id = ?',
        [id]
      );
      const existingIds = existingRows.map((row) => row.user_id);
      const removed = existingIds.filter((userId) => !ids.includes(userId));
      const added = ids.filter((userId) => !existingIds.includes(userId));

      if (removed.length > 0) {
        await connection.query(
          'DELETE FROM kehadiran WHERE jadwal_id = ? AND user_id IN (?)',
          [id, removed]
        );
        await connection.query(
          'DELETE FROM jadwal_peserta WHERE jadwal_id = ? AND user_id IN (?)',
          [id, removed]
        );
      }

      if (added.length > 0) {
        const values = added.map((userId) => [id, userId, tanggal, shift]);
        await connection.query(
          `INSERT INTO jadwal_peserta (jadwal_id, user_id, tanggal, shift)
           VALUES ?`,
          [values]
        );
      }
    }

    await connection.query(
      'UPDATE jadwal_peserta SET tanggal = ?, shift = ? WHERE jadwal_id = ?',
      [tanggal, shift, id]
    );

    await connection.commit();

    const [updated] = await pool.execute(
      `SELECT j.*, c.nama AS created_by_nama
         FROM jadwal_ronda j JOIN users c ON c.id = j.created_by
        WHERE j.id = ?`,
      [id]
    );
    const pesertaMap = await fetchPesertaMap(pool, [id]);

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
