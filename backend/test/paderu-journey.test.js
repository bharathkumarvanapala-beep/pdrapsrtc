import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { demoData } from '../src/data/demo.data.js';
import { mergePaderuIntoDemo, paderuDepot, paderuNetwork, paderuRoutes } from '../src/data/paderu.data.js';
import { sortStopsByDistance } from '../src/services/geo.utils.js';
import { estimateEtaMinutes, estimateStopEtas } from '../src/services/eta.service.js';
import { searchJourneys } from '../src/services/journey.service.js';
import journeysRouter from '../src/modules/journeys/journeys.routes.js';
import { invokeApp } from './http-helper.mjs';

const merged = mergePaderuIntoDemo(demoData);

test('mergePaderuIntoDemo preserves unique codes and links every Paderu route stop to a stop record', () => {
  const routeCodes = merged.routes.map((route) => route.code);
  assert.equal(new Set(routeCodes).size, routeCodes.length);

  const stopCodes = merged.stops.map((stop) => stop.code);
  assert.equal(new Set(stopCodes).size, stopCodes.length);

  for (const route of paderuRoutes) {
    for (const stopName of route.stops) {
      assert.ok(
        merged.stops.some((stop) => stop.name === stopName && stop.routeCodes.includes(route.code)),
        `${route.code} stop "${stopName}" should have matching stop record`
      );
    }
  }

  for (const bus of merged.buses) {
    assert.equal(bus.location.source, 'simulated');
  }
  assert.equal(paderuDepot.email, 'dmpdr@apsrtc.ap.gov.in');
  assert.ok(paderuNetwork.unverifiedDataNotice);
});

test('sortStopsByDistance ranks stops by distance and enforces radiusKm', () => {
  const paderuPoint = paderuDepot.location;
  const near = sortStopsByDistance(merged.stops, paderuPoint, { radiusKm: 35, limit: 10 });
  assert.ok(near.length >= 1);
  assert.equal(near[0].code, 'PDR-CBS');
  assert.ok(near.every((stop) => stop.distanceKm <= 35));
});

test('eta.service does not mask slow speeds and reports stopped buses honestly', () => {
  const slow = estimateEtaMinutes({
    location: { lat: 18.08, lng: 82.66 },
    destination: { lat: 17.7231, lng: 83.3012 },
    speedKph: 6,
    isGhat: true,
  });
  assert.equal(slow.stopped, false);
  assert.equal(slow.trafficState, 'ghat-crawl');
  assert.ok(slow.etaMinutes > 60);

  const stopped = estimateEtaMinutes({
    location: { lat: 18.08, lng: 82.66 },
    destination: { lat: 17.7231, lng: 83.3012 },
    speedKph: 0,
    isGhat: true,
  });
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.etaMinutes, null);
  assert.equal(stopped.trafficState, 'stopped');

  const route = paderuRoutes.find((r) => r.code === 'PDR-VSK-01');
  const stopEtas = estimateStopEtas({
    bus: { speedKph: 0, location: { ...paderuDepot.location, direction: 1 } },
    route,
    stops: merged.stops,
  });
  assert.ok(stopEtas.length >= 1);
  assert.equal(stopEtas[0].etaMinutes, null);
  assert.equal(stopEtas[0].stopped, true);
});

test('journey search supports reverse-leg 1-transfer and 2-transfer Paderu hub connections', () => {
  const reverseRoutes = [
    {
      code: 'REV-A',
      name: 'HubX - OriginA',
      origin: 'HubX',
      destination: 'OriginA',
      distanceKm: 40,
      estimatedDurationMins: 60,
      stops: ['HubX', 'MidA', 'OriginA'],
      active: true,
    },
    {
      code: 'FWD-B',
      name: 'HubX - DestB',
      origin: 'HubX',
      destination: 'DestB',
      distanceKm: 50,
      estimatedDurationMins: 70,
      stops: ['HubX', 'DestB'],
      active: true,
    },
  ];
  const oneTransfer = searchJourneys({ routes: reverseRoutes, from: 'OriginA', to: 'DestB' });
  assert.equal(oneTransfer.alternatives.length, 1);
  assert.equal(oneTransfer.alternatives[0].transferStop, 'HubX');
  assert.deepEqual(oneTransfer.alternatives[0].segments[0].stops, ['OriginA', 'MidA', 'HubX']);

  const paderuToVja = searchJourneys({
    routes: merged.routes,
    stops: merged.stops,
    buses: merged.buses,
    trips: merged.trips,
    from: 'Chintapalli',
    to: 'Guntur',
  });
  assert.equal(paderuToVja.direct.length, 0);
  assert.ok(paderuToVja.hubConnections.length >= 1 || paderuToVja.alternatives.length >= 1);
});

test('journeys router validates missing query params and returns Paderu network directory', async () => {
  const testApp = express();
  testApp.locals.dataMode = 'memory-demo';
  testApp.use('/api/journeys', journeysRouter);

  const badSearch = await invokeApp(testApp, { method: 'GET', url: '/api/journeys/search?from=Paderu' });
  assert.equal(badSearch.status, 400);
  assert.equal(badSearch.json.status, 'error');

  const paderuRes = await invokeApp(testApp, { method: 'GET', url: '/api/journeys/paderu-network' });
  assert.equal(paderuRes.status, 200);
  assert.equal(paderuRes.json.data.depot.code, 'PDR');
  assert.ok(Array.isArray(paderuRes.json.data.corridors));
});
