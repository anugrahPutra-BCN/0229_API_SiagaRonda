const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const controller = require('../controllers/jadwal.controller');

const router = express.Router();

router.get('/saya', authenticate, controller.listOwn);
router.get('/', authenticate, authorize('ketua_rt'), controller.list);
router.get('/:id', authenticate, controller.detail);
router.post('/', authenticate, authorize('ketua_rt'), controller.create);
router.put('/:id', authenticate, authorize('ketua_rt'), controller.update);
router.delete('/:id', authenticate, authorize('ketua_rt'), controller.remove);

module.exports = router;
