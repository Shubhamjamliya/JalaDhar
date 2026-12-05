/**
 * Integration Tests for State -> City -> Zone Hierarchy
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-key';

// These cover the switched-off city/zone matching mode
process.env.CITY_ZONE_MATCHING_ENABLED = 'true';
const assert = require('assert');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Admin = require('../../models/Admin');
const Vendor = require('../../models/Vendor');
const { generateAccessToken } = require('../../utils/tokenService');
const {
  getEffectiveActiveZoneById,
  isVendorInZone,
  buildVendorZoneFilter,
} = require('../../services/zoneService');

const HYD_POLYGON = [
  { lat: 17.3, lng: 78.4 },
  { lat: 17.3, lng: 78.6 },
  { lat: 17.5, lng: 78.6 },
  { lat: 17.5, lng: 78.4 },
];

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const app = express();
  app.use(express.json());
  app.use('/api/admin/states', require('../../routes/admin-routes/state.routes'));
  app.use('/api/admin/cities', require('../../routes/admin-routes/city.routes'));
  app.use('/api/admin/zones', require('../../routes/admin-routes/zone.routes'));
  app.use('/api/zones', require('../../routes/zone.routes'));
  app.use('/api', require('../../routes/geography.routes'));
  const contactRoutes = require('../../routes/contact.routes');
  app.use('/api/contact', contactRoutes.publicRouter);

  const admin = await Admin.create({
    name: 'Super Admin',
    email: 'super@jaladhar.test',
    password: 'Password@123',
    role: 'SUPER_ADMIN',
    isActive: true,
  });
  const token = generateAccessToken({ userId: admin._id.toString(), role: admin.role });
  const auth = { Authorization: `Bearer ${token}` };

  try {
    // 1. Create a State
    const stRes = await request(app)
      .post('/api/admin/states')
      .set(auth)
      .send({ name: 'Telangana', code: 'TS', country: 'India' })
      .expect(201);
    const stateId = stRes.body.data.state._id;
    assert.strictEqual(stRes.body.data.state.name, 'Telangana');
    assert.strictEqual(stRes.body.data.state.code, 'TS');

    // Duplicate state should fail (409)
    await request(app)
      .post('/api/admin/states')
      .set(auth)
      .send({ name: 'telangana', code: 'TS' })
      .expect(409);

    // 2. Create a City inside that State
    const cityRes = await request(app)
      .post('/api/admin/cities')
      .set(auth)
      .send({ name: 'Hyderabad', stateId })
      .expect(201);
    const cityId = cityRes.body.data.city._id;
    assert.strictEqual(cityRes.body.data.city.name, 'Hyderabad');
    assert.strictEqual(cityRes.body.data.city.stateName, 'Telangana');

    // 3. Reject creating a zone without state/city (400)
    await request(app)
      .post('/api/admin/zones')
      .set(auth)
      .send({
        name: 'Orphan Zone',
        coordinates: HYD_POLYGON,
      })
      .expect(400);

    // 4. Create a Zone linked to that City (should auto-populate city/state/stateId/cityId)
    const zoneRes = await request(app)
      .post('/api/admin/zones')
      .set(auth)
      .send({
        name: 'Hyderabad Central Zone',
        cityId,
        coordinates: HYD_POLYGON,
      })
      .expect(201);
    const zone = zoneRes.body.data.zone;
    assert.strictEqual(zone.city, 'Hyderabad');
    assert.strictEqual(zone.state, 'Telangana');
    assert.strictEqual(String(zone.cityId), String(cityId));
    assert.strictEqual(String(zone.stateId), String(stateId));

    // Overlapping active zone should fail (409) unless allowOverlap is true
    const overlapPoly = [
      { lat: 17.4, lng: 78.5 },
      { lat: 17.4, lng: 78.7 },
      { lat: 17.6, lng: 78.7 },
      { lat: 17.6, lng: 78.5 },
    ];
    await request(app)
      .post('/api/admin/zones')
      .set(auth)
      .send({ name: 'Overlap Blocked Zone', cityId, coordinates: overlapPoly })
      .expect(409);

    const subZoneRes = await request(app)
      .post('/api/admin/zones')
      .set(auth)
      .send({ name: 'Overlap Sub Zone', cityId, coordinates: overlapPoly, allowOverlap: true })
      .expect(201);
    await request(app).delete(`/api/admin/zones/${subZoneRes.body.data.zone._id}`).set(auth).expect(200);

    // 4. Verify counts on Admin lists + public endpoints
    const listStates = await request(app).get('/api/admin/states').set(auth).expect(200);
    assert.strictEqual(listStates.body.data.states[0].cityCount, 1);
    assert.strictEqual(listStates.body.data.states[0].zoneCount, 1);

    const listCities = await request(app).get(`/api/admin/cities?stateId=${stateId}`).set(auth).expect(200);
    assert.strictEqual(listCities.body.data.cities[0].zoneCount, 1);

    const pubStates = await request(app).get('/api/states/active').expect(200);
    assert.strictEqual(pubStates.body.data.states.length, 1);

    const pubCities = await request(app).get(`/api/cities/active?stateId=${stateId}`).expect(200);
    assert.strictEqual(pubCities.body.data.cities.length, 1);

    // 5. Circuit Breaker test: Pausing State pauses Cities & Zones without altering child isActive flags
    const detectBefore = await request(app).get('/api/zones/detect?lat=17.4&lng=78.5').expect(200);
    assert.strictEqual(detectBefore.body.data.status, 'IN_SERVICE');
    assert.ok(await getEffectiveActiveZoneById(zone._id));

    await request(app).patch(`/api/admin/states/${stateId}/status`).set(auth).send({ isActive: false }).expect(200);

    assert.strictEqual(await getEffectiveActiveZoneById(zone._id), null);

    const citiesWhenStateOff = await request(app).get(`/api/cities/active?stateId=${stateId}`).expect(200);
    assert.strictEqual(citiesWhenStateOff.body.data.cities.length, 0);

    const detectWhenStateOff = await request(app).get('/api/zones/detect?lat=17.4&lng=78.5').expect(200);
    assert.strictEqual(detectWhenStateOff.body.data.status, 'OUT_OF_SERVICE');

    const adminCitiesPaused = await request(app).get(`/api/admin/cities?stateId=${stateId}`).set(auth).expect(200);
    assert.strictEqual(adminCitiesPaused.body.data.cities[0].isActive, true);
    assert.strictEqual(adminCitiesPaused.body.data.cities[0].effectiveActive, false);

    // Turning State back ON automatically resumes active City & Zone
    await request(app).patch(`/api/admin/states/${stateId}/status`).set(auth).send({ isActive: true }).expect(200);
    const detectAfterResume = await request(app).get('/api/zones/detect?lat=17.4&lng=78.5').expect(200);
    assert.strictEqual(detectAfterResume.body.data.status, 'IN_SERVICE');
    assert.ok(Array.isArray(detectAfterResume.body.data.activeStates));
    assert.ok(detectAfterResume.body.data.activeStates.includes('Telangana'));
    assert.ok(await getEffectiveActiveZoneById(zone._id));

    // Turning City OFF pauses Zone without flipping zone.isActive
    await request(app).patch(`/api/admin/cities/${cityId}/status`).set(auth).send({ isActive: false }).expect(200);
    const detectWhenCityOff = await request(app).get('/api/zones/detect?lat=17.4&lng=78.5').expect(200);
    assert.strictEqual(detectWhenCityOff.body.data.status, 'OUT_OF_SERVICE');
    assert.strictEqual(await getEffectiveActiveZoneById(zone._id), null);

    // 6. Model 2 City-first vendor coverage (coverAllCityZones true vs false)
    await request(app).patch(`/api/admin/cities/${cityId}/status`).set(auth).send({ isActive: true }).expect(200);
    const secondZoneRes = await request(app)
      .post('/api/admin/zones')
      .set(auth)
      .send({
        name: 'Hyderabad West Zone',
        cityId,
        coordinates: [
          { lat: 17.3, lng: 78.2 },
          { lat: 17.3, lng: 78.38 },
          { lat: 17.5, lng: 78.38 },
          { lat: 17.5, lng: 78.2 },
        ],
      })
      .expect(201);
    const secondZone = secondZoneRes.body.data.zone;

    const cityWideVendor = await Vendor.create({
      name: 'City Wide Expert',
      email: 'citywide@jaladhar.test',
      phone: '9876543210',
      password: 'Password@123',
      cityId,
      stateId,
      coverAllCityZones: true,
      isApproved: true,
      isActive: true,
      isOnline: true,
    });

    const selectiveVendor = await Vendor.create({
      name: 'Selective Zone Expert',
      email: 'selective@jaladhar.test',
      phone: '9876543211',
      password: 'Password@123',
      cityId,
      stateId,
      coverAllCityZones: false,
      zoneId: zone._id,
      isApproved: true,
      isActive: true,
      isOnline: true,
    });

    assert.strictEqual(isVendorInZone(cityWideVendor, zone), true);
    assert.strictEqual(isVendorInZone(cityWideVendor, secondZone), true);
    assert.strictEqual(isVendorInZone(selectiveVendor, zone), true);
    assert.strictEqual(isVendorInZone(selectiveVendor, secondZone), false);

    const matchedZone1 = await Vendor.find(buildVendorZoneFilter(zone)).lean();
    assert.strictEqual(matchedZone1.length, 2);

    const matchedZone2 = await Vendor.find(buildVendorZoneFilter(secondZone)).lean();
    assert.strictEqual(matchedZone2.length, 1);
    assert.strictEqual(String(matchedZone2[0]._id), String(cityWideVendor._id));

    await Vendor.deleteMany({ _id: { $in: [cityWideVendor._id, selectiveVendor._id] } });
    await request(app).delete(`/api/admin/zones/${secondZone._id}`).set(auth).expect(200);

    // 7. Referential integrity: cannot delete City with Zone or State with City
    await request(app).delete(`/api/admin/cities/${cityId}`).set(auth).expect(409);
    await request(app).delete(`/api/admin/states/${stateId}`).set(auth).expect(409);

    // 8. Expansion Request & Waitlisted Vendor coverage isolation
    const expRes = await request(app)
      .post('/api/contact')
      .send({
        name: 'Out of Area Farmer',
        mobile: '9876543299',
        email: 'farmer@jaladhar.test',
        userType: 'Customer / User',
        inquiryCategory: 'EXPANSION_REQUEST',
        locationContext: { city: 'Nagpur', state: 'Maharashtra', lat: 21.1458, lng: 79.0882 },
        message: 'Need groundwater survey in Nagpur'
      })
      .expect(201);
    assert.ok(expRes.body.data?.id);

    const waitlistVendor = await Vendor.create({
      name: 'Waitlist Nagpur Expert',
      email: 'waitlist@jaladhar.test',
      phone: '9876543288',
      password: 'Password@123',
      coverageStatus: 'WAITLISTED_CITY',
      requestedCity: 'Nagpur',
      state: 'Maharashtra',
      district: 'Nagpur',
      isApproved: true,
      isActive: true,
      isOnline: true,
    });
    assert.strictEqual(isVendorInZone(waitlistVendor, zone), false);
    const activeMatchedOnly = await Vendor.find(buildVendorZoneFilter(zone)).lean();
    assert.strictEqual(activeMatchedOnly.some((v) => String(v._id) === String(waitlistVendor._id)), false);
    await Vendor.deleteOne({ _id: waitlistVendor._id });

    // 9. Explicit State & City disabled messages
    await request(app)
      .patch(`/api/admin/cities/${cityId}/status`)
      .set(auth)
      .send({ isActive: false, unavailableMessage: 'Paused in Hyderabad until next week' })
      .expect(200);
    const cityBlockDetect = await request(app)
      .get('/api/zones/detect?lat=17.4&lng=78.5&state=Telangana&city=Hyderabad')
      .expect(200);
    assert.strictEqual(cityBlockDetect.body.data.areaDisabled, true);
    assert.strictEqual(cityBlockDetect.body.data.disabledScope, 'CITY');
    assert.strictEqual(cityBlockDetect.body.data.unavailableMessage, 'Paused in Hyderabad until next week');

    const locStatusRes = await request(app).get('/api/locations/status').expect(200);
    assert.strictEqual(locStatusRes.body.data.disabledCities.length, 1);
    assert.strictEqual(locStatusRes.body.data.disabledCities[0].unavailableMessage, 'Paused in Hyderabad until next week');

    await request(app).patch(`/api/admin/cities/${cityId}/status`).set(auth).send({ isActive: true }).expect(200);
    await request(app)
      .patch(`/api/admin/states/${stateId}/status`)
      .set(auth)
      .send({ isActive: false, unavailableMessage: 'Telangana maintenance pause' })
      .expect(200);
    const stateBlockDetect = await request(app)
      .get('/api/zones/detect?lat=17.4&lng=78.5&state=Telangana&city=Hyderabad')
      .expect(200);
    assert.strictEqual(stateBlockDetect.body.data.areaDisabled, true);
    assert.strictEqual(stateBlockDetect.body.data.disabledScope, 'STATE');
    assert.strictEqual(stateBlockDetect.body.data.unavailableMessage, 'Telangana maintenance pause');
    await request(app).patch(`/api/admin/states/${stateId}/status`).set(auth).send({ isActive: true }).expect(200);

    // Delete Zone -> City -> State succeeds
    await request(app).delete(`/api/admin/zones/${zone._id}`).set(auth).expect(200);
    await request(app).delete(`/api/admin/cities/${cityId}`).set(auth).expect(200);
    await request(app).delete(`/api/admin/states/${stateId}`).set(auth).expect(200);

    console.log('✅ All 9 State -> City -> Zone, Coverage, Expansion & Disabled-Message checks passed!');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
}

run().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
