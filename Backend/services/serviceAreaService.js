/**
 * Customers can book only in States the admin has added and kept active.
 * Until the admin adds a first State, the whole country is open.
 * Experts are not restricted, so one near a border can serve a listed State.
 */
const State = require('../models/State');
const { reverseGeocode } = require('./geocodingService');
const { isValidLatLng } = require('../utils/geoZoneUtils');

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 5000;
const stateCache = new Map();

const OPEN = { blocked: false, scope: null, unavailableMessage: null };

// "Jammu & Kashmir" and "Jammu and Kashmir" match
const normalizeName = (name) => String(name || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');

/** State at a point, from Google. null when unknown or Google is unavailable */
const stateAtPoint = async (lat, lng) => {
  const key = `${Number(lat).toFixed(3)},${Number(lng).toFixed(3)}`;
  const hit = stateCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.name;

  const found = await reverseGeocode(lat, lng);
  if (!found) return null;
  const component = (found.addressComponents || []).find((c) => (c.types || []).includes('administrative_area_level_1'));
  const name = component?.long_name || null;
  if (stateCache.size >= CACHE_MAX) stateCache.delete(stateCache.keys().next().value);
  stateCache.set(key, { name, expiresAt: Date.now() + CACHE_TTL_MS });
  return name;
};

/**
 * @param {{state?:string, lat?:number, lng?:number}} where the survey site is
 * @returns {Promise<{blocked:boolean, scope:string|null, unavailableMessage:string|null}>}
 */
const checkCustomerArea = async ({ state = '', lat = null, lng = null } = {}) => {
  const states = await State.find({}).select('name isActive unavailableMessage').lean();
  if (states.length === 0) return OPEN;

  // The map pin decides; the state name the app sends is only a fallback
  const pinState = isValidLatLng(lat, lng) ? await stateAtPoint(Number(lat), Number(lng)) : null;
  const name = pinState || String(state || '').trim();
  if (!name) return OPEN;

  const match = states.find((s) => normalizeName(s.name) === normalizeName(name));
  if (match?.isActive) return OPEN;
  return {
    blocked: true,
    scope: 'STATE',
    unavailableMessage: match?.unavailableMessage?.trim()
      || (match
        ? `Services in ${match.name} are currently paused.`
        : `Our services are not available in ${name} yet.`)
  };
};

const clearStateCache = () => stateCache.clear();

module.exports = { checkCustomerArea, clearStateCache };
