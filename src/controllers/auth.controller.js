const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  hashToken,
  tokenExpiryDate,
  secondsUntilExpiry,
} = require('../utils/jwt');

function publicUser(row) {
  return {
    id: row.id,
    nama: row.nama,
    username: row.username,
    no_hp: row.no_hp,
    alamat: row.alamat,
    role: row.role,
  };
}

function buildAuthResponse(user) {
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  return {
    tokenType: 'Bearer',
    accessToken,
    refreshToken,
    expiresIn: secondsUntilExpiry(accessToken),
    refreshExpiresIn: secondsUntilExpiry(refreshToken),
    user: publicUser(user),
  };
}

/**
 * Menyimpan satu sesi aktif per akun pada kolom `users`.
 * Login baru menggantikan sesi lama (single active session) sekaligus
 * menaikkan `session_version` agar access token sesi lama langsung ditolak.
 */
async function storeRefreshToken(connection, userId, token, sessionVersion) {
  await connection.execute(
    `UPDATE users
        SET refresh_token_hash = ?, refresh_token_expires_at = ?, session_version = ?
      WHERE id = ?`,
    [hashToken(token), tokenExpiryDate(token), sessionVersion, userId]
  );
}

/**
 * POST /api/auth/login
 * Body: { username, password }
 */
async function login(req, res, next) {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  if (!username || !password) {
    return res.status(400).json({
      status: 'error',
      message: 'Username dan password wajib diisi.',
    });
  }

  const connection = await pool.getConnection();
  try {
    const [rows] = await connection.execute(
      `SELECT id, nama, username, password_hash, no_hp, alamat, role,
              is_active, deleted_at, session_version
         FROM users WHERE username = ? LIMIT 1`,
      [username]
    );
    const user = rows[0];

    const passwordValid = user
      ? await bcrypt.compare(password, user.password_hash)
      : false;

    if (!user || !passwordValid || user.is_active !== 1 || user.deleted_at !== null) {
      return res.status(401).json({
        status: 'error',
        message: 'Username atau password salah.',
      });
    }

    const nextVersion = Number(user.session_version || 0) + 1;
    user.session_version = nextVersion;
    const response = buildAuthResponse(user);
    await storeRefreshToken(connection, user.id, response.refreshToken, nextVersion);

    return res.json({ status: 'ok', data: response });
  } catch (error) {
    return next(error);
  } finally {
    connection.release();
  }
}

/**
 * POST /api/auth/refresh
 * Body: { refreshToken }
 * Merotasi refresh token: token lama dicabut, token baru diterbitkan.
 */
async function refresh(req, res, next) {
  const token = String(req.body?.refreshToken || '').trim();
  if (!token) {
    return res.status(400).json({
      status: 'error',
      message: 'Refresh token wajib dikirim.',
    });
  }

  let payload;
  try {
    payload = verifyRefreshToken(token);
  } catch (error) {
    return res.status(401).json({
      status: 'error',
      message: 'Refresh token tidak valid atau sudah kedaluwarsa.',
    });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT id, nama, username, no_hp, alamat, role, is_active, deleted_at,
              refresh_token_hash, refresh_token_expires_at, session_version
         FROM users WHERE id = ? LIMIT 1 FOR UPDATE`,
      [payload.sub]
    );
    const user = rows[0];
    const expired =
      !user?.refresh_token_expires_at ||
      new Date(user.refresh_token_expires_at).getTime() <= Date.now();

    if (
      !user ||
      user.is_active !== 1 ||
      user.deleted_at !== null ||
      user.refresh_token_hash !== hashToken(token) ||
      Number(payload.ver || 0) !== Number(user.session_version) ||
      expired
    ) {
      await connection.rollback();
      return res.status(401).json({
        status: 'error',
        message: 'Refresh token sudah tidak berlaku. Silakan login kembali.',
      });
    }

    const nextVersion = Number(user.session_version || 0) + 1;
    user.session_version = nextVersion;
    const response = buildAuthResponse(user);
    await storeRefreshToken(connection, user.id, response.refreshToken, nextVersion);

    await connection.commit();
    return res.json({ status: 'ok', data: response });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
}

/**
 * POST /api/auth/logout
 * Body: { refreshToken }
 * Mencabut refresh token di server agar tidak bisa dipakai lagi.
 */
async function logout(req, res, next) {
  const token = String(req.body?.refreshToken || '').trim();

  if (!token) {
    return res.status(400).json({
      status: 'error',
      message: 'Refresh token wajib dikirim.',
    });
  }

  try {
    verifyRefreshToken(token);
  } catch (error) {
    // Token sudah tidak valid; tidak ada yang perlu dicabut.
    return res.json({ status: 'ok', message: 'Logout berhasil.' });
  }

  try {
    await pool.execute(
      `UPDATE users
          SET refresh_token_hash = NULL,
              refresh_token_expires_at = NULL,
              session_version = session_version + 1
        WHERE refresh_token_hash = ?`,
      [hashToken(token)]
    );
    return res.json({ status: 'ok', message: 'Logout berhasil.' });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/auth/me
 * Memerlukan header Authorization: Bearer <accessToken>.
 */
async function me(req, res, next) {
  try {
    const [rows] = await pool.execute(
      `SELECT id, nama, username, no_hp, alamat, role, is_active, deleted_at,
              session_version
         FROM users WHERE id = ? LIMIT 1`,
      [req.user.sub]
    );
    const user = rows[0];

    if (
      !user ||
      user.is_active !== 1 ||
      user.deleted_at !== null ||
      Number(req.user.ver || 0) !== Number(user.session_version)
    ) {
      return res.status(401).json({
        status: 'error',
        message: 'Sesi sudah berakhir. Silakan login kembali.',
      });
    }

    return res.json({ status: 'ok', data: publicUser(user) });
  } catch (error) {
    return next(error);
  }
}

module.exports = { login, refresh, logout, me };
