const { geocodeAddress } = require('./geocodingService');
const { extractLatLng } = require('../utils/geoZoneUtils');

/**
 * Radius matching needs a point for every expert. Keeps the pinned location,
 * otherwise geocodes the address, otherwise the primary district.
 * Mutates the vendor; the caller saves.
 * @returns {Promise<boolean>} whether the vendor has coordinates
 */
const ensureVendorCoordinates = async (vendor, { districtOnly = false } = {}) => {
  if (extractLatLng(vendor.address?.coordinates)) return true;

  const district = vendor.district || vendor.address?.district;
  const state = vendor.state || vendor.address?.state;
  const attempts = [
    // After a move the saved street and pincode may still describe the old place
    !districtOnly && (vendor.address?.street || vendor.address?.pincode) ? vendor.address : null,
    district && state ? { city: district, state } : null
  ].filter(Boolean);

  for (const attempt of attempts) {
    const found = await geocodeAddress(attempt);
    if (found) {
      vendor.set('address.coordinates', { lat: found.lat, lng: found.lng });
      return true;
    }
  }
  return false;
};

module.exports = { ensureVendorCoordinates };
