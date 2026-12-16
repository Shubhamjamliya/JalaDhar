const Service = require('../models/Service');

const disableVendorServices = (vendorId) =>
  Service.updateMany({ vendor: vendorId, isActive: true }, { isActive: false, disabledByAccountStatus: true });

// legacy: deactivated before the flag existed (no accountStatus yet), so every approved service was switched off
const restoreVendorServices = (vendorId, legacy = false) =>
  Service.updateMany(
    { vendor: vendorId, ...(legacy ? { status: 'APPROVED' } : { disabledByAccountStatus: true }) },
    { isActive: true, disabledByAccountStatus: false }
  );

module.exports = { disableVendorServices, restoreVendorServices };
