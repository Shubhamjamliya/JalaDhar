/**
 * Expert coverage by radius.
 * An expert serves a survey site when the one-way road distance is within
 * their radius: the admin default, or a larger value they chose themselves.
 */
const { getSetting } = require('./settingsService');
const { getRoadDistances } = require('./roadDistanceService');
const { calculateDistance } = require('../utils/distanceCalculator');
const { extractLatLng } = require('../utils/geoZoneUtils');
const { CITY_ZONE_MATCHING_ENABLED } = require('../utils/constants');

const DEFAULT_RADIUS_KM = 200;
const MAX_RADIUS_KM = 500;

/** Only one matching system runs at a time */
const isRadiusMatchingEnabled = () => !CITY_ZONE_MATCHING_ENABLED;

const getDefaultRadiusKm = async () => {
  const value = Number(await getSetting('DEFAULT_SERVICE_RADIUS_KM', DEFAULT_RADIUS_KM));
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_RADIUS_KM;
  return Math.min(value, MAX_RADIUS_KM);
};

/** "250 km" -> 250. Old options such as "Entire State" -> null */
const parseRadiusKm = (value) => {
  const km = parseInt(value, 10);
  return Number.isFinite(km) && km > 0 ? km : null;
};

const getEffectiveRadiusKm = (vendor, defaultKm) =>
  Math.max(defaultKm, Math.min(parseRadiusKm(vendor?.serviceRadius) || 0, MAX_RADIUS_KM));

/**
 * Value to store for an expert's choice. Anything at or below the default is
 * stored as null so the expert keeps following the admin default.
 */
const normalizeServiceRadius = (value, defaultKm) => {
  const km = parseRadiusKm(value);
  return km && km > defaultKm ? `${Math.min(km, MAX_RADIUS_KM)} km` : null;
};

const getVendorPoint = (vendor) => extractLatLng(vendor?.address?.coordinates);

/**
 * Keep the vendors that serve `point`, nearest first.
 * @returns {Promise<Array<{vendor, distanceKm:number, distanceSource:string, radiusKm:number}>>}
 */
const findVendorsInRange = async (vendors, point) => {
  const destination = extractLatLng(point);
  if (!destination) return [];
  const defaultKm = await getDefaultRadiusKm();

  // Road distance is never shorter than straight-line, so drop the obvious misses
  // before paying for a route lookup
  const candidates = [];
  for (const vendor of vendors) {
    const origin = getVendorPoint(vendor);
    if (!origin) continue;
    const radiusKm = getEffectiveRadiusKm(vendor, defaultKm);
    if (calculateDistance(origin.lat, origin.lng, destination.lat, destination.lng) > radiusKm) continue;
    candidates.push({ vendor, origin, radiusKm });
  }

  const distances = await getRoadDistances(candidates.map((c) => c.origin), destination);

  return candidates
    .map(({ vendor, radiusKm }, i) => ({
      vendor,
      radiusKm,
      distanceKm: distances[i].km,
      distanceSource: distances[i].source
    }))
    .filter((c) => c.distanceKm <= c.radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
};

/**
 * Check one expert against one survey site.
 * @returns {Promise<{inRange:boolean, distanceKm:number|null, distanceSource:string|null, message:string|null}>}
 */
const checkVendorInRange = async (vendor, point) => {
  const miss = (message, distanceKm = null, distanceSource = null) =>
    ({ inRange: false, distanceKm, distanceSource, message });

  const destination = extractLatLng(point);
  if (!destination) return miss('Please pin the survey location on the map.');
  const origin = getVendorPoint(vendor);
  if (!origin) return miss('Selected expert has not set a map location yet.');

  const radiusKm = getEffectiveRadiusKm(vendor, await getDefaultRadiusKm());
  const [{ km, source }] = await getRoadDistances([origin], destination);
  if (km > radiusKm) {
    return miss(`Your location is ${Math.round(km)} km from this expert, beyond their ${radiusKm} km service radius.`, km, source);
  }
  return { inRange: true, distanceKm: km, distanceSource: source, message: null };
};

module.exports = {
  DEFAULT_RADIUS_KM,
  MAX_RADIUS_KM,
  isRadiusMatchingEnabled,
  getDefaultRadiusKm,
  parseRadiusKm,
  getEffectiveRadiusKm,
  normalizeServiceRadius,
  findVendorsInRange,
  checkVendorInRange
};

/** Waitlisted ("city not launched") experts are only hidden under zone matching */
module.exports.waitlistFilter = () =>
  (CITY_ZONE_MATCHING_ENABLED ? { coverageStatus: { $ne: 'WAITLISTED_CITY' } } : {});
