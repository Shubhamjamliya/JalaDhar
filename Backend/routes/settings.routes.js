const express = require('express');
const router = express.Router();
const { getPublicSettings, updateSetting } = require('../controllers/settingsController');
const { authenticate } = require('../middleware/authMiddleware');
const { requirePermission } = require('../middleware/roleMiddleware');

router.get('/', getPublicSettings);
router.put('/', authenticate, requirePermission('settings'), updateSetting);

module.exports = router;
