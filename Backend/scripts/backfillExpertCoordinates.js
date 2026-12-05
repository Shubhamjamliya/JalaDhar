/**
 * Experts without map coordinates are not listed under radius matching.
 * Geocodes them from their saved address, or from district + state.
 *
 *   node scripts/backfillExpertCoordinates.js           # preview only
 *   node scripts/backfillExpertCoordinates.js --apply   # save
 */
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Vendor = require('../models/Vendor');
const { ensureVendorCoordinates } = require('../services/vendorLocationService');
const { extractLatLng } = require('../utils/geoZoneUtils');

const run = async () => {
  const apply = process.argv.includes('--apply');
  await connectDB();

  const vendors = await Vendor.find({});
  const missing = vendors.filter((v) => !extractLatLng(v.address?.coordinates));
  console.log(`${missing.length} of ${vendors.length} experts have no coordinates`);

  let found = 0;
  for (const vendor of missing) {
    if (!(await ensureVendorCoordinates(vendor))) {
      console.log(`  not found: ${vendor.expertId || vendor._id} (${vendor.district || '-'}, ${vendor.state || '-'})`);
      continue;
    }
    found += 1;
    console.log(`  ${vendor.expertId || vendor._id}: ${vendor.address.coordinates.lat}, ${vendor.address.coordinates.lng}`);
    if (apply) await vendor.save({ validateModifiedOnly: true });
  }

  console.log(`${found} located. ${apply ? 'Saved.' : 'Preview only, run with --apply to save.'}`);
  await mongoose.disconnect();
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
