import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { optionalAuth, requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody, validateIdParam } from '../../middleware/validate.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { createRecord, getRecord, listRecords, removeRecord, updateRecord } from '../../services/repository.js';
import { estimateEtaMinutes, estimateStopEtas } from '../../services/eta.service.js';
import { hasValidCoordinates, sortStopsByDistance } from '../../services/geo.utils.js';
import { computeTrackingFreshness } from '../../services/gpsTracking.service.js';
import { emitToRecipient, emitToRoles, notifyDemoDataChanged } from '../../services/realtime.service.js';
import {
  analyzeDelays,
  analyzeRevenue,
  analyzeRoutePerformance,
  demoHistory,
  detectDemoAnomalies,
  summarizeOperations,
} from '../../services/analytics.service.js';
import {
  assistanceSchema,
  assistanceUpdateSchema,
  busSchema,
  complaintAdminPatchSchema,
  complaintSchema,
  depotSchema,
  incidentAdminPatchSchema,
  incidentSchema,
  lostPropertySchema,
  lostPropertyUpdateSchema,
  nonEmptyPartial,
  passengerAdminPatchSchema,
  passengerMePatchSchema,
  routeSchema,
  savedJourneySchema,
  savedPassengerSchema,
  sosSchema,
  sosUpdateSchema,
  stopSchema,
  tripSchema,
} from './resource.schemas.js';

const router = Router();

const list = (collection, options = {}) => asyncHandler(async (request, response) => {
  const allowedFilters = options.filters ?? [];
  const filters = Object.fromEntries(
    allowedFilters
      .map((key) => [key, request.query[key]?.toString().slice(0, 100)])
      .filter(([, value]) => value),
  );
  let records = await listRecords(collection, filters);
  if (options.search?.length) {
    const query = String(request.query.q ?? '').toLowerCase().trim();
    const city = String(request.query.city ?? '').toLowerCase().trim();
    if (query) records = records.filter((record) => options.search.some((field) => String(record[field] ?? '').toLowerCase().includes(query)));
    if (city) records = records.filter((record) => String(record.city ?? '').toLowerCase().includes(city));
  }
  response.json({ status: 'ok', data: records, count: records.length, dataMode: request.app.locals.dataMode });
});

const create = (collection, schema, roles = ['admin']) => [
  requireAuth,
  requireRoles(...roles),
  validateBody(schema),
  asyncHandler(async (request, response) => {
    const record = await createRecord(collection, request.validatedBody);
    notifyDemoDataChanged(request, collection);
    response.status(201).json({ status: 'ok', data: record });
  }),
];

const update = (collection, schema) => [
  requireAuth,
  requireRoles('admin'),
  validateIdParam(),
  validateBody(nonEmptyPartial(schema)),
  asyncHandler(async (request, response) => {
    const record = await updateRecord(collection, request.params.id, request.validatedBody);
    if (!record) return response.status(404).json({ status: 'error', message: 'Record not found.' });
    notifyDemoDataChanged(request, collection);
    response.json({ status: 'ok', data: record });
  }),
];

const remove = (collection) => [
  requireAuth,
  requireRoles('admin'),
  validateIdParam(),
  asyncHandler(async (request, response) => {
    const deleted = await removeRecord(collection, request.params.id);
    if (!deleted) return response.status(404).json({ status: 'error', message: 'Record not found.' });
    notifyDemoDataChanged(request, collection);
    response.status(204).end();
  }),
];

function computeStopEtasForBusList({ buses, routes, stops, trips, stopFilter = null }) {
  return buses
    .filter((bus) => ['active', 'delayed'].includes(bus.status))
    .flatMap((bus) => {
      if (stopFilter && !stopFilter.routeCodes?.includes(bus.routeId)) return [];
      const route = routes.find((item) => item.code === bus.routeId);
      if (!route) return [];
      const trip = trips.find((item) => item.busId === bus._id && ['in_progress', 'delayed'].includes(item.status));
      return estimateStopEtas({ bus, route, stops, delayMinutes: trip?.delayMinutes ?? 0 })
        .filter((eta) => !stopFilter || eta.stopId === stopFilter._id)
        .map((eta) => {
          const freshness = computeTrackingFreshness(bus);
          return {
            busId: bus._id,
            busNumber: bus.busNumber,
            registrationNumber: bus.registrationNumber,
            serviceNumber: bus.serviceNumber || trip?.serviceNumber || '',
            routeCode: route.code,
            routeName: route.name,
            status: bus.status,
            gpsSource: freshness.gpsSource,
            trackingStatus: freshness.trackingStatus,
            lastGpsAt: freshness.lastGpsAt,
            gpsAgeSeconds: freshness.gpsAgeSeconds,
            ...eta,
          };
        });
    })
    .sort((left, right) => left.etaMinutes - right.etaMinutes);
}

async function resolveAuthenticatedPassenger(request) {
  const passengers = await listRecords('passengers');
  const profileId = request.user?.profileId;
  if (profileId) {
    const matched = passengers.find((item) => String(item._id) === String(profileId));
    if (matched) return matched;
  }
  const sub = String(request.user?.sub ?? '');
  return passengers.find((item) => String(item._id) === sub) ?? null;
}

// Depots CRUD
router.get('/depots', list('depots', { filters: ['district', 'active'], search: ['code', 'name', 'district'] }));
router.post('/depots', ...create('depots', depotSchema));
router.patch('/depots/:id', ...update('depots', depotSchema));
router.delete('/depots/:id', ...remove('depots'));

// Buses CRUD
router.get('/buses', list('buses', { filters: ['status', 'routeId', 'depotId', 'busType'] }));
router.post('/buses', ...create('buses', busSchema));
router.patch('/buses/:id', ...update('buses', busSchema));
router.delete('/buses/:id', ...remove('buses'));

// Routes CRUD & legacy search
router.get('/routes', list('routes', { filters: ['active', 'depotId', 'isGhat'] }));
router.post('/routes', ...create('routes', routeSchema));
router.patch('/routes/:id', ...update('routes', routeSchema));
router.delete('/routes/:id', ...remove('routes'));
router.get('/routes/search', asyncHandler(async (request, response) => {
  const from = String(request.query.from ?? '').trim().slice(0, 100).toLowerCase();
  const to = String(request.query.to ?? '').trim().slice(0, 100).toLowerCase();
  if (!from || !to) return response.status(400).json({ status: 'error', message: 'Provide both from and to locations.' });
  const routes = await listRecords('routes');
  const data = routes.filter((route) =>
    (route.origin.toLowerCase().includes(from) && route.destination.toLowerCase().includes(to))
    || (route.origin.toLowerCase().includes(to) && route.destination.toLowerCase().includes(from)),
  );
  response.json({ status: 'ok', data, count: data.length, dataMode: request.app.locals.dataMode });
}));

// Stops CRUD & geospatial distance sorting
router.get('/stops', asyncHandler(async (request, response) => {
  const query = String(request.query.q ?? '').toLowerCase().trim().slice(0, 100);
  const city = String(request.query.city ?? '').toLowerCase().trim().slice(0, 100);
  const mandal = String(request.query.mandal ?? '').toLowerCase().trim().slice(0, 100);
  const district = String(request.query.district ?? '').toLowerCase().trim().slice(0, 100);
  const lat = request.query.lat !== undefined ? Number(request.query.lat) : null;
  const lng = request.query.lng !== undefined ? Number(request.query.lng) : null;
  const radiusKm = request.query.radiusKm !== undefined ? Number(request.query.radiusKm) : null;
  const hasCoords = hasValidCoordinates({ lat, lng });

  let stops = await listRecords('stops');
  if (query) {
    stops = stops.filter((stop) =>
      [stop.name, stop.code, stop.city, stop.mandal, stop.district].some((value) => String(value ?? '').toLowerCase().includes(query)),
    );
  }
  if (city) stops = stops.filter((stop) => String(stop.city ?? '').toLowerCase().includes(city));
  if (mandal) stops = stops.filter((stop) => String(stop.mandal ?? '').toLowerCase().includes(mandal));
  if (district) stops = stops.filter((stop) => String(stop.district ?? '').toLowerCase().includes(district));

  if (hasCoords) {
    stops = sortStopsByDistance(stops, { lat, lng }, {
      radiusKm: Number.isFinite(radiusKm) && radiusKm > 0 ? radiusKm : null,
      limit: 500,
    });
  }

  const [buses, routes, trips] = await Promise.all([listRecords('buses'), listRecords('routes'), listRecords('trips')]);
  const data = stops.map((stop) => ({
    ...stop,
    nextBuses: computeStopEtasForBusList({ buses, routes, stops, trips, stopFilter: stop }),
  }));

  response.json({ status: 'ok', data, count: data.length, gpsSource: 'simulated', etaSource: 'demo-calculation', dataMode: request.app.locals.dataMode });
}));

router.post('/stops', ...create('stops', stopSchema));
router.patch('/stops/:id', ...update('stops', stopSchema));
router.delete('/stops/:id', ...remove('stops'));

// Trips CRUD (read strips crewId for non-crew/non-admin)
router.get('/trips', optionalAuth, asyncHandler(async (request, response) => {
  const filters = {};
  for (const key of ['status', 'routeId', 'busId', 'depotId']) {
    if (request.query[key]) filters[key] = String(request.query[key]).slice(0, 80);
  }
  const records = await listRecords('trips', filters);
  const canSeeCrew = ['admin', 'crew', 'intelligence'].includes(request.user?.role);
  const data = canSeeCrew ? records : records.map(({ crewId: _hidden, ...rest }) => rest);
  response.json({ status: 'ok', data, count: data.length, dataMode: request.app.locals.dataMode });
}));
router.post('/trips', ...create('trips', tripSchema));
router.patch('/trips/:id', ...update('trips', tripSchema));
router.delete('/trips/:id', ...remove('trips'));

// Passengers (admin list & patch + self-service /passenger/*)
router.get('/passengers', requireAuth, requireRoles('admin'), list('passengers'));
router.get('/passengers/:id', requireAuth, requireRoles('admin'), validateIdParam(), asyncHandler(async (request, response) => {
  const record = await getRecord('passengers', request.params.id);
  if (!record) return response.status(404).json({ status: 'error', message: 'Passenger not found.' });
  response.json({ status: 'ok', data: record });
}));
router.patch('/passengers/:id', requireAuth, requireRoles('admin'), validateIdParam(), validateBody(passengerAdminPatchSchema), asyncHandler(async (request, response) => {
  const record = await updateRecord('passengers', request.params.id, request.validatedBody);
  if (!record) return response.status(404).json({ status: 'error', message: 'Passenger not found.' });
  notifyDemoDataChanged(request, 'passengers');
  response.json({ status: 'ok', data: record });
}));

router.get('/passenger/me', requireAuth, requireRoles('passenger'), asyncHandler(async (request, response) => {
  const passenger = await resolveAuthenticatedPassenger(request);
  if (!passenger) return response.status(404).json({ status: 'error', message: 'Passenger profile not found.' });
  const complaints = (await listRecords('complaints', { passengerId: passenger._id }));
  response.json({ status: 'ok', data: { passenger, complaints, mode: request.user?.demo ? 'demo' : 'account' } });
}));

router.patch('/passenger/me', requireAuth, requireRoles('passenger'), validateBody(passengerMePatchSchema), asyncHandler(async (request, response) => {
  const passenger = await resolveAuthenticatedPassenger(request);
  if (!passenger) return response.status(404).json({ status: 'error', message: 'Passenger profile not found.' });
  const patch = { ...request.validatedBody };
  if (patch.notificationPreferences) {
    patch.notificationPreferences = { ...(passenger.notificationPreferences ?? {}), ...patch.notificationPreferences };
  }
  const updated = await updateRecord('passengers', passenger._id, patch);
  notifyDemoDataChanged(request, 'passengers');
  response.json({ status: 'ok', data: updated });
}));

router.get('/passenger/complaints', requireAuth, requireRoles('passenger'), asyncHandler(async (request, response) => {
  const passenger = await resolveAuthenticatedPassenger(request);
  if (!passenger) return response.status(404).json({ status: 'error', message: 'Passenger profile not found.' });
  const complaints = await listRecords('complaints', { passengerId: passenger._id }, { sort: { createdAt: -1 } });
  response.json({ status: 'ok', data: complaints, count: complaints.length });
}));

router.post('/passenger/saved-passengers', requireAuth, requireRoles('passenger'), validateBody(savedPassengerSchema), asyncHandler(async (request, response) => {
  const passenger = await resolveAuthenticatedPassenger(request);
  if (!passenger) return response.status(404).json({ status: 'error', message: 'Passenger profile not found.' });
  const entry = { _id: `sp-${randomUUID().slice(0, 8)}`, ...request.validatedBody };
  const savedPassengers = [...(passenger.savedPassengers ?? []), entry];
  const updated = await updateRecord('passengers', passenger._id, { savedPassengers });
  response.status(201).json({ status: 'ok', data: entry, passenger: updated });
}));

router.delete('/passenger/saved-passengers/:id', requireAuth, requireRoles('passenger'), validateIdParam(), asyncHandler(async (request, response) => {
  const passenger = await resolveAuthenticatedPassenger(request);
  if (!passenger) return response.status(404).json({ status: 'error', message: 'Passenger profile not found.' });
  const existing = passenger.savedPassengers ?? [];
  const next = existing.filter((item) => String(item._id) !== String(request.params.id));
  if (next.length === existing.length) return response.status(404).json({ status: 'error', message: 'Saved passenger not found.' });
  await updateRecord('passengers', passenger._id, { savedPassengers: next });
  response.status(204).end();
}));

router.post('/passenger/saved-journeys', requireAuth, requireRoles('passenger'), validateBody(savedJourneySchema), asyncHandler(async (request, response) => {
  const passenger = await resolveAuthenticatedPassenger(request);
  if (!passenger) return response.status(404).json({ status: 'error', message: 'Passenger profile not found.' });
  const entry = { _id: `sj-${randomUUID().slice(0, 8)}`, ...request.validatedBody, createdAt: new Date() };
  const savedJourneys = [...(passenger.savedJourneys ?? []), entry];
  const updated = await updateRecord('passengers', passenger._id, { savedJourneys });
  response.status(201).json({ status: 'ok', data: entry, passenger: updated });
}));

router.delete('/passenger/saved-journeys/:id', requireAuth, requireRoles('passenger'), validateIdParam(), asyncHandler(async (request, response) => {
  const passenger = await resolveAuthenticatedPassenger(request);
  if (!passenger) return response.status(404).json({ status: 'error', message: 'Passenger profile not found.' });
  const existing = passenger.savedJourneys ?? [];
  const next = existing.filter((item) => String(item._id) !== String(request.params.id));
  if (next.length === existing.length) return response.status(404).json({ status: 'error', message: 'Saved journey not found.' });
  await updateRecord('passengers', passenger._id, { savedJourneys: next });
  response.status(204).end();
}));

// Complaints
router.post('/complaints', requireAuth, requireRoles('passenger'), rateLimit({ windowMs: 60 * 60_000, max: 15 }), validateBody(complaintSchema), asyncHandler(async (request, response) => {
  const passenger = await resolveAuthenticatedPassenger(request);
  const passengerId = passenger?._id ?? String(request.user.profileId || request.user.sub);
  const record = await createRecord('complaints', {
    ...request.validatedBody,
    passengerId,
    reference: `DEMO-C-${randomUUID().slice(0, 8).toUpperCase()}`,
    status: 'received',
  });
  notifyDemoDataChanged(request, 'complaints');
  response.status(201).json({
    status: 'ok',
    data: record,
    notice: 'Demonstration complaint recorded locally; it was not sent to APSRTC.',
  });
}));

router.get('/complaints', requireAuth, requireRoles('admin'), list('complaints', { filters: ['status', 'category'] }));

router.patch('/complaints/:id', requireAuth, requireRoles('admin'), validateIdParam(), validateBody(complaintAdminPatchSchema), asyncHandler(async (request, response) => {
  const patch = {
    ...request.validatedBody,
    ...(request.validatedBody.status === 'resolved' ? { resolvedAt: new Date(), resolvedBy: request.user.sub } : {}),
  };
  const record = await updateRecord('complaints', request.params.id, patch);
  if (!record) return response.status(404).json({ status: 'error', message: 'Complaint not found.' });
  if (record.passengerId) {
    const notif = await createRecord('notifications', {
      recipientRole: 'passenger',
      recipientId: record.passengerId,
      title: `Complaint ${record.reference} updated`,
      message: `Status: ${record.status}${record.adminResponse ? ` — ${record.adminResponse}` : ''}`,
      type: 'info',
      relatedCollection: 'complaints',
      relatedId: record._id,
      createdBy: request.user.sub,
    });
    emitToRecipient(request, { role: 'passenger', recipientId: record.passengerId }, 'notification:new', notif);
  }
  notifyDemoDataChanged(request, 'complaints');
  response.json({ status: 'ok', data: record });
}));

// Incidents
router.post('/incidents', requireAuth, requireRoles('crew', 'admin'), validateBody(incidentSchema), asyncHandler(async (request, response) => {
  const record = await createRecord('incidents', {
    ...request.validatedBody,
    reference: `DEMO-I-${randomUUID().slice(0, 8).toUpperCase()}`,
    status: 'open',
    source: request.user.role === 'crew' ? 'crew-report' : 'demo',
    reportedBy: request.user.profileId || request.user.sub,
  });
  notifyDemoDataChanged(request, 'incidents');
  response.status(201).json({
    status: 'ok',
    data: record,
    notice: 'Demonstration incident recorded locally; it was not sent to APSRTC.',
  });
}));

router.get('/incidents', requireAuth, requireRoles('admin', 'crew'), list('incidents', { filters: ['status', 'severity', 'routeCode'] }));

router.patch('/incidents/:id', requireAuth, requireRoles('admin'), validateIdParam(), validateBody(incidentAdminPatchSchema), asyncHandler(async (request, response) => {
  const patch = {
    ...request.validatedBody,
    ...(request.validatedBody.status === 'closed' ? { resolvedAt: new Date() } : {}),
  };
  const record = await updateRecord('incidents', request.params.id, patch);
  if (!record) return response.status(404).json({ status: 'error', message: 'Incident not found.' });
  notifyDemoDataChanged(request, 'incidents');
  response.json({ status: 'ok', data: record });
}));

// Assistance requests
router.post('/assistance', requireAuth, requireRoles('passenger'), validateBody(assistanceSchema), asyncHandler(async (request, response) => {
  const passengerId = request.user.profileId || request.user.sub;
  let assignedCrewId = '';
  if (request.validatedBody.tripId) {
    const trip = await getRecord('trips', request.validatedBody.tripId);
    if (trip?.crewId) assignedCrewId = trip.crewId;
  }
  const record = await createRecord('assistanceRequests', {
    ...request.validatedBody,
    reference: `DEMO-A-${randomUUID().slice(0, 8).toUpperCase()}`,
    passengerId,
    assignedCrewId,
    status: 'open',
  });
  const notif = await createRecord('notifications', {
    recipientRole: 'crew',
    recipientId: assignedCrewId || null,
    title: `Passenger Assistance (${record.category})`,
    message: `${record.reference}: ${record.description}`,
    type: 'assistance',
    relatedCollection: 'assistanceRequests',
    relatedId: record._id,
    createdBy: passengerId,
  });
  emitToRoles(request, ['crew', 'admin'], 'assistance:new', record);
  emitToRecipient(request, { role: 'crew', recipientId: assignedCrewId || null }, 'notification:new', notif);
  notifyDemoDataChanged(request, 'assistanceRequests');
  response.status(201).json({ status: 'ok', data: record });
}));

router.get('/assistance', requireAuth, asyncHandler(async (request, response) => {
  const filters = {};
  if (request.query.status) filters.status = String(request.query.status).slice(0, 32);
  if (request.query.tripId) filters.tripId = String(request.query.tripId).slice(0, 80);
  if (request.user.role === 'passenger') {
    filters.passengerId = request.user.profileId || request.user.sub;
  } else if (!['crew', 'admin'].includes(request.user.role)) {
    return response.status(403).json({ status: 'error', message: 'Insufficient permissions.' });
  }
  const data = await listRecords('assistanceRequests', filters, { sort: { createdAt: -1 } });
  response.json({ status: 'ok', data, count: data.length });
}));

router.patch('/assistance/:id', requireAuth, requireRoles('crew', 'admin'), validateIdParam(), validateBody(assistanceUpdateSchema), asyncHandler(async (request, response) => {
  const patch = {
    ...request.validatedBody,
    ...(request.user.role === 'crew' && request.user.profileId ? { assignedCrewId: request.user.profileId } : {}),
    ...(request.validatedBody.status === 'resolved' ? { resolvedAt: new Date() } : {}),
  };
  const record = await updateRecord('assistanceRequests', request.params.id, patch);
  if (!record) return response.status(404).json({ status: 'error', message: 'Assistance request not found.' });
  notifyDemoDataChanged(request, 'assistanceRequests');
  response.json({ status: 'ok', data: record });
}));

// Lost property
router.post('/lost-property', requireAuth, requireRoles('passenger', 'crew', 'admin'), validateBody(lostPropertySchema), asyncHandler(async (request, response) => {
  const reporterId = request.user.profileId || request.user.sub;
  const record = await createRecord('lostProperty', {
    ...request.validatedBody,
    reference: `DEMO-LP-${randomUUID().slice(0, 8).toUpperCase()}`,
    reportedByRole: request.user.role,
    reporterId,
    status: request.user.role === 'crew' ? 'found_by_crew' : 'reported',
  });
  notifyDemoDataChanged(request, 'lostProperty');
  response.status(201).json({ status: 'ok', data: record });
}));

router.get('/lost-property', requireAuth, asyncHandler(async (request, response) => {
  const filters = {};
  if (request.query.status) filters.status = String(request.query.status).slice(0, 32);
  let records = await listRecords('lostProperty', filters, { sort: { createdAt: -1 } });
  if (request.user.role === 'passenger') {
    const myId = String(request.user.profileId || request.user.sub);
    records = records.filter((item) => String(item.reporterId) === myId || ['found_by_crew', 'at_depot'].includes(item.status));
  }
  response.json({ status: 'ok', data: records, count: records.length });
}));

router.patch('/lost-property/:id', requireAuth, requireRoles('crew', 'admin'), validateIdParam(), validateBody(lostPropertyUpdateSchema), asyncHandler(async (request, response) => {
  const record = await updateRecord('lostProperty', request.params.id, request.validatedBody);
  if (!record) return response.status(404).json({ status: 'error', message: 'Lost property record not found.' });
  notifyDemoDataChanged(request, 'lostProperty');
  response.json({ status: 'ok', data: record });
}));

// SOS Alerts
router.post('/sos', requireAuth, requireRoles('passenger', 'crew'), rateLimit({ windowMs: 60_000, max: 6 }), validateBody(sosSchema), asyncHandler(async (request, response) => {
  const reporterId = request.user.profileId || request.user.sub;
  const record = await createRecord('sosAlerts', {
    ...request.validatedBody,
    reference: `DEMO-SOS-${randomUUID().slice(0, 6).toUpperCase()}`,
    reporterRole: request.user.role,
    reporterId,
    reporterName: request.user.displayName ?? request.user.role,
    status: 'active',
  });
  const notif = await createRecord('notifications', {
    recipientRole: 'admin',
    title: `SOS Alert ${record.reference}`,
    message: `${record.reporterName} (${record.reporterRole}): ${record.message}`,
    type: 'sos',
    relatedCollection: 'sosAlerts',
    relatedId: record._id,
    createdBy: reporterId,
  });
  emitToRoles(request, ['admin', 'crew'], 'sos:alert', record);
  emitToRecipient(request, { role: 'admin' }, 'notification:new', notif);
  notifyDemoDataChanged(request, 'sosAlerts');
  response.status(201).json({
    status: 'ok',
    data: record,
    notice: 'Demonstration SOS alert logged locally; call 112 or APSRTC helpline 149 for real emergencies.',
  });
}));

router.get('/sos', requireAuth, requireRoles('admin', 'crew'), list('sosAlerts', { filters: ['status', 'severity'] }));

router.patch('/sos/:id', requireAuth, requireRoles('admin', 'crew'), validateIdParam(), validateBody(sosUpdateSchema), asyncHandler(async (request, response) => {
  const now = new Date();
  const patch = {
    ...request.validatedBody,
    ...(request.validatedBody.status === 'acknowledged' ? { acknowledgedBy: request.user.sub, acknowledgedAt: now } : {}),
    ...(request.validatedBody.status === 'resolved' ? { resolvedAt: now } : {}),
  };
  const record = await updateRecord('sosAlerts', request.params.id, patch);
  if (!record) return response.status(404).json({ status: 'error', message: 'SOS alert not found.' });
  emitToRoles(request, ['admin', 'crew'], 'sos:updated', record);
  notifyDemoDataChanged(request, 'sosAlerts');
  response.json({ status: 'ok', data: record });
}));

// Fleet & ETA
router.get('/fleet', asyncHandler(async (request, response) => {
  const [buses, routes, trips] = await Promise.all([listRecords('buses'), listRecords('routes'), listRecords('trips')]);
  const data = buses.map((bus) => {
    const route = routes.find((item) => item.code === bus.routeId);
    const trip = trips.find((item) => item.busId === bus._id && ['in_progress', 'delayed'].includes(item.status));
    const destination = bus.location?.direction === -1 ? route?.path?.[0] : route?.path?.at(-1);
    const eta = estimateEtaMinutes({
      location: bus.location,
      destination,
      routePath: route?.path,
      speedKph: bus.speedKph,
      fallbackDurationMins: route?.estimatedDurationMins ?? 30,
      delayMinutes: trip?.delayMinutes ?? 0,
      isGhat: Boolean(route?.isGhat),
    });
    const freshness = computeTrackingFreshness(bus);
    return {
      ...bus,
      serviceNumber: bus.serviceNumber || trip?.serviceNumber || '',
      routeName: route?.name ?? 'Unassigned',
      tripCode: trip?.tripCode ?? null,
      ...eta,
      gpsSource: freshness.gpsSource,
      gpsProvider: bus.gpsProvider ?? (freshness.isSimulated ? 'simulator' : ''),
      lastGpsAt: freshness.lastGpsAt,
      gpsAgeSeconds: freshness.gpsAgeSeconds,
      gpsAccuracyMeters: bus.gpsAccuracyMeters ?? null,
      trackingStatus: freshness.trackingStatus,
      isSimulated: freshness.isSimulated,
    };
  });
  const hasLiveGps = data.some((bus) => bus.trackingStatus === 'live' && !bus.isSimulated);
  const gpsMode = hasLiveGps && data.some((bus) => bus.isSimulated) ? 'mixed' : hasLiveGps ? 'live' : 'simulated';
  response.json({ status: 'ok', data, count: data.length, gpsMode, dataMode: request.app.locals.dataMode });
}));

router.get('/eta', asyncHandler(async (_request, response) => {
  const [buses, routes, trips] = await Promise.all([listRecords('buses'), listRecords('routes'), listRecords('trips')]);
  const data = buses
    .filter((bus) => bus.status === 'active' || bus.status === 'delayed')
    .map((bus) => {
      const route = routes.find((item) => item.code === bus.routeId);
      const trip = trips.find((item) => item.busId === bus._id && ['in_progress', 'delayed'].includes(item.status));
      const destination = bus.location?.direction === -1 ? route?.path?.[0] : route?.path?.at(-1);
      const freshness = computeTrackingFreshness(bus);
      return {
        busId: bus._id,
        busNumber: bus.busNumber,
        registrationNumber: bus.registrationNumber,
        serviceNumber: bus.serviceNumber || trip?.serviceNumber || '',
        routeCode: route?.code,
        routeName: route?.name,
        ...estimateEtaMinutes({
          location: bus.location,
          destination,
          routePath: route?.path,
          speedKph: bus.speedKph,
          fallbackDurationMins: route?.estimatedDurationMins ?? 30,
          delayMinutes: trip?.delayMinutes ?? 0,
          isGhat: Boolean(route?.isGhat),
        }),
        gpsSource: freshness.gpsSource,
        trackingStatus: freshness.trackingStatus,
        lastGpsAt: freshness.lastGpsAt,
        gpsAgeSeconds: freshness.gpsAgeSeconds,
      };
    });
  response.json({ status: 'ok', data, method: 'distance / recent demo speed with route duration fallback', dataMode: 'demo' });
}));

router.get('/eta/stops', asyncHandler(async (request, response) => {
  const [buses, routes, stops, trips] = await Promise.all([listRecords('buses'), listRecords('routes'), listRecords('stops'), listRecords('trips')]);
  const busId = String(request.query.busId ?? '').slice(0, 80);
  const routeCode = String(request.query.routeCode ?? '').slice(0, 32);
  const stopCode = String(request.query.stopCode ?? '').slice(0, 32);
  const filteredBuses = buses.filter((bus) => (!busId || String(bus._id) === busId) && (!routeCode || bus.routeId === routeCode));
  const data = computeStopEtasForBusList({ buses: filteredBuses, routes, stops, trips })
    .filter((stop) => !stopCode || stop.stopCode === stopCode);
  response.json({ status: 'ok', data, count: data.length, gpsSource: 'simulated', etaSource: 'demo-calculation', dataMode: request.app.locals.dataMode });
}));

router.get('/stops/:id/eta', validateIdParam(), asyncHandler(async (request, response) => {
  const stop = await getRecord('stops', request.params.id);
  if (!stop) return response.status(404).json({ status: 'error', message: 'Stop not found.' });
  const [buses, routes, stops, trips] = await Promise.all([listRecords('buses'), listRecords('routes'), listRecords('stops'), listRecords('trips')]);
  const data = computeStopEtasForBusList({ buses, routes, stops, trips, stopFilter: stop });
  response.json({ status: 'ok', stop, data, count: data.length, gpsSource: 'simulated', etaSource: 'demo-calculation' });
}));

router.get('/stops/:id', validateIdParam(), asyncHandler(async (request, response) => {
  const stop = await getRecord('stops', request.params.id);
  if (!stop) return response.status(404).json({ status: 'error', message: 'Stop not found.' });
  response.json({ status: 'ok', data: stop });
}));

// Analytics (scoped overview + RBAC operational analytics)
router.get('/analytics/overview', optionalAuth, asyncHandler(async (request, response) => {
  const depotId = request.query.depotId ? String(request.query.depotId).slice(0, 80) : '';
  const [buses, trips, routes, incidents, bookings, sosAlerts] = await Promise.all([
    listRecords('buses'),
    listRecords('trips'),
    listRecords('routes'),
    listRecords('incidents'),
    listRecords('bookings'),
    listRecords('sosAlerts'),
  ]);
  const scopedBuses = depotId ? buses.filter((item) => item.depotId === depotId) : buses;
  const scopedRoutes = depotId ? routes.filter((item) => item.depotId === depotId) : routes;
  const scopedTrips = depotId ? trips.filter((item) => item.depotId === depotId) : trips;
  response.json({
    status: 'ok',
    data: summarizeOperations({ buses: scopedBuses, trips: scopedTrips, routes: scopedRoutes, incidents, bookings, sosAlerts }),
  });
}));

router.get('/analytics/delays', requireAuth, requireRoles('admin', 'intelligence'), asyncHandler(async (request, response) => {
  const depotId = request.query.depotId ? String(request.query.depotId).slice(0, 80) : '';
  const [trips, routes] = await Promise.all([listRecords('trips'), listRecords('routes')]);
  const scopedRoutes = depotId ? routes.filter((item) => item.depotId === depotId) : routes;
  const data = analyzeDelays(trips, scopedRoutes);
  response.json({ status: 'ok', data, dataMode: 'demo' });
}));

router.get('/analytics/routes', requireAuth, requireRoles('admin', 'intelligence'), asyncHandler(async (request, response) => {
  const depotId = request.query.depotId ? String(request.query.depotId).slice(0, 80) : '';
  const [trips, routes, buses] = await Promise.all([listRecords('trips'), listRecords('routes'), listRecords('buses')]);
  const scopedRoutes = depotId ? routes.filter((item) => item.depotId === depotId) : routes;
  const data = analyzeRoutePerformance(trips, scopedRoutes, buses);
  response.json({ status: 'ok', data, dataMode: 'demo' });
}));

router.get('/analytics/history', requireAuth, requireRoles('admin', 'intelligence'), asyncHandler(async (_request, response) => {
  response.json({ status: 'ok', data: demoHistory, dataMode: 'demo' });
}));

router.get('/analytics/anomalies', requireAuth, requireRoles('admin', 'intelligence'), asyncHandler(async (_request, response) => {
  const [buses, incidents] = await Promise.all([listRecords('buses'), listRecords('incidents')]);
  response.json({ status: 'ok', data: detectDemoAnomalies(buses, incidents), dataMode: 'demo' });
}));

router.get('/analytics/revenue', requireAuth, requireRoles('admin', 'intelligence'), asyncHandler(async (_request, response) => {
  const [bookings, routes] = await Promise.all([listRecords('bookings'), listRecords('routes')]);
  response.json({ status: 'ok', data: analyzeRevenue({ bookings, routes }), dataMode: 'demo' });
}));

export default router;
