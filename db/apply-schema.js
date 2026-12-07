/**
 * Menerapkan schema.sql ke MySQL.
 * Jalankan dari folder api: npm run db:schema
 */
require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');

const host = process.env.DB_HOST || '127.0.0.1';
const port = Number(process.env.DB_PORT || 3306);
const user = process.env.DB_USER || 'root';
const password = process.env.DB_PASSWORD || '';

async function main() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

  const connection = await mysql.createConnection({
    host,
    port,
    user,
    password,
    multipleStatements: true,
  });

  try {
    console.log(`[schema] menerapkan schema ke ${user}@${host}:${port} ...`);
    await connection.query(sql);
    console.log('[schema] selesai. Database "siagaronda" siap.');
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error('[schema] gagal:', error.message);
  console.error('Pastikan MySQL aktif dan kredensial di .env benar.');
  process.exitCode = 1;
});
