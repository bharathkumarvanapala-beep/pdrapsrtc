import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { app } from '../src/app.js';
import {
  buildGoogleMapsDirectionsUrl,
  clearGoogleMapsCaches,
  computeRoadRoute,
  decodePolyline,
  encodePolyline,
  searchPlaces,
} from '../src/services/googleMaps.service.js';
import { invokeApp } from './http-helper.mjs';

test('polyline encode/decode round-trip preserves Paderu-Visakhapatnam coordinates', () => {
  const original = [
    { lat: 18.0815, lng: 82.6612 },
    { lat: 17.8286, lng: 82.9367 },
    { lat: 17.7231, lng: 83.3012 },
  ];
  const encoded = encodePolyline(original);
  assert.ok(encoded.length > 5);
  const decoded = decodePolyline(encoded);
  assert.equal(decoded.length, original.length);
  for (let i = 0; i < original.length; i += 1) {
    assert.ok(Math.abs(decoded[i].lat - original[i].lat) < 1e-4);
    assert.ok(Math.abs(decoded[i].lng - original[i].lng) < 1e-4);
  }
});

test('maps endpoints never expose GOOGLE_MAPS_SERVER_API_KEY and fallback cleanly when unset', async () => {
  const prevKey = process.env.GOOGLE_MAPS_SERVER_API_KEY;
  process.env.GOOGLE_MAPS_SERVER_API_KEY = 'QA_SUPER_SECRET_SERVER_KEY';
  clearGoogleMapsCaches();

  try {
    const configRes = await invokeApp(app, { method: 'GET', url: '/api/maps/config' });
    assert.equal(configRes.status, 200);
    assert.equal(configRes.json.data.serverRoutesEnabled, true);
    assert.doesNotMatch(configRes.text, /QA_SUPER_SECRET_SERVER_KEY/);

    const placesNoGoogle = await invokeApp(app, { method: 'GET', url: '/api/maps/places?q=Paderu' });
    assert.equal(placesNoGoogle.status, 200);
    assert.ok(placesNoGoogle.json.data.some((p) => p.source === 'apsrtc-stop' && /Paderu/i.test(p.label)));
    assert.doesNotMatch(placesNoGoogle.text, /QA_SUPER_SECRET_SERVER_KEY/);
  } finally {
    if (prevKey === undefined) delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
    else process.env.GOOGLE_MAPS_SERVER_API_KEY = prevKey;
    clearGoogleMapsCaches();
  }

  try {
    process.env.GOOGLE_MAPS_SERVER_API_KEY = '';
    clearGoogleMapsCaches();

    const unconfigured = await computeRoadRoute({
      origin: { lat: 18.0815, lng: 82.6612 },
      destination: { lat: 17.7231, lng: 83.3012 },
    });
    assert.equal(unconfigured.available, false);
    assert.equal(unconfigured.distanceKm, null);
    assert.equal(unconfigured.distanceSource, 'unavailable-google-maps-key-required');
    assert.match(unconfigured.googleMapsDirectionsUrl, /^https:\/\/www\.google\.com\/maps\/dir\/\?/);

    const placeDetailUnconfigured = await invokeApp(app, { method: 'GET', url: '/api/maps/places/ChIJ123' });
    assert.equal(placeDetailUnconfigured.status, 503);
  } finally {
    if (prevKey === undefined) delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
    else process.env.GOOGLE_MAPS_SERVER_API_KEY = prevKey;
    clearGoogleMapsCaches();
  }
});

test('POST /api/maps/routes validates waypoints and travelMode', async () => {
  const badBody = await invokeApp(app, {
    method: 'POST',
    url: '/api/maps/routes',
    body: { origin: '', destination: { lat: 120, lng: 80 } },
  });
  assert.equal(badBody.status, 400);

  const badMode = await invokeApp(app, {
    method: 'POST',
    url: '/api/maps/routes',
    body: { origin: 'Paderu', destination: 'Visakhapatnam', travelMode: 'TELEPORT' },
  });
  assert.equal(badMode.status, 400);
});

test('computeRoadRoute and searchPlaces parse Google Routes/Places responses, support alternatives, and cache results', async () => {
  const prevKey = process.env.GOOGLE_MAPS_SERVER_API_KEY;
  process.env.GOOGLE_MAPS_SERVER_API_KEY = 'QA_MOCK_GOOGLE_KEY';
  clearGoogleMapsCaches();

  const encodedPrimary = encodePolyline([
    { lat: 18.0815, lng: 82.6612 },
    { lat: 17.9, lng: 82.95 },
    { lat: 17.7231, lng: 83.3012 },
  ]);
  const encodedAlt = encodePolyline([
    { lat: 18.0815, lng: 82.6612 },
    { lat: 17.6673, lng: 82.6122 },
    { lat: 17.7231, lng: 83.3012 },
  ]);

  let routeFetches = 0;
  const mockFetch = async (url, init) => {
    assert.equal(init.headers['X-Goog-Api-Key'], 'QA_MOCK_GOOGLE_KEY');
    if (url.includes('computeRoutes')) {
      routeFetches += 1;
      return new Response(JSON.stringify({
        routes: [
          {
            distanceMeters: 108_400,
            duration: '12600s',
            description: 'NH516E via Chodavaram',
            routeLabels: ['DEFAULT_ROUTE'],
            polyline: { encodedPolyline: encodedPrimary },
            legs: [{ steps: [{ distanceMeters: 5000, staticDuration: '420s', navigationInstruction: { instructions: 'Head east toward Chodavaram', maneuver: 'TURN_RIGHT' } }] }],
          },
          {
            distanceMeters: 132_000,
            duration: '15000s',
            description: 'Via Narsipatnam',
            routeLabels: ['DEFAULT_ROUTE_ALTERNATE'],
            polyline: { encodedPolyline: encodedAlt },
            legs: [],
          },
        ],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({
      suggestions: [
        { placePrediction: { placeId: 'ChIJ_PDR_1', structuredFormat: { mainText: { text: 'Paderu ITDA Office' }, secondaryText: { text: 'ASR District, AP' } } } },
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const first = await computeRoadRoute({
      origin: { lat: 18.0815, lng: 82.6612 },
      destination: { lat: 17.7231, lng: 83.3012 },
      travelMode: 'DRIVE',
      alternatives: true,
      fetchImpl: mockFetch,
    });
    assert.equal(first.available, true);
    assert.equal(first.distanceSource, 'google-routes');
    assert.equal(first.distanceKm, 108.4);
    assert.equal(first.durationMins, 210);
    assert.equal(first.alternatives.length, 1);
    assert.equal(first.alternatives[0].distanceKm, 132);
    assert.equal(first.steps.length, 1);
    assert.equal(first.cached, false);

    // Road distance must exceed straight-line distance (~78 km)
    assert.ok(first.distanceKm > 85);

    const second = await computeRoadRoute({
      origin: { lat: 18.0815, lng: 82.6612 },
      destination: { lat: 17.7231, lng: 83.3012 },
      travelMode: 'DRIVE',
      alternatives: true,
      fetchImpl: mockFetch,
    });
    assert.equal(second.cached, true);
    assert.equal(routeFetches, 1);

    const places = await searchPlaces({
      query: 'Paderu',
      stops: [{ _id: 'stop-pdr', code: 'PDR-CBS', name: 'Paderu Bus Station', city: 'Paderu', location: { lat: 18.08, lng: 82.66 }, isHub: true }],
      fetchImpl: mockFetch,
    });
    assert.equal(places.placesProvider, 'apsrtc+google');
    assert.equal(places.places[0].source, 'apsrtc-stop');
    assert.ok(places.places.some((p) => p.source === 'google-places' && p.placeId === 'ChIJ_PDR_1'));

    const url = buildGoogleMapsDirectionsUrl({ origin: 'Paderu', destination: 'Visakhapatnam', travelMode: 'TRANSIT' });
    assert.match(url, /travelmode=transit/);
  } finally {
    if (prevKey === undefined) delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
    else process.env.GOOGLE_MAPS_SERVER_API_KEY = prevKey;
    clearGoogleMapsCaches();
  }
});

test('frontend never references GOOGLE_MAPS_SERVER_API_KEY or GPS_INGEST_API_KEY', async () => {
  const apiJs = await readFile(resolve('frontend/src/lib/api.js'), 'utf8');
  assert.doesNotMatch(apiJs, /GOOGLE_MAPS_SERVER_API_KEY|GPS_INGEST_API_KEY/);
});
