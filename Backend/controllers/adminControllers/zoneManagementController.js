const mongoose = require('mongoose');
const Zone = require('../../models/Zone');
const Vendor = require('../../models/Vendor');
const Booking = require('../../models/Booking');
const City = require('../../models/City');
const State = require('../../models/State');
const { logAdminActivity } = require('../../services/auditLogger');
const { formatZoneSummary, fetchCityBoundaryFromNominatim } = require('../../services/zoneService');
const {
  isPointInPolygon,
  extractLatLng,
  toGeoJsonPoint,
  normalizePolygonPoints,
  findOverlappingZones
} = require('../../utils/geoZoneUtils');

function withParentStatus(z) {
  const stateActive = z.stateId && typeof z.stateId === 'object' ? z.stateId.isActive !== false : true;
  const cityActive = z.cityId && typeof z.cityId === 'object' ? z.cityId.isActive !== false : true;
  const effectiveActive = z.isActive !== false && stateActive && cityActive;
  const pausedReason = z.isActive === false ? null : (!stateActive ? 'State Off' : (!cityActive ? 'City Off' : null));
  return {
    ...formatZoneSummary(z),
    stateActive,
    cityActive,
    effectiveActive,
    pausedReason
  };
}

/**
 * Find active zones that overlap with candidate polygon coordinates.
 */
async function checkActiveZoneOverlap({ coordinates, excludeZoneId = null }) {
  const normalized = normalizePolygonPoints(coordinates);
  const query = { isActive: true };
  if (excludeZoneId) query._id = { $ne: excludeZoneId };
  const activeZones = await Zone.find(query).select('_id name displayName coordinates').lean();
  return findOverlappingZones(normalized, activeZones, excludeZoneId);
}

// Bounded in-memory cache for OSM city boundary polygons (avoids repeat lookups)
const CITY_BOUNDARY_CACHE = new Map();
const MAX_BOUNDARY_CACHE = 200;

/**
 * List all zones (active and inactive) with vendor & booking counts
 * @route GET /api/admin/zones
 */
const getAllZones = async (req, res) => {
  try {
    const { search, isActive, state, stateId, cityId } = req.query;
    const query = {};

    if (isActive !== undefined && isActive !== '') {
      query.isActive = isActive === 'true';
    }
    if (stateId && mongoose.Types.ObjectId.isValid(stateId)) {
      query.stateId = stateId;
    }
    if (cityId && mongoose.Types.ObjectId.isValid(cityId)) {
      query.cityId = cityId;
    }
    if (state) {
      query.state = new RegExp(`^${state.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    }
    if (search) {
      const rx = new RegExp(search.trim(), 'i');
      query.$or = [
        { name: rx },
        { displayName: rx },
        { state: rx },
        { district: rx },
        { city: rx }
      ];
    }

    const zones = await Zone.find(query)
      .sort({ priority: -1, createdAt: -1 })
      .populate('stateId', 'name isActive')
      .populate('cityId', 'name isActive')
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .lean();

    const zoneIds = zones.map((z) => z._id);
    const [vendorCounts, bookingCounts] = await Promise.all([
      Vendor.aggregate([
        { $match: { $or: [{ zoneId: { $in: zoneIds } }, { additionalZoneIds: { $in: zoneIds } }] } },
        {
          $project: {
            allZones: {
              $setUnion: [
                { $cond: [{ $ifNull: ['$zoneId', false] }, ['$zoneId'], []] },
                { $ifNull: ['$additionalZoneIds', []] }
              ]
            }
          }
        },
        { $unwind: '$allZones' },
        { $match: { allZones: { $in: zoneIds } } },
        { $group: { _id: '$allZones', count: { $sum: 1 } } }
      ]),
      Booking.aggregate([
        { $match: { zoneId: { $in: zoneIds } } },
        { $group: { _id: '$zoneId', count: { $sum: 1 } } }
      ])
    ]);

    const vendorMap = Object.fromEntries(vendorCounts.map((v) => [v._id.toString(), v.count]));
    const bookingMap = Object.fromEntries(bookingCounts.map((b) => [b._id.toString(), b.count]));

    const enriched = zones.map((z) => ({
      ...withParentStatus(z),
      createdAt: z.createdAt,
      updatedAt: z.updatedAt,
      createdBy: z.createdBy || null,
      updatedBy: z.updatedBy || null,
      vendorCount: vendorMap[z._id.toString()] || 0,
      bookingCount: bookingMap[z._id.toString()] || 0
    }));

    res.json({
      success: true,
      message: 'Zones retrieved successfully',
      data: { zones: enriched }
    });
  } catch (error) {
    console.error('Admin getAllZones error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve zones',
      error: error.message
    });
  }
};

/**
 * Get single zone details
 * @route GET /api/admin/zones/:zoneId
 */
const getZoneById = async (req, res) => {
  try {
    const { zoneId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(zoneId)) {
      return res.status(400).json({ success: false, message: 'Invalid zone ID' });
    }

    const zone = await Zone.findById(zoneId)
      .populate('stateId', 'name isActive')
      .populate('cityId', 'name isActive')
      .lean();
    if (!zone) {
      return res.status(404).json({ success: false, message: 'Zone not found' });
    }

    const [vendorCount, bookingCount] = await Promise.all([
      Vendor.countDocuments({ $or: [{ zoneId: zone._id }, { additionalZoneIds: zone._id }] }),
      Booking.countDocuments({ zoneId: zone._id })
    ]);

    res.json({
      success: true,
      data: {
        zone: {
          ...withParentStatus(zone),
          vendorCount,
          bookingCount,
          createdAt: zone.createdAt,
          updatedAt: zone.updatedAt
        }
      }
    });
  } catch (error) {
    console.error('Admin getZoneById error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve zone',
      error: error.message
    });
  }
};

/**
 * Create a new polygon service zone
 * @route POST /api/admin/zones
 */
const createZone = async (req, res) => {
  try {
    const {
      name,
      displayName,
      country = 'India',
      state = '',
      district = '',
      city = '',
      cityId,
      stateId,
      unit = 'km',
      coordinates,
      isActive = true,
      priority = 0,
      allowOverlap = false,
      color = '#2563EB'
    } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Zone name is required' });
    }

    const existing = await Zone.findOne({ name: new RegExp(`^${String(name).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
    if (existing) {
      return res.status(409).json({ success: false, message: 'A zone with this name already exists' });
    }

    let resolvedCityId = null;
    let resolvedStateId = null;
    let resolvedCity = String(city || '').trim();
    let resolvedState = String(state || '').trim();
    let resolvedCountry = String(country || 'India').trim();

    if (cityId && mongoose.Types.ObjectId.isValid(cityId)) {
      const cityDoc = await City.findById(cityId).populate('stateId', 'name country').lean();
      if (!cityDoc) {
        return res.status(404).json({ success: false, message: 'Selected city not found' });
      }
      resolvedCityId = cityDoc._id;
      resolvedCity = cityDoc.name;
      resolvedStateId = cityDoc.stateId?._id || cityDoc.stateId || null;
      resolvedState = cityDoc.stateName || cityDoc.stateId?.name || resolvedState;
      resolvedCountry = cityDoc.country || cityDoc.stateId?.country || resolvedCountry;
    } else if (stateId && mongoose.Types.ObjectId.isValid(stateId)) {
      const stateDoc = await State.findById(stateId).lean();
      if (!stateDoc) {
        return res.status(404).json({ success: false, message: 'Selected state not found' });
      }
      resolvedStateId = stateDoc._id;
      resolvedState = stateDoc.name;
      resolvedCountry = stateDoc.country || resolvedCountry;
    }

    if (!resolvedState || (!resolvedCity && !String(district || '').trim())) {
      return res.status(400).json({
        success: false,
        message: 'State and City are required to create a service zone'
      });
    }

    if (Boolean(isActive) && !Boolean(allowOverlap)) {
      let overlaps = [];
      try {
        overlaps = await checkActiveZoneOverlap({ coordinates });
      } catch (coordErr) {
        return res.status(400).json({ success: false, message: coordErr.message });
      }
      if (overlaps.length > 0) {
        const names = overlaps.map((z) => z.displayName || z.name).join(', ');
        return res.status(409).json({
          success: false,
          message: `Polygon overlaps with existing active zone(s): ${names}. Adjust boundaries or enable "Allow intentional overlap".`,
          data: { overlappingZones: overlaps.map((z) => ({ _id: z._id, name: z.name })) }
        });
      }
    }

    const zone = new Zone({
      name: String(name).trim(),
      displayName: displayName ? String(displayName).trim() : String(name).trim(),
      country: resolvedCountry,
      state: resolvedState,
      district: String(district || '').trim(),
      city: resolvedCity,
      cityId: resolvedCityId,
      stateId: resolvedStateId,
      unit: unit === 'mi' ? 'mi' : 'km',
      coordinates,
      isActive: Boolean(isActive),
      priority: Number(priority) || 0,
      allowOverlap: Boolean(allowOverlap),
      color: color || '#2563EB',
      createdBy: req.userId || null,
      updatedBy: req.userId || null
    });

    await zone.save();

    logAdminActivity({
      req,
      action: 'ZONE_CREATED',
      module: 'OPERATIONS',
      targetEntity: 'Zone',
      targetId: zone._id,
      targetLabel: `Zone: ${zone.name}`,
      newState: { name: zone.name, state: zone.state, district: zone.district, isActive: zone.isActive, points: zone.coordinates.length }
    });

    res.status(201).json({
      success: true,
      message: 'Service zone created successfully',
      data: { zone: formatZoneSummary(zone) }
    });
  } catch (error) {
    console.error('Admin createZone error:', error);
    const isValidation = error.name === 'ValidationError' || error.message?.includes('coordinate');
    res.status(isValidation ? 400 : 500).json({
      success: false,
      message: error.message || 'Failed to create zone'
    });
  }
};

/**
 * Update an existing service zone
 * @route PUT /api/admin/zones/:zoneId
 */
const updateZone = async (req, res) => {
  try {
    const { zoneId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(zoneId)) {
      return res.status(400).json({ success: false, message: 'Invalid zone ID' });
    }

    const zone = await Zone.findById(zoneId);
    if (!zone) {
      return res.status(404).json({ success: false, message: 'Zone not found' });
    }

    const prevState = { name: zone.name, isActive: zone.isActive, points: zone.coordinates?.length || 0 };

    const {
      name,
      displayName,
      country,
      state,
      district,
      city,
      cityId,
      stateId,
      unit,
      coordinates,
      isActive,
      priority,
      allowOverlap,
      color
    } = req.body;

    if (name !== undefined && String(name).trim()) {
      const trimmed = String(name).trim();
      const dup = await Zone.findOne({
        _id: { $ne: zone._id },
        name: new RegExp(`^${trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
      });
      if (dup) {
        return res.status(409).json({ success: false, message: 'Another zone with this name already exists' });
      }
      zone.name = trimmed;
    }

    if (displayName !== undefined) zone.displayName = String(displayName).trim();
    if (country !== undefined) zone.country = String(country).trim();
    if (state !== undefined) zone.state = String(state).trim();
    if (district !== undefined) zone.district = String(district).trim();
    if (city !== undefined) zone.city = String(city).trim();

    if (cityId !== undefined) {
      if (cityId && mongoose.Types.ObjectId.isValid(cityId)) {
        const cityDoc = await City.findById(cityId).populate('stateId', 'name country').lean();
        if (!cityDoc) {
          return res.status(404).json({ success: false, message: 'Selected city not found' });
        }
        zone.cityId = cityDoc._id;
        zone.city = cityDoc.name;
        zone.stateId = cityDoc.stateId?._id || cityDoc.stateId || null;
        zone.state = cityDoc.stateName || cityDoc.stateId?.name || zone.state;
        zone.country = cityDoc.country || cityDoc.stateId?.country || zone.country;
      } else {
        zone.cityId = null;
      }
    } else if (stateId !== undefined) {
      if (stateId && mongoose.Types.ObjectId.isValid(stateId)) {
        const stateDoc = await State.findById(stateId).lean();
        if (!stateDoc) {
          return res.status(404).json({ success: false, message: 'Selected state not found' });
        }
        zone.stateId = stateDoc._id;
        zone.state = stateDoc.name;
        zone.country = stateDoc.country || zone.country;
      } else {
        zone.stateId = null;
      }
    }

    if (unit !== undefined) zone.unit = unit === 'mi' ? 'mi' : 'km';
    if (coordinates !== undefined) zone.coordinates = coordinates;
    if (isActive !== undefined) zone.isActive = Boolean(isActive);
    if (priority !== undefined) zone.priority = Number(priority) || 0;
    if (allowOverlap !== undefined) zone.allowOverlap = Boolean(allowOverlap);
    if (color !== undefined) zone.color = color || '#2563EB';
    zone.updatedBy = req.userId || null;

    if (zone.isActive && !zone.allowOverlap) {
      let overlaps = [];
      try {
        overlaps = await checkActiveZoneOverlap({ coordinates: zone.coordinates, excludeZoneId: zone._id });
      } catch (coordErr) {
        return res.status(400).json({ success: false, message: coordErr.message });
      }
      if (overlaps.length > 0) {
        const names = overlaps.map((z) => z.displayName || z.name).join(', ');
        return res.status(409).json({
          success: false,
          message: `Polygon overlaps with existing active zone(s): ${names}. Adjust boundaries or enable "Allow intentional overlap".`,
          data: { overlappingZones: overlaps.map((z) => ({ _id: z._id, name: z.name })) }
        });
      }
    }

    await zone.save();

    logAdminActivity({
      req,
      action: 'ZONE_UPDATED',
      module: 'OPERATIONS',
      targetEntity: 'Zone',
      targetId: zone._id,
      targetLabel: `Zone: ${zone.name}`,
      previousState: prevState,
      newState: { name: zone.name, isActive: zone.isActive, points: zone.coordinates.length }
    });

    res.json({
      success: true,
      message: 'Service zone updated successfully',
      data: { zone: formatZoneSummary(zone) }
    });
  } catch (error) {
    console.error('Admin updateZone error:', error);
    const isValidation = error.name === 'ValidationError' || error.message?.includes('coordinate');
    res.status(isValidation ? 400 : 500).json({
      success: false,
      message: error.message || 'Failed to update zone'
    });
  }
};

/**
 * Toggle zone active/inactive status
 * @route PATCH /api/admin/zones/:zoneId/status
 */
const toggleZoneStatus = async (req, res) => {
  try {
    const { zoneId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(zoneId)) {
      return res.status(400).json({ success: false, message: 'Invalid zone ID' });
    }

    const zone = await Zone.findById(zoneId);
    if (!zone) {
      return res.status(404).json({ success: false, message: 'Zone not found' });
    }

    const prevActive = zone.isActive;
    const nextActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : !zone.isActive;

    if (nextActive && !zone.allowOverlap) {
      const overlaps = await checkActiveZoneOverlap({ coordinates: zone.coordinates, excludeZoneId: zone._id });
      if (overlaps.length > 0) {
        const names = overlaps.map((z) => z.displayName || z.name).join(', ');
        return res.status(409).json({
          success: false,
          message: `Cannot activate: overlaps with active zone(s) ${names}. Enable "Allow intentional overlap" in Edit first.`,
          data: { overlappingZones: overlaps.map((z) => ({ _id: z._id, name: z.name })) }
        });
      }
    }

    zone.isActive = nextActive;
    zone.updatedBy = req.userId || null;
    await zone.save();

    logAdminActivity({
      req,
      action: zone.isActive ? 'ZONE_ACTIVATED' : 'ZONE_DEACTIVATED',
      module: 'OPERATIONS',
      targetEntity: 'Zone',
      targetId: zone._id,
      targetLabel: `Zone: ${zone.name}`,
      previousState: { isActive: prevActive },
      newState: { isActive: zone.isActive }
    });

    res.json({
      success: true,
      message: `Zone ${zone.isActive ? 'activated' : 'deactivated'} successfully`,
      data: { zone: formatZoneSummary(zone) }
    });
  } catch (error) {
    console.error('Admin toggleZoneStatus error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update zone status',
      error: error.message
    });
  }
};

/**
 * Delete a zone (guarded if vendors/bookings still reference it unless force=true)
 * @route DELETE /api/admin/zones/:zoneId
 */
const deleteZone = async (req, res) => {
  try {
    const { zoneId } = req.params;
    const force = req.query.force === 'true';

    if (!mongoose.Types.ObjectId.isValid(zoneId)) {
      return res.status(400).json({ success: false, message: 'Invalid zone ID' });
    }

    const zone = await Zone.findById(zoneId);
    if (!zone) {
      return res.status(404).json({ success: false, message: 'Zone not found' });
    }

    const [vendorCount, bookingCount] = await Promise.all([
      Vendor.countDocuments({ $or: [{ zoneId: zone._id }, { additionalZoneIds: zone._id }] }),
      Booking.countDocuments({ zoneId: zone._id })
    ]);

    if (!force && (vendorCount > 0 || bookingCount > 0)) {
      return res.status(409).json({
        success: false,
        message: `Cannot delete zone referenced by ${vendorCount} expert(s) and ${bookingCount} booking(s). Deactivate it instead, or pass ?force=true.`
      });
    }

    if (force) {
      await Promise.all([
        Vendor.updateMany({ zoneId: zone._id }, { $set: { zoneId: null } }),
        Vendor.updateMany({ additionalZoneIds: zone._id }, { $pull: { additionalZoneIds: zone._id } })
      ]);
    }

    await Zone.deleteOne({ _id: zone._id });

    logAdminActivity({
      req,
      action: 'ZONE_DELETED',
      module: 'OPERATIONS',
      targetEntity: 'Zone',
      targetId: zone._id,
      targetLabel: `Zone: ${zone.name}`,
      previousState: { name: zone.name, vendorCount, bookingCount }
    });

    res.json({
      success: true,
      message: 'Zone deleted successfully'
    });
  } catch (error) {
    console.error('Admin deleteZone error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete zone',
      error: error.message
    });
  }
};

/**
 * Assign unzoned vendors whose saved coordinates lie inside this zone polygon
 * @route POST /api/admin/zones/:zoneId/sync-vendors
 */
const syncVendorsInZone = async (req, res) => {
  try {
    const { zoneId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(zoneId)) {
      return res.status(400).json({ success: false, message: 'Invalid zone ID' });
    }

    const zone = await Zone.findById(zoneId).lean();
    if (!zone) {
      return res.status(404).json({ success: false, message: 'Zone not found' });
    }

    const candidates = await Vendor.find({
      zoneId: null,
      'address.coordinates.lat': { $ne: null },
      'address.coordinates.lng': { $ne: null }
    }).select('_id address');

    let updatedCount = 0;
    for (const vendor of candidates) {
      const coords = extractLatLng(vendor.address?.coordinates);
      if (coords && isPointInPolygon(coords.lat, coords.lng, zone.coordinates)) {
        await Vendor.updateOne(
          { _id: vendor._id },
          {
            $set: {
              zoneId: zone._id,
              'address.geoPoint': toGeoJsonPoint(coords.lat, coords.lng)
            }
          }
        );
        updatedCount++;
      }
    }

    res.json({
      success: true,
      message: `Synced ${updatedCount} expert(s) into zone ${zone.name}`,
      data: { updatedCount }
    });
  } catch (error) {
    console.error('Admin syncVendorsInZone error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to sync experts for zone',
      error: error.message
    });
  }
};

/**
 * Lookup city/district polygon boundary from OpenStreetMap Nominatim (soft visual guide for map editor)
 * @route GET /api/admin/zones/city-boundary?city=...&state=...&country=India
 */
const getCityBoundary = async (req, res) => {
  try {
    const city = String(req.query.city || '').trim();
    const state = String(req.query.state || '').trim();
    const country = String(req.query.country || 'India').trim();

    if (!city) {
      return res.status(400).json({ success: false, message: 'City query parameter is required' });
    }

    const payload = await fetchCityBoundaryFromNominatim({ city, state, country });
    return res.json({ success: true, data: payload });
  } catch (error) {
    console.error('Admin getCityBoundary error:', error);
    return res.json({
      success: true,
      data: { found: false, boundary: [], bounds: null, center: null, displayName: '' }
    });
  }
};

module.exports = {
  getAllZones,
  getZoneById,
  createZone,
  updateZone,
  toggleZoneStatus,
  deleteZone,
  syncVendorsInZone,
  getCityBoundary
};
