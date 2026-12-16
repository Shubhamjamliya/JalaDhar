const Vendor = require('../../models/Vendor');
const User = require('../../models/User');
const { disableVendorServices, restoreVendorServices } = require('../../services/vendorServiceStatus');
const { sendNotification } = require('../../services/notificationService');
const { logAdminActivity } = require('../../services/auditLogger');
const { ACCOUNT_STATUSES } = require('../../utils/constants');

// Super Admin: make an account active, put it on hold, suspend it or remove it.
// "Removed" keeps the record, because bookings and payments refer to it.
const setStatus = (Model, label) => async (req, res) => {
  try {
    const { status } = req.body;
    if (!ACCOUNT_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: 'Unknown account status' });
    }

    const account = await Model.findById(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: `${label} not found` });

    const previous = account.accountStatus || (account.isActive ? 'ACTIVE' : 'SUSPENDED');
    const legacy = !account.accountStatus && !account.isActive;
    account.accountStatus = status;
    account.isActive = status === 'ACTIVE';
    await account.save({ validateModifiedOnly: true });

    if (Model === Vendor) {
      if (status === 'ACTIVE') await restoreVendorServices(account._id, legacy);
      else await disableVendorServices(account._id);
    }

    logAdminActivity({
      req,
      action: `${label.toUpperCase()}_STATUS_${status}`,
      module: 'VERIFICATION',
      targetEntity: Model.modelName,
      targetId: account._id,
      targetLabel: `${label}: ${account.name} (${account.phone || account.email})`,
      previousState: { accountStatus: previous },
      newState: { accountStatus: status }
    });

    res.json({ success: true, message: `${label} account updated`, data: { accountStatus: status, isActive: account.isActive } });
  } catch (error) {
    console.error('Set account status error:', error);
    res.status(500).json({ success: false, message: 'Failed to update account status' });
  }
};

// Admin permission that activates an expert who has signed the agreement
const grantActivation = async (req, res) => {
  try {
    const vendor = await Vendor.findById(req.params.vendorId);
    if (!vendor) return res.status(404).json({ success: false, message: 'Expert not found' });
    if (vendor.verificationStatus !== 'AWAITING_ACTIVATION') {
      return res.status(400).json({ success: false, message: 'This expert is not waiting for activation' });
    }

    vendor.verificationStatus = 'ACTIVATED';
    vendor.isApproved = true;
    await vendor.save({ validateModifiedOnly: true });

    logAdminActivity({
      req,
      action: 'VENDOR_ACTIVATION_GRANTED',
      module: 'VERIFICATION',
      targetEntity: 'Vendor',
      targetId: vendor._id,
      targetLabel: `Expert: ${vendor.name} (${vendor.phone || vendor.email})`,
      previousState: { verificationStatus: 'AWAITING_ACTIVATION' },
      newState: { verificationStatus: 'ACTIVATED' }
    });

    try {
      await sendNotification({
        recipient: vendor._id,
        recipientModel: 'Vendor',
        type: 'VENDOR_APPROVED',
        title: 'Account Activated',
        message: 'Your expert account is now active. You can accept bookings.',
        relatedEntity: { entityType: 'Vendor', entityId: vendor._id }
      });
    } catch (notifyError) {
      console.warn('Activation notification error:', notifyError.message);
    }

    res.json({ success: true, message: 'Expert activated' });
  } catch (error) {
    console.error('Grant activation error:', error);
    res.status(500).json({ success: false, message: 'Failed to activate expert' });
  }
};

module.exports = {
  setVendorStatus: setStatus(Vendor, 'Expert'),
  setUserStatus: setStatus(User, 'User'),
  grantActivation
};
