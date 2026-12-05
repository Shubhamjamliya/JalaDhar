/**
 * Public geography routes — no auth required.
 * GET /api/states/active  → all active states
 * GET /api/cities/active  → active cities, optionally filtered by ?stateId=
 */
const express = require('express');
const router = express.Router();
const State = require('../models/State');
const City = require('../models/City');
const { CITY_ZONE_MATCHING_ENABLED } = require('../utils/constants');

// Active states list (for dropdowns everywhere)
router.get('/states/active', async (req, res) => {
  try {
    const states = await State.find({ isActive: true })
      .sort({ name: 1 })
      .select('name code country')
      .lean();
    res.json({ success: true, data: { states } });
  } catch (err) {
    console.error('Public states error:', err);
    res.status(500).json({ success: false, message: 'Failed to fetch states' });
  }
});

// Active cities list (only under active states); pass ?stateId= to filter by state
router.get('/cities/active', async (req, res) => {
  try {
    if (!CITY_ZONE_MATCHING_ENABLED) {
      return res.json({ success: true, data: { cities: [] } });
    }
    const { stateId } = req.query;
    const activeStateIds = await State.find({ isActive: true }).distinct('_id');
    const activeSet = new Set(activeStateIds.map((id) => id.toString()));

    if (stateId) {
      if (!activeSet.has(String(stateId))) {
        return res.json({ success: true, data: { cities: [] } });
      }
      const cities = await City.find({ isActive: true, stateId })
        .sort({ name: 1 })
        .select('name stateName stateId country')
        .lean();
      return res.json({ success: true, data: { cities } });
    }

    const cities = await City.find({ isActive: true, stateId: { $in: activeStateIds } })
      .sort({ name: 1 })
      .select('name stateName stateId country')
      .lean();
    res.json({ success: true, data: { cities } });
  } catch (err) {
    console.error('Public cities error:', err);
    res.status(500).json({ success: false, message: 'Failed to fetch cities' });
  }
});

// Public summary of active & disabled States/Cities (for messaging & signup guards)
router.get('/locations/status', async (req, res) => {
  try {
    const [states, cities] = await Promise.all([
      State.find({}).sort({ name: 1 }).select('name code country isActive unavailableMessage').lean(),
      !CITY_ZONE_MATCHING_ENABLED ? [] : City.find({}).sort({ name: 1 }).select('name stateName stateId country isActive unavailableMessage').lean(),
    ]);
    const stateMap = new Map(states.map((s) => [s._id.toString(), s]));
    const activeStates = states.filter((s) => s.isActive);
    const disabledStates = states.filter((s) => !s.isActive);
    const activeCities = cities.filter((c) => c.isActive && (!c.stateId || stateMap.get(c.stateId.toString())?.isActive !== false));
    const disabledCities = cities
      .filter((c) => !c.isActive || (c.stateId && stateMap.get(c.stateId.toString())?.isActive === false))
      .map((c) => {
        const st = c.stateId ? stateMap.get(c.stateId.toString()) : null;
        return {
          ...c,
          unavailableMessage: !c.isActive
            ? (c.unavailableMessage || '')
            : (st?.unavailableMessage || ''),
          disabledScope: !c.isActive ? 'CITY' : 'STATE',
        };
      });
    res.json({
      success: true,
      data: { activeStates, activeCities, disabledStates, disabledCities },
    });
  } catch (err) {
    console.error('Public locations status error:', err);
    res.status(500).json({ success: false, message: 'Failed to fetch locations status' });
  }
});

module.exports = router;
