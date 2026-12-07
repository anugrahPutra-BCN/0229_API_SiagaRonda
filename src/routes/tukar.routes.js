const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const controller = require('../controllers/tukar.controller');

const router = express.Router();

router.use(authenticate);

router.get('/', controller.list);
router.get('/kandidat/:jadwalId', controller.kandidat);
router.get('/:id', controller.detail);

router.post('/', authorize('warga'), controller.create);
router.put('/:id', authorize('warga'), controller.update);
router.delete('/:id', authorize('warga'), controller.remove);
router.post('/:id/setujui', authorize('warga'), controller.setujui);
router.post('/:id/tolak', authorize('warga'), controller.tolak);

module.exports = router;
