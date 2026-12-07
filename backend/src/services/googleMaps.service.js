import { env } from '../config/env.js';

const ROUTES_API_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const PLACES_AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete';
const PLACES_DETAIL_BASE_URL = 'https://places.googleapis.com/v1/places';

const ROUTES_FIELD_MASK = [
  'routes.distanceMeters',
  'routes.duration',
  'routes.staticDuration',
  'routes.description',
  'routes.routeLabels',
  'routes.polyline.encodedPolyline',
  'routes.legs.distanceMeters',
  'routes.legs.duration',
  'routes.legs.polyline.encodedPolyline',
  'routes.legs.steps.distanceMeters',
  'routes.legs.steps.staticDuration',
  'routes.legs.steps.navigationInstruction',
  'routes.legs.steps.startLocation',
  'routes.legs.steps.endLocation',
].join(',');

const DEFAULT_ROUTES_CACHE_TTL_MS = 5 * 60_000;
const DEFAULT_PLACES_CACHE_TTL_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 500;

const AP_BOUNDS = {
  low: { latitude: 12.6, longitude: 76.7 },
  high: { latitude: 19.2, longitude: 84.8 },
};

const routesCache = new Map();
const placesCache = new Map();
const placeDetailsCache = new Map();

export function getServerGoogleMapsApiKey() {
  return String(process.env.GOOGLE_MAPS_SERVER_API_KEY ?? env.GOOGLE_MAPS_SERVER_API_KEY ?? '').trim();
}

export function isServerGoogleMapsEnabled() {
  return Boolean(getServerGoogleMapsApiKey());
}

export function getPublicMapsConfig() {
  const serverRoutesEnabled = isServerGoogleMapsEnabled();
  const googleMapsBrowserEnabled = Boolean(
    String(env.VITE_GOOGLE_MAPS_API_KEY ?? process.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim(),
  );
  return {
    provider: googleMapsBrowserEnabled || serverRoutesEnabled ? 'google' : 'leaflet',
    googleMapsBrowserEnabled,
    serverRoutesEnabled,
    placesEnabled: serverRoutesEnabled || googleMapsBrowserEnabled,
    fallbackProvider: 'leaflet',
  };
}

export function clearGoogleMapsCaches() {
  routesCache.clear();
  placesCache.clear();
  placeDetailsCache.clear();
}

function getCached(cache, key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(cache, key, value, ttlMs) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function decodePolyline(encoded) {
  if (typeof encoded !== 'string' || !encoded.length) return [];
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte;
    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    const decodedLat = Number((lat / 1e5).toFixed(6));
    const decodedLng = Number((lng / 1e5).toFixed(6));
    if (Number.isFinite(decodedLat) && Number.isFinite(decodedLng)) {
      points.push({ lat: decodedLat, lng: decodedLng });
    }
  }
  return points;
}

export function encodePolyline(points = []) {
  if (!Array.isArray(points) || !points.length) return '';
  let lastLat = 0;
  let lastLng = 0;
  let output = '';

  const encodeValue = (num) => {
    let val = num < 0 ? ~(num << 1) : num << 1;
    let chunk = '';
    while (val >= 0x20) {
      chunk += String.fromCharCode((0x20 | (val & 0x1f)) + 63);
      val >>= 5;
    }
    chunk += String.fromCharCode(val + 63);
    return chunk;
  };

  for (const point of points) {
    const rawLat = Array.isArray(point) ? point[0] : point?.lat;
    const rawLng = Array.isArray(point) ? point[1] : point?.lng;
    if (!Number.isFinite(rawLat) || !Number.isFinite(rawLng)) continue;
    const scaledLat = Math.round(rawLat * 1e5);
    const scaledLng = Math.round(rawLng * 1e5);
    output += encodeValue(scaledLat - lastLat);
    output += encodeValue(scaledLng - lastLng);
    lastLat = scaledLat;
    lastLng = scaledLng;
  }
  return output;
}

function parseDurationSeconds(durationValue) {
  if (typeof durationValue === 'number' && Number.isFinite(durationValue)) {
    return Math.max(0, Math.round(durationValue));
  }
  if (typeof durationValue !== 'string') return null;
  const match = durationValue.trim().match(/^(\d+(?:\.\d+)?)s$/i);
  if (!match) return null;
  return Math.max(0, Math.round(Number(match[1])));
}

export function normalizeTravelMode(mode = 'DRIVE') {
  const upper = String(mode ?? 'DRIVE').trim().toUpperCase();
  if (upper === 'WALK' || upper === 'WALKING') return 'WALK';
  if (upper === 'TWO_WHEELER' || upper === 'BIKE') return 'TWO_WHEELER';
  if (upper === 'TRANSIT' || upper === 'BUS') return 'TRANSIT';
  if (upper === 'BICYCLE' || upper === 'BICYCLING') return 'BICYCLE';
  return 'DRIVE';
}

function toDirectionsUrlParam(waypoint) {
  if (!waypoint) return '';
  if (typeof waypoint === 'string') return waypoint.trim();
  if (Number.isFinite(waypoint.lat) && Number.isFinite(waypoint.lng)) {
    return `${waypoint.lat},${waypoint.lng}`;
  }
  if (waypoint.location && Number.isFinite(waypoint.location.lat) && Number.isFinite(waypoint.location.lng)) {
    return `${waypoint.location.lat},${waypoint.location.lng}`;
  }
  if (typeof waypoint.address === 'string' && waypoint.address.trim()) return waypoint.address.trim();
  if (typeof waypoint.name === 'string' && waypoint.name.trim()) return waypoint.name.trim();
  return '';
}

export function buildGoogleMapsDirectionsUrl({ origin, destination, travelMode = 'DRIVE' } = {}) {
  const params = new URLSearchParams({ api: '1' });
  const originStr = toDirectionsUrlParam(origin);
  const destStr = toDirectionsUrlParam(destination);
  if (originStr) params.set('origin', originStr);
  if (destStr) params.set('destination', destStr);
  const modeMap = {
    DRIVE: 'driving',
    WALK: 'walking',
    TWO_WHEELER: 'driving',
    TRANSIT: 'transit',
    BICYCLE: 'bicycling',
  };
  params.set('travelmode', modeMap[normalizeTravelMode(travelMode)] ?? 'driving');
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function toRoutesWaypoint(input) {
  if (!input) return null;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    return trimmed ? { address: trimmed } : null;
  }
  if (typeof input.placeId === 'string' && input.placeId.trim()) {
    return { placeId: input.placeId.trim() };
  }
  const lat = Number(input.lat ?? input.location?.lat);
  const lng = Number(input.lng ?? input.location?.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return { location: { latLng: { latitude: lat, longitude: lng } } };
  }
  if (typeof input.address === 'string' && input.address.trim()) {
    return { address: input.address.trim() };
  }
  if (typeof input.name === 'string' && input.name.trim()) {
    return { address: `${input.name.trim()}, Andhra Pradesh, India` };
  }
  return null;
}

function normalizeSteps(route) {
  const legs = Array.isArray(route?.legs) ? route.legs : [];
  const steps = [];
  for (const leg of legs) {
    const legSteps = Array.isArray(leg?.steps) ? leg.steps : [];
    for (const step of legSteps) {
      const distanceMeters = Number(step?.distanceMeters);
      const durationSeconds = parseDurationSeconds(step?.staticDuration);
      const startLatLng = step?.startLocation?.latLng;
      const endLatLng = step?.endLocation?.latLng;
      steps.push({
        instruction: step?.navigationInstruction?.instructions ?? '',
        maneuver: step?.navigationInstruction?.maneuver ?? '',
        distanceMeters: Number.isFinite(distanceMeters) ? distanceMeters : null,
        durationSeconds,
        startLocation: startLatLng ? { lat: startLatLng.latitude, lng: startLatLng.longitude } : null,
        endLocation: endLatLng ? { lat: endLatLng.latitude, lng: endLatLng.longitude } : null,
      });
    }
  }
  return steps;
}

function normalizeComputedRoute(route, index = 0) {
  const distanceMeters = Number(route?.distanceMeters);
  const distanceKm = Number.isFinite(distanceMeters) ? Math.round((distanceMeters / 1000) * 10) / 10 : null;
  const durationSeconds = parseDurationSeconds(route?.duration ?? route?.staticDuration);
  const durationMins = durationSeconds != null ? Math.max(1, Math.round(durationSeconds / 60)) : null;
  const encodedPolyline = route?.polyline?.encodedPolyline ?? null;
  const path = encodedPolyline ? decodePolyline(encodedPolyline) : [];

  return {
    index,
    summary: route?.description || (index === 0 ? 'Recommended road route' : `Alternative route ${index}`),
    routeLabels: Array.isArray(route?.routeLabels) ? route.routeLabels : [],
    distanceMeters: Number.isFinite(distanceMeters) ? distanceMeters : null,
    distanceKm,
    durationSeconds,
    durationMins,
    encodedPolyline,
    path,
    steps: normalizeSteps(route),
    distanceSource: 'google-routes',
  };
}

function unavailableRouteResult({ origin, destination, travelMode, distanceSource, reason }) {
  return {
    available: false,
    provider: 'fallback',
    distanceSource,
    travelMode: normalizeTravelMode(travelMode),
    distanceKm: null,
    distanceMeters: null,
    durationMins: null,
    durationSeconds: null,
    summary: null,
    routeLabels: [],
    encodedPolyline: null,
    path: [],
    steps: [],
    alternatives: [],
    googleMapsDirectionsUrl: buildGoogleMapsDirectionsUrl({ origin, destination, travelMode }),
    reason,
  };
}

export async function computeRoadRoute({
  origin,
  destination,
  intermediates = [],
  travelMode = 'DRIVE',
  alternatives = true,
  routingPreference = 'TRAFFIC_AWARE',
  fetchImpl = globalThis.fetch,
  timeoutMs = 6000,
  cacheTtlMs = DEFAULT_ROUTES_CACHE_TTL_MS,
} = {}) {
  const normalizedMode = normalizeTravelMode(travelMode);
  const originWaypoint = toRoutesWaypoint(origin);
  const destinationWaypoint = toRoutesWaypoint(destination);
  if (!originWaypoint || !destinationWaypoint) {
    return unavailableRouteResult({
      origin,
      destination,
      travelMode: normalizedMode,
      distanceSource: 'unavailable-invalid-waypoints',
      reason: 'Valid origin and destination coordinates, placeId, or address are required.',
    });
  }

  const apiKey = getServerGoogleMapsApiKey();
  if (!apiKey) {
    return unavailableRouteResult({
      origin,
      destination,
      travelMode: normalizedMode,
      distanceSource: 'unavailable-google-maps-key-required',
      reason: 'GOOGLE_MAPS_SERVER_API_KEY is not configured.',
    });
  }

  const intermediateWaypoints = (Array.isArray(intermediates) ? intermediates : [])
    .map(toRoutesWaypoint)
    .filter(Boolean);

  const canComputeAlternatives =
    Boolean(alternatives) &&
    intermediateWaypoints.length === 0 &&
    (normalizedMode === 'DRIVE' || normalizedMode === 'TWO_WHEELER');

  const cacheKey = JSON.stringify({
    origin: originWaypoint,
    destination: destinationWaypoint,
    intermediates: intermediateWaypoints,
    travelMode: normalizedMode,
    alternatives: canComputeAlternatives,
  });

  const cached = getCached(routesCache, cacheKey);
  if (cached) return { ...cached, cached: true };

  const body = {
    origin: originWaypoint,
    destination: destinationWaypoint,
    travelMode: normalizedMode,
    computeAlternativeRoutes: canComputeAlternatives,
    languageCode: 'en-IN',
    units: 'METRIC',
  };

  if (intermediateWaypoints.length) {
    body.intermediates = intermediateWaypoints;
  }
  if (normalizedMode === 'DRIVE' || normalizedMode === 'TWO_WHEELER') {
    body.routingPreference = routingPreference;
  }

  try {
    const response = await fetchImpl(ROUTES_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': ROUTES_FIELD_MASK,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      return unavailableRouteResult({
        origin,
        destination,
        travelMode: normalizedMode,
        distanceSource: 'unavailable-google-maps-error',
        reason: `Google Routes API returned status ${response.status}.`,
      });
    }

    const payload = await response.json();
    const rawRoutes = Array.isArray(payload?.routes) ? payload.routes : [];
    if (!rawRoutes.length) {
      return unavailableRouteResult({
        origin,
        destination,
        travelMode: normalizedMode,
        distanceSource: 'unavailable-no-road-route',
        reason: 'Google Routes API returned no routes for these points.',
      });
    }

    const normalized = rawRoutes.map((route, idx) => normalizeComputedRoute(route, idx));
    const [primary, ...altRoutes] = normalized;

    const result = {
      available: true,
      provider: 'google-routes',
      distanceSource: 'google-routes',
      travelMode: normalizedMode,
      distanceKm: primary.distanceKm,
      distanceMeters: primary.distanceMeters,
      durationMins: primary.durationMins,
      durationSeconds: primary.durationSeconds,
      summary: primary.summary,
      routeLabels: primary.routeLabels,
      encodedPolyline: primary.encodedPolyline,
      path: primary.path,
      steps: primary.steps,
      alternatives: altRoutes,
      googleMapsDirectionsUrl: buildGoogleMapsDirectionsUrl({ origin, destination, travelMode: normalizedMode }),
      cached: false,
    };

    setCached(routesCache, cacheKey, result, cacheTtlMs);
    return result;
  } catch {
    return unavailableRouteResult({
      origin,
      destination,
      travelMode: normalizedMode,
      distanceSource: 'unavailable-google-maps-error',
      reason: 'Google Routes API request failed or timed out.',
    });
  }
}

function rankLocalStops(stops = [], query = '', limit = 8) {
  const q = String(query ?? '').trim().toLowerCase();
  const scored = [];
  for (const stop of stops) {
    const name = String(stop.name ?? '');
    const code = String(stop.code ?? '');
    const city = String(stop.city ?? '');
    const mandal = String(stop.mandal ?? '');
    const district = String(stop.district ?? '');
    const fields = [name, code, city, mandal, district].map((v) => v.toLowerCase());

    let score = 0;
    if (!q) {
      score = stop.isHub ? 10 : 1;
    } else if (name.toLowerCase() === q || code.toLowerCase() === q) {
      score = 100;
    } else if (name.toLowerCase().startsWith(q) || code.toLowerCase().startsWith(q)) {
      score = 75;
    } else if (fields.some((field) => field.startsWith(q))) {
      score = 55;
    } else if (fields.some((field) => field.includes(q))) {
      score = 35;
    }

    if (score > 0) {
      if (stop.isHub) score += 5;
      scored.push({ stop, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || String(a.stop.name).localeCompare(String(b.stop.name)));

  return scored.slice(0, limit).map(({ stop }) => ({
    id: stop._id ?? stop.code ?? stop.name,
    label: stop.name,
    secondaryText: [stop.city, stop.mandal, stop.district].filter(Boolean).join(' · '),
    source: 'apsrtc-stop',
    stopCode: stop.code ?? null,
    lat: Number.isFinite(stop.location?.lat) ? stop.location.lat : null,
    lng: Number.isFinite(stop.location?.lng) ? stop.location.lng : null,
    isHub: Boolean(stop.isHub),
    routeCodes: Array.isArray(stop.routeCodes) ? stop.routeCodes : [],
  }));
}

export async function searchPlaces({
  query = '',
  lat = null,
  lng = null,
  stops = [],
  limit = 10,
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
  cacheTtlMs = DEFAULT_PLACES_CACHE_TTL_MS,
} = {}) {
  const safeLimit = Math.min(Math.max(1, Number(limit) || 10), 20);
  const trimmedQuery = String(query ?? '').trim();
  const localMatches = rankLocalStops(stops, trimmedQuery, safeLimit);

  const apiKey = getServerGoogleMapsApiKey();
  if (!apiKey || trimmedQuery.length < 2) {
    return {
      places: localMatches,
      placesProvider: apiKey ? 'apsrtc+google' : 'apsrtc-only',
    };
  }

  const hasBiasPoint = Number.isFinite(lat) && Number.isFinite(lng);
  const cacheKey = JSON.stringify({
    q: trimmedQuery.toLowerCase(),
    lat: hasBiasPoint ? Number(lat.toFixed(2)) : null,
    lng: hasBiasPoint ? Number(lng.toFixed(2)) : null,
  });

  let googlePredictions = getCached(placesCache, cacheKey);
  if (!googlePredictions) {
    const requestBody = {
      input: trimmedQuery,
      includedRegionCodes: ['IN'],
      languageCode: 'en',
      locationBias: hasBiasPoint
        ? { circle: { center: { latitude: lat, longitude: lng }, radius: 50_000 } }
        : { rectangle: AP_BOUNDS },
    };

    try {
      const response = await fetchImpl(PLACES_AUTOCOMPLETE_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.ok) {
        const payload = await response.json();
        const suggestions = Array.isArray(payload?.suggestions) ? payload.suggestions : [];
        googlePredictions = suggestions
          .map((item) => item?.placePrediction)
          .filter((pred) => pred?.placeId)
          .map((pred) => ({
            id: pred.placeId,
            placeId: pred.placeId,
            label: pred.structuredFormat?.mainText?.text ?? pred.text?.text ?? '',
            secondaryText: pred.structuredFormat?.secondaryText?.text ?? '',
            fullText: pred.text?.text ?? '',
            source: 'google-places',
            stopCode: null,
            lat: null,
            lng: null,
            isHub: false,
          }))
          .filter((item) => item.label);
        setCached(placesCache, cacheKey, googlePredictions, cacheTtlMs);
      } else {
        googlePredictions = [];
      }
    } catch {
      googlePredictions = [];
    }
  }

  const seenLabels = new Set(localMatches.map((item) => item.label.toLowerCase()));
  const merged = [...localMatches];
  for (const prediction of googlePredictions) {
    if (merged.length >= safeLimit) break;
    if (!seenLabels.has(prediction.label.toLowerCase())) {
      seenLabels.add(prediction.label.toLowerCase());
      merged.push(prediction);
    }
  }

  return {
    places: merged.slice(0, safeLimit),
    placesProvider: 'apsrtc+google',
  };
}

export async function getPlaceDetails({
  placeId,
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
  cacheTtlMs = DEFAULT_PLACES_CACHE_TTL_MS,
} = {}) {
  const cleanId = String(placeId ?? '').trim();
  if (!cleanId) return null;

  const cached = getCached(placeDetailsCache, cleanId);
  if (cached) return cached;

  const apiKey = getServerGoogleMapsApiKey();
  if (!apiKey) return null;

  try {
    const response = await fetchImpl(`${PLACES_DETAIL_BASE_URL}/${encodeURIComponent(cleanId)}`, {
      method: 'GET',
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'id,displayName,formattedAddress,location',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    const payload = await response.json();
    const lat = Number(payload?.location?.latitude);
    const lng = Number(payload?.location?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const details = {
      id: payload.id ?? cleanId,
      placeId: payload.id ?? cleanId,
      label: payload.displayName?.text ?? payload.formattedAddress ?? cleanId,
      formattedAddress: payload.formattedAddress ?? '',
      lat,
      lng,
      source: 'google-places',
    };
    setCached(placeDetailsCache, cleanId, details, cacheTtlMs);
    return details;
  } catch {
    return null;
  }
}
