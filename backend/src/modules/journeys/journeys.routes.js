import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { listRecords } from '../../services/repository.js';
import { searchJourneysWithRoadRouting } from '../../services/journey.service.js';
import { paderuNetwork } from '../../data/paderu.data.js';

const router = Router();

function parseOptionalCoord(raw, min, max) {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) && num >= min && num <= max ? num : null;
}

router.get('/search', asyncHandler(async (request, response) => {
  const from = String(request.query.from ?? '').trim().slice(0, 120);
  const to = String(request.query.to ?? '').trim().slice(0, 120);
  if (!from || !to) {
    return response.status(400).json({ status: 'error', message: 'Provide both origin and destination.' });
  }

  const fromLat = parseOptionalCoord(request.query.fromLat, -90, 90);
  const fromLng = parseOptionalCoord(request.query.fromLng, -180, 180);
  const toLat = parseOptionalCoord(request.query.toLat, -90, 90);
  const toLng = parseOptionalCoord(request.query.toLng, -180, 180);
  const fromPlaceId = String(request.query.fromPlaceId ?? '').trim().slice(0, 128);
  const toPlaceId = String(request.query.toPlaceId ?? '').trim().slice(0, 128);

  const busType = String(request.query.busType ?? '').trim().slice(0, 40);
  const date = String(request.query.date ?? '').trim().slice(0, 20);
  const sortBy = ['fastest', 'fewest_transfers', 'lowest_fare', 'shortest_road'].includes(String(request.query.sortBy))
    ? String(request.query.sortBy)
    : 'fastest';
  const travelMode = String(request.query.travelMode ?? 'DRIVE').trim().toUpperCase();
  const rawTransfers = Number(request.query.maxTransfers);
  const maxTransfers = Number.isInteger(rawTransfers) && rawTransfers >= 0 && rawTransfers <= 2 ? rawTransfers : 2;

  const [routes, buses, stops, trips] = await Promise.all([
    listRecords('routes'),
    listRecords('buses'),
    listRecords('stops'),
    listRecords('trips'),
  ]);

  const journeys = await searchJourneysWithRoadRouting({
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
    fromPlaceId,
    toPlaceId,
    busType,
    date,
    maxTransfers,
    sortBy,
    travelMode,
  });

  response.json({
    status: 'ok',
    ...journeys,
    data: journeys.direct,
    count: journeys.direct.length,
    gpsMode: 'mixed',
    dataMode: request.app.locals.dataMode,
  });
}));

router.get('/paderu-network', asyncHandler(async (request, response) => {
  response.json({
    status: 'ok',
    data: paderuNetwork,
    dataMode: request.app.locals.dataMode,
  });
}));

export default router;
