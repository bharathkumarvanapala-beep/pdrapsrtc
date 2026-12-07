import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { optionalAuth, verifyAuthToken } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { validateBody, validateIdParam } from '../../middleware/validate.js';
import {
  getBusLocationHistory,
  getBusTrackingDetail,
  getFleetTrackingSnapshot,
  ingestGpsTelemetry,
  verifyGpsApiKey,
} from '../../services/gpsTracking.service.js';

const router = Router();

const ingestSchema = z.object({
  busId: z.string().trim().max(80).optional(),
  registrationNumber: z.string().trim().max(40).optional(),
  serviceNumber: z.string().trim().max(40).optional(),
  tripId: z.string().trim().max(80).optional(),
  lat: z.coerce.number().finite().min(-90).max(90),
  lng: z.coerce.number().finite().min(-180).max(180),
  speedKph: z.coerce.number().finite().min(0).max(140).optional().default(0),
  heading: z.coerce.number().finite().min(0).max(360).optional().nullable(),
  accuracyMeters: z.coerce.number().finite().min(0).max(5000).optional().nullable(),
  recordedAt: z.union([z.string().trim().min(1), z.number().finite(), z.date()]),
  provider: z.string().trim().max(80).optional(),
  source: z.enum(['authorized-gps', 'obu-telemetry']).optional().default('authorized-gps'),
}).refine(
  (value) => Boolean(value.busId || value.registrationNumber || value.serviceNumber),
  { message: 'Provide busId, registrationNumber, or serviceNumber.' },
);

function authenticateGpsIngest(request, _response, next) {
  const apiKey = request.get('x-gps-api-key') ?? '';
  if (apiKey) {
    if (!verifyGpsApiKey(apiKey)) {
      return next(Object.assign(new Error('Invalid or unconfigured GPS ingest API key.'), { statusCode: 401 }));
    }
    request.gpsAuth = { method: 'api-key', role: 'system' };
    return next();
  }

  const header = request.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    return next(Object.assign(new Error('Authentication required. Provide x-gps-api-key or admin Bearer token.'), { statusCode: 401 }));
  }

  let payload;
  try {
    payload = verifyAuthToken(token);
  } catch {
    return next(Object.assign(new Error('Invalid or expired access token.'), { statusCode: 401 }));
  }

  if (payload.role !== 'admin') {
    return next(Object.assign(new Error('Insufficient permissions. Admin role or valid x-gps-api-key required.'), { statusCode: 403 }));
  }

  request.user = payload;
  request.gpsAuth = { method: 'jwt', role: payload.role };
  next();
}

router.post(
  '/ingest',
  rateLimit({ windowMs: 60_000, max: 300 }),
  authenticateGpsIngest,
  validateBody(ingestSchema),
  asyncHandler(async (request, response) => {
    const result = await ingestGpsTelemetry(request.validatedBody, {
      source: request.validatedBody.source,
      provider: request.validatedBody.provider,
      requireRecordedAt: true,
      io: request.app.locals.io,
    });

    response.status(201).json({
      status: 'ok',
      data: {
        bus: result.bus,
        location: result.locationRecord,
        eta: result.eta,
        trackingStatus: result.trackingFreshness.trackingStatus,
        gpsSource: result.trackingFreshness.gpsSource,
      },
      gpsSource: result.trackingFreshness.gpsSource,
      trackingStatus: result.trackingFreshness.trackingStatus,
    });
  }),
);

router.get('/fleet', optionalAuth, asyncHandler(async (request, response) => {
  const filters = {
    routeCode: request.query.routeCode ? String(request.query.routeCode).trim().slice(0, 40) : '',
    status: request.query.status ? String(request.query.status).trim().slice(0, 32) : '',
    trackingStatus: request.query.trackingStatus ? String(request.query.trackingStatus).trim().slice(0, 32) : '',
    gpsSource: request.query.gpsSource ? String(request.query.gpsSource).trim().slice(0, 32) : '',
  };

  const { buses, summary } = await getFleetTrackingSnapshot(filters);
  const canSeeCrew = ['admin', 'crew', 'intelligence'].includes(request.user?.role);
  const data = canSeeCrew ? buses : buses.map(({ crewId: _hidden, ...rest }) => rest);

  response.json({
    status: 'ok',
    data,
    count: data.length,
    summary,
    gpsMode: summary.gpsMode,
    dataMode: request.app.locals.dataMode,
  });
}));

router.get('/buses/:id', optionalAuth, validateIdParam(), asyncHandler(async (request, response) => {
  const detail = await getBusTrackingDetail(request.params.id);
  if (!detail) {
    return response.status(404).json({ status: 'error', message: 'Bus not found.' });
  }
  const canSeeCrew = ['admin', 'crew', 'intelligence'].includes(request.user?.role);
  const bus = canSeeCrew ? detail.bus : (({ crewId: _hidden, ...rest }) => rest)(detail.bus);

  response.json({
    status: 'ok',
    data: {
      ...bus,
      route: detail.route,
      trip: detail.trip,
      upcomingStops: detail.upcomingStops,
      recentHistory: detail.history,
    },
    gpsSource: bus.gpsSource,
    trackingStatus: bus.trackingStatus,
  });
}));

router.get('/buses/:id/history', validateIdParam(), asyncHandler(async (request, response) => {
  const limit = request.query.limit !== undefined ? Number(request.query.limit) : 50;
  const since = request.query.since ? String(request.query.since).trim() : undefined;
  const result = await getBusLocationHistory(request.params.id, { limit, since });
  if (!result) {
    return response.status(404).json({ status: 'error', message: 'Bus not found.' });
  }

  response.json({
    status: 'ok',
    busId: String(result.bus._id),
    registrationNumber: result.bus.registrationNumber,
    gpsSource: result.freshness.gpsSource,
    trackingStatus: result.freshness.trackingStatus,
    data: result.history,
    count: result.history.length,
  });
}));

export default router;
