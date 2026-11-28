const express = require('express');
const router = express.Router();
const { listActiveZones, detectZone } = require('../controllers/zoneController');

// Public zone routes used by customer discovery and vendor onboarding
router.get('/active', listActiveZones);
router.get('/detect', detectZone);

module.exports = router;
