import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoogleMapsDirectionsUrl,
  decodeEncodedPolyline,
  isGoogleMapsConfigured,
  loadGoogleMapsApi,
} from '../src/lib/googleMaps.js';

test('isGoogleMapsConfigured returns false when VITE_GOOGLE_MAPS_API_KEY is absent', () => {
  assert.equal(isGoogleMapsConfigured(), false);
});

test('loadGoogleMapsApi rejects cleanly outside browser without throwing synchronously', async () => {
  await assert.rejects(() => loadGoogleMapsApi(), /requires a browser environment/);
});

test('decodeEncodedPolyline decodes Google encoded polyline strings cleanly', () => {
  const points = decodeEncodedPolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  assert.equal(points.length, 3);
  assert.ok(Math.abs(points[0].lat - 38.5) < 0.01);
  assert.ok(Math.abs(points[0].lng - (-120.2)) < 0.01);
  assert.deepEqual(decodeEncodedPolyline(''), []);
});

test('buildGoogleMapsDirectionsUrl encodes coordinates, names, and travel modes', () => {
  const url = buildGoogleMapsDirectionsUrl({
    origin: { lat: 18.0815, lng: 82.6612 },
    destination: { name: 'Visakhapatnam RTC Complex' },
    travelMode: 'WALK',
  });
  assert.match(url, /^https:\/\/www\.google\.com\/maps\/dir\/\?/);
  assert.match(url, /origin=18\.0815%2C82\.6612/);
  assert.match(url, /destination=Visakhapatnam\+RTC\+Complex/);
  assert.match(url, /travelmode=walking/);
});
