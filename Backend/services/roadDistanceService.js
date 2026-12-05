/**
 * One-way road distance from experts to a survey site (Google Routes API).
 * Falls back to straight-line distance, marked as ESTIMATE, when the API
 * is not configured or fails, so listing and booking keep working.
 */
const axios = require('axios');
const { calculateDistance } = require('../utils/distanceCalculator');

const ROUTE_MATRIX_URL = 'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix';
const BATCH_SIZE = 100;
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_MAX = 5000;
// Short, so a quote and the booking that follows it agree after an API failure
const ESTIMATE_TTL_MS = 15 * 60 * 1000;
const cache = new Map();

const cacheKey = (origin, destination) =>
  [origin.lat, origin.lng, destination.lat, destination.lng].map((n) => Number(n).toFixed(4)).join(',');

const remember = (key, km, source) => {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  const ttl = source === 'ROAD' ? CACHE_TTL_MS : ESTIMATE_TTL_MS;
  cache.set(key, { km, source, expiresAt: Date.now() + ttl });
};

const toWaypoint = ({ lat, lng }) => ({
  waypoint: { location: { latLng: { latitude: Number(lat), longitude: Number(lng) } } }
});

const fetchBatch = async (origins, destination, apiKey) => {
  const { data } = await axios.post(
    ROUTE_MATRIX_URL,
    { origins: origins.map(toWaypoint), destinations: [toWaypoint(destination)], travelMode: 'DRIVE' },
    {
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'originIndex,distanceMeters,condition'
      },
      timeout: 8000
    }
  );
  const result = new Map();
  for (const element of Array.isArray(data) ? data : []) {
    if (element.condition !== 'ROUTE_EXISTS') continue;
    // Google omits zero values from the response
    result.set(element.originIndex || 0, (element.distanceMeters || 0) / 1000);
  }
  return result;
};

/**
 * @param {Array<{lat:number,lng:number}>} origins expert locations
 * @param {{lat:number,lng:number}} destination survey site
 * @returns {Promise<Array<{km:number, source:'ROAD'|'ESTIMATE'}>>} same order as origins
 */
const getRoadDistances = async (origins, destination) => {
  const results = new Array(origins.length);
  const pending = [];

  origins.forEach((origin, i) => {
    const hit = cache.get(cacheKey(origin, destination));
    if (hit && hit.expiresAt > Date.now()) {
      results[i] = { km: hit.km, source: hit.source };
    } else {
      pending.push(i);
    }
  });

  const apiKey = process.env.GOOGLE_MAPS_ROUTES_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  if (apiKey) {
    for (let start = 0; start < pending.length; start += BATCH_SIZE) {
      const batch = pending.slice(start, start + BATCH_SIZE);
      try {
        const found = await fetchBatch(batch.map((i) => origins[i]), destination, apiKey);
        batch.forEach((originIndex, position) => {
          if (!found.has(position)) return;
          const km = found.get(position);
          results[originIndex] = { km, source: 'ROAD' };
          remember(cacheKey(origins[originIndex], destination), km, 'ROAD');
        });
      } catch (err) {
        console.warn('[roadDistance] Routes API failed, using straight-line distance:',
          err.response?.data?.[0]?.error?.message || err.response?.data?.error?.message || err.message);
        break;
      }
    }
  }

  return origins.map((origin, i) => {
    if (results[i]) return results[i];
    const km = calculateDistance(Number(origin.lat), Number(origin.lng), Number(destination.lat), Number(destination.lng));
    if (apiKey) remember(cacheKey(origin, destination), km, 'ESTIMATE');
    return { km, source: 'ESTIMATE' };
  });
};

const clearRoadDistanceCache = () => cache.clear();

module.exports = { getRoadDistances, clearRoadDistanceCache };
