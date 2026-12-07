import { estimateEtaMinutes, estimateStopEtas } from './eta.service.js';
import { routeDistances, routeProgressKm } from './geo.utils.js';
import { computeTrackingFreshness, isLiveReportedSource, normalizeGpsSource } from './gpsTracking.service.js';
import { emitFleetPositions } from './realtime.service.js';
import { listRecords, updateRecord } from './repository.js';

const intervalMs = 5000;

function resolveRoutePath(route) {
  if (Array.isArray(route?.roadPath) && route.roadPath.length >= 2) return route.roadPath;
  return route?.path ?? [];
}

function interpolateRoute(routePath, distanceAlongKm, distances) {
  if (!routePath?.length) return null;
  if (routePath.length === 1 || distances.totalKm === 0) return routePath[0];
  const target = Math.max(0, Math.min(distances.totalKm, distanceAlongKm));
  let walked = 0;
  for (let i = 0; i < routePath.length - 1; i++) {
    const from = routePath[i];
    const to = routePath[i + 1];
    const segment = distances.segments[i];
    if (walked + segment >= target) {
      const ratio = segment === 0 ? 0 : (target - walked) / segment;
      return { lat: from.lat + (to.lat - from.lat) * ratio, lng: from.lng + (to.lng - from.lng) * ratio };
    }
    walked += segment;
  }
  return routePath.at(-1);
}

export function startGpsSimulation(io) {
  const progressByBus = new Map();
  let running = false;
  let timer;

  const tick = async () => {
    if (!running) return;
    const [buses, routes, trips, stops] = await Promise.all([
      listRecords('buses'),
      listRecords('routes'),
      listRecords('trips'),
      listRecords('stops'),
    ]);
    const routeByCode = new Map(routes.map((route) => [route.code, route]));

    const updates = buses
      .filter((bus) => {
        if (!['active', 'delayed'].includes(bus.status) || !bus.routeId) return false;
        const source = normalizeGpsSource(bus.gpsSource ?? bus.location?.source ?? 'simulated');
        // Never overwrite actively reporting genuine/crew/official GPS buses
        if (isLiveReportedSource(source) || source === 'none') return false;
        return source === 'simulated';
      })
      .map(async (bus) => {
        const route = routeByCode.get(bus.routeId);
        const routePath = resolveRoutePath(route);
        if (!routePath.length) return null;
        const distances = routeDistances(routePath);
        if (!distances.totalKm) return null;

        let state = progressByBus.get(String(bus._id));
        if (!state) {
          const progress = Number.isFinite(bus.location?.progressKm)
            ? bus.location.progressKm
            : routeProgressKm(routePath, bus.location);
          const midpoint = distances.totalKm / 2;
          const direction = bus.location?.direction === -1 || bus.location?.direction === 1
            ? bus.location.direction
            : progress >= midpoint ? -1 : 1;
          state = { progressKm: progress, direction, phase: 0 };
        }

        const baseSpeed = route.isGhat ? 22 : 28;
        const speedKph = baseSpeed + ((state.phase * 7 + String(bus._id).length * 13) % (route.isGhat ? 18 : 26));
        state.progressKm += state.direction * speedKph * (intervalMs / 3_600_000);
        if (state.progressKm >= distances.totalKm) { state.progressKm = distances.totalKm; state.direction = -1; }
        if (state.progressKm <= 0) { state.progressKm = 0; state.direction = 1; }
        state.phase += 1;
        progressByBus.set(String(bus._id), state);

        const coords = interpolateRoute(routePath, state.progressKm, distances);
        const now = new Date();
        const location = {
          ...coords,
          updatedAt: now,
          source: 'simulated',
          progressKm: Math.round(state.progressKm * 100) / 100,
          direction: state.direction,
        };

        await updateRecord('buses', bus._id, {
          location,
          geo: { type: 'Point', coordinates: [coords.lng, coords.lat] },
          speedKph,
          gpsSource: 'simulated',
          gpsProvider: 'apsrtc-demo-simulator',
          trackingStatus: 'simulated',
        });

        const activeTrip = trips.find((trip) => String(trip.busId) === String(bus._id) && ['in_progress', 'delayed'].includes(trip.status));
        const destination = state.direction === -1 ? routePath[0] : routePath.at(-1);
        const eta = estimateEtaMinutes({
          location,
          destination,
          routePath,
          speedKph,
          fallbackDurationMins: route.estimatedDurationMins,
          delayMinutes: activeTrip?.delayMinutes ?? 0,
          isGhat: Boolean(route.isGhat),
          direction: state.direction,
          progressKm: location.progressKm,
        });
        const upcomingStops = estimateStopEtas({
          bus: { ...bus, location, speedKph },
          route,
          stops,
          delayMinutes: activeTrip?.delayMinutes ?? 0,
        });
        const trackingFreshness = computeTrackingFreshness({
          ...bus,
          location,
          gpsSource: 'simulated',
          trackingStatus: 'simulated',
        }, now.getTime());

        return {
          busId: String(bus._id),
          busNumber: bus.busNumber,
          registrationNumber: bus.registrationNumber,
          serviceNumber: bus.serviceNumber || activeTrip?.serviceNumber || '',
          routeCode: route.code,
          routeName: route.name,
          tripId: activeTrip?._id ?? null,
          tripCode: activeTrip?.tripCode ?? null,
          location,
          speedKph,
          status: bus.status,
          ...eta,
          nextStop: upcomingStops[0] ?? null,
          gpsSource: 'simulated',
          gpsProvider: 'apsrtc-demo-simulator',
          trackingStatus: 'simulated',
          trackingFreshness,
        };
      });

    const positions = (await Promise.all(updates)).filter(Boolean);
    if (positions.length) {
      emitFleetPositions(io, {
        gpsSource: 'simulated',
        generatedAt: new Date().toISOString(),
        positions,
      });
    }
  };

  return {
    start() {
      if (running) return;
      running = true;
      timer = setInterval(() => tick().catch((error) => console.error('GPS simulation update failed:', error.message)), intervalMs);
      timer.unref?.();
      void tick().catch((error) => console.error('GPS simulation start failed:', error.message));
    },
    stop() { running = false; if (timer) clearInterval(timer); },
    status() { return { enabled: running, intervalMs, source: 'simulated' }; },
  };
}
