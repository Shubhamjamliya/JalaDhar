import axios from 'axios';
import api from './api';

const publicApi = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL,
});

/**
 * Public: Get all active service zones
 */
export const getActiveZones = async () => {
  const response = await publicApi.get('/zones/active');
  return response.data;
};

/**
 * Public: Detect matching zone for coordinates (IN_SERVICE / OUT_OF_SERVICE)
 */
export const detectZone = async (lat, lng, extra = {}) => {
  const response = await publicApi.get('/zones/detect', { params: { lat, lng, ...extra } });
  return response.data;
};

/**
 * Public: Get active & disabled States/Cities with custom disabled messages
 */
export const getLocationsStatus = async () => {
  const response = await publicApi.get('/locations/status');
  return response.data;
};

/**
 * Public: Get active states
 */
export const getActiveStates = async () => {
  const response = await publicApi.get('/states/active');
  return response.data;
};

/**
 * Public: Get active cities (optionally filtered by stateId)
 */
export const getActiveCities = async (stateId) => {
  const response = await publicApi.get('/cities/active', { params: stateId ? { stateId } : {} });
  return response.data;
};

// ─── Admin: States CRUD ──────────────────────────────────────────────────────

export const adminGetStates = async (params = {}) => {
  const response = await api.get('/admin/states', { params });
  return response.data;
};

export const adminCreateState = async (data) => {
  const response = await api.post('/admin/states', data);
  return response.data;
};

export const adminUpdateState = async (stateId, data) => {
  const response = await api.put(`/admin/states/${stateId}`, data);
  return response.data;
};

export const adminToggleStateStatus = async (stateId, isActive) => {
  const response = await api.patch(`/admin/states/${stateId}/status`, { isActive });
  return response.data;
};

export const adminDeleteState = async (stateId) => {
  const response = await api.delete(`/admin/states/${stateId}`);
  return response.data;
};

// ─── Admin: Cities CRUD ──────────────────────────────────────────────────────

export const adminGetCities = async (params = {}) => {
  const response = await api.get('/admin/cities', { params });
  return response.data;
};

export const adminCreateCity = async (data) => {
  const response = await api.post('/admin/cities', data);
  return response.data;
};

export const adminUpdateCity = async (cityId, data) => {
  const response = await api.put(`/admin/cities/${cityId}`, data);
  return response.data;
};

export const adminToggleCityStatus = async (cityId, isActive) => {
  const response = await api.patch(`/admin/cities/${cityId}/status`, { isActive });
  return response.data;
};

export const adminDeleteCity = async (cityId) => {
  const response = await api.delete(`/admin/cities/${cityId}`);
  return response.data;
};

// ─── Admin: Service Zones CRUD ───────────────────────────────────────────────

/**
 * Admin: List all zones (with vendor/booking counts)
 */
export const adminGetZones = async (params = {}) => {
  const response = await api.get('/admin/zones', { params });
  return response.data;
};

/**
 * Admin: Get single zone details by ID
 */
export const adminGetZoneById = async (zoneId) => {
  const response = await api.get(`/admin/zones/${zoneId}`);
  return response.data;
};

/**
 * Admin: Fetch city/district boundary polygon outline (soft visual reference on editor map)
 */
export const adminGetCityBoundary = async ({ city, state = '', country = 'India' }) => {
  const response = await api.get('/admin/zones/city-boundary', {
    params: { city, state, country },
  });
  return response.data;
};

/**
 * Admin: Create a new zone
 */
export const adminCreateZone = async (zoneData) => {
  const response = await api.post('/admin/zones', zoneData);
  return response.data;
};

/**
 * Admin: Update an existing zone
 */
export const adminUpdateZone = async (zoneId, zoneData) => {
  const response = await api.put(`/admin/zones/${zoneId}`, zoneData);
  return response.data;
};

/**
 * Admin: Toggle active status of a zone
 */
export const adminToggleZoneStatus = async (zoneId, isActive) => {
  const response = await api.patch(`/admin/zones/${zoneId}/status`, { isActive });
  return response.data;
};

/**
 * Admin: Delete a zone
 */
export const adminDeleteZone = async (zoneId, force = false) => {
  const response = await api.delete(`/admin/zones/${zoneId}`, { params: force ? { force: true } : {} });
  return response.data;
};

/**
 * Admin: Sync unzoned vendors falling inside zone polygon
 */
export const adminSyncVendorsInZone = async (zoneId) => {
  const response = await api.post(`/admin/zones/${zoneId}/sync-vendors`);
  return response.data;
};

/**
 * Admin: Update an expert's primary zone & additional zones
 */
export const adminUpdateVendorZones = async (vendorId, payload) => {
  const response = await api.patch(`/admin/vendors/${vendorId}/zones`, payload);
  return response.data;
};

/**
 * Admin: Toggle STRICT_ZONE_ENFORCEMENT setting
 */
export const adminUpdateZoneEnforcement = async (strictZoneEnforcement) => {
  const response = await api.put('/admin/settings/STRICT_ZONE_ENFORCEMENT', {
    value: Boolean(strictZoneEnforcement),
    label: 'Strict Service Zone Enforcement',
    description: 'When enabled, customer discovery/bookings outside active service zones show Coming Soon & capture Expansion Requests.'
  });
  return response.data;
};
