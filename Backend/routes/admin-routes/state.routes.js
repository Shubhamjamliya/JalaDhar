const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { requirePermission } = require('../../middleware/roleMiddleware');
const { ROLES } = require('../../utils/constants');
const {
  getAllStates,
  createState,
  updateState,
  toggleStateStatus,
  deleteState,
} = require('../../controllers/adminControllers/stateManagementController');

const canManageZones = requirePermission('zones', ROLES.OPERATIONS_ADMIN);
router.use(authenticate, canManageZones);

router.get('/', getAllStates);
router.post('/', createState);
router.put('/:stateId', updateState);
router.patch('/:stateId/status', toggleStateStatus);
router.delete('/:stateId', deleteState);

module.exports = router;
