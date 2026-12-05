const mongoose = require('mongoose');
const ContactInquiry = require('../models/ContactInquiry');
const Admin = require('../models/Admin');
const { sendNotification } = require('../services/notificationService');
const { sendContactInquiryAdminEmail } = require('../services/emailService');
const User = require('../models/User');
const Vendor = require('../models/Vendor');
const { getRoadDistances } = require('../services/roadDistanceService');
const { getDefaultRadiusKm, getEffectiveRadiusKm, waitlistFilter } = require('../services/serviceRadiusService');
const { getOfferValidDays } = require('../services/expertOfferService');
const { calculateDistance } = require('../utils/distanceCalculator');
const { extractLatLng } = require('../utils/geoZoneUtils');

/**
 * Public: Submit a new contact inquiry from the landing page
 * POST /api/contact
 */
const submitInquiry = async (req, res) => {
  try {
    const { name, mobile, email, userType, message, inquiryCategory, locationContext } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Full name is required' });
    }
    if (!mobile || !mobile.trim()) {
      return res.status(400).json({ success: false, message: 'Mobile number is required' });
    }
    if (!email || !email.trim()) {
      return res.status(400).json({ success: false, message: 'Email address is required' });
    }
    if (!message || !message.trim()) {
      return res.status(400).json({ success: false, message: 'Message cannot be empty' });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address' });
    }

    const cleanMobile = mobile.replace(/\D/g, '');
    if (cleanMobile.length < 10) {
      return res.status(400).json({ success: false, message: 'Please provide a valid 10-digit mobile number' });
    }

    const validCategory = ['EXPANSION_REQUEST', 'NO_EXPERT_NEARBY'].includes(inquiryCategory) ? inquiryCategory : 'GENERAL';
    const parsedLocation = locationContext && typeof locationContext === 'object'
      ? {
          city: locationContext.city ? String(locationContext.city).trim().slice(0, 120) : null,
          state: locationContext.state ? String(locationContext.state).trim().slice(0, 120) : null,
          address: locationContext.address ? String(locationContext.address).trim().slice(0, 300) : null,
          lat: typeof locationContext.lat === 'number' ? locationContext.lat : (locationContext.lat ? Number(locationContext.lat) : null),
          lng: typeof locationContext.lng === 'number' ? locationContext.lng : (locationContext.lng ? Number(locationContext.lng) : null)
        }
      : undefined;

    const inquiry = await ContactInquiry.create({
      name: name.trim(),
      mobile: cleanMobile.slice(-10),
      email: email.trim().toLowerCase(),
      userType: userType || 'Customer / User',
      inquiryCategory: validCategory,
      ...(parsedLocation ? { locationContext: parsedLocation } : {}),
      message: message.trim(),
      user: req.userRole === 'USER' ? req.userId : null,
      ipAddress: req.ip || req.connection?.remoteAddress || ''
    });

    // 1. Dispatch Email Notification to Admin (non-blocking)
    sendContactInquiryAdminEmail({ inquiry })
      .then(res => console.log('📧 Contact inquiry alert email dispatched'))
      .catch(err => console.error('Failed to send admin inquiry email:', err.message));

    // 2. Dispatch In-App Notification to all active Super Admins / Support Admins
    try {
      const activeAdmins = await Admin.find({ isActive: { $ne: false } }).select('_id name email');
      for (const admin of activeAdmins) {
        await sendNotification({
          recipient: admin._id,
          recipientModel: 'Admin',
          type: 'NEW_CONTACT_INQUIRY',
          title: validCategory === 'EXPANSION_REQUEST'
            ? `Expansion Request: ${parsedLocation?.city || parsedLocation?.state || inquiry.name}`
            : validCategory === 'NO_EXPERT_NEARBY'
              ? `No Expert Nearby: ${parsedLocation?.city || parsedLocation?.state || inquiry.name}`
              : `New Inquiry: ${inquiry.name}`,
          message: `${inquiry.name} (${inquiry.userType}) sent a message: "${inquiry.message.slice(0, 80)}${inquiry.message.length > 80 ? '...' : ''}"`,
          relatedEntity: {
            entityType: 'ContactInquiry',
            entityId: inquiry._id
          },
          actionUrl: '/admin/inquiries',
          metadata: {
            inquiryId: inquiry._id.toString(),
            name: inquiry.name,
            mobile: inquiry.mobile,
            email: inquiry.email,
            userType: inquiry.userType,
            link: '/admin/inquiries'
          }
        }).catch(notifErr => console.error('Admin notification dispatch error:', notifErr.message));
      }
    } catch (notifErr) {
      console.warn('Could not dispatch in-app notifications to admins:', notifErr.message);
    }

    res.status(201).json({
      success: true,
      message: 'Your message has been received. Our team will get back to you shortly.',
      data: {
        id: inquiry._id,
        createdAt: inquiry.createdAt
      }
    });
  } catch (error) {
    console.error('Contact inquiry submission error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to submit inquiry. Please try again or reach us directly via phone or WhatsApp.',
      error: error.message
    });
  }
};

/**
 * Admin: Get all contact inquiries with pagination, status filter, and search
 * GET /api/admin/inquiries
 */
const getInquiries = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 15));
    const skip = (page - 1) * limit;
    const { status, search, userType, inquiryCategory } = req.query;

    const query = {};

    if (status && status !== 'ALL') {
      query.status = status.toUpperCase();
    }

    if (userType && userType !== 'ALL') {
      query.userType = userType;
    }

    if (inquiryCategory && inquiryCategory !== 'ALL') {
      query.inquiryCategory = inquiryCategory;
    }

    if (search && search.trim()) {
      const s = search.trim();
      query.$or = [
        { name: { $regex: s, $options: 'i' } },
        { email: { $regex: s, $options: 'i' } },
        { mobile: { $regex: s, $options: 'i' } },
        { message: { $regex: s, $options: 'i' } }
      ];
    }

    const [inquiries, total] = await Promise.all([
      ContactInquiry.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('respondedBy', 'name email')
        .populate('expertOffer.vendor', 'name phone expertId')
        .lean(),
      ContactInquiry.countDocuments(query)
    ]);

    res.json({
      success: true,
      data: inquiries,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('Get inquiries error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch contact inquiries',
      error: error.message
    });
  }
};

/**
 * Admin: Get stats for inquiries (Total, New, Contacted, Resolved)
 * GET /api/admin/inquiries/stats
 */
const getInquiryStats = async (req, res) => {
  try {
    const [total, newCount, contactedCount, resolvedCount] = await Promise.all([
      ContactInquiry.countDocuments(),
      ContactInquiry.countDocuments({ status: 'NEW' }),
      ContactInquiry.countDocuments({ status: 'CONTACTED' }),
      ContactInquiry.countDocuments({ status: 'RESOLVED' })
    ]);

    res.json({
      success: true,
      data: {
        total,
        new: newCount,
        contacted: contactedCount,
        resolved: resolvedCount
      }
    });
  } catch (error) {
    console.error('Get inquiry stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch inquiry stats',
      error: error.message
    });
  }
};

/**
 * Admin: Update inquiry status and notes
 * PATCH /api/admin/inquiries/:id
 */
const updateInquiryStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, adminNotes } = req.body;

    const inquiry = await ContactInquiry.findById(id);
    if (!inquiry) {
      return res.status(404).json({ success: false, message: 'Inquiry not found' });
    }

    if (status) {
      inquiry.status = status;
      if (status === 'CONTACTED' || status === 'RESOLVED') {
        inquiry.respondedAt = new Date();
        inquiry.respondedBy = req.userId || null;
      }
    }

    if (adminNotes !== undefined) {
      inquiry.adminNotes = adminNotes;
    }

    await inquiry.save();

    res.json({
      success: true,
      message: 'Inquiry updated successfully',
      data: inquiry
    });
  } catch (error) {
    console.error('Update inquiry error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update inquiry',
      error: error.message
    });
  }
};

/**
 * Admin: Delete inquiry
 * DELETE /api/admin/inquiries/:id
 */
const deleteInquiry = async (req, res) => {
  try {
    const { id } = req.params;
    const inquiry = await ContactInquiry.findByIdAndDelete(id);
    if (!inquiry) {
      return res.status(404).json({ success: false, message: 'Inquiry not found' });
    }

    res.json({
      success: true,
      message: 'Inquiry deleted successfully'
    });
  } catch (error) {
    console.error('Delete inquiry error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete inquiry',
      error: error.message
    });
  }
};

const NOT_READY_STATUSES = ['INCOMPLETE', 'APPLICATION_SUBMITTED', 'PENDING', 'MORE_DOCS_NEEDED', 'VERIFIED_PENDING_AGREEMENT', 'REJECTED'];
const NEAREST_EXPERTS_SHOWN = 5;

const loadNoExpertRequest = async (id, res) => {
  const inquiry = mongoose.Types.ObjectId.isValid(id) ? await ContactInquiry.findById(id) : null;
  if (!inquiry) {
    res.status(404).json({ success: false, message: 'Inquiry not found' });
    return null;
  }
  if (inquiry.inquiryCategory !== 'NO_EXPERT_NEARBY') {
    res.status(400).json({ success: false, message: 'Experts can be arranged only for "No Expert Nearby" requests' });
    return null;
  }
  if (!extractLatLng(inquiry.locationContext)) {
    res.status(400).json({ success: false, message: 'This request has no map location' });
    return null;
  }
  return inquiry;
};

/**
 * Admin: closest experts to a "No Expert Nearby" request, by road, ignoring their radius
 * GET /api/admin/inquiries/:id/nearest-experts
 */
const getNearestExperts = async (req, res) => {
  try {
    const inquiry = await loadNoExpertRequest(req.params.id, res);
    if (!inquiry) return;
    const site = extractLatLng(inquiry.locationContext);

    const vendors = await Vendor.find({
      isActive: true,
      isApproved: true,
      ...waitlistFilter(),
      verificationStatus: { $nin: NOT_READY_STATUSES },
      'address.coordinates.lat': { $ne: null },
      'address.coordinates.lng': { $ne: null }
    }).select('name expertId phone district state address serviceRadius isOnline pausedUntil rating').lean();

    // Shortlist by straight line, then rank the shortlist by road
    const shortlist = vendors
      .map((vendor) => ({ vendor, origin: extractLatLng(vendor.address?.coordinates) }))
      .filter((c) => c.origin)
      .map((c) => ({ ...c, straightKm: calculateDistance(c.origin.lat, c.origin.lng, site.lat, site.lng) }))
      .sort((a, b) => a.straightKm - b.straightKm)
      .slice(0, NEAREST_EXPERTS_SHOWN * 2);
    const distances = await getRoadDistances(shortlist.map((c) => c.origin), site);
    const defaultKm = await getDefaultRadiusKm();
    const now = new Date();

    const experts = shortlist
      .map(({ vendor }, i) => {
        const radiusKm = getEffectiveRadiusKm(vendor, defaultKm);
        return {
          _id: vendor._id,
          name: vendor.name,
          expertId: vendor.expertId || null,
          phone: vendor.phone || null,
          district: vendor.address?.district || vendor.district || null,
          state: vendor.address?.state || vendor.state || null,
          radiusKm,
          distanceKm: parseFloat(distances[i].km.toFixed(1)),
          distanceSource: distances[i].source,
          inRange: distances[i].km <= radiusKm,
          isOnline: !!vendor.isOnline,
          isPaused: !!(vendor.pausedUntil && new Date(vendor.pausedUntil) > now),
          averageRating: vendor.rating?.averageRating || 0
        };
      })
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, NEAREST_EXPERTS_SHOWN);

    res.json({ success: true, data: { experts } });
  } catch (error) {
    console.error('Get nearest experts error:', error);
    res.status(500).json({ success: false, message: 'Failed to find nearby experts' });
  }
};

/**
 * Tell an expert that admin offered them to a customer, or withdrew that offer.
 * The customer's contact details are not shared until they book.
 */
const notifyExpertAboutOffer = async (vendorId, inquiry, { withdrawn = false, distanceKm = null, validDays = null } = {}) => {
  const place = inquiry.locationContext?.city || inquiry.locationContext?.address || 'a new area';
  try {
    await sendNotification({
      recipient: vendorId,
      recipientModel: 'Vendor',
      type: withdrawn ? 'EXPERT_OFFER_WITHDRAWN' : 'CUSTOMER_ARRANGED',
      title: withdrawn ? 'Arranged customer withdrawn' : 'Customer arranged for you',
      message: withdrawn
        ? `The customer near ${place} that admin arranged for you will no longer book through this offer.`
        : `Admin offered you to a customer near ${place}` +
          `${typeof distanceKm === 'number' ? ` (${Math.round(distanceKm)} km by road)` : ''}. ` +
          `They can book you within ${validDays} day${validDays === 1 ? '' : 's'}. ` +
          'The booking will appear in your requests, with travel paid for the full distance.',
      actionUrl: '/vendor/dashboard',
      metadata: { inquiryId: inquiry._id.toString(), link: '/vendor/dashboard' }
    });
  } catch (notifErr) {
    console.error('Could not notify expert about arranged customer:', notifErr.message);
  }
};

/**
 * Admin: offer an expert to the customer of a "No Expert Nearby" request
 * POST /api/admin/inquiries/:id/offer  { vendorId }
 */
const offerExpert = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.body?.vendorId)) {
      return res.status(400).json({ success: false, message: 'Select an expert to offer' });
    }
    const inquiry = await loadNoExpertRequest(req.params.id, res);
    if (!inquiry) return;

    let customer = inquiry.user ? await User.findById(inquiry.user).select('_id isActive') : null;
    if (!customer) {
      customer = await User.findOne({ $or: [{ phone: inquiry.mobile }, { email: inquiry.email }] }).select('_id isActive');
    }
    if (!customer || customer.isActive === false) {
      return res.status(400).json({
        success: false,
        message: `This customer has no active account. Call ${inquiry.mobile} and ask them to sign up with this number or email, then offer again.`
      });
    }

    const vendor = await Vendor.findOne({
      _id: req.body.vendorId,
      isActive: true,
      isApproved: true,
      verificationStatus: { $nin: NOT_READY_STATUSES }
    }).select('name address');
    const origin = extractLatLng(vendor?.address?.coordinates);
    if (!vendor || !origin) {
      return res.status(400).json({ success: false, message: 'Select an active expert who has a map location' });
    }

    const [road] = await getRoadDistances([origin], extractLatLng(inquiry.locationContext));
    const validDays = await getOfferValidDays();
    const now = new Date();
    // Offering someone else replaces an open offer, so that expert is told it is withdrawn
    const previous = inquiry.expertOffer?.status === 'OFFERED' && inquiry.expertOffer.expiresAt > now
      && String(inquiry.expertOffer.vendor) !== String(vendor._id)
      ? inquiry.expertOffer.vendor
      : null;
    inquiry.user = customer._id;
    inquiry.expertOffer = {
      vendor: vendor._id,
      distanceKm: parseFloat(road.km.toFixed(1)),
      distanceSource: road.source,
      status: 'OFFERED',
      offeredAt: now,
      expiresAt: new Date(now.getTime() + validDays * 864e5),
      offeredBy: req.userId || null,
      booking: null
    };
    if (inquiry.status === 'NEW') inquiry.status = 'CONTACTED';
    inquiry.respondedAt = now;
    inquiry.respondedBy = req.userId || null;
    await inquiry.save();

    const place = inquiry.locationContext?.city || inquiry.locationContext?.address || 'your location';
    try {
      await sendNotification({
        recipient: customer._id,
        recipientModel: 'User',
        type: 'EXPERT_ARRANGED',
        title: 'An expert can visit you',
        message: `${vendor.name} can survey your land near ${place}. Book within ${validDays} day${validDays === 1 ? '' : 's'}.`,
        actionUrl: `/user/vendor-profile/${vendor._id}`,
        metadata: { inquiryId: inquiry._id.toString(), vendorId: vendor._id.toString(), link: `/user/vendor-profile/${vendor._id}` }
      });
    } catch (notifErr) {
      console.error('Could not notify customer about arranged expert:', notifErr.message);
    }
    await notifyExpertAboutOffer(vendor._id, inquiry, { distanceKm: inquiry.expertOffer.distanceKm, validDays });
    if (previous) await notifyExpertAboutOffer(previous, inquiry, { withdrawn: true });

    await inquiry.populate('expertOffer.vendor', 'name phone expertId');
    res.json({ success: true, message: `${vendor.name} offered to the customer`, data: inquiry });
  } catch (error) {
    console.error('Offer expert error:', error);
    res.status(500).json({ success: false, message: 'Failed to offer expert' });
  }
};

/**
 * Admin: withdraw an offered expert
 * DELETE /api/admin/inquiries/:id/offer
 */
const cancelExpertOffer = async (req, res) => {
  try {
    const inquiry = mongoose.Types.ObjectId.isValid(req.params.id) ? await ContactInquiry.findById(req.params.id) : null;
    // A booked offer can be withdrawn too, e.g. after the customer cancelled that booking
    if (!inquiry || !['OFFERED', 'BOOKED'].includes(inquiry.expertOffer?.status)) {
      return res.status(400).json({ success: false, message: 'There is no open offer on this request' });
    }
    inquiry.expertOffer.status = 'CANCELLED';
    await inquiry.save();
    await notifyExpertAboutOffer(inquiry.expertOffer.vendor, inquiry, { withdrawn: true });
    res.json({ success: true, message: 'Offer withdrawn', data: inquiry });
  } catch (error) {
    console.error('Cancel expert offer error:', error);
    res.status(500).json({ success: false, message: 'Failed to withdraw offer' });
  }
};

module.exports = {
  getNearestExperts,
  offerExpert,
  cancelExpertOffer,
  submitInquiry,
  getInquiries,
  getInquiryStats,
  updateInquiryStatus,
  deleteInquiry
};
