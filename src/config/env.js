require('dotenv').config();

const crypto = require('node:crypto');

/**
 * Secret JWT wajib berasal dari environment. Di production
 * nilai yang kosong adalah error fatal; di development
 * dibuat secret acak sementara (token hangus saat restart)
 * supaya tidak ada secret tetap yang tertulis di kode.
 */
function secretFromEnv(name) {
  const value = process.env[name];
  if (value) return value;

  if (process.env.NODE_ENV === 'production') {
    throw new Error(`${name} wajib diisi di environment server.`);
  }

  console.warn(
    `[api] ${name} belum diisi; memakai secret sementara. ` +
      'Isi variabel tersebut di .env agar token tetap berlaku setelah restart.'
  );
  return crypto.randomBytes(32).toString('hex');
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  bcryptCost: Number(process.env.BCRYPT_COST || 10),
  jwt: {
    accessSecret: secretFromEnv('JWT_ACCESS_SECRET'),
    refreshSecret: secretFromEnv('JWT_REFRESH_SECRET'),
    accessExpires: process.env.JWT_ACCESS_EXPIRES || '15m',
    refreshExpires: process.env.JWT_REFRESH_EXPIRES || '7d',
    issuer: 'siagaronda-api',
  },
};

module.exports = env;
