const express = require('express');
const router = express.Router();
const { afterSuccess, onActivated } = require('../../services/expertOnboardingEmailService');
const {
  getExpertAgreementStatus,
  acceptExpertAgreement,
  downloadExpertAgreementPdf,
  getAdminExpertAgreementLogs,
  getAdminCurrentExpertAgreement,
  updateAdminExpertAgreement
} = require('../../controllers/vendorControllers/expertAgreementController');
const { authenticate } = require('../../middleware/authMiddleware');
const { authorize, isVendor, isVendorOrAdmin } = require('../../middleware/roleMiddleware');

// Expert endpoints
router.get('/status', authenticate, isVendor, getExpertAgreementStatus);
router.post('/accept', authenticate, isVendor, afterSuccess(onActivated), acceptExpertAgreement);
router.get('/download-pdf', authenticate, isVendorOrAdmin, downloadExpertAgreementPdf);

// Admin audit & edit endpoints
router.get('/admin/logs', authenticate, authorize('ADMIN', 'SUPER_ADMIN', 'SUPPORT_ADMIN', 'OPERATIONS_ADMIN', 'QC_ADMIN'), getAdminExpertAgreementLogs);
router.get('/admin/current', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), getAdminCurrentExpertAgreement);
router.put('/admin/update', authenticate, authorize('ADMIN', 'SUPER_ADMIN'), updateAdminExpertAgreement);

module.exports = router;
