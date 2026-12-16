const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const {
  getAllVendors,
  getPendingVendors,
  getVendorDetails,
  approveVendor,
  rejectVendor,
  deactivateVendor,
  activateVendor,
  assignVendorKYC,
  requestVendorCorrection,
  updateVendorZones
} = require('../../controllers/adminControllers/vendorManagementController');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, isSuperAdmin, canApproveVendors, canManageZones, requireAnyPermission } = require('../../middleware/roleMiddleware');

const { setVendorStatus, setUserStatus, grantActivation } = require('../../controllers/adminControllers/accountStatusController');

// Validation rules
const rejectVendorValidation = [
  body('rejectionReason')
    .trim()
    .notEmpty()
    .withMessage('Rejection reason is required')
    .isLength({ min: 10, max: 500 })
    .withMessage('Rejection reason must be between 10 and 500 characters')
];

const { afterSuccess, onAssigned, onActivated } = require('../../services/expertOnboardingEmailService');

router.patch('/vendors/:id/account-status', authenticate, isSuperAdmin, setVendorStatus);
router.patch('/users/:id/account-status', authenticate, isSuperAdmin, setUserStatus);
router.patch('/vendors/:vendorId/grant-activation', authenticate, canApproveVendors, afterSuccess(onActivated), grantActivation);

const canViewVendors = requireAnyPermission('vendors', 'approvals', 'payments', 'reports');

// Routes
// Get all vendors
router.get('/vendors', authenticate, canViewVendors, getAllVendors);

// Get pending vendors
router.get('/vendors/pending', authenticate, canViewVendors, getPendingVendors);

// Get vendor details
router.get('/vendors/:vendorId', authenticate, canViewVendors, getVendorDetails);

// Assign / Reassign vendor KYC
router.patch('/vendors/:vendorId/assign', authenticate, isSuperAdmin, afterSuccess(onAssigned), assignVendorKYC);

// Ask the expert to correct one section and resubmit
router.patch('/vendors/:vendorId/request-correction', authenticate, canApproveVendors, requestVendorCorrection);

// Approve vendor (Requires can_approve_vendors clearance)
router.patch('/vendors/:vendorId/approve', authenticate, canApproveVendors, approveVendor);

// Reject vendor (Requires can_approve_vendors clearance)
router.patch('/vendors/:vendorId/reject', authenticate, canApproveVendors, rejectVendorValidation, rejectVendor);

// Deactivate vendor
router.patch('/vendors/:vendorId/deactivate', authenticate, canApproveVendors, deactivateVendor);

// Activate vendor
router.patch('/vendors/:vendorId/activate', authenticate, canApproveVendors, activateVendor);

// Assign / update vendor service zones
router.patch('/vendors/:vendorId/zones', authenticate, canManageZones, updateVendorZones);

module.exports = router;

