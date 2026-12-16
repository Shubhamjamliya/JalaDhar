const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, isFinanceAdmin, requirePermission } = require('../../middleware/roleMiddleware');

const {
  getDashboardStats,
  getRevenueAnalytics,
  getBookingTrends,
  getUserGrowthMetrics,
  getPaymentAnalytics,
  getGeographicAnalysis,
  getSidebarCounts
} = require('../../controllers/adminControllers/adminDashboardController');

const isOperationsAdmin = requirePermission('bookings');
const isUserAdmin = requirePermission('users');
const isReportAdmin = requirePermission('reports');

// All routes require admin authentication
router.use(authenticate, isAdmin);

router.get('/stats', getDashboardStats);
router.get('/sidebar-counts', getSidebarCounts);
router.get('/revenue', isFinanceAdmin, getRevenueAnalytics);
router.get('/bookings/trends', isOperationsAdmin, getBookingTrends);
router.get('/users/growth', isUserAdmin, getUserGrowthMetrics);
router.get('/payments/analytics', isFinanceAdmin, getPaymentAnalytics);
router.get('/geographic-analysis', isReportAdmin, getGeographicAnalysis);

module.exports = router;
