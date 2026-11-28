const multer = require('multer');
const LandingContent = require('../../models/LandingContent');
const Vendor = require('../../models/Vendor');
const Booking = require('../../models/Booking');
const { BOOKING_STATUS } = require('../../utils/constants');
const { uploadToCloudinary, deleteFromCloudinary } = require('../../services/cloudinaryService');
const { logAdminActivity } = require('../../services/auditLogger');

// ─── Multer config (memory storage for Cloudinary) ──────────────────────────
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Only image files are allowed'));
    }
    cb(null, true);
  }
});

const uploadVideo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB max for video
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith('video/')) {
      return cb(new Error('Only video files (MP4, WebM, etc.) are allowed'));
    }
    cb(null, true);
  }
});

// Export multer middleware for use in routes
const uploadMiddleware = upload.single('image');
const uploadVideoMiddleware = uploadVideo.single('video');

// ─── Seed defaults ───────────────────────────────────────────────────────────
const seedDefaultLandingContent = async () => {
  try {
    const existing = await LandingContent.findOne({ page: 'landing' });
    if (!existing) {
      const doc = new LandingContent({ page: 'landing' });
      await doc.save();
      console.log('[LandingContent] Default landing content seeded.');
    } else {
      console.log('[LandingContent] Landing content already exists — skipping seed.');
    }
  } catch (err) {
    console.error('[LandingContent] Seed error:', err.message);
  }
};

// ─── Compute Live Database Stats ───────────────────────────────────────────
const computeDynamicStats = async () => {
  try {
    const [approvedExperts, totalSurveys, vendorStates, bookingStates] = await Promise.all([
      Vendor.countDocuments({ isApproved: true }),
      Booking.countDocuments({
        status: {
          $in: [
            BOOKING_STATUS.COMPLETED,
            BOOKING_STATUS.FINAL_SETTLEMENT_COMPLETE,
            BOOKING_STATUS.PAYMENT_SUCCESS,
            BOOKING_STATUS.REPORT_UPLOADED,
            BOOKING_STATUS.VISITED
          ]
        }
      }),
      Vendor.distinct('state', { state: { $exists: true, $ne: null, $ne: '' } }),
      Booking.distinct('address.state', { 'address.state': { $exists: true, $ne: null, $ne: '' } })
    ]);

    const statesSet = new Set(
      [...vendorStates, ...bookingStates]
        .map(s => (typeof s === 'string' ? s.trim() : ''))
        .filter(Boolean)
    );
    const statesCount = statesSet.size || (approvedExperts > 0 ? 1 : 0);

    const liveMetrics = {
      verified_experts: approvedExperts > 0 ? `${approvedExperts.toLocaleString()}+` : '0',
      completed_surveys: totalSurveys > 0 ? `${totalSurveys.toLocaleString()}+` : '0',
      states_covered: statesCount > 0 ? `${statesCount.toLocaleString()}+` : '0'
    };

    const liveStats = [
      { number: liveMetrics.verified_experts, label: 'Verified Experts', metric: 'verified_experts' },
      { number: liveMetrics.completed_surveys, label: 'Surveys Done', metric: 'completed_surveys' },
      { number: liveMetrics.states_covered, label: 'States Covered', metric: 'states_covered' }
    ];

    return { liveStats, liveMetrics };
  } catch (err) {
    console.error('[computeDynamicStats] Error:', err);
    return {
      liveStats: [
        { number: '0', label: 'Verified Experts', metric: 'verified_experts' },
        { number: '0', label: 'Surveys Done', metric: 'completed_surveys' },
        { number: '0', label: 'States Covered', metric: 'states_covered' }
      ],
      liveMetrics: {
        verified_experts: '0',
        completed_surveys: '0',
        states_covered: '0'
      }
    };
  }
};

// ─── GET /api/landing (public) ───────────────────────────────────────────────
const getLandingContent = async (req, res) => {
  try {
    const { zoneId, lat, lng, includeAll } = req.query;

    let content = await LandingContent.findOne({ page: 'landing' });
    if (!content) {
      content = new LandingContent({ page: 'landing' });
      await content.save();
    }

    let resolvedZoneId = zoneId || null;
    if (!resolvedZoneId && lat !== undefined && lng !== undefined) {
      const { detectZoneForPoint } = require('../../services/zoneService');
      const detection = await detectZoneForPoint(lat, lng);
      if (detection.zone) {
        resolvedZoneId = detection.zone._id.toString();
      }
    }

    const { liveStats, liveMetrics } = await computeDynamicStats();
    const data = content.toObject();
    data.liveStats = liveStats;
    data.liveMetrics = liveMetrics;
    data.activeZoneId = resolvedZoneId;

    // Filter banners: return global (zoneId == null) + matching zone banners unless includeAll=true
    if (includeAll !== 'true') {
      const allBanners = Array.isArray(data.banners) ? data.banners : [];
      data.banners = allBanners
        .filter((b) => {
          if (b.isActive === false) return false;
          if (!b.zoneId) return true; // Global banner
          if (!resolvedZoneId) return false;
          return b.zoneId.toString() === resolvedZoneId.toString();
        })
        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    }

    // Resolve individual stat card number dynamically if isLive is true
    const resolvedStats = (content.stats || []).map(stat => {
      const st = stat.toObject ? stat.toObject() : { ...stat };
      if (st.isLive) {
        const key = st.metric || 'verified_experts';
        st.number = liveMetrics[key] || st.number;
      }
      return st;
    });

    data.stats = resolvedStats;

    res.set('Cache-Control', 'no-cache, no-store, must-revalidate'); // Ensure instant updates upon admin save
    res.json({
      success: true,
      data
    });
  } catch (error) {
    console.error('[getLandingContent] Error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to load landing content',
      error: error.message
    });
  }
};

// ─── PATCH /api/admin/landing/:section (admin) ───────────────────────────────
const updateLandingSection = async (req, res) => {
  try {
    const { section } = req.params;
    const adminId = req.userId;
    const updateData = req.body;

    const allowedSections = [
      'hero', 'services', 'howItWorksCustomers', 'howItWorksExperts',
      'founder', 'stats', 'statsMode', 'faqs', 'ecosystemApps', 'ctaBanner', 'footer',
      'whyChoose', 'appVideos', 'banners'
    ];

    if (!allowedSections.includes(section)) {
      return res.status(400).json({
        success: false,
        message: `Invalid section. Allowed: ${allowedSections.join(', ')}`
      });
    }

    let content = await LandingContent.findOne({ page: 'landing' });
    if (!content) {
      content = new LandingContent({ page: 'landing' });
    }

    // Special handling for stats to support per-card live toggle configuration
    if (section === 'stats') {
      const statsArray = Array.isArray(updateData) ? updateData : (updateData?.items || []);
      content.stats = statsArray;
      content.updatedBy = adminId;
      content.markModified('stats');
      await content.save();

      const { liveStats, liveMetrics } = await computeDynamicStats();

      const resolvedStats = (content.stats || []).map(stat => {
        const st = stat.toObject ? stat.toObject() : { ...stat };
        if (st.isLive) {
          const key = st.metric || 'verified_experts';
          st.number = liveMetrics[key] || st.number;
        }
        return st;
      });

      // Audit log (non-blocking)
      logAdminActivity({
        req,
        adminId,
        action: 'LANDING_CONTENT_UPDATED',
        module: 'SETTINGS',
        targetEntity: 'LandingContent',
        targetId: content._id.toString(),
        targetLabel: 'Landing page section updated: stats',
        notes: 'Platform stats updated with per-card live/manual configuration'
      }).catch(err => console.error('[LandingContent] Audit log error:', err));

      return res.json({
        success: true,
        message: 'Platform stats updated successfully',
        data: resolvedStats,
        liveStats,
        liveMetrics
      });
    }

    // Deep-set the section field for other sections
    content.set(section, updateData);
    content.updatedBy = adminId;
    content.markModified(section);
    await content.save();

    // Audit log (non-blocking)
    logAdminActivity({
      req,
      adminId,
      action: 'LANDING_CONTENT_UPDATED',
      module: 'SETTINGS',
      targetEntity: 'LandingContent',
      targetId: content._id.toString(),
      targetLabel: `Landing page section updated: ${section}`,
      notes: `Section "${section}" updated by admin`
    }).catch(err => console.error('[LandingContent] Audit log error:', err));

    res.json({
      success: true,
      message: `Section "${section}" updated successfully`,
      data: content[section]
    });
  } catch (error) {
    console.error('[updateLandingSection] Error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update landing section',
      error: error.message
    });
  }
};

// ─── POST /api/admin/landing/upload-image (admin) ───────────────────────────
const uploadSectionImage = async (req, res) => {
  uploadMiddleware(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No image file provided' });
    }

    try {
      const { section = 'landing', oldPublicId } = req.body;

      // Delete old Cloudinary image if provided
      if (oldPublicId) {
        try {
          await deleteFromCloudinary(oldPublicId);
        } catch (delErr) {
          console.warn('[LandingContent] Could not delete old image:', delErr.message);
        }
      }

      const result = await uploadToCloudinary(req.file.buffer, `landing-content/${section}`, {
        resource_type: 'image',
        transformation: [{ quality: 'auto', fetch_format: 'auto' }]
      });

      res.json({
        success: true,
        message: 'Image uploaded successfully',
        data: {
          url: result.secure_url,
          publicId: result.public_id
        }
      });
    } catch (uploadErr) {
      console.error('[uploadSectionImage] Error:', uploadErr);
      res.status(500).json({
        success: false,
        message: 'Image upload failed',
        error: uploadErr.message
      });
    }
  });
};

// ─── POST /api/admin/landing/upload-video (admin) ───────────────────────────
const uploadSectionVideo = async (req, res) => {
  uploadVideoMiddleware(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No video file provided' });
    }

    try {
      const { section = 'app-videos', oldPublicId } = req.body;

      // Delete old Cloudinary video if provided
      if (oldPublicId) {
        try {
          await deleteFromCloudinary(oldPublicId, { resource_type: 'video' });
        } catch (delErr) {
          console.warn('[LandingContent] Could not delete old video:', delErr.message);
        }
      }

      const result = await uploadToCloudinary(req.file.buffer, `landing-content/${section}`, {
        resource_type: 'video'
      });

      res.json({
        success: true,
        message: 'Video uploaded successfully',
        data: {
          url: result.secure_url,
          publicId: result.public_id
        }
      });
    } catch (uploadErr) {
      console.error('[uploadSectionVideo] Error:', uploadErr);
      res.status(500).json({
        success: false,
        message: 'Video upload failed',
        error: uploadErr.message
      });
    }
  });
};

module.exports = {
  getLandingContent,
  updateLandingSection,
  uploadSectionImage,
  uploadSectionVideo,
  seedDefaultLandingContent
};
