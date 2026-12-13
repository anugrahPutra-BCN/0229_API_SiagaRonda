require('dotenv').config();

const express = require('express');
const cors = require('cors');
const pool = require('./config/db');

const authRoutes = require('./routes/auth.routes');
const wargaRoutes = require('./routes/warga.routes');
const jadwalRoutes = require('./routes/jadwal.routes');
const kehadiranRoutes = require('./routes/kehadiran.routes');
const tukarRoutes = require('./routes/tukar.routes');
const catatanRoutes = require('./routes/catatan.routes');
const rekapRoutes = require('./routes/rekap.routes');
const { notFound, errorHandler } = require('./middleware/error');

const app = express();

app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'siagaronda-api',
    version: '1.0.0',
    time: new Date().toISOString(),
  });
});

app.get('/health/db', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    res.status(503).json({
      status: 'error',
      database: 'disconnected',
      message: 'Database tidak dapat dijangkau.',
    });
  }
});

// Path endpoint mengikuti SRS B.5 (tanpa prefix). Prefix /api
// tetap dilayani untuk kompatibilitas klien yang sudah ada;
// keduanya menunjuk router yang sama.
const routeMounts = [
  ['/auth', authRoutes],
  ['/api/auth', authRoutes],
  ['/warga', wargaRoutes],
  ['/api/warga', wargaRoutes],
  ['/jadwal', jadwalRoutes],
  ['/api/jadwal', jadwalRoutes],
  ['/kehadiran', kehadiranRoutes],
  ['/api/kehadiran', kehadiranRoutes],
  ['/tukar-giliran', tukarRoutes],
  ['/api/tukar-giliran', tukarRoutes],
  ['/tukar', tukarRoutes],
  ['/api/tukar', tukarRoutes],
  ['/catatan', catatanRoutes],
  ['/api/catatan', catatanRoutes],
  ['/rekap', rekapRoutes],
  ['/api/rekap', rekapRoutes],
];
for (const [mountPath, router] of routeMounts) {
  app.use(mountPath, router);
}

app.use(notFound);
app.use(errorHandler);

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => {
    console.log(`[api] SiagaRonda berjalan di http://localhost:${port}`);
  });
}

module.exports = app;
