/**
 * Comprehensive Edge-Case Integration Tests for Updated Zone Management + Booking Flow
 * Covers:
 *   1. State -> City -> Multi-Zone hierarchy + City-first coverage (coverAllCityZones true vs false)
 *   2. Waitlisted experts isolated from customer discovery & bookings
 *   3. Explicitly disabled City & disabled State custom unavailableMessage (blocks in BOTH Strict & Open modes, including polygon neighborhood fallback)
 *   4. Strict mode unlisted area blocking + Expansion Request capture + Expert Expansion Waitlist + Admin City Promotion
 *   5. Expert-cancelled replacement & customer reschedule expert zone boundaries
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
const { generateAccessToken } = require('../../utils/tokenService');
const { TOKEN_TYPES, BOOKING_STATUS } = require('../../utils/constants');
const { setSetting } = require('../../services/settingsService');

// Stub external email / razorpay / notifications side effects in isolated test harness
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
    sendContactInquiryAdminEmail: async () => ({ success: true }),
    sendOTPEmail: async () => ({ success: true }),
  },
};

const razorpayServicePath = require.resolve('../../services/razorpayService');
require.cache[razorpayServicePath] = {
  id: razorpayServicePath,
  filename: razorpayServicePath,
  loaded: true,
  exports: {
    createOrder: async (amount) => ({
      orderId: `order_edge_${Date.now()}`,
      amount: Math.round(amount * 100),
      currency: 'INR',
    }),
  },
};

const HYD_EAST = [
  { lat: 17.3, lng: 78.45 },
  { lat: 17.3, lng: 78.6 },
  { lat: 17.5, lng: 78.6 },
  { lat: 17.5, lng: 78.45 },
];

const HYD_WEST = [
  { lat: 17.3, lng: 78.2 },
  { lat: 17.3, lng: 78.4 },
  { lat: 17.5, lng: 78.4 },
  { lat: 17.5, lng: 78.2 },
];

const BLR_SOUTH = [
  { lat: 12.9, lng: 77.5 },
  { lat: 12.9, lng: 77.7 },
  { lat: 13.1, lng: 77.7 },
  { lat: 13.1, lng: 77.5 },
];

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/admin/states', require('../../routes/admin-routes/state.routes'));
  app.use('/api/admin/cities', require('../../routes/admin-routes/city.routes'));
  app.use('/api/admin/zones', require('../../routes/admin-routes/zone.routes'));
  app.use('/api/admin', require('../../routes/admin-routes/vendorApproval.routes'));
  app.use('/api/zones', require('../../routes/zone.routes'));
  app.use('/api', require('../../routes/geography.routes'));
  app.use('/api/vendors/auth', require('../../routes/vendor-routes/auth.routes'));
  app.use('/api/vendors', require('../../routes/vendor-routes/profile.routes'));
  app.use('/api/bookings', require('../../routes/booking-routes/userBooking.routes'));
  const contactRoutes = require('../../routes/contact.routes');
  app.use('/api/contact', contactRoutes.publicRouter);
  app.use('/api/admin/inquiries', contactRoutes.adminRouter);
  return app;
}

let passed = 0;
let failed = 0;

async function step(label, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${label}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${label}\n    ${err.stack || err.message}`);
  }
}

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Zone.createIndexes();
  await Vendor.createIndexes();

  const app = buildApp();

  const admin = await Admin.create({
    name: 'Edge Test Admin',
    email: 'edge.admin@jaladhar.test',
    password: 'Password@123',
    role: 'SUPER_ADMIN',
    permissions: ['all'],
    isActive: true,
  });
  const adminToken = generateAccessToken({ userId: admin._id.toString(), role: admin.role });
  const adminAuth = { Authorization: `Bearer ${adminToken}` };

  const user = await User.create({
    name: 'Test Farmer',
    email: 'edge.farmer@jaladhar.test',
    phone: '9876543210',
    password: 'Password@123',
    role: 'USER',
    isEmailVerified: true,
  });
  const userToken = generateAccessToken({ userId: user._id.toString(), role: 'USER' });
  const userAuth = { Authorization: `Bearer ${userToken}` };

  let tsStateId;
  let kaStateId;
  let hydCityId;
  let blrCityId;
  let hydEastZoneId;
  let hydWestZoneId;
  let blrZoneId;

  let cityWideVendor;
  let selectiveEastVendor;
  let blrVendor;
  let waitlistVendor;
  let backupWestVendor;

  let cityWideService;
  let selectiveService;
  let blrService;

  const futureDate = new Date(Date.now() + 4 * 86400000).toISOString();
  const futureDate2 = new Date(Date.now() + 6 * 86400000).toISOString();

  await setSetting('ALLOW_NEW_BOOKINGS', true, 'Allow bookings', '', 'boolean', 'general');
  await setSetting('STRICT_ZONE_ENFORCEMENT', true, 'Strict enforcement', '', 'boolean', 'general');
  await setSetting('ALLOW_CUSTOMER_RESCHEDULE', true, 'Allow reschedule', '', 'boolean', 'general');
  await setSetting('MAX_FREE_RESCHEDULES', 2, 'Max reschedules', '', 'number', 'general');
  await setSetting('RESCHEDULE_NOTICE_HOURS', 1, 'Min notice hours', '', 'number', 'general');

  console.log('\n=== Updated Zone Management & Booking Edge-Case Tests ===');

  await step('1. Setup State -> City -> Multi-Zone hierarchy across 2 states', async () => {
    const tsRes = await request(app).post('/api/admin/states').set(adminAuth).send({ name: 'Telangana', code: 'TS' }).expect(201);
    tsStateId = tsRes.body.data.state._id;

    const kaRes = await request(app).post('/api/admin/states').set(adminAuth).send({ name: 'Karnataka', code: 'KA' }).expect(201);
    kaStateId = kaRes.body.data.state._id;

    const hydRes = await request(app).post('/api/admin/cities').set(adminAuth).send({ name: 'Hyderabad', stateId: tsStateId }).expect(201);
    hydCityId = hydRes.body.data.city._id;

    const blrRes = await request(app).post('/api/admin/cities').set(adminAuth).send({ name: 'Bengaluru', stateId: kaStateId }).expect(201);
    blrCityId = blrRes.body.data.city._id;

    const z1 = await request(app).post('/api/admin/zones').set(adminAuth).send({
      name: 'Hyd East Zone',
      cityId: hydCityId,
      coordinates: HYD_EAST,
      priority: 10,
    }).expect(201);
    hydEastZoneId = z1.body.data.zone._id;

    const z2 = await request(app).post('/api/admin/zones').set(adminAuth).send({
      name: 'Hyd West Zone',
      cityId: hydCityId,
      coordinates: HYD_WEST,
      priority: 10,
    }).expect(201);
    hydWestZoneId = z2.body.data.zone._id;

    const z3 = await request(app).post('/api/admin/zones').set(adminAuth).send({
      name: 'Blr South Zone',
      cityId: blrCityId,
      coordinates: BLR_SOUTH,
      priority: 5,
    }).expect(201);
    blrZoneId = z3.body.data.zone._id;
  });

  await step('2. Create City-wide, Selective-zone, Cross-state, and Waitlisted experts', async () => {
    // Note: cityWideVendor has zoneId: null & coordinates in Hyd East, yet covers Hyd West via cityId + coverAllCityZones: true
    cityWideVendor = await Vendor.create({
      name: 'Hyderabad CityWide Expert',
      email: 'citywide@hyd.test',
      phone: '9000000001',
      password: 'Password@123',
      cityId: hydCityId,
      stateId: tsStateId,
      coverAllCityZones: true,
      coverageStatus: 'ACTIVE_CITY',
      zoneId: null,
      workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      address: { coordinates: { lat: 17.4, lng: 78.52 } },
      isApproved: true,
      isActive: true,
      isOnline: true,
      verificationStatus: 'ACTIVATED',
    });

    selectiveEastVendor = await Vendor.create({
      name: 'Hyderabad EastOnly Expert',
      email: 'eastonly@hyd.test',
      phone: '9000000002',
      password: 'Password@123',
      cityId: hydCityId,
      stateId: tsStateId,
      coverAllCityZones: false,
      coverageStatus: 'ACTIVE_CITY',
      zoneId: hydEastZoneId,
      workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      address: { coordinates: { lat: 17.4, lng: 78.52 } },
      isApproved: true,
      isActive: true,
      isOnline: true,
      verificationStatus: 'ACTIVATED',
    });

    backupWestVendor = await Vendor.create({
      name: 'Hyderabad West Backup Expert',
      email: 'westbackup@hyd.test',
      phone: '9000000003',
      password: 'Password@123',
      cityId: hydCityId,
      stateId: tsStateId,
      coverAllCityZones: true,
      coverageStatus: 'ACTIVE_CITY',
      zoneId: hydWestZoneId,
      workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      address: { coordinates: { lat: 17.4, lng: 78.3 } },
      isApproved: true,
      isActive: true,
      isOnline: true,
      verificationStatus: 'ACTIVATED',
    });

    blrVendor = await Vendor.create({
      name: 'Bengaluru Expert',
      email: 'blr@ka.test',
      phone: '9000000004',
      password: 'Password@123',
      cityId: blrCityId,
      stateId: kaStateId,
      coverAllCityZones: true,
      coverageStatus: 'ACTIVE_CITY',
      zoneId: blrZoneId,
      workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      address: { coordinates: { lat: 13.0, lng: 77.6 } },
      isApproved: true,
      isActive: true,
      isOnline: true,
      verificationStatus: 'ACTIVATED',
    });

    waitlistVendor = await Vendor.create({
      name: 'Nagpur Waitlisted Expert',
      email: 'nagpur.wait@mh.test',
      phone: '9000000005',
      password: 'Password@123',
      coverageStatus: 'WAITLISTED_CITY',
      requestedCity: 'Nagpur',
      state: 'Maharashtra',
      district: 'Nagpur',
      workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      isApproved: true,
      isActive: true,
      isOnline: true,
      verificationStatus: 'ACTIVATED',
    });

    cityWideService = await Service.create({
      vendor: cityWideVendor._id,
      name: 'Groundwater Survey',
      machineType: 'PQWT',
      category: 'Agriculture',
      price: 4000,
      isActive: true,
      status: 'APPROVED',
    });
    selectiveService = await Service.create({
      vendor: selectiveEastVendor._id,
      name: 'Groundwater Survey',
      machineType: 'Resistivity',
      category: 'Agriculture',
      price: 4200,
      isActive: true,
      status: 'APPROVED',
    });
    blrService = await Service.create({
      vendor: blrVendor._id,
      name: 'Groundwater Survey',
      machineType: 'ADMT',
      category: 'Agriculture',
      price: 4500,
      isActive: true,
      status: 'APPROVED',
    });

    cityWideVendor.services = [cityWideService._id];
    selectiveEastVendor.services = [selectiveService._id];
    blrVendor.services = [blrService._id];
    await Promise.all([cityWideVendor.save(), selectiveEastVendor.save(), blrVendor.save()]);
  });

  await step('3. Discovery (getNearbyVendors & getAvailableVendors) matches City-wide expert with zoneId:null and excludes Selective/Other/Waitlist', async () => {
    // Customer pins inside Hyd West (17.4, 78.3)
    const nearbyWest = await request(app)
      .get('/api/bookings/vendors/nearby?lat=17.4&lng=78.3&limit=20')
      .set(userAuth)
      .expect(200);

    assert.strictEqual(nearbyWest.body.data.serviceStatus, 'IN_SERVICE');
    assert.strictEqual(nearbyWest.body.data.zone._id, hydWestZoneId);

    const westIds = nearbyWest.body.data.vendors.map((v) => v._id.toString());
    assert.ok(westIds.includes(cityWideVendor._id.toString()), 'City-wide vendor (zoneId:null) MUST appear in Hyd West');
    assert.ok(westIds.includes(backupWestVendor._id.toString()), 'Hyd West vendor must appear in Hyd West');
    assert.ok(!westIds.includes(selectiveEastVendor._id.toString()), 'Selective Hyd-East-only vendor must NOT appear in Hyd West');
    assert.ok(!westIds.includes(blrVendor._id.toString()), 'Bengaluru vendor must NOT appear in Hyd West');
    assert.ok(!westIds.includes(waitlistVendor._id.toString()), 'Waitlisted vendor must NOT appear in Hyd West');

    // getAvailableVendors for cityWideService in Hyd West must return cityWideVendor
    const availRes = await request(app)
      .get(`/api/bookings/services/${cityWideService._id}/vendors?lat=17.4&lng=78.3`)
      .set(userAuth)
      .expect(200);
    assert.strictEqual(availRes.body.data.serviceStatus, 'IN_SERVICE');
    assert.ok(availRes.body.data.vendors.some((v) => v._id.toString() === cityWideVendor._id.toString()));
  });

  await step('4. Booking creation respects coverAllCityZones (true allows across city, false rejects out-of-subzone)', async () => {
    // City-wide expert in Hyd West -> 201
    const okWest = await request(app)
      .post('/api/bookings/create')
      .set(userAuth)
      .send({
        serviceId: cityWideService._id,
        vendorId: cityWideVendor._id,
        scheduledDate: futureDate,
        address: { street: 'Plot 1', city: 'Hyderabad', state: 'Telangana', pincode: '500032', coordinates: { lat: 17.4, lng: 78.3 } },
      });
    assert.strictEqual(okWest.status, 201);
    const createdWest = await Booking.findById(okWest.body.data.booking.id);
    assert.strictEqual(createdWest.zoneId.toString(), hydWestZoneId);

    // Selective East-only expert in Hyd West -> 400
    const rejectSelectiveWest = await request(app)
      .post('/api/bookings/create')
      .set(userAuth)
      .send({
        serviceId: selectiveService._id,
        vendorId: selectiveEastVendor._id,
        scheduledDate: futureDate,
        address: { street: 'Plot 2', city: 'Hyderabad', state: 'Telangana', pincode: '500032', coordinates: { lat: 17.4, lng: 78.3 } },
      });
    assert.strictEqual(rejectSelectiveWest.status, 400);

    // Selective East-only expert in Hyd East -> 201
    const okEast = await request(app)
      .post('/api/bookings/create')
      .set(userAuth)
      .send({
        serviceId: selectiveService._id,
        vendorId: selectiveEastVendor._id,
        scheduledDate: futureDate,
        address: { street: 'Plot 3', city: 'Hyderabad', state: 'Telangana', pincode: '500001', coordinates: { lat: 17.4, lng: 78.52 } },
      });
    assert.strictEqual(okEast.status, 201);

    // Waitlisted expert in Hyd East -> 400
    const rejectWaitlist = await request(app)
      .post('/api/bookings/create')
      .set(userAuth)
      .send({
        serviceId: cityWideService._id,
        vendorId: waitlistVendor._id,
        scheduledDate: futureDate,
        address: { street: 'Plot 4', city: 'Hyderabad', state: 'Telangana', pincode: '500001', coordinates: { lat: 17.4, lng: 78.52 } },
      });
    assert.strictEqual(rejectWaitlist.status, 400);
  });

  await step('5. Explicitly disabled City & State custom messages block even in Open Mode + neighborhood pin lookup', async () => {
    // Switch to Open Mode to prove explicitly disabled City/State STILL blocks
    await setSetting('STRICT_ZONE_ENFORCEMENT', false, 'Open Mode', '', 'boolean', 'general');

    await request(app)
      .patch(`/api/admin/cities/${hydCityId}/status`)
      .set(adminAuth)
      .send({ isActive: false, unavailableMessage: 'Hyderabad operations paused for rain' })
      .expect(200);

    // Neighborhood name "Banjara Hills" inside Hyd West coords still catches disabled Hyderabad!
    const detectDisabledCity = await request(app)
      .get('/api/zones/detect?lat=17.4&lng=78.3&city=Banjara+Hills&state=Telangana')
      .expect(200);
    assert.strictEqual(detectDisabledCity.body.data.status, 'OUT_OF_SERVICE');
    assert.strictEqual(detectDisabledCity.body.data.areaDisabled, true);
    assert.strictEqual(detectDisabledCity.body.data.disabledScope, 'CITY');
    assert.strictEqual(detectDisabledCity.body.data.unavailableMessage, 'Hyderabad operations paused for rain');

    const bookDisabledCity = await request(app)
      .post('/api/bookings/create')
      .set(userAuth)
      .send({
        serviceId: cityWideService._id,
        vendorId: cityWideVendor._id,
        scheduledDate: futureDate,
        address: { street: 'Road 12', city: 'Banjara Hills', state: 'Telangana', pincode: '500034', coordinates: { lat: 17.4, lng: 78.3 } },
      });
    assert.strictEqual(bookDisabledCity.status, 400);
    assert.strictEqual(bookDisabledCity.body.areaDisabled, true);
    assert.strictEqual(bookDisabledCity.body.message, 'Hyderabad operations paused for rain');

    // Bengaluru in Karnataka MUST still work normally while Hyderabad is paused
    const okBlr = await request(app)
      .post('/api/bookings/create')
      .set(userAuth)
      .send({
        serviceId: blrService._id,
        vendorId: blrVendor._id,
        scheduledDate: futureDate,
        address: { street: 'MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001', coordinates: { lat: 13.0, lng: 77.6 } },
      });
    assert.strictEqual(okBlr.status, 201);

    // Reactivate Hyderabad, then pause entire Telangana state
    await request(app).patch(`/api/admin/cities/${hydCityId}/status`).set(adminAuth).send({ isActive: true }).expect(200);
    await request(app)
      .patch(`/api/admin/states/${tsStateId}/status`)
      .set(adminAuth)
      .send({ isActive: false, unavailableMessage: 'Telangana seasonal maintenance pause' })
      .expect(200);

    const bookDisabledState = await request(app)
      .post('/api/bookings/create')
      .set(userAuth)
      .send({
        serviceId: cityWideService._id,
        vendorId: cityWideVendor._id,
        scheduledDate: futureDate,
        address: { street: 'Road 1', city: 'Hyderabad', state: 'Telangana', pincode: '500001', coordinates: { lat: 17.4, lng: 78.52 } },
      });
    assert.strictEqual(bookDisabledState.status, 400);
    assert.strictEqual(bookDisabledState.body.disabledScope, 'STATE');
    assert.strictEqual(bookDisabledState.body.message, 'Telangana seasonal maintenance pause');

    // Expert waitlist registration inside disabled state must ALSO reject with State message
    await Token.create({
      userId: 'disabled.state.exp@ts.test',
      userModel: 'Vendor',
      email: 'disabled.state.exp@ts.test',
      token: 'tok-ts-disabled',
      otp: '123456',
      type: TOKEN_TYPES.EMAIL_VERIFICATION,
      expiresAt: new Date(Date.now() + 3600000),
    });
    const expDisabledState = await request(app)
      .post('/api/vendors/auth/register')
      .send({
        name: 'Blocked TS Expert',
        email: 'disabled.state.exp@ts.test',
        phone: '9111112222',
        password: 'Password@123',
        experience: 3,
        otp: '123456',
        token: 'tok-ts-disabled',
        waitlistCity: true,
        requestedCity: 'Warangal',
        district: 'Warangal',
        state: 'Telangana',
        bankDetails: { accountHolderName: 'TS Exp', accountNumber: '12345678901', ifscCode: 'SBIN0001234', bankName: 'SBI' },
      });
    assert.strictEqual(expDisabledState.status, 400);
    assert.strictEqual(expDisabledState.body.areaDisabled, true);
    assert.strictEqual(expDisabledState.body.message, 'Telangana seasonal maintenance pause');

    // Restore Telangana & Strict Mode
    await request(app).patch(`/api/admin/states/${tsStateId}/status`).set(adminAuth).send({ isActive: true }).expect(200);
    await setSetting('STRICT_ZONE_ENFORCEMENT', true, 'Strict Mode', '', 'boolean', 'general');
  });

  await step('6. Strict mode unlisted area triggers Expansion Request + Expert Expansion Waitlist + Admin City Promotion', async () => {
    const unlistedDetect = await request(app)
      .get('/api/zones/detect?lat=21.1458&lng=79.0882&city=Nagpur&state=Maharashtra')
      .expect(200);
    assert.strictEqual(unlistedDetect.body.data.status, 'OUT_OF_SERVICE');
    assert.strictEqual(unlistedDetect.body.data.areaDisabled, false);
    assert.strictEqual(unlistedDetect.body.data.strictZoneEnforcement, true);
    assert.ok(unlistedDetect.body.data.activeStates.includes('Telangana'));
    assert.ok(unlistedDetect.body.data.activeStates.includes('Karnataka'));

    // Customer submits Expansion Request
    await request(app)
      .post('/api/contact')
      .send({
        name: 'Nagpur Farmer',
        mobile: '9888877777',
        email: 'nagpur.farmer@test.com',
        userType: 'Customer / User',
        inquiryCategory: 'EXPANSION_REQUEST',
        locationContext: { city: 'Nagpur', state: 'Maharashtra', address: 'Sitabuldi, Nagpur', lat: 21.1458, lng: 79.0882 },
        message: 'Looking for groundwater survey in Nagpur',
      })
      .expect(201);

    const adminInqRes = await request(app)
      .get('/api/admin/inquiries?inquiryCategory=EXPANSION_REQUEST')
      .set(adminAuth)
      .expect(200);
    assert.strictEqual(adminInqRes.body.data.length, 1);
    assert.strictEqual(adminInqRes.body.data[0].locationContext.city, 'Nagpur');

    // Expert registers on Expansion Waitlist for Nagpur, Maharashtra
    await Token.create({
      userId: 'new.waitlist@mh.test',
      userModel: 'Vendor',
      email: 'new.waitlist@mh.test',
      token: 'tok-mh-wait',
      otp: '123456',
      type: TOKEN_TYPES.EMAIL_VERIFICATION,
      expiresAt: new Date(Date.now() + 3600000),
    });
    const waitRegRes = await request(app)
      .post('/api/vendors/auth/register')
      .send({
        name: 'New MH Waitlist Expert',
        email: 'new.waitlist@mh.test',
        phone: '9222233333',
        password: 'Password@123',
        experience: 4,
        otp: '123456',
        token: 'tok-mh-wait',
        waitlistCity: true,
        requestedCity: 'Nagpur',
        district: 'Nagpur',
        state: 'Maharashtra',
        bankDetails: { accountHolderName: 'MH Exp', accountNumber: '12345678901', ifscCode: 'SBIN0001234', bankName: 'SBI' },
      });
    assert.strictEqual(waitRegRes.status, 201);
    const createdWaitVendor = await Vendor.findById(waitRegRes.body.data.vendor.id);
    assert.strictEqual(createdWaitVendor.coverageStatus, 'WAITLISTED_CITY');
    assert.strictEqual(createdWaitVendor.requestedCity, 'Nagpur');

    // Admin sees waitlisted tag on pending vendors list
    const pendRes = await request(app).get('/api/admin/vendors/pending').set(adminAuth).expect(200);
    const waitRow = pendRes.body.data.vendors.find((v) => v._id.toString() === createdWaitVendor._id.toString());
    assert.strictEqual(waitRow.coverageStatus, 'WAITLISTED_CITY');
    assert.strictEqual(waitRow.requestedCity, 'Nagpur');

    // Admin creates Maharashtra -> Nagpur and promotes waitlisted vendor
    const mhRes = await request(app).post('/api/admin/states').set(adminAuth).send({ name: 'Maharashtra', code: 'MH' }).expect(201);
    const ngpRes = await request(app).post('/api/admin/cities').set(adminAuth).send({ name: 'Nagpur', stateId: mhRes.body.data.state._id }).expect(201);
    await request(app)
      .patch(`/api/admin/vendors/${createdWaitVendor._id}/zones`)
      .set(adminAuth)
      .send({ cityId: ngpRes.body.data.city._id, coverAllCityZones: true })
      .expect(200);
    const promoted = await Vendor.findById(createdWaitVendor._id);
    assert.strictEqual(promoted.coverageStatus, 'ACTIVE_CITY');
    assert.strictEqual(promoted.requestedCity, null);
    assert.strictEqual(promoted.cityId.toString(), ngpRes.body.data.city._id);
  });

  await step('7. Replacement & Reschedule enforce City-first coverage and reject out-of-zone experts', async () => {
    const cancelledBooking = await Booking.create({
      user: user._id,
      vendor: backupWestVendor._id,
      service: cityWideService._id,
      zoneId: hydWestZoneId,
      zoneName: 'Hyd West Zone',
      status: BOOKING_STATUS.EXPERT_CANCELLED,
      vendorStatus: BOOKING_STATUS.EXPERT_CANCELLED,
      userStatus: BOOKING_STATUS.EXPERT_CANCELLED,
      scheduledDate: futureDate,
      address: { street: 'Plot 77', city: 'Hyderabad', state: 'Telangana', pincode: '500032', coordinates: { lat: 17.4, lng: 78.3 } },
      payment: { baseServiceFee: 4000, subtotal: 4720, gst: 720, totalAmount: 4720, advanceAmount: 1888, remainingAmount: 2832 },
      cancellationDetails: { cancelledBy: 'VENDOR', cancellingVendor: backupWestVendor._id },
    });

    const repListRes = await request(app)
      .get(`/api/bookings/${cancelledBooking._id}/available-replacements`)
      .set(userAuth)
      .expect(200);
    const repIds = repListRes.body.data.replacementVendors.map((v) => v._id.toString());
    assert.ok(repIds.includes(cityWideVendor._id.toString()), 'City-wide Hyd vendor MUST be offered as replacement in Hyd West');
    assert.ok(!repIds.includes(selectiveEastVendor._id.toString()), 'Selective Hyd-East expert must NOT be offered in Hyd West');
    assert.ok(!repIds.includes(blrVendor._id.toString()), 'Bengaluru expert must NOT be offered in Hyd West');
    assert.ok(!repIds.includes(waitlistVendor._id.toString()), 'Waitlisted expert must NOT be offered');

    // Attempt out-of-zone replacement to selectiveEastVendor -> 400
    await request(app)
      .post(`/api/bookings/${cancelledBooking._id}/reassign-replacement`)
      .set(userAuth)
      .send({ vendorId: selectiveEastVendor._id, scheduledDate: futureDate2 })
      .expect(400);

    // Valid replacement to cityWideVendor -> 200
    const reassignOk = await request(app)
      .post(`/api/bookings/${cancelledBooking._id}/reassign-replacement`)
      .set(userAuth)
      .send({ vendorId: cityWideVendor._id, scheduledDate: futureDate2 })
      .expect(200);
    assert.ok(reassignOk.body.success);

    // Reschedule expert listing & out-of-zone switch guard
    const reschedList = await request(app)
      .get(`/api/bookings/${cancelledBooking._id}/reschedule-experts?date=${encodeURIComponent(futureDate2)}`)
      .set(userAuth)
      .expect(200);
    const availReschedIds = reschedList.body.data.availableVendors.map((v) => v._id.toString());
    assert.ok(availReschedIds.includes(backupWestVendor._id.toString()), 'Eligible Hyd West expert listed');
    assert.ok(!availReschedIds.includes(selectiveEastVendor._id.toString()), 'Selective Hyd East expert excluded');
    assert.ok(!availReschedIds.includes(blrVendor._id.toString()), 'Bengaluru expert excluded');

    await request(app)
      .post(`/api/bookings/${cancelledBooking._id}/reschedule`)
      .set(userAuth)
      .send({ scheduledDate: futureDate2, newVendorId: blrVendor._id })
      .expect(400);

    await request(app)
      .post(`/api/bookings/${cancelledBooking._id}/reschedule`)
      .set(userAuth)
      .send({ scheduledDate: futureDate2, newVendorId: backupWestVendor._id })
      .expect(200);
  });

  await step('8. Vendor profile edit validates active parent State, clears stale zoneId, and promotes waitlisted experts', async () => {
    const State = require('../../models/State');
    const selectiveAuth = { Authorization: `Bearer ${generateAccessToken({ userId: selectiveEastVendor._id.toString(), role: 'VENDOR' })}` };
    const waitAuth = { Authorization: `Bearer ${generateAccessToken({ userId: waitlistVendor._id.toString(), role: 'VENDOR' })}` };

    // Disable parent state Karnataka while Bengaluru city doc remains active
    await State.findByIdAndUpdate(kaStateId, { isActive: false });
    const inactiveStateRes = await request(app)
      .put('/api/vendors/profile')
      .set(selectiveAuth)
      .send({ cityId: blrCityId, coverAllCityZones: true, zoneId: null })
      .expect(400);
    assert.ok(/state is currently inactive/i.test(inactiveStateRes.body.message));

    // Re-enable Karnataka and switch city with zoneId: null -> clears stale hydEastZoneId
    await State.findByIdAndUpdate(kaStateId, { isActive: true });
    await request(app)
      .put('/api/vendors/profile')
      .set(selectiveAuth)
      .send({ cityId: blrCityId, coverAllCityZones: true, zoneId: null })
      .expect(200);
    const switchedVendor = await Vendor.findById(selectiveEastVendor._id);
    assert.strictEqual(switchedVendor.cityId.toString(), blrCityId);
    assert.strictEqual(switchedVendor.zoneId, null);

    // Multi-zone selective city requires a primary zoneId
    await request(app)
      .put('/api/vendors/profile')
      .set(selectiveAuth)
      .send({ cityId: hydCityId, coverAllCityZones: false, zoneId: null })
      .expect(400);

    // Waitlisted expert picking an active city promotes coverageStatus to ACTIVE_CITY
    await request(app)
      .put('/api/vendors/profile')
      .set(waitAuth)
      .send({ cityId: hydCityId, coverAllCityZones: true, zoneId: null })
      .expect(200);
    const promotedWaitlisted = await Vendor.findById(waitlistVendor._id);
    assert.strictEqual(promotedWaitlisted.coverageStatus, 'ACTIVE_CITY');
    assert.strictEqual(promotedWaitlisted.cityId.toString(), hydCityId);
  });

  await mongoose.disconnect();
  await mongod.stop();

  console.log(`\nbookingZoneEdgeCases tests finished: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
})();
