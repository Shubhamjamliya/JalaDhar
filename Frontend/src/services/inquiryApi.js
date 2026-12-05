import axios from 'axios';
import api from './api';

const publicApi = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

/**
 * Public: Submit a contact inquiry from the landing page
 */
export const submitContactInquiry = async (data, { asCustomer = false } = {}) => {
  // A logged-in customer's request is linked to their account, so admin can arrange an expert
  const token = asCustomer ? localStorage.getItem('accessToken') : null;
  const response = await publicApi.post('/contact', data, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
  return response.data;
};

/**
 * Admin: closest experts to a "No Expert Nearby" request, by road
 */
export const getInquiryNearestExperts = async (id) => {
  const response = await api.get(`/admin/inquiries/${id}/nearest-experts`);
  return response.data;
};

/**
 * Admin: offer an expert to the customer of a request
 */
export const offerInquiryExpert = async (id, vendorId) => {
  const response = await api.post(`/admin/inquiries/${id}/offer`, { vendorId });
  return response.data;
};

/**
 * Admin: withdraw an offered expert
 */
export const cancelInquiryExpertOffer = async (id) => {
  const response = await api.delete(`/admin/inquiries/${id}/offer`);
  return response.data;
};

/**
 * Admin: Get all inquiries with optional status, search, and pagination
 */
export const getAdminInquiries = async (params = {}) => {
  const response = await api.get('/admin/inquiries', { params });
  return response.data;
};

/**
 * Admin: Get summary statistics for inquiries
 */
export const getAdminInquiryStats = async () => {
  const response = await api.get('/admin/inquiries/stats');
  return response.data;
};

/**
 * Admin: Update inquiry status and notes
 */
export const updateAdminInquiry = async (id, data) => {
  const response = await api.patch(`/admin/inquiries/${id}`, data);
  return response.data;
};

/**
 * Admin: Delete an inquiry
 */
export const deleteAdminInquiry = async (id) => {
  const response = await api.delete(`/admin/inquiries/${id}`);
  return response.data;
};
