import api from './api';

/**
 * User Wallet API functions
 */

/**
 * Get user wallet balance and summary
 * @returns {Promise}
 */
export const getUserWalletBalance = async () => {
  const response = await api.get('/user/wallet');
  return response.data;
};

/**
 * Get user wallet transactions
 * @param {Object} params - { page, limit, type }
 * @returns {Promise}
 */
export const getUserWalletTransactions = async (params = {}) => {
  const response = await api.get('/user/wallet/transactions', { params });
  return response.data;
};

/**
 * Create withdrawal request
 * @param {number} amount - Withdrawal amount
 * @returns {Promise}
 */
export const createUserWithdrawalRequest = async (amount, payoutData = {}) => {
  const response = await api.post('/user/wallet/withdraw-request', { amount, ...payoutData });
  return response.data;
};

/**
 * Get withdrawal requests
 * @returns {Promise}
 */
export const getUserWithdrawalRequests = async () => {
  const response = await api.get('/user/wallet/withdrawal-requests');
  return response.data;
};

/**
 * Save / update user payout details (UPI / Bank Account)
 * @param {Object} payoutData - { payoutType, upiId, accountDetails }
 * @returns {Promise}
 */
export const saveUserPayoutDetails = async (payoutData) => {
  const response = await api.put('/user/wallet/payout-details', payoutData);
  return response.data;
};

/**
 * Remove saved user payout details
 * @returns {Promise}
 */
export const removeUserPayoutDetails = async () => {
  const response = await api.delete('/user/wallet/payout-details');
  return response.data;
};

/**
 * Verify / Lookup IFSC code
 * @param {string} code - 11-digit IFSC code
 * @returns {Promise}
 */
export const verifyIFSCCode = async (code) => {
  const clean = String(code).trim().toUpperCase();
  const response = await api.get(`/user/wallet/ifsc/${clean}`);
  return response.data;
};

/**
 * User Dispute API functions
 */

/**
 * Create a new dispute
 * @param {Object} disputeData - { subject, description, type, priority, bookingId }
 * @param {Array} attachments - Array of files (optional)
 * @returns {Promise}
 */
export const createDispute = async (disputeData, attachments = []) => {
  const formData = new FormData();
  formData.append('subject', disputeData.subject);
  formData.append('description', disputeData.description);
  formData.append('type', disputeData.type);
  if (disputeData.bookingId) formData.append('bookingId', disputeData.bookingId);
  
  attachments.forEach((file) => {
    formData.append('attachments', file);
  });

  const response = await api.post('/users/disputes', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  return response.data;
};

/**
 * Get user's disputes
 * @param {Object} params - { page, limit, status, type }
 * @returns {Promise}
 */
export const getMyDisputes = async (params = {}) => {
  const response = await api.get('/users/disputes', { params });
  return response.data;
};

/**
 * Get dispute details
 * @param {string} disputeId
 * @returns {Promise}
 */
export const getDisputeDetails = async (disputeId) => {
  const response = await api.get(`/users/disputes/${disputeId}`);
  return response.data;
};

/**
 * Add comment to dispute
 * @param {string} disputeId
 * @param {Object} data - { comment }
 * @returns {Promise}
 */
export const addDisputeComment = async (disputeId, data) => {
  const response = await api.post(`/users/disputes/${disputeId}/comment`, data);
  return response.data;
};

/**
 * User Ratings API functions
 */

/**
 * Get user's own ratings and reviews
 * @param {Object} params - { page, limit, sortBy, sortOrder }
 * @returns {Promise}
 */
export const getMyRatings = async (params = {}) => {
  const response = await api.get('/ratings/user/my-ratings', { params });
  return response.data;
};

/**
 * Change authenticated user password
 * @param {Object} data - { currentPassword, newPassword }
 * @returns {Promise}
 */
export const changeUserPassword = async (data) => {
  const response = await api.put('/users/profile/change-password', data);
  return response.data;
};

/**
 * Update user notification preferences
 * @param {Object} preferences - { emailAlerts, smsAlerts }
 * @returns {Promise}
 */
export const updateUserNotificationPreferences = async (preferences) => {
  const response = await api.put('/users/profile/notification-preferences', preferences);
  return response.data;
};

// Saved addresses
export const getSavedAddresses = async () => (await api.get('/users/addresses')).data;
export const saveSavedAddresses = async (addresses) => (await api.put('/users/addresses', { addresses })).data;

// First booking with no saved address: keep its location as the default one
export const rememberFirstAddress = async (details, location) => {
  try {
    if ((await getSavedAddresses()).data.addresses.length) return;
    const { village, mandal, district, state } = details;
    await saveSavedAddresses([{ label: 'Home', village, mandal, district, state, lat: location?.lat, lng: location?.lng, isDefault: true }]);
  } catch {
    // Saving the address is a convenience; the booking must go on without it
  }
};
