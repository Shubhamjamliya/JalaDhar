const mongoose = require('mongoose');
const State = require('../../models/State');
const City = require('../../models/City');
const Zone = require('../../models/Zone');
const Vendor = require('../../models/Vendor');
const { logAdminActivity } = require('../../services/auditLogger');

const escapeRegex = (val) => String(val).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ─── GET /api/admin/states ─────────────────────────────────────────────────
const getAllStates = async (req, res) => {
  try {
    const { search, isActive, country } = req.query;
    const query = {};
    if (isActive !== undefined && isActive !== '') query.isActive = isActive === 'true';
    if (country) query.country = new RegExp(`^${escapeRegex(country)}$`, 'i');
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      query.$or = [{ name: rx }, { code: rx }];
    }

    const states = await State.find(query)
      .sort({ name: 1 })
      .populate('createdBy', 'name email')
      .lean();

    const stateIds = states.map((s) => s._id);
    const [cityCounts, zoneCounts] = await Promise.all([
      City.aggregate([
        { $match: { stateId: { $in: stateIds } } },
        { $group: { _id: '$stateId', count: { $sum: 1 } } },
      ]),
      Zone.aggregate([
        { $match: { stateId: { $in: stateIds } } },
        { $group: { _id: '$stateId', count: { $sum: 1 } } },
      ]),
    ]);

    const cityCountMap = Object.fromEntries(cityCounts.map((c) => [c._id.toString(), c.count]));
    const zoneCountMap = Object.fromEntries(zoneCounts.map((z) => [z._id.toString(), z.count]));

    const enriched = states.map((s) => ({
      ...s,
      cityCount: cityCountMap[s._id.toString()] || 0,
      zoneCount: zoneCountMap[s._id.toString()] || 0,
    }));

    res.json({ success: true, message: 'States retrieved successfully', data: { states: enriched } });
  } catch (err) {
    console.error('getAllStates error:', err);
    res.status(500).json({ success: false, message: 'Failed to retrieve states', error: err.message });
  }
};

// ─── POST /api/admin/states ────────────────────────────────────────────────
const createState = async (req, res) => {
  try {
    const { name, code, country, isActive, unavailableMessage } = req.body;
    if (!name?.trim()) return res.status(400).json({ success: false, message: 'State name is required' });

    const existing = await State.findOne({ name: new RegExp(`^${escapeRegex(name)}$`, 'i') });
    if (existing) return res.status(409).json({ success: false, message: `State "${name.trim()}" already exists` });

    const state = await State.create({
      name: name.trim(),
      code: code?.trim().toUpperCase() || '',
      country: country?.trim() || 'India',
      isActive: isActive !== false,
      unavailableMessage: typeof unavailableMessage === 'string' ? unavailableMessage.trim() : '',
      createdBy: req.userId || null,
      updatedBy: req.userId || null,
    });

    logAdminActivity({
      req,
      action: 'STATE_CREATED',
      module: 'OPERATIONS',
      targetEntity: 'State',
      targetId: state._id,
      targetLabel: `State: ${state.name}`,
      newState: { name: state.name, code: state.code, country: state.country, isActive: state.isActive },
    });

    res.status(201).json({ success: true, message: 'State created successfully', data: { state } });
  } catch (err) {
    console.error('createState error:', err);
    res.status(500).json({ success: false, message: 'Failed to create state', error: err.message });
  }
};

// ─── PUT /api/admin/states/:stateId ────────────────────────────────────────
const updateState = async (req, res) => {
  try {
    const { stateId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(stateId)) {
      return res.status(400).json({ success: false, message: 'Invalid state ID' });
    }

    const { name, code, country, isActive, unavailableMessage } = req.body;
    const state = await State.findById(stateId);
    if (!state) return res.status(404).json({ success: false, message: 'State not found' });

    const prevName = state.name;
    if (name !== undefined && name.trim()) {
      const dup = await State.findOne({ _id: { $ne: state._id }, name: new RegExp(`^${escapeRegex(name)}$`, 'i') });
      if (dup) return res.status(409).json({ success: false, message: `State "${name.trim()}" already exists` });
      state.name = name.trim();
    }
    if (code !== undefined) state.code = code.trim().toUpperCase();
    if (country !== undefined && country.trim()) state.country = country.trim();
    if (isActive !== undefined) state.isActive = Boolean(isActive);
    if (unavailableMessage !== undefined) state.unavailableMessage = String(unavailableMessage || '').trim();
    state.updatedBy = req.userId || null;
    await state.save();

    if (state.name !== prevName) {
      await Promise.all([
        City.updateMany({ stateId: state._id }, { stateName: state.name, country: state.country }),
        Zone.updateMany({ stateId: state._id }, { state: state.name, country: state.country }),
      ]);
    }

    logAdminActivity({
      req,
      action: 'STATE_UPDATED',
      module: 'OPERATIONS',
      targetEntity: 'State',
      targetId: state._id,
      targetLabel: `State: ${state.name}`,
      newState: { name: state.name, code: state.code, country: state.country, isActive: state.isActive },
    });

    res.json({ success: true, message: 'State updated successfully', data: { state } });
  } catch (err) {
    console.error('updateState error:', err);
    res.status(500).json({ success: false, message: 'Failed to update state', error: err.message });
  }
};

// ─── PATCH /api/admin/states/:stateId/status ───────────────────────────────
const toggleStateStatus = async (req, res) => {
  try {
    const { stateId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(stateId)) {
      return res.status(400).json({ success: false, message: 'Invalid state ID' });
    }

    const state = await State.findById(stateId);
    if (!state) return res.status(404).json({ success: false, message: 'State not found' });

    state.isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : !state.isActive;
    if (req.body?.unavailableMessage !== undefined) {
      state.unavailableMessage = String(req.body.unavailableMessage || '').trim();
    }
    state.updatedBy = req.userId || null;
    await state.save();

    const [cityCount, zoneCount] = await Promise.all([
      City.countDocuments({ stateId: state._id, isActive: true }),
      Zone.countDocuments({ stateId: state._id, isActive: true }),
    ]);

    logAdminActivity({
      req,
      action: state.isActive ? 'STATE_ACTIVATED' : 'STATE_DEACTIVATED',
      module: 'OPERATIONS',
      targetEntity: 'State',
      targetId: state._id,
      targetLabel: `State: ${state.name}`,
      newState: { isActive: state.isActive },
    });

    res.json({
      success: true,
      message: state.isActive
        ? `${state.name} activated (${cityCount} active cities & ${zoneCount} active zones live)`
        : `${state.name} paused (${cityCount} cities & ${zoneCount} zones temporarily paused)`,
      data: { state, affectedCities: cityCount, affectedZones: zoneCount },
    });
  } catch (err) {
    console.error('toggleStateStatus error:', err);
    res.status(500).json({ success: false, message: 'Failed to toggle state status', error: err.message });
  }
};

// ─── DELETE /api/admin/states/:stateId ─────────────────────────────────────
const deleteState = async (req, res) => {
  try {
    const { stateId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(stateId)) {
      return res.status(400).json({ success: false, message: 'Invalid state ID' });
    }

    const [cityCount, zoneCount, vendorCount] = await Promise.all([
      City.countDocuments({ stateId }),
      Zone.countDocuments({ stateId }),
      Vendor.countDocuments({ stateId }),
    ]);

    if (cityCount > 0 || zoneCount > 0) {
      return res.status(409).json({
        success: false,
        message: `Cannot delete — ${cityCount} city/cities and ${zoneCount} zone(s) are linked to this state. Remove them first or deactivate the state.`,
      });
    }

    if (vendorCount > 0) {
      return res.status(409).json({
        success: false,
        message: `Cannot delete — ${vendorCount} expert(s) are registered in this state. Reassign or remove them first.`,
      });
    }

    const state = await State.findByIdAndDelete(stateId);
    if (!state) return res.status(404).json({ success: false, message: 'State not found' });

    logAdminActivity({
      req,
      action: 'STATE_DELETED',
      module: 'OPERATIONS',
      targetEntity: 'State',
      targetId: stateId,
      targetLabel: `State: ${state.name}`,
    });

    res.json({ success: true, message: 'State deleted successfully' });
  } catch (err) {
    console.error('deleteState error:', err);
    res.status(500).json({ success: false, message: 'Failed to delete state', error: err.message });
  }
};

module.exports = { getAllStates, createState, updateState, toggleStateStatus, deleteState };
