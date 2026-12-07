/**
 * Utilitas daftar peserta jadwal.
 *
 * Peserta disimpan pada kolom JSON `jadwal_ronda.peserta_ids` agar
 * jumlah tabel tetap lima sesuai SRS. MariaDB mengembalikan kolom JSON
 * sebagai string, sedangkan MySQL 8 / mysql2 dapat mengembalikannya
 * sebagai array, sehingga keduanya perlu ditangani.
 */

function normalizeIds(value) {
  const ids = Array.isArray(value) ? value : [];
  return [
    ...new Set(
      ids
        .map((item) => Number(item))
        .filter((item) => Number.isInteger(item) && item > 0)
    ),
  ];
}

function parsePesertaIds(value) {
  if (Array.isArray(value)) return normalizeIds(value);
  if (typeof value === 'string' && value.trim()) {
    try {
      return normalizeIds(JSON.parse(value));
    } catch {
      return [];
    }
  }
  return [];
}

function toJsonPeserta(ids) {
  return JSON.stringify(normalizeIds(ids));
}

module.exports = { parsePesertaIds, toJsonPeserta, normalizeIds };
