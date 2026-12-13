/**
 * Seed data awal SiagaRonda:
 * - 1 akun Ketua RT (FR-AUTH-02: tidak dibuat lewat register)
 * - 8 akun Warga contoh
 *
 * Jalankan dari folder api:
 *   npm run db:seed
 *   npm run db:seed -- --reset   # set ulang password akun seed
 */
require('dotenv').config();

const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const env = require('../src/config/env');

const RESET = process.argv.includes('--reset');

const ketua = {
  nama: process.env.SEED_KETUA_NAMA || 'Ketua RT',
  username: process.env.SEED_KETUA_USERNAME || 'ketuart',
  password: process.env.SEED_KETUA_PASSWORD || 'KetuaRT123!',
  no_hp: '081200000001',
  alamat: 'Sekretariat RT',
  role: 'ketua_rt',
};

const warga = [
  ['Budi Santoso', 'warga01', '081200000002', 'Blok A No. 1'],
  ['Siti Aminah', 'warga02', '081200000003', 'Blok A No. 2'],
  ['Agus Wijaya', 'warga03', '081200000004', 'Blok B No. 1'],
  ['Dewi Lestari', 'warga04', '081200000005', 'Blok B No. 2'],
  ['Rudi Hartono', 'warga05', '081200000006', 'Blok C No. 1'],
  ['Rina Marlina', 'warga06', '081200000007', 'Blok C No. 2'],
  ['Joko Susilo', 'warga07', '081200000008', 'Blok D No. 1'],
  ['Maya Putri', 'warga08', '081200000009', 'Blok D No. 2'],
].map(([nama, username, no_hp, alamat]) => ({
  nama,
  username,
  password: process.env.SEED_WARGA_PASSWORD || 'Warga123!',
  no_hp,
  alamat,
  role: 'warga',
}));

async function upsertUser(connection, data) {
  const [rows] = await connection.execute(
    'SELECT id_user FROM users WHERE username = ? LIMIT 1',
    [data.username]
  );

  if (rows.length > 0) {
    if (RESET) {
      const hash = await bcrypt.hash(data.password, env.bcryptCost);
      await connection.execute(
        `UPDATE users
            SET password_hash = ?, role = ?, aktif = 1,
                refresh_token_hash = NULL, refresh_token_expires_at = NULL,
                session_version = session_version + 1
          WHERE id_user = ?`,
        [hash, data.role, rows[0].id_user]
      );
      return { ...data, action: 'password direset' };
    }
    return { ...data, action: 'sudah ada' };
  }

  const hash = await bcrypt.hash(data.password, env.bcryptCost);
  await connection.execute(
    `INSERT INTO users (nama, username, password_hash, no_hp, alamat_blok, role)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [data.nama, data.username, hash, data.no_hp, data.alamat, data.role]
  );
  return { ...data, action: 'dibuat' };
}

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'siagaronda',
    timezone: '+07:00',
  });

  try {
    console.log('[seed] menulis akun awal ...');
    const results = [];

    results.push(await upsertUser(connection, ketua));
    for (const data of warga) {
      results.push(await upsertUser(connection, data));
    }

    console.table(
      results.map((item) => ({
        username: item.username,
        role: item.role,
        status: item.action,
      }))
    );

    console.log(`[seed] selesai. ${results.length} akun diproses.`);
    console.log('[seed] Segera ganti password default sebelum demo/pengumpulan.');
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error('[seed] gagal:', error.message);
  console.error('Impor db/schema.sql ke MySQL dulu (phpMyAdmin atau mysql < db/schema.sql), lalu jalankan ulang.');
  process.exitCode = 1;
});
