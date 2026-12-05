/**
 * Expert service radius matching (zones switched off).
 * Uses mongodb-memory-server; the Google Routes API is stubbed.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key';
process.env.CITY_ZONE_MATCHING_ENABLED = 'false';
delete process.env.GOOGLE_MAPS_API_KEY;
delete process.env.GOOGLE_MAPS_ROUTES_API_KEY;

const assert = require('assert');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const razorpayServicePath = require.resolve('../../services/razorpayService');
require.cache[razorpayServicePath] = {
  id: razorpayServicePath,
  filename: razorpayServicePath,
  loaded: true,
  exports: { createOrder: async (amount) => ({ orderId: `order_${Date.now()}`, amount, currency: 'INR' }) }
};

const socketsPath = require.resolve('../../sockets');
require.cache[socketsPath] = {
  id: socketsPath,
  filename: socketsPath,
  loaded: true,
  exports: { getIO: () => ({ to: () => ({ emit: () => {} }), emit: () => {} }), initializeSocket: () => {} }
};

const User = require('../../models/User');
const Service = require('../../models/Service');
const Vendor = require('../../models/Vendor');
const Zone = require('../../models/Zone');
const City = require('../../models/City');
const State = require('../../models/State');
const { setSetting } = require('../../services/settingsService');
const { generateAccessToken } = require('../../utils/tokenService');
const radius = require('../../services/serviceRadiusService');
const road = require('../../services/roadDistanceService');

const SITE = { lat: 17.0, lng: 79.0 };
// 1 degree of latitude is about 111.2 km
const pointAt = (km) => ({ lat: SITE.lat + km / 111.195, lng: SITE.lng });

let passed = 0;
const step = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
};

const run = async () => {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());

  const makeVendor = (name, km, extra = {}) => Vendor.create({
    name,
    email: `${name.toLowerCase()}@jala.test`,
    phone: `9${Math.floor(Math.random() * 1e9)}`,
    isApproved: true,
    isActive: true,
    verificationStatus: 'APPROVED',
    address: km === null ? {} : { coordinates: pointAt(km) },
    ...extra
  });

  const near = await makeVendor('Near', 50, { serviceRadius: '50 km' }); // old value below default
  const mid = await makeVendor('Mid', 150, { coverageStatus: 'WAITLISTED_CITY' });
  const farDefault = await makeVendor('Fardefault', 230);
  const farRaised = await makeVendor('Farraised', 231, { serviceRadius: '250 km' });
  await makeVendor('Nopin', null);

  const user = await User.create({ name: 'Customer', email: 'c@jala.test', phone: '9000000001', password: 'secret123', isActive: true });
  const token = generateAccessToken({ userId: user._id, role: 'USER' });

  const app = express();
  app.use(express.json());
  app.use('/api/users/bookings', require('../../routes/booking-routes/userBooking.routes'));
  app.use('/api', require('../../routes/geography.routes'));

  const nearby = async (query = {}) => {
    const res = await request(app)
      .get('/api/users/bookings/vendors/nearby')
      .set('Authorization', `Bearer ${token}`)
      .query({ lat: SITE.lat, lng: SITE.lng, ...query });
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    return res.body.data.vendors;
  };

  await step('radius is the admin default or the larger value the expert chose, capped at 500', async () => {
    assert.strictEqual(radius.getEffectiveRadiusKm({ serviceRadius: '50 km' }, 200), 200);
    assert.strictEqual(radius.getEffectiveRadiusKm({ serviceRadius: 'Entire State' }, 200), 200);
    assert.strictEqual(radius.getEffectiveRadiusKm({ serviceRadius: '300 km' }, 200), 300);
    assert.strictEqual(radius.getEffectiveRadiusKm({ serviceRadius: '900 km' }, 200), 500);
    assert.strictEqual(radius.normalizeServiceRadius('100 km', 200), null);
    assert.strictEqual(radius.normalizeServiceRadius('200 km', 200), null);
    assert.strictEqual(radius.normalizeServiceRadius('300 km', 200), '300 km');
  });

  await step('listing shows only experts whose radius covers the user, nearest first', async () => {
    const vendors = await nearby();
    assert.deepStrictEqual(vendors.map((v) => v.name), ['Near', 'Mid', 'Farraised']);
  });

  await step('active city zones and a stale zoneId do not restrict anything', async () => {
    const state = await State.create({ name: 'Telangana', isActive: true });
    await City.create({ name: 'Hyderabad', stateId: state._id, isActive: true });
    const zone = await Zone.create({
      name: 'Elsewhere',
      coordinates: [{ lat: 10, lng: 70 }, { lat: 10, lng: 70.1 }, { lat: 10.1, lng: 70.1 }]
    });
    await setSetting('STRICT_ZONE_ENFORCEMENT', true, 'Strict', '', 'boolean', 'general');
    assert.strictEqual((await nearby({ zoneId: String(zone._id) })).length, 3);
    const cities = await request(app).get('/api/cities/active');
    assert.deepStrictEqual(cities.body.data.cities, []);
  });

  await step('raising the admin default widens everyone below it', async () => {
    await setSetting('DEFAULT_SERVICE_RADIUS_KM', 240, 'Radius', '', 'number', 'pricing');
    assert.strictEqual((await nearby()).length, 4);
    await setSetting('DEFAULT_SERVICE_RADIUS_KM', 200, 'Radius', '', 'number', 'pricing');
  });

  const charges = (vendor) => request(app)
    .post('/api/users/bookings/calculate-charges')
    .set('Authorization', `Bearer ${token}`)
    .send({ vendorId: String(vendor._id), userLat: SITE.lat, userLng: SITE.lng });

  await step('price calculation rejects an out-of-range expert and one with no pin', async () => {
    const out = await charges(farDefault);
    assert.strictEqual(out.status, 400);
    assert.match(out.body.message, /beyond their 200 km service radius/);
    const nopin = await charges(await Vendor.findOne({ name: 'Nopin' }));
    assert.strictEqual(nopin.status, 400);
    const ok = await charges(farRaised);
    assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
    assert.strictEqual(ok.body.data.distanceSource, 'ESTIMATE');
  });

  await step('booking creation rejects an out-of-range expert', async () => {
    const service = await Service.create({
      name: 'Groundwater Survey', description: 'Survey', price: 3500, duration: 60,
      machineType: 'ADMT', category: 'Survey', vendor: farDefault._id, status: 'APPROVED'
    });
    const res = await request(app)
      .post('/api/users/bookings/create')
      .set('Authorization', `Bearer ${token}`)
      .send({
        serviceId: String(service._id),
        vendorId: String(farDefault._id),
        scheduledDate: new Date(Date.now() + 5 * 864e5).toISOString(),
        scheduledTime: '10:00 AM',
        address: { street: 'Field', city: 'Nalgonda', state: 'Telangana', pincode: '508001', coordinates: SITE }
      });
    assert.strictEqual(res.status, 400, JSON.stringify(res.body));
    assert.match(res.body.message, /service radius/);
  });

  await step('road distance decides range and price when the Routes API answers', async () => {
    const originalPost = axios.post;
    process.env.GOOGLE_MAPS_API_KEY = 'test-key';
    road.clearRoadDistanceCache();
    // Road is 1.4x the straight line
    axios.post = async (url, body) => ({
      data: body.origins.map((o, originIndex) => ({
        originIndex,
        condition: 'ROUTE_EXISTS',
        distanceMeters: Math.round(Math.abs(o.waypoint.location.latLng.latitude - SITE.lat) * 111195 * 1.4)
      }))
    });
    try {
      // Near 70 km, Mid 210 km (now out), Farraised 323 km (now out)
      assert.deepStrictEqual((await nearby()).map((v) => v.name), ['Near']);
      const res = await charges(near);
      assert.strictEqual(res.body.data.distanceSource, 'ROAD');
      assert.ok(Math.abs(res.body.data.distance - 70) < 1, String(res.body.data.distance));
      assert.strictEqual((await charges(mid)).status, 400);
    } finally {
      axios.post = originalPost;
      delete process.env.GOOGLE_MAPS_API_KEY;
      road.clearRoadDistanceCache();
    }
  });

  await step('a failing Routes API falls back to straight-line distance', async () => {
    const originalPost = axios.post;
    process.env.GOOGLE_MAPS_API_KEY = 'test-key';
    axios.post = async () => { throw new Error('quota exceeded'); };
    try {
      assert.strictEqual((await nearby()).length, 3);
      // The API recovers, but the booking must still use the quoted figure
      const quoted = await charges(mid);
      axios.post = async () => ({ data: [{ originIndex: 0, condition: 'ROUTE_EXISTS', distanceMeters: 400000 }] });
      const again = await charges(mid);
      assert.strictEqual(again.body.data.distance, quoted.body.data.distance);
      assert.strictEqual(again.body.data.distanceSource, 'ESTIMATE');
    } finally {
      axios.post = originalPost;
      delete process.env.GOOGLE_MAPS_API_KEY;
      road.clearRoadDistanceCache();
    }
  });

  const profileApp = express();
  profileApp.use(express.json());
  profileApp.use('/api/vendors', require('../../routes/vendor-routes/profile.routes'));

  const mover = await makeVendor('Mover', 20, { state: 'Telangana', district: 'Nalgonda', serviceRadius: '300 km' });
  const moverToken = generateAccessToken({ userId: mover._id, role: 'VENDOR' });
  const saveProfile = (body) => request(profileApp)
    .put('/api/vendors/profile')
    .set('Authorization', `Bearer ${moverToken}`)
    .send(body);
  const resend = (district, state = 'Telangana') => ({
    district, state, address: { district, state, coordinates: pointAt(20) }
  });

  await step('a city in the database never makes the address step incomplete', async () => {
    const res = await request(profileApp).get('/api/vendors/profile').set('Authorization', `Bearer ${moverToken}`);
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    assert.ok(!JSON.stringify(res.body).includes('Operating City'), 'still asks for a city');
  });

  await step('radius at or below the default is stored as "follow the default"', async () => {
    assert.strictEqual((await saveProfile({ serviceRadius: '50 km' })).status, 200);
    assert.strictEqual((await Vendor.findById(mover._id)).serviceRadius, null);
    await saveProfile({ serviceRadius: '350 km' });
    assert.strictEqual((await Vendor.findById(mover._id)).serviceRadius, '350 km');
  });

  await step('changing district drops the old pin and locates the new district', async () => {
    const geocoder = require('../../services/geocodingService');
    const originalGet = axios.get;
    process.env.GOOGLE_MAPS_API_KEY = 'test-key';
    axios.get = async () => ({ data: { status: 'OK', results: [{ geometry: { location: pointAt(300) }, formattedAddress: 'Warangal', address_components: [] }] } });
    try {
      const res = await saveProfile(resend('Warangal'));
      assert.strictEqual(res.status, 200, JSON.stringify(res.body));
      const saved = await Vendor.findById(mover._id);
      assert.ok(Math.abs(saved.address.coordinates.lat - pointAt(300).lat) < 1e-6, 'old pin kept');
      assert.ok(geocoder);
    } finally {
      axios.get = originalGet;
      delete process.env.GOOGLE_MAPS_API_KEY;
    }
  });

  await step('a move that cannot be located is rejected, not saved with the old point', async () => {
    const before = await Vendor.findById(mover._id);
    const point = before.address.coordinates;
    const res = await saveProfile({
      district: 'Khammam', state: 'Telangana',
      address: { district: 'Khammam', state: 'Telangana', coordinates: { lat: point.lat, lng: point.lng } }
    });
    assert.strictEqual(res.status, 400, JSON.stringify(res.body));
    assert.strictEqual((await Vendor.findById(mover._id)).district, 'Warangal');
  });

  const Booking = require('../../models/Booking');
  const makeService = (vendor) => Service.create({
    name: 'Radius Survey', description: 'Survey', price: 3500, duration: 60,
    machineType: 'ADMT', category: 'Survey', vendor: vendor._id, status: 'APPROVED'
  });
  const makeBooking = async (fields) => Booking.create({
    user: user._id,
    vendor: farRaised._id,
    service: (await Service.findOne({ vendor: farRaised._id })) || (await makeService(farRaised)),
    scheduledDate: new Date(Date.now() + 5 * 864e5),
    address: { street: 'Field', city: 'Nalgonda', state: 'Telangana', pincode: '508001', coordinates: SITE },
    payment: { baseServiceFee: 3500, subtotal: 4130, gst: 630, totalAmount: 4130, advanceAmount: 1652, remainingAmount: 2478 },
    ...fields
  });
  const asUser = (method, url) => request(app)[method](url).set('Authorization', `Bearer ${token}`);
  const names = (list) => list.map((v) => v.name);

  await step('replacement list and selection respect the radius', async () => {
    const booking = await makeBooking({
      status: 'EXPERT_CANCELLED', vendorStatus: 'EXPERT_CANCELLED', userStatus: 'EXPERT_CANCELLED',
      cancellationDetails: { cancelledBy: 'VENDOR', cancellingVendor: farRaised._id }
    });
    const list = await asUser('get', `/api/users/bookings/${booking._id}/available-replacements`);
    assert.strictEqual(list.status, 200, JSON.stringify(list.body));
    const found = names(list.body.data.replacementVendors);
    assert.ok(found.includes('Near') && found.includes('Mid'), String(found));
    assert.ok(!found.includes('Fardefault') && !found.includes('Nopin'), String(found));
    const pick = await asUser('post', `/api/users/bookings/${booking._id}/reassign-replacement`)
      .send({ vendorId: String(farDefault._id), scheduledDate: new Date(Date.now() + 6 * 864e5).toISOString() });
    assert.strictEqual(pick.status, 400, JSON.stringify(pick.body));
    assert.match(pick.body.message, /service radius/);
  });

  await step('reschedule list and expert switch respect the radius', async () => {
    const booking = await makeBooking({ status: 'ASSIGNED', vendorStatus: 'ASSIGNED', userStatus: 'ASSIGNED' });
    const date = new Date(Date.now() + 8 * 864e5);
    while (date.getDay() === 0) date.setDate(date.getDate() + 1);
    const list = await asUser('get', `/api/users/bookings/${booking._id}/reschedule-experts?date=${date.toISOString()}`);
    assert.strictEqual(list.status, 200, JSON.stringify(list.body));
    const found = names(list.body.data.availableVendors);
    assert.ok(found.includes('Near') && !found.includes('Fardefault'), String(found));
    const swap = await asUser('post', `/api/users/bookings/${booking._id}/reschedule`)
      .send({ scheduledDate: date.toISOString(), newVendorId: String(farDefault._id) });
    assert.strictEqual(swap.status, 400, JSON.stringify(swap.body));
    assert.match(swap.body.message, /service radius/);
  });

  await step('auto-reassignment picks the nearest expert in range and reprices travel', async () => {
    await Service.deleteMany({});
    for (const vendor of [farRaised, mid, near, farDefault]) await makeService(vendor);
    const booking = await makeBooking({ status: 'ASSIGNED', rejectedVendors: [farRaised._id] });
    const { autoReassignBooking } = require('../../services/bookingReassignmentService');
    await autoReassignBooking(booking._id, 'Not available');
    const saved = await Booking.findById(booking._id);
    assert.strictEqual(String(saved.vendor), String(near._id));
    assert.ok(Math.abs(saved.payment.distance - 50) < 1, String(saved.payment.distance));
    assert.strictEqual(saved.payment.travelCharges, 1200);
    assert.strictEqual(saved.payment.distanceSource, 'ESTIMATE');
  });

  await step('auto-reassignment uses the admin advance percentage', async () => {
    await setSetting('ADVANCE_PAYMENT_PERCENTAGE', 30, 'Advance', '', 'number', 'pricing');
    const booking = await makeBooking({ status: 'ASSIGNED', rejectedVendors: [farRaised._id] });
    const { autoReassignBooking } = require('../../services/bookingReassignmentService');
    await autoReassignBooking(booking._id, 'Not available');
    const saved = await Booking.findById(booking._id);
    const expected = parseFloat((saved.payment.totalAmount * 0.3).toFixed(2));
    assert.strictEqual(saved.payment.advanceAmount, expected);
  });

  const WalletTransaction = require('../../models/WalletTransaction');
  const { reverseTravelAllowance } = require('../../services/walletService');
  const { getTravelSlab } = require('../../utils/distanceCalculator');
  const travelHeld = async (vendor, booking) => (await WalletTransaction.find({
    vendor: vendor._id, booking: booking._id, type: { $in: ['TRAVEL_CHARGES', 'TRAVEL_CHARGES_REVERSAL'] }, status: 'SUCCESS'
  })).reduce((sum, tx) => sum + tx.amount, 0);

  await step('a farther replacement expert is paid their own travel; the customer pays no extra', async () => {
    const booking = await makeBooking({
      vendor: near._id,
      status: 'EXPERT_CANCELLED', vendorStatus: 'CANCELLED', userStatus: 'EXPERT_CANCELLED',
      cancellationDetails: { cancelledBy: 'VENDOR', cancellingVendor: near._id },
      rejectedVendors: [near._id],
      payment: {
        baseServiceFee: 3500, gst: 630, subtotal: 4130, travelCharges: 1200, distance: 50,
        totalAmount: 5330, advanceAmount: 2132, remainingAmount: 3198, advancePaid: true
      }
    });
    const pick = await asUser('post', `/api/users/bookings/${booking._id}/reassign-replacement`)
      .send({ vendorId: String(mid._id), scheduledDate: new Date(Date.now() + 6 * 864e5).toISOString() });
    assert.strictEqual(pick.status, 200, JSON.stringify(pick.body));

    const saved = await Booking.findById(booking._id);
    const midSlab = getTravelSlab(150);
    assert.ok(midSlab.charge > 1200, `slab for 150 km should cost more than 50 km: ${midSlab.charge}`);
    assert.strictEqual(saved.payment.totalAmount, 5330, 'customer total must not change');
    assert.strictEqual(saved.payment.travelCharges, 1200, 'customer travel charge must not change');
    assert.ok(Math.abs(saved.payment.replacementTravel.distance - 150) < 1);
    assert.strictEqual(saved.payment.replacementTravel.allowance, midSlab.charge);
    assert.strictEqual(saved.payment.replacementTravel.platformCover, midSlab.charge - 1200);
    assert.strictEqual(await travelHeld(mid, booking), midSlab.charge, 'new expert is paid their own travel');

    // If this expert drops out too, exactly what they were paid comes back, once
    const first = await reverseTravelAllowance(mid._id, booking._id, 'test');
    assert.strictEqual(first.amount, midSlab.charge);
    const again = await reverseTravelAllowance(mid._id, booking._id, 'test');
    assert.strictEqual(again.amount, 0);
    assert.strictEqual(await travelHeld(mid, booking), 0);
  });

  await step('an expert who was never paid travel is not charged when they cancel', async () => {
    const booking = await makeBooking({ vendor: farDefault._id, payment: { baseServiceFee: 3500, gst: 630, subtotal: 4130, travelCharges: 1200, totalAmount: 5330, advanceAmount: 2132, remainingAmount: 3198 } });
    const result = await reverseTravelAllowance(farDefault._id, booking._id, 'test');
    assert.strictEqual(result.amount, 0);
    assert.strictEqual(await WalletTransaction.countDocuments({ vendor: farDefault._id, booking: booking._id }), 0);
  });

  await step('admin can list experts with no map location', async () => {
    const Admin = require('../../models/Admin');
    const admin = await Admin.create({ name: 'Ops', email: 'ops@jala.test', password: 'secret123', role: 'SUPER_ADMIN', isActive: true });
    const adminToken = generateAccessToken({ userId: admin._id, role: 'SUPER_ADMIN' });
    const adminApp = express();
    adminApp.use(express.json());
    adminApp.use('/api/admin', require('../../routes/admin-routes/vendorApproval.routes'));
    const res = await request(adminApp).get('/api/admin/vendors')
      .set('Authorization', `Bearer ${adminToken}`)
      .query({ missingLocation: 'true', limit: 50 });
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    assert.deepStrictEqual(res.body.data.vendors.map((v) => v.name), ['Nopin']);
  });

  await step('customers can book only in listed States, decided by the map pin', async () => {
    // Telangana is the only listed State from here on
    assert.ok((await nearby({ state: 'Telangana' })).length > 0);
    const kerala = await request(app).get('/api/users/bookings/vendors/nearby')
      .set('Authorization', `Bearer ${token}`).query({ lat: SITE.lat, lng: SITE.lng, state: 'Kerala' });
    assert.strictEqual(kerala.body.data.areaDisabled, true);
    assert.match(kerala.body.data.unavailableMessage, /not available in Kerala/);

    // The pin is in Karnataka even though the app says Telangana
    const { clearStateCache } = require('../../services/serviceAreaService');
    const originalGet = axios.get;
    process.env.GOOGLE_MAPS_API_KEY = 'test-key';
    axios.get = async () => ({ data: { status: 'OK', results: [{ formatted_address: 'x', address_components: [
      { long_name: 'Karnataka', types: ['administrative_area_level_1', 'political'] }
    ] }] } });
    try {
      assert.strictEqual((await nearby({ state: 'Telangana' })).length, 0);
      const quote = await charges(near);
      assert.strictEqual(quote.status, 400);
      assert.match(quote.body.message, /Karnataka/);
    } finally {
      axios.get = originalGet;
      delete process.env.GOOGLE_MAPS_API_KEY;
      clearStateCache();
    }
  });

  await step('a "no expert nearby" request reaches admin with its location', async () => {
    const ContactInquiry = require('../../models/ContactInquiry');
    const inquiryApp = express();
    inquiryApp.use(express.json());
    inquiryApp.use('/api/contact', require('../../routes/contact.routes').publicRouter);
    const res = await request(inquiryApp).post('/api/contact').send({
      name: 'Customer', mobile: '9000000001', email: 'c@jala.test', userType: 'Customer / User',
      inquiryCategory: 'NO_EXPERT_NEARBY', message: 'No expert in range',
      locationContext: { state: 'Telangana', lat: SITE.lat, lng: SITE.lng }
    });
    assert.ok([200, 201].includes(res.status), JSON.stringify(res.body));
    const saved = await ContactInquiry.findOne({ inquiryCategory: 'NO_EXPERT_NEARBY' });
    assert.ok(saved && saved.locationContext.lat === SITE.lat);
  });

  // Admin arranges an expert for a customer that no radius reaches
  const FAR = pointAt(-300); // Near is 350 km away, beyond its 200 km radius
  const ContactInquiry = require('../../models/ContactInquiry');
  const Notification = require('../../models/Notification');
  const contactRoutes = require('../../routes/contact.routes');
  const inquiryApp = express();
  inquiryApp.use(express.json());
  inquiryApp.use('/api/contact', contactRoutes.publicRouter);
  inquiryApp.use('/api/admin/inquiries', contactRoutes.adminRouter);
  const Admin = require('../../models/Admin');
  const opsAdmin = await Admin.create({ name: 'Leads', email: 'leads@jala.test', password: 'secret123', role: 'SUPER_ADMIN', isActive: true });
  const asAdmin = (method, url) => request(inquiryApp)[method](url)
    .set('Authorization', `Bearer ${generateAccessToken({ userId: opsAdmin._id, role: 'SUPER_ADMIN' })}`);
  const nearbyAt = (point, userToken = token) => request(app).get('/api/users/bookings/vendors/nearby')
    .set('Authorization', `Bearer ${userToken}`).query({ ...point, state: 'Telangana' });
  const otherUser = await User.create({ name: 'Other', email: 'o@jala.test', phone: '9000000002', password: 'secret123', isActive: true });
  const otherToken = generateAccessToken({ userId: otherUser._id, role: 'USER' });
  let farRequest;

  await step('a logged-in customer\'s request is linked to their account', async () => {
    assert.strictEqual((await nearbyAt(FAR)).body.data.vendors.length, 0);
    const res = await request(inquiryApp).post('/api/contact')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Customer', mobile: '9000000001', email: 'c@jala.test', userType: 'Customer / User',
        inquiryCategory: 'NO_EXPERT_NEARBY', message: 'No expert in range',
        locationContext: { city: 'Far Village', state: 'Telangana', ...FAR }
      });
    assert.strictEqual(res.status, 201, JSON.stringify(res.body));
    farRequest = await ContactInquiry.findOne({ 'locationContext.city': 'Far Village' });
    assert.strictEqual(String(farRequest.user), String(user._id));
  });

  await step('admin sees the nearest experts by road, even beyond their radius', async () => {
    const res = await asAdmin('get', `/api/admin/inquiries/${farRequest._id}/nearest-experts`);
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    const experts = res.body.data.experts;
    assert.ok(experts.length > 0 && experts.length <= 5);
    assert.strictEqual(experts[0].name, 'Near');
    assert.ok(Math.abs(experts[0].distanceKm - 350) < 2, String(experts[0].distanceKm));
    assert.strictEqual(experts[0].inRange, false);
    assert.ok(!experts.some((e) => e.name === 'Nopin'));
    const sorted = experts.map((e) => e.distanceKm);
    assert.deepStrictEqual(sorted, [...sorted].sort((a, b) => a - b));
  });

  await step('an offered expert is shown and bookable only for that customer near that spot', async () => {
    const offer = await asAdmin('post', `/api/admin/inquiries/${farRequest._id}/offer`).send({ vendorId: String(near._id) });
    assert.strictEqual(offer.status, 200, JSON.stringify(offer.body));
    assert.strictEqual(offer.body.data.expertOffer.status, 'OFFERED');
    assert.strictEqual(offer.body.data.status, 'CONTACTED');
    const note = await Notification.findOne({ recipient: user._id, type: 'EXPERT_ARRANGED' });
    assert.ok(note && note.actionUrl === `/user/vendor-profile/${near._id}`, 'customer is notified with a link');
    const expertNote = await Notification.findOne({ recipient: near._id, type: 'CUSTOMER_ARRANGED' });
    assert.ok(expertNote, 'expert is told they were offered');
    assert.match(expertNote.message, /near Far Village \(350 km by road\)/);
    assert.ok(!expertNote.message.includes('9000000001'), 'customer phone is not shared before booking');

    const mine = (await nearbyAt(FAR)).body.data.vendors;
    assert.deepStrictEqual(mine.map((v) => v.name), ['Near']);
    assert.strictEqual(mine[0].arrangedByAdmin, true);
    assert.ok(Math.abs(mine[0].distance - 350) < 2);
    assert.strictEqual((await nearbyAt(FAR, otherToken)).body.data.vendors.length, 0, 'other customers do not see it');
    assert.strictEqual((await nearbyAt(pointAt(-320))).body.data.vendors.length, 0, 'not for a site 20 km away');

    const quote = await request(app).post('/api/users/bookings/calculate-charges')
      .set('Authorization', `Bearer ${token}`)
      .send({ vendorId: String(near._id), userLat: FAR.lat, userLng: FAR.lng });
    assert.strictEqual(quote.status, 200, JSON.stringify(quote.body));
    const otherQuote = await request(app).post('/api/users/bookings/calculate-charges')
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ vendorId: String(near._id), userLat: FAR.lat, userLng: FAR.lng });
    assert.strictEqual(otherQuote.status, 400);

    const service = await Service.findOne({ vendor: near._id });
    const booked = await request(app).post('/api/users/bookings/create')
      .set('Authorization', `Bearer ${token}`)
      .send({
        serviceId: String(service._id),
        vendorId: String(near._id),
        scheduledDate: new Date(Date.now() + 5 * 864e5).toISOString(),
        scheduledTime: '10:00 AM',
        address: { street: 'Field', city: 'Far Village', state: 'Telangana', pincode: '508001', coordinates: FAR }
      });
    assert.strictEqual(booked.status, 201, JSON.stringify(booked.body));
    const bookingId = booked.body.data.booking.id;
    const savedBooking = await Booking.findById(bookingId);
    assert.ok(Math.abs(savedBooking.payment.distance - 350) < 2, 'travel is charged by the real distance');

    // An unpaid booking leaves the request open; the advance payment marks it served
    assert.strictEqual((await ContactInquiry.findById(farRequest._id)).expertOffer.status, 'OFFERED');
    const { markOfferBooked } = require('../../services/expertOfferService');
    await markOfferBooked(savedBooking);
    const served = await ContactInquiry.findById(farRequest._id);
    assert.strictEqual(served.expertOffer.status, 'BOOKED');
    assert.strictEqual(String(served.expertOffer.booking), String(savedBooking._id));
    assert.strictEqual(served.status, 'RESOLVED');
  });

  await step('a withdrawn or expired offer stops working', async () => {
    // A booked offer can be withdrawn too
    const withdrawn = await asAdmin('delete', `/api/admin/inquiries/${farRequest._id}/offer`);
    assert.strictEqual(withdrawn.status, 200, JSON.stringify(withdrawn.body));
    assert.ok(await Notification.findOne({ recipient: near._id, type: 'EXPERT_OFFER_WITHDRAWN' }), 'expert is told it was withdrawn');
    assert.strictEqual((await nearbyAt(FAR)).body.data.vendors.length, 0);

    await ContactInquiry.updateOne({ _id: farRequest._id }, {
      'expertOffer.status': 'OFFERED', 'expertOffer.expiresAt': new Date(Date.now() - 1000)
    });
    assert.strictEqual((await nearbyAt(FAR)).body.data.vendors.length, 0);
  });

  await step('offer validity and site distance follow the admin settings', async () => {
    await setSetting('ARRANGED_EXPERT_OFFER_DAYS', 3, 'Offer days', '', 'number', 'pricing');
    await setSetting('ARRANGED_EXPERT_SITE_TOLERANCE_KM', 25, 'Site distance', '', 'number', 'pricing');
    try {
      const offer = await asAdmin('post', `/api/admin/inquiries/${farRequest._id}/offer`).send({ vendorId: String(near._id) });
      assert.strictEqual(offer.status, 200, JSON.stringify(offer.body));
      const days = (new Date(offer.body.data.expertOffer.expiresAt) - Date.now()) / 864e5;
      assert.ok(days > 2.9 && days <= 3, `offer should last 3 days, got ${days}`);
      const note = await Notification.findOne({ recipient: user._id, type: 'EXPERT_ARRANGED' }).sort({ createdAt: -1 });
      assert.match(note.message, /Book within 3 days/);

      // Offering a different expert tells the first one their offer is withdrawn
      await Notification.deleteMany({ type: 'EXPERT_OFFER_WITHDRAWN' });
      const swap = await asAdmin('post', `/api/admin/inquiries/${farRequest._id}/offer`).send({ vendorId: String(mid._id) });
      assert.strictEqual(swap.status, 200, JSON.stringify(swap.body));
      assert.ok(await Notification.findOne({ recipient: near._id, type: 'EXPERT_OFFER_WITHDRAWN' }));
      assert.ok(await Notification.findOne({ recipient: mid._id, type: 'CUSTOMER_ARRANGED' }));
      await asAdmin('post', `/api/admin/inquiries/${farRequest._id}/offer`).send({ vendorId: String(near._id) });

      // A site 20 km from the pin now counts, one 30 km away does not
      assert.deepStrictEqual((await nearbyAt(pointAt(-320))).body.data.vendors.map((v) => v.name), ['Near']);
      assert.strictEqual((await nearbyAt(pointAt(-330))).body.data.vendors.length, 0);
    } finally {
      await setSetting('ARRANGED_EXPERT_OFFER_DAYS', 7, 'Offer days', '', 'number', 'pricing');
      await setSetting('ARRANGED_EXPERT_SITE_TOLERANCE_KM', 5, 'Site distance', '', 'number', 'pricing');
      await asAdmin('delete', `/api/admin/inquiries/${farRequest._id}/offer`);
    }
  });

  await step('arranged experts stay in the list even when the limit is full of closer experts', async () => {
    await asAdmin('post', `/api/admin/inquiries/${farRequest._id}/offer`).send({ vendorId: String(near._id) });
    const limited = await request(app).get('/api/users/bookings/vendors/nearby')
      .set('Authorization', `Bearer ${token}`).query({ ...FAR, state: 'Telangana', limit: 1 });
    assert.deepStrictEqual(limited.body.data.vendors.map((v) => v.name), ['Near']);
    await asAdmin('delete', `/api/admin/inquiries/${farRequest._id}/offer`);
  });

  await step('no experts are listed without a location', async () => {
    const res = await request(app).get('/api/users/bookings/vendors/nearby')
      .set('Authorization', `Bearer ${token}`).query({ limit: 50 });
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    assert.strictEqual(res.body.data.vendors.length, 0);
  });

  await step('a bad expert id is a clear 400, not a server error', async () => {
    const res = await asAdmin('post', `/api/admin/inquiries/${farRequest._id}/offer`).send({ vendorId: 'abc' });
    assert.strictEqual(res.status, 400);
    const bad = await asAdmin('get', '/api/admin/inquiries/not-an-id/nearest-experts');
    assert.strictEqual(bad.status, 404);
  });

  await step('an expert put back on a booking after a reversal is paid travel again', async () => {
    const { creditTravelAllowance, reverseTravelAllowance, getTravelHeld } = require('../../services/walletService');
    const booking = await makeBooking({
      vendor: mid._id,
      payment: { baseServiceFee: 3500, gst: 630, subtotal: 4130, travelCharges: 1200, totalAmount: 5330, advanceAmount: 2132, remainingAmount: 3198, advancePaid: true }
    });
    assert.strictEqual((await creditTravelAllowance(mid._id, booking)).amount, 1200);
    assert.strictEqual((await creditTravelAllowance(mid._id, booking)).amount, 0, 'never paid twice');
    await reverseTravelAllowance(mid._id, booking._id, 'moved away');
    assert.strictEqual(await getTravelHeld(mid._id, booking._id), 0);
    assert.strictEqual((await creditTravelAllowance(mid._id, booking)).amount, 1200, 'paid again when back');
    assert.strictEqual(await getTravelHeld(mid._id, booking._id), 1200);
  });

  await step('admin cannot offer to a customer with no account', async () => {
    const stranger = await ContactInquiry.create({
      name: 'Walk-in', mobile: '9111111111', email: 'walkin@jala.test', inquiryCategory: 'NO_EXPERT_NEARBY',
      message: 'Call me', locationContext: { ...FAR }
    });
    const res = await asAdmin('post', `/api/admin/inquiries/${stranger._id}/offer`).send({ vendorId: String(near._id) });
    assert.strictEqual(res.status, 400);
    assert.match(res.body.message, /no active account/);
  });

  await step('a paused State still blocks listing', async () => {
    await State.updateOne({ name: 'Telangana' }, { isActive: false });
    assert.strictEqual((await nearby({ state: 'Telangana' })).length, 0);
  });

  await step('an expert already in a paused State can still save their profile', async () => {
    const saved = await Vendor.findById(mover._id);
    const { lat, lng } = saved.address.coordinates;
    const res = await saveProfile({
      aboutExpert: 'Updated bio', district: 'Warangal', state: 'Telangana',
      address: { district: 'Warangal', state: 'Telangana', coordinates: { lat, lng } }
    });
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  });

  console.log(`serviceRadius tests finished: ${passed} passed`);
  await mongoose.disconnect();
  await mongo.stop();
};

run().then(() => process.exit(0)).catch((err) => {
  console.error('✗ FAILED:', err);
  process.exit(1);
});
