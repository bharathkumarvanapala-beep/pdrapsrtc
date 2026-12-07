process.env.GPS_INGEST_API_KEY = 'qa-gps-ingest-secret-2026';

import test from 'node:test';
import assert from 'node:assert/strict';

const [
  { app },
  { computeTrackingFreshness },
  { startGpsSimulation },
  { listRecords },
  { invokeApp },
] = await Promise.all([
  import('../src/app.js'),
  import('../src/services/gpsTracking.service.js'),
  import('../src/services/gpsSimulation.service.js'),
  import('../src/services/repository.js'),
  import('./http-helper.mjs'),
]);

async function demoLogin(role, profileId) {
  const res = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/demo-session',
    body: profileId ? { role, profileId } : { role },
  });
  assert.equal(res.status, 200);
  return res.json;
}

test('computeTrackingFreshness classifies simulated, live, aging, stale, and unavailable accurately', () => {
  const now = Date.parse('2026-12-04T12:00:00.000Z');

  const sim = computeTrackingFreshness({
    gpsSource: 'simulated',
    location: { lat: 17.7, lng: 83.2, source: 'simulated', updatedAt: new Date(now) },
  }, now);
  assert.equal(sim.trackingStatus, 'simulated');
  assert.equal(sim.isSimulated, true);
  assert.equal(sim.isOfficialGps, false);

  const live = computeTrackingFreshness({
    gpsSource: 'authorized-gps',
    lastGpsAt: new Date(now - 25_000),
    location: { lat: 18.08, lng: 82.66, source: 'authorized-gps' },
  }, now);
  assert.equal(live.trackingStatus, 'live');
  assert.equal(live.isOfficialGps, true);
  assert.equal(live.isReliablePosition, true);

  const aging = computeTrackingFreshness({
    gpsSource: 'obu-telemetry',
    lastGpsAt: new Date(now - 120_000),
    location: { lat: 18.08, lng: 82.66, source: 'obu-telemetry' },
  }, now);
  assert.equal(aging.trackingStatus, 'aging');

  const stale = computeTrackingFreshness({
    gpsSource: 'crew-gps',
    lastGpsAt: new Date(now - 240_000),
    location: { lat: 18.08, lng: 82.66, source: 'crew-gps' },
  }, now);
  assert.equal(stale.trackingStatus, 'stale');
  assert.equal(stale.isReliablePosition, false);

  const expired = computeTrackingFreshness({
    gpsSource: 'authorized-gps',
    lastGpsAt: new Date(now - 600_000),
    location: { lat: 18.08, lng: 82.66, source: 'authorized-gps' },
  }, now);
  assert.equal(expired.trackingStatus, 'unavailable');
  assert.equal(expired.isAvailable, false);
});

test('POST /api/gps/ingest enforces API key / admin auth and strict telemetry validation', async () => {
  const passenger = await demoLogin('passenger', 'passenger-demo-01');
  const crew = await demoLogin('crew', 'crew-01');
  const nowIso = new Date().toISOString();

  const noAuth = await invokeApp(app, {
    method: 'POST',
    url: '/api/gps/ingest',
    body: { busId: 'bus-pdr-01', lat: 18.08, lng: 82.66, speedKph: 30, recordedAt: nowIso },
  });
  assert.equal(noAuth.status, 401);

  const wrongKey = await invokeApp(app, {
    method: 'POST',
    url: '/api/gps/ingest',
    headers: { 'x-gps-api-key': 'wrong-key' },
    body: { busId: 'bus-pdr-01', lat: 18.08, lng: 82.66, speedKph: 30, recordedAt: nowIso },
  });
  assert.equal(wrongKey.status, 401);

  const crewForbidden = await invokeApp(app, {
    method: 'POST',
    url: '/api/gps/ingest',
    headers: { Authorization: `Bearer ${crew.token}` },
    body: { busId: 'bus-pdr-01', lat: 18.08, lng: 82.66, speedKph: 30, recordedAt: nowIso },
  });
  assert.equal(crewForbidden.status, 403);

  const passengerForbidden = await invokeApp(app, {
    method: 'POST',
    url: '/api/gps/ingest',
    headers: { Authorization: `Bearer ${passenger.token}` },
    body: { busId: 'bus-pdr-01', lat: 18.08, lng: 82.66, speedKph: 30, recordedAt: nowIso },
  });
  assert.equal(passengerForbidden.status, 403);

  const futureTs = new Date(Date.now() + 5 * 60_000).toISOString();
  const futureReject = await invokeApp(app, {
    method: 'POST',
    url: '/api/gps/ingest',
    headers: { 'x-gps-api-key': 'qa-gps-ingest-secret-2026' },
    body: { busId: 'bus-pdr-01', lat: 18.08, lng: 82.66, speedKph: 30, recordedAt: futureTs },
  });
  assert.equal(futureReject.status, 400);

  const badCoords = await invokeApp(app, {
    method: 'POST',
    url: '/api/gps/ingest',
    headers: { 'x-gps-api-key': 'qa-gps-ingest-secret-2026' },
    body: { busId: 'bus-pdr-01', lat: 95, lng: 82.66, speedKph: 30, recordedAt: nowIso },
  });
  assert.equal(badCoords.status, 400);

  const highAccuracyReject = await invokeApp(app, {
    method: 'POST',
    url: '/api/gps/ingest',
    headers: { 'x-gps-api-key': 'qa-gps-ingest-secret-2026' },
    body: { busId: 'bus-pdr-01', lat: 18.08, lng: 82.66, accuracyMeters: 4500, recordedAt: nowIso },
  });
  assert.equal(highAccuracyReject.status, 400);

  // Admin JWT is also accepted on /api/gps/ingest
  const admin = await demoLogin('admin');
  const adminIngest = await invokeApp(app, {
    method: 'POST',
    url: '/api/gps/ingest',
    headers: { Authorization: `Bearer ${admin.token}` },
    body: { busId: 'bus-pdr-02', lat: 17.83, lng: 82.93, speedKph: 25, accuracyMeters: 15, recordedAt: nowIso },
  });
  assert.equal(adminIngest.status, 201);
  assert.equal(adminIngest.json.gpsSource, 'authorized-gps');
});

test('authorized GPS ingest persists VehicleLocation history, resists out-of-order/jump glitches, and is not overwritten by simulator', async () => {
  const t1 = new Date(Date.now() - 20_000).toISOString();
  const t2 = new Date(Date.now() - 5_000).toISOString();
  const olderTs = new Date(Date.now() - 60_000).toISOString();

  const first = await invokeApp(app, {
    method: 'POST',
    url: '/api/gps/ingest',
    headers: { 'x-gps-api-key': 'qa-gps-ingest-secret-2026' },
    body: {
      busId: 'bus-pdr-01',
      lat: 18.0815,
      lng: 82.6612,
      speedKph: 28,
      heading: 125,
      accuracyMeters: 12,
      source: 'obu-telemetry',
      provider: 'apsrtc-obu-v2',
      recordedAt: t1,
    },
  });
  assert.equal(first.status, 201);
  assert.equal(first.json.gpsSource, 'obu-telemetry');
  assert.equal(first.json.trackingStatus, 'live');

  // Out-of-order older fix rejected
  const outOfOrder = await invokeApp(app, {
    method: 'POST',
    url: '/api/gps/ingest',
    headers: { 'x-gps-api-key': 'qa-gps-ingest-secret-2026' },
    body: { busId: 'bus-pdr-01', lat: 18.0816, lng: 82.6615, speedKph: 28, recordedAt: olderTs },
  });
  assert.equal(outOfOrder.status, 400);

  // Implausible coordinate jump (>180 km/h) rejected
  const jump = await invokeApp(app, {
    method: 'POST',
    url: '/api/gps/ingest',
    headers: { 'x-gps-api-key': 'qa-gps-ingest-secret-2026' },
    body: { busId: 'bus-pdr-01', lat: 16.5062, lng: 80.648, speedKph: 30, recordedAt: t2 },
  });
  assert.equal(jump.status, 400);

  // Valid second point succeeds and appends history
  const second = await invokeApp(app, {
    method: 'POST',
    url: '/api/gps/ingest',
    headers: { 'x-gps-api-key': 'qa-gps-ingest-secret-2026' },
    body: {
      busId: 'bus-pdr-01',
      lat: 18.079,
      lng: 82.665,
      speedKph: 26,
      accuracyMeters: 9,
      source: 'obu-telemetry',
      recordedAt: t2,
    },
  });
  assert.equal(second.status, 201);

  // Simulator must NOT overwrite live-reported OBU bus
  const emitted = [];
  const sim = startGpsSimulation({ emit(event, payload) { emitted.push({ event, payload }); } });
  sim.start();
  await new Promise((resolve) => setTimeout(resolve, 60));
  sim.stop();

  const busesAfterSim = await listRecords('buses');
  const pdrBus = busesAfterSim.find((b) => b._id === 'bus-pdr-01');
  assert.equal(pdrBus.gpsSource, 'obu-telemetry');
  assert.equal(pdrBus.location.lat, 18.079);

  // Public fleet/detail redact crewId and report accurate gpsSource + history
  const fleetRes = await invokeApp(app, { method: 'GET', url: '/api/gps/fleet' });
  assert.equal(fleetRes.status, 200);
  assert.ok(fleetRes.json.data.every((b) => b.crewId === undefined));
  assert.equal(fleetRes.json.gpsMode, 'mixed');

  const detailRes = await invokeApp(app, { method: 'GET', url: '/api/gps/buses/bus-pdr-01' });
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.json.gpsSource, 'obu-telemetry');
  assert.equal(detailRes.json.trackingStatus, 'live');
  assert.ok(detailRes.json.data.recentHistory.length >= 2);

  const historyRes = await invokeApp(app, { method: 'GET', url: '/api/gps/buses/bus-pdr-01/history?limit=10' });
  assert.equal(historyRes.status, 200);
  assert.ok(historyRes.json.count >= 2);

  const badSince = await invokeApp(app, { method: 'GET', url: '/api/gps/buses/bus-pdr-01/history?since=not-a-date' });
  assert.equal(badSince.status, 400);
});
