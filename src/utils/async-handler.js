/**
 * Membungkus handler async agar error otomatis diteruskan ke error handler
 * Express tanpa perlu try/catch di setiap controller.
 */
module.exports = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);
