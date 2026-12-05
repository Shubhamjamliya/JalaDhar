/**
 * End-to-End Integration Test for the Range-Wise Booking Flow.
 * Exercises real Express routes, auth/role middleware, controllers, and Mongoose
 * models against MongoMemoryReplSet (real transactions). Only external HTTP
 * providers (Razorpay orders/fetch, Google Routes/Geocoding, Cloudinary, Email/SMS)
 * are stubbed; Razorpay HMAC signature verification runs for real.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key';
process.env.CITY_ZONE_MATCHING_ENABLED = 'false';
process.env.RAZORPAY_KEY_ID = 'rzp_test_e2e_key';
process.env.RAZORPAY_KEY_SECRET = 'test_rzp_e2e_secret';
process.env.GOOGLE_MAPS_API_KEY = 'test-google-key';
delete process.env.GOOGLE_MAPS_ROUTES_API_KEY;

const assert = require('assert');
const crypto = require('crypto');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

// Stub external side-effect services before loading routes/controllers
const razorpayServicePath = require.resolve('../../services/razorpayService');
const realRazorpay = require(razorpayServicePath);
require.cache[razorpayServicePath] = {
  id: razorpayServicePath,
  filename: razorpayServicePath,
  loaded: true,
  exports: {
    ...realRazorpay,
    createOrder: async (amount, currency = 'INR', options = {}) => ({
      success: true,
      orderId: `order_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      amount: Math.round(amount * 100),
      currency,
      receipt: options.receipt || 'rcpt_test',
      status: 'created'
    }),
    getPaymentDetails: async (paymentId) => ({ id: paymentId, status: 'captured' })
  }
};

const socketsPath = require.resolve('../../sockets');
const mockRoom = { emit: () => {} };
mockRoom.to = () => mockRoom;
require.cache[socketsPath] = {
  id: socketsPath,
  filename: socketsPath,
  loaded: true,
  exports: {
    getIO: () => ({ to: () => mockRoom, emit: () => {} }),
    initializeSocket: () => {}
  }
};

const cloudinaryPath = require.resolve('../../services/cloudinaryService');
require.cache[cloudinaryPath] = {
  id: cloudinaryPath,
  filename: cloudinaryPath,
  loaded: true,
  exports: {
    uploadToCloudinary: async (_buf, folder) => ({
      secure_url: `https://cdn.test/${folder}/file-${Date.now()}.pdf`,
      public_id: `pub_${Date.now()}`
    }),
    deleteFromCloudinary: async () => ({ result: 'ok' })
  }
};

const emailPath = require.resolve('../../services/emailService');
require.cache[emailPath] = {
  id: emailPath,
  filename: emailPath,
  loaded: true,
  exports: {
    sendBookingConfirmationEmail: async () => {},
    sendBookingStatusUpdateEmail: async () => {},
    sendPaymentConfirmationEmail: async () => {},
    sendContactInquiryAdminEmail: async () => {},
    sendExpertWelcomeEmail: async () => {}
  }
};

const User = require('../../models/User');
const Admin = require('../../models/Admin');
const Vendor = require('../../models/Vendor');
const Service = require('../../models/Service');
const Booking = require('../../models/Booking');
const State = require('../../models/State');
const City = require('../../models/City');
const Zone = require('../../models/Zone');
const ContactInquiry = require('../../models/ContactInquiry');
const WalletTransaction = require('../../models/WalletTransaction');
const { setSetting } = require('../../services/settingsService');
const { generateAccessToken } = require('../../utils/tokenService');
const { getTravelSlab } = require('../../utils/distanceCalculator');
const { clearRoadDistanceCache } = require('../../services/roadDistanceService');
const { clearStateCache } = require('../../services/serviceAreaService');
const { autoReassignBooking } = require('../../services/bookingReassignmentService');

const SITE = { lat: 17.385, lng: 78.4867 }; // Hyderabad-ish base point
// 1 deg latitude ~ 111.195 km
const pointAt = (km) => ({ lat: SITE.lat + km / 111.195, lng: SITE.lng });

const signRazorpay = (orderId, paymentId) =>
  crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

const nextWeekdayDate = (daysAhead = 5) => {
  const d = new Date(Date.now() + daysAhead * 864e5);
  while (d.getDay() === 0) d.setDate(d.getDate() + 1); // avoid Sunday just in case
  return d;
};

let passed = 0;
const step = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
};

const run = async () => {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());

  // Mock Google Geocoding + Routes API (road = 1.25x straight-line distance)
  const originalAxiosGet = axios.get;
  const originalAxiosPost = axios.post;

  axios.get = async (url, config = {}) => {
    if (String(url).includes('geocode')) {
      const parsed = new URL(String(url));
      const latlng = parsed.searchParams.get('latlng') || '';
      const lat = parseFloat(latlng.split(',')[0]);
      // Points far south (< 15.0) simulate Karnataka; others simulate Telangana
      const stateName = !isNaN(lat) && lat < 15.0 ? 'Karnataka' : 'Telangana';
      return {
        data: {
          status: 'OK',
          results: [{
            formatted_address: `${stateName} Survey Land`,
            address_components: [
              { long_name: stateName, types: ['administrative_area_level_1', 'political'] },
              { long_name: 'Nalgonda', types: ['administrative_area_level_2', 'political'] }
            ]
          }]
        }
      };
    }
    return originalAxiosGet(url, config);
  };

  axios.post = async (url, body, config) => {
    if (String(url).includes('computeRouteMatrix')) {
      const dest = body.destinations[0].waypoint.location.latLng;
      return {
        data: body.origins.map((o, originIndex) => {
          const orig = o.waypoint.location.latLng;
          const straightKm = Math.abs(orig.latitude - dest.latitude) * 111.195;
          return {
            originIndex,
            condition: 'ROUTE_EXISTS',
            distanceMeters: Math.round(straightKm * 1.25 * 1000) // road is 1.25x straight line
          };
        })
      };
    }
    return originalAxiosPost(url, body, config);
  };

  try {
    // Configure platform settings
    await setSetting('DEFAULT_SERVICE_RADIUS_KM', 200, 'Default Radius', '', 'number', 'pricing');
    await setSetting('GST_PERCENTAGE', 18, 'GST', '', 'number', 'pricing');
    await setSetting('ADVANCE_PAYMENT_PERCENTAGE', 40, 'Advance %', '', 'number', 'pricing');
    await setSetting('REMAINING_PAYMENT_PERCENTAGE', 60, 'Remaining %', '', 'number', 'pricing');
    await setSetting('PLATFORM_FEE_PERCENTAGE', 15, 'Platform Fee %', '', 'number', 'pricing');
    await setSetting('REQUIRE_ADMIN_REPORT_APPROVAL_FOR_PAYOUT', true, 'Require Admin Approval', '', 'boolean', 'pricing');
    await setSetting('ALLOW_NEW_BOOKINGS', true, 'Allow Bookings', '', 'boolean', 'general');
    await setSetting('ALLOW_CUSTOMER_RESCHEDULE', true, 'Allow Reschedule', '', 'boolean', 'policy');
    await setSetting('MAX_FREE_RESCHEDULES', 2, 'Max Reschedules', '', 'number', 'policy');
    await setSetting('RESCHEDULE_NOTICE_HOURS', 24, 'Notice Hours', '', 'number', 'policy');
    await setSetting('RESCHEDULE_WINDOW_DAYS', 30, 'Window Days', '', 'number', 'policy');

    // Seed geography: Telangana active, plus an unrelated City & Zone that must NOT restrict anything
    const telangana = await State.create({ name: 'Telangana', code: 'TG', isActive: true });
    await City.create({ name: 'Hyderabad', stateId: telangana._id, isActive: true });
    await Zone.create({
      name: 'Restricted Polygon Elsewhere',
      coordinates: [{ lat: 10, lng: 70 }, { lat: 10, lng: 70.1 }, { lat: 10.1, lng: 70.1 }]
    });

    // Seed Users & Admin
    const customer = await User.create({
      name: 'Ramesh Farmer',
      email: 'ramesh@jala.test',
      phone: '9876543210',
      password: 'Password@123',
      isActive: true
    });
    const admin = await Admin.create({
      name: 'Ops Super',
      email: 'ops@jala.test',
      password: 'Password@123',
      role: 'SUPER_ADMIN',
      isActive: true
    });

    const userToken = generateAccessToken({ userId: customer._id, role: 'USER' });
    const adminToken = generateAccessToken({ userId: admin._id, role: 'SUPER_ADMIN' });

    // Seed Experts at different road distances from SITE (remember road = 1.25x straight-line):
    // Near: straight 40 km -> road 50 km (in 200 km default)
    // Mid:  straight 120 km -> road 150 km (in 200 km default)
    // FarOut: straight 180 km -> road 225 km (OUT of 200 km default, even though straight < 200)
    // FarRaised: straight 200 km -> road 250 km (IN because serviceRadius = '300 km')
    // NoPin: no coordinates
    const makeExpert = async (name, straightKm, extra = {}) => {
      const v = await Vendor.create({
        name,
        email: `${name.toLowerCase()}@expert.test`,
        phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`,
        password: 'Password@123',
        isActive: true,
        isApproved: true,
        isOnline: true,
        verificationStatus: 'APPROVED',
        workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
        servicePrice: 3500,
        address: straightKm === null ? {} : { coordinates: pointAt(straightKm), state: 'Telangana', district: 'Nalgonda' },
        ...extra
      });
      const svc = await Service.create({
        name: 'Groundwater Survey',
        category: 'Groundwater Survey',
        description: '3D ADMT Groundwater Survey',
        price: 3500,
        duration: 90,
        machineType: 'ADMT',
        vendor: v._id,
        status: 'APPROVED',
        isActive: true
      });
      v.services = [svc._id];
      await v.save();
      return {
        vendor: v,
        service: svc,
        token: generateAccessToken({ userId: v._id, role: 'VENDOR' })
      };
    };

    const near = await makeExpert('NearExpert', 40); // road 50 km
    const mid = await makeExpert('MidExpert', 120); // road 150 km
    const farOut = await makeExpert('FarOutExpert', 180); // road 225 km (beyond 200 km)
    const farRaised = await makeExpert('FarRaisedExpert', 200, { serviceRadius: '300 km' }); // road 250 km
    const noPin = await makeExpert('NoPinExpert', null);

    // Mount real Express app mirroring server.js routes
    const app = express();
    app.use(express.json());
    app.use('/api/bookings', require('../../routes/booking-routes/userBooking.routes'));
    app.use('/api/vendors/bookings', require('../../routes/booking-routes/vendorBooking.routes'));
    app.use('/api/admin', require('../../routes/booking-routes/adminBooking.routes'));
    app.use('/api/payments', require('../../routes/payment-routes/payment.routes'));
    app.use('/api/zones', require('../../routes/zone.routes'));
    app.use('/api', require('../../routes/geography.routes'));
    const contactRoutes = require('../../routes/contact.routes');
    app.use('/api/contact', contactRoutes.publicRouter);
    app.use('/api/admin/inquiries', contactRoutes.adminRouter);

    const asUser = (method, url) => request(app)[method](url).set('Authorization', `Bearer ${userToken}`);
    const asVendor = (token, method, url) => request(app)[method](url).set('Authorization', `Bearer ${token}`);
    const asAdmin = (method, url) => request(app)[method](url).set('Authorization', `Bearer ${adminToken}`);

    const walletNet = async (vendorId, bookingId = null) => {
      const filter = { vendor: vendorId, status: 'SUCCESS' };
      if (bookingId) filter.booking = bookingId;
      const txs = await WalletTransaction.find(filter).lean();
      return parseFloat(txs.reduce((sum, tx) => sum + tx.amount, 0).toFixed(2));
    };

    // 1. Area & Zone detection
    await step('1. Location serviceability: active State passes regardless of city/polygon zones; unlisted State blocked by pin', async () => {
      const ok = await request(app).get('/api/zones/detect').query({ lat: SITE.lat, lng: SITE.lng, state: 'Telangana' });
      assert.strictEqual(ok.status, 200);
      assert.strictEqual(ok.body.data.status, 'IN_SERVICE');
      assert.strictEqual(ok.body.data.areaDisabled, false);
      assert.strictEqual(ok.body.data.strictZoneEnforcement, false);

      // Pin in Karnataka (< 15.0) even if client claims Telangana -> blocked!
      const kaPoint = { lat: 14.5, lng: 77.5 };
      const blocked = await request(app).get('/api/zones/detect').query({ lat: kaPoint.lat, lng: kaPoint.lng, state: 'Telangana' });
      assert.strictEqual(blocked.status, 200);
      assert.strictEqual(blocked.body.data.status, 'OUT_OF_SERVICE');
      assert.strictEqual(blocked.body.data.areaDisabled, true);
      assert.match(blocked.body.data.unavailableMessage, /Karnataka/);

      // Cities endpoint returns empty list in radius mode
      const citiesRes = await request(app).get('/api/cities/active');
      assert.strictEqual(citiesRes.status, 200);
      assert.deepStrictEqual(citiesRes.body.data.cities, []);
    });

    // 2. Expert discovery (/vendors/nearby, /services/:serviceId/vendors, /vendors/:vendorId)
    await step('2. Expert discovery filters by road-distance radius, sorts nearest first, and excludes out-of-range & unpinned', async () => {
      const nearbyRes = await asUser('get', '/api/bookings/vendors/nearby').query({ lat: SITE.lat, lng: SITE.lng, state: 'Telangana' });
      assert.strictEqual(nearbyRes.status, 200, JSON.stringify(nearbyRes.body));
      const names = nearbyRes.body.data.vendors.map((v) => v.name);
      assert.deepStrictEqual(names, ['NearExpert', 'MidExpert', 'FarRaisedExpert']);
      assert.ok(Math.abs(nearbyRes.body.data.vendors[0].distance - 50) < 0.5);
      assert.ok(Math.abs(nearbyRes.body.data.vendors[1].distance - 150) < 0.5);
      assert.ok(Math.abs(nearbyRes.body.data.vendors[2].distance - 250) < 0.5);

      // getAvailableVendors (/services/:serviceId/vendors) also applies radius matching
      const availNear = await asUser('get', `/api/bookings/services/${near.service._id}/vendors`).query({ lat: SITE.lat, lng: SITE.lng, state: 'Telangana' });
      assert.strictEqual(availNear.status, 200);
      assert.deepStrictEqual(availNear.body.data.vendors.map((v) => v.name), ['NearExpert']);

      const availOut = await asUser('get', `/api/bookings/services/${farOut.service._id}/vendors`).query({ lat: SITE.lat, lng: SITE.lng, state: 'Telangana' });
      assert.strictEqual(availOut.status, 200);
      assert.deepStrictEqual(availOut.body.data.vendors, []);

      // getVendorProfile computes road distance
      const profileRes = await asUser('get', `/api/bookings/vendors/${mid.vendor._id}`).query({ lat: SITE.lat, lng: SITE.lng });
      assert.strictEqual(profileRes.status, 200);
      assert.ok(Math.abs(profileRes.body.data.vendor.distance - 150) < 0.5);
    });

    // 3. Full End-to-End Booking Lifecycle (Quote -> Create -> Advance Pay -> Accept -> En-Route -> OTPs -> Report -> Remaining Pay)
    let lifecycleBookingId;
    const visitDate = nextWeekdayDate(5).toISOString().split('T')[0];

    await step('3. Quote & Create Booking enforce range & compute road-distance travel charges', async () => {
      // Out-of-range expert rejected at quote and create
      const badQuote = await asUser('post', '/api/bookings/calculate-charges').send({
        serviceId: String(farOut.service._id),
        vendorId: String(farOut.vendor._id),
        userLat: SITE.lat,
        userLng: SITE.lng,
        state: 'Telangana'
      });
      assert.strictEqual(badQuote.status, 400);
      assert.strictEqual(badQuote.body.serviceStatus, 'OUT_OF_SERVICE');

      const badCreate = await asUser('post', '/api/bookings/create').send({
        serviceId: String(farOut.service._id),
        vendorId: String(farOut.vendor._id),
        scheduledDate: visitDate,
        scheduledTime: 'TBD',
        address: { street: 'Plot 12', city: 'Nalgonda', state: 'Telangana', pincode: '508001', coordinates: SITE }
      });
      assert.strictEqual(badCreate.status, 400);

      // Unpinned expert rejected
      const noPinQuote = await asUser('post', '/api/bookings/calculate-charges').send({
        serviceId: String(noPin.service._id),
        vendorId: String(noPin.vendor._id),
        userLat: SITE.lat,
        userLng: SITE.lng,
        state: 'Telangana'
      });
      assert.strictEqual(noPinQuote.status, 400);

      // Valid in-range quote (NearExpert: road distance ~50 km)
      const quote = await asUser('post', '/api/bookings/calculate-charges').send({
        serviceId: String(near.service._id),
        vendorId: String(near.vendor._id),
        userLat: SITE.lat,
        userLng: SITE.lng,
        state: 'Telangana'
      });
      assert.strictEqual(quote.status, 200, JSON.stringify(quote.body));
      const q = quote.body.data;
      assert.strictEqual(q.distanceSource, 'ROAD');
      assert.ok(Math.abs(q.distance - 50) < 0.5);
      const expectedSlab = getTravelSlab(q.distance);
      assert.strictEqual(q.travelCharges, expectedSlab.charge);
      assert.strictEqual(q.baseServiceFee, 3500);
      assert.strictEqual(q.gst, 630);
      assert.strictEqual(q.subtotal, 4130);
      assert.strictEqual(q.totalAmount, 4130 + expectedSlab.charge);
      assert.strictEqual(q.advanceAmount, parseFloat((q.totalAmount * 0.4).toFixed(2)));

      // Create booking
      const created = await asUser('post', '/api/bookings/create').send({
        serviceId: String(near.service._id),
        vendorId: String(near.vendor._id),
        scheduledDate: visitDate,
        scheduledTime: 'TBD',
        address: { street: 'Survey Plot 42', city: 'Nalgonda', state: 'Telangana', pincode: '508001', coordinates: SITE },
        purpose: 'Agriculture',
        surveyCategory: 'Agriculture',
        purposeExtent: '2.5',
        areaUnit: 'Acres'
      });
      assert.strictEqual(created.status, 201, JSON.stringify(created.body));
      lifecycleBookingId = created.body.data.booking.id;
      const saved = await Booking.findById(lifecycleBookingId);
      assert.strictEqual(saved.status, 'AWAITING_ADVANCE');
      assert.strictEqual(saved.payment.distanceSource, 'ROAD');
      assert.strictEqual(saved.payment.travelCharges, expectedSlab.charge);
      assert.strictEqual(saved.payment.totalAmount, q.totalAmount);
      assert.strictEqual(await walletNet(near.vendor._id, lifecycleBookingId), 0, 'no travel credited before advance & accept');
    });

    await step('4. Advance payment verification transitions to ASSIGNED without premature travel credit', async () => {
      const booking = await Booking.findById(lifecycleBookingId);
      const orderId = booking.payment.advanceRazorpayOrderId;
      const payId = `pay_adv_${Date.now()}`;
      const sig = signRazorpay(orderId, payId);

      const res = await asUser('post', '/api/payments/verify-advance').send({
        bookingId: lifecycleBookingId,
        razorpayOrderId: orderId,
        razorpayPaymentId: payId,
        razorpaySignature: sig
      });
      assert.strictEqual(res.status, 200, JSON.stringify(res.body));
      const updated = await Booking.findById(lifecycleBookingId);
      assert.strictEqual(updated.status, 'ASSIGNED');
      assert.strictEqual(updated.payment.advancePaid, true);
      assert.strictEqual(await walletNet(near.vendor._id, lifecycleBookingId), 0);
    });

    await step('5. Expert accepts booking -> OTPs stripped & road-distance travel allowance credited to wallet', async () => {
      const acceptRes = await asVendor(near.token, 'patch', `/api/vendors/bookings/${lifecycleBookingId}/accept`)
        .send({ scheduledDate: visitDate, scheduledTime: '10:30 AM' });
      assert.strictEqual(acceptRes.status, 200, JSON.stringify(acceptRes.body));
      assert.strictEqual(acceptRes.body.data.booking.status, 'ACCEPTED');
      assert.strictEqual(acceptRes.body.data.booking.otp?.startSurvey?.code, undefined, 'OTP must be stripped from vendor');

      const booking = await Booking.findById(lifecycleBookingId);
      assert.strictEqual(await walletNet(near.vendor._id, lifecycleBookingId), booking.payment.travelCharges);
    });

    await step('6. En-route, Start OTP, End OTP, Report Upload, and Remaining Payment complete the survey lifecycle', async () => {
      const enRoute = await asVendor(near.token, 'patch', `/api/vendors/bookings/${lifecycleBookingId}/en-route`).send({});
      assert.strictEqual(enRoute.status, 200, JSON.stringify(enRoute.body));

      // Fetch real OTPs from DB (customer sees them in user booking details)
      let booking = await Booking.findById(lifecycleBookingId);
      const startOtpRes = await asVendor(near.token, 'post', `/api/vendors/bookings/${lifecycleBookingId}/verify-start-otp`)
        .send({ otp: booking.otp.startSurvey.code });
      assert.strictEqual(startOtpRes.status, 200, JSON.stringify(startOtpRes.body));

      booking = await Booking.findById(lifecycleBookingId);
      assert.strictEqual(booking.status, 'VISITED');
      const siteVisitCredit = booking.payment.vendorWalletPayments.siteVisitPayment.amount;
      assert.ok(siteVisitCredit > 0);
      assert.strictEqual(
        await walletNet(near.vendor._id, lifecycleBookingId),
        parseFloat((booking.payment.travelCharges + siteVisitCredit).toFixed(2))
      );

      const endOtpRes = await asVendor(near.token, 'post', `/api/vendors/bookings/${lifecycleBookingId}/verify-end-otp`)
        .send({ otp: booking.otp.endSurvey.code });
      assert.strictEqual(endOtpRes.status, 200, JSON.stringify(endOtpRes.body));

      const reportPayload = JSON.stringify({
        waterFound: true,
        confidenceLevel: 'High',
        drillingRecommendation: 'Proceed Immediately',
        surveyRecommendations: { pointsInvestigated: 2, recommendedBoreDepth: 350, recommendedCasingDepth: 40, expectedYield: 2.5 }
      });
      const uploadRes = await asVendor(near.token, 'post', `/api/vendors/bookings/${lifecycleBookingId}/visit-report`)
        .field('reportData', reportPayload);
      assert.strictEqual(uploadRes.status, 200, JSON.stringify(uploadRes.body));

      // Admin approves report -> credits 2nd installment (50%)
      const approveRes = await asAdmin('patch', `/api/admin/bookings/${lifecycleBookingId}/approve-report`).send({});
      assert.strictEqual(approveRes.status, 200, JSON.stringify(approveRes.body));

      // Customer initiates & verifies remaining 60% payment
      const initRem = await asUser('post', `/api/bookings/${lifecycleBookingId}/remaining-payment`).send({});
      assert.strictEqual(initRem.status, 200, JSON.stringify(initRem.body));
      const remOrderId = initRem.body.data.razorpayOrderId;
      const remPayId = `pay_rem_${Date.now()}`;
      const remSig = signRazorpay(remOrderId, remPayId);

      const verifyRem = await asUser('post', '/api/payments/verify-remaining').send({
        bookingId: lifecycleBookingId,
        razorpayOrderId: remOrderId,
        razorpayPaymentId: remPayId,
        razorpaySignature: remSig
      });
      assert.strictEqual(verifyRem.status, 200, JSON.stringify(verifyRem.body));

      const finalBooking = await Booking.findById(lifecycleBookingId);
      assert.strictEqual(finalBooking.payment.remainingPaid, true);
      assert.strictEqual(finalBooking.status, 'PAYMENT_SUCCESS');
      const expectedTotalWallet = parseFloat((
        finalBooking.payment.travelCharges +
        finalBooking.payment.vendorWalletPayments.siteVisitPayment.amount +
        finalBooking.payment.vendorWalletPayments.reportUploadPayment.amount
      ).toFixed(2));
      assert.strictEqual(await walletNet(near.vendor._id, lifecycleBookingId), expectedTotalWallet);
    });

    // 4. Reschedule + Expert Switch (verifying our fix!)
    await step('7. Reschedule with expert switch reverses old expert travel & pays new expert their own road-distance travel', async () => {
      const bRes = await asUser('post', '/api/bookings/create').send({
        serviceId: String(near.service._id),
        vendorId: String(near.vendor._id),
        scheduledDate: visitDate,
        scheduledTime: 'TBD',
        address: { street: 'Plot R1', city: 'Nalgonda', state: 'Telangana', pincode: '508001', coordinates: SITE }
      });
      assert.strictEqual(bRes.status, 201);
      const bId = bRes.body.data.booking.id;
      const bDoc = await Booking.findById(bId);
      const payId = `pay_resch_${Date.now()}`;
      const adv = await asUser('post', '/api/payments/verify-advance').send({
        bookingId: bId,
        razorpayOrderId: bDoc.payment.advanceRazorpayOrderId,
        razorpayPaymentId: payId,
        razorpaySignature: signRazorpay(bDoc.payment.advanceRazorpayOrderId, payId)
      });
      assert.strictEqual(adv.status, 200);

      // NearExpert accepts -> receives 50 km travel allowance
      const acc = await asVendor(near.token, 'patch', `/api/vendors/bookings/${bId}/accept`).send({});
      assert.strictEqual(acc.status, 200);
      const paidNear = (await Booking.findById(bId)).payment.travelCharges;
      assert.strictEqual(await walletNet(near.vendor._id, bId), paidNear);

      const newDate = nextWeekdayDate(8).toISOString().split('T')[0];

      // Reschedule experts list excludes out-of-range expert
      const listRes = await asUser('get', `/api/bookings/${bId}/reschedule-experts`).query({ date: newDate });
      assert.strictEqual(listRes.status, 200);
      const availNames = listRes.body.data.availableVendors.map((v) => v.name);
      assert.ok(availNames.includes('MidExpert') && !availNames.includes('FarOutExpert'));

      // Switching to out-of-range expert is rejected
      const badSwap = await asUser('post', `/api/bookings/${bId}/reschedule`).send({
        scheduledDate: newDate,
        newVendorId: String(farOut.vendor._id),
        reason: 'Want another expert'
      });
      assert.strictEqual(badSwap.status, 400);
      assert.match(badSwap.body.message, /service radius/);

      // Switching to MidExpert (150 km road distance) reverses NearExpert and prices MidExpert's travel
      const swap = await asUser('post', `/api/bookings/${bId}/reschedule`).send({
        scheduledDate: newDate,
        newVendorId: String(mid.vendor._id),
        reason: 'Switching date and expert'
      });
      assert.strictEqual(swap.status, 200, JSON.stringify(swap.body));
      assert.strictEqual(await walletNet(near.vendor._id, bId), 0, 'previous expert travel allowance must be reversed');

      const afterSwap = await Booking.findById(bId);
      const midSlab = getTravelSlab(150);
      assert.strictEqual(afterSwap.payment.travelCharges, paidNear, 'customer travel charge unchanged');
      assert.strictEqual(afterSwap.payment.replacementTravel.allowance, midSlab.charge);
      assert.strictEqual(afterSwap.payment.replacementTravel.distanceSource, 'ROAD');
      assert.strictEqual(afterSwap.payment.replacementTravel.platformCover, Math.max(0, midSlab.charge - paidNear));
      assert.strictEqual(await walletNet(mid.vendor._id, bId), 0, 'new expert not credited until accepting');

      // MidExpert accepts -> receives MidExpert's own 150 km road-distance allowance!
      const midAccept = await asVendor(mid.token, 'patch', `/api/vendors/bookings/${bId}/accept`).send({});
      assert.strictEqual(midAccept.status, 200, JSON.stringify(midAccept.body));
      assert.strictEqual(await walletNet(mid.vendor._id, bId), midSlab.charge);
    });

    // 5. Expert Cancellation -> Customer Replacement Flow
    await step('8. Expert cancellation reverses travel; customer replacement keeps customer price & credits new expert own road travel', async () => {
      const bRes = await asUser('post', '/api/bookings/create').send({
        serviceId: String(near.service._id),
        vendorId: String(near.vendor._id),
        scheduledDate: visitDate,
        scheduledTime: 'TBD',
        address: { street: 'Plot C1', city: 'Nalgonda', state: 'Telangana', pincode: '508001', coordinates: SITE }
      });
      const bId = bRes.body.data.booking.id;
      const orderId = bRes.body.data.booking.payment?.advanceRazorpayOrderId || (await Booking.findById(bId)).payment.advanceRazorpayOrderId;
      const payId = `pay_cancel_${Date.now()}`;
      await asUser('post', '/api/payments/verify-advance').send({
        bookingId: bId, razorpayOrderId: orderId, razorpayPaymentId: payId, razorpaySignature: signRazorpay(orderId, payId)
      });
      await asVendor(near.token, 'patch', `/api/vendors/bookings/${bId}/accept`).send({});
      const paidNear = (await Booking.findById(bId)).payment.travelCharges;
      assert.strictEqual(await walletNet(near.vendor._id, bId), paidNear);

      // Expert cancels
      const cancelRes = await asVendor(near.token, 'patch', `/api/vendors/bookings/${bId}/cancel`).send({ cancellationReason: 'Vehicle breakdown on highway' });
      assert.strictEqual(cancelRes.status, 200, JSON.stringify(cancelRes.body));
      assert.strictEqual(await walletNet(near.vendor._id, bId), 0, 'cancelling expert travel reversed');

      // Replacement list
      const repList = await asUser('get', `/api/bookings/${bId}/available-replacements`);
      assert.strictEqual(repList.status, 200);
      const repNames = repList.body.data.replacementVendors.map((v) => v.name);
      assert.ok(repNames.includes('MidExpert') && !repNames.includes('FarOutExpert'));

      // Reassign to MidExpert
      const repDate = nextWeekdayDate(7).toISOString().split('T')[0];
      const repPick = await asUser('post', `/api/bookings/${bId}/reassign-replacement`).send({
        vendorId: String(mid.vendor._id),
        scheduledDate: repDate
      });
      assert.strictEqual(repPick.status, 200, JSON.stringify(repPick.body));
      const midSlab = getTravelSlab(150);
      const repSaved = await Booking.findById(bId);
      assert.strictEqual(repSaved.payment.travelCharges, paidNear);
      assert.strictEqual(repSaved.payment.replacementTravel.allowance, midSlab.charge);
      assert.strictEqual(await walletNet(mid.vendor._id, bId), midSlab.charge);
    });

    // 6. Auto-reassignment picks nearest online expert in range
    await step('9. Auto-reassignment picks nearest online expert in range and reprices travel', async () => {
      const bDoc = await Booking.create({
        user: customer._id,
        vendor: farRaised.vendor._id,
        service: farRaised.service._id,
        scheduledDate: nextWeekdayDate(6),
        address: { street: 'Plot A1', city: 'Nalgonda', state: 'Telangana', pincode: '508001', coordinates: SITE },
        status: 'ASSIGNED',
        rejectedVendors: [farRaised.vendor._id],
        payment: {
          baseServiceFee: 3500, gst: 630, subtotal: 4130, travelCharges: 5000, distance: 250,
          totalAmount: 9130, advanceAmount: 3652, remainingAmount: 5478, advancePaid: true
        }
      });
      const result = await autoReassignBooking(bDoc._id, 'Expert unavailable');
      assert.strictEqual(result.success, true, JSON.stringify(result));
      const updated = await Booking.findById(bDoc._id);
      assert.strictEqual(String(updated.vendor), String(near.vendor._id));
      assert.strictEqual(updated.payment.distanceSource, 'ROAD');
      assert.ok(Math.abs(updated.payment.distance - 50) < 0.5);
      assert.strictEqual(updated.payment.travelCharges, getTravelSlab(50).charge);
      assert.strictEqual(updated.payment.replacementTravel?.allowance ?? null, null);
    });

    // 7. No Expert Nearby -> Admin Arranges Expert -> Customer Books -> Pays Advance -> Expert Accepts
    await step('10. "No Expert Nearby" arranged-expert flow works end-to-end through booking, payment & acceptance', async () => {
      // Far site where road distance to ALL experts exceeds their radius:
      // pointAt(-260) -> NearExpert at +40 => 300 km straight => 375 km road (beyond NearExpert's 200 km)
      // FarRaisedExpert at +200 => 460 km straight => 575 km road (beyond FarRaisedExpert's 300 km)
      const FAR = pointAt(-260);
      const noneNearby = await asUser('get', '/api/bookings/vendors/nearby').query({ ...FAR, state: 'Telangana' });
      assert.strictEqual(noneNearby.body.data.vendors.length, 0);

      // Logged-in customer submits NO_EXPERT_NEARBY request
      const inqRes = await asUser('post', '/api/contact').send({
        name: customer.name,
        mobile: customer.phone,
        email: customer.email,
        userType: 'Customer / User',
        inquiryCategory: 'NO_EXPERT_NEARBY',
        locationContext: { city: 'Remote Plot', state: 'Telangana', ...FAR },
        message: 'Need survey at remote land'
      });
      assert.strictEqual(inqRes.status, 201, JSON.stringify(inqRes.body));
      const inquiryId = inqRes.body.data.id;

      // Admin checks nearest experts & offers NearExpert
      const nearestRes = await asAdmin('get', `/api/admin/inquiries/${inquiryId}/nearest-experts`);
      assert.strictEqual(nearestRes.status, 200);
      assert.strictEqual(nearestRes.body.data.experts[0].name, 'NearExpert');
      assert.strictEqual(nearestRes.body.data.experts[0].inRange, false);

      const offerRes = await asAdmin('post', `/api/admin/inquiries/${inquiryId}/offer`).send({
        vendorId: String(near.vendor._id)
      });
      assert.strictEqual(offerRes.status, 200, JSON.stringify(offerRes.body));

      // Customer now sees NearExpert with arrangedByAdmin: true in BOTH /vendors/nearby and /services/:id/vendors
      const nowNearby = await asUser('get', '/api/bookings/vendors/nearby').query({ ...FAR, state: 'Telangana' });
      assert.strictEqual(nowNearby.body.data.vendors.length, 1);
      assert.strictEqual(nowNearby.body.data.vendors[0].name, 'NearExpert');
      assert.strictEqual(nowNearby.body.data.vendors[0].arrangedByAdmin, true);

      const nowByService = await asUser('get', `/api/bookings/services/${near.service._id}/vendors`).query({ ...FAR, state: 'Telangana' });
      assert.strictEqual(nowByService.body.data.vendors.length, 1);
      assert.strictEqual(nowByService.body.data.vendors[0].arrangedByAdmin, true);

      // Customer books arranged expert -> pays advance -> NearExpert accepts
      const createFar = await asUser('post', '/api/bookings/create').send({
        serviceId: String(near.service._id),
        vendorId: String(near.vendor._id),
        scheduledDate: visitDate,
        scheduledTime: 'TBD',
        address: { street: 'Remote Farm', city: 'Remote Plot', state: 'Telangana', pincode: '508001', coordinates: FAR }
      });
      assert.strictEqual(createFar.status, 201, JSON.stringify(createFar.body));
      const farBookingId = createFar.body.data.booking.id;
      const farBooking = await Booking.findById(farBookingId);
      assert.ok(Math.abs(farBooking.payment.distance - 375) < 1);
      assert.strictEqual(farBooking.payment.travelCharges, getTravelSlab(375).charge);

      // An unpaid booking leaves the request open
      assert.strictEqual((await ContactInquiry.findById(inquiryId)).expertOffer.status, 'OFFERED');

      const farPayId = `pay_far_${Date.now()}`;
      const farAdv = await asUser('post', '/api/payments/verify-advance').send({
        bookingId: farBookingId,
        razorpayOrderId: farBooking.payment.advanceRazorpayOrderId,
        razorpayPaymentId: farPayId,
        razorpaySignature: signRazorpay(farBooking.payment.advanceRazorpayOrderId, farPayId)
      });
      assert.strictEqual(farAdv.status, 200);

      // Paying the advance marks the request served
      await new Promise((r) => setTimeout(r, 100));
      const resolvedInq = await ContactInquiry.findById(inquiryId);
      assert.strictEqual(resolvedInq.expertOffer.status, 'BOOKED');
      assert.strictEqual(String(resolvedInq.expertOffer.booking), String(farBookingId));
      assert.strictEqual(resolvedInq.status, 'RESOLVED');

      const farAcc = await asVendor(near.token, 'patch', `/api/vendors/bookings/${farBookingId}/accept`).send({});
      assert.strictEqual(farAcc.status, 200);
      assert.strictEqual(await walletNet(near.vendor._id, farBookingId), farBooking.payment.travelCharges);
    });

    console.log(`\n==========================================`);
    console.log(`Range-Wise Booking Flow E2E: ${passed} passed, 0 failed`);
    console.log(`==========================================`);
  } finally {
    axios.get = originalAxiosGet;
    axios.post = originalAxiosPost;
    clearRoadDistanceCache();
    clearStateCache();
    await mongoose.disconnect();
    await mongo.stop();
  }
};

run().then(() => process.exit(0)).catch((err) => {
  console.error('✗ E2E TEST FAILED:', err);
  process.exit(1);
});
