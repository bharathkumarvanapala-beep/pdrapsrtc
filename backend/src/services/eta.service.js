import {
  distanceKm,
  hasValidCoordinates,
  routeLengthKm,
  routeProgressKm,
} from './geo.utils.js';
import {
  computeRoadRoute,
  decodePolyline,
  isServerGoogleMapsEnabled,
} from './googleMaps.service.js';

export { distanceKm, routeLengthKm, routeProgressKm };

function resolveSpeedProfile(speedKph, isGhat = false) {
  if (Number.isFinite(speedKph)) {
    if (speedKph <= 0) {
      return { stopped: true, usableSpeed: 0, trafficState: 'stopped' };
    }
    if (speedKph < 10) {
      return {
        stopped: false,
        usableSpeed: Math.max(2, speedKph),
        trafficState: isGhat ? 'ghat-crawl' : 'slow-traffic',
      };
    }
    return {
      stopped: false,
      usableSpeed: isGhat ? Math.min(speedKph, 35) : speedKph,
      trafficState: isGhat ? 'ghat-normal' : 'normal',
    };
  }
  return {
    stopped: false,
    usableSpeed: isGhat ? 22 : 32,
    trafficState: isGhat ? 'ghat-default' : 'default-speed',
  };
}

export function estimateEtaMinutes({
  location,
  destination,
  routePath,
  encodedPolyline,
  roadDistanceKm,
  roadDurationMins,
  speedKph,
  fallbackDurationMins = 30,
  delayMinutes = 0,
  isGhat = false,
  direction,
  progressKm,
} = {}) {
  const safeDelay = Math.max(0, Number.isFinite(delayMinutes) ? delayMinutes : 0);
  const decodedPolyline = typeof encodedPolyline === 'string' && encodedPolyline.trim()
    ? decodePolyline(encodedPolyline)
    : [];
  const activePath = decodedPolyline.length >= 2
    ? decodedPolyline
    : Array.isArray(routePath) && routePath.length >= 2
      ? routePath
      : [];

  const hasGeo = hasValidCoordinates(location) && (hasValidCoordinates(destination) || activePath.length >= 2);

  if (!hasGeo) {
    return {
      etaMinutes: Math.max(1, Math.round(fallbackDurationMins + safeDelay)),
      remainingKm: null,
      roadDistanceKm: Number.isFinite(roadDistanceKm) ? roadDistanceKm : null,
      distanceSource: Number.isFinite(roadDistanceKm) ? 'google-routes' : 'fallback-duration',
      stopped: false,
      trafficState: 'fallback-duration',
      source: 'demo-calculation',
    };
  }

  let remainingKm = null;
  let distanceSource = 'corridor-polyline';

  if (Number.isFinite(roadDistanceKm) && roadDistanceKm >= 0) {
    remainingKm = roadDistanceKm;
    distanceSource = 'google-routes';
  } else if (activePath.length >= 2) {
    const total = routeLengthKm(activePath);
    const currentProgress = Number.isFinite(progressKm) ? progressKm : routeProgressKm(activePath, location);
    const inferredDir = direction === -1 ? -1 : direction === 1 ? 1 : currentProgress >= total / 2 ? -1 : 1;
    remainingKm = inferredDir === -1 ? Math.max(0, currentProgress) : Math.max(0, total - currentProgress);
    distanceSource = decodedPolyline.length >= 2 ? 'google-routes-polyline' : 'corridor-polyline';
  } else {
    remainingKm = distanceKm(location, destination);
    distanceSource = 'straight-line-fallback';
  }

  const roundedKm = remainingKm == null ? null : Math.round(remainingKm * 10) / 10;
  const speed = resolveSpeedProfile(speedKph, isGhat);

  if (speed.stopped) {
    return {
      etaMinutes: null,
      remainingKm: roundedKm,
      roadDistanceKm: distanceSource === 'straight-line-fallback' ? null : roundedKm,
      distanceSource,
      stopped: true,
      trafficState: speed.trafficState,
      source: 'demo-calculation',
    };
  }

  if (Number.isFinite(roadDurationMins) && roadDurationMins > 0 && distanceSource === 'google-routes') {
    return {
      etaMinutes: Math.max(1, Math.round(roadDurationMins + safeDelay)),
      remainingKm: roundedKm,
      roadDistanceKm: roundedKm,
      distanceSource: 'google-routes',
      stopped: false,
      trafficState: speed.trafficState,
      source: 'google-routes',
    };
  }

  const travelMinutes = remainingKm == null ? fallbackDurationMins : (remainingKm / speed.usableSpeed) * 60;
  return {
    etaMinutes: Math.max(1, Math.round(travelMinutes + safeDelay)),
    remainingKm: roundedKm,
    roadDistanceKm: distanceSource === 'straight-line-fallback' ? null : roundedKm,
    distanceSource,
    stopped: false,
    trafficState: speed.trafficState,
    source: 'demo-calculation',
  };
}

export async function estimateRoadEtaMinutes({
  location,
  destination,
  route,
  speedKph,
  fallbackDurationMins = 30,
  delayMinutes = 0,
  direction,
  progressKm,
  travelMode = 'DRIVE',
} = {}) {
  if (hasValidCoordinates(location) && hasValidCoordinates(destination) && isServerGoogleMapsEnabled()) {
    const road = await computeRoadRoute({
      origin: location,
      destination,
      travelMode,
      alternatives: false,
    });
    if (road.available && Number.isFinite(road.distanceKm)) {
      return estimateEtaMinutes({
        location,
        destination,
        routePath: road.path,
        roadDistanceKm: road.distanceKm,
        roadDurationMins: road.durationMins,
        speedKph,
        fallbackDurationMins,
        delayMinutes,
        isGhat: Boolean(route?.isGhat),
        direction,
        progressKm,
      });
    }
  }

  return estimateEtaMinutes({
    location,
    destination,
    routePath: route?.path,
    encodedPolyline: route?.encodedPolyline,
    speedKph,
    fallbackDurationMins: route?.estimatedDurationMins ?? fallbackDurationMins,
    delayMinutes,
    isGhat: Boolean(route?.isGhat),
    direction,
    progressKm,
  });
}

export function estimateStopEtas({ bus, route, stops = [], delayMinutes = 0 }) {
  const decodedPolyline = typeof route?.encodedPolyline === 'string' && route.encodedPolyline.trim()
    ? decodePolyline(route.encodedPolyline)
    : [];
  const activePath = decodedPolyline.length >= 2 ? decodedPolyline : (route?.path ?? []);
  const distanceSource = decodedPolyline.length >= 2 ? 'google-routes-polyline' : 'corridor-polyline';

  if (!hasValidCoordinates(bus?.location) || !activePath.length || !route?.stops?.length) return [];

  const routeLength = routeLengthKm(activePath);
  const busProgress = Number.isFinite(bus.location.progressKm)
    ? bus.location.progressKm
    : routeProgressKm(activePath, bus.location);
  const direction =
    bus.location.direction === -1
      ? -1
      : bus.location.direction === 1
        ? 1
        : busProgress >= routeLength / 2
          ? -1
          : 1;

  const isGhat = Boolean(route.isGhat);
  const speed = resolveSpeedProfile(bus.speedKph, isGhat);
  const safeDelay = Math.max(0, Number.isFinite(delayMinutes) ? delayMinutes : 0);

  return route.stops
    .map((stopName) => {
      const normalizedStop = String(stopName ?? '').trim().toLowerCase();
      const stop = stops.find(
        (candidate) =>
          String(candidate.name ?? '').trim().toLowerCase() === normalizedStop &&
          (!candidate.routeCodes?.length || candidate.routeCodes.includes(route.code))
      );
      if (!hasValidCoordinates(stop?.location)) return null;

      const stopProgress = routeProgressKm(activePath, stop.location);
      const distanceToStop = direction === 1 ? stopProgress - busProgress : busProgress - stopProgress;
      if (distanceToStop < -0.4) return null;

      const distanceKmRemaining = Math.max(0, distanceToStop);
      const roundedDist = Math.round(distanceKmRemaining * 10) / 10;
      const etaMinutes = speed.stopped
        ? null
        : Math.max(1, Math.round((distanceKmRemaining / speed.usableSpeed) * 60 + safeDelay));

      return {
        stopId: stop._id,
        stopCode: stop.code,
        stopName: stop.name,
        city: stop.city,
        distanceKm: roundedDist,
        roadDistanceKm: roundedDist,
        distanceSource,
        etaMinutes,
        etaAt: etaMinutes == null ? null : new Date(Date.now() + etaMinutes * 60_000).toISOString(),
        stopped: speed.stopped,
        trafficState: speed.trafficState,
        source: 'demo-calculation',
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.distanceKm - right.distanceKm);
}
