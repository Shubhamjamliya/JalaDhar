/**
 * Unit Tests for Geospatial Zone Utilities & Zone Model Validation
 */

const assert = require('assert');
const Zone = require('../../models/Zone');
const {
  isValidLatLng,
  extractLatLng,
  normalizePolygonPoints,
  toGeoJsonPolygon,
  fromGeoJsonPolygon,
  toGeoJsonPoint,
  isPointInPolygon,
  computePolygonAreaApprox,
  doPolygonsOverlap,
  findOverlappingZones
} = require('../../utils/geoZoneUtils');

let passed = 0;
let failed = 0;
const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

const squarePolygon = [
  { lat: 17.3, lng: 78.4 },
  { lat: 17.3, lng: 78.6 },
  { lat: 17.5, lng: 78.6 },
  { lat: 17.5, lng: 78.4 }
];

test('isValidLatLng validates bounds and rejects null/NaN/empty', () => {
  assert.strictEqual(isValidLatLng(17.385, 78.4867), true);
  assert.strictEqual(isValidLatLng(0, 0), true);
  assert.strictEqual(isValidLatLng(-90, 180), true);
  assert.strictEqual(isValidLatLng(91, 78), false);
  assert.strictEqual(isValidLatLng(17, 181), false);
  assert.strictEqual(isValidLatLng(null, 78), false);
  assert.strictEqual(isValidLatLng('', 78), false);
  assert.strictEqual(isValidLatLng(NaN, 78), false);
});

test('extractLatLng handles {lat, lng}, GeoJSON Point, and nested shapes', () => {
  assert.deepStrictEqual(extractLatLng({ lat: 17.4, lng: 78.5 }), { lat: 17.4, lng: 78.5 });
  assert.deepStrictEqual(extractLatLng({ type: 'Point', coordinates: [78.5, 17.4] }), { lat: 17.4, lng: 78.5 });
  assert.deepStrictEqual(extractLatLng({ coordinates: { lat: 17.4, lng: 78.5 } }), { lat: 17.4, lng: 78.5 });
  assert.strictEqual(extractLatLng({}), null);
});

test('normalizePolygonPoints requires >= 3 distinct points and strips duplicate closing vertex', () => {
  assert.throws(() => normalizePolygonPoints([{ lat: 17.3, lng: 78.4 }, { lat: 17.4, lng: 78.5 }]), /at least 3/);
  const closed = [...squarePolygon, squarePolygon[0]];
  const norm = normalizePolygonPoints(closed);
  assert.strictEqual(norm.length, 4);
});

test('toGeoJsonPolygon produces [lng, lat] closed ring and round-trips via fromGeoJsonPolygon', () => {
  const geo = toGeoJsonPolygon(squarePolygon);
  assert.strictEqual(geo.type, 'Polygon');
  assert.strictEqual(geo.coordinates[0].length, 5);
  assert.deepStrictEqual(geo.coordinates[0][0], [78.4, 17.3]);
  assert.deepStrictEqual(geo.coordinates[0][4], [78.4, 17.3]);
  const roundTrip = fromGeoJsonPolygon(geo);
  assert.strictEqual(roundTrip.length, 4);
  assert.deepStrictEqual(roundTrip[0], { lat: 17.3, lng: 78.4 });
});

test('toGeoJsonPoint converts lat/lng to [lng, lat]', () => {
  assert.deepStrictEqual(toGeoJsonPoint(17.4, 78.5), { type: 'Point', coordinates: [78.5, 17.4] });
  assert.strictEqual(toGeoJsonPoint(null, 78.5), null);
});

test('isPointInPolygon detects inside, boundary, and outside coordinates accurately', () => {
  assert.strictEqual(isPointInPolygon(17.4, 78.5, squarePolygon), true); // center
  assert.strictEqual(isPointInPolygon(17.3, 78.5, squarePolygon), true); // bottom edge
  assert.strictEqual(isPointInPolygon(17.6, 78.5, squarePolygon), false); // north outside
  assert.strictEqual(isPointInPolygon(17.4, 78.2, squarePolygon), false); // west outside
});

test('computePolygonAreaApprox orders smaller polygon below larger polygon', () => {
  const small = [
    { lat: 17.35, lng: 78.45 },
    { lat: 17.35, lng: 78.55 },
    { lat: 17.45, lng: 78.55 },
    { lat: 17.45, lng: 78.45 }
  ];
  assert.ok(computePolygonAreaApprox(small) < computePolygonAreaApprox(squarePolygon));
});

test('doPolygonsOverlap detects crossing, nested, disjoint, and touching-border polygons accurately', () => {
  const crossing = [
    { lat: 17.4, lng: 78.5 },
    { lat: 17.4, lng: 78.7 },
    { lat: 17.6, lng: 78.7 },
    { lat: 17.6, lng: 78.5 }
  ];
  const nested = [
    { lat: 17.35, lng: 78.45 },
    { lat: 17.35, lng: 78.55 },
    { lat: 17.45, lng: 78.55 },
    { lat: 17.45, lng: 78.45 }
  ];
  const disjoint = [
    { lat: 18.0, lng: 79.0 },
    { lat: 18.0, lng: 79.2 },
    { lat: 18.2, lng: 79.2 },
    { lat: 18.2, lng: 79.0 }
  ];
  const touchingRightEdge = [
    { lat: 17.3, lng: 78.6 },
    { lat: 17.3, lng: 78.8 },
    { lat: 17.5, lng: 78.8 },
    { lat: 17.5, lng: 78.6 }
  ];

  assert.strictEqual(doPolygonsOverlap(squarePolygon, crossing), true);
  assert.strictEqual(doPolygonsOverlap(squarePolygon, nested), true);
  assert.strictEqual(doPolygonsOverlap(nested, squarePolygon), true);
  assert.strictEqual(doPolygonsOverlap(squarePolygon, disjoint), false);
  assert.strictEqual(doPolygonsOverlap(squarePolygon, touchingRightEdge), false);

  const hits = findOverlappingZones(crossing, [
    { _id: 'z1', name: 'Square', coordinates: squarePolygon },
    { _id: 'z2', name: 'Disjoint', coordinates: disjoint }
  ]);
  assert.strictEqual(hits.length, 1);
  assert.strictEqual(hits[0]._id, 'z1');
});

test('Zone mongoose model validates >= 3 coordinates and syncs GeoJSON geometry', async () => {
  const validZone = new Zone({
    name: 'Hyderabad Central',
    state: 'Telangana',
    district: 'Hyderabad',
    coordinates: squarePolygon
  });
  await validZone.validate();
  assert.strictEqual(validZone.geometry.type, 'Polygon');
  assert.strictEqual(validZone.geometry.coordinates[0].length, 5);
  assert.strictEqual(validZone.displayName, 'Hyderabad Central');

  const invalidZone = new Zone({
    name: 'Invalid Zone',
    coordinates: [{ lat: 17.3, lng: 78.4 }, { lat: 17.4, lng: 78.5 }]
  });
  let threw = false;
  try {
    await invalidZone.validate();
  } catch {
    threw = true;
  }
  assert.strictEqual(threw, true);
});

(async () => {
  console.log('\n=== geoZoneUtils & Zone Schema Tests ===');
  for (const t of tests) {
    try {
      await t.fn();
      passed++;
      console.log(`  ✓ ${t.name}`);
    } catch (err) {
      failed++;
      console.error(`  ✗ ${t.name}\n    ${err.message}`);
    }
  }
  console.log(`\ngeoZoneUtils tests finished: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
})();
