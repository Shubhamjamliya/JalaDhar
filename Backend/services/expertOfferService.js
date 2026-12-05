/**
 * Experts that admin arranges for "No Expert Nearby" requests.
 *
 * Admin offers one expert on a request. For a few days (admin setting) that
 * customer can see and book that expert for a site near the requested spot,
 * even beyond the expert's service radius. Travel is still charged by the real distance.
 */
const ContactInquiry = require('../models/ContactInquiry');
const { getSetting } = require('./settingsService');
const { calculateDistance } = require('../utils/distanceCalculator');
const { extractLatLng } = require('../utils/geoZoneUtils');
const { getRoadDistances } = require('./roadDistanceService');

const DEFAULT_OFFER_DAYS = 7;
const MAX_OFFER_DAYS = 30;
// The booked site may differ a little from the pin sent with the request
const DEFAULT_SITE_TOLERANCE_KM = 5;
const MAX_SITE_TOLERANCE_KM = 50;

const readLimited = async (key, fallback, max) => {
  const value = Number(await getSetting(key, fallback));
  return Number.isFinite(value) && value > 0 ? Math.min(value, max) : fallback;
};

/** Days a customer has to book an arranged expert */
const getOfferValidDays = () => readLimited('ARRANGED_EXPERT_OFFER_DAYS', DEFAULT_OFFER_DAYS, MAX_OFFER_DAYS);

/** How far the booked site may be from the requested pin */
const getSiteToleranceKm = () => readLimited('ARRANGED_EXPERT_SITE_TOLERANCE_KM', DEFAULT_SITE_TOLERANCE_KM, MAX_SITE_TOLERANCE_KM);

/** Valid offers for this customer whose requested spot is near `point` */
const getActiveOffers = async (userId, point) => {
  const site = extractLatLng(point);
  if (!userId || !site) return [];
  const inquiries = await ContactInquiry.find({
    user: userId,
    'expertOffer.status': { $in: ['OFFERED', 'BOOKED'] },
    'expertOffer.expiresAt': { $gt: new Date() }
  }).select('locationContext expertOffer').lean();
  if (!inquiries.length) return [];

  const toleranceKm = await getSiteToleranceKm();
  return inquiries.filter((inquiry) => {
    const spot = extractLatLng(inquiry.locationContext);
    return spot && calculateDistance(spot.lat, spot.lng, site.lat, site.lng) <= toleranceKm;
  });
};

/** The valid offer of this expert to this customer near `point`, or null */
const findExpertOffer = async (userId, vendorId, point) => {
  const offers = await getActiveOffers(userId, point);
  return offers.find((inquiry) => String(inquiry.expertOffer.vendor) === String(vendorId)) || null;
};

/**
 * Add the experts arranged for this customer to a findVendorsInRange result.
 * `candidates` are the experts already allowed for this search (area, service);
 * arranged experts come first and carry arrangedByAdmin: true.
 */
const withArrangedExperts = async (userId, candidates, point, inRange) => {
  const offers = await getActiveOffers(userId, point);
  if (!offers.length) return inRange;

  const offeredIds = new Set(offers.map((inquiry) => String(inquiry.expertOffer.vendor)));
  const listedIds = new Set(inRange.map((r) => String(r.vendor._id)));
  const extra = candidates.filter((vendor) =>
    offeredIds.has(String(vendor._id)) &&
    !listedIds.has(String(vendor._id)) &&
    extractLatLng(vendor.address?.coordinates));

  const site = extractLatLng(point);
  const distances = extra.length
    ? await getRoadDistances(extra.map((vendor) => extractLatLng(vendor.address.coordinates)), site)
    : [];
  const added = extra.map((vendor, i) => ({
    vendor,
    radiusKm: null,
    distanceKm: distances[i].km,
    distanceSource: distances[i].source,
    arrangedByAdmin: true
  }));
  const flagged = inRange.map((r) => (offeredIds.has(String(r.vendor._id)) ? { ...r, arrangedByAdmin: true } : r));

  return [...added, ...flagged].sort((a, b) =>
    (b.arrangedByAdmin ? 1 : 0) - (a.arrangedByAdmin ? 1 : 0) || a.distanceKm - b.distanceKm);
};

/**
 * Once the advance is paid, record the booking on the arranged-expert request so
 * admin sees it was served. Unpaid bookings leave the request open.
 */
const markOfferBooked = async (booking) => {
  const userId = booking?.user?._id || booking?.user;
  const vendorId = booking?.vendor?._id || booking?.vendor;
  const offer = await findExpertOffer(userId, vendorId, booking?.address?.coordinates);
  if (!offer) return null;
  return ContactInquiry.updateOne(
    { _id: offer._id },
    { $set: { 'expertOffer.status': 'BOOKED', 'expertOffer.booking': booking._id, status: 'RESOLVED' } }
  );
};

/** Same, never failing the payment flow that calls it */
const markOfferBookedSafe = (booking) => markOfferBooked(booking)
  .catch((err) => console.error('Could not update arranged-expert request:', err.message));

module.exports = {
  getOfferValidDays,
  getSiteToleranceKm,
  getActiveOffers,
  findExpertOffer,
  withArrangedExperts,
  markOfferBooked,
  markOfferBookedSafe
};
