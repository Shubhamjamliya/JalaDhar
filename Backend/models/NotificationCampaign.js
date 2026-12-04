const mongoose = require('mongoose');

const notificationCampaignSchema = new mongoose.Schema({
  title: {
    type: String,
    required: [true, 'Notification title is required'],
    trim: true,
    maxlength: 140
  },
  body: {
    type: String,
    required: [true, 'Notification message is required'],
    trim: true,
    maxlength: 1000
  },
  type: {
    type: String,
    enum: ['ADMIN_ANNOUNCEMENT', 'ONBOARDING_REMINDER', 'CUSTOM_BROADCAST'],
    default: 'ADMIN_ANNOUNCEMENT'
  },
  actionUrl: {
    type: String,
    trim: true,
    default: null
  },
  sendEmail: {
    type: Boolean,
    default: false
  },
  targetRole: {
    type: String,
    enum: ['VENDOR', 'USER', 'BOTH'],
    required: true
  },
  filters: {
    vendorStatus: {
      type: String,
      enum: ['INCOMPLETE', 'PENDING_REVIEW', 'VERIFIED_PENDING_AGREEMENT', 'ACTIVE', 'ALL'],
      default: 'ALL'
    },
    userSegment: {
      type: String,
      enum: ['ALL', 'NO_BOOKINGS', 'HAS_BOOKINGS', 'INCOMPLETE_PROFILE'],
      default: 'ALL'
    },
    state: {
      type: String,
      trim: true,
      default: null
    },
    city: {
      type: String,
      trim: true,
      default: null
    },
    specificRecipientIds: [{
      type: mongoose.Schema.Types.ObjectId
    }]
  },
  stats: {
    targetedCount: { type: Number, default: 0 },
    vendorTargeted: { type: Number, default: 0 },
    userTargeted: { type: Number, default: 0 },
    inAppCreated: { type: Number, default: 0 },
    pushTokensCount: { type: Number, default: 0 },
    pushSent: { type: Number, default: 0 },
    pushFailed: { type: Number, default: 0 },
    emailEligible: { type: Number, default: 0 },
    emailSent: { type: Number, default: 0 },
    emailFailed: { type: Number, default: 0 }
  },
  status: {
    type: String,
    enum: ['SENT', 'PARTIAL', 'FAILED', 'TEMPLATE'],
    default: 'SENT'
  },
  isTemplate: {
    type: Boolean,
    default: false,
    index: true
  },
  templateName: {
    type: String,
    trim: true,
    default: null
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null
  }
}, {
  timestamps: true
});

notificationCampaignSchema.index({ isTemplate: 1, createdAt: -1 });
notificationCampaignSchema.index({ targetRole: 1, createdAt: -1 });

module.exports = mongoose.model('NotificationCampaign', notificationCampaignSchema);
