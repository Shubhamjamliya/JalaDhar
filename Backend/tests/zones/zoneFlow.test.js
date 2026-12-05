/**
 * Integration Tests for End-to-End Polygon Zone Flow in JalaDhar
 * Uses mongodb-memory-server + Express + supertest (isolated from production DB).
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-key';
process.env.ALLOW_DEMO_OTP = 'true';

// These cover the switched-off city/zone matching mode
process.env.CITY_ZONE_MATCHING_ENABLED = 'true';
const assert = require('assert');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Admin = require('../../models/Admin');
const User = require('../../models/User');
const Vendor = require('../../models/Vendor');
const Service = require('../../models/Service');
const Zone = require('../../models/Zone');
const Booking = require('../../models/Booking');
const Token = require('../../models/Token');
const Settings = require('../../models/Settings');
const LandingContent = require('../../models/LandingContent');
const { generateAccessToken } = require('../../utils/tokenService');
const { TOKEN_TYPES, BOOKING_STATUS } = require('../../utils/constants');
const { setSetting } = require('../../services/settingsService');

// Stub emailService & razorpayService in test harness so external creds are not needed
const emailServicePath = require.resolve('../../services/emailService');
require.cache[emailServicePath] = {
  id: emailServicePath,
  filename: emailServicePath,
  loaded: true,
  exports: {
    sendWelcomeEmail: async () => ({ success: true }),
    sendVendorApprovalEmail: async () => ({ success: true }),
    sendVendorRejectionEmail: async () => ({ success: true }),
    sendBookingConfirmationEmail: async () => ({ success: true }),
    sendBookingStatusUpdateEmail: async () => ({ success: true }),
    sendOTPEmail: async () => ({ success: true })
  }
};

const razorpayServicePath = require.resolve('../../services/razorpayService');
require.cache[razorpayServicePath] = {
  id: razorpayServicePath,
  filename: razorpayServicePath,
  loaded: true,
  exports: {
    createOrder: async (amount) => ({
      orderId: `order_test_${Date.now()}`,
      amount: Math.round(amount * 100),
      currency: 'INR'
    })
  }
};

const HYD_POLYGON = [
  { lat: 17.3, lng: 78.4 },
  { lat: 17.3, lng: 78.6 },
  { lat: 17.5, lng: 78.6 },
  { lat: 17.5, lng: 78.4 }
];

const BLR_POLYGON = [
  { lat: 12.9, lng: 77.5 },
  { lat: 12.9, lng: 77.7 },
  { lat: 13.1, lng: 77.7 },
  { lat: 13.1, lng: 77.5 }
];

function buildTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/zones', require('../../routes/zone.routes'));
  app.use('/api/admin/zones', require('../../routes/admin-routes/zone.routes'));
  app.use('/api/admin', require('../../routes/admin-routes/vendorApproval.routes'));
  app.use('/api/vendors/auth', require('../../routes/vendor-routes/auth.routes'));
  app.use('/api/bookings', require('../../routes/booking-routes/userBooking.routes'));
  const landingRoutes = require('../../routes/admin-routes/landingContent.routes');
  app.use('/api/landing', landingRoutes);
  app.use('/api/admin/landing', landingRoutes.adminRouter);
  return app;
}

let passed = 0;
let failed = 0;

async function runStep(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}\n    ${err.stack || err.message}`);
  }
}

(async () => {
  const mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  await mongoose.connect(uri);
  await Zone.createIndexes();
  await Vendor.createIndexes();

  const app = buildTestApp();

  // Seed Admin and User
  const admin = await Admin.create({
    name: 'Zone Super Admin',
    email: 'zoneadmin@jaladhar.test',
    password: 'password123',
    role: 'SUPER_ADMIN',
    permissions: ['all']
  });
  const adminToken = generateAccessToken({ userId: admin._id, role: admin.role });

  const user = await User.create({
    name: 'Farmer Raju',
    email: 'raju@jaladhar.test',
    phone: '9876543210',
    password: 'password123',
    role: 'USER',
    isEmailVerified: true
  });
  const userToken = generateAccessToken({ userId: user._id, role: 'USER' });

  let hydZoneId;
  let blrZoneId;
  let hydVendorId;
  let legacyHydVendorId;
  let blrVendorId;

  console.log('\n=== End-to-End Zone Flow Integration Tests ===');

  await runStep('1. Admin creates polygon zones (rejects < 3 coordinates, persists valid zones)', async () => {
    const badRes = await request(app)
      .post('/api/admin/zones')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Bad Zone', coordinates: [{ lat: 17.3, lng: 78.4 }, { lat: 17.4, lng: 78.5 }] });
    assert.strictEqual(badRes.status, 400);

    const hydRes = await request(app)
      .post('/api/admin/zones')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Hyderabad Central',
        displayName: 'Hyderabad Belt',
        state: 'Telangana',
        district: 'Hyderabad',
        coordinates: HYD_POLYGON,
        isActive: true,
        priority: 10
      });
    assert.strictEqual(hydRes.status, 201);
    hydZoneId = hydRes.body.data.zone._id;

    const blrRes = await request(app)
      .post('/api/admin/zones')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Bengaluru South',
        state: 'Karnataka',
        district: 'Bengaluru Urban',
        coordinates: BLR_POLYGON,
        isActive: true,
        priority: 5
      });
    assert.strictEqual(blrRes.status, 201);
    blrZoneId = blrRes.body.data.zone._id;
  });

  await runStep('2. Zone detection returns IN_SERVICE inside active polygon and OUT_OF_SERVICE outside/inactive', async () => {
    const inRes = await request(app).get('/api/zones/detect?lat=17.4&lng=78.5');
    assert.strictEqual(inRes.status, 200);
    assert.strictEqual(inRes.body.data.status, 'IN_SERVICE');
    assert.strictEqual(inRes.body.data.zone._id, hydZoneId);

    const outRes = await request(app).get('/api/zones/detect?lat=19.0&lng=72.8');
    assert.strictEqual(outRes.status, 200);
    assert.strictEqual(outRes.body.data.status, 'OUT_OF_SERVICE');
    assert.strictEqual(outRes.body.data.zone, null);

    // Deactivate Hyd zone -> point becomes OUT_OF_SERVICE
    await request(app)
      .patch(`/api/admin/zones/${hydZoneId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    const inactiveRes = await request(app).get('/api/zones/detect?lat=17.4&lng=78.5');
    assert.strictEqual(inactiveRes.body.data.status, 'OUT_OF_SERVICE');

    // Reactivate Hyd zone
    await request(app)
      .patch(`/api/admin/zones/${hydZoneId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });
  });

  await runStep('3. Vendor registration strictly geofences coordinates against selected zone', async () => {
    await Token.create({
      userId: 'expert.outside@jaladhar.test',
      userModel: 'Vendor',
      email: 'expert.outside@jaladhar.test',
      token: 'tok-outside',
      otp: '123456',
      type: TOKEN_TYPES.EMAIL_VERIFICATION,
      expiresAt: new Date(Date.now() + 3600000)
    });

    // Outside Hyd polygon (using BLR coords with Hyd zoneId) -> MUST REJECT 400
    const rejectRes = await request(app)
      .post('/api/vendors/auth/register')
      .send({
        name: 'Expert Outside',
        email: 'expert.outside@jaladhar.test',
        phone: '9988776655',
        password: 'password123',
        otp: '123456',
        token: 'tok-outside',
        experience: 5,
        bankDetails: { accountHolderName: 'Expert', accountNumber: '12345678901', ifscCode: 'SBIN0001234', bankName: 'SBI' },
        zoneId: hydZoneId,
        address: { coordinates: { lat: 13.0, lng: 77.6 } }
      });
    assert.strictEqual(rejectRes.status, 400);
    assert.ok(rejectRes.body.message.toLowerCase().includes('outside'));

    // Inside Hyd polygon -> MUST SUCCEED and store zoneId
    await Token.create({
      userId: 'expert.hyd@jaladhar.test',
      userModel: 'Vendor',
      email: 'expert.hyd@jaladhar.test',
      token: 'tok-inside',
      otp: '123456',
      type: TOKEN_TYPES.EMAIL_VERIFICATION,
      expiresAt: new Date(Date.now() + 3600000)
    });

    const okRes = await request(app)
      .post('/api/vendors/auth/register')
      .send({
        name: 'Expert Hyd',
        email: 'expert.hyd@jaladhar.test',
        phone: '9988776644',
        password: 'password123',
        otp: '123456',
        token: 'tok-inside',
        experience: 7,
        bankDetails: { accountHolderName: 'Expert Hyd', accountNumber: '12345678902', ifscCode: 'SBIN0001234', bankName: 'SBI' },
        zoneId: hydZoneId,
        address: { coordinates: { lat: 17.4, lng: 78.5 } }
      });
    assert.strictEqual(okRes.status, 201);
    hydVendorId = okRes.body.data.vendor.id;

    const savedVendor = await Vendor.findById(hydVendorId);
    assert.strictEqual(savedVendor.zoneId.toString(), hydZoneId);

    // Approve Hyd vendor for discovery tests
    await Vendor.updateOne({ _id: hydVendorId }, { $set: { isApproved: true, verificationStatus: 'ACTIVATED', isActive: true } });
  });

  await runStep('4. Customer discovery matches explicit zoneId + legacy geo-inside fallback, excludes other zones, enforces STRICT_ZONE_ENFORCEMENT', async () => {
    // Legacy vendor inside Hyd polygon WITHOUT zoneId
    const legacyHyd = await Vendor.create({
      name: 'Legacy Geo Hyd Expert',
      email: 'legacy.hyd@jaladhar.test',
      phone: '9111111111',
      password: 'password123',
      isApproved: true,
      isActive: true,
      verificationStatus: 'ACTIVATED',
      address: { coordinates: { lat: 17.42, lng: 78.48 } }
    });
    legacyHydVendorId = legacyHyd._id.toString();

    // Vendor inside BLR zone
    const blrVendor = await Vendor.create({
      name: 'Bengaluru Expert',
      email: 'blr.expert@jaladhar.test',
      phone: '9222222222',
      password: 'password123',
      isApproved: true,
      isActive: true,
      verificationStatus: 'ACTIVATED',
      zoneId: blrZoneId,
      address: { coordinates: { lat: 13.0, lng: 77.6 } }
    });
    blrVendorId = blrVendor._id.toString();

    const nearbyRes = await request(app)
      .get('/api/bookings/vendors/nearby?lat=17.41&lng=78.49&limit=20')
      .set('Authorization', `Bearer ${userToken}`);
    assert.strictEqual(nearbyRes.status, 200);
    assert.strictEqual(nearbyRes.body.data.serviceStatus, 'IN_SERVICE');
    assert.strictEqual(nearbyRes.body.data.zone._id, hydZoneId);
    const ids = nearbyRes.body.data.vendors.map((v) => v._id.toString());
    assert.ok(ids.includes(hydVendorId.toString()), 'Should include explicit zoneId vendor');
    assert.ok(ids.includes(legacyHydVendorId), 'Should include legacy geo-inside vendor');
    assert.ok(!ids.includes(blrVendorId), 'Should exclude Bengaluru zone vendor');

    // Enable STRICT_ZONE_ENFORCEMENT -> outside point returns OUT_OF_SERVICE and []
    await setSetting('STRICT_ZONE_ENFORCEMENT', true, 'Strict Zone', '', 'boolean', 'general');
    const outNearby = await request(app)
      .get('/api/bookings/vendors/nearby?lat=19.0&lng=72.8')
      .set('Authorization', `Bearer ${userToken}`);
    assert.strictEqual(outNearby.body.data.serviceStatus, 'OUT_OF_SERVICE');
    assert.strictEqual(outNearby.body.data.vendors.length, 0);
  });

  await runStep('5. Services & Landing Banners return zone-specific + global items only', async () => {
    await Service.create([
      { vendor: hydVendorId, name: 'Global Survey', machineType: 'PQWT', category: 'Agriculture', price: 3500, isActive: true, status: 'APPROVED', zoneId: null },
      { vendor: hydVendorId, name: 'Hyd Deep Survey', machineType: 'Resistivity', category: 'Industrial', price: 5000, isActive: true, status: 'APPROVED', zoneId: hydZoneId },
      { vendor: blrVendorId, name: 'Blr Only Survey', machineType: 'ADMT', category: 'Commercial', price: 4500, isActive: true, status: 'APPROVED', zoneId: blrZoneId }
    ]);

    const svcRes = await request(app)
      .get(`/api/bookings/services?zoneId=${hydZoneId}`)
      .set('Authorization', `Bearer ${userToken}`);
    assert.strictEqual(svcRes.status, 200);
    const svcNames = svcRes.body.data.services.map((s) => s.name);
    assert.ok(svcNames.includes('Global Survey'));
    assert.ok(svcNames.includes('Hyd Deep Survey'));
    assert.ok(!svcNames.includes('Blr Only Survey'));

    await LandingContent.create({
      page: 'landing',
      banners: [
        { title: 'All India Offer', zoneId: null, isActive: true, sortOrder: 1 },
        { title: 'Hyderabad Monsoon', zoneId: hydZoneId, isActive: true, sortOrder: 2 },
        { title: 'Bengaluru Exclusive', zoneId: blrZoneId, isActive: true, sortOrder: 3 }
      ]
    });

    const landRes = await request(app).get(`/api/landing?zoneId=${hydZoneId}`);
    assert.strictEqual(landRes.status, 200);
    const bannerTitles = landRes.body.data.banners.map((b) => b.title);
    assert.deepStrictEqual(bannerTitles, ['All India Offer', 'Hyderabad Monsoon']);
  });

  await runStep('6. Replacement expert lookup respects booking.zoneId operational boundary', async () => {
    const svc = await Service.findOne({ name: 'Hyd Deep Survey' });
    const booking = await Booking.create({
      user: user._id,
      vendor: hydVendorId,
      service: svc._id,
      zoneId: hydZoneId,
      zoneName: 'Hyderabad Belt',
      status: BOOKING_STATUS.EXPERT_CANCELLED,
      vendorStatus: BOOKING_STATUS.EXPERT_CANCELLED,
      userStatus: BOOKING_STATUS.EXPERT_CANCELLED,
      scheduledDate: new Date(Date.now() + 86400000),
      address: { street: 'Plot 12', city: 'Hyd', state: 'Telangana', pincode: '500001', coordinates: { lat: 17.4, lng: 78.5 } },
      payment: {
        baseServiceFee: 5000,
        subtotal: 5900,
        gst: 900,
        totalAmount: 5900,
        advanceAmount: 2360,
        remainingAmount: 3540
      },
      cancellationDetails: { cancelledBy: 'VENDOR', cancellingVendor: hydVendorId }
    });

    const repRes = await request(app)
      .get(`/api/bookings/${booking._id}/available-replacements`)
      .set('Authorization', `Bearer ${userToken}`);
    assert.strictEqual(repRes.status, 200);
    const repIds = repRes.body.data.replacementVendors.map((v) => v._id.toString());
    assert.ok(repIds.includes(legacyHydVendorId), 'Replacement should include Hyd-zone legacy expert');
    assert.ok(!repIds.includes(blrVendorId), 'Replacement should exclude Bengaluru-zone expert');
  });

  await runStep('7. Booking creation enforces zone serviceability & expert-zone eligibility and saves booking.zoneId', async () => {
    const svc = await Service.findOne({ name: 'Hyd Deep Survey' });
    await setSetting('ALLOW_NEW_BOOKINGS', true, 'Allow New Bookings', '', 'boolean', 'general');
    const futureDate = new Date(Date.now() + 3 * 86400000).toISOString();

    // Outside active zones -> rejected 400
    const outRes = await request(app)
      .post('/api/bookings/create')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        serviceId: svc._id,
        vendorId: hydVendorId,
        scheduledDate: futureDate,
        address: { street: 'Plot 1', city: 'Mumbai', state: 'Maharashtra', pincode: '400001', coordinates: { lat: 19.07, lng: 72.87 } }
      });
    assert.strictEqual(outRes.status, 400);
    assert.strictEqual(outRes.body.serviceStatus, 'OUT_OF_SERVICE');

    // Inside Hyd zone, but selecting Bengaluru expert -> rejected 400
    const mismatchRes = await request(app)
      .post('/api/bookings/create')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        serviceId: svc._id,
        vendorId: blrVendorId,
        scheduledDate: futureDate,
        address: { street: 'Plot 2', city: 'Hyd', state: 'Telangana', pincode: '500001', coordinates: { lat: 17.4, lng: 78.5 } }
      });
    assert.strictEqual(mismatchRes.status, 400);

    // Inside Hyd zone + Hyd expert -> succeeds 201 and saves zoneId
    const okRes = await request(app)
      .post('/api/bookings/create')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        serviceId: svc._id,
        vendorId: hydVendorId,
        scheduledDate: futureDate,
        address: { street: 'Plot 3', city: 'Hyd', state: 'Telangana', pincode: '500001', coordinates: { lat: 17.4, lng: 78.5 } }
      });
    assert.strictEqual(okRes.status, 201);
    const createdBooking = await Booking.findById(okRes.body.data.booking.id);
    assert.strictEqual(createdBooking.zoneId.toString(), hydZoneId);
    assert.strictEqual(createdBooking.zoneName, 'Hyderabad Belt');
  });

  await mongoose.disconnect();
  await mongod.stop();

  console.log(`\nzoneFlow integration tests finished: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
})();
