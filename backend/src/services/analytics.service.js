export function summarizeOperations({ buses, trips, routes, incidents, bookings = [], sosAlerts = [] }) {
  const measuredTrips = trips.filter((trip) => ['in_progress', 'delayed', 'completed'].includes(trip.status));
  const onTimeTrips = measuredTrips.filter((trip) => (trip.delayMinutes ?? 0) <= 5).length;
  const confirmedBookings = bookings.filter((booking) => booking.status !== 'cancelled');
  return {
    fleet: {
      total: buses.length,
      active: buses.filter((bus) => ['active', 'delayed'].includes(bus.status)).length,
      delayed: buses.filter((bus) => bus.status === 'delayed').length,
      maintenance: buses.filter((bus) => bus.status === 'maintenance').length,
      offline: buses.filter((bus) => bus.status === 'offline').length,
    },
    trips: {
      active: trips.filter((trip) => ['in_progress', 'delayed', 'boarding'].includes(trip.status)).length,
      total: trips.length,
      measured: measuredTrips.length,
      onTimePercent: measuredTrips.length ? Math.round((onTimeTrips / measuredTrips.length) * 1000) / 10 : 0,
    },
    routes: {
      total: routes.length,
      active: routes.filter((route) => route.active !== false).length,
      ghatRoutes: routes.filter((route) => route.isGhat).length,
    },
    incidents: {
      open: incidents.filter((incident) => incident.status !== 'closed').length,
    },
    sos: {
      active: sosAlerts.filter((alert) => alert.status !== 'resolved').length,
    },
    bookings: {
      confirmed: confirmedBookings.length,
      demoRevenueInr: confirmedBookings.reduce((sum, item) => sum + (Number(item.fareTotal) || 0), 0),
    },
    dataMode: 'demo',
  };
}

export function analyzeDelays(trips, routes) {
  return routes.map((route) => {
    const routeTrips = trips.filter((trip) => trip.routeId === route.code);
    const delayedTrips = routeTrips.filter((trip) => (trip.delayMinutes ?? 0) > 5);
    return {
      routeCode: route.code,
      routeName: route.name,
      isGhat: Boolean(route.isGhat),
      trips: routeTrips.length,
      delayedTrips: delayedTrips.length,
      averageDelayMinutes: delayedTrips.length
        ? Math.round(delayedTrips.reduce((sum, trip) => sum + trip.delayMinutes, 0) / delayedTrips.length)
        : 0,
    };
  });
}

export function analyzeRoutePerformance(trips, routes, buses) {
  return routes.map((route) => {
    const routeTrips = trips.filter((trip) => trip.routeId === route.code);
    const measuredTrips = routeTrips.filter((trip) => ['in_progress', 'delayed', 'completed'].includes(trip.status));
    const averageDelay = measuredTrips.reduce((sum, trip) => sum + (trip.delayMinutes ?? 0), 0) / Math.max(1, measuredTrips.length);
    const routeBuses = buses.filter((bus) => bus.routeId === route.code && ['active', 'delayed'].includes(bus.status));
    const averageOccupancy = routeBuses.length
      ? Math.round(routeBuses.reduce((sum, bus) => sum + (bus.occupancyPercent ?? 0), 0) / routeBuses.length)
      : 0;
    return {
      routeCode: route.code,
      routeName: route.name,
      distanceKm: route.distanceKm,
      isGhat: Boolean(route.isGhat),
      activeBuses: routeBuses.length,
      averageOccupancyPercent: averageOccupancy,
      trips: routeTrips.length,
      measuredTrips: measuredTrips.length,
      averageDelayMinutes: Math.round(averageDelay),
    };
  });
}

export function detectDemoAnomalies(buses, incidents) {
  const lowSpeed = buses
    .filter((bus) => ['active', 'delayed'].includes(bus.status) && bus.speedKph < 20)
    .map((bus) => ({
      id: `speed-${bus._id}`,
      type: 'low-speed',
      severity: 'medium',
      busNumber: bus.busNumber,
      routeCode: bus.routeId,
      description: 'Sample bus speed is below the demo threshold.',
      source: 'rule-based-demo',
    }));
  const openIncidents = incidents
    .filter((incident) => incident.status !== 'closed')
    .map((incident) => ({
      id: incident._id,
      type: 'reported-incident',
      severity: incident.severity,
      routeCode: incident.routeCode,
      description: incident.description,
      source: incident.source,
    }));
  return [...lowSpeed, ...openIncidents];
}

export function analyzeRevenue({ bookings = [], routes = [] }) {
  const routeMap = new Map(routes.map((route) => [route.code, route]));
  const byRoute = new Map();
  let confirmedCount = 0;
  let cancelledCount = 0;
  let totalRevenueInr = 0;
  let totalRefundedInr = 0;

  for (const booking of bookings) {
    const isCancelled = booking.status === 'cancelled';
    if (isCancelled) {
      cancelledCount += 1;
      totalRefundedInr += Number(booking.refundAmount) || 0;
      continue;
    }
    confirmedCount += 1;
    const fare = Number(booking.fareTotal) || 0;
    totalRevenueInr += fare;
    const key = booking.routeId || 'unassigned';
    const current = byRoute.get(key) ?? {
      routeCode: key,
      routeName: routeMap.get(key)?.name ?? key,
      bookings: 0,
      seats: 0,
      revenueInr: 0,
    };
    current.bookings += 1;
    current.seats += Array.isArray(booking.seats) ? booking.seats.length : 1;
    current.revenueInr += fare;
    byRoute.set(key, current);
  }

  return {
    confirmedBookings: confirmedCount,
    cancelledBookings: cancelledCount,
    totalDemoRevenueInr: totalRevenueInr,
    totalDemoRefundedInr: totalRefundedInr,
    byRoute: [...byRoute.values()].sort((a, b) => b.revenueInr - a.revenueInr),
    source: 'demo-bookings',
  };
}

export const demoHistory = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, index) => ({
  day,
  completedTrips: [362, 388, 375, 402, 421, 397, 346][index],
  onTimePercent: [91, 94, 89, 93, 88, 95, 92][index],
  source: 'illustrative-demo',
}));
