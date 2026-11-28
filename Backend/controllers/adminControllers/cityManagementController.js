const mongoose = require('mongoose');
const City = require('../../models/City');
const State = require('../../models/State');
const Zone = require('../../models/Zone');
const Vendor = require('../../models/Vendor');
const { logAdminActivity } = require('../../services/auditLogger');
const { fetchCityBoundaryFromNominatim, formatZoneSummary } = require('../../services/zoneService');
const { findOverlappingZones } = require('../../utils/geoZoneUtils');

const escapeRegex = (val) => String(val).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ─── GET /api/admin/cities ─────────────────────────────────────────────────
const getAllCities = async (req, res) => {
  try {
    const { search, isActive, stateId } = req.query;
    const query = {};
    if (isActive !== undefined && isActive !== '') query.isActive = isActive === 'true';
    if (stateId && mongoose.Types.ObjectId.isValid(stateId)) query.stateId = stateId;
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      query.$or = [{ name: rx }, { stateName: rx }];
    }

    const cities = await City.find(query)
      .sort({ stateName: 1, name: 1 })
      .populate('stateId', 'name code country isActive')
      .populate('createdBy', 'name email')
      .lean();

    const cityIds = cities.map((c) => c._id);
    const [zoneCounts, activeZoneCounts] = await Promise.all([
      Zone.aggregate([
        { $match: { cityId: { $in: cityIds } } },
        { $group: { _id: '$cityId', count: { $sum: 1 } } },
      ]),
      Zone.aggregate([
        { $match: { cityId: { $in: cityIds }, isActive: true } },
        { $group: { _id: '$cityId', count: { $sum: 1 } } },
      ]),
    ]);

    const zoneCountMap = Object.fromEntries(zoneCounts.map((z) => [z._id.toString(), z.count]));
    const activeZoneCountMap = Object.fromEntries(activeZoneCounts.map((z) => [z._id.toString(), z.count]));

    const enriched = cities.map((c) => {
      const stateActive = c.stateId ? c.stateId.isActive !== false : true;
      return {
        ...c,
        zoneCount: zoneCountMap[c._id.toString()] || 0,
        activeZoneCount: activeZoneCountMap[c._id.toString()] || 0,
        stateActive,
        effectiveActive: c.isActive !== false && stateActive,
      };
    });

    res.json({ success: true, message: 'Cities retrieved successfully', data: { cities: enriched } });
  } catch (err) {
    console.error('getAllCities error:', err);
    res.status(500).json({ success: false, message: 'Failed to retrieve cities', error: err.message });
  }
};

// ─── POST /api/admin/cities ────────────────────────────────────────────────
const createCity = async (req, res) => {
  try {
    const { name, stateId, country, isActive, unavailableMessage, autoCreateZone = false } = req.body;
    if (!name?.trim()) return res.status(400).json({ success: false, message: 'City name is required' });
    if (!stateId || !mongoose.Types.ObjectId.isValid(stateId)) {
      return res.status(400).json({ success: false, message: 'Valid state is required' });
    }

    const state = await State.findById(stateId);
    if (!state) return res.status(404).json({ success: false, message: 'State not found' });

    const existing = await City.findOne({ name: new RegExp(`^${escapeRegex(name)}$`, 'i'), stateId });
    if (existing) {
      return res.status(409).json({ success: false, message: `City "${name.trim()}" already exists in ${state.name}` });
    }

    const city = await City.create({
      name: name.trim(),
      stateId,
      stateName: state.name,
      country: country?.trim() || state.country || 'India',
      isActive: isActive !== false,
      unavailableMessage: typeof unavailableMessage === 'string' ? unavailableMessage.trim() : '',
      createdBy: req.userId || null,
      updatedBy: req.userId || null,
    });

    logAdminActivity({
      req,
      action: 'CITY_CREATED',
      module: 'OPERATIONS',
      targetEntity: 'City',
      targetId: city._id,
      targetLabel: `City: ${city.name} (${state.name})`,
      newState: { name: city.name, stateName: state.name, isActive: city.isActive },
    });

    let autoCreatedZone = null;
    let autoZoneSkippedReason = null;

    if (autoCreateZone) {
      try {
        const boundaryData = await fetchCityBoundaryFromNominatim({
          city: city.name,
          state: state.name,
          country: city.country,
        });
        if (boundaryData.found && Array.isArray(boundaryData.boundary) && boundaryData.boundary.length >= 3) {
          const defaultZoneName = `${city.name} Zone`;
          const dupZone = await Zone.findOne({ name: new RegExp(`^${escapeRegex(defaultZoneName)}$`, 'i') }).lean();
          const activeZones = await Zone.find({ isActive: true }).select('_id name coordinates').lean();
          const overlaps = findOverlappingZones(boundaryData.boundary, activeZones);

          if (dupZone) {
            autoZoneSkippedReason = `Zone "${defaultZoneName}" already exists`;
          } else if (overlaps.length > 0) {
            autoZoneSkippedReason = `City boundary overlaps with existing zone (${overlaps[0].name}); draw zone manually`;
          } else {
            const zDoc = await Zone.create({
              name: defaultZoneName,
              displayName: city.name,
              country: city.country || 'India',
              state: state.name,
              city: city.name,
              cityId: city._id,
              stateId: state._id,
              coordinates: boundaryData.boundary,
              isActive: city.isActive !== false,
              createdBy: req.userId || null,
              updatedBy: req.userId || null,
            });
            autoCreatedZone = formatZoneSummary(zDoc);
          }
        } else {
          autoZoneSkippedReason = 'No boundary polygon found on map; you can draw the zone manually';
        }
      } catch (autoErr) {
        console.warn('Auto-create city zone skipped:', autoErr.message);
        autoZoneSkippedReason = 'Auto-zone lookup timed out; draw the zone manually';
      }
    }

    const populated = await City.findById(city._id).populate('stateId', 'name code country isActive').lean();
    res.status(201).json({
      success: true,
      message: autoCreatedZone
        ? `City "${city.name}" added with default Service Zone`
        : 'City created successfully',
      data: {
        city: { ...populated, zoneCount: autoCreatedZone ? 1 : 0 },
        autoCreatedZone,
        autoZoneSkippedReason,
      },
    });
  } catch (err) {
    console.error('createCity error:', err);
    res.status(500).json({ success: false, message: 'Failed to create city', error: err.message });
  }
};

// ─── PUT /api/admin/cities/:cityId ─────────────────────────────────────────
const updateCity = async (req, res) => {
  try {
    const { cityId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(cityId)) {
      return res.status(400).json({ success: false, message: 'Invalid city ID' });
    }

    const city = await City.findById(cityId);
    if (!city) return res.status(404).json({ success: false, message: 'City not found' });

    const { name, stateId, country, isActive, unavailableMessage } = req.body;
    const targetStateId = stateId && mongoose.Types.ObjectId.isValid(stateId) ? stateId : city.stateId;
    const targetName = name !== undefined && name.trim() ? name.trim() : city.name;

    const dup = await City.findOne({
      _id: { $ne: city._id },
      stateId: targetStateId,
      name: new RegExp(`^${escapeRegex(targetName)}$`, 'i'),
    });
    if (dup) {
      return res.status(409).json({ success: false, message: `City "${targetName}" already exists in this state` });
    }

    city.name = targetName;
    if (country !== undefined && country.trim()) city.country = country.trim();
    if (isActive !== undefined) city.isActive = Boolean(isActive);
    if (unavailableMessage !== undefined) city.unavailableMessage = String(unavailableMessage || '').trim();

    if (stateId && mongoose.Types.ObjectId.isValid(stateId) && stateId.toString() !== city.stateId.toString()) {
      const state = await State.findById(stateId);
      if (!state) return res.status(404).json({ success: false, message: 'Target state not found' });
      city.stateId = stateId;
      city.stateName = state.name;
      if (!country) city.country = state.country || city.country;
    }

    city.updatedBy = req.userId || null;
    await city.save();

    // Sync linked zones metadata
    await Zone.updateMany(
      { cityId: city._id },
      { city: city.name, stateId: city.stateId, state: city.stateName, country: city.country }
    );

    logAdminActivity({
      req,
      action: 'CITY_UPDATED',
      module: 'OPERATIONS',
      targetEntity: 'City',
      targetId: city._id,
      targetLabel: `City: ${city.name} (${city.stateName})`,
      newState: { name: city.name, stateName: city.stateName, isActive: city.isActive },
    });

    const populated = await City.findById(city._id).populate('stateId', 'name code country isActive').lean();
    res.json({ success: true, message: 'City updated successfully', data: { city: populated } });
  } catch (err) {
    console.error('updateCity error:', err);
    res.status(500).json({ success: false, message: 'Failed to update city', error: err.message });
  }
};

// ─── PATCH /api/admin/cities/:cityId/status ────────────────────────────────
const toggleCityStatus = async (req, res) => {
  try {
    const { cityId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(cityId)) {
      return res.status(400).json({ success: false, message: 'Invalid city ID' });
    }

    const city = await City.findById(cityId);
    if (!city) return res.status(404).json({ success: false, message: 'City not found' });

    city.isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : !city.isActive;
    if (req.body?.unavailableMessage !== undefined) {
      city.unavailableMessage = String(req.body.unavailableMessage || '').trim();
    }
    city.updatedBy = req.userId || null;
    await city.save();

    const activeZonesInCity = await Zone.countDocuments({ cityId: city._id, isActive: true });

    logAdminActivity({
      req,
      action: city.isActive ? 'CITY_ACTIVATED' : 'CITY_DEACTIVATED',
      module: 'OPERATIONS',
      targetEntity: 'City',
      targetId: city._id,
      targetLabel: `City: ${city.name}`,
      newState: { isActive: city.isActive },
    });

    res.json({
      success: true,
      message: city.isActive
        ? `${city.name} activated (${activeZonesInCity} active zones)`
        : `${city.name} paused (${activeZonesInCity} zones temporarily paused)`,
      data: { city, affectedZones: activeZonesInCity },
    });
  } catch (err) {
    console.error('toggleCityStatus error:', err);
    res.status(500).json({ success: false, message: 'Failed to toggle city status', error: err.message });
  }
};

// ─── DELETE /api/admin/cities/:cityId ──────────────────────────────────────
const deleteCity = async (req, res) => {
  try {
    const { cityId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(cityId)) {
      return res.status(400).json({ success: false, message: 'Invalid city ID' });
    }

    const zoneCount = await Zone.countDocuments({ cityId });
    if (zoneCount > 0) {
      return res.status(409).json({
        success: false,
        message: `Cannot delete — ${zoneCount} zone(s) exist in this city. Remove or reassign them first.`,
      });
    }

    const vendorCount = await Vendor.countDocuments({ cityId });
    if (vendorCount > 0) {
      return res.status(409).json({
        success: false,
        message: `Cannot delete — ${vendorCount} expert(s) are registered in this city. Reassign or remove them first.`,
      });
    }

    const city = await City.findByIdAndDelete(cityId);
    if (!city) return res.status(404).json({ success: false, message: 'City not found' });

    logAdminActivity({
      req,
      action: 'CITY_DELETED',
      module: 'OPERATIONS',
      targetEntity: 'City',
      targetId: cityId,
      targetLabel: `City: ${city.name}`,
    });

    res.json({ success: true, message: 'City deleted successfully' });
  } catch (err) {
    console.error('deleteCity error:', err);
    res.status(500).json({ success: false, message: 'Failed to delete city', error: err.message });
  }
};

module.exports = { getAllCities, createCity, updateCity, toggleCityStatus, deleteCity };
