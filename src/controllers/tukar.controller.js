const pool = require('../config/db');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { dateOnly, dateTime, todayWib, isValidPeriod } = require('../utils/datetime');
const { parseId, requireText, requireEnum } = require('../utils/validate');
const { parsePesertaIds, toJsonPeserta } = require('../utils/peserta');
const { TUKAR_STATUSES: STATUSES } = require('../config/constants');

function serialize(row) {
  return {
    id: row.id_tukar,
    jadwalId: row.id_jadwal,
    pengajuId: row.id_pengaju,
    penggantiId: row.id_pengganti,
    alasan: row.alasan,
    status: row.status_pengajuan,
    jadwal: row.tanggal
      ? {
          id: row.id_jadwal,
          tanggal: dateOnly(row.tanggal),
          shift: row.shift,
          pos: row.pos,
          status: row.jadwal_status,
        }
      : null,
    pengaju: row.pengaju_nama
      ? { id: row.id_pengaju, nama: row.pengaju_nama, username: row.pengaju_username }
      : null,
    pengganti: row.pengganti_nama
      ? {
          id: row.id_pengganti,
          nama: row.pengganti_nama,
          username: row.pengganti_username,
        }
      : null,
    createdAt: dateTime(row.created_at),
    updatedAt: dateTime(row.updated_at),
  };
}

const BASE_SELECT = `SELECT t.*, j.tanggal, j.shift, j.pos, j.status AS jadwal_status,
                            p.nama AS pengaju_nama, p.username AS pengaju_username,
                            g.nama AS pengganti_nama, g.username AS pengganti_username
                       FROM tukar_giliran t
                       JOIN jadwal_ronda j ON j.id_jadwal = t.id_jadwal
                       JOIN users p ON p.id_user = t.id_pengaju
                       JOIN users g ON g.id_user = t.id_pengganti`;

async function getRow(connection, id) {
  const [rows] = await connection.execute(
    `${BASE_SELECT} WHERE t.id_tukar = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function getJadwal(connection, jadwalId, forUpdate = false) {
  const [rows] = await connection.execute(
    `SELECT id_jadwal, tanggal, shift, pos, status, peserta_ids
       FROM jadwal_ronda WHERE id_jadwal = ? LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [jadwalId]
  );
  return rows[0] || null;
}

/**
 * Validasi aturan FR-TKG-09. Mengembalikan baris jadwal.
 * Dipakai saat membuat maupun memperbarui pengajuan.
 */
async function validatePengajuan(
  connection,
  { jadwalId, pengajuId, penggantiId, alasan, excludeId = null }
) {
  const jadwal = await getJadwal(connection, jadwalId);
  if (!jadwal) throw new HttpError(404, 'Jadwal ronda tidak ditemukan.');

  const tanggal = dateOnly(jadwal.tanggal);
  if (tanggal < todayWib()) {
    throw new HttpError(
      400,
      'Jadwal ronda sudah terlewati sehingga tidak dapat ditukar.'
    );
  }
  if (jadwal.status !== 'terjadwal') {
    throw new HttpError(
      400,
      'Hanya jadwal berstatus terjadwal yang dapat ditukar.'
    );
  }

  const pesertaIds = parsePesertaIds(jadwal.peserta_ids);
  if (!pesertaIds.includes(Number(pengajuId))) {
    throw new HttpError(
      403,
      'Jadwal ini bukan tanggung jawab Anda sehingga tidak dapat ditukar.'
    );
  }

  if (Number(penggantiId) === Number(pengajuId)) {
    throw new HttpError(400, 'Calon pengganti harus warga lain, bukan diri sendiri.');
  }

  const [penggantiRows] = await connection.execute(
    `SELECT id_user, nama, role, aktif
       FROM users WHERE id_user = ? LIMIT 1`,
    [penggantiId]
  );
  const pengganti = penggantiRows[0];
  if (!pengganti) throw new HttpError(404, 'Calon pengganti tidak ditemukan.');
  if (pengganti.role !== 'warga' || Number(pengganti.aktif) !== 1) {
    throw new HttpError(400, 'Calon pengganti bukan warga aktif.');
  }

  const [conflictRows] = await connection.execute(
    `SELECT id_jadwal, peserta_ids FROM jadwal_ronda
      WHERE tanggal = ? AND shift = ?`,
    [tanggal, jadwal.shift]
  );
  const conflict = conflictRows.some((row) =>
    parsePesertaIds(row.peserta_ids).includes(Number(penggantiId))
  );
  if (conflict) {
    throw new HttpError(
      409,
      'Calon pengganti sudah memiliki jadwal ronda pada tanggal dan shift yang sama.'
    );
  }

  const pendingSql = excludeId
    ? `SELECT id_tukar FROM tukar_giliran
        WHERE id_jadwal = ? AND id_pengaju = ? AND status_pengajuan = 'menunggu' AND id_tukar <> ?`
    : `SELECT id_tukar FROM tukar_giliran
        WHERE id_jadwal = ? AND id_pengaju = ? AND status_pengajuan = 'menunggu'`;
  const [pending] = await connection.execute(
    pendingSql,
    excludeId ? [jadwalId, pengajuId, excludeId] : [jadwalId, pengajuId]
  );
  if (pending.length > 0) {
    throw new HttpError(
      409,
      'Sudah ada pengajuan tukar giliran yang menunggu persetujuan untuk jadwal ini.'
    );
  }

  const alasanText = requireText(alasan, 'Alasan pertukaran', { max: 500 });
  return { jadwal, tanggal, alasan: alasanText };
}

const list = asyncHandler(async (req, res) => {
  const conditions = [];
  const params = [];

  if (req.user.role === 'warga') {
    const peran = String(req.query.peran || '').trim();
    if (peran === 'diajukan') {
      conditions.push('t.id_pengaju = ?');
      params.push(req.user.sub);
    } else if (peran === 'diterima') {
      conditions.push('t.id_pengganti = ?');
      params.push(req.user.sub);
    } else {
      conditions.push('(t.id_pengaju = ? OR t.id_pengganti = ?)');
      params.push(req.user.sub, req.user.sub);
    }
  }

  if (req.query.status) {
    conditions.push('t.status_pengajuan = ?');
    params.push(requireEnum(req.query.status, STATUSES, 'Status pengajuan'));
  }

  if (req.query.jadwalId !== undefined) {
    conditions.push('t.id_jadwal = ?');
    params.push(parseId(req.query.jadwalId, 'ID jadwal'));
  }

  if (req.query.periode) {
    if (!isValidPeriod(req.query.periode)) {
      throw new HttpError(400, 'Format periode harus YYYY-MM.');
    }
    conditions.push('j.tanggal >= ? AND j.tanggal < DATE_ADD(?, INTERVAL 1 MONTH)');
    params.push(`${req.query.periode}-01`, `${req.query.periode}-01`);
  }

  const search = String(req.query.search || '').trim();
  if (search) {
    conditions.push(
      `(p.nama LIKE ? OR g.nama LIKE ? OR t.status_pengajuan LIKE ?
        OR DATE_FORMAT(j.tanggal, '%Y-%m-%d') LIKE ?)`
    );
    const keyword = `%${search}%`;
    params.push(keyword, keyword, keyword, keyword);
  }

  let sql = BASE_SELECT;
  if (conditions.length > 0) sql += ` WHERE ${conditions.join(' AND ')}`;
  sql += ' ORDER BY t.created_at DESC';

  const [rows] = await pool.execute(sql, params);
  return res.json({ status: 'ok', data: rows.map(serialize) });
});

const detail = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID pengajuan');
  const row = await getRow(pool, id);
  if (!row) throw new HttpError(404, 'Pengajuan tukar giliran tidak ditemukan.');

  if (
    req.user.role !== 'ketua_rt' &&
    Number(row.id_pengaju) !== Number(req.user.sub) &&
    Number(row.id_pengganti) !== Number(req.user.sub)
  ) {
    throw new HttpError(403, 'Anda tidak berhak melihat pengajuan ini.');
  }

  return res.json({ status: 'ok', data: serialize(row) });
});

/**
 * GET /api/tukar-giliran/kandidat/:jadwalId
 * Daftar warga yang dapat menjadi calon pengganti untuk sebuah jadwal.
 */
const kandidat = asyncHandler(async (req, res) => {
  const jadwalId = parseId(req.params.jadwalId, 'ID jadwal');

  const jadwal = await getJadwal(pool, jadwalId);
  if (!jadwal) throw new HttpError(404, 'Jadwal ronda tidak ditemukan.');

  if (req.user.role === 'warga') {
    const pesertaIds = parsePesertaIds(jadwal.peserta_ids);
    if (!pesertaIds.includes(Number(req.user.sub))) {
      throw new HttpError(403, 'Jadwal ini bukan tanggung jawab Anda.');
    }
  }

  const tanggal = dateOnly(jadwal.tanggal);

  const [wargaRows] = await pool.execute(
    `SELECT u.id_user, u.nama, u.username, u.no_hp
       FROM users u
      WHERE u.role = 'warga'
        AND u.aktif = 1
        AND u.id_user <> ?
      ORDER BY u.nama ASC`,
    [req.user.sub]
  );

  const [sehariRows] = await pool.execute(
    `SELECT peserta_ids FROM jadwal_ronda
      WHERE tanggal = ? AND shift = ?`,
    [tanggal, jadwal.shift]
  );
  const occupied = new Set();
  for (const row of sehariRows) {
    for (const userId of parsePesertaIds(row.peserta_ids)) occupied.add(userId);
  }

  const rows = wargaRows
    .filter((user) => !occupied.has(Number(user.id_user)))
    .map((user) => ({
      id: user.id_user,
      nama: user.nama,
      username: user.username,
      noHp: user.no_hp,
    }));

  return res.json({
    status: 'ok',
    data: {
      jadwal: {
        id: jadwal.id_jadwal,
        tanggal,
        shift: jadwal.shift,
      },
      kandidat: rows,
    },
  });
});

const create = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const jadwalId = parseId(body.jadwalId ?? body.id_jadwal, 'ID jadwal');
  const penggantiId = parseId(
    body.penggantiId ?? body.id_pengganti,
    'ID calon pengganti'
  );

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const { alasan } = await validatePengajuan(connection, {
      jadwalId,
      pengajuId: req.user.sub,
      penggantiId,
      alasan: body.alasan,
    });

    const [result] = await connection.execute(
      `INSERT INTO tukar_giliran (id_jadwal, id_pengaju, id_pengganti, alasan, status_pengajuan)
       VALUES (?, ?, ?, ?, 'menunggu')`,
      [jadwalId, req.user.sub, penggantiId, alasan]
    );

    await connection.commit();
    const row = await getRow(pool, result.insertId);

    return res.status(201).json({
      status: 'ok',
      message: 'Pengajuan tukar giliran berhasil dikirim dan menunggu persetujuan.',
      data: serialize(row),
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

const update = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID pengajuan');
  const body = req.body || {};

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      'SELECT * FROM tukar_giliran WHERE id_tukar = ? FOR UPDATE',
      [id]
    );
    const existing = rows[0];
    if (!existing) throw new HttpError(404, 'Pengajuan tukar giliran tidak ditemukan.');

    if (Number(existing.id_pengaju) !== Number(req.user.sub)) {
      throw new HttpError(403, 'Hanya pengaju yang dapat mengubah pengajuan ini.');
    }
    if (existing.status_pengajuan !== 'menunggu') {
      throw new HttpError(
        409,
        'Pengajuan yang sudah diputuskan tidak dapat diubah.'
      );
    }

    const penggantiId =
      body.penggantiId === undefined && body.id_pengganti === undefined
        ? existing.id_pengganti
        : parseId(body.penggantiId ?? body.id_pengganti, 'ID calon pengganti');
    const alasan =
      body.alasan === undefined ? existing.alasan : body.alasan;

    const validated = await validatePengajuan(connection, {
      jadwalId: existing.id_jadwal,
      pengajuId: existing.id_pengaju,
      penggantiId,
      alasan,
      excludeId: id,
    });

    await connection.execute(
      `UPDATE tukar_giliran
          SET id_pengganti = ?, alasan = ?
        WHERE id_tukar = ?`,
      [penggantiId, validated.alasan, id]
    );

    await connection.commit();
    const row = await getRow(pool, id);

    return res.json({
      status: 'ok',
      message: 'Pengajuan tukar giliran berhasil diperbarui.',
      data: serialize(row),
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

const remove = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID pengajuan');

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      'SELECT * FROM tukar_giliran WHERE id_tukar = ? FOR UPDATE',
      [id]
    );
    const existing = rows[0];
    if (!existing) throw new HttpError(404, 'Pengajuan tukar giliran tidak ditemukan.');

    if (Number(existing.id_pengaju) !== Number(req.user.sub)) {
      throw new HttpError(
        403,
        'Hanya pengaju yang dapat membatalkan pengajuan ini.'
      );
    }
    if (existing.status_pengajuan !== 'menunggu') {
      throw new HttpError(
        409,
        'Pengajuan yang sudah diputuskan tidak dapat dibatalkan.'
      );
    }

    await connection.execute('DELETE FROM tukar_giliran WHERE id_tukar = ?', [id]);
    await connection.commit();

    return res.json({
      status: 'ok',
      message: 'Pengajuan tukar giliran berhasil dibatalkan.',
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

const setujui = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID pengajuan');

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      'SELECT * FROM tukar_giliran WHERE id_tukar = ? FOR UPDATE',
      [id]
    );
    const pengajuan = rows[0];
    if (!pengajuan) throw new HttpError(404, 'Pengajuan tukar giliran tidak ditemukan.');

    if (Number(pengajuan.id_pengganti) !== Number(req.user.sub)) {
      throw new HttpError(
        403,
        'Hanya calon pengganti yang dapat menyetujui pengajuan ini.'
      );
    }
    if (pengajuan.status_pengajuan !== 'menunggu') {
      throw new HttpError(409, 'Pengajuan ini sudah diputuskan sebelumnya.');
    }

    const jadwal = await getJadwal(connection, pengajuan.id_jadwal, true);
    if (!jadwal) throw new HttpError(404, 'Jadwal ronda tidak ditemukan.');

    const tanggal = dateOnly(jadwal.tanggal);
    if (tanggal < todayWib()) {
      throw new HttpError(409, 'Jadwal ronda sudah terlewati.');
    }
    if (jadwal.status !== 'terjadwal') {
      throw new HttpError(409, 'Jadwal ronda tidak lagi berstatus terjadwal.');
    }

    const pesertaIds = parsePesertaIds(jadwal.peserta_ids);
    const pengajuId = Number(pengajuan.id_pengaju);
    const penggantiId = Number(pengajuan.id_pengganti);

    if (!pesertaIds.includes(pengajuId)) {
      throw new HttpError(
        409,
        'Pengaju sudah tidak tercatat pada jadwal ini sehingga pengajuan tidak dapat diproses.'
      );
    }
    if (pesertaIds.includes(penggantiId)) {
      throw new HttpError(409, 'Anda sudah tercatat sebagai peserta pada jadwal ini.');
    }

    const [conflictRows] = await connection.execute(
      `SELECT id_jadwal, peserta_ids FROM jadwal_ronda
        WHERE tanggal = ? AND shift = ? AND id_jadwal <> ?`,
      [tanggal, jadwal.shift, jadwal.id_jadwal]
    );
    const conflict = conflictRows.some((row) =>
      parsePesertaIds(row.peserta_ids).includes(penggantiId)
    );
    if (conflict) {
      throw new HttpError(
        409,
        'Anda sudah memiliki jadwal ronda pada tanggal dan shift yang sama.'
      );
    }

    // Ganti peserta pengaju dengan pengganti.
    const updatedIds = pesertaIds.map((userId) =>
      userId === pengajuId ? penggantiId : userId
    );
    await connection.execute(
      'UPDATE jadwal_ronda SET peserta_ids = ? WHERE id_jadwal = ?',
      [toJsonPeserta(updatedIds), jadwal.id_jadwal]
    );

    // Sesuaikan data kehadiran terkait.
    const [attendancePengganti] = await connection.execute(
      'SELECT id_kehadiran FROM kehadiran WHERE id_jadwal = ? AND id_user = ? LIMIT 1',
      [jadwal.id_jadwal, penggantiId]
    );
    if (attendancePengganti.length > 0) {
      await connection.execute(
        'DELETE FROM kehadiran WHERE id_jadwal = ? AND id_user = ?',
        [jadwal.id_jadwal, pengajuId]
      );
    } else {
      await connection.execute(
        'UPDATE kehadiran SET id_user = ? WHERE id_jadwal = ? AND id_user = ?',
        [penggantiId, jadwal.id_jadwal, pengajuId]
      );
    }

    await connection.execute(
      `UPDATE tukar_giliran
          SET status_pengajuan = 'disetujui'
        WHERE id_tukar = ?`,
      [id]
    );

    // Pengajuan lain untuk jadwal yang sama tidak relevan lagi.
    await connection.execute(
      `UPDATE tukar_giliran
          SET status_pengajuan = 'ditolak'
        WHERE id_jadwal = ? AND id_tukar <> ? AND status_pengajuan = 'menunggu'`,
      [jadwal.id_jadwal, id]
    );

    await connection.commit();
    const row = await getRow(pool, id);

    return res.json({
      status: 'ok',
      message: 'Pengajuan disetujui. Penugasan jadwal telah dialihkan kepada Anda.',
      data: serialize(row),
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

const tolak = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID pengajuan');
  const catatan = typeof req.body?.catatan === 'string' ? req.body.catatan.trim() : '';

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      'SELECT * FROM tukar_giliran WHERE id_tukar = ? FOR UPDATE',
      [id]
    );
    const pengajuan = rows[0];
    if (!pengajuan) throw new HttpError(404, 'Pengajuan tukar giliran tidak ditemukan.');

    if (Number(pengajuan.id_pengganti) !== Number(req.user.sub)) {
      throw new HttpError(
        403,
        'Hanya calon pengganti yang dapat menolak pengajuan ini.'
      );
    }
    if (pengajuan.status_pengajuan !== 'menunggu') {
      throw new HttpError(409, 'Pengajuan ini sudah diputuskan sebelumnya.');
    }

    const alasanBaru = catatan
      ? `${pengajuan.alasan}\n\nCatatan penolakan: ${catatan}`.slice(0, 500)
      : pengajuan.alasan;

    await connection.execute(
      `UPDATE tukar_giliran
          SET status_pengajuan = 'ditolak', alasan = ?
        WHERE id_tukar = ?`,
      [alasanBaru, id]
    );

    await connection.commit();
    const row = await getRow(pool, id);

    return res.json({
      status: 'ok',
      message: 'Pengajuan tukar giliran ditolak. Jadwal tidak berubah.',
      data: serialize(row),
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

module.exports = { list, detail, kandidat, create, update, remove, setujui, tolak };
