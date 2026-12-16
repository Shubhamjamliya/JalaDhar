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
const { requirePermission } = require('../../middleware/roleMiddleware');

const canNotify = requirePermission('notifications');

router.post('/preview', authenticate, canNotify, previewNotificationAudience);
router.post('/send', authenticate, canNotify, sendCustomNotification);
router.get('/campaigns', authenticate, canNotify, getNotificationCampaigns);
router.get('/templates', authenticate, canNotify, getNotificationTemplates);
router.post('/templates', authenticate, canNotify, createNotificationTemplate);
router.delete('/templates/:templateId', authenticate, canNotify, deleteNotificationTemplate);

module.exports = router;
