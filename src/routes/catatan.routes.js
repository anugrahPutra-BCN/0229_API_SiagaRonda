const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const controller = require('../controllers/catatan.controller');

const router = express.Router();

router.use(authenticate);

router.get('/', controller.list);
router.get('/:id', controller.detail);
router.post('/', authorize('warga'), controller.create);
router.put('/:id', authorize('warga'), controller.update);
router.delete('/:id', authorize('warga'), controller.remove);

module.exports = router;
