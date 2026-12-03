const fs = require('fs');
const path = require('path');
const multer = require('multer');
const Settings = require('../../models/Settings');
const { setSetting, getSetting, getSettings } = require('../../services/settingsService');
const { uploadToCloudinary, deleteFromCloudinary } = require('../../services/cloudinaryService');
const { logAdminActivity } = require('../../services/auditLogger');

const WALTA_PDF_SETTING_KEY = 'walta_policy_pdf';
const WALTA_POLICIES_DIR = path.join(__dirname, '..', '..', 'public', 'policies');

const waltaPdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (file.mimetype === 'application/pdf' || ext === '.pdf') {
      return cb(null, true);
    }
    return cb(new Error('Only PDF files (.pdf) are allowed'));
  }
}).single('pdf');

const uploadWaltaPdfMiddleware = (req, res, next) => {
  waltaPdfUpload(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'Invalid PDF upload'
      });
    }
    next();
  });
};

const cleanupStoredWaltaPdf = async (existingValue) => {
  if (!existingValue || typeof existingValue !== 'object') return;
  const { url, publicId } = existingValue;
  if (publicId && process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
    try {
      await deleteFromCloudinary(publicId, { resource_type: 'raw' });
    } catch (err) {
      console.warn('[WALTA PDF] Could not delete old Cloudinary asset:', err.message);
    }
  }
  if (typeof url === 'string' && url.startsWith('/public/policies/')) {
    const relName = path.basename(url);
    const resolved = path.resolve(WALTA_POLICIES_DIR, relName);
    if (resolved.startsWith(WALTA_POLICIES_DIR + path.sep)) {
      try {
        await fs.promises.unlink(resolved);
      } catch (unlinkErr) {
        if (unlinkErr.code !== 'ENOENT') {
          console.warn('[WALTA PDF] Could not delete old local PDF:', unlinkErr.message);
        }
      }
    }
  }
};

const broadcastSettingsUpdate = (settingsList) => {
  try {
    const { getIO } = require('../../sockets');
    const io = getIO();
    if (io) {
      io.emit('platform_settings_updated', {
        settings: settingsList,
        keys: settingsList.map(s => s?.key).filter(Boolean),
        timestamp: new Date()
      });
    }
  } catch (socketErr) {
    console.warn('[Socket] Could not broadcast settings update:', socketErr.message);
  }
};

/**
 * Get all settings
 */
const getAllSettings = async (req, res) => {
  try {
    const { category } = req.query;
    const query = category ? { category } : {};
    
    const settings = await Settings.find(query).sort({ category: 1, key: 1 });
    
    res.json({
      success: true,
      message: 'Settings retrieved successfully',
      data: { settings }
    });
  } catch (error) {
    console.error('Get settings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve settings',
      error: error.message
    });
  }
};

/**
 * Get setting by key
 */
const getSettingByKey = async (req, res) => {
  try {
    const { key } = req.params;
    const setting = await Settings.findOne({ key });
    
    if (!setting) {
      return res.status(404).json({
        success: false,
        message: 'Setting not found'
      });
    }
    
    res.json({
      success: true,
      message: 'Setting retrieved successfully',
      data: { setting }
    });
  } catch (error) {
    console.error('Get setting error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve setting',
      error: error.message
    });
  }
};

/**
 * Update setting
 */
const updateSetting = async (req, res) => {
  try {
    const { key } = req.params;
    const { value, label, description } = req.body;
    const adminId = req.userId;
    
    if (value === undefined) {
      return res.status(400).json({
        success: false,
        message: 'Value is required'
      });
    }
    
    const setting = await setSetting(
      key,
      value,
      label,
      description,
      undefined,
      undefined,
      adminId
    );
    
    res.json({
      success: true,
      message: 'Setting updated successfully',
      data: { setting }
    });
  } catch (error) {
    console.error('Update setting error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update setting',
      error: error.message
    });
  }
};

/**
 * Update multiple settings
 */
const updateMultipleSettings = async (req, res) => {
  try {
    const { settings } = req.body; // Array of {key, value}
    const adminId = req.userId;
    
    if (!Array.isArray(settings)) {
      return res.status(400).json({
        success: false,
        message: 'Settings must be an array'
      });
    }
    
    const updatedSettings = [];
    for (const item of settings) {
      const { key, value, label, description, type, category } = item || {};
      if (key && value !== undefined) {
        const setting = await setSetting(key, value, label, description, type, category, adminId);
        updatedSettings.push(setting);
      }
    }

    // Log admin audit action asynchronously
    const settingKeys = settings.map(s => s?.key).filter(Boolean).join(', ');
    logAdminActivity({
      req,
      adminId,
      action: 'PLATFORM_SETTINGS_UPDATED',
      module: 'SETTINGS',
      targetEntity: 'Settings',
      targetId: 'SYSTEM_SETTINGS',
      targetLabel: `Updated: ${settingKeys}`,
      notes: `Updated settings keys: ${settingKeys}`
    }).catch(err => console.error('Error recording settings audit log:', err));

    // Real-time broadcast to all connected apps (Expert, User, Admin)
    try {
      const { getIO } = require('../../sockets');
      const io = getIO();
      if (io) {
        io.emit('platform_settings_updated', {
          settings: updatedSettings,
          keys: settings.map(s => s?.key).filter(Boolean),
          timestamp: new Date()
        });
      }
    } catch (socketErr) {
      console.warn('[Socket] Could not broadcast settings update:', socketErr.message);
    }
    
    res.json({
      success: true,
      message: 'Settings updated successfully',
      data: { settings: updatedSettings }
    });

  } catch (error) {
    console.error('Update multiple settings error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update settings',
      error: error.message
    });
  }
};

/**
 * Get WhatsApp Service Status & Diagnostics
 */
const getWhatsAppStatus = async (req, res) => {
  try {
    const { getWhatsAppProviderStatus } = require('../../services/whatsappService');
    const status = getWhatsAppProviderStatus();
    res.json({
      success: true,
      data: { status }
    });
  } catch (error) {
    console.error('getWhatsAppStatus error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve WhatsApp status',
      error: error.message
    });
  }
};

/**
 * Send WhatsApp Test Message (Admin Diagnostics)
 */
const testSendWhatsApp = async (req, res) => {
  try {
    const { phone, customMessage } = req.body;
    const adminId = req.userId;

    if (!phone) {
      return res.status(400).json({
        success: false,
        message: 'Recipient phone number is required'
      });
    }

    const { testSendWhatsAppMessage } = require('../../services/whatsappService');
    const result = await testSendWhatsAppMessage({ phone, customMessage });

    // Record audit log for test dispatch
    logAdminActivity({
      req,
      adminId,
      action: 'WHATSAPP_TEST_DISPATCHED',
      module: 'SETTINGS',
      targetEntity: 'Settings',
      targetId: 'WHATSAPP_TEST',
      targetLabel: `WhatsApp test sent to ${phone}`,
      notes: `Dispatch result: ${JSON.stringify(result)}`
    }).catch(err => console.error('Error recording WhatsApp test audit log:', err));

    if (result.success) {
      res.json({
        success: true,
        message: result.mocked ? 'Test message logged in sandbox mode' : 'Test message sent to WhatsApp successfully!',
        data: result
      });
    } else {
      res.status(400).json({
        success: false,
        message: result.error || 'Failed to send test message',
        data: result
      });
    }
  } catch (error) {
    console.error('testSendWhatsApp error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to send WhatsApp test',
      error: error.message
    });
  }
};

/**
 * Upload official WALTA Act PDF (Admin only)
 */
const uploadWaltaPdf = async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        success: false,
        message: 'PDF file is required'
      });
    }

    const header = req.file.buffer.subarray(0, 5).toString('utf8');
    if (header !== '%PDF-') {
      return res.status(400).json({
        success: false,
        message: 'Uploaded file is not a valid PDF document'
      });
    }

    const existingSetting = await Settings.findOne({ key: WALTA_PDF_SETTING_KEY });
    const previousValue = existingSetting?.value || null;

    let url = '';
    let publicId = null;
    const hasCloudinary = Boolean(
      process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
    );

    if (hasCloudinary) {
      try {
        const result = await uploadToCloudinary(req.file.buffer, 'policies/walta', {
          resource_type: 'raw',
          format: 'pdf'
        });
        url = result.secure_url;
        publicId = result.public_id || null;
      } catch (cloudErr) {
        console.warn('[WALTA PDF] Cloudinary upload failed, falling back to local public storage:', cloudErr.message);
      }
    }

    if (!url) {
      await fs.promises.mkdir(WALTA_POLICIES_DIR, { recursive: true });
      const diskFileName = `walta-act-${Date.now()}.pdf`;
      await fs.promises.writeFile(path.join(WALTA_POLICIES_DIR, diskFileName), req.file.buffer);
      url = `/public/policies/${diskFileName}`;
    }

    const originalName = path.basename(req.file.originalname || 'walta-act.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    const pdfMeta = {
      url,
      fileName: originalName.toLowerCase().endsWith('.pdf') ? originalName : `${originalName}.pdf`,
      fileSize: req.file.size,
      publicId,
      uploadedAt: new Date().toISOString()
    };

    const setting = await setSetting(
      WALTA_PDF_SETTING_KEY,
      pdfMeta,
      'WALTA Act Official PDF',
      'Official WALTA Act PDF document displayed in the Expert Profile and legal disclaimer views',
      'json',
      'policy',
      req.userId
    );

    await cleanupStoredWaltaPdf(previousValue);

    logAdminActivity({
      req,
      adminId: req.userId,
      action: 'WALTA_PDF_UPLOADED',
      module: 'SETTINGS',
      targetEntity: 'Settings',
      targetId: WALTA_PDF_SETTING_KEY,
      targetLabel: pdfMeta.fileName,
      notes: `Uploaded WALTA Act PDF (${pdfMeta.fileName}, ${pdfMeta.fileSize} bytes)`
    }).catch(err => console.error('Error recording WALTA PDF audit log:', err));

    broadcastSettingsUpdate([setting]);

    return res.json({
      success: true,
      message: 'WALTA Act PDF uploaded successfully',
      data: { setting, pdf: pdfMeta }
    });
  } catch (error) {
    console.error('Upload WALTA PDF error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to upload WALTA Act PDF',
      error: error.message
    });
  }
};

/**
 * Delete WALTA Act PDF (Admin only)
 */
const deleteWaltaPdf = async (req, res) => {
  try {
    const existingSetting = await Settings.findOne({ key: WALTA_PDF_SETTING_KEY });
    if (existingSetting?.value) {
      await cleanupStoredWaltaPdf(existingSetting.value);
    }

    await Settings.deleteOne({ key: WALTA_PDF_SETTING_KEY });

    logAdminActivity({
      req,
      adminId: req.userId,
      action: 'WALTA_PDF_DELETED',
      module: 'SETTINGS',
      targetEntity: 'Settings',
      targetId: WALTA_PDF_SETTING_KEY,
      targetLabel: 'WALTA Act Official PDF',
      notes: 'Removed WALTA Act PDF from platform policy settings'
    }).catch(err => console.error('Error recording WALTA PDF delete audit log:', err));

    broadcastSettingsUpdate([{ key: WALTA_PDF_SETTING_KEY, value: null, category: 'policy' }]);

    return res.json({
      success: true,
      message: 'WALTA Act PDF removed successfully'
    });
  } catch (error) {
    console.error('Delete WALTA PDF error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to remove WALTA Act PDF',
      error: error.message
    });
  }
};

module.exports = {
  getAllSettings,
  getSettingByKey,
  updateSetting,
  updateMultipleSettings,
  getWhatsAppStatus,
  testSendWhatsApp,
  uploadWaltaPdfMiddleware,
  uploadWaltaPdf,
  deleteWaltaPdf
};

