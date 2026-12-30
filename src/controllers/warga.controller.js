const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { dateOnly, dateTime, todayWib } = require('../utils/datetime');
const { parseId, requireText, optionalText } = require('../utils/validate');
const { parsePesertaIds } = require('../utils/peserta');
const env = require('../config/env');

const USERNAME_PATTERN = /^[a-zA-Z0-9._]{3,50}$/;

function serialize(row) {
  return {
    id: row.id_user,
    nama: row.nama,
    username: row.username,
    noHp: row.no_hp,
    alamat: row.alamat_blok,
    role: row.role,
    isActive: Number(row.aktif) === 1,
    createdAt: dateTime(row.created_at),
    updatedAt: dateTime(row.updated_at),
  };
}

function validateUsername(value) {
  const username = requireText(value, 'Username', { min: 3, max: 50 });
  if (!USERNAME_PATTERN.test(username)) {
    throw new HttpError(
      400,
      'Username hanya boleh berisi huruf, angka, titik, dan garis bawah (3–50 karakter).'
    );
  }
  return username;
}

function validatePassword(value, label = 'Kata sandi') {
  if (typeof value !== 'string' || value.length < 8) {
    throw new HttpError(400, `${label} minimal 8 karakter.`);
  }
  if (value.length > 100) {
    throw new HttpError(400, `${label} maksimal 100 karakter.`);
  }
  return value;
}

function validateNoHp(value) {
  const noHp = requireText(value, 'No. HP', { max: 20 });
  if (!/^[0-9]+$/.test(noHp)) {
    throw new HttpError(400, 'No. HP hanya boleh berisi angka.');
  }
  return noHp;
}

async function ensureUsernameAvailable(connection, username, excludeId = null) {
  const params = [username];
  let sql = 'SELECT id_user FROM users WHERE username = ?';
  if (excludeId) {
    sql += ' AND id_user <> ?';
    params.push(excludeId);
  }
  const [rows] = await connection.execute(`${sql} LIMIT 1`, params);
  if (rows.length > 0) {
    throw new HttpError(409, 'Username sudah dipakai. Pilih username lain.');
  }
}

const list = asyncHandler(async (req, res) => {
  // Warga hanya menerima daftar dasar (id, nama, username) untuk
  // memilih calon pengganti pada formulir tukar giliran (FR-TKG-01).
  // Pengelolaan data warga tetap khusus Ketua RT (FR-WRG-06).
  if (req.user.role === 'warga') {
    const [rows] = await pool.execute(
      `SELECT id_user, nama, username
         FROM users
        WHERE role = 'warga' AND aktif = 1
        ORDER BY nama ASC`
    );
    return res.json({
      status: 'ok',
      data: rows.map((row) => ({
        id: row.id_user,
        nama: row.nama,
        username: row.username,
      })),
    });
  }

  const search = String(req.query.search || '').trim();
  const includeInactive =
    req.query.includeInactive === '1' ||
    req.query.includeInactive === 'true' ||
    req.query.status === 'nonaktif';
  const params = [];
  let sql = `SELECT id_user, nama, username, no_hp, alamat_blok, role, aktif,
                    created_at, updated_at
               FROM users
              WHERE role = 'warga'`;

  if (req.query.status === 'nonaktif') {
    sql += ' AND aktif = 0';
  } else if (!includeInactive) {
    sql += ' AND aktif = 1';
  }

  if (search) {
    sql += ` AND (nama LIKE ? OR username LIKE ? OR no_hp LIKE ? OR alamat_blok LIKE ?)`;
    const keyword = `%${search}%`;
    params.push(keyword, keyword, keyword, keyword);
  }

  sql += ' ORDER BY nama ASC';
  const [rows] = await pool.execute(sql, params);
  return res.json({ status: 'ok', data: rows.map(serialize) });
});

const detail = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID warga');
  const [rows] = await pool.execute(
    `SELECT id_user, nama, username, no_hp, alamat_blok, role, aktif,
            created_at, updated_at
       FROM users WHERE id_user = ? AND role = 'warga' LIMIT 1`,
    [id]
  );
  if (!rows[0]) throw new HttpError(404, 'Data warga tidak ditemukan.');
  return res.json({ status: 'ok', data: serialize(rows[0]) });
});

const create = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const nama = requireText(body.nama, 'Nama', { max: 100 });
  const username = validateUsername(body.username);
  const password = validatePassword(body.password, 'Kata sandi awal');
  const noHp = validateNoHp(body.noHp ?? body.no_hp);
  const alamat = requireText(
    body.alamat ?? body.alamatBlok ?? body.alamat_blok,
    'Alamat/blok',
    { max: 150 }
  );

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await ensureUsernameAvailable(connection, username);

    const hash = await bcrypt.hash(password, env.bcryptCost);
    const [result] = await connection.execute(
      `INSERT INTO users (nama, username, password_hash, no_hp, alamat_blok, role)
       VALUES (?, ?, ?, ?, ?, 'warga')`,
      [nama, username, hash, noHp, alamat]
    );

    await connection.commit();
    return res.status(201).json({
      status: 'ok',
      message: 'Data warga dan akun login berhasil dibuat.',
      data: { id: result.insertId, nama, username, noHp, alamat, role: 'warga' },
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

const update = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID warga');
  const body = req.body || {};

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT * FROM users WHERE id_user = ? AND role = 'warga' LIMIT 1`,
      [id]
    );
    const existing = rows[0];
    if (!existing) throw new HttpError(404, 'Data warga tidak ditemukan.');

    const nama =
      body.nama === undefined
        ? existing.nama
        : requireText(body.nama, 'Nama', { max: 100 });
    const noHp =
      body.noHp === undefined && body.no_hp === undefined
        ? existing.no_hp
        : validateNoHp(body.noHp ?? body.no_hp);
    const alamatInput =
      body.alamat ?? body.alamatBlok ?? body.alamat_blok;
    const alamat =
      alamatInput === undefined
        ? existing.alamat_blok
        : requireText(alamatInput, 'Alamat/blok', { max: 150 });

    let username = existing.username;
    if (body.username !== undefined) {
      username = validateUsername(body.username);
      await ensureUsernameAvailable(connection, username, id);
    }

    let passwordHash = existing.password_hash;
    let passwordChanged = false;
    if (body.password !== undefined && body.password !== null && body.password !== '') {
      passwordHash = await bcrypt.hash(
        validatePassword(body.password, 'Kata sandi baru'),
        env.bcryptCost
      );
      passwordChanged = true;
    }

    await connection.execute(
      `UPDATE users
          SET nama = ?, username = ?, password_hash = ?, no_hp = ?, alamat_blok = ?
        WHERE id_user = ?`,
      [nama, username, passwordHash, noHp, alamat, id]
    );

    if (passwordChanged) {
      await connection.execute(
        `UPDATE users
            SET refresh_token_hash = NULL,
                refresh_token_expires_at = NULL,
                session_version = session_version + 1
          WHERE id_user = ?`,
        [id]
      );
    }

    await connection.commit();
    return res.json({
      status: 'ok',
      message: passwordChanged
        ? 'Data warga diperbarui. Semua sesi lama warga telah diakhiri.'
        : 'Data warga berhasil diperbarui.',
      data: { id, nama, username, noHp, alamat, role: 'warga' },
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

const remove = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'ID warga');

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT id_user, nama FROM users WHERE id_user = ? AND role = 'warga' LIMIT 1`,
      [id]
    );
    const user = rows[0];
    if (!user) throw new HttpError(404, 'Data warga tidak ditemukan.');

    const today = todayWib();
    const [jadwalRows] = await connection.execute(
      `SELECT id_jadwal, tanggal, status, peserta_ids FROM jadwal_ronda`
    );
    const jadwalWarga = jadwalRows.filter((row) =>
      parsePesertaIds(row.peserta_ids).includes(id)
    );

    const masihMendatang = jadwalWarga.some(
      (row) => dateOnly(row.tanggal) >= today && row.status === 'terjadwal'
    );
    if (masihMendatang) {
      throw new HttpError(
        409,
        'Warga tidak dapat dihapus karena masih memiliki jadwal ronda mendatang berstatus terjadwal.'
      );
    }

    const [history] = await connection.execute(
      `SELECT
         (SELECT COUNT(*) FROM kehadiran WHERE id_user = ?) AS kehadiran,
         (SELECT COUNT(*) FROM tukar_giliran WHERE id_pengaju = ? OR id_pengganti = ?) AS tukar,
         (SELECT COUNT(*) FROM catatan_kejadian WHERE id_user = ?) AS catatan`,
      [id, id, id, id]
    );

    const totalHistory =
      jadwalWarga.length +
      Object.values(history[0]).reduce((sum, value) => sum + Number(value), 0);

    await connection.execute(
      `UPDATE users
          SET refresh_token_hash = NULL,
              refresh_token_expires_at = NULL,
              session_version = session_version + 1
        WHERE id_user = ?`,
      [id]
    );

    // Pengajuan tukar yang masih menunggu tidak boleh menggantung
    // setelah warga dihapus/dinonaktifkan.
    await connection.execute(
      `UPDATE tukar_giliran
          SET status_pengajuan = 'ditolak'
        WHERE (id_pengaju = ? OR id_pengganti = ?) AND status_pengajuan = 'menunggu'`,
      [id, id]
    );

    let mode = 'hard';
    if (totalHistory > 0) {
      mode = 'soft';
      await connection.execute(
        `UPDATE users SET aktif = 0 WHERE id_user = ?`,
        [id]
      );
    } else {
      await connection.execute('DELETE FROM users WHERE id_user = ?', [id]);
    }

    await connection.commit();
    return res.json({
      status: 'ok',
      message:
        mode === 'soft'
          ? `Warga ${user.nama} dinonaktifkan karena memiliki riwayat data.`
          : `Warga ${user.nama} berhasil dihapus.`,
      data: { id, mode },
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

module.exports = { list, detail, create, update, remove };
