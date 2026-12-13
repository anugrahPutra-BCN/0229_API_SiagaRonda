/**
 * Konstanta domain terpusat — satu sumber untuk nilai ENUM
 * dan label tampilan. Label mengikuti SRS (mis. "Shift 1",
 * "Terjadwal"); nilai ENUM adalah bentuk mesinnya.
 */

const JADWAL_SHIFTS = ['shift_1', 'shift_2'];

const JADWAL_STATUSES = ['terjadwal', 'selesai', 'dibatalkan'];

const SHIFT_LABELS = {
  shift_1: 'Shift 1 (21.00–24.00)',
  shift_2: 'Shift 2 (00.00–03.00)',
};

const KEHADIRAN_STATUSES = ['hadir', 'izin', 'sakit', 'tidak_hadir'];

const KEHADIRAN_STATUS_LABELS = {
  hadir: 'Hadir',
  izin: 'Izin',
  sakit: 'Sakit',
  tidak_hadir: 'Tidak Hadir',
};

const TUKAR_STATUSES = ['menunggu', 'disetujui', 'ditolak'];

module.exports = {
  JADWAL_SHIFTS,
  JADWAL_STATUSES,
  SHIFT_LABELS,
  KEHADIRAN_STATUSES,
  KEHADIRAN_STATUS_LABELS,
  TUKAR_STATUSES,
};
