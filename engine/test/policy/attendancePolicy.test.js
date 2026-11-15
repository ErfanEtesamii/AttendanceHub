const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../../src/policy/attendancePolicy');

const now = 1_700_000_000_000;
const gf = [{ id: 1, name: 'HQ', lat: 35.6892, lng: 51.3890, radiusM: 150 }];
const at = (dLat, over = {}) => ({ lat: 35.6892 + dLat, lng: 51.3890, accuracy: 20, timestamp: now - 5000, ...over });

test('haversine: ~111km per degree', () => {
  const d = P.haversineM({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
  assert.ok(Math.abs(d - 111195) < 200);
});
test('mode ip: legacy behaviour, location ignored', () => {
  assert.equal(P.decide({ policy: { mode: 'ip' }, ipOk: true }).allowed, true);
  assert.equal(P.decide({ policy: { mode: 'ip' }, ipOk: false, location: at(0), geofences: gf, nowMs: now }).code, 'OUT_OF_NETWORK');
});
test('location: inside / outside / missing', () => {
  const p = { mode: 'location' };
  assert.equal(P.decide({ policy: p, ipOk: false, location: at(0.0005), geofences: gf, nowMs: now }).allowed, true);
  assert.equal(P.decide({ policy: p, ipOk: false, location: at(0.01), geofences: gf, nowMs: now }).code, 'OUT_OF_GEOFENCE');
  assert.equal(P.decide({ policy: p, ipOk: true, geofences: gf, nowMs: now }).code, 'LOCATION_MISSING');
});
test('accuracy widens uncertainty, never the fence', () => {
  const edge = at(0.0012, { accuracy: 90 }); // ~133m + 90 > 150
  assert.equal(P.decide({ policy: { mode: 'location' }, ipOk: false, location: edge, geofences: gf, nowMs: now }).code, 'OUT_OF_GEOFENCE');
  assert.equal(P.decide({ policy: { mode: 'location' }, ipOk: false, location: at(0, { accuracy: 500 }), geofences: gf, nowMs: now }).code, 'LOCATION_INACCURATE');
});
test('stale / future timestamps rejected', () => {
  const p = { mode: 'location' };
  assert.equal(P.decide({ policy: p, ipOk: false, location: at(0, { timestamp: now - 600000 }), geofences: gf, nowMs: now }).code, 'LOCATION_STALE');
  assert.equal(P.decide({ policy: p, ipOk: false, location: at(0, { timestamp: now + 600000 }), geofences: gf, nowMs: now }).code, 'LOCATION_STALE');
  assert.equal(P.decide({ policy: p, ipOk: false, location: { lat: 35.6892, lng: 51.389, accuracy: 10 }, geofences: gf, nowMs: now }).code, 'LOCATION_STALE');
});
test('mock flag and impossible jump are suspicious', () => {
  const p = { mode: 'location' };
  assert.equal(P.decide({ policy: p, ipOk: false, location: at(0, { mocked: true }), geofences: gf, nowMs: now }).code, 'LOCATION_SUSPICIOUS');
  const prev = { lat: 30, lng: 50, ts: now - 60000 };
  assert.equal(P.decide({ policy: p, ipOk: false, location: at(0), geofences: gf, prev, nowMs: now }).code, 'LOCATION_SUSPICIOUS');
});
test('ip_or_location / ip_and_location / any', () => {
  const inside = at(0), out = at(0.05);
  const d = (mode, ipOk, location) => P.decide({ policy: { mode }, ipOk, location, geofences: gf, nowMs: now });
  assert.equal(d('ip_or_location', true, out).allowed, true);
  assert.equal(d('ip_or_location', false, inside).via, 'location');
  assert.equal(d('ip_or_location', false, out).allowed, false);
  assert.equal(d('ip_and_location', true, inside).allowed, true);
  assert.equal(d('ip_and_location', true, out).allowed, false);
  assert.equal(d('ip_and_location', false, inside).code, 'OUT_OF_NETWORK');
  assert.equal(d('any', true, undefined).allowed, true);
  assert.equal(d('any', false, inside).allowed, true);
});
test('invalid mode / inactive geofence fail closed', () => {
  assert.equal(P.decide({ policy: { mode: 'x' }, ipOk: true }).allowed, false);
  const off = [{ ...gf[0], active: false }];
  assert.equal(P.decide({ policy: { mode: 'location' }, ipOk: false, location: at(0), geofences: off, nowMs: now }).code, 'OUT_OF_GEOFENCE');
});
