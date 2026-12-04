const NotificationCampaign = require('../../models/NotificationCampaign');
const {
  previewCampaignAudience,
  dispatchAdminNotificationCampaign
} = require('../../services/adminNotificationService');
const { logAdminActivity } = require('../../services/auditLogger');

/**
 * POST /api/admin/notifications/preview
 */
const previewNotificationAudience = async (req, res) => {
  try {
    const {
      targetRole = 'VENDOR',
      vendorStatus = 'ALL',
      userSegment = 'ALL',
      state = null,
      city = null,
      specificRecipientIds = []
    } = req.body || {};

    const preview = await previewCampaignAudience({
      targetRole,
      vendorStatus,
      userSegment,
      state,
      city,
      specificRecipientIds
    });

    return res.json({
      success: true,
      data: preview
    });
  } catch (error) {
    console.error('Preview notification audience error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to preview notification audience',
      error: error.message
    });
  }
};

/**
 * POST /api/admin/notifications/send
 */
const sendCustomNotification = async (req, res) => {
  try {
    const {
      title,
      body,
      type = 'ADMIN_ANNOUNCEMENT',
      actionUrl = null,
      sendEmail = false,
      targetRole = 'VENDOR',
      filters = {},
      saveAsTemplate = false,
      templateName = null
    } = req.body || {};

    if (!title || !String(title).trim() || !body || !String(body).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Notification title and message body are required'
      });
    }

    if (!['VENDOR', 'USER', 'BOTH'].includes(targetRole)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid targetRole. Must be VENDOR, USER, or BOTH'
      });
    }

    if (!['ADMIN_ANNOUNCEMENT', 'ONBOARDING_REMINDER', 'CUSTOM_BROADCAST'].includes(type)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid notification type'
      });
    }

    if (saveAsTemplate && (!templateName || !String(templateName).trim())) {
      return res.status(400).json({
        success: false,
        message: 'Template name is required when saving a template'
      });
    }

    const result = await dispatchAdminNotificationCampaign({
      title,
      body,
      type,
      actionUrl,
      sendEmail: Boolean(sendEmail),
      targetRole,
      filters,
      saveAsTemplate,
      templateName,
      adminId: req.admin?._id || req.userId
    });

    if (req.admin?._id || req.userId) {
      logAdminActivity({
        req,
        adminId: req.admin?._id || req.userId,
        action: 'SEND_CUSTOM_NOTIFICATION',
        module: 'OPERATIONS',
        targetEntity: 'NotificationCampaign',
        targetId: result.campaign._id.toString(),
        targetLabel: result.campaign.title,
        newState: result.stats
      }).catch(() => {});
    }

    return res.status(201).json({
      success: true,
      message: result.stats.targetedCount > 0
        ? `Notification sent to ${result.stats.targetedCount} recipient(s)`
        : 'No matching recipients found for the selected filters',
      data: {
        campaign: result.campaign,
        stats: result.stats
      }
    });
  } catch (error) {
    console.error('Send custom notification error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to send custom notification',
      error: error.message
    });
  }
};

/**
 * GET /api/admin/notifications/campaigns
 */
const getNotificationCampaigns = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const skip = (page - 1) * limit;

    const query = { isTemplate: { $ne: true } };
    if (req.query.targetRole && ['VENDOR', 'USER', 'BOTH'].includes(req.query.targetRole)) {
      query.targetRole = req.query.targetRole;
    }

    const [campaigns, total] = await Promise.all([
      NotificationCampaign.find(query)
        .populate('createdBy', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      NotificationCampaign.countDocuments(query)
    ]);

    return res.json({
      success: true,
      data: {
        campaigns,
        pagination: {
          currentPage: page,
          totalPages: Math.ceil(total / limit),
          total
        }
      }
    });
  } catch (error) {
    console.error('Get notification campaigns error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to load campaign history',
      error: error.message
    });
  }
};

/**
 * GET /api/admin/notifications/templates
 */
const getNotificationTemplates = async (req, res) => {
  try {
    const templates = await NotificationCampaign.find({ isTemplate: true })
      .sort({ createdAt: -1 })
      .lean();

    return res.json({
      success: true,
      data: { templates }
    });
  } catch (error) {
    console.error('Get notification templates error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to load notification templates',
      error: error.message
    });
  }
};

/**
 * POST /api/admin/notifications/templates
 */
const createNotificationTemplate = async (req, res) => {
  try {
    const {
      templateName,
      title,
      body,
      type = 'ADMIN_ANNOUNCEMENT',
      actionUrl = null,
      sendEmail = false,
      targetRole = 'VENDOR',
      filters = {}
    } = req.body || {};

    if (!templateName || !String(templateName).trim() || !title || !String(title).trim() || !body || !String(body).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Template name, title, and message body are required'
      });
    }

    const template = await NotificationCampaign.create({
      templateName: String(templateName).trim(),
      title: String(title).trim(),
      body: String(body).trim(),
      type,
      actionUrl: actionUrl ? String(actionUrl).trim() : null,
      sendEmail: Boolean(sendEmail),
      targetRole,
      filters,
      status: 'TEMPLATE',
      isTemplate: true,
      createdBy: req.admin?._id || req.userId || null
    });

    return res.status(201).json({
      success: true,
      message: 'Notification template saved',
      data: { template }
    });
  } catch (error) {
    console.error('Create notification template error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to save notification template',
      error: error.message
    });
  }
};

/**
 * DELETE /api/admin/notifications/templates/:templateId
 */
const deleteNotificationTemplate = async (req, res) => {
  try {
    const deleted = await NotificationCampaign.findOneAndDelete({
      _id: req.params.templateId,
      isTemplate: true
    });
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Template not found'
      });
    }
    return res.json({
      success: true,
      message: 'Template deleted'
    });
  } catch (error) {
    console.error('Delete notification template error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete template',
      error: error.message
    });
  }
};

module.exports = {
  previewNotificationAudience,
  sendCustomNotification,
  getNotificationCampaigns,
  getNotificationTemplates,
  createNotificationTemplate,
  deleteNotificationTemplate
};
