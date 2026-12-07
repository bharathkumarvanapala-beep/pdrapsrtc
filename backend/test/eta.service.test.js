import test from 'node:test';
import assert from 'node:assert/strict';
import { distanceKm, estimateEtaMinutes, estimateStopEtas, routeProgressKm } from '../src/services/eta.service.js';

test('distanceKm calculates a plausible intercity distance', () => {
  const distance = distanceKm({ lat: 16.5062, lng: 80.648 }, { lat: 16.3067, lng: 80.4365 });
  assert.ok(distance > 25 && distance < 35, `expected about 30 km, received ${distance}`);
});

test('distanceKm returns null for absent coordinates', () => {
  assert.equal(distanceKm(null, { lat: 0, lng: 0 }), null);
});

test('ETA uses recent demo speed and labels its source', () => {
  const estimate = estimateEtaMinutes({ location: { lat: 16.5, lng: 80.6 }, destination: { lat: 16.3, lng: 80.4 }, speedKph: 40 });
  assert.ok(estimate.etaMinutes > 1);
  assert.ok(estimate.remainingKm > 0);
  assert.equal(estimate.source, 'demo-calculation');
});

test('ETA falls back to route duration and applies nonnegative delay', () => {
  const estimate = estimateEtaMinutes({ location: null, destination: null, speedKph: 0, fallbackDurationMins: 20, delayMinutes: 5 });
  assert.equal(estimate.etaMinutes, 25);
  assert.equal(estimate.remainingKm, null);
});

test('stop ETA lists only upcoming stops in the current direction', () => {
  const route = { code: 'DEMO-1', path: [{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }], stops: ['Origin', 'Midpoint', 'Destination'] };
  const stops = [
    { _id: 'origin', code: 'ORG', name: 'Origin', city: 'A', routeCodes: ['DEMO-1'], location: { lat: 0, lng: 0 } },
    { _id: 'mid', code: 'MID', name: 'Midpoint', city: 'B', routeCodes: ['DEMO-1'], location: { lat: 0, lng: 0.5 } },
    { _id: 'dest', code: 'DST', name: 'Destination', city: 'C', routeCodes: ['DEMO-1'], location: { lat: 0, lng: 1 } },
  ];
  const current = { lat: 0, lng: 0.4 };
  const bus = { location: { ...current, progressKm: routeProgressKm(route.path, current), direction: 1, source: 'simulated' }, speedKph: 40 };
  const eta = estimateStopEtas({ bus, route, stops });
  assert.deepEqual(eta.map((stop) => stop.stopCode), ['MID', 'DST']);
  assert.equal(eta[0].source, 'demo-calculation');
  assert.ok(eta[0].etaMinutes > 0);
});

test('stop ETA follows reverse travel direction', () => {
  const route = { code: 'DEMO-1', path: [{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }], stops: ['Origin', 'Destination'] };
  const stops = [
    { _id: 'origin', code: 'ORG', name: 'Origin', city: 'A', routeCodes: ['DEMO-1'], location: { lat: 0, lng: 0 } },
    { _id: 'dest', code: 'DST', name: 'Destination', city: 'B', routeCodes: ['DEMO-1'], location: { lat: 0, lng: 1 } },
  ];
  const location = { lat: 0, lng: 0.7 };
  const eta = estimateStopEtas({ bus: { location: { ...location, progressKm: routeProgressKm(route.path, location), direction: -1 }, speedKph: 40 }, route, stops });
  assert.deepEqual(eta.map((stop) => stop.stopCode), ['ORG']);
});
