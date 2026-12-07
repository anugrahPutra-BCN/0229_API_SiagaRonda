const pool = require('../config/db');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { dateOnly, todayWib, isValidPeriod } = require('../utils/datetime');
const { toCsv } = require('../utils/csv');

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

async function buildRekap(periode) {
  const start = `${periode}-01`;

  const [rows] = await pool.execute(
    `SELECT u.id AS user_id, u.nama, u.username,
            COUNT(DISTINCT jp.jadwal_id) AS total_tugas,
            SUM(CASE WHEN k.status = 'hadir' THEN 1 ELSE 0 END) AS hadir,
            SUM(CASE WHEN k.status = 'izin' THEN 1 ELSE 0 END) AS izin,
            SUM(CASE WHEN k.status = 'sakit' THEN 1 ELSE 0 END) AS sakit,
            SUM(CASE WHEN k.status = 'tidak_hadir' THEN 1 ELSE 0 END) AS tidak_hadir,
            SUM(CASE WHEN k.id IS NULL THEN 1 ELSE 0 END) AS belum_dicatat
       FROM jadwal_peserta jp
       JOIN jadwal_ronda j ON j.id = jp.jadwal_id
       JOIN users u ON u.id = jp.user_id
       LEFT JOIN kehadiran k
         ON k.jadwal_id = jp.jadwal_id AND k.user_id = jp.user_id
      WHERE jp.tanggal >= ? AND jp.tanggal < DATE_ADD(?, INTERVAL 1 MONTH)
      GROUP BY u.id, u.nama, u.username
      ORDER BY u.nama ASC`,
    [start, start]
  );

  const [jadwalRows] = await pool.execute(
    `SELECT COUNT(DISTINCT jp.jadwal_id) AS total
       FROM jadwal_peserta jp
       JOIN jadwal_ronda j ON j.id = jp.jadwal_id
      WHERE jp.tanggal >= ? AND jp.tanggal < DATE_ADD(?, INTERVAL 1 MONTH)`,
    [start, start]
  );

  const data = rows.map((row) => {
    const totalTugas = Number(row.total_tugas);
    const hadir = Number(row.hadir);
    return {
      userId: row.user_id,
      nama: row.nama,
      username: row.username,
      totalTugas,
      hadir,
      izin: Number(row.izin),
      sakit: Number(row.sakit),
      tidakHadir: Number(row.tidak_hadir),
      belumDicatat: Number(row.belum_dicatat),
      persentaseKehadiran: persen(hadir, totalTugas),
    };
  });

  const ringkasan = data.reduce(
    (acc, row) => ({
      totalTugas: acc.totalTugas + row.totalTugas,
      hadir: acc.hadir + row.hadir,
      izin: acc.izin + row.izin,
      sakit: acc.sakit + row.sakit,
      tidakHadir: acc.tidakHadir + row.tidakHadir,
      belumDicatat: acc.belumDicatat + row.belumDicatat,
    }),
    {
      totalTugas: 0,
      hadir: 0,
      izin: 0,
      sakit: 0,
      tidakHadir: 0,
      belumDicatat: 0,
    }
  );

  ringkasan.totalJadwal = Number(jadwalRows[0]?.total || 0);
  ringkasan.persentaseKehadiran = persen(ringkasan.hadir, ringkasan.totalTugas);
  ringkasan.kosong = ringkasan.totalTugas === 0;

  return { periode, data, ringkasan };
}

const rekap = asyncHandler(async (req, res) => {
  const periode = resolvePeriode(req.query.periode);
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
 * GET /api/rekap/detail?periode=YYYY-MM
 * Rincian setiap penugasan pada periode, termasuk status kehadirannya.
 */
const detail = asyncHandler(async (req, res) => {
  const periode = resolvePeriode(req.query.periode);
  const start = `${periode}-01`;

  const [rows] = await pool.execute(
    `SELECT j.tanggal, j.shift, j.pos, j.status AS jadwal_status,
            u.id AS user_id, u.nama, u.username,
            k.status AS status_kehadiran, k.catatan
       FROM jadwal_peserta jp
       JOIN jadwal_ronda j ON j.id = jp.jadwal_id
       JOIN users u ON u.id = jp.user_id
       LEFT JOIN kehadiran k
         ON k.jadwal_id = jp.jadwal_id AND k.user_id = jp.user_id
      WHERE jp.tanggal >= ? AND jp.tanggal < DATE_ADD(?, INTERVAL 1 MONTH)
      ORDER BY j.tanggal ASC, j.shift ASC, u.nama ASC`,
    [start, start]
  );

  return res.json({
    status: 'ok',
    data: rows.map((row) => ({
      tanggal: dateOnly(row.tanggal),
      shift: row.shift,
      pos: row.pos,
      jadwalStatus: row.jadwal_status,
      userId: row.user_id,
      nama: row.nama,
      username: row.username,
      statusKehadiran: row.status_kehadiran,
      catatan: row.catatan,
    })),
  });
});

/**
 * GET /api/rekap/export?periode=YYYY-MM
 * Menghasilkan CSV untuk disimpan aplikasi pada penyimpanan lokal perangkat.
 */
const exportCsv = asyncHandler(async (req, res) => {
  const periode = resolvePeriode(req.query.periode);
  const result = await buildRekap(periode);

  if (result.ringkasan.kosong) {
    throw new HttpError(
      404,
      `Tidak ada data kehadiran pada periode ${periode}. Berkas rekap tidak dibuat.`
    );
  }

  const rows = [
    [
      'Nama',
      'Username',
      'Total Tugas',
      'Hadir',
      'Izin',
      'Sakit',
      'Tidak Hadir',
      'Belum Dicatat',
      'Persentase Kehadiran (%)',
    ],
    ...result.data.map((row) => [
      row.nama,
      row.username,
      row.totalTugas,
      row.hadir,
      row.izin,
      row.sakit,
      row.tidakHadir,
      row.belumDicatat,
      row.persentaseKehadiran,
    ]),
    [
      'TOTAL',
      '',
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
});

module.exports = { rekap, detail, exportCsv };
