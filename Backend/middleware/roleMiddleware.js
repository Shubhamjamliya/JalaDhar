const { ROLES } = require('../utils/constants');

/**
 * Role-based access control middleware
 * @param {...string} allowedRoles - Roles allowed to access the route
 */
const authorize = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !req.userRole) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    if (!allowedRoles.includes(req.userRole)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You do not have permission to access this resource.'
      });
    }

    next();
  };
};

// Older accounts were saved with these names; treat them as the current tick boxes
const PERMISSION_ALIASES = {
  verification: 'vendors',
  qc: 'approvals',
  finance: 'payments',
  support: 'disputes',
  operations: 'bookings'
};

const normalize = (permission) => PERMISSION_ALIASES[permission] || permission;

const hasPermission = (req, ...permissions) => {
  if (req.userRole === ROLES.SUPER_ADMIN || req.userRole === ROLES.ADMIN) return true;
  const granted = (Array.isArray(req.user.permissions) ? req.user.permissions : []).map(normalize);
  return granted.includes('all') || permissions.some(p => granted.includes(normalize(p)));
};

/**
 * Passes if the admin has ANY of the ticked permissions. The role alone grants nothing,
 * so unticking a box really removes the access.
 */
const requireAnyPermission = (...permissions) => {
  return (req, res, next) => {
    if (!req.user || !req.userRole) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    if (hasPermission(req, ...permissions)) {
      return next();
    }

    return res.status(403).json({
      success: false,
      message: `Access denied. You do not have '${permissions[0]}' clearance to perform this action.`
    });
  };
};

const requirePermission = (permission) => requireAnyPermission(permission);

/**
 * Check if user is admin (any type)
 */
const isAdmin = authorize(
  ROLES.ADMIN,
  ROLES.SUPER_ADMIN,
  ROLES.EXPERT_VERIFICATION_ADMIN,
  ROLES.VERIFIER_ADMIN,
  ROLES.OPERATIONS_ADMIN,
  ROLES.FINANCE_ADMIN,
  ROLES.SUPPORT_ADMIN,
  ROLES.QC_ADMIN
);

/**
 * Check if user is super admin
 */
const isSuperAdmin = authorize(ROLES.SUPER_ADMIN, ROLES.ADMIN);

/**
 * Check if user has Finance permissions (or Finance Admin / Super Admin)
 */
const isFinanceAdmin = requirePermission('finance');

/**
 * Check if user has Operations permissions (or Operations Admin / Super Admin)
 */
const isOperationsAdmin = requirePermission('operations');

/**
 * Check if user has Verification permissions (or Verifier Admin / Super Admin)
 */
const isVerifierAdmin = requirePermission('verification');
const isExpertVerificationAdmin = isVerifierAdmin;

/**
 * Check if user has Customer Support permissions (or Support Admin / Super Admin)
 */
const isSupportAdmin = requirePermission('support');

/**
 * Check if user has Inquiries permissions (or Support Admin / Operations Admin / Super Admin)
 */
const isInquiryAdmin = requirePermission('inquiries');

/**
 * Check if user has Quality Control permissions (or QC Admin / Super Admin)
 */
const isQCAdmin = requirePermission('qc');

/**
 * Specific Approval & Decision Clearance Middlewares
 */
const canApproveVendors = requirePermission('can_approve_vendors');
const canApproveReports = requirePermission('can_approve_reports');
const canApproveDisbursals = requirePermission('can_approve_disbursals');
const canAdjustWallets = requirePermission('can_adjust_wallets');
const canManageZones = requirePermission('zones');

/**
 * Check if user is vendor
 */
const isVendor = authorize(ROLES.VENDOR);

/**
 * Check if user is regular user
 */
const isUser = authorize(ROLES.USER);

/**
 * Check if user is vendor or admin
 */
const isVendorOrAdmin = authorize(
  ROLES.VENDOR,
  ROLES.ADMIN,
  ROLES.SUPER_ADMIN,
  ROLES.EXPERT_VERIFICATION_ADMIN,
  ROLES.VERIFIER_ADMIN,
  ROLES.OPERATIONS_ADMIN,
  ROLES.FINANCE_ADMIN,
  ROLES.SUPPORT_ADMIN,
  ROLES.QC_ADMIN
);

/**
 * Check if user is user or vendor
 */
const isUserOrVendor = authorize(ROLES.USER, ROLES.VENDOR);

module.exports = {
  authorize,
  requirePermission,
  requireAnyPermission,
  hasPermission,
  isAdmin,
  isSuperAdmin,
  isFinanceAdmin,
  isOperationsAdmin,
  isVerifierAdmin,
  isExpertVerificationAdmin,
  isSupportAdmin,
  isInquiryAdmin,
  isQCAdmin,
  canApproveVendors,
  canApproveReports,
  canApproveDisbursals,
  canAdjustWallets,
  canManageZones,
  isVendor,
  isUser,
  isVendorOrAdmin,
  isUserOrVendor
};

