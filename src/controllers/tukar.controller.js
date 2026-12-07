const pool = require('../config/db');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { dateOnly, dateTime, todayWib, isValidPeriod } = require('../utils/datetime');
const { parseId, requireText, requireEnum } = require('../utils/validate');

const STATUSES = ['menunggu', 'disetujui', 'ditolak'];

function serialize(row) {
  return {
    id: row.id,
    jadwalId: row.jadwal_id,
    pengajuId: row.pengaju_id,
    penggantiId: row.pengganti_id,
    alasan: row.alasan,
    status: row.status,
    diputuskanOleh: row.diputuskan_oleh,
    diputuskanOlehNama: row.diputuskan_oleh_nama || null,
    diputuskanAt: dateTime(row.diputuskan_at),
    jadwal: row.tanggal
      ? {
          id: row.jadwal_id,
          tanggal: dateOnly(row.tanggal),
          shift: row.shift,
          pos: row.pos,
          status: row.jadwal_status,
        }
      : null,
    pengaju: row.pengaju_nama
      ? { id: row.pengaju_id, nama: row.pengaju_nama, username: row.pengaju_username }
      : null,
    pengganti: row.pengganti_nama
      ? {
          id: row.pengganti_id,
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
                            g.nama AS pengganti_nama, g.username AS pengganti_username,
                            d.nama AS diputuskan_oleh_nama
                       FROM tukar_giliran t
                       JOIN jadwal_ronda j ON j.id = t.jadwal_id
                       JOIN users p ON p.id = t.pengaju_id
                       JOIN users g ON g.id = t.pengganti_id
                       LEFT JOIN users d ON d.id = t.diputuskan_oleh`;

async function getRow(connection, id) {
  const [rows] = await connection.execute(
    `${BASE_SELECT} WHERE t.id = ? LIMIT 1`,
    [id]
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
  const [jadwalRows] = await connection.execute(
    `SELECT id, tanggal, shift, pos, status
       FROM jadwal_ronda WHERE id = ? LIMIT 1`,
    [jadwalId]
  );
  const jadwal = jadwalRows[0];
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

  const [membership] = await connection.execute(
    'SELECT 1 FROM jadwal_peserta WHERE jadwal_id = ? AND user_id = ? LIMIT 1',
    [jadwalId, pengajuId]
  );
  if (membership.length === 0) {
    throw new HttpError(
      403,
      'Jadwal ini bukan tanggung jawab Anda sehingga tidak dapat ditukar.'
    );
  }

  if (Number(penggantiId) === Number(pengajuId)) {
    throw new HttpError(400, 'Calon pengganti harus warga lain, bukan diri sendiri.');
  }

  const [penggantiRows] = await connection.execute(
    `SELECT id, nama, role, is_active, deleted_at
       FROM users WHERE id = ? LIMIT 1`,
    [penggantiId]
  );
  const pengganti = penggantiRows[0];
  if (!pengganti) throw new HttpError(404, 'Calon pengganti tidak ditemukan.');
  if (pengganti.role !== 'warga' || pengganti.is_active !== 1 || pengganti.deleted_at !== null) {
    throw new HttpError(400, 'Calon pengganti bukan warga aktif.');
  }

  const [conflict] = await connection.execute(
    `SELECT 1 FROM jadwal_peserta
      WHERE user_id = ? AND tanggal = ? AND shift = ? LIMIT 1`,
    [penggantiId, tanggal, jadwal.shift]
  );
  if (conflict.length > 0) {
    throw new HttpError(
      409,
      'Calon pengganti sudah memiliki jadwal ronda pada tanggal dan shift yang sama.'
    );
  }

  const pendingSql = excludeId
    ? `SELECT id FROM tukar_giliran
        WHERE jadwal_id = ? AND pengaju_id = ? AND status = 'menunggu' AND id <> ?`
    : `SELECT id FROM tukar_giliran
        WHERE jadwal_id = ? AND pengaju_id = ? AND status = 'menunggu'`;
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
      conditions.push('t.pengaju_id = ?');
      params.push(req.user.sub);
    } else if (peran === 'diterima') {
      conditions.push('t.pengganti_id = ?');
      params.push(req.user.sub);
    } else {
      conditions.push('(t.pengaju_id = ? OR t.pengganti_id = ?)');
      params.push(req.user.sub, req.user.sub);
    }
  }

  if (req.query.status) {
    conditions.push('t.status = ?');
    params.push(requireEnum(req.query.status, STATUSES, 'Status pengajuan'));
  }

  if (req.query.jadwalId !== undefined) {
    conditions.push('t.jadwal_id = ?');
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
      `(p.nama LIKE ? OR g.nama LIKE ? OR t.status LIKE ?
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
    Number(row.pengaju_id) !== Number(req.user.sub) &&
    Number(row.pengganti_id) !== Number(req.user.sub)
  ) {
    throw new HttpError(403, 'Anda tidak berhak melihat pengajuan ini.');
  }

  return res.json({ status: 'ok', data: serialize(row) });
});

/**
 * GET /api/tukar/kandidat/:jadwalId
 * Daftar warga yang dapat menjadi calon pengganti untuk sebuah jadwal.
 */
const kandidat = asyncHandler(async (req, res) => {
  const jadwalId = parseId(req.params.jadwalId, 'ID jadwal');

  if (req.user.role === 'warga') {
    const [membership] = await pool.execute(
      'SELECT 1 FROM jadwal_peserta WHERE jadwal_id = ? AND user_id = ? LIMIT 1',
      [jadwalId, req.user.sub]
    );
    if (membership.length === 0) {
      throw new HttpError(403, 'Jadwal ini bukan tanggung jawab Anda.');
    }
  }

  const [jadwalRows] = await pool.execute(
    'SELECT id, tanggal, shift FROM jadwal_ronda WHERE id = ? LIMIT 1',
    [jadwalId]
  );
  const jadwal = jadwalRows[0];
  if (!jadwal) throw new HttpError(404, 'Jadwal ronda tidak ditemukan.');

  const tanggal = dateOnly(jadwal.tanggal);
  const [rows] = await pool.execute(
    `SELECT u.id, u.nama, u.username, u.no_hp
       FROM users u
      WHERE u.role = 'warga'
        AND u.is_active = 1
        AND u.deleted_at IS NULL
        AND u.id <> ?
        AND NOT EXISTS (
          SELECT 1 FROM jadwal_peserta jp
           WHERE jp.jadwal_id = ? AND jp.user_id = u.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM jadwal_peserta jx
           WHERE jx.user_id = u.id AND jx.tanggal = ? AND jx.shift = ?
        )
      ORDER BY u.nama ASC`,
    [req.user.sub, jadwalId, tanggal, jadwal.shift]
  );

  return res.json({
    status: 'ok',
    data: {
      jadwal: {
        id: jadwal.id,
        tanggal,
        shift: jadwal.shift,
      },
      kandidat: rows,
    },
  });
});

const create = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const jadwalId = parseId(body.jadwalId ?? body.jadwal_id, 'ID jadwal');
  const penggantiId = parseId(
    body.penggantiId ?? body.pengganti_id,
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
      `INSERT INTO tukar_giliran (jadwal_id, pengaju_id, pengganti_id, alasan, status)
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
      'SELECT * FROM tukar_giliran WHERE id = ? FOR UPDATE',
      [id]
    );
    const existing = rows[0];
    if (!existing) throw new HttpError(404, 'Pengajuan tukar giliran tidak ditemukan.');

    if (Number(existing.pengaju_id) !== Number(req.user.sub)) {
      throw new HttpError(403, 'Hanya pengaju yang dapat mengubah pengajuan ini.');
    }
    if (existing.status !== 'menunggu') {
      throw new HttpError(
        409,
        'Pengajuan yang sudah diputuskan tidak dapat diubah.'
      );
    }

    const penggantiId =
      body.penggantiId === undefined && body.pengganti_id === undefined
        ? existing.pengganti_id
        : parseId(body.penggantiId ?? body.pengganti_id, 'ID calon pengganti');
    const alasan =
      body.alasan === undefined ? existing.alasan : body.alasan;

    const validated = await validatePengajuan(connection, {
      jadwalId: existing.jadwal_id,
      pengajuId: existing.pengaju_id,
      penggantiId,
      alasan,
      excludeId: id,
    });

    await connection.execute(
      `UPDATE tukar_giliran
          SET pengganti_id = ?, alasan = ?
        WHERE id = ?`,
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
      'SELECT * FROM tukar_giliran WHERE id = ? FOR UPDATE',
      [id]
    );
    const existing = rows[0];
    if (!existing) throw new HttpError(404, 'Pengajuan tukar giliran tidak ditemukan.');

    if (Number(existing.pengaju_id) !== Number(req.user.sub)) {
      throw new HttpError(
        403,
        'Hanya pengaju yang dapat membatalkan pengajuan ini.'
      );
    }
    if (existing.status !== 'menunggu') {
      throw new HttpError(
        409,
        'Pengajuan yang sudah diputuskan tidak dapat dibatalkan.'
      );
    }

    await connection.execute('DELETE FROM tukar_giliran WHERE id = ?', [id]);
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
      `SELECT t.*, j.tanggal, j.shift, j.status AS jadwal_status
         FROM tukar_giliran t
         JOIN jadwal_ronda j ON j.id = t.jadwal_id
        WHERE t.id = ? FOR UPDATE`,
      [id]
    );
    const pengajuan = rows[0];
    if (!pengajuan) throw new HttpError(404, 'Pengajuan tukar giliran tidak ditemukan.');

    if (Number(pengajuan.pengganti_id) !== Number(req.user.sub)) {
      throw new HttpError(
        403,
        'Hanya calon pengganti yang dapat menyetujui pengajuan ini.'
      );
    }
    if (pengajuan.status !== 'menunggu') {
      throw new HttpError(409, 'Pengajuan ini sudah diputuskan sebelumnya.');
    }

    const tanggal = dateOnly(pengajuan.tanggal);
    if (tanggal < todayWib()) {
      throw new HttpError(409, 'Jadwal ronda sudah terlewati.');
    }
    if (pengajuan.jadwal_status !== 'terjadwal') {
      throw new HttpError(409, 'Jadwal ronda tidak lagi berstatus terjadwal.');
    }

    const [pengajuRows] = await connection.execute(
      'SELECT id FROM jadwal_peserta WHERE jadwal_id = ? AND user_id = ? LIMIT 1',
      [pengajuan.jadwal_id, pengajuan.pengaju_id]
    );
    if (pengajuRows.length === 0) {
      throw new HttpError(
        409,
        'Pengaju sudah tidak tercatat pada jadwal ini sehingga pengajuan tidak dapat diproses.'
      );
    }

    const [penggantiRows] = await connection.execute(
      'SELECT id FROM jadwal_peserta WHERE jadwal_id = ? AND user_id = ? LIMIT 1',
      [pengajuan.jadwal_id, pengajuan.pengganti_id]
    );
    if (penggantiRows.length > 0) {
      throw new HttpError(409, 'Anda sudah tercatat sebagai peserta pada jadwal ini.');
    }

    const [conflict] = await connection.execute(
      `SELECT 1 FROM jadwal_peserta
        WHERE user_id = ? AND tanggal = ? AND shift = ? AND jadwal_id <> ?
        LIMIT 1`,
      [pengajuan.pengganti_id, tanggal, pengajuan.shift, pengajuan.jadwal_id]
    );
    if (conflict.length > 0) {
      throw new HttpError(
        409,
        'Anda sudah memiliki jadwal ronda pada tanggal dan shift yang sama.'
      );
    }

    // Ganti peserta pengaju dengan pengganti.
    await connection.execute(
      'UPDATE jadwal_peserta SET user_id = ? WHERE jadwal_id = ? AND user_id = ?',
      [pengajuan.pengganti_id, pengajuan.jadwal_id, pengajuan.pengaju_id]
    );

    // Sesuaikan data kehadiran terkait.
    const [attendancePengganti] = await connection.execute(
      'SELECT id FROM kehadiran WHERE jadwal_id = ? AND user_id = ? LIMIT 1',
      [pengajuan.jadwal_id, pengajuan.pengganti_id]
    );
    if (attendancePengganti.length > 0) {
      await connection.execute(
        'DELETE FROM kehadiran WHERE jadwal_id = ? AND user_id = ?',
        [pengajuan.jadwal_id, pengajuan.pengaju_id]
      );
    } else {
      await connection.execute(
        'UPDATE kehadiran SET user_id = ? WHERE jadwal_id = ? AND user_id = ?',
        [pengajuan.pengganti_id, pengajuan.jadwal_id, pengajuan.pengaju_id]
      );
    }

    await connection.execute(
      `UPDATE tukar_giliran
          SET status = 'disetujui', diputuskan_oleh = ?, diputuskan_at = NOW()
        WHERE id = ?`,
      [req.user.sub, id]
    );

    // Pengajuan lain untuk jadwal yang sama tidak relevan lagi.
    await connection.execute(
      `UPDATE tukar_giliran
          SET status = 'ditolak', diputuskan_oleh = ?, diputuskan_at = NOW()
        WHERE jadwal_id = ? AND id <> ? AND status = 'menunggu'`,
      [req.user.sub, pengajuan.jadwal_id, id]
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
      'SELECT * FROM tukar_giliran WHERE id = ? FOR UPDATE',
      [id]
    );
    const pengajuan = rows[0];
    if (!pengajuan) throw new HttpError(404, 'Pengajuan tukar giliran tidak ditemukan.');

    if (Number(pengajuan.pengganti_id) !== Number(req.user.sub)) {
      throw new HttpError(
        403,
        'Hanya calon pengganti yang dapat menolak pengajuan ini.'
      );
    }
    if (pengajuan.status !== 'menunggu') {
      throw new HttpError(409, 'Pengajuan ini sudah diputuskan sebelumnya.');
    }

    const alasanBaru = catatan
      ? `${pengajuan.alasan}\n\nCatatan penolakan: ${catatan}`.slice(0, 500)
      : pengajuan.alasan;

    await connection.execute(
      `UPDATE tukar_giliran
          SET status = 'ditolak', alasan = ?, diputuskan_oleh = ?, diputuskan_at = NOW()
        WHERE id = ?`,
      [alasanBaru, req.user.sub, id]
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
