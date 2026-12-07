const pool = require('../config/db');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const {
  dateOnly,
  dateTime,
  isValidDateOnly,
  isValidPeriod,
  normalizeDateTime,
} = require('../utils/datetime');
const { parseId, requireText, optionalText } = require('../utils/validate');

const FOTO_PATTERN = /^[A-Za-z0-9._-]{1,255}$/;

function serialize(row, currentUserId) {
  return {
    id: row.id,
    userId: row.user_id,
    judul: row.judul,
    deskripsi: row.deskripsi,
    waktuKejadian: dateTime(row.waktu_kejadian),
    tanggalKejadian: dateOnly(row.waktu_kejadian),
    fotoNama: row.foto_nama,
    pemilik: row.user_nama
      ? { id: row.user_id, nama: row.user_nama, username: row.user_username }
      : null,
    isMine: Number(row.user_id) === Number(currentUserId),
    createdAt: dateTime(row.created_at),
    updatedAt: dateTime(row.updated_at),
  };
}

function validateFotoNama(value) {
  if (value === undefined || value === null) return null;
  const nama = String(value).trim();
  if (!nama) return null;
  if (!FOTO_PATTERN.test(nama)) {
    throw new HttpError(
      400,
      'Nama berkas foto hanya boleh berisi huruf, angka, titik, garis bawah, dan tanda hubung.'
    );
  }
  return nama;
}

function buildFilters(req) {
  const conditions = [];
  const params = [];

  if (req.query.userId !== undefined) {
    conditions.push('c.user_id = ?');
    params.push(parseId(req.query.userId, 'ID pembuat'));
  }

  if (req.query.periode) {
    if (!isValidPeriod(req.query.periode)) {
      throw new HttpError(400, 'Format periode harus YYYY-MM.');
    }
    conditions.push(
      'c.waktu_kejadian >= ? AND c.waktu_kejadian < DATE_ADD(?, INTERVAL 1 MONTH)'
    );
    params.push(`${req.query.periode}-01 00:00:00`, `${req.query.periode}-01 00:00:00`);
  }

  if (req.query.from) {
    if (!isValidDateOnly(req.query.from)) {
      throw new HttpError(400, 'Format tanggal "from" harus YYYY-MM-DD.');
    }
    conditions.push('c.waktu_kejadian >= ?');
    params.push(`${req.query.from} 00:00:00`);
  }

  if (req.query.to) {
    if (!isValidDateOnly(req.query.to)) {
      throw new HttpError(400, 'Format tanggal "to" harus YYYY-MM-DD.');
    }
    conditions.push('c.waktu_kejadian < DATE_ADD(?, INTERVAL 1 DAY)');
    params.push(`${req.query.to} 00:00:00`);
  }

  const search = String(req.query.search || '').trim();
  if (search) {
    conditions.push(
      `(c.judul LIKE ? OR c.deskripsi LIKE ? OR u.nama LIKE ?
        OR DATE_FORMAT(c.waktu_kejadian, '%Y-%m-%d') LIKE ?)`
    );
    const keyword = `%${search}%`;
    params.push(keyword, keyword, keyword, keyword);
  }

  return { conditions, params };
}

const list = asyncHandler(async (req, res) => {
  const { conditions, params } = buildFilters(req);

  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);
  const offset = Math.max(Number(req.query.offset) || 0, 0);

  let sql = `SELECT c.*, u.nama AS user_nama, u.username AS user_username
               FROM catatan_kejadian c
               JOIN users u ON u.id = c.user_id`;
  if (conditions.length > 0) sql += ` WHERE ${conditions.join(' AND ')}`;
  sql += ' ORDER BY c.waktu_kejadian DESC, c.id DESC LIMIT ? OFFSET ?';

  const [rows] = await pool.query(sql, [...params, limit, offset]);
  return res.json({
    status: 'ok',
    data: rows.map((row) => serialize(row, req.user.sub)),
    meta: { limit, offset, count: rows.length },
  });
});

const detail = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID catatan');
  const [rows] = await pool.execute(
    `SELECT c.*, u.nama AS user_nama, u.username AS user_username
       FROM catatan_kejadian c
       JOIN users u ON u.id = c.user_id
      WHERE c.id = ? LIMIT 1`,
    [id]
  );
  if (!rows[0]) throw new HttpError(404, 'Catatan kejadian tidak ditemukan.');
  return res.json({ status: 'ok', data: serialize(rows[0], req.user.sub) });
});

const create = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const judul = requireText(body.judul, 'Judul', { max: 150 });
  const deskripsi = requireText(body.deskripsi, 'Deskripsi', { max: 5000 });
  const waktuKejadian = normalizeDateTime(
    body.waktuKejadian ?? body.waktu_kejadian
  );
  if (!waktuKejadian) {
    throw new HttpError(
      400,
      'Waktu kejadian wajib diisi dengan format YYYY-MM-DD HH:mm:ss atau ISO 8601.'
    );
  }

  const fotoNama = validateFotoNama(body.fotoNama ?? body.foto_nama);

  const [result] = await pool.execute(
    `INSERT INTO catatan_kejadian (user_id, judul, deskripsi, waktu_kejadian, foto_nama)
     VALUES (?, ?, ?, ?, ?)`,
    [req.user.sub, judul, deskripsi, waktuKejadian, fotoNama]
  );

  const [rows] = await pool.execute(
    `SELECT c.*, u.nama AS user_nama, u.username AS user_username
       FROM catatan_kejadian c
       JOIN users u ON u.id = c.user_id
      WHERE c.id = ?`,
    [result.insertId]
  );

  return res.status(201).json({
    status: 'ok',
    message: 'Catatan kejadian berhasil disimpan.',
    data: serialize(rows[0], req.user.sub),
  });
});

const update = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID catatan');
  const body = req.body || {};

  const [rows] = await pool.execute(
    'SELECT * FROM catatan_kejadian WHERE id = ? LIMIT 1',
    [id]
  );
  const existing = rows[0];
  if (!existing) throw new HttpError(404, 'Catatan kejadian tidak ditemukan.');

  if (Number(existing.user_id) !== Number(req.user.sub)) {
    throw new HttpError(403, 'Hanya pembuat catatan yang dapat mengubah catatan ini.');
  }

  const judul =
    body.judul === undefined
      ? existing.judul
      : requireText(body.judul, 'Judul', { max: 150 });
  const deskripsi =
    body.deskripsi === undefined
      ? existing.deskripsi
      : requireText(body.deskripsi, 'Deskripsi', { max: 5000 });

  let waktuKejadian = dateTime(existing.waktu_kejadian);
  if (body.waktuKejadian !== undefined || body.waktu_kejadian !== undefined) {
    waktuKejadian = normalizeDateTime(body.waktuKejadian ?? body.waktu_kejadian);
    if (!waktuKejadian) {
      throw new HttpError(
        400,
        'Waktu kejadian harus berformat YYYY-MM-DD HH:mm:ss atau ISO 8601.'
      );
    }
  }

  const fotoNama =
    body.fotoNama === undefined && body.foto_nama === undefined
      ? existing.foto_nama
      : validateFotoNama(body.fotoNama ?? body.foto_nama);

  await pool.execute(
    `UPDATE catatan_kejadian
        SET judul = ?, deskripsi = ?, waktu_kejadian = ?, foto_nama = ?
      WHERE id = ?`,
    [judul, deskripsi, waktuKejadian, fotoNama, id]
  );

  const [updated] = await pool.execute(
    `SELECT c.*, u.nama AS user_nama, u.username AS user_username
       FROM catatan_kejadian c
       JOIN users u ON u.id = c.user_id
      WHERE c.id = ?`,
    [id]
  );

  return res.json({
    status: 'ok',
    message: 'Catatan kejadian berhasil diperbarui.',
    data: serialize(updated[0], req.user.sub),
  });
});

const remove = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID catatan');

  const [rows] = await pool.execute(
    'SELECT * FROM catatan_kejadian WHERE id = ? LIMIT 1',
    [id]
  );
  const existing = rows[0];
  if (!existing) throw new HttpError(404, 'Catatan kejadian tidak ditemukan.');

  if (Number(existing.user_id) !== Number(req.user.sub)) {
    throw new HttpError(403, 'Hanya pembuat catatan yang dapat menghapus catatan ini.');
  }

  await pool.execute('DELETE FROM catatan_kejadian WHERE id = ?', [id]);
  return res.json({
    status: 'ok',
    message: 'Catatan kejadian berhasil dihapus.',
  });
});

module.exports = { list, detail, create, update, remove };
