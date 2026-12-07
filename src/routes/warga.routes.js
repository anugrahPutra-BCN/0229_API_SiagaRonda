const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const controller = require('../controllers/warga.controller');

const router = express.Router();

router.use(authenticate, authorize('ketua_rt'));

router.get('/', controller.list);
router.post('/', controller.create);
router.get('/:id', controller.detail);
router.put('/:id', controller.update);
router.delete('/:id', controller.remove);

module.exports = router;
