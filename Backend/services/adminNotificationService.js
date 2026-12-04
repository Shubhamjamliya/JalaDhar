const mongoose = require('mongoose');
const Vendor = require('../models/Vendor');
const User = require('../models/User');
const Booking = require('../models/Booking');
const Notification = require('../models/Notification');
const FCMToken = require('../models/FCMToken');
const NotificationCampaign = require('../models/NotificationCampaign');
const { sendPushNotification } = require('./firebaseAdmin');
const { getRoomName } = require('./notificationService');
const { sendAdminCustomNotificationEmail } = require('./emailService');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalizeValidEmail = (email) => {
  if (!email || typeof email !== 'string') return null;
  const trimmed = email.trim().toLowerCase();
  return EMAIL_PATTERN.test(trimmed) ? trimmed : null;
};

const collectUniqueEmailTargets = (allTargets) => {
  const seen = new Set();
  const list = [];
  for (const entry of allTargets) {
    const email = normalizeValidEmail(entry?.doc?.email);
    if (!email || seen.has(email)) continue;
    seen.add(email);
    list.push({ ...entry, email });
  }
  return list;
};

const escapeRegex = (val) => String(val).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const renderTemplateText = (template, recipient) => {
  if (!template) return '';
  const name = recipient?.name || 'Partner';
  const city = recipient?.district || recipient?.address?.city || recipient?.state || '';
  return String(template)
    .replace(/\{\{\s*name\s*\}\}/gi, name)
    .replace(/\{\{\s*city\s*\}\}/gi, city);
};

const hasTemplateTokens = (str) => /\{\{\s*(name|city)\s*\}\}/i.test(String(str || ''));

/**
 * Resolve target Vendor & User documents matching Admin filters.
 */
async function resolveTargetRecipients({
  targetRole = 'VENDOR',
  vendorStatus = 'ALL',
  userSegment = 'ALL',
  state = null,
  city = null,
  specificRecipientIds = []
}) {
  const validIds = (Array.isArray(specificRecipientIds) ? specificRecipientIds : [])
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  let vendors = [];
  let users = [];

  const includeVendors = targetRole === 'VENDOR' || targetRole === 'BOTH';
  const includeUsers = targetRole === 'USER' || targetRole === 'BOTH';

  if (includeVendors) {
    const vQuery = { isActive: { $ne: false } };

    if (validIds.length > 0) {
      vQuery._id = { $in: validIds };
    } else {
      switch (vendorStatus) {
        case 'INCOMPLETE':
          vQuery.verificationStatus = 'INCOMPLETE';
          break;
        case 'PENDING_REVIEW':
          vQuery.isApproved = false;
          vQuery.verificationStatus = { $in: ['APPLICATION_SUBMITTED', 'PENDING', 'MORE_DOCS_NEEDED'] };
          break;
        case 'VERIFIED_PENDING_AGREEMENT':
          vQuery.verificationStatus = 'VERIFIED_PENDING_AGREEMENT';
          break;
        case 'ACTIVE':
          vQuery.isApproved = true;
          vQuery.verificationStatus = { $in: ['ACTIVATED', 'APPROVED'] };
          break;
        case 'ALL':
        default:
          break;
      }

      if (state && String(state).trim()) {
        const stateRx = new RegExp(`^${escapeRegex(state)}$`, 'i');
        vQuery.$and = vQuery.$and || [];
        vQuery.$and.push({ $or: [{ state: stateRx }, { 'address.state': stateRx }] });
      }
      if (city && String(city).trim()) {
        const cityRx = new RegExp(escapeRegex(city), 'i');
        vQuery.$and = vQuery.$and || [];
        vQuery.$and.push({ $or: [{ district: cityRx }, { 'address.city': cityRx }, { 'address.district': cityRx }] });
      }
    }

    vendors = await Vendor.find(vQuery)
      .select('_id name email district state address.city address.state verificationStatus')
      .lean();
  }

  if (includeUsers) {
    const uQuery = { isActive: { $ne: false } };

    if (validIds.length > 0) {
      uQuery._id = { $in: validIds };
    } else {
      if (userSegment === 'NO_BOOKINGS' || userSegment === 'HAS_BOOKINGS') {
        const bookedUserIds = await Booking.distinct('user', { user: { $ne: null } });
        uQuery._id = userSegment === 'NO_BOOKINGS' ? { $nin: bookedUserIds } : { $in: bookedUserIds };
      } else if (userSegment === 'INCOMPLETE_PROFILE') {
        uQuery.$and = uQuery.$and || [];
        uQuery.$and.push({
          $or: [
            { email: null },
            { email: '' },
            { 'address.state': { $in: [null, ''] } },
            { 'address.city': { $in: [null, ''] } }
          ]
        });
      }

      if (state && String(state).trim()) {
        const stateRx = new RegExp(`^${escapeRegex(state)}$`, 'i');
        uQuery['address.state'] = stateRx;
      }
      if (city && String(city).trim()) {
        const cityRx = new RegExp(escapeRegex(city), 'i');
        uQuery.$and = uQuery.$and || [];
        uQuery.$and.push({ $or: [{ 'address.city': cityRx }, { 'address.district': cityRx }] });
      }
    }

    users = await User.find(uQuery)
      .select('_id name email address.city address.state')
      .lean();
  }

  return { vendors, users };
}

/**
 * Preview recipient counts and FCM push reachability before dispatching a campaign.
 */
async function previewCampaignAudience(filters) {
  const { vendors, users } = await resolveTargetRecipients(filters);
  const vendorIds = vendors.map((v) => v._id);
  const userIds = users.map((u) => u._id);

  const [vendorPushUsers, userPushUsers] = await Promise.all([
    vendorIds.length > 0
      ? FCMToken.distinct('userId', { userId: { $in: vendorIds }, userModel: 'Vendor', isActive: true })
      : [],
    userIds.length > 0
      ? FCMToken.distinct('userId', { userId: { $in: userIds }, userModel: 'User', isActive: true })
      : []
  ]);

  const uniqueEmails = collectUniqueEmailTargets([
    ...vendors.map((doc) => ({ doc, model: 'Vendor' })),
    ...users.map((doc) => ({ doc, model: 'User' }))
  ]);

  return {
    vendorCount: vendors.length,
    userCount: users.length,
    totalRecipients: vendors.length + users.length,
    reachablePushCount: vendorPushUsers.length + userPushUsers.length,
    reachableEmailCount: uniqueEmails.length
  };
}

/**
 * Dispatch a configurable Push + In-App notification campaign to selected Vendor/User audiences.
 */
async function dispatchAdminNotificationCampaign({
  title,
  body,
  type = 'ADMIN_ANNOUNCEMENT',
  actionUrl = null,
  sendEmail = false,
  targetRole = 'VENDOR',
  filters = {},
  saveAsTemplate = false,
  templateName = null,
  adminId = null,
  io = null
}) {
  const { vendors, users } = await resolveTargetRecipients({
    targetRole,
    vendorStatus: filters.vendorStatus || 'ALL',
    userSegment: filters.userSegment || 'ALL',
    state: filters.state || null,
    city: filters.city || null,
    specificRecipientIds: filters.specificRecipientIds || []
  });

  const campaign = await NotificationCampaign.create({
    title: String(title).trim(),
    body: String(body).trim(),
    type,
    actionUrl: actionUrl ? String(actionUrl).trim() : null,
    sendEmail: Boolean(sendEmail),
    targetRole,
    filters: {
      vendorStatus: filters.vendorStatus || 'ALL',
      userSegment: filters.userSegment || 'ALL',
      state: filters.state || null,
      city: filters.city || null,
      specificRecipientIds: Array.isArray(filters.specificRecipientIds) ? filters.specificRecipientIds : []
    },
    stats: {
      targetedCount: vendors.length + users.length,
      vendorTargeted: vendors.length,
      userTargeted: users.length
    },
    status: 'SENT',
    createdBy: adminId || null
  });

  if (saveAsTemplate && templateName && String(templateName).trim()) {
    await NotificationCampaign.create({
      title: String(title).trim(),
      body: String(body).trim(),
      type,
      actionUrl: actionUrl ? String(actionUrl).trim() : null,
      sendEmail: Boolean(sendEmail),
      targetRole,
      filters: campaign.filters,
      status: 'TEMPLATE',
      isTemplate: true,
      templateName: String(templateName).trim(),
      createdBy: adminId || null
    });
  }

  let activeIO = io;
  if (!activeIO) {
    try {
      const { getIO } = require('../sockets');
      activeIO = typeof getIO === 'function' ? getIO() : null;
    } catch (_) {
      activeIO = null;
    }
  }

  const allTargets = [
    ...vendors.map((v) => ({ doc: v, model: 'Vendor' })),
    ...users.map((u) => ({ doc: u, model: 'User' }))
  ];

  if (allTargets.length === 0) {
    return { campaign, stats: campaign.stats };
  }

  // 1. Insert In-App Notifications in batches + emit Socket.io events
  let inAppCreated = 0;
  const BATCH_SIZE = 200;

  for (let i = 0; i < allTargets.length; i += BATCH_SIZE) {
    const slice = allTargets.slice(i, i + BATCH_SIZE);
    const docsToInsert = slice.map(({ doc, model }) => ({
      recipient: doc._id,
      recipientModel: model,
      type,
      title: renderTemplateText(title, doc),
      message: renderTemplateText(body, doc),
      actionUrl: actionUrl || (model === 'Vendor' ? '/vendor/dashboard' : '/user/dashboard'),
      relatedEntity: {
        entityType: model,
        entityId: doc._id
      },
      metadata: {
        campaignId: campaign._id.toString(),
        link: actionUrl || (model === 'Vendor' ? '/vendor/dashboard' : '/user/dashboard')
      }
    }));

    const inserted = await Notification.insertMany(docsToInsert, { ordered: false });
    inAppCreated += inserted.length;

    if (activeIO) {
      inserted.forEach((notif) => {
        try {
          const room = getRoomName(notif.recipientModel, notif.recipient.toString());
          const payload = {
            id: notif._id.toString(),
            _id: notif._id.toString(),
            recipient: notif.recipient.toString(),
            recipientModel: notif.recipientModel,
            type: notif.type,
            title: notif.title,
            message: notif.message,
            relatedEntity: notif.relatedEntity,
            actionUrl: notif.actionUrl,
            isRead: false,
            createdAt: notif.createdAt,
            metadata: notif.metadata
          };
          activeIO.to(room).emit('new_notification', payload);
          activeIO.to(notif.recipient.toString()).emit('new_notification', payload);
        } catch (socketErr) {
          console.warn('[AdminNotification] Socket emit warning:', socketErr.message);
        }
      });
    }
  }

  // 2. Dispatch FCM Push Notifications in batches
  const vendorIds = vendors.map((v) => v._id);
  const userIds = users.map((u) => u._id);

  const fcmDocs = await FCMToken.find({
    isActive: true,
    $or: [
      ...(vendorIds.length ? [{ userModel: 'Vendor', userId: { $in: vendorIds } }] : []),
      ...(userIds.length ? [{ userModel: 'User', userId: { $in: userIds } }] : [])
    ]
  }).select('userId userModel token').lean();

  let pushSent = 0;
  let pushFailed = 0;
  const invalidTokensAll = [];
  const personalized = hasTemplateTokens(title) || hasTemplateTokens(body);

  if (fcmDocs.length > 0) {
    if (!personalized) {
      // Static text: multicast in chunks of 500 tokens
      const uniqueTokens = [...new Set(fcmDocs.map((d) => d.token))];
      const defaultLink = actionUrl || (targetRole === 'USER' ? '/user/dashboard' : '/vendor/dashboard');
      for (let i = 0; i < uniqueTokens.length; i += 500) {
        const chunk = uniqueTokens.slice(i, i + 500);
        const res = await sendPushNotification(chunk, {
          title: String(title).trim(),
          body: String(body).trim(),
          data: {
            type,
            campaignId: campaign._id.toString(),
            link: defaultLink,
            actionUrl: defaultLink
          }
        });
        pushSent += res.successCount || 0;
        pushFailed += res.failureCount || 0;
        if (Array.isArray(res.invalidTokens) && res.invalidTokens.length > 0) {
          invalidTokensAll.push(...res.invalidTokens);
        }
      }
    } else {
      // Personalized text: group tokens per recipient and dispatch concurrently in chunks of 20
      const targetMap = new Map();
      allTargets.forEach(({ doc, model }) => {
        targetMap.set(`${model}:${doc._id.toString()}`, { doc, model, tokens: [] });
      });
      fcmDocs.forEach((t) => {
        const entry = targetMap.get(`${t.userModel}:${t.userId.toString()}`);
        if (entry) entry.tokens.push(t.token);
      });
      const tokenRecipients = Array.from(targetMap.values()).filter((e) => e.tokens.length > 0);
      for (let i = 0; i < tokenRecipients.length; i += 20) {
        const batch = tokenRecipients.slice(i, i + 20);
        const results = await Promise.all(
          batch.map((entry) => {
            const link = actionUrl || (entry.model === 'Vendor' ? '/vendor/dashboard' : '/user/dashboard');
            return sendPushNotification([...new Set(entry.tokens)], {
              title: renderTemplateText(title, entry.doc),
              body: renderTemplateText(body, entry.doc),
              data: {
                type,
                campaignId: campaign._id.toString(),
                link,
                actionUrl: link
              }
            });
          })
        );
        results.forEach((res) => {
          pushSent += res.successCount || 0;
          pushFailed += res.failureCount || 0;
          if (Array.isArray(res.invalidTokens) && res.invalidTokens.length > 0) {
            invalidTokensAll.push(...res.invalidTokens);
          }
        });
      }
    }
  }

  if (invalidTokensAll.length > 0) {
    await FCMToken.removeInvalidTokens([...new Set(invalidTokensAll)]);
  }

  let emailEligible = 0;
  let emailSent = 0;
  let emailFailed = 0;

  if (sendEmail) {
    const emailTargets = collectUniqueEmailTargets(allTargets);
    emailEligible = emailTargets.length;
    for (let i = 0; i < emailTargets.length; i += 10) {
      const batch = emailTargets.slice(i, i + 10);
      const settled = await Promise.allSettled(
        batch.map((entry) => {
          const link = actionUrl || (entry.model === 'Vendor' ? '/vendor/dashboard' : '/user/dashboard');
          return sendAdminCustomNotificationEmail({
            email: entry.email,
            name: entry.doc?.name || 'Partner',
            title: renderTemplateText(title, entry.doc),
            body: renderTemplateText(body, entry.doc),
            type,
            actionUrl: link,
            recipientModel: entry.model
          });
        })
      );
      settled.forEach((outcome) => {
        if (outcome.status === 'fulfilled' && outcome.value?.success !== false) {
          emailSent += 1;
        } else {
          emailFailed += 1;
        }
      });
    }
  }

  // Update onboarding reminder metadata for INCOMPLETE vendors when applicable
  if (type === 'ONBOARDING_REMINDER' && vendorIds.length > 0) {
    await Vendor.updateMany(
      { _id: { $in: vendorIds }, verificationStatus: 'INCOMPLETE' },
      {
        $set: { lastOnboardingReminderAt: new Date() },
        $inc: { onboardingReminderCount: 1 }
      }
    );
  }

  campaign.stats = {
    targetedCount: allTargets.length,
    vendorTargeted: vendors.length,
    userTargeted: users.length,
    inAppCreated,
    pushTokensCount: fcmDocs.length,
    pushSent,
    pushFailed,
    emailEligible,
    emailSent,
    emailFailed
  };
  campaign.status = pushFailed > 0 && pushSent === 0 && inAppCreated === 0 && emailSent === 0 ? 'FAILED' : 'SENT';
  await campaign.save();

  return { campaign, stats: campaign.stats };
}

module.exports = {
  resolveTargetRecipients,
  previewCampaignAudience,
  dispatchAdminNotificationCampaign
};
