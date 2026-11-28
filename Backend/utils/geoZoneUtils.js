/**
 * Geospatial Zone Utilities
 * Single source of truth for coordinate normalization, GeoJSON polygon conversion,
 * and deterministic point-in-polygon detection.
 *
 * Coordinate convention:
 * - Application / Google Maps objects: { lat, lng }
 * - MongoDB GeoJSON coordinates: [lng, lat] (longitude first, closed ring)
 */

const EARTH_BOUND_LAT = 90;
const EARTH_BOUND_LNG = 180;
const EPSILON = 1e-9;

/**
 * Check if lat/lng are valid finite geographic coordinates.
 */
function isValidLatLng(lat, lng) {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
  if (lat === '' || lng === '') return false;
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) return false;
  return (
    numLat >= -EARTH_BOUND_LAT &&
    numLat <= EARTH_BOUND_LAT &&
    numLng >= -EARTH_BOUND_LNG &&
    numLng <= EARTH_BOUND_LNG
  );
}

/**
 * Extract { lat, lng } from various coordinate shapes used across JalaDhar.
 * Returns { lat, lng } or null if invalid/absent.
 */
function extractLatLng(source) {
  if (!source || typeof source !== 'object') return null;

  // 1. Direct { lat, lng } or { latitude, longitude }
  const directLat = source.lat ?? source.latitude;
  const directLng = source.lng ?? source.longitude;
  if (isValidLatLng(directLat, directLng)) {
    return { lat: Number(directLat), lng: Number(directLng) };
  }

  // 2. GeoJSON Point: { type: 'Point', coordinates: [lng, lat] }
  if (Array.isArray(source.coordinates) && source.coordinates.length >= 2) {
    const [lng, lat] = source.coordinates;
    if (isValidLatLng(lat, lng)) {
      return { lat: Number(lat), lng: Number(lng) };
    }
  }

  // 3. Nested address.coordinates or address.geoPoint
  if (source.coordinates && typeof source.coordinates === 'object') {
    const nested = extractLatLng(source.coordinates);
    if (nested) return nested;
  }
  if (source.geoPoint && typeof source.geoPoint === 'object') {
    const nestedGeo = extractLatLng(source.geoPoint);
    if (nestedGeo) return nestedGeo;
  }

  return null;
}

/**
 * Normalize raw polygon coordinate points into [{ lat, lng }] without duplicate closing point.
 * Validates at least 3 distinct vertices.
 */
function normalizePolygonPoints(points) {
  if (!Array.isArray(points)) {
    throw new Error('Polygon coordinates must be an array');
  }

  const cleaned = [];
  for (const pt of points) {
    let lat;
    let lng;
    if (Array.isArray(pt) && pt.length >= 2) {
      // Assume GeoJSON [lng, lat] when passed as raw array
      lng = pt[0];
      lat = pt[1];
    } else if (pt && typeof pt === 'object') {
      lat = pt.lat ?? pt.latitude;
      lng = pt.lng ?? pt.longitude;
    }

    if (!isValidLatLng(lat, lng)) {
      throw new Error('Each polygon coordinate must have valid finite lat and lng values');
    }

    const normalized = { lat: Number(lat), lng: Number(lng) };
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.abs(prev.lat - normalized.lat) > EPSILON || Math.abs(prev.lng - normalized.lng) > EPSILON) {
      cleaned.push(normalized);
    }
  }

  // Strip closing vertex if same as first vertex
  if (cleaned.length > 1) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (Math.abs(first.lat - last.lat) <= EPSILON && Math.abs(first.lng - last.lng) <= EPSILON) {
      cleaned.pop();
    }
  }

  if (cleaned.length < 3) {
    throw new Error('A zone polygon must have at least 3 distinct coordinate points');
  }

  return cleaned;
}

/**
 * Convert [{ lat, lng }] into a closed MongoDB GeoJSON Polygon: { type: 'Polygon', coordinates: [[[lng, lat], ...]] }.
 */
function toGeoJsonPolygon(points) {
  const normalized = normalizePolygonPoints(points);
  const ring = normalized.map((p) => [p.lng, p.lat]);
  ring.push([normalized[0].lng, normalized[0].lat]); // Close ring

  return {
    type: 'Polygon',
    coordinates: [ring]
  };
}

/**
 * Convert a GeoJSON Polygon back to [{ lat, lng }] (open ring for frontend map).
 */
function fromGeoJsonPolygon(geometry) {
  if (!geometry || geometry.type !== 'Polygon' || !Array.isArray(geometry.coordinates?.[0])) {
    return [];
  }
  const ring = geometry.coordinates[0];
  const points = ring.map(([lng, lat]) => ({ lat: Number(lat), lng: Number(lng) }));
  if (points.length > 1) {
    const first = points[0];
    const last = points[points.length - 1];
    if (Math.abs(first.lat - last.lat) <= EPSILON && Math.abs(first.lng - last.lng) <= EPSILON) {
      points.pop();
    }
  }
  return points;
}

/**
 * Convert lat/lng to a GeoJSON Point object, or null if invalid.
 */
function toGeoJsonPoint(lat, lng) {
  if (!isValidLatLng(lat, lng)) return null;
  return {
    type: 'Point',
    coordinates: [Number(lng), Number(lat)]
  };
}

/**
 * Check if point (px, py) lies on segment (x1, y1)-(x2, y2).
 */
function isPointOnSegment(px, py, x1, y1, x2, y2) {
  const cross = (py - y1) * (x2 - x1) - (px - x1) * (y2 - y1);
  if (Math.abs(cross) > EPSILON) return false;
  const minX = Math.min(x1, x2) - EPSILON;
  const maxX = Math.max(x1, x2) + EPSILON;
  const minY = Math.min(y1, y2) - EPSILON;
  const maxY = Math.max(y1, y2) + EPSILON;
  return px >= minX && px <= maxX && py >= minY && py <= maxY;
}

/**
 * Ray-casting point-in-polygon check (inclusive of polygon boundary).
 * @param {number} lat
 * @param {number} lng
 * @param {Array<{lat:number, lng:number}>|Object} polygonOrGeometry
 * @returns {boolean}
 */
function isPointInPolygon(lat, lng, polygonOrGeometry) {
  if (!isValidLatLng(lat, lng) || !polygonOrGeometry) return false;

  let points = [];
  if (Array.isArray(polygonOrGeometry)) {
    points = polygonOrGeometry;
  } else if (polygonOrGeometry.type === 'Polygon') {
    points = fromGeoJsonPolygon(polygonOrGeometry);
  } else if (Array.isArray(polygonOrGeometry.coordinates)) {
    points = polygonOrGeometry.coordinates;
  }

  if (points.length < 3) return false;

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

/**
 * Approximate planar area in degrees^2 via shoelace formula (used for overlap tie-breaking: smaller/more specific zone wins).
 */
function computePolygonAreaApprox(points) {
  if (!Array.isArray(points) || points.length < 3) return Number.MAX_SAFE_INTEGER;
  let area = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = Number(points[i].lng);
    const yi = Number(points[i].lat);
    const xj = Number(points[j].lng);
    const yj = Number(points[j].lat);
    area += (xj + xi) * (yj - yi);
  }
  return Math.abs(area / 2);
}

/**
 * Perpendicular distance from point P to line segment A-B (in planar deg coords).
 */
function perpendicularDistance(pt, lineStart, lineEnd) {
  const dx = lineEnd.lng - lineStart.lng;
  const dy = lineEnd.lat - lineStart.lat;
  if (dx === 0 && dy === 0) {
    return Math.hypot(pt.lng - lineStart.lng, pt.lat - lineStart.lat);
  }
  const num = Math.abs(
    dy * pt.lng - dx * pt.lat + lineEnd.lng * lineStart.lat - lineEnd.lat * lineStart.lng
  );
  return num / Math.hypot(dx, dy);
}

/**
 * Ramer-Douglas-Peucker simplification on an open polyline.
 */
function rdpSimplify(points, tolerance) {
  if (points.length <= 2) return points;
  let maxDist = 0;
  let index = 0;
  const end = points.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpendicularDistance(points[i], points[0], points[end]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > tolerance) {
    const left = rdpSimplify(points.slice(0, index + 1), tolerance);
    const right = rdpSimplify(points.slice(index), tolerance);
    return [...left.slice(0, -1), ...right];
  }
  return [points[0], points[end]];
}

/**
 * Simplify a closed polygon ring down to at most `maxPoints` vertices while keeping shape fidelity.
 */
function simplifyPolygonPoints(points, maxPoints = 120) {
  if (!Array.isArray(points) || points.length <= maxPoints) return points || [];
  let tolerance = 0.0005;
  let simplified = points;

  for (let iter = 0; iter < 12 && simplified.length > maxPoints; iter++) {
    const closed = [...points, points[0]];
    const reduced = rdpSimplify(closed, tolerance);
    if (reduced.length > 1) reduced.pop();
    if (reduced.length >= 4) {
      simplified = reduced;
    } else {
      break;
    }
    tolerance *= 1.8;
  }

  // Uniform downsample fallback if RDP threshold jumped too aggressively
  if (simplified.length > maxPoints) {
    const step = Math.ceil(simplified.length / maxPoints);
    simplified = simplified.filter((_, idx) => idx % step === 0);
  }

  return simplified.map((p) => ({
    lat: Number(Number(p.lat).toFixed(6)),
    lng: Number(Number(p.lng).toFixed(6))
  }));
}

/**
 * Extract the largest outer polygon ring [{ lat, lng }] from a GeoJSON Polygon or MultiPolygon.
 */
function extractPolygonFromGeoJson(geojson) {
  if (!geojson || !geojson.type || !Array.isArray(geojson.coordinates)) return [];
  const ringToPoints = (ring) => {
    if (!Array.isArray(ring)) return [];
    const pts = ring
      .filter((c) => Array.isArray(c) && c.length >= 2 && isValidLatLng(c[1], c[0]))
      .map(([lng, lat]) => ({ lat: Number(lat), lng: Number(lng) }));
    if (pts.length > 1) {
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (Math.abs(first.lat - last.lat) <= EPSILON && Math.abs(first.lng - last.lng) <= EPSILON) {
        pts.pop();
      }
    }
    return pts;
  };

  if (geojson.type === 'Polygon') {
    return ringToPoints(geojson.coordinates[0]);
  }
  if (geojson.type === 'MultiPolygon') {
    let best = [];
    let bestArea = -1;
    for (const polyCoords of geojson.coordinates) {
      const pts = ringToPoints(polyCoords?.[0]);
      if (pts.length >= 3) {
        const area = computePolygonAreaApprox(pts);
        if (area > bestArea) {
          bestArea = area;
          best = pts;
        }
      }
    }
    return best;
  }
  return [];
}

/**
 * Bounding box helper for fast disjoint rejection.
 */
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

/**
 * True if segment a1-a2 properly crosses segment b1-b2 in the interior of both segments.
 */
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

/**
 * Check whether two polygons share any interior area (crossing edges or strict interior points).
 * Polygons that merely touch at a shared border/corner without entering each other return false.
 */
function doPolygonsOverlap(polyA = [], polyB = []) {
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

  // 1. Proper edge crossings
  for (let i = 0; i < polyA.length; i++) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % polyA.length];
    for (let j = 0; j < polyB.length; j++) {
      const b1 = polyB[j];
      const b2 = polyB[(j + 1) % polyB.length];
      if (segmentsProperlyIntersect(a1, a2, b1, b2)) return true;
    }
  }

  // 2. Any vertex or edge midpoint strictly inside the other polygon
  for (let i = 0; i < polyA.length; i++) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % polyA.length];
    if (isPointStrictlyInsidePolygon(a1.lat, a1.lng, polyB)) return true;
    const midLat = (Number(a1.lat) + Number(a2.lat)) / 2;
    const midLng = (Number(a1.lng) + Number(a2.lng)) / 2;
    if (isPointStrictlyInsidePolygon(midLat, midLng, polyB)) return true;
  }

  for (let j = 0; j < polyB.length; j++) {
    const b1 = polyB[j];
    const b2 = polyB[(j + 1) % polyB.length];
    if (isPointStrictlyInsidePolygon(b1.lat, b1.lng, polyA)) return true;
    const midLat = (Number(b1.lat) + Number(b2.lat)) / 2;
    const midLng = (Number(b1.lng) + Number(b2.lng)) / 2;
    if (isPointStrictlyInsidePolygon(midLat, midLng, polyA)) return true;
  }

  return false;
}

/**
 * Return existing zones from `zones` that overlap with `candidatePoints`.
 */
function findOverlappingZones(candidatePoints = [], zones = [], excludeZoneId = null) {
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

module.exports = {
  isValidLatLng,
  extractLatLng,
  normalizePolygonPoints,
  toGeoJsonPolygon,
  fromGeoJsonPolygon,
  toGeoJsonPoint,
  isPointInPolygon,
  computePolygonAreaApprox,
  simplifyPolygonPoints,
  extractPolygonFromGeoJson,
  doPolygonsOverlap,
  findOverlappingZones
};
