import {
  computeRoadRoute,
  decodePolyline,
  isServerGoogleMapsEnabled,
} from './googleMaps.service.js';

const radians = (degrees) => (degrees * Math.PI) / 180;

export function hasValidCoordinates(point) {
  return Boolean(point && Number.isFinite(point.lat) && Number.isFinite(point.lng));
}

/**
 * Radial great-circle Haversine distance (in km).
 * Use ONLY for radial nearby-stop sorting or polyline chord projection —
 * NEVER present this as a road distance.
 */
export function distanceKm(from, to) {
  if (!hasValidCoordinates(from) || !hasValidCoordinates(to)) return null;
  const earthRadiusKm = 6371;
  const latDelta = radians(to.lat - from.lat);
  const lngDelta = radians(to.lng - from.lng);
  const value =
    Math.sin(latDelta / 2) ** 2 +
    Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.sin(lngDelta / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

export const radialDistanceKm = distanceKm;

export function routeDistances(path = []) {
  if (!Array.isArray(path) || path.length < 2) return { segments: [], totalKm: 0 };
  const segments = path.slice(1).map((point, index) => distanceKm(path[index], point) ?? 0);
  const totalKm = segments.reduce((sum, segment) => sum + segment, 0);
  return { segments, totalKm };
}

export function routeLengthKm(path = []) {
  return routeDistances(path).totalKm;
}

export function routeProgressKm(path = [], coordinate) {
  if (!hasValidCoordinates(coordinate) || !Array.isArray(path) || path.length < 2) return 0;
  const { segments } = routeDistances(path);
  let cumulativeKm = 0;
  let bestProgressKm = 0;
  let bestDistanceKm = Number.POSITIVE_INFINITY;

  for (let index = 0; index < path.length - 1; index++) {
    const start = path[index];
    const end = path[index + 1];
    if (!hasValidCoordinates(start) || !hasValidCoordinates(end)) {
      cumulativeKm += segments[index] ?? 0;
      continue;
    }
    const meanLat = radians((start.lat + end.lat + coordinate.lat) / 3);
    const scaleX = Math.cos(meanLat);
    const dx = (end.lng - start.lng) * scaleX;
    const dy = end.lat - start.lat;
    const px = (coordinate.lng - start.lng) * scaleX;
    const py = coordinate.lat - start.lat;
    const denominator = dx * dx + dy * dy;
    const proportion = denominator === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / denominator));
    const projection = {
      lat: start.lat + (end.lat - start.lat) * proportion,
      lng: start.lng + (end.lng - start.lng) * proportion,
    };
    const crossTrackDistance = distanceKm(coordinate, projection) ?? Number.POSITIVE_INFINITY;
    if (crossTrackDistance < bestDistanceKm) {
      bestDistanceKm = crossTrackDistance;
      bestProgressKm = cumulativeKm + (segments[index] ?? 0) * proportion;
    }
    cumulativeKm += segments[index] ?? 0;
  }

  return bestProgressKm;
}

export function sortStopsByDistance(stops = [], location, { radiusKm = null, limit = 50 } = {}) {
  if (!hasValidCoordinates(location)) return stops;
  const within = stops
    .map((stop) => {
      const dist = distanceKm(location, stop.location);
      if (dist == null) return null;
      const radialSortKm = Math.round(dist * 10) / 10;
      return {
        ...stop,
        radialSortKm,
        distanceKm: radialSortKm,
        distanceBasis: 'radial-sort-only',
      };
    })
    .filter((stop) => stop != null && (radiusKm == null || stop.radialSortKm <= radiusKm))
    .sort((left, right) => left.radialSortKm - right.radialSortKm);
  return Number.isFinite(limit) && limit > 0 ? within.slice(0, limit) : within;
}

export function getCorridorPath(route) {
  if (!route) return { path: [], distanceSource: 'unavailable-google-maps-key-required' };
  if (typeof route.encodedPolyline === 'string' && route.encodedPolyline.trim()) {
    const decoded = decodePolyline(route.encodedPolyline);
    if (decoded.length >= 2) {
      return { path: decoded, distanceSource: 'google-routes' };
    }
  }
  if (Array.isArray(route.path) && route.path.length >= 2) {
    return { path: route.path, distanceSource: 'corridor-polyline' };
  }
  return { path: [], distanceSource: 'unavailable-google-maps-key-required' };
}

export function corridorSegmentMetrics(route, startIndex, endIndex) {
  const lo = Math.min(startIndex, endIndex);
  const hi = Math.max(startIndex, endIndex);
  const totalStops = Math.max(1, (route?.stops?.length ?? 1) - 1);
  const span = Math.max(0, hi - lo);
  const ratio = span / totalStops;

  const { path, distanceSource } = getCorridorPath(route);
  const verifiedTotal = Number.isFinite(route?.roadDistanceKm) && route.roadDistanceKm > 0
    ? route.roadDistanceKm
    : Number.isFinite(route?.distanceKm) && route.distanceKm > 0
      ? route.distanceKm
      : null;

  if (path.length >= 2 && Array.isArray(route?.path) && route.path.length === route?.stops?.length) {
    const { segments, totalKm } = routeDistances(route.path);
    const sliceKm = segments.slice(lo, hi).reduce((total, value) => total + value, 0);
    if (verifiedTotal != null && totalKm > 0) {
      const scaledKm = Math.round(((verifiedTotal * sliceKm) / totalKm) * 10) / 10;
      return {
        roadDistanceKm: scaledKm,
        distanceSource: route?.distanceSource === 'google-routes' ? 'google-routes' : 'corridor-polyline',
        path: route.path.slice(lo, hi + 1),
      };
    }
    if (sliceKm > 0) {
      return {
        roadDistanceKm: Math.round(sliceKm * 10) / 10,
        distanceSource,
        path: route.path.slice(lo, hi + 1),
      };
    }
  }

  if (verifiedTotal != null && span > 0) {
    return {
      roadDistanceKm: Math.round(verifiedTotal * ratio * 10) / 10,
      distanceSource: route?.distanceSource === 'google-routes' ? 'google-routes' : 'corridor-polyline',
      path,
    };
  }

  return {
    roadDistanceKm: null,
    distanceSource: 'unavailable-google-maps-key-required',
    path: [],
  };
}

export async function resolveRoadDistanceBetweenPoints({
  origin,
  destination,
  corridorRoute = null,
  startIndex = 0,
  endIndex = 0,
  travelMode = 'DRIVE',
  alternatives = false,
} = {}) {
  if (isServerGoogleMapsEnabled()) {
    const computed = await computeRoadRoute({
      origin,
      destination,
      travelMode,
      alternatives,
    });
    if (computed.available && Number.isFinite(computed.distanceKm)) {
      return {
        available: true,
        roadDistanceKm: computed.distanceKm,
        durationMins: computed.durationMins,
        distanceSource: 'google-routes',
        encodedPolyline: computed.encodedPolyline,
        path: computed.path,
        steps: computed.steps,
        alternatives: computed.alternatives ?? [],
        googleMapsDirectionsUrl: computed.googleMapsDirectionsUrl,
      };
    }
  }

  if (corridorRoute) {
    const corridor = corridorSegmentMetrics(corridorRoute, startIndex, endIndex);
    if (corridor.roadDistanceKm != null) {
      return {
        available: true,
        roadDistanceKm: corridor.roadDistanceKm,
        durationMins: null,
        distanceSource: corridor.distanceSource,
        encodedPolyline: corridorRoute.encodedPolyline ?? null,
        path: corridor.path,
        steps: [],
        alternatives: [],
        googleMapsDirectionsUrl: null,
      };
    }
  }

  return {
    available: false,
    roadDistanceKm: null,
    durationMins: null,
    distanceSource: 'unavailable-google-maps-key-required',
    encodedPolyline: null,
    path: [],
    steps: [],
    alternatives: [],
    googleMapsDirectionsUrl: null,
  };
}
