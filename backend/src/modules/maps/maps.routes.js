import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { listRecords } from '../../services/repository.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import {
  computeRoadRoute,
  getPlaceDetails,
  getPublicMapsConfig,
  isServerGoogleMapsEnabled,
  searchPlaces,
} from '../../services/googleMaps.service.js';

const router = Router();

const mapsLimiter = rateLimit({
  windowMs: 60_000,
  max: 60,
  message: 'Too many map route or place requests. Please try again shortly.',
});

const waypointSchema = z.union([
  z.string().trim().min(1).max(200),
  z.object({
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
    name: z.string().trim().max(160).optional(),
  }),
  z.object({
    placeId: z.string().trim().min(1).max(200),
    name: z.string().trim().max(160).optional(),
  }),
  z.object({
    address: z.string().trim().min(1).max(200),
  }),
]);

const routesRequestSchema = z.object({
  origin: waypointSchema,
  destination: waypointSchema,
  intermediates: z.array(waypointSchema).max(5).optional(),
  travelMode: z.enum(['DRIVE', 'WALK', 'TWO_WHEELER', 'TRANSIT', 'BICYCLE', 'driving', 'walking']).optional(),
  alternatives: z.boolean().optional(),
});

router.get('/config', (_request, response) => {
  response.json({
    status: 'ok',
    data: getPublicMapsConfig(),
  });
});

router.post('/routes', mapsLimiter, asyncHandler(async (request, response) => {
  const parsed = routesRequestSchema.safeParse(request.body ?? {});
  if (!parsed.success) {
    return response.status(400).json({
      status: 'error',
      message: 'Provide valid origin and destination waypoints.',
      issues: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    });
  }

  const data = await computeRoadRoute(parsed.data);
  response.json({
    status: 'ok',
    data,
  });
}));

router.get('/places', mapsLimiter, asyncHandler(async (request, response) => {
  const query = String(request.query.q ?? '').trim().slice(0, 120);
  const rawLat = request.query.lat !== undefined && request.query.lat !== '' ? Number(request.query.lat) : null;
  const rawLng = request.query.lng !== undefined && request.query.lng !== '' ? Number(request.query.lng) : null;
  const lat = Number.isFinite(rawLat) && rawLat >= -90 && rawLat <= 90 ? rawLat : null;
  const lng = Number.isFinite(rawLng) && rawLng >= -180 && rawLng <= 180 ? rawLng : null;
  const rawLimit = Number(request.query.limit);
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 20 ? rawLimit : 10;

  const stops = await listRecords('stops');
  const { places, placesProvider } = await searchPlaces({
    query,
    lat,
    lng,
    stops,
    limit,
  });

  response.json({
    status: 'ok',
    data: places,
    count: places.length,
    placesProvider,
    googlePlacesEnabled: isServerGoogleMapsEnabled(),
  });
}));

router.get('/places/:placeId', mapsLimiter, asyncHandler(async (request, response) => {
  const placeId = String(request.params.placeId ?? '').trim().slice(0, 200);
  if (!placeId) {
    return response.status(400).json({ status: 'error', message: 'placeId is required.' });
  }
  if (!isServerGoogleMapsEnabled()) {
    return response.status(503).json({
      status: 'error',
      message: 'Google Places details require GOOGLE_MAPS_SERVER_API_KEY on the server.',
    });
  }
  const details = await getPlaceDetails({ placeId });
  if (!details) {
    return response.status(404).json({ status: 'error', message: 'Place details not found.' });
  }
  response.json({ status: 'ok', data: details });
}));

export default router;
