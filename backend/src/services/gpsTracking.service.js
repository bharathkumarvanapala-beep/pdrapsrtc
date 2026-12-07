import { timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { estimateEtaMinutes, estimateStopEtas } from './eta.service.js';
import { distanceKm, hasValidCoordinates, routeProgressKm } from './geo.utils.js';
import { emitBusGpsUpdate } from './realtime.service.js';
import { createRecord, getRecord, listRecords, updateRecord } from './repository.js';

export const CANONICAL_GPS_SOURCES = ['simulated', 'crew-gps', 'authorized-gps', 'obu-telemetry', 'none'];
export const LIVE_REPORTED_SOURCES = new Set(['crew-gps', 'authorized-gps', 'obu-telemetry']);
export const OFFICIAL_GPS_SOURCES = new Set(['authorized-gps', 'obu-telemetry']);

const MAX_PAST_INGEST_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_FUTURE_DRIFT_MS = 60 * 1000;
const MAX_ACCURACY_METERS = 2000;
const MAX_PLAUSIBLE_JUMP_SPEED_KPH = 180;

function createHttpError(message, statusCode = 400, details) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (details) error.details = details;
  return error;
}

export function normalizeGpsSource(rawSource, hasCoords = true) {
  if (!rawSource) return hasCoords ? 'simulated' : 'none';
  if (rawSource === 'authorized-system') return 'authorized-gps';
  if (rawSource === 'crew-live') return 'crew-gps';
  if (CANONICAL_GPS_SOURCES.includes(rawSource)) return rawSource;
  return hasCoords ? 'simulated' : 'none';
}

export function isLiveReportedSource(source) {
  return LIVE_REPORTED_SOURCES.has(normalizeGpsSource(source, true));
}

export function isOfficialGpsSource(source) {
  return OFFICIAL_GPS_SOURCES.has(normalizeGpsSource(source, true));
}

export function verifyGpsApiKey(candidate) {
  const configured = env.GPS_INGEST_API_KEY;
  if (!configured || !candidate || typeof candidate !== 'string') return false;
  const expectedBuf = Buffer.from(configured, 'utf8');
  const candidateBuf = Buffer.from(candidate.trim(), 'utf8');
  if (expectedBuf.length !== candidateBuf.length) return false;
  return timingSafeEqual(expectedBuf, candidateBuf);
}

export function getGpsAgeThresholds() {
  const liveMaxAgeSec = Math.max(5, Number(env.GPS_LIVE_MAX_AGE_SECONDS ?? 60));
  const agingMaxAgeSec = Math.max(liveMaxAgeSec + 1, Number(env.GPS_AGING_MAX_AGE_SECONDS ?? 180));
  const staleMaxAgeSec = Math.max(agingMaxAgeSec + 1, Number(env.GPS_STALE_MAX_AGE_SECONDS ?? 300));
  return { liveMaxAgeSec, agingMaxAgeSec, staleMaxAgeSec };
}

export function computeTrackingFreshness(bus, nowMs = Date.now()) {
  const hasCoords = hasValidCoordinates(bus?.location);
  const rawSource = bus?.gpsSource ?? bus?.location?.source;
  const gpsSource = normalizeGpsSource(rawSource, hasCoords);

  if (gpsSource === 'simulated') {
    const updatedMs = bus?.location?.updatedAt ? new Date(bus.location.updatedAt).getTime() : null;
    const gpsAgeSeconds = Number.isFinite(updatedMs) ? Math.max(0, Math.round((nowMs - updatedMs) / 1000)) : null;
    return {
      trackingStatus: 'simulated',
      gpsSource: 'simulated',
      gpsAgeSeconds,
      lastGpsAt: bus?.lastGpsAt ? new Date(bus.lastGpsAt).toISOString() : null,
      isSimulated: true,
      isOfficialGps: false,
      isLiveReported: false,
      isAvailable: hasCoords,
      isReliablePosition: false,
      label: 'SIMULATED GPS · DEMO FEED',
    };
  }

  if (gpsSource === 'none' || !hasCoords) {
    return {
      trackingStatus: 'unavailable',
      gpsSource,
      gpsAgeSeconds: null,
      lastGpsAt: null,
      isSimulated: false,
      isOfficialGps: isOfficialGpsSource(gpsSource),
      isLiveReported: isLiveReportedSource(gpsSource),
      isAvailable: false,
      isReliablePosition: false,
      label: 'TRACKING UNAVAILABLE',
    };
  }

  const rawLastGps = bus?.lastGpsAt ?? bus?.location?.updatedAt ?? null;
  const lastGpsMs = rawLastGps ? new Date(rawLastGps).getTime() : Number.NaN;
  if (!Number.isFinite(lastGpsMs)) {
    return {
      trackingStatus: 'unavailable',
      gpsSource,
      gpsAgeSeconds: null,
      lastGpsAt: null,
      isSimulated: false,
      isOfficialGps: isOfficialGpsSource(gpsSource),
      isLiveReported: true,
      isAvailable: false,
      isReliablePosition: false,
      label: 'TRACKING UNAVAILABLE',
    };
  }

  const gpsAgeSeconds = Math.max(0, Math.round((nowMs - lastGpsMs) / 1000));
  const { liveMaxAgeSec, agingMaxAgeSec, staleMaxAgeSec } = getGpsAgeThresholds();
  let trackingStatus = 'live';
  if (gpsAgeSeconds > staleMaxAgeSec) {
    trackingStatus = 'unavailable';
  } else if (gpsAgeSeconds > agingMaxAgeSec) {
    trackingStatus = 'stale';
  } else if (gpsAgeSeconds > liveMaxAgeSec) {
    trackingStatus = 'aging';
  }

  const isOfficial = isOfficialGpsSource(gpsSource);
  const baseSourceLabel = isOfficial ? 'OFFICIAL / AUTHORIZED GPS' : 'CREW-REPORTED GPS';
  const label = trackingStatus === 'live'
    ? `${baseSourceLabel} · LIVE`
    : trackingStatus === 'aging'
      ? `${baseSourceLabel} · AGING (${gpsAgeSeconds}s)`
      : trackingStatus === 'stale'
        ? `${baseSourceLabel} · STALE (${gpsAgeSeconds}s)`
        : 'TRACKING UNAVAILABLE (SIGNAL EXPIRED)';

  return {
    trackingStatus,
    gpsSource,
    gpsAgeSeconds,
    lastGpsAt: new Date(lastGpsMs).toISOString(),
    isSimulated: false,
    isOfficialGps: isOfficial,
    isLiveReported: true,
    isAvailable: trackingStatus !== 'unavailable',
    isReliablePosition: trackingStatus === 'live' || trackingStatus === 'aging',
    label,
  };
}

function normalizeIdentifier(value) {
  return String(value ?? '').replace(/[\s-]+/g, '').toUpperCase().trim();
}

export async function resolveBusAndTripForIngest({ busId, registrationNumber, serviceNumber, tripId } = {}) {
  const [buses, trips] = await Promise.all([listRecords('buses'), listRecords('trips')]);

  let matchedBus = null;
  if (busId) {
    matchedBus = buses.find((item) => String(item._id) === String(busId)) ?? null;
  }
  if (!matchedBus && registrationNumber) {
    const targetReg = normalizeIdentifier(registrationNumber);
    matchedBus = buses.find(
      (item) => normalizeIdentifier(item.registrationNumber) === targetReg || normalizeIdentifier(item.busNumber) === targetReg,
    ) ?? null;
  }
  if (!matchedBus && serviceNumber) {
    const targetSvc = normalizeIdentifier(serviceNumber);
    matchedBus = buses.find((item) => normalizeIdentifier(item.serviceNumber) === targetSvc) ?? null;
    if (!matchedBus) {
      const matchedTrip = trips.find((item) => normalizeIdentifier(item.serviceNumber) === targetSvc && item.busId);
      if (matchedTrip) {
        matchedBus = buses.find((item) => String(item._id) === String(matchedTrip.busId)) ?? null;
      }
    }
  }

  if (!matchedBus) return { bus: null, trip: null };

  let activeTrip = null;
  if (tripId) {
    activeTrip = trips.find((item) => String(item._id) === String(tripId) && String(item.busId) === String(matchedBus._id)) ?? null;
  }
  if (!activeTrip) {
    activeTrip = trips.find(
      (item) => String(item.busId) === String(matchedBus._id) && ['in_progress', 'delayed', 'boarding', 'scheduled'].includes(item.status),
    ) ?? null;
  }

  return { bus: matchedBus, trip: activeTrip };
}

function resolveRouteGeometry(route) {
  if (Array.isArray(route?.roadPath) && route.roadPath.length >= 2) return route.roadPath;
  if (Array.isArray(route?.path) && route.path.length >= 2) return route.path;
  return [];
}

function validateAndParseIngestInput(payload, bus, { requireRecordedAt = true, nowMs = Date.now() } = {}) {
  const lat = Number(payload.lat);
  const lng = Number(payload.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw createHttpError('Valid lat (-90..90) and lng (-180..180) coordinates are required.', 400);
  }

  const speedKph = payload.speedKph === undefined || payload.speedKph === null ? 0 : Number(payload.speedKph);
  if (!Number.isFinite(speedKph) || speedKph < 0 || speedKph > 140) {
    throw createHttpError('speedKph must be between 0 and 140 km/h.', 400);
  }

  let heading = null;
  if (payload.heading !== undefined && payload.heading !== null && payload.heading !== '') {
    heading = Number(payload.heading);
    if (!Number.isFinite(heading) || heading < 0 || heading > 360) {
      throw createHttpError('heading must be between 0 and 360 degrees.', 400);
    }
  }

  let accuracyMeters = null;
  if (payload.accuracyMeters !== undefined && payload.accuracyMeters !== null && payload.accuracyMeters !== '') {
    accuracyMeters = Number(payload.accuracyMeters);
    if (!Number.isFinite(accuracyMeters) || accuracyMeters < 0) {
      throw createHttpError('accuracyMeters must be a non-negative number.', 400);
    }
    if (accuracyMeters > MAX_ACCURACY_METERS) {
      throw createHttpError(`GPS accuracy (${accuracyMeters}m) exceeds maximum allowed ${MAX_ACCURACY_METERS}m threshold.`, 400);
    }
  }

  let recordedDate;
  if (payload.recordedAt === undefined || payload.recordedAt === null || payload.recordedAt === '') {
    if (requireRecordedAt) {
      throw createHttpError('recordedAt ISO timestamp is required for GPS ingestion.', 400);
    }
    recordedDate = new Date(nowMs);
  } else {
    recordedDate = new Date(payload.recordedAt);
  }

  const recordedMs = recordedDate.getTime();
  if (!Number.isFinite(recordedMs)) {
    throw createHttpError('Invalid recordedAt timestamp.', 400);
  }
  if (recordedMs > nowMs + MAX_FUTURE_DRIFT_MS) {
    throw createHttpError('GPS recordedAt timestamp cannot be more than 60 seconds in the future.', 400);
  }
  if (nowMs - recordedMs > MAX_PAST_INGEST_AGE_MS) {
    throw createHttpError('GPS recordedAt timestamp is expired (older than 24 hours).', 400);
  }

  if (isLiveReportedSource(bus?.gpsSource ?? bus?.location?.source) && bus?.lastGpsAt) {
    const prevMs = new Date(bus.lastGpsAt).getTime();
    if (Number.isFinite(prevMs)) {
      if (recordedMs < prevMs) {
        throw createHttpError('Out-of-order GPS telemetry: recordedAt is older than the latest recorded fix.', 400);
      }
      const dtSeconds = (recordedMs - prevMs) / 1000;
      if (dtSeconds >= 5 && dtSeconds <= 3600 && hasValidCoordinates(bus.location)) {
        const jumpKm = distanceKm(bus.location, { lat, lng }) ?? 0;
        const impliedSpeed = jumpKm / (dtSeconds / 3600);
        if (jumpKm > 5 && impliedSpeed > MAX_PLAUSIBLE_JUMP_SPEED_KPH) {
          throw createHttpError('Implausible GPS coordinate jump relative to elapsed time.', 400);
        }
      }
    }
  }

  return { lat, lng, speedKph, heading, accuracyMeters, recordedDate, recordedMs };
}

export async function ingestGpsTelemetry(payload, {
  source = 'authorized-gps',
  provider,
  requireRecordedAt = true,
  io = null,
  busOverride = null,
  nowMs = Date.now(),
} = {}) {
  const gpsSource = normalizeGpsSource(source, true);
  if (gpsSource === 'simulated' || gpsSource === 'none') {
    throw createHttpError('Ingestion endpoint only accepts live GPS sources (crew-gps, authorized-gps, obu-telemetry).', 400);
  }

  let bus = busOverride;
  let trip = null;

  if (bus) {
    const resolved = await resolveBusAndTripForIngest({ busId: bus._id, tripId: payload.tripId });
    trip = resolved.trip;
  } else {
    if (!payload.busId && !payload.registrationNumber && !payload.serviceNumber) {
      throw createHttpError('Provide busId, registrationNumber, or serviceNumber to identify the vehicle.', 400);
    }
    const resolved = await resolveBusAndTripForIngest(payload);
    bus = resolved.bus;
    trip = resolved.trip;
  }

  if (!bus) {
    throw createHttpError('Vehicle not found for the supplied identifier.', 404);
  }

  const parsed = validateAndParseIngestInput(payload, bus, { requireRecordedAt, nowMs });
  const [routes, stops] = await Promise.all([listRecords('routes'), listRecords('stops')]);
  const route = routes.find((item) => item.code === (trip?.routeId || bus.routeId)) ?? null;
  const routePath = resolveRouteGeometry(route);

  let progressKm = Number.isFinite(bus.location?.progressKm) ? bus.location.progressKm : 0;
  let direction = bus.location?.direction === -1 ? -1 : 1;
  if (routePath.length >= 2) {
    const nextProgress = routeProgressKm(routePath, { lat: parsed.lat, lng: parsed.lng });
    if (Number.isFinite(bus.location?.progressKm) && isLiveReportedSource(bus.gpsSource ?? bus.location?.source)) {
      const delta = nextProgress - bus.location.progressKm;
      if (Math.abs(delta) >= 0.05) direction = delta >= 0 ? 1 : -1;
    }
    progressKm = Math.round(nextProgress * 100) / 100;
  }

  const resolvedProvider = (provider ?? payload.provider ?? (gpsSource === 'crew-gps' ? 'crew-app' : 'apsrtc-telematics')).trim();
  const effectiveServiceNumber = payload.serviceNumber || bus.serviceNumber || trip?.serviceNumber || '';

  const location = {
    lat: parsed.lat,
    lng: parsed.lng,
    updatedAt: parsed.recordedDate,
    source: gpsSource,
    progressKm,
    direction,
  };

  const candidateBusForFreshness = {
    ...bus,
    location,
    gpsSource,
    gpsProvider: resolvedProvider,
    lastGpsAt: parsed.recordedDate,
    gpsAccuracyMeters: parsed.accuracyMeters,
    heading: parsed.heading,
  };
  const trackingFreshness = computeTrackingFreshness(candidateBusForFreshness, nowMs);

  const locationRecord = await createRecord('vehicleLocations', {
    busId: String(bus._id),
    tripId: trip?._id ?? payload.tripId ?? null,
    routeId: route?.code ?? bus.routeId ?? '',
    registrationNumber: bus.registrationNumber ?? payload.registrationNumber ?? '',
    serviceNumber: effectiveServiceNumber,
    gpsSource,
    provider: resolvedProvider,
    lat: parsed.lat,
    lng: parsed.lng,
    geo: { type: 'Point', coordinates: [parsed.lng, parsed.lat] },
    speedKph: parsed.speedKph,
    heading: parsed.heading,
    accuracyMeters: parsed.accuracyMeters,
    trackingStatus: trackingFreshness.trackingStatus,
    recordedAt: parsed.recordedDate,
    receivedAt: new Date(nowMs),
  });

  const updatedBus = await updateRecord('buses', bus._id, {
    location,
    geo: { type: 'Point', coordinates: [parsed.lng, parsed.lat] },
    speedKph: parsed.speedKph,
    gpsSource,
    gpsProvider: resolvedProvider,
    lastGpsAt: parsed.recordedDate,
    gpsAccuracyMeters: parsed.accuracyMeters,
    heading: parsed.heading,
    trackingStatus: trackingFreshness.trackingStatus,
    ...(effectiveServiceNumber && !bus.serviceNumber ? { serviceNumber: effectiveServiceNumber } : {}),
  });

  const destination = direction === -1 ? routePath[0] : routePath.at(-1);
  const eta = estimateEtaMinutes({
    location,
    destination,
    routePath,
    speedKph: parsed.speedKph,
    fallbackDurationMins: route?.estimatedDurationMins ?? 30,
    delayMinutes: trip?.delayMinutes ?? 0,
    isGhat: Boolean(route?.isGhat),
    direction,
    progressKm,
  });

  const enrichedBus = enrichBusTelemetry(updatedBus, { route, trip, stops, nowMs });

  if (trip && trackingFreshness.isReliablePosition) {
    const tripPatch = {};
    if (enrichedBus.nextStop && enrichedBus.nextStop.distanceKm <= 0.5) {
      tripPatch.currentStopName = enrichedBus.nextStop.stopName;
    }
    if (eta.etaMinutes != null) {
      tripPatch.estimatedArrival = new Date(nowMs + eta.etaMinutes * 60_000);
    }
    if (Object.keys(tripPatch).length > 0) {
      trip = await updateRecord('trips', trip._id, tripPatch);
    }
  }

  const position = {
    busId: String(updatedBus._id),
    busNumber: updatedBus.busNumber,
    registrationNumber: updatedBus.registrationNumber,
    serviceNumber: effectiveServiceNumber,
    routeCode: route?.code ?? updatedBus.routeId ?? '',
    routeName: route?.name ?? 'Unassigned',
    tripId: trip?._id ?? null,
    tripCode: trip?.tripCode ?? null,
    location: updatedBus.location,
    speedKph: updatedBus.speedKph,
    heading: updatedBus.heading ?? null,
    status: updatedBus.status,
    gpsSource: trackingFreshness.gpsSource,
    gpsProvider: resolvedProvider,
    lastGpsAt: trackingFreshness.lastGpsAt,
    gpsAgeSeconds: trackingFreshness.gpsAgeSeconds,
    gpsAccuracyMeters: updatedBus.gpsAccuracyMeters ?? null,
    trackingStatus: trackingFreshness.trackingStatus,
    trackingFreshness,
    nextStop: enrichedBus.nextStop,
    etaMinutes: trackingFreshness.trackingStatus === 'unavailable' ? null : eta.etaMinutes,
    remainingKm: eta.remainingKm,
    stopped: eta.stopped,
    trafficState: eta.trafficState,
  };

  if (io) {
    emitBusGpsUpdate(io, { position, generatedAt: new Date(nowMs).toISOString() });
  }

  return {
    bus: enrichedBus,
    locationRecord,
    trip,
    position,
    eta,
    trackingFreshness,
    trackingStatus: trackingFreshness.trackingStatus,
    gpsSource: trackingFreshness.gpsSource,
  };
}

export async function ingestVehicleGps(payload = {}) {
  const { io = null, gpsSource, source, provider, ...telemetry } = payload;
  return ingestGpsTelemetry(telemetry, {
    source: gpsSource || source || 'authorized-gps',
    provider,
    requireRecordedAt: false,
    io,
  });
}

export function enrichBusTelemetry(bus, { route = null, trip = null, stops = [], nowMs = Date.now() } = {}) {
  const freshness = computeTrackingFreshness(bus, nowMs);
  const routePath = resolveRouteGeometry(route);
  const direction = bus?.location?.direction === -1 ? -1 : 1;
  const destination = direction === -1 ? routePath[0] : routePath.at(-1);

  const rawEta = estimateEtaMinutes({
    location: bus?.location,
    destination,
    routePath,
    speedKph: bus?.speedKph,
    fallbackDurationMins: route?.estimatedDurationMins ?? 30,
    delayMinutes: trip?.delayMinutes ?? 0,
    isGhat: Boolean(route?.isGhat),
    direction,
    progressKm: bus?.location?.progressKm,
  });

  const upcomingStops = freshness.trackingStatus === 'unavailable' || !route
    ? []
    : estimateStopEtas({ bus, route, stops, delayMinutes: trip?.delayMinutes ?? 0 });

  const isUnavailable = freshness.trackingStatus === 'unavailable';

  return {
    ...bus,
    serviceNumber: bus?.serviceNumber || trip?.serviceNumber || '',
    routeName: route?.name ?? 'Unassigned',
    tripId: trip?._id ?? null,
    tripCode: trip?.tripCode ?? null,
    delayMinutes: trip?.delayMinutes ?? 0,
    delayReason: trip?.delayReason ?? '',
    gpsSource: freshness.gpsSource,
    gpsProvider: bus?.gpsProvider ?? (freshness.isSimulated ? 'apsrtc-demo-simulator' : ''),
    lastGpsAt: freshness.lastGpsAt,
    gpsAgeSeconds: freshness.gpsAgeSeconds,
    gpsAccuracyMeters: bus?.gpsAccuracyMeters ?? bus?.location?.accuracyMeters ?? null,
    heading: bus?.heading ?? null,
    trackingStatus: freshness.trackingStatus,
    trackingFreshness: freshness,
    isSimulated: freshness.isSimulated,
    isOfficialGps: freshness.isOfficialGps,
    nextStop: upcomingStops[0] ?? null,
    etaMinutes: isUnavailable ? null : rawEta.etaMinutes,
    remainingKm: isUnavailable ? null : rawEta.remainingKm,
    stopped: rawEta.stopped,
    trafficState: isUnavailable ? 'tracking-unavailable' : rawEta.trafficState,
    etaSource: isUnavailable ? 'unavailable' : rawEta.source,
    etaReliable: freshness.isReliablePosition,
  };
}

export function summarizeFleetTelemetry(enrichedBuses = []) {
  const summary = {
    total: enrichedBuses.length,
    live: 0,
    aging: 0,
    stale: 0,
    unavailable: 0,
    simulated: 0,
    officialCount: 0,
    crewCount: 0,
  };

  for (const bus of enrichedBuses) {
    if (summary[bus.trackingStatus] !== undefined) summary[bus.trackingStatus] += 1;
    if (bus.isOfficialGps) summary.officialCount += 1;
    if (bus.gpsSource === 'crew-gps') summary.crewCount += 1;
  }

  const hasLiveOrOfficial = summary.officialCount > 0 || summary.crewCount > 0;
  summary.gpsMode = hasLiveOrOfficial
    ? (summary.simulated > 0 ? 'mixed' : 'live')
    : 'simulated';

  return summary;
}

export async function getFleetTrackingSnapshot(filters = {}, nowMs = Date.now()) {
  const [buses, routes, stops, trips] = await Promise.all([
    listRecords('buses'),
    listRecords('routes'),
    listRecords('stops'),
    listRecords('trips'),
  ]);
  const routeByCode = new Map(routes.map((route) => [route.code, route]));

  let enriched = buses.map((bus) => {
    const route = routeByCode.get(bus.routeId) ?? null;
    const trip = trips.find((item) => String(item.busId) === String(bus._id) && ['in_progress', 'delayed', 'boarding'].includes(item.status))
      ?? trips.find((item) => String(item.busId) === String(bus._id) && item.status === 'scheduled')
      ?? null;
    return enrichBusTelemetry(bus, { route, trip, stops, nowMs });
  });

  if (filters.routeCode) enriched = enriched.filter((bus) => bus.routeId === filters.routeCode);
  if (filters.status) enriched = enriched.filter((bus) => bus.status === filters.status);
  if (filters.trackingStatus) enriched = enriched.filter((bus) => bus.trackingStatus === filters.trackingStatus);
  if (filters.gpsSource) enriched = enriched.filter((bus) => bus.gpsSource === filters.gpsSource);

  return {
    buses: enriched,
    summary: summarizeFleetTelemetry(enriched),
  };
}

export async function getBusLocationHistory(busId, { limit = 50, since } = {}) {
  const bus = await getRecord('buses', busId);
  if (!bus) return null;

  const safeLimit = Math.min(Math.max(1, Number(limit) || 50), 200);
  let sinceMs = null;
  if (since !== undefined && since !== null && since !== '') {
    sinceMs = new Date(since).getTime();
    if (!Number.isFinite(sinceMs)) {
      throw createHttpError('Invalid since timestamp filter.', 400);
    }
  }

  const records = await listRecords('vehicleLocations', { busId: String(busId) }, {
    sort: { recordedAt: -1 },
    limit: sinceMs ? 500 : safeLimit,
  });

  const filtered = sinceMs
    ? records.filter((item) => {
      const time = new Date(item.recordedAt).getTime();
      return Number.isFinite(time) && time >= sinceMs;
    }).slice(0, safeLimit)
    : records.slice(0, safeLimit);

  const freshness = computeTrackingFreshness(bus);
  return {
    bus,
    freshness,
    history: filtered,
  };
}

export async function getBusTrackingDetail(busId, nowMs = Date.now()) {
  const bus = await getRecord('buses', busId);
  if (!bus) return null;

  const [routes, stops, trips, historyResult] = await Promise.all([
    listRecords('routes'),
    listRecords('stops'),
    listRecords('trips'),
    getBusLocationHistory(busId, { limit: 30 }),
  ]);

  const route = routes.find((item) => item.code === bus.routeId) ?? null;
  const trip = trips.find((item) => String(item.busId) === String(bus._id) && ['in_progress', 'delayed', 'boarding'].includes(item.status))
    ?? trips.find((item) => String(item.busId) === String(bus._id) && item.status === 'scheduled')
    ?? null;

  const enriched = enrichBusTelemetry(bus, { route, trip, stops, nowMs });
  const upcomingStops = enriched.trackingStatus === 'unavailable' || !route
    ? []
    : estimateStopEtas({ bus: enriched, route, stops, delayMinutes: trip?.delayMinutes ?? 0 });

  return {
    bus: enriched,
    route,
    trip,
    upcomingStops,
    history: historyResult?.history ?? [],
  };
}
