const pool = require('../config/db');
const { verifyAccessToken } = require('../utils/jwt');

/**
 * Memastikan request memiliki access token yang valid dan sesinya masih aktif.
 *
 * JWT sendiri bersifat stateless, sehingga tanpa pemeriksaan tambahan access
 * token lama tetap berlaku sampai kedaluwarsa. Karena itu setiap request
 * membandingkan klaim `ver` dengan `users.session_version`. Nilai itu dinaikkan
 * saat login, refresh token, logout, ganti password, dan penonaktifan akun,
 * sehingga token dari sesi lama langsung ditolak.
 */
async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({
      status: 'error',
      code: 'TOKEN_MISSING',
      message: 'Token akses tidak ditemukan.',
    });
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (error) {
    const expired = error.name === 'TokenExpiredError';
    return res.status(401).json({
      status: 'error',
      code: expired ? 'ACCESS_TOKEN_EXPIRED' : 'ACCESS_TOKEN_INVALID',
      message: expired
        ? 'Token akses sudah kedaluwarsa. Kirim refreshToken ke /api/auth/refresh; bila tidak tersimpan, login ulang.'
        : 'Token akses tidak valid.',
    });
  }

  try {
    const [rows] = await pool.execute(
      `SELECT id, nama, username, role, is_active, deleted_at, session_version
         FROM users WHERE id = ? LIMIT 1`,
      [payload.sub]
    );
    const user = rows[0];

    if (!user || user.is_active !== 1 || user.deleted_at !== null) {
      return res.status(401).json({
        status: 'error',
        code: 'ACCOUNT_INACTIVE',
        message: 'Akun tidak aktif.',
      });
    }

    if (Number(payload.ver || 0) !== Number(user.session_version)) {
      return res.status(401).json({
        status: 'error',
        code: 'SESSION_REVOKED',
        message: 'Sesi sudah berakhir. Silakan login kembali.',
      });
    }

    // Pakai data terbaru dari database agar perubahan role langsung berlaku.
    req.user = {
      ...payload,
      role: user.role,
      username: user.username,
      nama: user.nama,
      ver: Number(user.session_version),
    };
    return next();
  } catch (error) {
    return next(error);
  }
}

/** Membatasi endpoint berdasarkan role (contoh: 'ketua_rt', 'warga'). */
function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        status: 'error',
        message: 'Anda tidak memiliki hak akses untuk aksi ini.',
      });
    }
    return next();
  };
}

module.exports = { authenticate, authorize };
