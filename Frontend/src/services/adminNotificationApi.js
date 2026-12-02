import api from './api';

export const previewAdminNotification = async (payload) => {
  const response = await api.post('/admin/notifications/preview', payload);
  return response.data;
};

export const sendAdminNotification = async (payload) => {
  const response = await api.post('/admin/notifications/send', payload);
  return response.data;
};

export const getNotificationCampaigns = async (params = {}) => {
  const response = await api.get('/admin/notifications/campaigns', { params });
  return response.data;
};

export const getNotificationTemplates = async () => {
  const response = await api.get('/admin/notifications/templates');
  return response.data;
};

export const saveNotificationTemplate = async (payload) => {
  const response = await api.post('/admin/notifications/templates', payload);
  return response.data;
};

export const deleteNotificationTemplate = async (templateId) => {
  const response = await api.delete(`/admin/notifications/templates/${templateId}`);
  return response.data;
};
