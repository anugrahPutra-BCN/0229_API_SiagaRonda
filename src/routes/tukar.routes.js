const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const controller = require('../controllers/tukar.controller');

const router = express.Router();

router.use(authenticate);

function keputusan(req, res, next) {
  const nilai = String(req.body?.keputusan || '').trim().toLowerCase();

  if (nilai === 'disetujui' || nilai === 'setujui') {
    return controller.setujui(req, res, next);
  }
  if (nilai === 'ditolak' || nilai === 'tolak') {
    return controller.tolak(req, res, next);
  }
  return res.status(400).json({
    status: 'error',
    message: "Body wajib berisi keputusan: 'disetujui' atau 'ditolak'.",
  });
}

router.get('/', controller.list);
router.post('/', authorize('warga'), controller.create);
router.put('/:id', authorize('warga'), controller.update);
router.put('/:id/keputusan', authorize('warga'), keputusan);
router.delete('/:id', authorize('warga'), controller.remove);

module.exports = router;
