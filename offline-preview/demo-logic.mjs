export function describeBus(bus, route) {
  const progress = Math.max(0, Math.min(1, Number(bus.progress) || 0));
  const lastIndex = route.stops.length - 1;
  const stopProgress = progress * lastIndex;
  const fromIndex = Math.min(lastIndex, Math.floor(stopProgress));
  const nextIndex = Math.min(lastIndex, fromIndex + 1);
  const currentLocation = fromIndex === lastIndex
    ? route.stops[lastIndex]
    : progress < 0.04
      ? route.stops[0]
      : `Between ${route.stops[fromIndex]} and ${route.stops[nextIndex]}`;
  return {
    currentLocation,
    nextStop: fromIndex === lastIndex ? 'Destination reached' : route.stops[nextIndex],
    remainingStops: route.stops.slice(nextIndex),
    etaMinutes: Math.max(0, Math.round((1 - progress) * route.mins * (Number(bus.speed) > 0 && route.km ? (route.km / (route.mins / 60)) / Number(bus.speed) : 1))),
    speedKph: Math.max(0, Number(bus.speed) || 0),
    progressPercent: Math.round(progress * 100),
  };
}

export function findJourneys(routes, fromValue, toValue, buses = []) {
  const from = String(fromValue || '').trim().toLowerCase();
  const to = String(toValue || '').trim().toLowerCase();
  if (!from || !to) return { direct: [], alternatives: [] };
  const direct = routes.filter((route) => route.origin.toLowerCase().includes(from) && route.destination.toLowerCase().includes(to));
  const alternatives = [];
  for (const first of routes) {
    if (!first.origin.toLowerCase().includes(from)) continue;
    for (const second of routes) {
      if (first.code === second.code || first.destination.toLowerCase() !== second.origin.toLowerCase()) continue;
      if (!second.destination.toLowerCase().includes(to)) continue;
      const firstBus = buses.find((bus) => bus.route === first.code && ['active', 'delayed'].includes(bus.status));
      const secondBus = buses.find((bus) => bus.route === second.code && ['active', 'delayed'].includes(bus.status));
      const firstEta = firstBus ? describeBus(firstBus, first).etaMinutes : first.mins;
      alternatives.push({
        segments: [first, second],
        transfer: first.destination,
        etaMinutes: firstEta + second.mins + 18,
        firstBus,
        secondBus,
      });
    }
  }
  return { direct, alternatives };
}

export function startDemoTrip({ trip, buses }) {
  if (!['scheduled', 'delayed'].includes(trip.status)) return { trip, buses, changed: false };
  const nextBuses = buses.map((bus) => bus.id === 'bus-01'
    ? { ...bus, status: 'active', speed: Math.max(32, bus.speed), progress: Math.max(.08, bus.progress) }
    : bus);
  return { trip: { ...trip, status: 'in progress' }, buses: nextBuses, changed: true };
}

export function completeDemoTrip({ trip, buses }) {
  if (!['in progress', 'delayed'].includes(trip.status)) return { trip, buses, changed: false };
  const nextBuses = buses.map((bus) => bus.id === 'bus-01' ? { ...bus, status: 'completed', speed: 0 } : bus);
  return { trip: { ...trip, status: 'completed' }, buses: nextBuses, changed: true };
}

export function reportDemoDelay({ trip, buses, incidents, report, id }) {
  const route = report.route;
  const reason = report.reason || 'Traffic congestion';
  const nextBuses = buses.map((bus) => bus.route === route && ['active', 'scheduled'].includes(bus.status)
    ? { ...bus, status: 'delayed', speed: Math.max(8, bus.speed - 14) }
    : bus);
  const incident = {
    id,
    type: 'Reported delay',
    route,
    severity: 'medium',
    reason,
    description: `${report.minutes} min delay · ${reason}${report.description ? ` — ${report.description}` : ''}`,
    status: 'monitoring',
  };
  const nextTrip = route === 'VJA-041' ? { ...trip, status: 'delayed' } : trip;
  return { trip: nextTrip, buses: nextBuses, incidents: [incident, ...incidents], incident };
}

export function addDemoIncident({ incidents, report, id }) {
  const incident = { id, ...report, status: 'open' };
  return { incidents: [incident, ...incidents], incident };
}

export function setRecordStatus(records, id, status) {
  let changed = false;
  const updated = records.map((record) => {
    if (record.id !== id) return record;
    changed = true;
    return { ...record, status };
  });
  return { records: updated, changed };
}

export function calculateFleetUtilization(buses) {
  const inService = buses.filter((bus) => ['active', 'delayed'].includes(bus.status));
  if (!inService.length) return 0;
  return Math.round(inService.reduce((sum, bus) => sum + (Number(bus.occupancy) || 0), 0) / inService.length);
}
