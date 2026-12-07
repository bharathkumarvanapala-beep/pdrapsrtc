import test from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../src/data/demo.data.js';
import { searchJourneys } from '../src/services/journey.service.js';

test('every demonstration bus references a known route', () => {
  const routeCodes = new Set(demoData.routes.map((route) => route.code));
  for (const bus of demoData.buses) assert.ok(routeCodes.has(bus.routeId), `${bus.busNumber} route ${bus.routeId} should exist`);
});

test('every demonstration trip references a known route, bus and crew member', () => {
  const routes = new Set(demoData.routes.map((route) => route.code));
  const buses = new Set(demoData.buses.map((bus) => bus._id));
  const crew = new Set(demoData.crew.map((member) => member._id));
  for (const trip of demoData.trips) {
    assert.ok(routes.has(trip.routeId), `${trip.tripCode} route should exist`);
    assert.ok(buses.has(trip.busId), `${trip.tripCode} bus should exist`);
    assert.ok(crew.has(trip.crewId), `${trip.tripCode} crew member should exist`);
  }
});

test('all seeded vehicle coordinates are explicitly marked as simulated', () => {
  for (const bus of demoData.buses) assert.equal(bus.location.source, 'simulated');
});

test('stop route references point to seeded routes', () => {
  const routeCodes = new Set(demoData.routes.map((route) => route.code));
  for (const stop of demoData.stops) for (const code of stop.routeCodes) assert.ok(routeCodes.has(code));
});

test('every published route stop has a matching sample stop record', () => {
  for (const route of demoData.routes) for (const stopName of route.stops) {
    assert.ok(demoData.stops.some((stop) => stop.name === stopName && stop.routeCodes.includes(route.code)), `${route.code} should contain stop ${stopName}`);
  }
});

test('demo passengers use sample routes and seeded complaints are linked', () => {
  const routeCodes = new Set(demoData.routes.map((route) => route.code));
  const passengerIds = new Set(demoData.passengers.map((passenger) => passenger._id));
  for (const passenger of demoData.passengers) for (const routeCode of passenger.favoriteRouteCodes) assert.ok(routeCodes.has(routeCode));
  for (const complaint of demoData.complaints) assert.ok(passengerIds.has(complaint.passengerId));
});

test('passenger journey data supports RK Beach and Araku sample destination queries', () => {
  const coast = searchJourneys({ routes: demoData.routes, stops: demoData.stops, buses: demoData.buses, from: 'Visakhapatnam Railway Station', to: 'RK Beach' });
  assert.equal(coast.direct[0].segments[0].route.code, 'DEMO-VSK-COAST');
  assert.equal(coast.direct[0].segments[0].activeBus.busNumber, 'DEMO VSK 001');
  const araku = searchJourneys({ routes: demoData.routes, stops: demoData.stops, buses: demoData.buses, from: 'Visakhapatnam Railway Station', to: 'Araku' });
  assert.equal(araku.direct[0].segments[0].route.code, 'DEMO-VSK-ARAKU');
  assert.equal(araku.direct[0].segments[0].source, 'demo-calculation');
});

test('Andhra Pradesh intercity sample routes can form a Vijayawada to Kakinada transfer', () => {
  const journeys = searchJourneys({ routes: demoData.routes, stops: demoData.stops, buses: demoData.buses, from: 'Vijayawada', to: 'Kakinada' });
  assert.ok(journeys.alternatives.some((journey) => journey.segments.map((segment) => segment.route.code).join(' + ') === 'VJA-115 + RJY-072'));
  assert.ok(journeys.alternatives.every((journey) => journey.source === 'demo-calculation'));
});
