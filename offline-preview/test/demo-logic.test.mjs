import test from 'node:test';
import assert from 'node:assert/strict';
import { addDemoIncident, calculateFleetUtilization, completeDemoTrip, describeBus, findJourneys, reportDemoDelay, setRecordStatus, startDemoTrip } from '../demo-logic.mjs';

const routes = [
  { code: 'VJA-115', origin: 'Vijayawada', destination: 'Rajamahendravaram', mins: 190, stops: ['Vijayawada', 'Eluru', 'Rajamahendravaram'] },
  { code: 'RJY-072', origin: 'Rajamahendravaram', destination: 'Kakinada', mins: 85, stops: ['Rajamahendravaram', 'Samalkot', 'Kakinada'] },
  { code: 'VJA-041', origin: 'Vijayawada', destination: 'Guntur', km: 36, mins: 65, stops: ['Vijayawada', 'Mangalagiri', 'Guntur'] },
];
const bus = { id: 'bus-01', route: 'VJA-041', status: 'scheduled', speed: 0, occupancy: 60, progress: .05 };

test('journey search returns direct and one-transfer options', () => {
  const result = findJourneys(routes, 'Vijayawada', 'Guntur', [bus]);
  assert.equal(result.direct[0].code, 'VJA-041');
  const transfer = findJourneys(routes, 'Vijayawada', 'Kakinada', [bus]);
  assert.equal(transfer.alternatives[0].transfer, 'Rajamahendravaram');
  assert.equal(transfer.alternatives[0].segments.length, 2);
});

test('bus details calculate current location, next stop, remaining stops, ETA and speed', () => {
  const details = describeBus({ ...bus, progress: .5, speed: 32 }, routes[2]);
  assert.equal(details.currentLocation, 'Between Mangalagiri and Guntur');
  assert.equal(details.nextStop, 'Guntur');
  assert.deepEqual(details.remainingStops, ['Guntur']);
  assert.equal(details.etaMinutes, 34);
  assert.equal(details.speedKph, 32);
});

test('crew trip start activates simulated bus; progress changes ETA; completion stops it', () => {
  const started = startDemoTrip({ trip: { status: 'scheduled' }, buses: [bus] });
  assert.equal(started.trip.status, 'in progress');
  assert.equal(started.buses[0].status, 'active');
  const before = describeBus(started.buses[0], routes[2]).etaMinutes;
  const after = describeBus({ ...started.buses[0], progress: started.buses[0].progress + .1 }, routes[2]).etaMinutes;
  assert.ok(after < before);
  const completed = completeDemoTrip(started);
  assert.equal(completed.trip.status, 'completed');
  assert.equal(completed.buses[0].speed, 0);
});

test('delay report slows bus and shares reason with incident feed and trip', () => {
  const started = startDemoTrip({ trip: { status: 'scheduled' }, buses: [bus] });
  const result = reportDemoDelay({ ...started, incidents: [], report: { route: 'VJA-041', minutes: 12, reason: 'Traffic congestion', description: 'Road works' }, id: 'I-1' });
  assert.equal(result.trip.status, 'delayed');
  assert.equal(result.buses[0].status, 'delayed');
  assert.equal(result.buses[0].speed, 18);
  assert.equal(result.incidents[0].reason, 'Traffic congestion');
  assert.match(result.incidents[0].description, /Road works/);
  assert.equal(describeBus(result.buses[0], routes[2]).speedKph, 18);
  assert.ok(describeBus(result.buses[0], routes[2]).etaMinutes > describeBus({ ...result.buses[0], speed: 40 }, routes[2]).etaMinutes);
});

test('crew incident, complaint tracking and fleet utilization update records', () => {
  const incident = addDemoIncident({ incidents: [], report: { type: 'Road condition', route: 'VJA-041', severity: 'high', description: 'Sample surface issue' }, id: 'I-2' });
  assert.equal(incident.incidents[0].status, 'open');
  const complaint = setRecordStatus([{ id: 'C-1', status: 'received' }], 'C-1', 'resolved');
  assert.equal(complaint.records[0].status, 'resolved');
  assert.equal(calculateFleetUtilization([{ status: 'active', occupancy: 60 }, { status: 'delayed', occupancy: 40 }, { status: 'maintenance', occupancy: 0 }]), 50);
});
