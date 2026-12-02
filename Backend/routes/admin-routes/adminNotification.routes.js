const express = require('express');
const router = express.Router();
const {
  previewNotificationAudience,
  sendCustomNotification,
  getNotificationCampaigns,
  getNotificationTemplates,
  createNotificationTemplate,
  deleteNotificationTemplate
} = require('../../controllers/adminControllers/adminNotificationController');
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin } = require('../../middleware/roleMiddleware');

router.post('/preview', authenticate, isAdmin, previewNotificationAudience);
router.post('/send', authenticate, isAdmin, sendCustomNotification);
router.get('/campaigns', authenticate, isAdmin, getNotificationCampaigns);
router.get('/templates', authenticate, isAdmin, getNotificationTemplates);
router.post('/templates', authenticate, isAdmin, createNotificationTemplate);
router.delete('/templates/:templateId', authenticate, isAdmin, deleteNotificationTemplate);

module.exports = router;
