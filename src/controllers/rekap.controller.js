const pool = require('../config/db');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { todayWib, isValidPeriod } = require('../utils/datetime');
const { toCsv } = require('../utils/csv');
const { parsePesertaIds } = require('../utils/peserta');

function resolvePeriode(value) {
  const periode = value ? String(value).trim() : todayWib().slice(0, 7);
  if (!isValidPeriod(periode)) {
    throw new HttpError(400, 'Format periode harus YYYY-MM, contoh 2026-12.');
  }
  return periode;
}

function persen(hadir, total) {
  if (total <= 0) return 0;
  return Math.round((hadir / total) * 1000) / 10;
}

async function fetchJadwalPeriode(connection, periode) {
  const start = `${periode}-01`;
  const [rows] = await connection.execute(
    `SELECT id_jadwal, tanggal, shift, pos, status, peserta_ids
       FROM jadwal_ronda
      WHERE tanggal >= ? AND tanggal < DATE_ADD(?, INTERVAL 1 MONTH)
      ORDER BY tanggal ASC, shift ASC`,
    [start, start]
  );
  return rows;
}

async function fetchKehadiranMap(connection, jadwalIds) {
  const map = new Map();
  if (jadwalIds.length === 0) return map;

  const [rows] = await connection.query(
    `SELECT id_jadwal, id_user, status_kehadiran
       FROM kehadiran
      WHERE id_jadwal IN (?)`,
    [jadwalIds]
  );
  for (const row of rows) {
    map.set(`${row.id_jadwal}:${row.id_user}`, row);
  }
  return map;
}

// Rekap hanya berupa ringkasan total per periode (SRS 3.7, FR-REK-01/02);
// rincian per warga tidak diminta SRS sehingga tidak dibuat.
async function buildRekap(periode) {
  const jadwalRows = await fetchJadwalPeriode(pool, periode);
  const kehadiranMap = await fetchKehadiranMap(
    pool,
    jadwalRows.map((row) => row.id_jadwal)
  );

  const ringkasan = {
    totalTugas: 0,
    hadir: 0,
    izin: 0,
    sakit: 0,
    tidakHadir: 0,
    belumDicatat: 0,
  };

  for (const jadwal of jadwalRows) {
    const pesertaIds = parsePesertaIds(jadwal.peserta_ids);
    for (const userId of pesertaIds) {
      ringkasan.totalTugas += 1;

      const kehadiran = kehadiranMap.get(`${jadwal.id_jadwal}:${userId}`);
      if (!kehadiran) ringkasan.belumDicatat += 1;
      else if (kehadiran.status_kehadiran === 'hadir') ringkasan.hadir += 1;
      else if (kehadiran.status_kehadiran === 'izin') ringkasan.izin += 1;
      else if (kehadiran.status_kehadiran === 'sakit') ringkasan.sakit += 1;
      else if (kehadiran.status_kehadiran === 'tidak_hadir') ringkasan.tidakHadir += 1;
    }
  }

  ringkasan.totalJadwal = jadwalRows.length;
  ringkasan.persentaseKehadiran = persen(ringkasan.hadir, ringkasan.totalTugas);
  ringkasan.kosong = ringkasan.totalTugas === 0;

  return { periode, ringkasan };
}

const rekap = asyncHandler(async (req, res) => {
  const periode = resolvePeriode(req.query.periode);

  if (String(req.query.format || '').toLowerCase() === 'csv') {
    return exportCsv(req, res, periode);
  }

  const result = await buildRekap(periode);

  return res.json({
    status: 'ok',
    message: result.ringkasan.kosong
      ? `Tidak ada data kehadiran pada periode ${periode}.`
      : undefined,
    data: result,
  });
});


/**
 * Isi CSV untuk disimpan aplikasi pada penyimpanan lokal perangkat.
 * Dipanggil dari GET /api/rekap?periode=YYYY-MM&format=csv.
 */
async function exportCsv(req, res, periode) {
  const result = await buildRekap(periode);

  if (result.ringkasan.kosong) {
    throw new HttpError(
      404,
      `Tidak ada data kehadiran pada periode ${periode}. Berkas rekap tidak dibuat.`
    );
  }

  const rows = [
    [
      'Periode',
      'Total Jadwal',
      'Total Tugas',
      'Hadir',
      'Izin',
      'Sakit',
      'Tidak Hadir',
      'Belum Dicatat',
      'Persentase Kehadiran (%)',
    ],
    [
      result.periode,
      result.ringkasan.totalJadwal,
      result.ringkasan.totalTugas,
      result.ringkasan.hadir,
      result.ringkasan.izin,
      result.ringkasan.sakit,
      result.ringkasan.tidakHadir,
      result.ringkasan.belumDicatat,
      result.ringkasan.persentaseKehadiran,
    ],
  ];

  const csv = `\uFEFF${toCsv(rows)}`;
  const filename = `rekap_ronda_${periode}.csv`;

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('X-Rekap-Periode', periode);
  return res.send(csv);
}

module.exports = { rekap };
