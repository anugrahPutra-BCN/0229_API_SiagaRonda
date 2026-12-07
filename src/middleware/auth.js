const { verifyAccessToken } = require('../utils/jwt');

/**
 * Memastikan request memiliki access token yang valid.
 * Menyimpan payload token di `req.user`.
 */
function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({
      status: 'error',
      message: 'Token akses tidak ditemukan.',
    });
  }

  try {
    req.user = verifyAccessToken(token);
    return next();
  } catch (error) {
    return res.status(401).json({
      status: 'error',
      message:
        error.name === 'TokenExpiredError'
          ? 'Token akses sudah kedaluwarsa.'
          : 'Token akses tidak valid.',
    });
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
