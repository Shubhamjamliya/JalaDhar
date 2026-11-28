/**
 * Idempotent Zone Backfill Script
 *
 * Scans existing Vendors and Bookings that have address.coordinates (lat/lng)
 * and populates:
 *  - address.geoPoint ([lng, lat] GeoJSON Point)
 *  - zoneId (and booking.zoneName) by testing active Zone polygons
 *
 * Usage:
 *   node scripts/backfillZones.js           # Dry run (no DB writes)
 *   node scripts/backfillZones.js --apply   # Persist updates
 */

require('dotenv').config();
const mongoose = require('mongoose');
const Vendor = require('../models/Vendor');
const Booking = require('../models/Booking');
const { detectZoneForPoint } = require('../services/zoneService');
const { extractLatLng, toGeoJsonPoint } = require('../utils/geoZoneUtils');

async function backfill({ apply = false } = {}) {
  const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is not configured in environment');
  }

  await mongoose.connect(mongoUri);
  console.log(`[backfillZones] Connected. Mode: ${apply ? 'APPLY' : 'DRY-RUN'}`);

  const stats = {
    vendorsScanned: 0,
    vendorsMatchedZone: 0,
    vendorsUnzoned: 0,
    bookingsScanned: 0,
    bookingsMatchedZone: 0,
    bookingsUnzoned: 0
  };

  // 1. Backfill Vendors
  const vendors = await Vendor.find({
    $or: [
      { zoneId: null },
      { 'address.geoPoint': { $exists: false } }
    ]
  }).select('_id name zoneId address').lean();

  for (const v of vendors) {
    stats.vendorsScanned++;
    const coords = extractLatLng(v.address?.coordinates || v.address);
    if (!coords) {
      stats.vendorsUnzoned++;
      continue;
    }

    const update = {
      'address.geoPoint': toGeoJsonPoint(coords.lat, coords.lng)
    };

    if (!v.zoneId) {
      const detection = await detectZoneForPoint(coords.lat, coords.lng);
      if (detection.zone) {
        update.zoneId = detection.zone._id;
        stats.vendorsMatchedZone++;
      } else {
        stats.vendorsUnzoned++;
      }
    }

    if (apply) {
      await Vendor.updateOne({ _id: v._id }, { $set: update });
    }
  }

  // 2. Backfill Bookings
  const bookings = await Booking.find({
    $or: [
      { zoneId: null },
      { 'address.geoPoint': { $exists: false } }
    ]
  }).select('_id zoneId zoneName address').lean();

  for (const b of bookings) {
    stats.bookingsScanned++;
    const coords = extractLatLng(b.address?.coordinates || b.address);
    if (!coords) {
      stats.bookingsUnzoned++;
      continue;
    }

    const update = {
      'address.geoPoint': toGeoJsonPoint(coords.lat, coords.lng)
    };

    if (!b.zoneId) {
      const detection = await detectZoneForPoint(coords.lat, coords.lng);
      if (detection.zone) {
        update.zoneId = detection.zone._id;
        update.zoneName = detection.zone.displayName || detection.zone.name;
        stats.bookingsMatchedZone++;
      } else {
        stats.bookingsUnzoned++;
      }
    }

    if (apply) {
      await Booking.updateOne({ _id: b._id }, { $set: update });
    }
  }

  console.log('[backfillZones] Summary:', stats);
  await mongoose.disconnect();
  return stats;
}

if (require.main === module) {
  const apply = process.argv.includes('--apply');
  backfill({ apply })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[backfillZones] Fatal error:', err);
      process.exit(1);
    });
}

module.exports = { backfill };
