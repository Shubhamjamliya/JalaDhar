const Settings = require('../../models/Settings');
const Vendor = require('../../models/Vendor');
const ExpertAgreementLog = require('../../models/ExpertAgreementLog');
const { CURRENT_VERSION, CURRENT_TEXT, LEGACY_VERSION, LEGACY_TEXT } = require('../../constants/expertAgreement');

/**
 * Agreement currently in force. A version published by an admin takes priority
 * over the one shipped with the code.
 */
const getActiveAgreement = async () => {
  const versionSetting = await Settings.findOne({ key: 'expert_onboarding_agreement_version' });
  const textSetting = await Settings.findOne({ key: 'expert_onboarding_agreement' });
  const published = versionSetting?.value;

  if (published && published !== LEGACY_VERSION && published !== CURRENT_VERSION && textSetting?.value?.trim().length > 30) {
    return { version: published, text: textSetting.value };
  }
  return { version: CURRENT_VERSION, text: CURRENT_TEXT };
};

// Latest acceptance by this expert, with the text they agreed to
const getAcceptedRecord = async (vendorId) => {
  const log = await ExpertAgreementLog.findOne({ vendor: vendorId }).sort({ createdAt: -1 });
  if (!log) return null;
  return {
    log,
    version: log.agreementVersion,
    text: log.agreementText || LEGACY_TEXT,
    acceptedAt: log.acceptedAt
  };
};

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Get Expert Agreement status for logged-in Vendor / Expert
 */
const getExpertAgreementStatus = async (req, res) => {
  try {
    const { version: activeVersion, text: agreementText } = await getActiveAgreement();

    let requiresAcceptance = false;
    let vendorStatus = 'APPLICATION_SUBMITTED';
    let expertId = null;
    let acceptedAgreement = null;

    if (req.user) {
      const vendor = await Vendor.findById(req.user._id);
      if (vendor) {
        vendorStatus = vendor.verificationStatus || (vendor.isApproved ? 'ACTIVATED' : 'PENDING');
        expertId = vendor.expertId || null;
        const record = await getAcceptedRecord(vendor._id);
        if (record) {
          const { log, ...accepted } = record;
          acceptedAgreement = accepted;
        }

        // Requires acceptance ONLY after Admin KYC approval (VERIFIED_PENDING_AGREEMENT / APPROVED) or if version changed for an active expert
        if (vendorStatus === 'VERIFIED_PENDING_AGREEMENT' || vendorStatus === 'ACTIVATED' || vendorStatus === 'APPROVED' || vendor.isApproved) {
          requiresAcceptance = !vendor.expertAgreementAcceptedVersion || vendor.expertAgreementAcceptedVersion !== activeVersion;
        }
      }
    }

    return res.status(200).json({
      success: true,
      data: {
        activeVersion,
        requiresAcceptance,
        verificationStatus: vendorStatus,
        expertId,
        agreementText,
        acceptedAgreement
      }
    });
  } catch (error) {
    console.error('Error fetching Expert Agreement status:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch Expert Agreement status',
      error: error.message
    });
  }
};

/**
 * Record Expert Electronic Agreement Acceptance & Issue Verified Expert ID
 */
const acceptExpertAgreement = async (req, res) => {
  try {
    const vendorId = req.user._id;
    const vendor = await Vendor.findById(vendorId);

    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor/Expert account not found' });
    }

    if (vendor.isActive === false) {
      return res.status(403).json({
        success: false,
        message: 'Your account is currently inactive or suspended.'
      });
    }

    const allowedStatuses = ['VERIFIED_PENDING_AGREEMENT', 'AWAITING_ACTIVATION', 'ACTIVATED', 'APPROVED'];
    const canAcceptAgreement =
      allowedStatuses.includes(vendor.verificationStatus) || vendor.isApproved === true;

    if (!canAcceptAgreement) {
      return res.status(403).json({
        success: false,
        message: 'Your KYC application must be reviewed and approved by an admin before accepting the expert agreement.'
      });
    }

    // The image is placed into the certificate page, so only a plain base64 PNG is accepted
    const signature = String(req.body.signature || '');
    if (signature.length > 80000 || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(signature)) {
      return res.status(400).json({ success: false, message: 'Please sign in the signature box' });
    }

    const { version: activeVersion, text: agreementText } = await getActiveAgreement();

    // Extract client metadata
    const ipAddress = req.headers['x-forwarded-for'] || req.socket.remoteAddress || req.ip || 'Unknown';
    const deviceId = req.body.deviceId || req.headers['user-agent'] || 'Web/Browser';
    const appVersion = req.body.appVersion || req.headers['app-version'] || '1.0.0';

    // Log electronic record (Vendor.expertId is already assigned via Vendor pre-save hook)
    const logRecord = await ExpertAgreementLog.create({
      vendor: vendor._id,
      expertName: vendor.name,
      expertId: vendor.expertId,
      mobileNumber: vendor.phone,
      agreementVersion: activeVersion,
      agreementText,
      acceptedAt: new Date(),
      ipAddress: Array.isArray(ipAddress) ? ipAddress[0] : ipAddress.split(',')[0].trim(),
      deviceId,
      appVersion,
      signature,
      status: 'ACCEPTED'
    });

    // Signing does not activate a new expert: an admin grants that separately.
    // Experts who are already active stay active when they accept a new version.
    if (!vendor.isApproved) vendor.verificationStatus = 'AWAITING_ACTIVATION';
    else vendor.verificationStatus = 'ACTIVATED';
    vendor.expertAgreementAcceptedVersion = activeVersion;
    vendor.expertAgreementAcceptedAt = new Date();
    await vendor.save();

    console.log(`✅ Expert Agreement ${activeVersion} accepted by ${vendor.name} (${vendor.expertId}) - Status: ${vendor.verificationStatus}`);

    if (vendor.verificationStatus === 'AWAITING_ACTIVATION') {
      try {
        const Admin = require('../../models/Admin');
        const { sendNotification } = require('../../services/notificationService');
        const admins = await Admin.find({
          isActive: true,
          $or: [{ role: { $in: ['SUPER_ADMIN', 'ADMIN'] } }, { permissions: { $in: ['all', 'can_approve_vendors'] } }]
        }).select('_id').lean();
        await Promise.all(admins.map((admin) => sendNotification({
          recipient: admin._id,
          recipientModel: 'Admin',
          type: 'NEW_VENDOR_REGISTRATION',
          title: 'Expert waiting for activation',
          message: `${vendor.name} has signed the agreement and needs Grant Activation.`,
          relatedEntity: { entityType: 'Vendor', entityId: vendor._id },
          actionUrl: `/admin/vendors/${vendor._id}`
        })));
      } catch (notifyError) {
        console.warn('Activation request notification error:', notifyError.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: vendor.isApproved
        ? 'Expert Onboarding Agreement accepted'
        : 'Agreement accepted. Your account will be activated after admin permission.',
      data: {
        expertId: vendor.expertId,
        verificationStatus: vendor.verificationStatus,
        acceptedAt: vendor.expertAgreementAcceptedAt,
        logId: logRecord._id
      }
    });
  } catch (error) {
    console.error('Error accepting Expert Agreement:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to record Expert Agreement acceptance',
      error: error.message
    });
  }
};

/**
 * Generate & Download Signed Expert Agreement HTML/PDF page
 */
const downloadExpertAgreementPdf = async (req, res) => {
  try {
    const roleUpper = String(req.userRole || '').toUpperCase();
    const isAdminCaller = roleUpper === 'ADMIN' || roleUpper.endsWith('_ADMIN');

    let vendor = null;
    if (isAdminCaller) {
      if (req.query.vendorId) {
        vendor = await Vendor.findById(req.query.vendorId);
      } else if (req.query.expertId) {
        vendor = await Vendor.findOne({ expertId: req.query.expertId });
      }
    } else {
      vendor = await Vendor.findById(req.userId || req.user?._id);
    }

    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor/Expert account not found' });
    }

    const record = await getAcceptedRecord(vendor._id);
    const logRecord = record?.log;
    const signed = record || await getActiveAgreement();

    const htmlContent = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
      <title>Jaladhaara Expert Onboarding Agreement - ${vendor.expertId || 'EX-2026'}</title>
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #0f172a; line-height: 1.6; padding: 16px; }
        .container { max-width: 800px; margin: 0 auto; background: #ffffff; border-radius: 24px; border: 1px solid #e2e8f0; padding: 24px; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.05); }
        .top-bar { display: flex; justify-content: flex-end; margin-bottom: 16px; }
        .print-btn { background: #0284c7; color: white; border: none; padding: 10px 20px; border-radius: 12px; font-weight: 800; font-size: 13px; cursor: pointer; display: inline-flex; items-center; gap: 6px; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.25); transition: background 0.2s; }
        .print-btn:hover { background: #0369a1; }
        .header { text-align: center; border-bottom: 2px border #e2e8f0; padding-bottom: 20px; margin-bottom: 24px; }
        .brand { font-size: 22px; font-weight: 900; color: #0284c7; text-transform: uppercase; letter-spacing: 0.5px; }
        .subtitle { font-size: 13px; font-weight: 700; color: #64748b; margin-top: 4px; }
        .expert-id-badge { display: inline-block; background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd; padding: 6px 16px; border-radius: 50px; font-size: 13px; font-weight: 900; font-family: monospace; margin-top: 12px; }
        .details-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 16px; padding: 18px; margin-bottom: 24px; }
        .detail-card { font-size: 12px; word-break: break-word; }
        .detail-card strong { display: block; color: #64748b; font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 2px; }
        .detail-card span { color: #0f172a; font-weight: 700; }
        .agreement-body { font-size: 12px; color: #334155; }
        .agreement-body p { margin-bottom: 8px; }
        .agreement-body h3 { font-size: 13px; color: #0f172a; margin: 18px 0 8px; }
        .agreement-body ol { padding-left: 18px; margin-bottom: 8px; }
        .footer { margin-top: 32px; border-top: 1px solid #e2e8f0; padding-top: 16px; text-align: center; font-size: 10px; color: #94a3b8; font-weight: 600; }

        @media print {
          body { background: #fff; padding: 0; }
          .container { border: none; box-shadow: none; padding: 0; max-width: 100%; }
          .top-bar { display: none; }
          .agreement-body h3 { page-break-after: avoid; }
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="top-bar">
          <button class="print-btn" onclick="window.print()">🖨️ Save as PDF / Print Certificate</button>
        </div>

        <div class="header">
          <div class="brand">💧 Jaladhaara Groundwater Survey</div>
          <div class="subtitle">Official Expert Onboarding Agreement & Digital Consent Certificate</div>
          <div class="expert-id-badge">VERIFIED EXPERT ID: ${vendor.expertId || 'EX-2026-PENDING'}</div>
        </div>

        <div class="details-grid">
          <div class="detail-card"><strong>Expert Name</strong><span>${escapeHtml(vendor.name)}</span></div>
          <div class="detail-card"><strong>Registered Mobile</strong><span>${escapeHtml(vendor.phone)}</span></div>
          <div class="detail-card"><strong>Email Address</strong><span>${escapeHtml(vendor.email)}</span></div>
          <div class="detail-card"><strong>Agreement Version</strong><span>${escapeHtml(signed.version)}</span></div>
          <div class="detail-card"><strong>Acceptance Date & Time</strong><span>${record ? new Date(record.acceptedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'Not yet accepted'}</span></div>
          <div class="detail-card"><strong>IP Address</strong><span>${escapeHtml(logRecord ? logRecord.ipAddress : 'Not yet accepted')}</span></div>
        </div>

        <div class="agreement-body">
          ${signed.text}
        </div>

        <div style="margin-top:24px">
          <strong style="font-size:11px;color:#64748b;text-transform:uppercase">Signature of the Expert</strong><br>
          ${logRecord?.signature
            ? `<img src="${logRecord.signature}" alt="Signature" style="max-width:260px;border-bottom:1px solid #0f172a">`
            : `<span style="font-size:12px">${record ? 'Accepted electronically by checkbox (no drawn signature)' : 'Not yet signed'}</span>`}
          <div style="font-size:12px;font-weight:700">${escapeHtml(vendor.name)}</div>
        </div>

        <div class="footer">
          Jaladhaara Groundwater Survey Pvt. Ltd. • Legal & Compliance Division • Hyderabad, Telangana, India<br>
          Document Hash Log ID: ${logRecord ? logRecord._id : 'N/A'}
        </div>
      </div>
    </body>
    </html>
    `;

    res.setHeader('Content-Type', 'text/html');
    return res.send(htmlContent);
  } catch (error) {
    console.error('Error generating Expert Agreement PDF page:', error);
    return res.status(500).json({ success: false, message: 'Failed to generate agreement PDF', error: error.message });
  }
};

/**
 * Admin: Get all Expert Agreement Acceptance Audit Logs
 */
const getAdminExpertAgreementLogs = async (req, res) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const search = req.query.search || '';
    const version = req.query.version || '';

    const query = {};

    if (version) {
      query.agreementVersion = version;
    }

    if (search) {
      query.$or = [
        { expertName: { $regex: search, $options: 'i' } },
        { expertId: { $regex: search, $options: 'i' } },
        { mobileNumber: { $regex: search, $options: 'i' } },
        { ipAddress: { $regex: search, $options: 'i' } }
      ];
    }

    const total = await ExpertAgreementLog.countDocuments(query);
    const logs = await ExpertAgreementLog.find(query)
      .select('-agreementText')
      .populate('vendor', 'email verificationStatus isApproved')
      .sort({ acceptedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const availableVersions = await ExpertAgreementLog.distinct('agreementVersion');

    return res.status(200).json({
      success: true,
      data: {
        logs,
        availableVersions: availableVersions.filter(Boolean),
        pagination: {
          total,
          page,
          limit,
          pages: Math.ceil(total / limit)
        }
      }
    });
  } catch (error) {
    console.error('Error fetching admin expert agreement logs:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch Expert agreement logs',
      error: error.message
    });
  }
};

/**
 * Admin: Get the agreement currently in force, for editing
 */
const getAdminCurrentExpertAgreement = async (req, res) => {
  try {
    const { version, text } = await getActiveAgreement();
    return res.status(200).json({ success: true, data: { activeVersion: version, agreementText: text } });
  } catch (error) {
    console.error('Error fetching current expert agreement:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch expert agreement' });
  }
};

/**
 * Admin: Update Expert Onboarding Agreement text & bump version
 */
const updateAdminExpertAgreement = async (req, res) => {
  try {
    const { agreementText, newVersion } = req.body;

    if (!agreementText || !newVersion) {
      return res.status(400).json({
        success: false,
        message: 'agreementText and newVersion are required'
      });
    }

    // A reused version would be ignored or would not prompt experts to accept again
    const { version: activeVersion } = await getActiveAgreement();
    const usedVersions = [LEGACY_VERSION, CURRENT_VERSION, activeVersion, ...await ExpertAgreementLog.distinct('agreementVersion')];
    if (usedVersions.includes(newVersion)) {
      return res.status(400).json({
        success: false,
        message: `Version ${newVersion} has already been used. Enter a new version number.`
      });
    }

    await Settings.findOneAndUpdate(
      { key: 'expert_onboarding_agreement' },
      { value: agreementText, label: 'Jaladhaara Expert Onboarding Agreement', category: 'policy' },
      { upsert: true, new: true }
    );

    await Settings.findOneAndUpdate(
      { key: 'expert_onboarding_agreement_version' },
      { value: newVersion, label: 'Expert Onboarding Agreement Active Version', category: 'policy' },
      { upsert: true, new: true }
    );

    console.log(`📢 Admin updated Expert Onboarding Agreement to version ${newVersion}`);

    return res.status(200).json({
      success: true,
      message: `Expert Onboarding Agreement updated to version ${newVersion}. Experts will be prompted to accept the updated terms.`,
      data: {
        activeVersion: newVersion
      }
    });
  } catch (error) {
    console.error('Error updating admin expert agreement:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update expert agreement',
      error: error.message
    });
  }
};

module.exports = {
  getExpertAgreementStatus,
  acceptExpertAgreement,
  downloadExpertAgreementPdf,
  getAdminExpertAgreementLogs,
  getAdminCurrentExpertAgreement,
  updateAdminExpertAgreement
};
