const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user.id_user ?? user.id),
      type: 'access',
      role: user.role,
      username: user.username,
      nama: user.nama,
      ver: Number(user.session_version || 0),
    },
    env.jwt.accessSecret,
    { expiresIn: env.jwt.accessExpires, issuer: env.jwt.issuer }
  );
}

function signRefreshToken(user) {
  return jwt.sign(
    {
      sub: String(user.id_user ?? user.id),
      type: 'refresh',
      jti: crypto.randomUUID(),
      ver: Number(user.session_version || 0),
    },
    env.jwt.refreshSecret,
    { expiresIn: env.jwt.refreshExpires, issuer: env.jwt.issuer }
  );
}

function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.jwt.accessSecret, {
    issuer: env.jwt.issuer,
  });
  if (payload.type !== 'access') {
    throw new Error('Tipe token tidak valid.');
  }
  return payload;
}

function verifyRefreshToken(token) {
  const payload = jwt.verify(token, env.jwt.refreshSecret, {
    issuer: env.jwt.issuer,
  });
  if (payload.type !== 'refresh') {
    throw new Error('Tipe token tidak valid.');
  }
  return payload;
}

/** Refresh token disimpan sebagai hash SHA-256, bukan teks asli. */
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** Ambil waktu kedaluwarsa token dalam bentuk Date. */
function tokenExpiryDate(token) {
  const decoded = jwt.decode(token);
  if (!decoded || !decoded.exp) {
    throw new Error('Token tidak memiliki waktu kedaluwarsa.');
  }
  return new Date(decoded.exp * 1000);
}

/** Sisa umur token dalam detik. */
function secondsUntilExpiry(token) {
  const decoded = jwt.decode(token);
  return Math.max(0, decoded.exp - Math.floor(Date.now() / 1000));
}

module.exports = {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  hashToken,
  tokenExpiryDate,
  secondsUntilExpiry,
};
