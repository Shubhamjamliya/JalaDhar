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
const { isVendor, isVendorOrAdmin, requirePermission } = require('../../middleware/roleMiddleware');

// Expert endpoints
router.get('/status', authenticate, isVendor, getExpertAgreementStatus);
router.post('/accept', authenticate, isVendor, afterSuccess(onActivated), acceptExpertAgreement);
router.get('/download-pdf', authenticate, isVendorOrAdmin, downloadExpertAgreementPdf);

// Admin audit & edit endpoints
router.get('/admin/logs', authenticate, requirePermission('agreement-logs'), getAdminExpertAgreementLogs);
router.get('/admin/current', authenticate, requirePermission('policies'), getAdminCurrentExpertAgreement);
router.put('/admin/update', authenticate, requirePermission('policies'), updateAdminExpertAgreement);

module.exports = router;
