import test from 'node:test';
import assert from 'node:assert/strict';
import { searchJourneys } from '../src/services/journey.service.js';

const routes = [
  { code: 'VJA-115', name: 'Vijayawada - Rajamahendravaram', origin: 'Vijayawada', destination: 'Rajamahendravaram', estimatedDurationMins: 190, stops: ['Vijayawada Bus Station', 'Eluru', 'Tadepalligudem', 'Rajamahendravaram'], active: true },
  { code: 'RJY-072', name: 'Rajamahendravaram - Kakinada', origin: 'Rajamahendravaram', destination: 'Kakinada', estimatedDurationMins: 85, stops: ['Rajamahendravaram', 'Samalkot', 'Kakinada Bus Station'], active: true },
  { code: 'VJA-041', name: 'Vijayawada - Guntur', origin: 'Vijayawada', destination: 'Guntur', estimatedDurationMins: 65, stops: ['Vijayawada Bus Station', 'Mangalagiri', 'Guntur Bus Station'], active: true },
];
const stops = [
  { name: 'Vijayawada Bus Station', city: 'Vijayawada', code: 'VJA-CBS' },
  { name: 'Guntur Bus Station', city: 'Guntur', code: 'GNT-CBS' },
];
const buses = [{ _id: 'bus-01', busNumber: 'AP 16 Z 3842', routeId: 'VJA-041', status: 'active', speedKph: 35, location: { source: 'simulated' } }];

test('journey search matches a direct service using city and stop records', () => {
  const result = searchJourneys({ routes, stops, buses, from: 'Vijayawada', to: 'Guntur' });
  assert.equal(result.direct.length, 1);
  assert.equal(result.direct[0].segments[0].route.code, 'VJA-041');
  assert.equal(result.direct[0].segments[0].activeBus.busNumber, 'AP 16 Z 3842');
  assert.equal(result.direct[0].source, 'demo-calculation');
});

test('journey search offers a labelled one-transfer route and estimated wait', () => {
  const result = searchJourneys({ routes, stops, buses, from: 'Vijayawada', to: 'Kakinada' });
  assert.equal(result.direct.length, 0);
  assert.equal(result.alternatives.length, 1);
  assert.equal(result.alternatives[0].transferStop, 'Rajamahendravaram');
  assert.equal(result.alternatives[0].transferWaitMins, 15);
  assert.equal(result.alternatives[0].segments.length, 2);
});

test('journey search rejects empty queries and does not fabricate a path', () => {
  assert.deepEqual(searchJourneys({ routes, from: '', to: 'Guntur' }).direct, []);
  assert.equal(searchJourneys({ routes, from: 'Srikakulam', to: 'Kakinada' }).alternatives.length, 0);
});
