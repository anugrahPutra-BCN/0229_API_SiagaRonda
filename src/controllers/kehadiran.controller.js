const pool = require('../config/db');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { dateOnly, dateTime, isValidDateOnly, isValidPeriod } = require('../utils/datetime');
const { parseId, optionalText, requireEnum } = require('../utils/validate');

const STATUSES = ['hadir', 'izin', 'sakit', 'tidak_hadir'];
const STATUS_LABELS = {
  hadir: 'Hadir',
  izin: 'Izin',
  sakit: 'Sakit',
  tidak_hadir: 'Tidak Hadir',
};

function serialize(row) {
  return {
    id: row.id,
    jadwalId: row.jadwal_id,
    userId: row.user_id,
    status: row.status,
    statusLabel: STATUS_LABELS[row.status] || row.status,
    catatan: row.catatan,
    dicatatOleh: row.dicatat_oleh,
    dicatatOlehNama: row.dicatat_oleh_nama || null,
    tanggal: dateOnly(row.tanggal),
    shift: row.shift,
    pos: row.pos,
    jadwalStatus: row.jadwal_status,
    warga: row.nama
      ? { id: row.user_id, nama: row.nama, username: row.username }
      : null,
    createdAt: dateTime(row.created_at),
    updatedAt: dateTime(row.updated_at),
  };
}

async function findJadwal(connection, jadwalId) {
  const [rows] = await connection.execute(
    `SELECT id, tanggal, shift, pos, status
       FROM jadwal_ronda WHERE id = ? LIMIT 1`,
    [jadwalId]
  );
  return rows[0] || null;
}

async function ensureParticipant(connection, jadwalId, userId) {
  const [rows] = await connection.execute(
    `SELECT 1 FROM jadwal_peserta
      WHERE jadwal_id = ? AND user_id = ? LIMIT 1`,
    [jadwalId, userId]
  );
  if (rows.length === 0) {
    throw new HttpError(
      400,
      'Warga tersebut tidak tercatat sebagai peserta pada jadwal ini.'
    );
  }
}

const list = asyncHandler(async (req, res) => {
  const conditions = [];
  const params = [];

  if (req.query.jadwalId !== undefined) {
    conditions.push('k.jadwal_id = ?');
    params.push(parseId(req.query.jadwalId, 'ID jadwal'));
  }

  if (req.query.userId !== undefined) {
    conditions.push('k.user_id = ?');
    params.push(parseId(req.query.userId, 'ID warga'));
  }

  if (req.query.status) {
    conditions.push('k.status = ?');
    params.push(requireEnum(req.query.status, STATUSES, 'Status kehadiran'));
  }

  if (req.query.tanggal) {
    if (!isValidDateOnly(req.query.tanggal)) {
      throw new HttpError(400, 'Format tanggal harus YYYY-MM-DD.');
    }
    conditions.push('j.tanggal = ?');
    params.push(req.query.tanggal);
  }

  if (req.query.periode) {
    if (!isValidPeriod(req.query.periode)) {
      throw new HttpError(400, 'Format periode harus YYYY-MM.');
    }
    conditions.push(
      `j.tanggal >= ? AND j.tanggal < DATE_ADD(?, INTERVAL 1 MONTH)`
    );
    params.push(`${req.query.periode}-01`, `${req.query.periode}-01`);
  }

  const search = String(req.query.search || '').trim();
  if (search) {
    conditions.push(
      `(u.nama LIKE ? OR u.username LIKE ? OR k.status LIKE ?
        OR DATE_FORMAT(j.tanggal, '%Y-%m-%d') LIKE ? OR j.pos LIKE ?)`
    );
    const keyword = `%${search}%`;
    params.push(keyword, keyword, keyword, keyword, keyword);
  }

  let sql = `SELECT k.*, j.tanggal, j.shift, j.pos, j.status AS jadwal_status,
                    u.nama, u.username, c.nama AS dicatat_oleh_nama
               FROM kehadiran k
               JOIN jadwal_ronda j ON j.id = k.jadwal_id
               JOIN users u ON u.id = k.user_id
               LEFT JOIN users c ON c.id = k.dicatat_oleh`;
  if (conditions.length > 0) sql += ` WHERE ${conditions.join(' AND ')}`;
  sql += ' ORDER BY j.tanggal DESC, j.shift ASC, u.nama ASC';

  const [rows] = await pool.execute(sql, params);
  return res.json({ status: 'ok', data: rows.map(serialize) });
});

const listOwn = asyncHandler(async (req, res) => {
  const conditions = ['k.user_id = ?'];
  const params = [req.user.sub];

  if (req.query.status) {
    conditions.push('k.status = ?');
    params.push(requireEnum(req.query.status, STATUSES, 'Status kehadiran'));
  }

  if (req.query.periode) {
    if (!isValidPeriod(req.query.periode)) {
      throw new HttpError(400, 'Format periode harus YYYY-MM.');
    }
    conditions.push('j.tanggal >= ? AND j.tanggal < DATE_ADD(?, INTERVAL 1 MONTH)');
    params.push(`${req.query.periode}-01`, `${req.query.periode}-01`);
  }

  const [rows] = await pool.execute(
    `SELECT k.*, j.tanggal, j.shift, j.pos, j.status AS jadwal_status,
            u.nama, u.username, c.nama AS dicatat_oleh_nama
       FROM kehadiran k
       JOIN jadwal_ronda j ON j.id = k.jadwal_id
       JOIN users u ON u.id = k.user_id
       LEFT JOIN users c ON c.id = k.dicatat_oleh
      WHERE ${conditions.join(' AND ')}
      ORDER BY j.tanggal DESC, j.shift ASC`,
    params
  );

  return res.json({ status: 'ok', data: rows.map(serialize) });
});

const detail = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID kehadiran');
  const [rows] = await pool.execute(
    `SELECT k.*, j.tanggal, j.shift, j.pos, j.status AS jadwal_status,
            u.nama, u.username, c.nama AS dicatat_oleh_nama
       FROM kehadiran k
       JOIN jadwal_ronda j ON j.id = k.jadwal_id
       JOIN users u ON u.id = k.user_id
       LEFT JOIN users c ON c.id = k.dicatat_oleh
      WHERE k.id = ? LIMIT 1`,
    [id]
  );
  const row = rows[0];
  if (!row) throw new HttpError(404, 'Data kehadiran tidak ditemukan.');

  if (req.user.role !== 'ketua_rt' && Number(row.user_id) !== Number(req.user.sub)) {
    throw new HttpError(403, 'Anda tidak berhak melihat data kehadiran ini.');
  }

  return res.json({ status: 'ok', data: serialize(row) });
});

/**
 * GET /api/kehadiran/jadwal/:jadwalId
 * Menampilkan peserta sebuah jadwal beserta status kehadirannya.
 * Kehadiran yang belum dicatat ditampilkan dengan status null.
 */
const byJadwal = asyncHandler(async (req, res) => {
  const jadwalId = parseId(req.params.jadwalId, 'ID jadwal');
  const jadwal = await findJadwal(pool, jadwalId);
  if (!jadwal) throw new HttpError(404, 'Jadwal ronda tidak ditemukan.');

  const [rows] = await pool.execute(
    `SELECT jp.user_id, u.nama, u.username,
            k.id, k.status, k.catatan, k.dicatat_oleh,
            c.nama AS dicatat_oleh_nama, k.created_at, k.updated_at
       FROM jadwal_peserta jp
       JOIN users u ON u.id = jp.user_id
       LEFT JOIN kehadiran k ON k.jadwal_id = jp.jadwal_id AND k.user_id = jp.user_id
       LEFT JOIN users c ON c.id = k.dicatat_oleh
      WHERE jp.jadwal_id = ?
      ORDER BY u.nama ASC`,
    [jadwalId]
  );

  return res.json({
    status: 'ok',
    data: {
      jadwal: {
        id: jadwal.id,
        tanggal: dateOnly(jadwal.tanggal),
        shift: jadwal.shift,
        pos: jadwal.pos,
        status: jadwal.status,
      },
      peserta: rows.map((row) => ({
        userId: row.user_id,
        nama: row.nama,
        username: row.username,
        kehadiranId: row.id,
        status: row.status,
        statusLabel: row.status ? STATUS_LABELS[row.status] : 'Belum dicatat',
        catatan: row.catatan,
        dicatatOleh: row.dicatat_oleh,
        dicatatOlehNama: row.dicatat_oleh_nama,
        createdAt: dateTime(row.created_at),
        updatedAt: dateTime(row.updated_at),
      })),
    },
  });
});

const create = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const jadwalId = parseId(body.jadwalId ?? body.jadwal_id, 'ID jadwal');
  const userId = parseId(body.userId ?? body.user_id, 'ID warga');
  const status = requireEnum(body.status, STATUSES, 'Status kehadiran');
  const catatan = optionalText(body.catatan, 'Catatan', { max: 255 }) || null;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const jadwal = await findJadwal(connection, jadwalId);
    if (!jadwal) throw new HttpError(404, 'Jadwal ronda tidak ditemukan.');
    await ensureParticipant(connection, jadwalId, userId);

    const [existing] = await connection.execute(
      'SELECT id FROM kehadiran WHERE jadwal_id = ? AND user_id = ? LIMIT 1',
      [jadwalId, userId]
    );
    if (existing.length > 0) {
      throw new HttpError(
        409,
        'Kehadiran warga pada jadwal ini sudah dicatat. Gunakan fitur ubah.'
      );
    }

    const [result] = await connection.execute(
      `INSERT INTO kehadiran (jadwal_id, user_id, status, catatan, dicatat_oleh)
       VALUES (?, ?, ?, ?, ?)`,
      [jadwalId, userId, status, catatan, req.user.sub]
    );

    await connection.commit();
    return res.status(201).json({
      status: 'ok',
      message: 'Kehadiran berhasil dicatat.',
      data: { id: result.insertId, jadwalId, userId, status, catatan },
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

const update = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID kehadiran');
  const body = req.body || {};

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      'SELECT * FROM kehadiran WHERE id = ? FOR UPDATE',
      [id]
    );
    const existing = rows[0];
    if (!existing) throw new HttpError(404, 'Data kehadiran tidak ditemukan.');

    const status =
      body.status === undefined
        ? existing.status
        : requireEnum(body.status, STATUSES, 'Status kehadiran');
    const catatan =
      body.catatan === undefined
        ? existing.catatan
        : optionalText(body.catatan, 'Catatan', { max: 255 }) || null;

    await connection.execute(
      `UPDATE kehadiran SET status = ?, catatan = ?, dicatat_oleh = ?
        WHERE id = ?`,
      [status, catatan, req.user.sub, id]
    );

    await connection.commit();
    return res.json({
      status: 'ok',
      message: 'Data kehadiran berhasil diperbarui.',
      data: { id, status, catatan },
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

const remove = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID kehadiran');
  const [rows] = await pool.execute(
    'SELECT id FROM kehadiran WHERE id = ? LIMIT 1',
    [id]
  );
  if (!rows[0]) throw new HttpError(404, 'Data kehadiran tidak ditemukan.');

  await pool.execute('DELETE FROM kehadiran WHERE id = ?', [id]);
  return res.json({
    status: 'ok',
    message: 'Data kehadiran berhasil dihapus.',
  });
});

module.exports = { list, listOwn, detail, byJadwal, create, update, remove };
