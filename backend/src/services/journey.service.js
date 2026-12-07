import { estimateEtaMinutes } from './eta.service.js';
import {
  corridorSegmentMetrics,
  distanceKm,
  hasValidCoordinates,
  sortStopsByDistance,
} from './geo.utils.js';
import {
  buildGoogleMapsDirectionsUrl,
  computeRoadRoute,
  isServerGoogleMapsEnabled,
} from './googleMaps.service.js';
import { computeTrackingFreshness } from './gpsTracking.service.js';

const normalize = (value) => String(value ?? '').trim().toLocaleLowerCase('en-IN');

const DEFAULT_TRANSFER_WAIT_MINS = 15;
const HUB_CITIES = new Set(['visakhapatnam', 'narsipatnam', 'paderu', 'vijayawada', 'rajamahendravaram', 'anakapalli']);

function stopMatches(stopName, place, stops) {
  const query = normalize(place);
  if (!query) return false;
  const normalizedStop = normalize(stopName);
  if (normalizedStop.includes(query) || query.includes(normalizedStop)) return true;
  return stops.some(
    (stop) =>
      normalize(stop.name) === normalizedStop &&
      [stop.city, stop.code, stop.mandal, stop.district].some((value) => normalize(value).includes(query))
  );
}

function matchIndex(route, place, stops) {
  const names = route.stops ?? [];
  const index = names.findIndex((name) => stopMatches(name, place, stops));
  if (index >= 0) return index;
  if (normalize(route.origin).includes(normalize(place))) return 0;
  if (normalize(route.destination).includes(normalize(place))) return Math.max(0, names.length - 1);
  return -1;
}

function computeSegmentFare(route, segDistKm, stopsRatio) {
  const fareInfo = route.indicativeFareInr;
  if (fareInfo && (Number.isFinite(fareInfo.min) || Number.isFinite(fareInfo.max))) {
    const scale = Math.max(0.25, Math.min(1, stopsRatio));
    const min = Number.isFinite(fareInfo.min) ? Math.max(15, Math.round(fareInfo.min * scale)) : null;
    const max = Number.isFinite(fareInfo.max) ? Math.max(min ?? 15, Math.round(fareInfo.max * scale)) : min;
    return {
      min,
      max,
      estimatedInr: min != null && max != null ? Math.round((min + max) / 2) : min ?? max,
      basis: fareInfo.basis ?? 'indicative-corridor-range',
      note: 'Indicative range only; confirm exact fare on apsrtconline.in',
    };
  }
  if (Number.isFinite(segDistKm) && segDistKm > 0) {
    const rateLow = route.isGhat ? 1.15 : 1.0;
    const rateHigh = route.isGhat ? 1.75 : 1.5;
    const min = Math.max(15, Math.round(segDistKm * rateLow));
    const max = Math.max(min, Math.round(segDistKm * rateHigh));
    return {
      min,
      max,
      estimatedInr: Math.round((min + max) / 2),
      basis: 'illustrative-distance-band',
      note: 'Illustrative distance band; not an official APSRTC tariff',
    };
  }
  return null;
}

function enrichBus(bus, route, trips) {
  const activeTrip = trips.find(
    (trip) => trip.busId === bus._id && ['in_progress', 'delayed', 'boarding'].includes(trip.status)
  );
  const freshness = computeTrackingFreshness(bus);
  const eta = estimateEtaMinutes({
    location: bus.location,
    destination: bus.location?.direction === -1 ? route.path?.[0] : route.path?.at(-1),
    routePath: route.path,
    encodedPolyline: route.encodedPolyline,
    speedKph: bus.speedKph,
    fallbackDurationMins: route.estimatedDurationMins ?? 30,
    delayMinutes: activeTrip?.delayMinutes ?? 0,
    isGhat: Boolean(route.isGhat),
    direction: bus.location?.direction,
    progressKm: bus.location?.progressKm,
  });
  return {
    busId: bus._id,
    busNumber: bus.busNumber,
    registrationNumber: bus.registrationNumber ?? null,
    serviceNumber: activeTrip?.serviceNumber ?? bus.serviceNumber ?? null,
    busType: bus.busType ?? null,
    status: bus.status,
    speedKph: bus.speedKph,
    etaMinutes: eta.etaMinutes,
    remainingKm: eta.remainingKm,
    stopped: eta.stopped,
    direction: bus.location?.direction ?? null,
    gpsSource: freshness.gpsSource,
    trackingStatus: freshness.trackingStatus,
    lastGpsAt: freshness.lastGpsAt,
    gpsAccuracyMeters: bus.gpsAccuracyMeters ?? null,
    gpsAgeSeconds: freshness.gpsAgeSeconds,
    freshnessLabel: freshness.label,
    isReliablePosition: freshness.isReliablePosition,
  };
}

function routeSegment(route, startIndex, endIndex, stops, buses, trips = []) {
  const forward = endIndex >= startIndex;
  const desiredDirection = forward ? 1 : -1;
  const orderedStops = forward
    ? route.stops.slice(startIndex, endIndex + 1)
    : route.stops.slice(endIndex, startIndex + 1).reverse();

  const routeBuses = buses
    .filter((bus) => bus.routeId === route.code)
    .map((bus) => enrichBus(bus, route, trips));

  const movingBuses = routeBuses.filter((bus) => ['active', 'delayed'].includes(bus.status));
  const active =
    movingBuses.find((bus) => bus.direction === desiredDirection) ??
    movingBuses[0] ??
    null;

  const spanRatio = orderedStops.length > 1
    ? (orderedStops.length - 1) / Math.max(1, route.stops.length - 1)
    : 0.25;

  const corridor = corridorSegmentMetrics(route, startIndex, endIndex);
  const segDistKm = corridor.roadDistanceKm;
  const distRatio =
    segDistKm != null && Number.isFinite(route.distanceKm) && route.distanceKm > 0
      ? segDistKm / route.distanceKm
      : spanRatio;
  const estimatedDurationMins = Math.max(
    1,
    Math.round((route.estimatedDurationMins ?? 60) * (Number.isFinite(distRatio) && distRatio > 0 ? distRatio : spanRatio))
  );

  const fromStop = orderedStops[0] ?? route.origin;
  const toStop = orderedStops.at(-1) ?? route.destination;
  const indicativeFareInr = computeSegmentFare(route, segDistKm, distRatio);

  const fromStopDoc = stops.find((s) => normalize(s.name) === normalize(fromStop));
  const toStopDoc = stops.find((s) => normalize(s.name) === normalize(toStop));

  return {
    route,
    routeCode: route.code,
    routeName: route.name,
    from: fromStop,
    to: toStop,
    fromStop,
    toStop,
    fromLocation: fromStopDoc?.location ?? null,
    toLocation: toStopDoc?.location ?? null,
    stops: orderedStops,
    orderedStops,
    path: corridor.path,
    serviceType: route.serviceType ?? 'Demonstration service',
    busTypes: route.busTypes ?? [],
    isGhat: Boolean(route.isGhat),
    depotName: route.depotName ?? '',
    distanceKm: segDistKm,
    roadDistanceKm: segDistKm,
    distanceSource: corridor.distanceSource,
    buses: routeBuses,
    activeBus: active,
    estimatedDurationMins,
    estimatedMinutes: estimatedDurationMins,
    indicativeFareInr,
    scheduleStatus: route.scheduleStatus ?? 'demonstration',
    operatingWindowNote: route.operatingWindowNote ?? '',
    dataLabel: route.verificationStatus ?? 'demonstration',
    source: 'demo-calculation',
  };
}

function summarizeFare(segments) {
  const fares = segments.map((segment) => segment.indicativeFareInr).filter(Boolean);
  if (!fares.length || fares.length !== segments.length) return null;
  const min = fares.reduce((sum, item) => sum + (item.min ?? 0), 0);
  const max = fares.reduce((sum, item) => sum + (item.max ?? item.min ?? 0), 0);
  return {
    min,
    max,
    estimatedInr: Math.round((min + max) / 2),
    note: 'Sum of indicative segment ranges; verify on apsrtconline.in',
  };
}

function summarizeRoadDistance(segments) {
  const values = segments.map((segment) => segment.roadDistanceKm);
  if (!values.length || values.some((v) => !Number.isFinite(v))) {
    return { roadDistanceKm: null, distanceSource: 'unavailable-google-maps-key-required' };
  }
  const total = Math.round(values.reduce((sum, v) => sum + v, 0) * 10) / 10;
  const allGoogle = segments.every((segment) => segment.distanceSource === 'google-routes');
  return {
    roadDistanceKm: total,
    distanceSource: allGoogle ? 'google-routes' : 'corridor-polyline',
  };
}

function computeTransferWait(firstSegment, secondSegment, trips = []) {
  const firstTrips = trips.filter(
    (trip) => trip.routeId === firstSegment.routeCode && ['scheduled', 'boarding', 'in_progress', 'delayed'].includes(trip.status)
  );
  const secondTrips = trips.filter(
    (trip) => trip.routeId === secondSegment.routeCode && ['scheduled', 'boarding'].includes(trip.status)
  );

  let bestWaitMins = null;
  for (const t1 of firstTrips) {
    const dep1 = t1.actualDeparture ? new Date(t1.actualDeparture).getTime() : t1.scheduledDeparture ? new Date(t1.scheduledDeparture).getTime() : NaN;
    if (!Number.isFinite(dep1)) continue;
    const estArr1 = t1.estimatedArrival ? new Date(t1.estimatedArrival).getTime() : dep1 + firstSegment.estimatedDurationMins * 60_000;
    for (const t2 of secondTrips) {
      const dep2 = t2.scheduledDeparture ? new Date(t2.scheduledDeparture).getTime() : NaN;
      if (!Number.isFinite(dep2)) continue;
      const diffMins = Math.round((dep2 - estArr1) / 60_000);
      if (diffMins >= 5 && diffMins <= 180) {
        if (bestWaitMins == null || diffMins < bestWaitMins) bestWaitMins = diffMins;
      }
    }
  }

  if (bestWaitMins != null) {
    return {
      transferWaitMins: bestWaitMins,
      waitBasis: 'schedule-matched',
      transferWaitNote: `Matched against active trip schedule (~${bestWaitMins} min layover); confirm live connection.`,
    };
  }

  return {
    transferWaitMins: DEFAULT_TRANSFER_WAIT_MINS,
    waitBasis: 'indicative-buffer',
    transferWaitNote: `Illustrative ${DEFAULT_TRANSFER_WAIT_MINS} min transfer buffer; verify connecting timings on apsrtconline.in.`,
  };
}

function buildStopLookup(stops = []) {
  const byName = new Map();
  for (const stop of stops) {
    byName.set(normalize(stop.name), stop);
  }
  return byName;
}

function stopsCanTransfer(stopAName, stopBName, stopByName) {
  const normA = normalize(stopAName);
  const normB = normalize(stopBName);
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  const stopA = stopByName.get(normA);
  const stopB = stopByName.get(normB);
  if (!stopA || !stopB) return false;
  if (normalize(stopA.city) && normalize(stopA.city) === normalize(stopB.city)) {
    const dist = distanceKm(stopA.location, stopB.location);
    if (dist != null && dist <= 3) return true;
  }
  return false;
}

function routeMatchesBusType(route, busType) {
  const wanted = normalize(busType);
  if (!wanted || wanted === 'all') return true;
  const types = [...(route.busTypes ?? []), route.serviceType ?? ''];
  return types.some((entry) => normalize(entry).includes(wanted));
}

function isHubStop(stopName, stopByName) {
  const stop = stopByName.get(normalize(stopName));
  if (stop?.isHub) return true;
  const norm = normalize(stopName);
  return [...HUB_CITIES].some((hub) => norm.includes(hub) || normalize(stop?.city).includes(hub));
}

function resolvePlaceOrNearestStop(place, coords, stops) {
  const hasStopText = place && stops.some(
    (s) =>
      normalize(s.name).includes(normalize(place)) ||
      normalize(place).includes(normalize(s.name)) ||
      [s.city, s.code, s.mandal, s.district].some((v) => normalize(v).includes(normalize(place)))
  );
  if (hasStopText || !hasValidCoordinates(coords)) {
    return { queryPlace: place, snappedStop: null };
  }
  const nearest = sortStopsByDistance(stops, coords, { radiusKm: 120, limit: 1 })[0] ?? null;
  if (!nearest) return { queryPlace: place, snappedStop: null };
  return {
    queryPlace: nearest.name,
    snappedStop: {
      stopId: nearest._id,
      stopCode: nearest.code,
      stopName: nearest.name,
      location: nearest.location,
      radialSortKm: nearest.radialSortKm,
      roadDistanceKm: null,
      distanceSource: 'unavailable-google-maps-key-required',
      requestedLabel: place,
      requestedLocation: coords,
    },
  };
}

function sortJourneysList(list, sortBy = 'fastest') {
  const copy = [...list];
  if (sortBy === 'fewest_transfers') {
    copy.sort((a, b) => (a.transferCount ?? 0) - (b.transferCount ?? 0) || a.durationMins - b.durationMins);
  } else if (sortBy === 'lowest_fare') {
    copy.sort(
      (a, b) =>
        (a.indicativeFareInr?.estimatedInr ?? Number.POSITIVE_INFINITY) -
          (b.indicativeFareInr?.estimatedInr ?? Number.POSITIVE_INFINITY) ||
        a.durationMins - b.durationMins
    );
  } else if (sortBy === 'shortest_road') {
    copy.sort(
      (a, b) =>
        (a.roadDistanceKm ?? Number.POSITIVE_INFINITY) - (b.roadDistanceKm ?? Number.POSITIVE_INFINITY) ||
        a.durationMins - b.durationMins
    );
  } else {
    copy.sort((a, b) => a.durationMins - b.durationMins);
  }
  return copy;
}

/** Finds direct, 1-transfer (forward or reverse first leg), and 2-transfer hub journeys. */
export function searchJourneys({
  routes = [],
  buses = [],
  stops = [],
  trips = [],
  from,
  to,
  fromLat = null,
  fromLng = null,
  toLat = null,
  toLng = null,
  busType = '',
  date = '',
  maxTransfers = 2,
  sortBy = 'fastest',
  includeHubConnectionsWhenAlternativesExist = false,
}) {
  const fromQuery = normalize(from);
  const toQuery = normalize(to);
  if (!fromQuery || !toQuery) {
    return {
      direct: [],
      alternatives: [],
      hubConnections: [],
      roadAlternatives: [],
      dataSource: 'demonstration',
      estimates: 'illustrative; not an official timetable or fare',
      meta: {
        dataSource: 'demonstration',
        requestedDate: date || null,
        busTypeFilter: busType || null,
        distanceSource: 'corridor-polyline',
        unverifiedSchedulesNote:
          'Official OPRS service numbers and live departure timetables are not statically bundled. Verify timings and fares on apsrtconline.in.',
      },
    };
  }

  const originResolved = resolvePlaceOrNearestStop(
    from,
    Number.isFinite(fromLat) && Number.isFinite(fromLng) ? { lat: fromLat, lng: fromLng } : null,
    stops
  );
  const destResolved = resolvePlaceOrNearestStop(
    to,
    Number.isFinite(toLat) && Number.isFinite(toLng) ? { lat: toLat, lng: toLng } : null,
    stops
  );

  const effectiveFrom = originResolved.queryPlace;
  const effectiveTo = destResolved.queryPlace;

  const eligibleRoutes = routes.filter(
    (route) => route.active !== false && route.stops?.length && routeMatchesBusType(route, busType)
  );
  const stopByName = buildStopLookup(stops);

  const direct = [];
  const originIndexes = new Map();
  const destinationIndexes = new Map();

  for (const route of eligibleRoutes) {
    const startIndex = matchIndex(route, effectiveFrom, stops);
    const endIndex = matchIndex(route, effectiveTo, stops);
    originIndexes.set(route.code, startIndex);
    destinationIndexes.set(route.code, endIndex);
    if (startIndex >= 0 && endIndex >= 0 && startIndex !== endIndex) {
      const segment = routeSegment(route, startIndex, endIndex, stops, buses, trips);
      direct.push({
        segments: [segment],
        durationMins: segment.estimatedDurationMins,
        roadDistanceKm: segment.roadDistanceKm,
        distanceSource: segment.distanceSource,
        indicativeFareInr: segment.indicativeFareInr,
        transferCount: 0,
        originAccess: originResolved.snappedStop,
        destinationAccess: destResolved.snappedStop,
        source: 'demo-calculation',
      });
    }
  }

  const alternatives = [];
  const seenOneTransfer = new Set();

  if (maxTransfers >= 1) {
    for (const first of eligibleRoutes) {
      const startIndex = originIndexes.get(first.code);
      if (startIndex < 0) continue;
      for (const second of eligibleRoutes) {
        if (first.code === second.code) continue;
        const endIndex = destinationIndexes.get(second.code);
        if (endIndex < 0) continue;

        const firstStops = first.stops;
        const secondStops = second.stops;
        for (let transferIndex = 0; transferIndex < firstStops.length; transferIndex++) {
          if (transferIndex === startIndex) continue;
          const transfer = firstStops[transferIndex];
          const nextIndex = secondStops.findIndex((candidate) => stopsCanTransfer(transfer, candidate, stopByName));
          if (nextIndex < 0 || nextIndex === endIndex) continue;

          const dedupeKey = `${first.code}|${second.code}|${normalize(transfer)}`;
          if (seenOneTransfer.has(dedupeKey)) continue;
          seenOneTransfer.add(dedupeKey);

          const firstSegment = routeSegment(first, startIndex, transferIndex, stops, buses, trips);
          const secondSegment = routeSegment(second, nextIndex, endIndex, stops, buses, trips);
          const wait = computeTransferWait(firstSegment, secondSegment, trips);
          const distSummary = summarizeRoadDistance([firstSegment, secondSegment]);
          const transferLabel =
            normalize(transfer) === normalize(secondStops[nextIndex])
              ? transfer
              : `${transfer} → ${secondStops[nextIndex]}`;

          alternatives.push({
            segments: [firstSegment, secondSegment],
            transferStop: transferLabel,
            transferWaitMins: wait.transferWaitMins,
            waitBasis: wait.waitBasis,
            transferWaitNote: wait.transferWaitNote,
            durationMins:
              firstSegment.estimatedDurationMins + wait.transferWaitMins + secondSegment.estimatedDurationMins,
            roadDistanceKm: distSummary.roadDistanceKm,
            distanceSource: distSummary.distanceSource,
            indicativeFareInr: summarizeFare([firstSegment, secondSegment]),
            transferCount: 1,
            originAccess: originResolved.snappedStop,
            destinationAccess: destResolved.snappedStop,
            source: 'demo-calculation',
          });
        }
      }
    }
  }

  const hubConnections = [];
  const seenTwoTransfer = new Set();
  const shouldSearchHubs =
    maxTransfers >= 2 &&
    (includeHubConnectionsWhenAlternativesExist || (direct.length === 0 && alternatives.length === 0));

  if (shouldSearchHubs) {
    for (const first of eligibleRoutes) {
      const startIndex = originIndexes.get(first.code);
      if (startIndex < 0) continue;
      for (const third of eligibleRoutes) {
        if (third.code === first.code) continue;
        const endIndex = destinationIndexes.get(third.code);
        if (endIndex < 0) continue;

        for (const middle of eligibleRoutes) {
          if (middle.code === first.code || middle.code === third.code) continue;
          for (let t1 = 0; t1 < first.stops.length; t1++) {
            if (t1 === startIndex) continue;
            const hub1 = first.stops[t1];
            const mStart = middle.stops.findIndex((candidate) => stopsCanTransfer(hub1, candidate, stopByName));
            if (mStart < 0) continue;

            for (let t2 = 0; t2 < middle.stops.length; t2++) {
              if (t2 === mStart) continue;
              const hub2 = middle.stops[t2];
              if (!isHubStop(hub1, stopByName) && !isHubStop(hub2, stopByName)) continue;

              const thirdStart = third.stops.findIndex((candidate) => stopsCanTransfer(hub2, candidate, stopByName));
              if (thirdStart < 0 || thirdStart === endIndex) continue;

              const key = `${first.code}|${middle.code}|${third.code}|${normalize(hub1)}|${normalize(hub2)}`;
              if (seenTwoTransfer.has(key)) continue;
              seenTwoTransfer.add(key);

              const seg1 = routeSegment(first, startIndex, t1, stops, buses, trips);
              const seg2 = routeSegment(middle, mStart, t2, stops, buses, trips);
              const seg3 = routeSegment(third, thirdStart, endIndex, stops, buses, trips);
              const w1 = computeTransferWait(seg1, seg2, trips);
              const w2 = computeTransferWait(seg2, seg3, trips);
              const totalWait = w1.transferWaitMins + w2.transferWaitMins;
              const distSummary = summarizeRoadDistance([seg1, seg2, seg3]);

              hubConnections.push({
                segments: [seg1, seg2, seg3],
                transferStops: [hub1, hub2],
                transferWaitMins: totalWait,
                waitBasis: w1.waitBasis === 'schedule-matched' && w2.waitBasis === 'schedule-matched'
                  ? 'schedule-matched'
                  : 'indicative-buffer',
                transferWaitNote: `Two-transfer hub connection (~${totalWait} min total buffer); verify live connections on apsrtconline.in.`,
                durationMins:
                  seg1.estimatedDurationMins +
                  seg2.estimatedDurationMins +
                  seg3.estimatedDurationMins +
                  totalWait,
                roadDistanceKm: distSummary.roadDistanceKm,
                distanceSource: distSummary.distanceSource,
                indicativeFareInr: summarizeFare([seg1, seg2, seg3]),
                transferCount: 2,
                originAccess: originResolved.snappedStop,
                destinationAccess: destResolved.snappedStop,
                source: 'demo-calculation',
              });
            }
          }
        }
      }
    }
  }

  const sortedDirect = sortJourneysList(direct, sortBy);
  const sortedAlternatives = sortJourneysList(alternatives, sortBy);
  const sortedHubs = sortJourneysList(hubConnections, sortBy).slice(0, 6);

  return {
    direct: sortedDirect,
    alternatives: sortedAlternatives,
    hubConnections: sortedHubs,
    roadAlternatives: [],
    dataSource: 'demonstration',
    estimates: 'illustrative; not an official timetable or fare',
    meta: {
      dataSource: 'demonstration',
      requestedDate: date || null,
      busTypeFilter: busType || null,
      sortBy,
      originSnappedStop: originResolved.snappedStop,
      destinationSnappedStop: destResolved.snappedStop,
      distanceSource: sortedDirect[0]?.distanceSource ?? sortedAlternatives[0]?.distanceSource ?? 'corridor-polyline',
      unverifiedSchedulesNote:
        'Official OPRS service numbers and live departure timetables are not statically bundled. Verify timings and fares on apsrtconline.in.',
    },
  };
}

function resolveEndpointCoords(placeText, lat, lng, stops) {
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  const stop = stops.find(
    (s) =>
      normalize(s.name) === normalize(placeText) ||
      normalize(s.city) === normalize(placeText) ||
      normalize(s.name).includes(normalize(placeText))
  );
  return stop?.location ?? (placeText ? { name: placeText } : null);
}

/**
 * Async journey planner integrating Google Routes API road distances, dense polylines,
 * and road alternatives when GOOGLE_MAPS_SERVER_API_KEY is configured, while falling back
 * cleanly to corridor-polyline distances (and never Haversine as road distance).
 */
export async function searchJourneysWithRoadRouting({
  routes = [],
  buses = [],
  stops = [],
  trips = [],
  from,
  to,
  fromLat = null,
  fromLng = null,
  toLat = null,
  toLng = null,
  fromPlaceId = '',
  toPlaceId = '',
  busType = '',
  date = '',
  maxTransfers = 2,
  sortBy = 'fastest',
  travelMode = 'DRIVE',
} = {}) {
  const base = searchJourneys({
    routes,
    buses,
    stops,
    trips,
    from,
    to,
    fromLat,
    fromLng,
    toLat,
    toLng,
    busType,
    date,
    maxTransfers,
    sortBy,
  });

  if (!normalize(from) || !normalize(to)) return base;

  const originEndpoint = fromPlaceId
    ? { placeId: fromPlaceId }
    : resolveEndpointCoords(from, fromLat, fromLng, stops);
  const destEndpoint = toPlaceId
    ? { placeId: toPlaceId }
    : resolveEndpointCoords(to, toLat, toLng, stops);

  const serverRoutesEnabled = isServerGoogleMapsEnabled();
  const directionsUrl = buildGoogleMapsDirectionsUrl({
    origin: originEndpoint,
    destination: destEndpoint,
    travelMode,
  });

  if (!serverRoutesEnabled) {
    return {
      ...base,
      roadAlternatives: [],
      meta: {
        ...base.meta,
        googleMapsDirectionsUrl: directionsUrl,
        roadRouting: {
          available: false,
          serverRoutesEnabled: false,
          distanceSource: 'unavailable-google-maps-key-required',
          note: 'GOOGLE_MAPS_SERVER_API_KEY is not set. APSRTC corridor segments use verified corridor polylines; off-corridor road routing requires a Google Routes API key.',
        },
      },
    };
  }

  // Enrich road route + alternatives via Google Routes API
  const roadResult = await computeRoadRoute({
    origin: originEndpoint,
    destination: destEndpoint,
    travelMode,
    alternatives: true,
  });

  const roadAlternatives = roadResult.available
    ? [
        {
          index: 0,
          summary: roadResult.summary || 'Primary road route',
          distanceKm: roadResult.distanceKm,
          durationMins: roadResult.durationMins,
          encodedPolyline: roadResult.encodedPolyline,
          path: roadResult.path,
          steps: roadResult.steps,
          distanceSource: 'google-routes',
          googleMapsDirectionsUrl: roadResult.googleMapsDirectionsUrl,
        },
        ...(roadResult.alternatives ?? []).map((alt) => ({
          ...alt,
          distanceSource: 'google-routes',
          googleMapsDirectionsUrl: roadResult.googleMapsDirectionsUrl,
        })),
      ]
    : [];

  // Enrich top segments with Google Routes road distance/polyline when endpoints have coords
  const enrichJourneyList = async (list) => {
    const enriched = [];
    for (let idx = 0; idx < list.length; idx++) {
      const journey = list[idx];
      if (idx >= 3) {
        enriched.push(journey);
        continue;
      }
      const nextSegments = [];
      for (const seg of journey.segments) {
        if (hasValidCoordinates(seg.fromLocation) && hasValidCoordinates(seg.toLocation)) {
          const segRoad = await computeRoadRoute({
            origin: seg.fromLocation,
            destination: seg.toLocation,
            travelMode: 'DRIVE',
            alternatives: false,
          });
          if (segRoad.available && Number.isFinite(segRoad.distanceKm)) {
            nextSegments.push({
              ...seg,
              distanceKm: segRoad.distanceKm,
              roadDistanceKm: segRoad.distanceKm,
              estimatedDurationMins: segRoad.durationMins ?? seg.estimatedDurationMins,
              estimatedMinutes: segRoad.durationMins ?? seg.estimatedMinutes,
              path: segRoad.path?.length >= 2 ? segRoad.path : seg.path,
              encodedPolyline: segRoad.encodedPolyline,
              distanceSource: 'google-routes',
            });
            continue;
          }
        }
        nextSegments.push(seg);
      }

      const distSummary = summarizeRoadDistance(nextSegments);
      const totalSegmentMins = nextSegments.reduce((sum, s) => sum + s.estimatedDurationMins, 0);

      let originAccess = journey.originAccess;
      if (originAccess && hasValidCoordinates(originAccess.requestedLocation) && hasValidCoordinates(originAccess.location)) {
        const accessRoad = await computeRoadRoute({
          origin: originAccess.requestedLocation,
          destination: originAccess.location,
          travelMode,
          alternatives: false,
        });
        if (accessRoad.available) {
          originAccess = {
            ...originAccess,
            roadDistanceKm: accessRoad.distanceKm,
            durationMins: accessRoad.durationMins,
            distanceSource: 'google-routes',
            path: accessRoad.path,
          };
        }
      }

      let destinationAccess = journey.destinationAccess;
      if (destinationAccess && hasValidCoordinates(destinationAccess.location) && hasValidCoordinates(destinationAccess.requestedLocation)) {
        const accessRoad = await computeRoadRoute({
          origin: destinationAccess.location,
          destination: destinationAccess.requestedLocation,
          travelMode,
          alternatives: false,
        });
        if (accessRoad.available) {
          destinationAccess = {
            ...destinationAccess,
            roadDistanceKm: accessRoad.distanceKm,
            durationMins: accessRoad.durationMins,
            distanceSource: 'google-routes',
            path: accessRoad.path,
          };
        }
      }

      enriched.push({
        ...journey,
        segments: nextSegments,
        roadDistanceKm: distSummary.roadDistanceKm,
        distanceSource: distSummary.distanceSource,
        durationMins: totalSegmentMins + (journey.transferWaitMins ?? 0),
        originAccess,
        destinationAccess,
      });
    }
    return sortJourneysList(enriched, sortBy);
  };

  const [direct, alternatives, hubConnections] = await Promise.all([
    enrichJourneyList(base.direct),
    enrichJourneyList(base.alternatives),
    enrichJourneyList(base.hubConnections),
  ]);

  return {
    ...base,
    direct,
    alternatives,
    hubConnections,
    roadAlternatives,
    meta: {
      ...base.meta,
      googleMapsDirectionsUrl: directionsUrl,
      distanceSource: roadResult.available ? 'google-routes' : base.meta.distanceSource,
      roadRouting: {
        available: roadResult.available,
        serverRoutesEnabled: true,
        distanceSource: roadResult.distanceSource,
        primaryRoadDistanceKm: roadResult.distanceKm,
        primaryRoadDurationMins: roadResult.durationMins,
      },
    },
  };
}
