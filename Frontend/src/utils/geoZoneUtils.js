/**
 * Client-side Geospatial Zone Utilities
 * Mirrors Backend/utils/geoZoneUtils.js for instant UI zone detection,
 * polygon validation, and Google address_components extraction.
 */

const EPSILON = 1e-9;

export function isValidLatLng(lat, lng) {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
  if (lat === '' || lng === '') return false;
  const numLat = Number(lat);
  const numLng = Number(lng);
  return (
    Number.isFinite(numLat) &&
    Number.isFinite(numLng) &&
    numLat >= -90 &&
    numLat <= 90 &&
    numLng >= -180 &&
    numLng <= 180
  );
}

function isPointOnSegment(px, py, x1, y1, x2, y2) {
  const cross = (py - y1) * (x2 - x1) - (px - x1) * (y2 - y1);
  if (Math.abs(cross) > EPSILON) return false;
  return (
    px >= Math.min(x1, x2) - EPSILON &&
    px <= Math.max(x1, x2) + EPSILON &&
    py >= Math.min(y1, y2) - EPSILON &&
    py <= Math.max(y1, y2) + EPSILON
  );
}

export function isPointInPolygon(lat, lng, points = []) {
  if (!isValidLatLng(lat, lng) || !Array.isArray(points) || points.length < 3) return false;
  const px = Number(lng);
  const py = Number(lat);
  let inside = false;

  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = Number(points[i].lng);
    const yi = Number(points[i].lat);
    const xj = Number(points[j].lng);
    const yj = Number(points[j].lat);

    if (isPointOnSegment(px, py, xi, yi, xj, yj)) {
      return true;
    }

    const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }

  return inside;
}

function polygonAreaApprox(points = []) {
  if (!Array.isArray(points) || points.length < 3) return Number.MAX_SAFE_INTEGER;
  let area = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    area += (Number(points[j].lng) + Number(points[i].lng)) * (Number(points[j].lat) - Number(points[i].lat));
  }
  return Math.abs(area / 2);
}

/**
 * Find the highest-priority active zone containing (lat, lng).
 */
export function findMatchingZone(lat, lng, zones = []) {
  if (!isValidLatLng(lat, lng) || !Array.isArray(zones)) return null;
  const matched = zones.filter((z) => z?.isActive !== false && isPointInPolygon(lat, lng, z.coordinates));
  if (matched.length === 0) return null;

  matched.sort((a, b) => {
    const pDiff = (b.priority || 0) - (a.priority || 0);
    if (pDiff !== 0) return pDiff;
    return polygonAreaApprox(a.coordinates) - polygonAreaApprox(b.coordinates);
  });
  return matched[0];
}

function getBoundingBox(points = []) {
  let minLat = 90;
  let maxLat = -90;
  let minLng = 180;
  let maxLng = -180;
  for (const pt of points) {
    const lat = Number(pt.lat);
    const lng = Number(pt.lng);
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  return { minLat, maxLat, minLng, maxLng };
}

function isPointStrictlyInsidePolygon(lat, lng, points) {
  if (!isValidLatLng(lat, lng) || !Array.isArray(points) || points.length < 3) return false;
  const px = Number(lng);
  const py = Number(lat);
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    if (isPointOnSegment(px, py, Number(points[j].lng), Number(points[j].lat), Number(points[i].lng), Number(points[i].lat))) {
      return false;
    }
  }
  return isPointInPolygon(lat, lng, points);
}

function segmentsProperlyIntersect(a1, a2, b1, b2) {
  const ax1 = Number(a1.lng);
  const ay1 = Number(a1.lat);
  const ax2 = Number(a2.lng);
  const ay2 = Number(a2.lat);
  const bx1 = Number(b1.lng);
  const by1 = Number(b1.lat);
  const bx2 = Number(b2.lng);
  const by2 = Number(b2.lat);

  const orient = (px, py, qx, qy, rx, ry) => (qy - py) * (rx - qx) - (qx - px) * (ry - qy);
  const o1 = orient(ax1, ay1, ax2, ay2, bx1, by1);
  const o2 = orient(ax1, ay1, ax2, ay2, bx2, by2);
  const o3 = orient(bx1, by1, bx2, by2, ax1, ay1);
  const o4 = orient(bx1, by1, bx2, by2, ax2, ay2);

  return ((o1 > EPSILON && o2 < -EPSILON) || (o1 < -EPSILON && o2 > EPSILON)) &&
         ((o3 > EPSILON && o4 < -EPSILON) || (o3 < -EPSILON && o4 > EPSILON));
}

export function doPolygonsOverlap(polyA = [], polyB = []) {
  if (!Array.isArray(polyA) || !Array.isArray(polyB) || polyA.length < 3 || polyB.length < 3) {
    return false;
  }
  const boxA = getBoundingBox(polyA);
  const boxB = getBoundingBox(polyB);
  if (
    boxA.maxLat <= boxB.minLat + EPSILON ||
    boxB.maxLat <= boxA.minLat + EPSILON ||
    boxA.maxLng <= boxB.minLng + EPSILON ||
    boxB.maxLng <= boxA.minLng + EPSILON
  ) {
    return false;
  }

  for (let i = 0; i < polyA.length; i++) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % polyA.length];
    for (let j = 0; j < polyB.length; j++) {
      const b1 = polyB[j];
      const b2 = polyB[(j + 1) % polyB.length];
      if (segmentsProperlyIntersect(a1, a2, b1, b2)) return true;
    }
  }

  for (let i = 0; i < polyA.length; i++) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % polyA.length];
    if (isPointStrictlyInsidePolygon(a1.lat, a1.lng, polyB)) return true;
    if (isPointStrictlyInsidePolygon((Number(a1.lat) + Number(a2.lat)) / 2, (Number(a1.lng) + Number(a2.lng)) / 2, polyB)) return true;
  }

  for (let j = 0; j < polyB.length; j++) {
    const b1 = polyB[j];
    const b2 = polyB[(j + 1) % polyB.length];
    if (isPointStrictlyInsidePolygon(b1.lat, b1.lng, polyA)) return true;
    if (isPointStrictlyInsidePolygon((Number(b1.lat) + Number(b2.lat)) / 2, (Number(b1.lng) + Number(b2.lng)) / 2, polyA)) return true;
  }

  return false;
}

export function findOverlappingZones(candidatePoints = [], zones = [], excludeZoneId = null) {
  if (!Array.isArray(candidatePoints) || candidatePoints.length < 3 || !Array.isArray(zones)) {
    return [];
  }
  const exId = excludeZoneId ? String(excludeZoneId) : null;
  return zones.filter((z) => {
    if (!z || !Array.isArray(z.coordinates) || z.coordinates.length < 3) return false;
    if (exId && String(z._id || z.id) === exId) return false;
    return doPolygonsOverlap(candidatePoints, z.coordinates);
  });
}

/**
 * Extract structured address components from Google Places/Geocoding address_components.
 */
export function extractAddressComponents(components = []) {
  const result = { street: '', city: '', district: '', state: '', pincode: '', country: '' };
  if (!Array.isArray(components)) return result;

  const streetParts = [];
  for (const comp of components) {
    const types = comp.types || [];
    if (types.includes('street_number') || types.includes('route') || types.includes('sublocality_level_1') || types.includes('sublocality')) {
      streetParts.push(comp.long_name);
    }
    if (!result.city && (types.includes('locality') || types.includes('administrative_area_level_3'))) {
      result.city = comp.long_name;
    }
    if (!result.district && types.includes('administrative_area_level_2')) {
      result.district = comp.long_name.replace(/\s+District$/i, '').trim();
    }
    if (!result.state && types.includes('administrative_area_level_1')) {
      result.state = comp.long_name;
    }
    if (!result.pincode && types.includes('postal_code')) {
      result.pincode = comp.long_name;
    }
    if (!result.country && types.includes('country')) {
      result.country = comp.long_name;
    }
  }
  result.street = streetParts.join(', ');
  return result;
}

/**
 * Read/write cached customer location + zone context from localStorage.
 */
export function getSavedUserLocation() {
  try {
    const raw = localStorage.getItem('userLocation');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveUserLocation(locationObj) {
  try {
    if (!locationObj || (!isValidLatLng(locationObj.lat, locationObj.lng) && !locationObj.zoneId)) {
      localStorage.removeItem('userLocation');
      return;
    }
    localStorage.setItem('userLocation', JSON.stringify(locationObj));
    window.dispatchEvent(new CustomEvent('userLocationUpdated', { detail: locationObj }));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Extract city/state from address_components, query detectZoneFn, and return
 * an enriched location object with zone and area-availability metadata.
 */
export async function detectZoneForLocation(baseLocation, addressComponents, detectZoneFn) {
  const comps = Array.isArray(addressComponents)
    ? extractAddressComponents(addressComponents)
    : (addressComponents || {});
  const city = comps.city || comps.district || baseLocation?.city || null;
  const district = comps.district || baseLocation?.district || null;
  const state = comps.state || baseLocation?.state || null;

  const enriched = {
    ...baseLocation,
    city,
    district,
    state,
    zoneId: baseLocation?.zoneId ?? null,
    zoneName: baseLocation?.zoneName ?? null,
    serviceStatus: baseLocation?.serviceStatus ?? null,
    areaDisabled: false,
    disabledScope: null,
    unavailableMessage: null,
    strictZoneEnforcement: false,
    activeStates: [],
  };

  if (typeof detectZoneFn === 'function' && isValidLatLng(enriched.lat, enriched.lng)) {
    try {
      const zoneRes = await detectZoneFn(enriched.lat, enriched.lng, {
        city: city || '',
        state: state || '',
      });
      if (zoneRes?.success && zoneRes.data) {
        const z = zoneRes.data.zone;
        enriched.zoneId = z?._id || null;
        enriched.zoneName = z?.displayName || z?.name || null;
        if (!enriched.district && (z?.district || z?.city)) {
          enriched.district = z.district || z.city;
        }
        if (!enriched.state && z?.state) {
          enriched.state = z.state;
        }
        enriched.serviceStatus = zoneRes.data.status || null;
        enriched.areaDisabled = Boolean(zoneRes.data.areaDisabled);
        enriched.disabledScope = zoneRes.data.disabledScope || null;
        enriched.unavailableMessage = zoneRes.data.unavailableMessage || null;
        enriched.strictZoneEnforcement = Boolean(zoneRes.data.strictZoneEnforcement);
        enriched.activeStates = zoneRes.data.activeStates || [];
      }
    } catch {
      // Non-blocking zone detection
    }
  }

  return enriched;
}
