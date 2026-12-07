const HttpError = require('./http-error');

function parseId(value, label = 'ID') {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, `${label} tidak valid.`);
  }
  return id;
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function requireText(value, label, { min = 1, max = 255 } = {}) {
  const result = text(value);
  if (result.length < min) {
    throw new HttpError(400, `${label} wajib diisi minimal ${min} karakter.`);
  }
  if (result.length > max) {
    throw new HttpError(400, `${label} maksimal ${max} karakter.`);
  }
  return result;
}

function optionalText(value, label, { max = 255 } = {}) {
  if (value === undefined || value === null) return undefined;
  const result = text(value);
  if (result.length > max) {
    throw new HttpError(400, `${label} maksimal ${max} karakter.`);
  }
  return result;
}

function requireEnum(value, allowed, label) {
  if (!allowed.includes(value)) {
    throw new HttpError(
      400,
      `${label} harus salah satu dari: ${allowed.join(', ')}.`
    );
  }
  return value;
}

module.exports = { parseId, text, requireText, optionalText, requireEnum };
