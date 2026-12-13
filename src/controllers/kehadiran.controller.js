const pool = require('../config/db');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { dateOnly, dateTime, isValidDateOnly, isValidPeriod } = require('../utils/datetime');
const { parseId, requireEnum } = require('../utils/validate');
const { parsePesertaIds } = require('../utils/peserta');

const STATUSES = ['hadir', 'izin', 'sakit', 'tidak_hadir'];
const STATUS_LABELS = {
  hadir: 'Hadir',
  izin: 'Izin',
  sakit: 'Sakit',
  tidak_hadir: 'Tidak Hadir',
};

function serialize(row) {
  return {
    id: row.id_kehadiran,
    jadwalId: row.id_jadwal,
    userId: row.id_user,
    status: row.status_kehadiran,
    statusLabel: STATUS_LABELS[row.status_kehadiran] || row.status_kehadiran,
    waktuPencatatan: dateTime(row.waktu_pencatatan),
    tanggal: dateOnly(row.tanggal),
    shift: row.shift,
    pos: row.pos,
    jadwalStatus: row.jadwal_status,
    warga: row.nama
      ? { id: row.id_user, nama: row.nama, username: row.username }
      : null,
    createdAt: dateTime(row.created_at),
    updatedAt: dateTime(row.updated_at),
  };
}

async function findJadwal(connection, jadwalId) {
  const [rows] = await connection.execute(
    `SELECT id_jadwal, tanggal, shift, pos, status, peserta_ids
       FROM jadwal_ronda WHERE id_jadwal = ? LIMIT 1`,
    [jadwalId]
  );
  return rows[0] || null;
}

function ensureParticipant(jadwal, userId) {
  const pesertaIds = parsePesertaIds(jadwal.peserta_ids);
  if (!pesertaIds.includes(Number(userId))) {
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
    conditions.push('k.id_jadwal = ?');
    params.push(parseId(req.query.jadwalId, 'ID jadwal'));
  }

  if (req.query.userId !== undefined) {
    conditions.push('k.id_user = ?');
    params.push(parseId(req.query.userId, 'ID warga'));
  }

  if (req.query.status) {
    conditions.push('k.status_kehadiran = ?');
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
      `(u.nama LIKE ? OR u.username LIKE ? OR k.status_kehadiran LIKE ?
        OR DATE_FORMAT(j.tanggal, '%Y-%m-%d') LIKE ? OR j.pos LIKE ?)`
    );
    const keyword = `%${search}%`;
    params.push(keyword, keyword, keyword, keyword, keyword);
  }

  let sql = `SELECT k.*, j.tanggal, j.shift, j.pos, j.status AS jadwal_status,
                    u.nama, u.username
               FROM kehadiran k
               JOIN jadwal_ronda j ON j.id_jadwal = k.id_jadwal
               JOIN users u ON u.id_user = k.id_user`;
  if (conditions.length > 0) sql += ` WHERE ${conditions.join(' AND ')}`;
  sql += ' ORDER BY j.tanggal DESC, j.shift ASC, u.nama ASC';

  const [rows] = await pool.execute(sql, params);
  return res.json({ status: 'ok', data: rows.map(serialize) });
});

const listOwn = asyncHandler(async (req, res) => {
  const conditions = ['k.id_user = ?'];
  const params = [req.user.sub];

  if (req.query.status) {
    conditions.push('k.status_kehadiran = ?');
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
            u.nama, u.username
       FROM kehadiran k
       JOIN jadwal_ronda j ON j.id_jadwal = k.id_jadwal
       JOIN users u ON u.id_user = k.id_user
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
            u.nama, u.username
       FROM kehadiran k
       JOIN jadwal_ronda j ON j.id_jadwal = k.id_jadwal
       JOIN users u ON u.id_user = k.id_user
      WHERE k.id_kehadiran = ? LIMIT 1`,
    [id]
  );
  const row = rows[0];
  if (!row) throw new HttpError(404, 'Data kehadiran tidak ditemukan.');

  if (req.user.role !== 'ketua_rt' && Number(row.id_user) !== Number(req.user.sub)) {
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

  const pesertaIds = parsePesertaIds(jadwal.peserta_ids);
  if (pesertaIds.length === 0) {
    return res.json({
      status: 'ok',
      data: {
        jadwal: {
          id: jadwal.id_jadwal,
          tanggal: dateOnly(jadwal.tanggal),
          shift: jadwal.shift,
          pos: jadwal.pos,
          status: jadwal.status,
        },
        peserta: [],
      },
    });
  }

  const [users] = await pool.query(
    `SELECT id_user, nama, username
       FROM users
      WHERE id_user IN (?)
      ORDER BY nama ASC`,
    [pesertaIds]
  );

  const [kehadiranRows] = await pool.execute(
    `SELECT k.*
       FROM kehadiran k
      WHERE k.id_jadwal = ?`,
    [jadwalId]
  );
  const kehadiranMap = new Map(
    kehadiranRows.map((row) => [Number(row.id_user), row])
  );

  return res.json({
    status: 'ok',
    data: {
      jadwal: {
        id: jadwal.id_jadwal,
        tanggal: dateOnly(jadwal.tanggal),
        shift: jadwal.shift,
        pos: jadwal.pos,
        status: jadwal.status,
      },
      peserta: users.map((user) => {
        const row = kehadiranMap.get(Number(user.id_user));
        return {
          userId: user.id_user,
          nama: user.nama,
          username: user.username,
          kehadiranId: row ? row.id_kehadiran : null,
          status: row ? row.status_kehadiran : null,
          statusLabel: row ? STATUS_LABELS[row.status_kehadiran] || row.status_kehadiran : 'Belum dicatat',
          waktuPencatatan: row ? dateTime(row.waktu_pencatatan) : null,
          createdAt: row ? dateTime(row.created_at) : null,
          updatedAt: row ? dateTime(row.updated_at) : null,
        };
      }),
    },
  });
});

const create = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const jadwalId = parseId(body.jadwalId ?? body.id_jadwal, 'ID jadwal');
  const userId = parseId(body.userId ?? body.id_user, 'ID warga');
  const status = requireEnum(
    body.status ?? body.statusKehadiran ?? body.status_kehadiran,
    STATUSES,
    'Status kehadiran'
  );

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const jadwal = await findJadwal(connection, jadwalId);
    if (!jadwal) throw new HttpError(404, 'Jadwal ronda tidak ditemukan.');
    ensureParticipant(jadwal, userId);

    const [existing] = await connection.execute(
      'SELECT id_kehadiran FROM kehadiran WHERE id_jadwal = ? AND id_user = ? LIMIT 1',
      [jadwalId, userId]
    );
    if (existing.length > 0) {
      throw new HttpError(
        409,
        'Kehadiran warga pada jadwal ini sudah dicatat. Gunakan fitur ubah.'
      );
    }

    const [result] = await connection.execute(
      `INSERT INTO kehadiran (id_jadwal, id_user, status_kehadiran, waktu_pencatatan)
       VALUES (?, ?, ?, NOW())`,
      [jadwalId, userId, status]
    );

    await connection.commit();
    return res.status(201).json({
      status: 'ok',
      message: 'Kehadiran berhasil dicatat.',
      data: { id: result.insertId, jadwalId, userId, status },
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
      'SELECT * FROM kehadiran WHERE id_kehadiran = ? FOR UPDATE',
      [id]
    );
    const existing = rows[0];
    if (!existing) throw new HttpError(404, 'Data kehadiran tidak ditemukan.');

    const statusInput =
      body.status ?? body.statusKehadiran ?? body.status_kehadiran;
    const status =
      statusInput === undefined
        ? existing.status_kehadiran
        : requireEnum(statusInput, STATUSES, 'Status kehadiran');

    await connection.execute(
      `UPDATE kehadiran
          SET status_kehadiran = ?, waktu_pencatatan = NOW()
        WHERE id_kehadiran = ?`,
      [status, id]
    );

    await connection.commit();
    return res.json({
      status: 'ok',
      message: 'Data kehadiran berhasil diperbarui.',
      data: { id, status },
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
    'SELECT id_kehadiran FROM kehadiran WHERE id_kehadiran = ? LIMIT 1',
    [id]
  );
  if (!rows[0]) throw new HttpError(404, 'Data kehadiran tidak ditemukan.');

  await pool.execute('DELETE FROM kehadiran WHERE id_kehadiran = ?', [id]);
  return res.json({
    status: 'ok',
    message: 'Data kehadiran berhasil dihapus.',
  });
});

module.exports = { list, listOwn, detail, byJadwal, create, update, remove };
