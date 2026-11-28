const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { requirePermission } = require('../../middleware/roleMiddleware');
const { ROLES } = require('../../utils/constants');
const {
  getAllZones,
  getZoneById,
  createZone,
  updateZone,
  toggleZoneStatus,
  deleteZone,
  syncVendorsInZone,
  getCityBoundary
} = require('../../controllers/adminControllers/zoneManagementController');

const canManageZones = requirePermission('zones', ROLES.OPERATIONS_ADMIN);

router.use(authenticate, canManageZones);

router.get('/', getAllZones);
router.get('/city-boundary', getCityBoundary);
router.get('/:zoneId', getZoneById);
router.post('/', createZone);
router.put('/:zoneId', updateZone);
router.patch('/:zoneId/status', toggleZoneStatus);
router.delete('/:zoneId', deleteZone);
router.post('/:zoneId/sync-vendors', syncVendorsInZone);

module.exports = router;
