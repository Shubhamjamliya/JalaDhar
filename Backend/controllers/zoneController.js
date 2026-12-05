const {
  getActiveZones,
  formatZoneSummary,
  detectZoneForPoint,
  getZoneEnforcementStatus,
  checkAreaAvailability
} = require('../services/zoneService');
const { isValidLatLng } = require('../utils/geoZoneUtils');

/**
 * Get all public active service zones
 * @route GET /api/zones/active
 */
const listActiveZones = async (req, res) => {
  try {
    const [zones, enforcement] = await Promise.all([
      getActiveZones(),
      getZoneEnforcementStatus()
    ]);

    res.json({
      success: true,
      message: 'Active zones retrieved successfully',
      data: {
        zones: zones.map(formatZoneSummary),
        ...enforcement
      }
    });
  } catch (error) {
    console.error('List active zones error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve active zones',
      error: error.message
    });
  }
};

/**
 * Detect service zone from latitude and longitude
 * @route GET /api/zones/detect?lat=...&lng=...
 */
const detectZone = async (req, res) => {
  try {
    const { lat, lng, state, city } = req.query;

    if (!isValidLatLng(lat, lng)) {
      return res.status(400).json({
        success: false,
        message: 'Valid latitude (lat) and longitude (lng) query parameters are required'
      });
    }

    const State = require('../models/State');
    const [detection, enforcement, activeStatesDocs, areaCheck] = await Promise.all([
      detectZoneForPoint(Number(lat), Number(lng)),
      getZoneEnforcementStatus(),
      State.find({ isActive: true }).select('name').sort({ name: 1 }).lean(),
      checkAreaAvailability({ state, city, lat: Number(lat), lng: Number(lng), customer: true })
    ]);

    const effectiveStatus = areaCheck.blocked ? 'OUT_OF_SERVICE' : detection.status;

    res.json({
      success: true,
      message: areaCheck.blocked
        ? areaCheck.unavailableMessage
        : (effectiveStatus === 'IN_SERVICE'
          ? (detection.zone ? `Location is inside service zone: ${detection.zone.displayName || detection.zone.name}` : 'Location is serviceable')
          : 'Location is outside active service zones'),
      data: {
        status: effectiveStatus,
        zone: areaCheck.blocked ? null : detection.zone,
        matchedZones: areaCheck.blocked ? [] : detection.matchedZones,
        areaDisabled: areaCheck.blocked,
        disabledScope: areaCheck.scope,
        unavailableMessage: areaCheck.unavailableMessage,
        activeStates: activeStatesDocs.map((s) => s.name).filter(Boolean),
        ...enforcement
      }
    });
  } catch (error) {
    console.error('Detect zone error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to detect zone for location',
      error: error.message
    });
  }
};

module.exports = {
  listActiveZones,
  detectZone
};
