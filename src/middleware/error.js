const HttpError = require('../utils/http-error');

function notFound(req, res) {
  res.status(404).json({
    status: 'error',
    message: `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan.`,
  });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(error, _req, res, _next) {
  if (error instanceof HttpError) {
    return res.status(error.status).json({
      status: 'error',
      message: error.message,
    });
  }

  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({
      status: 'error',
      message: 'Format JSON pada body permintaan tidak valid.',
    });
  }

  if (error.type === 'entity.too.large') {
    return res.status(413).json({
      status: 'error',
      message: 'Ukuran permintaan terlalu besar.',
    });
  }

  if (error.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      status: 'error',
      message:
        'Data bentrok dengan data yang sudah ada. Periksa kembali jadwal atau username.',
    });
  }

  if (error.code === 'ER_ROW_IS_REFERENCED_2') {
    return res.status(409).json({
      status: 'error',
      message: 'Data masih dipakai oleh data lain sehingga tidak dapat dihapus.',
    });
  }

  console.error('[error]', error);
  return res.status(500).json({
    status: 'error',
    message: 'Terjadi kesalahan pada server.',
  });
}

module.exports = { notFound, errorHandler };
