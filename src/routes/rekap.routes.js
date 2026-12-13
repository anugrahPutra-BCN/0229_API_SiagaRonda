const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const controller = require('../controllers/rekap.controller');

const router = express.Router();

router.use(authenticate, authorize('ketua_rt'));

router.get('/', controller.rekap);

module.exports = router;
