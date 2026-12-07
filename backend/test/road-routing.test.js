import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { demoData } from '../src/data/demo.data.js';
import { clearGoogleMapsCaches, encodePolyline } from '../src/services/googleMaps.service.js';
import { resolveRoadDistanceBetweenPoints, sortStopsByDistance } from '../src/services/geo.utils.js';
import { searchJourneysWithRoadRouting } from '../src/services/journey.service.js';
import { invokeApp } from './http-helper.mjs';

test('sortStopsByDistance labels radialSortKm explicitly as radial-sort-only, never road distance', () => {
  const ranked = sortStopsByDistance(demoData.stops, { lat: 18.08, lng: 82.66 }, { radiusKm: 50, limit: 5 });
  assert.ok(ranked.length >= 1);
  assert.equal(ranked[0].code, 'PDR-CBS');
  assert.equal(ranked[0].distanceBasis, 'radial-sort-only');
  assert.ok(Number.isFinite(ranked[0].radialSortKm));
});

test('resolveRoadDistanceBetweenPoints refuses to substitute straight-line Haversine when Google key is unset', async () => {
  const prevKey = process.env.GOOGLE_MAPS_SERVER_API_KEY;
  delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
  clearGoogleMapsCaches();

  try {
    const offCorridor = await resolveRoadDistanceBetweenPoints({
      origin: { lat: 18.0815, lng: 82.6612 },
      destination: { lat: 17.7231, lng: 83.3012 },
    });
    assert.equal(offCorridor.roadDistanceKm, null);
    assert.equal(offCorridor.distanceSource, 'unavailable-google-maps-key-required');
  } finally {
    if (prevKey !== undefined) process.env.GOOGLE_MAPS_SERVER_API_KEY = prevKey;
    clearGoogleMapsCaches();
  }
});

test('resolveRoadDistanceBetweenPoints and searchJourneysWithRoadRouting use Google Routes when configured', async () => {
  const prevKey = process.env.GOOGLE_MAPS_SERVER_API_KEY;
  process.env.GOOGLE_MAPS_SERVER_API_KEY = 'QA_ROUTES_TEST_KEY';
  clearGoogleMapsCaches();

  const encoded = encodePolyline([
    { lat: 18.08, lng: 82.66 },
    { lat: 17.83, lng: 82.94 },
    { lat: 17.7231, lng: 83.3012 },
  ]);

  const mockFetch = async () => new Response(JSON.stringify({
    routes: [
      {
        distanceMeters: 112_500,
        duration: '13200s',
        description: 'Ghat Road via Chodavaram',
        routeLabels: ['DEFAULT_ROUTE'],
        polyline: { encodedPolyline: encoded },
        legs: [],
      },
      {
        distanceMeters: 138_200,
        duration: '15600s',
        description: 'Via Narsipatnam',
        routeLabels: ['DEFAULT_ROUTE_ALTERNATE'],
        polyline: { encodedPolyline: encoded },
        legs: [],
      },
    ],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try {
    const road = await resolveRoadDistanceBetweenPoints({
      origin: { lat: 18.08, lng: 82.66 },
      destination: { lat: 17.7231, lng: 83.3012 },
    });
    assert.equal(road.roadDistanceKm, 112.5);
    assert.equal(road.durationMins, 220);
    assert.equal(road.distanceSource, 'google-routes');

    const journeys = await searchJourneysWithRoadRouting({
      routes: demoData.routes,
      buses: demoData.buses,
      stops: demoData.stops,
      trips: demoData.trips,
      from: 'Paderu',
      to: 'Visakhapatnam',
      sortBy: 'shortest_road',
    });
    assert.ok(journeys.direct.length >= 1);
    assert.equal(journeys.meta.distanceSource, 'google-routes');
    assert.equal(journeys.direct[0].distanceSource, 'google-routes');
    assert.ok(Array.isArray(journeys.roadAlternatives));
    assert.ok(journeys.direct[0].segments[0].activeBus);
    assert.equal(journeys.direct[0].segments[0].activeBus.gpsSource, 'simulated');
    assert.equal(journeys.direct[0].segments[0].activeBus.trackingStatus, 'simulated');
  } finally {
    globalThis.fetch = originalFetch;
    if (prevKey === undefined) delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
    else process.env.GOOGLE_MAPS_SERVER_API_KEY = prevKey;
    clearGoogleMapsCaches();
  }
});

test('GET /api/journeys/search supports coordinate snapping, sortBy, and corridor-polyline fallback without key', async () => {
  const prevKey = process.env.GOOGLE_MAPS_SERVER_API_KEY;
  process.env.GOOGLE_MAPS_SERVER_API_KEY = '';
  clearGoogleMapsCaches();
  try {
    const res = await invokeApp(app, {
      method: 'GET',
      url: '/api/journeys/search?from=Paderu&to=Visakhapatnam&sortBy=shortest_road&travelMode=DRIVE',
    });
    assert.equal(res.status, 200);
    assert.ok(res.json.direct.length >= 1);
    assert.equal(res.json.direct[0].distanceSource, 'corridor-polyline');
    assert.equal(res.json.meta.roadRouting.distanceSource, 'unavailable-google-maps-key-required');
    assert.ok(['schedule-matched', 'indicative-buffer'].includes(res.json.alternatives[0]?.waitBasis ?? 'indicative-buffer'));
  } finally {
    if (prevKey === undefined) delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
    else process.env.GOOGLE_MAPS_SERVER_API_KEY = prevKey;
    clearGoogleMapsCaches();
  }
});
