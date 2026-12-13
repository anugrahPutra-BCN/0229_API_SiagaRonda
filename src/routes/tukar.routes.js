const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const controller = require('../controllers/tukar.controller');

const router = express.Router();

router.use(authenticate);

// Endpoint keputusan SRS B.5 no. 21:
//   PUT /tukar-giliran/:id/keputusan
//   Body: { "keputusan": "disetujui" | "ditolak" }
// Keputusan diberikan calon pengganti (FR-TKG-05/08).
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
router.get('/kandidat/:jadwalId', controller.kandidat);
router.get('/:id', controller.detail);

router.post('/', authorize('warga'), controller.create);
router.put('/:id', authorize('warga'), controller.update);
router.put('/:id/keputusan', authorize('warga'), keputusan);
router.delete('/:id', authorize('warga'), controller.remove);

// Alias lama (kompatibilitas klien yang sudah terlanjur memakai):
router.post('/:id/setujui', authorize('warga'), controller.setujui);
router.post('/:id/tolak', authorize('warga'), controller.tolak);

module.exports = router;
