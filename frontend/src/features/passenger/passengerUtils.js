/**
 * Radial great-circle Haversine distance (in km).
 * Used strictly for radial nearby-stop sorting — NOT road distance.
 */
export function distanceKm(from, to) {
  if (!from || !to || !Number.isFinite(from.lat) || !Number.isFinite(from.lng) || !Number.isFinite(to.lat) || !Number.isFinite(to.lng)) return null;
  const radians = (value) => (value * Math.PI) / 180;
  const dLat = radians(to.lat - from.lat);
  const dLng = radians(to.lng - from.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function nearestStops(stops = [], location, limit = 8, maxDistanceKm = 80) {
  if (!location) return [];
  return stops
    .map((stop) => {
      const radial = distanceKm(location, stop.location);
      return {
        ...stop,
        radialSortKm: radial,
        distanceKm: radial,
        distanceBasis: 'radial-sort-only',
      };
    })
    .filter((stop) => stop.distanceKm != null && stop.distanceKm <= maxDistanceKm)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, limit);
}

export function routeProgressPercent(bus, route) {
  const total = Number(route?.roadDistanceKm ?? route?.distanceKm);
  const progress = Number(bus?.location?.progressKm);
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(progress)) return 0;
  const directedProgress = bus.location.direction === -1 ? total - progress : progress;
  return Math.max(0, Math.min(100, Math.round((directedProgress / total) * 100)));
}

export function formatFareRange(fare) {
  if (!fare) return 'Fare not published';
  if (Number.isFinite(fare.min) && Number.isFinite(fare.max)) {
    return fare.min === fare.max ? `~₹${fare.min} (indicative)` : `~₹${fare.min}–₹${fare.max} (indicative)`;
  }
  if (Number.isFinite(fare.estimatedInr)) return `~₹${fare.estimatedInr} (indicative)`;
  return 'Confirm fare on apsrtconline.in';
}

export function formatDistanceSourceLabel(distanceSource) {
  if (distanceSource === 'google-routes') return 'Google Maps Road Route';
  if (distanceSource === 'google-routes-polyline') return 'Google Road Polyline';
  if (distanceSource === 'corridor-polyline') return 'Corridor Polyline';
  if (distanceSource === 'radial-sort-only') return 'Radial sort only';
  if (distanceSource === 'unavailable-google-maps-key-required') return 'Road routing requires Google key';
  return 'Corridor estimate';
}

export function buildExternalGoogleMapsDirectionsUrl({ origin, destination, travelMode = 'DRIVE' } = {}) {
  const params = new URLSearchParams({ api: '1' });
  const toParam = (pt) => {
    if (!pt) return '';
    if (typeof pt === 'string') return pt.trim();
    if (Number.isFinite(pt.lat) && Number.isFinite(pt.lng)) return `${pt.lat},${pt.lng}`;
    if (pt.location && Number.isFinite(pt.location.lat) && Number.isFinite(pt.location.lng)) {
      return `${pt.location.lat},${pt.location.lng}`;
    }
    return String(pt.name ?? pt.label ?? '').trim();
  };
  const orig = toParam(origin);
  const dest = toParam(destination);
  if (orig) params.set('origin', orig);
  if (dest) params.set('destination', dest);
  const modeMap = { DRIVE: 'driving', WALK: 'walking', TWO_WHEELER: 'driving', TRANSIT: 'transit' };
  params.set('travelmode', modeMap[String(travelMode).toUpperCase()] ?? 'driving');
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function formatGpsBadge(bus) {
  const src = bus?.gpsSource ?? bus?.location?.source ?? 'simulated';
  const status = bus?.trackingStatus ?? (src === 'simulated' ? 'simulated' : 'unavailable');
  if (src === 'simulated' || status === 'simulated') {
    return { text: 'SIMULATED GPS', tone: 'simulated' };
  }
  if (status === 'live') {
    const label = src === 'crew-gps' ? 'CREW GPS · LIVE' : 'AUTHORIZED GPS · LIVE';
    return { text: label, tone: 'live' };
  }
  if (status === 'aging') {
    return { text: `GPS AGING (${bus?.gpsAgeSeconds ?? '?'}s)`, tone: 'aging' };
  }
  if (status === 'stale') {
    return { text: `GPS STALE (${bus?.gpsAgeSeconds ?? '?'}s)`, tone: 'stale' };
  }
  return { text: 'TRACKING UNAVAILABLE', tone: 'unavailable' };
}

const LEG_COLORS = ['#0d9584', '#3478d4', '#d97706'];

export function buildMultiLegPolylines(journey) {
  if (!journey?.segments?.length) return [];
  return journey.segments
    .map((segment, index) => {
      const path = segment.path?.length >= 2 ? segment.path : (segment.route?.path ?? []);
      if (path.length < 2) return null;
      return {
        id: `leg-${index}-${segment.route?.code ?? segment.routeCode ?? index}`,
        positions: path.map((point) => [point.lat, point.lng]),
        color: LEG_COLORS[index % LEG_COLORS.length],
        weight: 5,
        opacity: 0.88,
        dashArray: index === 0 ? undefined : '8 6',
        label: `Leg ${index + 1}: ${segment.routeName ?? segment.route?.name ?? ''} (${segment.from} → ${segment.to})`,
      };
    })
    .filter(Boolean);
}

export function buildFollowJourneyState({ journey, origin, destination }) {
  if (!journey?.segments?.length) return null;
  const activeSegmentIndex = journey.segments.findIndex((segment) => segment.activeBus);
  if (activeSegmentIndex < 0) return null;
  const selectedBus = journey.segments[activeSegmentIndex].activeBus;
  return {
    ...journey,
    origin: origin || journey.segments[0]?.from || '',
    destination: destination || journey.segments.at(-1)?.to || '',
    busId: selectedBus.busId,
    busNumber: selectedBus.busNumber,
    activeSegmentIndex,
    selectedAt: new Date().toISOString(),
    label: 'Demonstration itinerary',
  };
}

export function getDemoReservationStore() {
  try {
    return JSON.parse(localStorage.getItem('apsrtc.demo.reservations') || '[]');
  } catch {
    return [];
  }
}
