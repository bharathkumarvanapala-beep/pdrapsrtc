import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExternalGoogleMapsDirectionsUrl,
  buildFollowJourneyState,
  buildMultiLegPolylines,
  distanceKm,
  formatDistanceSourceLabel,
  formatFareRange,
  formatGpsBadge,
  getDemoReservationStore,
  nearestStops,
  routeProgressPercent,
} from '../src/features/passenger/passengerUtils.js';

test('distance and nearby stop ranking use sample coordinates', () => {
  const user = { lat: 16.5062, lng: 80.648 };
  const stops = [
    { name: 'Mangalagiri', location: { lat: 16.43, lng: 80.56 } },
    { name: 'Vijayawada Bus Station', location: { lat: 16.5062, lng: 80.648 } },
  ];
  assert.equal(distanceKm(user, stops[1].location), 0);
  assert.equal(nearestStops(stops, user)[0].name, 'Vijayawada Bus Station');
  assert.deepEqual(nearestStops(stops, null), []);
});

test('journey progress respects route direction and clamps to 0–100', () => {
  const route = { distanceKm: 100 };
  assert.equal(routeProgressPercent({ location: { progressKm: 40, direction: 1 } }, route), 40);
  assert.equal(routeProgressPercent({ location: { progressKm: 40, direction: -1 } }, route), 60);
  assert.equal(routeProgressPercent({ location: { progressKm: 140 } }, route), 100);
  assert.equal(routeProgressPercent(null, route), 0);
});

test('formatFareRange formats indicative ranges, single fares, and missing data honestly', () => {
  assert.equal(formatFareRange(null), 'Fare not published');
  assert.equal(formatFareRange({ min: 150, max: 150 }), '~₹150 (indicative)');
  assert.equal(formatFareRange({ min: 150, max: 260 }), '~₹150–₹260 (indicative)');
  assert.equal(formatFareRange({ estimatedInr: 185 }), '~₹185 (indicative)');
  assert.equal(formatFareRange({}), 'Confirm fare on apsrtconline.in');
});

test('buildMultiLegPolylines builds distinct solid and dashed legs and ignores incomplete paths', () => {
  const journey = {
    segments: [
      {
        from: 'Paderu',
        to: 'Visakhapatnam',
        route: { code: 'PDR-VSK-01', name: 'Paderu - Vizag', path: [{ lat: 18.08, lng: 82.66 }, { lat: 17.72, lng: 83.3 }] },
      },
      {
        from: 'Visakhapatnam',
        to: 'Vijayawada',
        route: { code: 'VJA-064', name: 'Vizag - Vijayawada', path: [{ lat: 17.72, lng: 83.3 }, { lat: 16.5, lng: 80.64 }] },
      },
      {
        from: 'Broken',
        to: 'Nowhere',
        route: { code: 'BAD', name: 'Bad', path: [{ lat: 16.5, lng: 80.64 }] },
      },
    ],
  };
  const polylines = buildMultiLegPolylines(journey);
  assert.equal(polylines.length, 2);
  assert.equal(polylines[0].dashArray, undefined);
  assert.equal(polylines[1].dashArray, '8 6');
  assert.match(polylines[0].label, /Leg 1: Paderu - Vizag/);
  assert.deepEqual(buildMultiLegPolylines(null), []);
});

test('buildFollowJourneyState selects active bus segment and returns null without active bus', () => {
  assert.equal(buildFollowJourneyState({ journey: { segments: [{ activeBus: null }] } }), null);
  const followed = buildFollowJourneyState({
    journey: {
      segments: [
        { from: 'Paderu', to: 'Visakhapatnam', activeBus: null },
        { from: 'Visakhapatnam', to: 'Vijayawada', activeBus: { busId: 'bus-09', busNumber: 'AP 16 Z 6402' } },
      ],
    },
    origin: 'Paderu',
    destination: 'Vijayawada',
  });
  assert.equal(followed.busId, 'bus-09');
  assert.equal(followed.activeSegmentIndex, 1);
  assert.equal(followed.origin, 'Paderu');
  assert.equal(followed.destination, 'Vijayawada');
});

test('getDemoReservationStore safely handles missing or malformed localStorage', () => {
  assert.deepEqual(getDemoReservationStore(), []);
});

test('formatDistanceSourceLabel, buildExternalGoogleMapsDirectionsUrl, and formatGpsBadge format road & telemetry labels cleanly', () => {
  assert.match(formatDistanceSourceLabel('google-routes'), /Google Maps/i);
  assert.match(formatDistanceSourceLabel('corridor-polyline'), /Corridor/i);
  assert.match(formatDistanceSourceLabel('unavailable-google-maps-key-required'), /unavailable|key/i);

  const dirUrl = buildExternalGoogleMapsDirectionsUrl({
    origin: { lat: 18.08, lng: 82.66 },
    destination: { name: 'Paderu Bus Station' },
    travelMode: 'WALK',
  });
  assert.match(dirUrl, /^https:\/\/www\.google\.com\/maps\/dir\/\?/);
  assert.match(dirUrl, /travelmode=walking/);

  const liveBadge = formatGpsBadge({ gpsSource: 'authorized-gps', trackingStatus: 'live' });
  const simBadge = formatGpsBadge({ gpsSource: 'simulated', trackingStatus: 'simulated' });
  assert.match(liveBadge.text, /LIVE|AUTHORIZED/i);
  assert.match(simBadge.text, /SIMULATED/i);
});
