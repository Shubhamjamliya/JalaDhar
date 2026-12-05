const mongoose = require('mongoose');
const axios = require('axios');
const Zone = require('../models/Zone');
const State = require('../models/State');
const City = require('../models/City');
const { getSetting } = require('./settingsService');
const { CITY_ZONE_MATCHING_ENABLED } = require('../utils/constants');
const {
  isValidLatLng,
  extractLatLng,
  isPointInPolygon,
  computePolygonAreaApprox,
  simplifyPolygonPoints,
  extractPolygonFromGeoJson
} = require('../utils/geoZoneUtils');

const CITY_BOUNDARY_CACHE = new Map();
const MAX_BOUNDARY_CACHE = 200;

/**
 * Lookup city/district polygon boundary from OpenStreetMap Nominatim.
 * Cached in-memory and simplified to <= 120 vertices.
 */
async function fetchCityBoundaryFromNominatim({ city, state = '', country = 'India' }) {
  const cleanCity = String(city || '').trim();
  const cleanState = String(state || '').trim();
  const cleanCountry = String(country || 'India').trim();
  if (!cleanCity) {
    return { found: false, boundary: [], bounds: null, center: null, displayName: '' };
  }

  const cacheKey = `${cleanCity.toLowerCase()}|${cleanState.toLowerCase()}|${cleanCountry.toLowerCase()}`;
  if (CITY_BOUNDARY_CACHE.has(cacheKey)) {
    return CITY_BOUNDARY_CACHE.get(cacheKey);
  }

  const queries = [
    [cleanCity, cleanState, cleanCountry].filter(Boolean).join(', '),
    [`${cleanCity} district`, cleanState, cleanCountry].filter(Boolean).join(', ')
  ];

  let matched = null;
  for (const q of queries) {
    try {
      const osmRes = await axios.get('https://nominatim.openstreetmap.org/search', {
        params: { q, format: 'jsonv2', polygon_geojson: 1, addressdetails: 0, limit: 5 },
        headers: { 'User-Agent': 'JalaDhar-AdminPortal/1.0', 'Accept-Language': 'en' },
        timeout: 8000
      });
      const list = Array.isArray(osmRes.data) ? osmRes.data : [];
      matched = list.find(
        (item) => item?.geojson && (item.geojson.type === 'Polygon' || item.geojson.type === 'MultiPolygon')
      );
      if (matched) break;
    } catch (err) {
      console.warn('[zoneService] Nominatim boundary lookup warning:', err.message);
    }
  }

  if (!matched) {
    return { found: false, boundary: [], bounds: null, center: null, displayName: '' };
  }

  const rawRing = extractPolygonFromGeoJson(matched.geojson);
  if (rawRing.length < 3) {
    return { found: false, boundary: [], bounds: null, center: null, displayName: '' };
  }

  const boundary = simplifyPolygonPoints(rawRing, 120);
  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;
  for (const pt of boundary) {
    if (pt.lat > north) north = pt.lat;
    if (pt.lat < south) south = pt.lat;
    if (pt.lng > east) east = pt.lng;
    if (pt.lng < west) west = pt.lng;
  }

  const payload = {
    found: true,
    boundary,
    bounds: { north, south, east, west },
    center: {
      lat: Number(matched.lat) || (north + south) / 2,
      lng: Number(matched.lon) || (east + west) / 2
    },
    displayName: matched.display_name || cleanCity
  };

  if (CITY_BOUNDARY_CACHE.size >= MAX_BOUNDARY_CACHE) {
    const firstKey = CITY_BOUNDARY_CACHE.keys().next().value;
    CITY_BOUNDARY_CACHE.delete(firstKey);
  }
  CITY_BOUNDARY_CACHE.set(cacheKey, payload);
  return payload;
}

/**
 * Format a Zone document into a consistent public/API summary object.
 */
function formatZoneSummary(zone) {
  if (!zone) return null;
  const z = typeof zone.toObject === 'function' ? zone.toObject() : zone;
  return {
    _id: z._id,
    id: z._id?.toString(),
    name: z.name,
    displayName: z.displayName || z.name,
    country: z.country || 'India',
    state: z.state || '',
    district: z.district || '',
    city: z.city || '',
    cityId: z.cityId?._id || z.cityId || null,
    stateId: z.stateId?._id || z.stateId || null,
    unit: z.unit || 'km',
    coordinates: z.coordinates || [],
    isActive: z.isActive !== false,
    priority: z.priority || 0,
    allowOverlap: Boolean(z.allowOverlap),
    color: z.color || '#2563EB'
  };
}

/**
 * Filter out any zones whose linked State or City is marked inactive (Circuit Breaker pattern).
 * Unlinked legacy zones (stateId=null, cityId=null) pass through based on zone.isActive alone.
 */
async function filterParentActiveZones(zones = []) {
  if (!Array.isArray(zones) || zones.length === 0) return [];

  const stateIds = [...new Set(zones.map((z) => z.stateId?._id || z.stateId).filter(Boolean).map(String))];
  const cityIds = [...new Set(zones.map((z) => z.cityId?._id || z.cityId).filter(Boolean).map(String))];

  const [inactiveStates, inactiveCities] = await Promise.all([
    stateIds.length > 0
      ? State.find({ _id: { $in: stateIds }, isActive: false }).select('_id').lean()
      : Promise.resolve([]),
    cityIds.length > 0
      ? City.find({ _id: { $in: cityIds }, isActive: false }).select('_id').lean()
      : Promise.resolve([])
  ]);

  if (inactiveStates.length === 0 && inactiveCities.length === 0) {
    return zones;
  }

  const offStateSet = new Set(inactiveStates.map((s) => s._id.toString()));
  const offCitySet = new Set(inactiveCities.map((c) => c._id.toString()));

  return zones.filter((z) => {
    const sId = z.stateId?._id || z.stateId;
    const cId = z.cityId?._id || z.cityId;
    if (sId && offStateSet.has(sId.toString())) return false;
    if (cId && offCitySet.has(cId.toString())) return false;
    return true;
  });
}

/**
 * Lookup an active zone by ID and verify its parent State & City are also active.
 * Returns null if the zone does not exist, is inactive, or is paused by an inactive parent.
 */
async function getEffectiveActiveZoneById(zoneId) {
  if (!CITY_ZONE_MATCHING_ENABLED) return null;
  if (!zoneId || !mongoose.Types.ObjectId.isValid(zoneId)) return null;
  const zone = await Zone.findOne({ _id: zoneId, isActive: true }).lean();
  if (!zone) return null;
  const live = await filterParentActiveZones([zone]);
  return live.length > 0 ? live[0] : null;
}

/**
 * Fetch all active zones whose parent State & City are also active, sorted by priority desc, createdAt asc.
 */
async function getActiveZones() {
  if (!CITY_ZONE_MATCHING_ENABLED) return [];
  const zones = await Zone.find({ isActive: true })
    .sort({ priority: -1, createdAt: 1 })
    .lean();
  return filterParentActiveZones(zones);
}

/**
 * Check whether strict polygon zone enforcement is enabled and whether effective active zones exist.
 */
async function getZoneEnforcementStatus() {
  if (!CITY_ZONE_MATCHING_ENABLED) {
    return { strictZoneEnforcement: false, hasActiveZones: false, activeZonesCount: 0 };
  }
  const [strictSetting, activeZones] = await Promise.all([
    getSetting('STRICT_ZONE_ENFORCEMENT', true),
    getActiveZones()
  ]);
  const activeCount = activeZones.length;
  return {
    strictZoneEnforcement: Boolean(strictSetting),
    hasActiveZones: activeCount > 0,
    activeZonesCount: activeCount
  };
}

/**
 * Detect which active zone contains (lat, lng).
 * Uses MongoDB $geoIntersects backed by 2dsphere index, verified with deterministic ray-casting,
 * and falls back to scanning active zones if needed.
 * Overlapping zones are resolved deterministically by: priority DESC, polygon area ASC, createdAt ASC.
 */
async function detectZoneForPoint(lat, lng) {
  // With zones off no location is ever out of service because of a polygon
  if (!CITY_ZONE_MATCHING_ENABLED) {
    return { status: 'IN_SERVICE', zone: null, matchedZones: [] };
  }
  if (!isValidLatLng(lat, lng)) {
    return {
      status: 'OUT_OF_SERVICE',
      zone: null,
      matchedZones: []
    };
  }

  const numLat = Number(lat);
  const numLng = Number(lng);

  let candidates = [];
  try {
    candidates = await Zone.find({
      isActive: true,
      geometry: {
        $geoIntersects: {
          $geometry: {
            type: 'Point',
            coordinates: [numLng, numLat]
          }
        }
      }
    })
      .sort({ priority: -1, createdAt: 1 })
      .lean();
  } catch (geoErr) {
    console.warn('[zoneService] $geoIntersects fallback to JS scan:', geoErr.message);
    candidates = await getActiveZones();
  }

  // Verify with JS point-in-polygon (handles boundary points consistently and cleans up edge cases)
  let matched = candidates.filter((z) => isPointInPolygon(numLat, numLng, z.coordinates));

  // Apply Circuit Breaker: exclude zones whose parent State or City is paused
  matched = await filterParentActiveZones(matched);

  // If $geoIntersects returned nothing (e.g. boundary tolerance), double check effective active zones via inclusive ray-cast
  if (matched.length === 0 && candidates.length === 0) {
    const allActive = await getActiveZones();
    matched = allActive.filter((z) => isPointInPolygon(numLat, numLng, z.coordinates));
  }

  if (matched.length === 0) {
    return {
      status: 'OUT_OF_SERVICE',
      zone: null,
      matchedZones: []
    };
  }

  matched.sort((a, b) => {
    const pDiff = (b.priority || 0) - (a.priority || 0);
    if (pDiff !== 0) return pDiff;
    const areaDiff = computePolygonAreaApprox(a.coordinates) - computePolygonAreaApprox(b.coordinates);
    if (Math.abs(areaDiff) > 1e-12) return areaDiff;
    return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
  });

  return {
    status: 'IN_SERVICE',
    zone: formatZoneSummary(matched[0]),
    matchedZones: matched.map(formatZoneSummary)
  };
}

/**
 * Verify if (lat, lng) lies inside a specific active Zone.
 */
async function isPointInZone(lat, lng, zoneOrId) {
  if (!isValidLatLng(lat, lng) || !zoneOrId) {
    return { inside: false, zone: null };
  }

  let zone = zoneOrId;
  if (typeof zoneOrId === 'string' || !zoneOrId.coordinates) {
    zone = await Zone.findById(zoneOrId).lean();
  }

  if (!zone || zone.isActive === false) {
    return { inside: false, zone: zone || null };
  }

  const live = await filterParentActiveZones([zone]);
  if (live.length === 0) {
    return { inside: false, zone: formatZoneSummary(zone) };
  }

  const inside = isPointInPolygon(Number(lat), Number(lng), zone.coordinates);
  return { inside, zone: formatZoneSummary(zone) };
}

/**
 * Check whether a vendor belongs to a zone via:
 * 1) Explicit primary zoneId or additionalZoneIds
 * 2) Vendor's saved geo coordinates falling inside the zone polygon (legacy/fallback)
 */
function isVendorInZone(vendor, zone) {
  if (!CITY_ZONE_MATCHING_ENABLED) return true;
  if (!vendor || !zone) return false;
  const targetZoneId = (zone._id || zone.id || zone).toString();

  if (vendor.zoneId && (vendor.zoneId._id || vendor.zoneId).toString() === targetZoneId) {
    return true;
  }

  if (
    Array.isArray(vendor.additionalZoneIds) &&
    vendor.additionalZoneIds.some((id) => id && (id._id || id).toString() === targetZoneId)
  ) {
    return true;
  }

  // City-first expert coverage: expert serving "all zones in their selected city" matches any zone in that city
  const zoneCityId = zone.cityId?._id || zone.cityId;
  const vendorCityId = vendor.cityId?._id || vendor.cityId;
  if (
    vendor.coverAllCityZones !== false &&
    zoneCityId &&
    vendorCityId &&
    zoneCityId.toString() === vendorCityId.toString()
  ) {
    return true;
  }

  const coords = extractLatLng(vendor.address?.coordinates || vendor.address);
  if (coords && Array.isArray(zone.coordinates) && zone.coordinates.length >= 3) {
    return isPointInPolygon(coords.lat, coords.lng, zone.coordinates);
  }

  return false;
}

/**
 * Build a MongoDB query clause for Vendors belonging to a zone
 * (explicit zoneId/additionalZoneIds, city-wide coverage on matching cityId, geoPoint inside polygon, or legacy un-geopointed docs).
 * Pair with `isVendorInZone(v, zone)` post-filter so legacy docs without geoPoint are handled cleanly.
 */
function buildVendorZoneFilter(zone) {
  if (!CITY_ZONE_MATCHING_ENABLED || !zone || !zone._id) return {};
  const orClauses = [
    { zoneId: zone._id },
    { additionalZoneIds: zone._id }
  ];

  const zoneCityId = zone.cityId?._id || zone.cityId;
  if (zoneCityId) {
    orClauses.push({
      cityId: zoneCityId,
      coverAllCityZones: { $ne: false }
    });
  }

  if (zone.geometry && zone.geometry.type === 'Polygon') {
    orClauses.push({
      'address.geoPoint': {
        $geoWithin: {
          $geometry: zone.geometry
        }
      }
    });
  }

  // Include legacy vendors that have lat/lng without geoPoint yet; post-filter with isVendorInZone
  orClauses.push({
    zoneId: null,
    'address.geoPoint': { $exists: false },
    'address.coordinates.lat': { $ne: null },
    'address.coordinates.lng': { $ne: null }
  });

  return { $or: orClauses };
}

/**
 * Check whether a state or city has been explicitly disabled by Admin, returning any custom message.
 * Checks by exact state/city name AND by any polygon zone containing (lat, lng) whose parent City or State is disabled.
 */
async function checkAreaAvailability({ state = '', city = '', lat = null, lng = null, customer = false } = {}) {
  // Radius mode: customers book only inside States the admin has listed
  if (!CITY_ZONE_MATCHING_ENABLED && customer) {
    return require('./serviceAreaService').checkCustomerArea({ state, lat, lng });
  }
  const escapeRx = (val) => String(val).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const cleanState = String(state || '').trim();
  const cleanCity = CITY_ZONE_MATCHING_ENABLED ? String(city || '').trim() : '';
  const hasCoords = CITY_ZONE_MATCHING_ENABLED && isValidLatLng(lat, lng);

  if (!cleanState && !cleanCity && !hasCoords) {
    return { blocked: false, scope: null, unavailableMessage: null };
  }

  let matchedState = null;
  if (cleanState) {
    matchedState = await State.findOne({ name: new RegExp(`^${escapeRx(cleanState)}$`, 'i') }).lean();
  }

  let matchedCity = null;
  if (cleanCity) {
    const cityFilter = { name: new RegExp(`^${escapeRx(cleanCity)}$`, 'i') };
    if (matchedState) cityFilter.stateId = matchedState._id;
    matchedCity = await City.findOne(cityFilter).lean();
    if (!matchedCity && matchedState) {
      matchedCity = await City.findOne({ name: new RegExp(`^${escapeRx(cleanCity)}$`, 'i') }).lean();
    }
    if (matchedCity && !matchedState && matchedCity.stateId) {
      matchedState = await State.findById(matchedCity.stateId).lean();
    }
  }

  // Coordinate-aware parent lookup: even if neighborhood/spelling differs, a pin inside a zone
  // belonging to a disabled City or State inherits that City/State's disabled block.
  if (hasCoords && (!matchedCity || matchedCity.isActive !== false) && (!matchedState || matchedState.isActive !== false)) {
    const numLat = Number(lat);
    const numLng = Number(lng);
    let hitZones = [];
    try {
      hitZones = await Zone.find({
        geometry: { $geoIntersects: { $geometry: { type: 'Point', coordinates: [numLng, numLat] } } }
      }).lean();
    } catch {
      const allZones = await Zone.find({}).lean();
      hitZones = allZones.filter((z) => isPointInPolygon(numLat, numLng, z.coordinates));
    }
    for (const hz of hitZones) {
      if (!isPointInPolygon(numLat, numLng, hz.coordinates)) continue;
      if (hz.cityId) {
        const cDoc = await City.findById(hz.cityId).lean();
        if (cDoc && cDoc.isActive === false) {
          return {
            blocked: true,
            scope: 'CITY',
            unavailableMessage: cDoc.unavailableMessage?.trim()
              || `Services in ${cDoc.name} are currently paused / unavailable.`,
          };
        }
      }
      if (hz.stateId) {
        const sDoc = await State.findById(hz.stateId).lean();
        if (sDoc && sDoc.isActive === false) {
          return {
            blocked: true,
            scope: 'STATE',
            unavailableMessage: sDoc.unavailableMessage?.trim()
              || `Services in ${sDoc.name} are currently paused / unavailable.`,
          };
        }
      }
    }
  }

  if (matchedCity && matchedCity.isActive === false) {
    return {
      blocked: true,
      scope: 'CITY',
      unavailableMessage: matchedCity.unavailableMessage?.trim()
        || `Services in ${matchedCity.name} are currently paused / unavailable.`,
    };
  }

  if (matchedState && matchedState.isActive === false) {
    return {
      blocked: true,
      scope: 'STATE',
      unavailableMessage: matchedState.unavailableMessage?.trim()
        || `Services in ${matchedState.name} are currently paused / unavailable.`,
    };
  }

  return { blocked: false, scope: null, unavailableMessage: null };
}

/**
 * Validate that a cityId refers to an active City whose parent State (if linked) is also active.
 */
async function validateActiveCityAndState(cityId) {
  if (!cityId || !mongoose.Types.ObjectId.isValid(cityId)) {
    return { valid: false, message: 'Invalid operating city selected', cityDoc: null };
  }
  const cityDoc = await City.findOne({ _id: cityId, isActive: true }).lean();
  if (!cityDoc) {
    return { valid: false, message: 'Selected operating city is inactive or not found', cityDoc: null };
  }
  if (cityDoc.stateId) {
    const parentState = await State.findOne({ _id: cityDoc.stateId, isActive: true }).lean();
    if (!parentState) {
      return { valid: false, message: 'Selected city state is currently inactive', cityDoc: null };
    }
  }
  return { valid: true, message: null, cityDoc };
}

module.exports = {
  formatZoneSummary,
  filterParentActiveZones,
  getEffectiveActiveZoneById,
  getActiveZones,
  getZoneEnforcementStatus,
  detectZoneForPoint,
  isPointInZone,
  isVendorInZone,
  buildVendorZoneFilter,
  fetchCityBoundaryFromNominatim,
  checkAreaAvailability,
  validateActiveCityAndState
};
