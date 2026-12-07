const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function pad(value) {
  return String(value).padStart(2, '0');
}

/**
 * mysql2 mengembalikan DATE/DATETIME sebagai Date. Nilai tersebut
 * digeser ke WIB agar penulisan tanggal konsisten dengan zona aplikasi.
 */
function shifted(value) {
  if (value instanceof Date) {
    return new Date(value.getTime() + WIB_OFFSET_MS);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function dateOnly(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  const d = shifted(value);
  if (!d) return null;
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function dateTime(value) {
  if (value === null || value === undefined) return null;
  if (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
  ) {
    return value;
  }
  const d = shifted(value);
  if (!d) return null;
  return `${dateOnly(value)} ${pad(d.getUTCHours())}:${pad(
    d.getUTCMinutes()
  )}:${pad(d.getUTCSeconds())}`;
}

/** Tanggal hari ini menurut WIB, format YYYY-MM-DD. */
function todayWib() {
  const d = new Date(Date.now() + WIB_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(
    d.getUTCDate()
  )}`;
}

function isValidDateOnly(input) {
  if (typeof input !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input)) {
    return false;
  }
  const d = new Date(`${input}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === input;
}

function isValidPeriod(input) {
  return typeof input === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(input);
}

/** Menerima ISO / 'YYYY-MM-DD HH:mm:ss' dan mengembalikan format MySQL. */
function normalizeDateTime(input) {
  if (typeof input !== 'string' || !input.trim()) return null;
  const value = input.trim();

  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
    return value;
  }

  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?/.test(value)) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return null;
    return dateTime(d);
  }

  return null;
}

module.exports = {
  dateOnly,
  dateTime,
  todayWib,
  isValidDateOnly,
  isValidPeriod,
  normalizeDateTime,
};
