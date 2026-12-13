const pool = require('../config/db');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { dateOnly, todayWib, isValidPeriod } = require('../utils/datetime');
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

async function fetchUserMap(connection, userIds) {
  const map = new Map();
  if (userIds.length === 0) return map;

  const [rows] = await connection.query(
    `SELECT id_user, nama, username
       FROM users
      WHERE id_user IN (?)`,
    [userIds]
  );
  for (const row of rows) map.set(Number(row.id_user), row);
  return map;
}

async function buildRekap(periode) {
  const jadwalRows = await fetchJadwalPeriode(pool, periode);
  const kehadiranMap = await fetchKehadiranMap(
    pool,
    jadwalRows.map((row) => row.id_jadwal)
  );

  const agregat = new Map();
  for (const jadwal of jadwalRows) {
    const pesertaIds = parsePesertaIds(jadwal.peserta_ids);
    for (const userId of pesertaIds) {
      if (!agregat.has(userId)) {
        agregat.set(userId, {
          userId,
          totalTugas: 0,
          hadir: 0,
          izin: 0,
          sakit: 0,
          tidakHadir: 0,
          belumDicatat: 0,
        });
      }
      const row = agregat.get(userId);
      row.totalTugas += 1;

      const kehadiran = kehadiranMap.get(`${jadwal.id_jadwal}:${userId}`);
      if (!kehadiran) row.belumDicatat += 1;
      else if (kehadiran.status_kehadiran === 'hadir') row.hadir += 1;
      else if (kehadiran.status_kehadiran === 'izin') row.izin += 1;
      else if (kehadiran.status_kehadiran === 'sakit') row.sakit += 1;
      else if (kehadiran.status_kehadiran === 'tidak_hadir') row.tidakHadir += 1;
    }
  }

  const userMap = await fetchUserMap(pool, [...agregat.keys()]);
  const data = [...agregat.values()]
    .map((row) => {
      const user = userMap.get(row.userId);
      return {
        userId: row.userId,
        nama: user?.nama || '(warga tidak ditemukan)',
        username: user?.username || '',
        totalTugas: row.totalTugas,
        hadir: row.hadir,
        izin: row.izin,
        sakit: row.sakit,
        tidakHadir: row.tidakHadir,
        belumDicatat: row.belumDicatat,
        persentaseKehadiran: persen(row.hadir, row.totalTugas),
      };
    })
    .sort((a, b) => a.nama.localeCompare(b.nama));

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

  ringkasan.totalJadwal = jadwalRows.length;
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
  const jadwalRows = await fetchJadwalPeriode(pool, periode);
  const kehadiranMap = await fetchKehadiranMap(
    pool,
    jadwalRows.map((row) => row.id_jadwal)
  );

  const allUserIds = new Set();
  for (const jadwal of jadwalRows) {
    for (const userId of parsePesertaIds(jadwal.peserta_ids)) allUserIds.add(userId);
  }
  const userMap = await fetchUserMap(pool, [...allUserIds]);

  const hasil = [];
  for (const jadwal of jadwalRows) {
    const pesertaIds = parsePesertaIds(jadwal.peserta_ids);
    for (const userId of pesertaIds) {
      const user = userMap.get(userId);
      if (!user) continue;
      const kehadiran = kehadiranMap.get(`${jadwal.id_jadwal}:${userId}`);
      hasil.push({
        tanggal: dateOnly(jadwal.tanggal),
        shift: jadwal.shift,
        pos: jadwal.pos,
        jadwalStatus: jadwal.status,
        userId,
        nama: user.nama,
        username: user.username,
        statusKehadiran: kehadiran?.status_kehadiran || null,
      });
    }
  }

  hasil.sort((a, b) => {
    if (a.tanggal !== b.tanggal) return a.tanggal < b.tanggal ? -1 : 1;
    if (a.shift !== b.shift) return a.shift < b.shift ? -1 : 1;
    return a.nama.localeCompare(b.nama);
  });

  return res.json({ status: 'ok', data: hasil });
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
