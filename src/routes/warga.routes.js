const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const controller = require('../controllers/warga.controller');

const router = express.Router();

router.use(authenticate);

router.get('/', controller.list);
router.get('/:id', authorize('ketua_rt'), controller.detail);
router.post('/', authorize('ketua_rt'), controller.create);
router.put('/:id', authorize('ketua_rt'), controller.update);
router.delete('/:id', authorize('ketua_rt'), controller.remove);

module.exports = router;
