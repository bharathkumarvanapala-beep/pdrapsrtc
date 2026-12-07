import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody, validateIdParam } from '../../middleware/validate.js';
import { createRecord, getRecord, listRecords, removeRecord, updateRecord } from '../../services/repository.js';
import { transitionTripStatus } from '../../services/trip.service.js';
import { ingestGpsTelemetry } from '../../services/gpsTracking.service.js';
import { emitToRoles, notifyDemoDataChanged } from '../../services/realtime.service.js';
import { crewSchema, nonEmptyPartial } from '../resources/resource.schemas.js';

const router = Router();

const dutySchema = z.object({
  dutyStatus: z.enum(['on_duty', 'on-duty', 'break', 'off_duty', 'off-duty', 'leave']).transform((value) => {
    if (value === 'on-duty') return 'on_duty';
    if (value === 'off-duty') return 'off_duty';
    return value;
  }),
  shift: z.string().trim().max(40).optional(),
});

const delaySchema = z.object({
  delayMinutes: z.coerce.number().int().min(1).max(600),
  description: z.string().trim().min(1).max(500),
});

const occupancySchema = z.object({
  occupancyCount: z.coerce.number().int().min(0).max(120),
  currentStopName: z.string().trim().max(120).optional(),
  boarded: z.coerce.number().int().min(0).max(120).optional(),
  alighted: z.coerce.number().int().min(0).max(120).optional(),
});

const stopUpdateSchema = z.object({
  currentStopName: z.string().trim().min(1).max(120),
  occupancyCount: z.coerce.number().int().min(0).max(120).optional(),
});

const gpsSchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  speedKph: z.coerce.number().min(0).max(140).optional().default(0),
  heading: z.coerce.number().min(0).max(360).optional(),
  accuracyMeters: z.coerce.number().min(0).max(10000).optional(),
  recordedAt: z.coerce.date().optional(),
});

async function resolveAuthenticatedCrew(request) {
  const crewMembers = await listRecords('crew');
  const profileId = request.user?.profileId;
  if (profileId) {
    const matched = crewMembers.find((person) => String(person._id) === String(profileId));
    if (matched) return matched;
  }
  const sub = String(request.user?.sub ?? '');
  if (sub) {
    const matched = crewMembers.find((person) => String(person._id) === sub);
    if (matched) return matched;
  }
  return null;
}

async function resolveCrewTripContext(request, response) {
  const crew = await resolveAuthenticatedCrew(request);
  if (!crew) {
    response.status(404).json({ status: 'error', message: 'Authenticated crew profile not found.' });
    return null;
  }
  const buses = await listRecords('buses');
  const bus = buses.find((item) => item.crewId === crew._id || item._id === crew.busId) ?? null;
  const trip = await getRecord('trips', request.params.id);
  if (!trip || (trip.crewId !== crew._id && (!bus || trip.busId !== bus._id))) {
    response.status(404).json({ status: 'error', message: 'Assigned trip not found.' });
    return null;
  }
  return { crew, bus, trip };
}

router.get('/me', requireAuth, requireRoles('crew'), asyncHandler(async (request, response) => {
  const crew = await resolveAuthenticatedCrew(request);
  if (!crew) return response.status(404).json({ status: 'error', message: 'Crew profile not found.' });
  const [buses, trips, depots, routes] = await Promise.all([
    listRecords('buses'),
    listRecords('trips'),
    listRecords('depots'),
    listRecords('routes'),
  ]);
  const bus = buses.find((item) => item.crewId === crew._id || item._id === crew.busId) ?? null;
  const crewTrips = trips.filter((item) => item.crewId === crew._id || (bus && item.busId === bus._id));
  const trip = crewTrips.find((item) => ['boarding', 'in_progress', 'delayed', 'scheduled'].includes(item.status)) ?? null;
  const depot = depots.find((item) => item._id === (crew.depotId || bus?.depotId)) ?? null;
  const route = routes.find((item) => item.code === (trip?.routeId || bus?.routeId)) ?? null;
  response.json({ status: 'ok', data: { crew, bus, trip, route, depot, trips: crewTrips, gpsSource: bus?.location?.source ?? 'simulated' } });
}));

router.patch('/me/duty', requireAuth, requireRoles('crew'), validateBody(dutySchema), asyncHandler(async (request, response) => {
  const crew = await resolveAuthenticatedCrew(request);
  if (!crew) return response.status(404).json({ status: 'error', message: 'Crew profile not found.' });
  const now = new Date();
  const patch = {
    dutyStatus: request.validatedBody.dutyStatus,
    ...(request.validatedBody.shift ? { shift: request.validatedBody.shift } : {}),
    ...(request.validatedBody.dutyStatus === 'on_duty' ? { lastCheckInAt: now } : {}),
    ...(request.validatedBody.dutyStatus === 'off_duty' ? { lastCheckOutAt: now } : {}),
  };
  const updated = await updateRecord('crew', crew._id, patch);
  notifyDemoDataChanged(request, 'crew');
  response.json({ status: 'ok', data: updated });
}));

router.get('/trips', requireAuth, requireRoles('crew'), asyncHandler(async (request, response) => {
  const crew = await resolveAuthenticatedCrew(request);
  if (!crew) return response.status(404).json({ status: 'error', message: 'Crew profile not found.' });
  const [buses, trips, routes] = await Promise.all([listRecords('buses'), listRecords('trips'), listRecords('routes')]);
  const bus = buses.find((item) => item.crewId === crew._id || item._id === crew.busId);
  const assignedTrips = trips
    .filter((item) => item.crewId === crew._id || (bus && item.busId === bus._id))
    .map((item) => ({
      ...item,
      routeName: routes.find((r) => r.code === item.routeId)?.name ?? item.routeId,
    }));
  response.json({ status: 'ok', data: assignedTrips, count: assignedTrips.length });
}));

router.post('/trips/:id/boarding', requireAuth, requireRoles('crew'), validateIdParam(), asyncHandler(async (request, response) => {
  const context = await resolveCrewTripContext(request, response);
  if (!context) return;
  transitionTripStatus(context.trip.status, 'boarding');
  const updated = await updateRecord('trips', context.trip._id, { status: 'boarding' });
  notifyDemoDataChanged(request, 'trips');
  response.json({ status: 'ok', data: updated });
}));

router.post('/trips/:id/start', requireAuth, requireRoles('crew'), validateIdParam(), asyncHandler(async (request, response) => {
  const context = await resolveCrewTripContext(request, response);
  if (!context) return;
  transitionTripStatus(context.trip.status, 'in_progress');
  const updated = await updateRecord('trips', context.trip._id, {
    status: 'in_progress',
    actualDeparture: context.trip.actualDeparture ?? new Date(),
  });
  if (context.bus) await updateRecord('buses', context.bus._id, { status: 'active' });
  notifyDemoDataChanged(request, 'trips');
  notifyDemoDataChanged(request, 'buses');
  response.json({ status: 'ok', data: updated, gpsSource: context.bus?.location?.source ?? 'simulated' });
}));

router.post('/trips/:id/report-delay', requireAuth, requireRoles('crew'), validateIdParam(), validateBody(delaySchema), asyncHandler(async (request, response) => {
  const context = await resolveCrewTripContext(request, response);
  if (!context) return;
  transitionTripStatus(context.trip.status, 'delayed');
  const delayMinutes = Math.max(context.trip.delayMinutes ?? 0, request.validatedBody.delayMinutes);
  const [updatedTrip, _updatedBus, incident] = await Promise.all([
    updateRecord('trips', context.trip._id, {
      status: 'delayed',
      delayMinutes,
      delayReason: request.validatedBody.description,
    }),
    context.bus ? updateRecord('buses', context.bus._id, { status: 'delayed' }) : Promise.resolve(null),
    createRecord('incidents', {
      reference: `DEMO-I-${randomUUID().slice(0, 8).toUpperCase()}`,
      type: 'delay',
      severity: delayMinutes >= 30 ? 'high' : 'medium',
      description: request.validatedBody.description,
      busId: context.bus?._id ?? context.trip.busId,
      routeCode: context.trip.routeId,
      tripId: context.trip._id,
      status: 'open',
      source: 'crew-report',
      reportedBy: context.crew._id,
    }),
  ]);
  await createRecord('notifications', {
    recipientRole: 'passenger',
    title: `Delay on route ${context.trip.routeId}`,
    message: `${context.trip.tripCode} delayed by ~${delayMinutes} min: ${request.validatedBody.description}`,
    type: 'delay',
    relatedCollection: 'trips',
    relatedId: context.trip._id,
    createdBy: context.crew._id,
  });
  emitToRoles(request, ['admin', 'passenger'], 'notification:new', { type: 'delay', tripId: context.trip._id });
  notifyDemoDataChanged(request, 'trips');
  notifyDemoDataChanged(request, 'incidents');
  response.status(201).json({
    status: 'ok',
    data: { trip: updatedTrip, incident },
    notice: 'Demo delay saved locally; no official APSRTC system was contacted.',
  });
}));

router.post('/trips/:id/complete', requireAuth, requireRoles('crew'), validateIdParam(), asyncHandler(async (request, response) => {
  const context = await resolveCrewTripContext(request, response);
  if (!context) return;
  transitionTripStatus(context.trip.status, 'completed');
  const updated = await updateRecord('trips', context.trip._id, { status: 'completed' });
  if (context.bus) await updateRecord('buses', context.bus._id, { status: 'active', occupancyCount: 0, occupancyPercent: 0 });
  notifyDemoDataChanged(request, 'trips');
  notifyDemoDataChanged(request, 'buses');
  response.json({ status: 'ok', data: updated });
}));

router.post('/trips/:id/cancel', requireAuth, requireRoles('crew', 'admin'), validateIdParam(), asyncHandler(async (request, response) => {
  const trip = await getRecord('trips', request.params.id);
  if (!trip) return response.status(404).json({ status: 'error', message: 'Trip not found.' });
  if (request.user.role === 'crew') {
    const crew = await resolveAuthenticatedCrew(request);
    if (!crew || trip.crewId !== crew._id) {
      return response.status(403).json({ status: 'error', message: 'Insufficient permissions for this trip.' });
    }
  }
  transitionTripStatus(trip.status, 'cancelled');
  const updated = await updateRecord('trips', trip._id, { status: 'cancelled' });
  notifyDemoDataChanged(request, 'trips');
  response.json({ status: 'ok', data: updated });
}));

router.post('/trips/:id/occupancy', requireAuth, requireRoles('crew'), validateIdParam(), validateBody(occupancySchema), asyncHandler(async (request, response) => {
  const context = await resolveCrewTripContext(request, response);
  if (!context) return;
  const capacity = context.trip.capacity || context.bus?.capacity || 40;
  const occupancyCount = Math.min(capacity, request.validatedBody.occupancyCount);
  const occupancyPercent = Math.round((occupancyCount / capacity) * 100);
  const stopTimings = [...(context.trip.stopTimings ?? [])];
  if (request.validatedBody.currentStopName) {
    stopTimings.push({
      stopName: request.validatedBody.currentStopName,
      actualTime: new Date(),
      boarded: request.validatedBody.boarded ?? 0,
      alighted: request.validatedBody.alighted ?? 0,
    });
  }
  const [updatedTrip] = await Promise.all([
    updateRecord('trips', context.trip._id, {
      occupancyCount,
      ...(request.validatedBody.currentStopName ? { currentStopName: request.validatedBody.currentStopName } : {}),
      stopTimings,
    }),
    context.bus ? updateRecord('buses', context.bus._id, { occupancyCount, occupancyPercent }) : Promise.resolve(null),
  ]);
  notifyDemoDataChanged(request, 'trips');
  notifyDemoDataChanged(request, 'buses');
  response.json({ status: 'ok', data: updatedTrip });
}));

router.post('/trips/:id/stop', requireAuth, requireRoles('crew'), validateIdParam(), validateBody(stopUpdateSchema), asyncHandler(async (request, response) => {
  const context = await resolveCrewTripContext(request, response);
  if (!context) return;
  const updated = await updateRecord('trips', context.trip._id, {
    currentStopName: request.validatedBody.currentStopName,
    ...(request.validatedBody.occupancyCount != null ? { occupancyCount: request.validatedBody.occupancyCount } : {}),
  });
  notifyDemoDataChanged(request, 'trips');
  response.json({ status: 'ok', data: updated });
}));

router.post('/gps', requireAuth, requireRoles('crew'), validateBody(gpsSchema), asyncHandler(async (request, response) => {
  const crew = await resolveAuthenticatedCrew(request);
  if (!crew) return response.status(404).json({ status: 'error', message: 'Crew profile not found.' });
  const buses = await listRecords('buses');
  const bus = buses.find((item) => item.crewId === crew._id || item._id === crew.busId);
  if (!bus) return response.status(404).json({ status: 'error', message: 'No bus assigned to this crew member.' });

  const result = await ingestGpsTelemetry(request.validatedBody, {
    source: 'crew-gps',
    provider: 'crew-app',
    requireRecordedAt: false,
    busOverride: bus,
    io: request.app.locals.io,
  });

  response.json({
    status: 'ok',
    data: result.bus,
    location: result.locationRecord,
    eta: result.eta,
    gpsSource: result.trackingFreshness.gpsSource,
    trackingStatus: result.trackingFreshness.trackingStatus,
  });
}));

// Admin CRUD for Crew records
router.get('/', requireAuth, requireRoles('admin'), asyncHandler(async (request, response) => {
  const filters = {};
  if (request.query.role) filters.role = String(request.query.role).slice(0, 40);
  if (request.query.dutyStatus) filters.dutyStatus = String(request.query.dutyStatus).slice(0, 40);
  if (request.query.depotId) filters.depotId = String(request.query.depotId).slice(0, 80);
  const data = await listRecords('crew', filters);
  response.json({ status: 'ok', data, count: data.length, dataMode: request.app.locals.dataMode });
}));

router.post('/', requireAuth, requireRoles('admin'), validateBody(crewSchema), asyncHandler(async (request, response) => {
  const record = await createRecord('crew', request.validatedBody);
  notifyDemoDataChanged(request, 'crew');
  response.status(201).json({ status: 'ok', data: record });
}));

router.patch('/:id', requireAuth, requireRoles('admin'), validateIdParam(), validateBody(nonEmptyPartial(crewSchema)), asyncHandler(async (request, response) => {
  const record = await updateRecord('crew', request.params.id, request.validatedBody);
  if (!record) return response.status(404).json({ status: 'error', message: 'Crew record not found.' });
  notifyDemoDataChanged(request, 'crew');
  response.json({ status: 'ok', data: record });
}));

router.delete('/:id', requireAuth, requireRoles('admin'), validateIdParam(), asyncHandler(async (request, response) => {
  const deleted = await removeRecord('crew', request.params.id);
  if (!deleted) return response.status(404).json({ status: 'error', message: 'Crew record not found.' });
  notifyDemoDataChanged(request, 'crew');
  response.status(204).end();
}));

export default router;
