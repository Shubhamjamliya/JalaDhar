const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { requirePermission } = require('../../middleware/roleMiddleware');
const { ROLES } = require('../../utils/constants');
const {
  getAllCities,
  createCity,
  updateCity,
  toggleCityStatus,
  deleteCity,
} = require('../../controllers/adminControllers/cityManagementController');

const canManageZones = requirePermission('zones', ROLES.OPERATIONS_ADMIN);
router.use(authenticate, canManageZones);

router.get('/', getAllCities);
router.post('/', createCity);
router.put('/:cityId', updateCity);
router.patch('/:cityId/status', toggleCityStatus);
router.delete('/:cityId', deleteCity);

module.exports = router;
