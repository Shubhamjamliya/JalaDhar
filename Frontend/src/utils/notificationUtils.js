/**
 * Utility functions for Notifications
 */

// Map notification type -> { iconName, colorClass, bgClass }
export const NOTIFICATION_TYPE_META = {
  BOOKING_CREATED:            { label: 'New Booking',       color: 'text-blue-600 bg-blue-50 border-blue-200' },
  BOOKING_ASSIGNED:           { label: 'Booking Assigned',  color: 'text-blue-600 bg-blue-50 border-blue-200' },
  BOOKING_ACCEPTED:           { label: 'Booking Accepted',  color: 'text-green-600 bg-green-50 border-green-200' },
  BOOKING_EN_ROUTE:           { label: 'En Route',          color: 'text-indigo-600 bg-indigo-50 border-indigo-200' },
  BOOKING_REJECTED:           { label: 'Booking Rejected',  color: 'text-red-600 bg-red-50 border-red-200' },
  BOOKING_VISITED:            { label: 'Site Visited',      color: 'text-indigo-600 bg-indigo-50 border-indigo-200' },
  BOOKING_CANCELLED:          { label: 'Booking Cancelled', color: 'text-red-600 bg-red-50 border-red-200' },
  BOOKING_COMPLETED:          { label: 'Completed',         color: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
  BOOKING_FAILED:             { label: 'Booking Failed',    color: 'text-red-600 bg-red-50 border-red-200' },
  BOOKING_REASSIGNED:         { label: 'Reassigned',        color: 'text-orange-600 bg-orange-50 border-orange-200' },
  BOOKING_REASSIGNED_AWAY:    { label: 'Slot Released',     color: 'text-gray-600 bg-gray-50 border-gray-200' },
  BOOKING_UPDATE:             { label: 'Booking Update',    color: 'text-blue-600 bg-blue-50 border-blue-200' },
  BOOKING_CONFIRMED:          { label: 'Confirmed',         color: 'text-green-600 bg-green-50 border-green-200' },
  BOOKING_RESCHEDULED:        { label: 'Rescheduled',       color: 'text-blue-600 bg-blue-50 border-blue-200' },
  BOOKING_SCHEDULED:          { label: 'Scheduled',         color: 'text-indigo-600 bg-indigo-50 border-indigo-200' },
  EXPERT_CANCELLED:           { label: 'Expert Cancelled',  color: 'text-red-600 bg-red-50 border-red-200' },
  EXPERT_ARRANGED:            { label: 'Expert Arranged',   color: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
  CUSTOMER_ARRANGED:          { label: 'Customer Arranged', color: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
  EXPERT_OFFER_WITHDRAWN:     { label: 'Offer Withdrawn',   color: 'text-gray-600 bg-gray-50 border-gray-200' },
  UNABLE_TO_COMPLETE:         { label: 'Infeasible Site',   color: 'text-red-600 bg-red-50 border-red-200' },
  REPORT_UPLOADED:            { label: 'Report Uploaded',   color: 'text-purple-600 bg-purple-50 border-purple-200' },
  REPORT_APPROVED:            { label: 'Report Approved',   color: 'text-green-600 bg-green-50 border-green-200' },
  REPORT_REJECTED:            { label: 'Report Rejected',   color: 'text-red-600 bg-red-50 border-red-200' },
  BOREWELL_UPLOADED:          { label: 'Result Uploaded',   color: 'text-teal-600 bg-teal-50 border-teal-200' },
  BOREWELL_APPROVED:          { label: 'Result Approved',   color: 'text-teal-600 bg-teal-50 border-teal-200' },
  PAYMENT_ADVANCE_SUCCESS:    { label: 'Payment Success',   color: 'text-green-600 bg-green-50 border-green-200' },
  PAYMENT_REMAINING_SUCCESS:  { label: 'Payment Success',   color: 'text-green-600 bg-green-50 border-green-200' },
  PAYMENT_FAILED:             { label: 'Payment Failed',    color: 'text-red-600 bg-red-50 border-red-200' },
  PAYMENT_RECEIVED:           { label: 'Payment Received',  color: 'text-green-600 bg-green-50 border-green-200' },
  PAYMENT_RELEASED:           { label: 'Payout Released',   color: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
  FIRST_INSTALLMENT_PAID:     { label: 'Payout Credited',   color: 'text-blue-600 bg-blue-50 border-blue-200' },
  SETTLEMENT_COMPLETED:       { label: 'Settled',           color: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
  FINAL_SETTLEMENT_PROCESSED: { label: 'Final Settlement',  color: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
  TRAVEL_CHARGES_REQUESTED:   { label: 'Travel Charges',    color: 'text-orange-600 bg-orange-50 border-orange-200' },
  TRAVEL_CHARGES_APPROVED:    { label: 'Travel Approved',   color: 'text-green-600 bg-green-50 border-green-200' },
  TRAVEL_CHARGES_REJECTED:    { label: 'Travel Rejected',   color: 'text-red-600 bg-red-50 border-red-200' },
  VENDOR_APPROVED:            { label: 'Account Approved',  color: 'text-green-600 bg-green-50 border-green-200' },
  VENDOR_REJECTED:            { label: 'Account Rejected',  color: 'text-red-600 bg-red-50 border-red-200' },
  NEW_VENDOR_REGISTRATION:    { label: 'New Vendor',        color: 'text-blue-600 bg-blue-50 border-blue-200' },
  NEW_BOOKING_PENDING:        { label: 'Pending Booking',   color: 'text-orange-600 bg-orange-50 border-orange-200' },
  NEW_DISPUTE:                { label: 'New Dispute',       color: 'text-red-600 bg-red-50 border-red-200' },
  DISPUTE_CREATED:            { label: 'Dispute Raised',    color: 'text-red-600 bg-red-50 border-red-200' },
  DISPUTE_UPDATED:            { label: 'Dispute Update',    color: 'text-orange-600 bg-orange-50 border-orange-200' },
  NEW_RATING:                 { label: 'New Rating',        color: 'text-amber-600 bg-amber-50 border-amber-200' },
  PAYMENT_REFUNDED:           { label: 'Refunded',          color: 'text-blue-600 bg-blue-50 border-blue-200' },
  REFUND_PROCESSED:           { label: 'Refund Processed',  color: 'text-blue-600 bg-blue-50 border-blue-200' },
  WITHDRAWAL_REQUEST:         { label: 'Withdrawal Request',color: 'text-purple-600 bg-purple-50 border-purple-200' },
  WITHDRAWAL_APPROVED:        { label: 'Withdrawal Approved',color: 'text-blue-600 bg-blue-50 border-blue-200' },
  WITHDRAWAL_REJECTED:        { label: 'Withdrawal Rejected',color: 'text-rose-600 bg-rose-50 border-rose-200' },
  WITHDRAWAL_PROCESSED:       { label: 'Withdrawal Settled',color: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
  ADMIN_ANNOUNCEMENT:         { label: 'Announcement',      color: 'text-blue-700 bg-blue-50 border-blue-200' },
  ONBOARDING_REMINDER:        { label: 'Profile Reminder',  color: 'text-amber-700 bg-amber-50 border-amber-200' },
  CUSTOM_BROADCAST:           { label: 'Update',            color: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
};

/**
 * Resolves a notification object and user role to an absolute web navigation URL.
 * Guarantees every single notification has a meaningful click destination.
 */
export function getNotificationUrl(notification, userRole) {
  if (!notification) return '/';

  // Normalize userRole (support Vendor/Expert and Admin/sub-admin role strings)
  const normalizedRole = String(userRole || '').trim().toLowerCase();
  const isVendor = normalizedRole === 'vendor' || normalizedRole === 'expert';
  const isAdmin  = normalizedRole === 'admin' || normalizedRole.endsWith('_admin') || normalizedRole.includes('admin');

  // 1. Explicit actionUrl or link in metadata
  if (notification.actionUrl) {
    return notification.actionUrl;
  }
  if (notification.metadata?.link) {
    return notification.metadata.link;
  }

  // 2. Extract entity type & ID
  const entityType = notification.relatedEntity?.entityType || notification.metadata?.entityType;
  const entityId   = notification.relatedEntity?.entityId ||
                     notification.metadata?.entityId ||
                     notification.metadata?.bookingId ||
                     notification.metadata?.vendorId ||
                     notification.metadata?.disputeId ||
                     notification.metadata?.paymentId;

  const type = notification.type || '';
  const bookingId = entityId || notification.metadata?.bookingId;

  // 3. Withdrawal related notifications
  if (type.startsWith('WITHDRAWAL_') || entityType === 'UserWithdrawalRequest' || entityType === 'VendorWithdrawalRequest' || entityType === 'Withdrawal') {
    if (isAdmin) {
      return (entityType === 'UserWithdrawalRequest' || notification.metadata?.link === '/admin/user-withdrawals' || notification.actionUrl === '/admin/user-withdrawals')
        ? '/admin/user-withdrawals'
        : '/admin/withdrawals';
    }
    if (isVendor) return '/vendor/wallet';
    return '/user/wallet';
  }

  // 4. Booking related notifications
  if (entityType === 'Booking' || type.startsWith('BOOKING_') || type.startsWith('BOREWELL_') || type.startsWith('REPORT_') || type === 'NEW_BOOKING_PENDING' || type === 'EXPERT_CANCELLED' || type === 'UNABLE_TO_COMPLETE') {
    if (isVendor) {
      if (type === 'BOOKING_CREATED' || type === 'NEW_BOOKING_PENDING' || type === 'BOOKING_ASSIGNED') {
        return '/vendor/bookings?tab=new';
      }
      return bookingId ? `/vendor/bookings/${bookingId}` : '/vendor/bookings';
    }

    if (isAdmin) {
      if (type.includes('BOREWELL') || type.includes('REPORT')) {
        return '/admin/approvals';
      }
      return bookingId ? `/admin/bookings/${bookingId}` : '/admin/bookings';
    }

    // User
    if (type === 'EXPERT_CANCELLED' || type === 'UNABLE_TO_COMPLETE') {
      return bookingId ? `/user/booking/${bookingId}/status` : '/user/dashboard';
    }
    return bookingId ? `/user/booking/${bookingId}` : '/user/dashboard';
  }

  // 4. Vendor / Registration related
  if (entityType === 'Vendor' || type.includes('VENDOR')) {
    const vendorId = entityId || notification.metadata?.vendorId;
    if (isAdmin) {
      return vendorId ? `/admin/vendors/${vendorId}` : '/admin/vendors';
    }
    return '/vendor/profile';
  }

  // 5. Dispute related
  if (entityType === 'Dispute' || type.includes('DISPUTE')) {
    const disputeId = entityId || notification.metadata?.disputeId;
    if (isAdmin)  return '/admin/disputes';
    if (isVendor) return disputeId ? `/vendor/disputes/${disputeId}` : '/vendor/disputes';
    return disputeId ? `/user/disputes/${disputeId}` : '/user/disputes';
  }

  // 6. Payment / Wallet / Travel Charges
  if (entityType === 'Payment' || type.includes('PAYMENT') || type.includes('SETTLEMENT') || type.includes('TRAVEL_CHARGES') || type.includes('INSTALLMENT') || type.includes('REFUND')) {
    if (isAdmin)  return '/admin/payments';
    if (isVendor) return '/vendor/wallet';
    return '/user/wallet';
  }

  // 7. Ratings / Reviews
  if (type === 'NEW_RATING') {
    if (isVendor) return '/vendor/reviews';
    if (isAdmin)  return '/admin/ratings';
    return '/user/ratings';
  }

  // 8. Contact Inquiries & Expansion Requests
  if (entityType === 'ContactInquiry' || type === 'NEW_CONTACT_INQUIRY') {
    if (isAdmin) return '/admin/inquiries';
  }

  // 9. Role-based fallback
  if (isVendor) return '/vendor/bookings';
  if (isAdmin)  return '/admin/bookings';
  return '/user/dashboard';
}
