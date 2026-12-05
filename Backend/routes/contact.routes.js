const express = require('express');
const {
  submitInquiry,
  getInquiries,
  getInquiryStats,
  updateInquiryStatus,
  deleteInquiry,
  getNearestExperts,
  offerExpert,
  cancelExpertOffer
} = require('../controllers/contactInquiryController');
const { authenticate, optionalAuth } = require('../middleware/authMiddleware');
const { isInquiryAdmin } = require('../middleware/roleMiddleware');

// ── Public Router: POST /api/contact ─────────────────────────────────────────
const publicRouter = express.Router();
// Logged-in customers are linked to their request, so admin can arrange an expert for them
publicRouter.post('/', optionalAuth, submitInquiry);

// ── Admin Router: /api/admin/inquiries ───────────────────────────────────────
const adminRouter = express.Router();
adminRouter.use(authenticate, isInquiryAdmin);

adminRouter.get('/', getInquiries);
adminRouter.get('/stats', getInquiryStats);
adminRouter.get('/:id/nearest-experts', getNearestExperts);
adminRouter.post('/:id/offer', offerExpert);
adminRouter.delete('/:id/offer', cancelExpertOffer);
adminRouter.patch('/:id', updateInquiryStatus);
adminRouter.delete('/:id', deleteInquiry);

module.exports = {
  publicRouter,
  adminRouter
};
