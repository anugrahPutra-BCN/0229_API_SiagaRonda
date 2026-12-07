const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const controller = require('../controllers/kehadiran.controller');

const router = express.Router();

router.use(authenticate);

router.get('/saya', controller.listOwn);
router.get('/jadwal/:jadwalId', authorize('ketua_rt'), controller.byJadwal);
router.get('/', authorize('ketua_rt'), controller.list);
router.get('/:id', controller.detail);
router.post('/', authorize('ketua_rt'), controller.create);
router.put('/:id', authorize('ketua_rt'), controller.update);
router.delete('/:id', authorize('ketua_rt'), controller.remove);

module.exports = router;
