import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeDelays, analyzeRoutePerformance, detectDemoAnomalies, summarizeOperations } from '../src/services/analytics.service.js';

const routes = [{ code: 'R1', name: 'Sample route', distanceKm: 25, active: true }];
const trips = [
  { routeId: 'R1', status: 'scheduled', delayMinutes: 0 },
  { routeId: 'R1', status: 'completed', delayMinutes: 2 },
  { routeId: 'R1', status: 'delayed', delayMinutes: 12 },
];

test('overview on-time percent uses measured trips rather than scheduled trips', () => {
  const summary = summarizeOperations({ buses: [], trips, routes, incidents: [] });
  assert.equal(summary.trips.total, 3);
  assert.equal(summary.trips.measured, 2);
  assert.equal(summary.trips.onTimePercent, 50);
});

test('delay analysis reports late trips and their average delay', () => {
  const [result] = analyzeDelays(trips, routes);
  assert.equal(result.delayedTrips, 1);
  assert.equal(result.averageDelayMinutes, 12);
});

test('route performance averages only trips that have started or completed', () => {
  const [result] = analyzeRoutePerformance(trips, routes, [{ routeId: 'R1', status: 'active' }]);
  assert.equal(result.activeBuses, 1);
  assert.equal(result.trips, 3);
  assert.equal(result.measuredTrips, 2);
  assert.equal(result.averageDelayMinutes, 7);
});

test('demo anomaly analysis combines slow buses and open incidents', () => {
  const anomalies = detectDemoAnomalies([{ _id: 'b1', busNumber: 'DEMO-1', routeId: 'R1', status: 'delayed', speedKph: 12 }], [{ _id: 'i1', type: 'traffic', severity: 'medium', routeCode: 'R1', description: 'Demo incident', status: 'open', source: 'demo' }]);
  assert.deepEqual(anomalies.map((item) => item.type), ['low-speed', 'reported-incident']);
});
