import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { optionalAuth, requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody, validateIdParam } from '../../middleware/validate.js';
import { createRecord, getRecord, listRecords } from '../../services/repository.js';
import { emitToRecipient, notifyDemoDataChanged } from '../../services/realtime.service.js';
import {
  cancelDemoBooking,
  createDemoBooking,
  DEMO_RESERVATION_NOTICE,
  enrichBookings,
  getTripSeatInventory,
  verifyBookingByPnr,
} from '../../services/booking.service.js';

const router = Router();

const pnrParamSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{3,40}$/, 'Invalid PNR format.');

const bookedPassengerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  age: z.coerce.number().int().min(1).max(120).optional().default(28),
  gender: z.enum(['female', 'male', 'other', 'prefer_not_to_say']).optional().default('prefer_not_to_say'),
  seat: z.string().trim().min(1).max(12).optional(),
  concessionType: z.enum(['none', 'senior_citizen', 'student', 'divyangjan']).optional().default('none'),
});

const createBookingSchema = z.object({
  tripId: z.string().trim().regex(/^[a-zA-Z0-9_-]{1,80}$/, 'Invalid trip identifier.'),
  boardingStop: z.string().trim().min(1).max(120),
  alightingStop: z.string().trim().min(1).max(120),
  journeyDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format.').optional(),
  seats: z.array(z.string().trim().min(1).max(12)).min(1).max(6),
  passengers: z.array(bookedPassengerSchema).max(6).optional(),
});

const cancelBookingSchema = z
  .object({
    reason: z.string().trim().max(300).optional().default(''),
  })
  .optional()
  .default({});

async function resolvePassengerActor(request) {
  const passengers = await listRecords('passengers');
  const profileId = request.user?.profileId;
  if (profileId) {
    const matched = passengers.find((item) => String(item._id) === String(profileId));
    if (matched) return { passengerId: matched._id, displayName: matched.displayName };
  }
  const sub = String(request.user?.sub ?? '');
  const matchedBySub = passengers.find((item) => String(item._id) === sub);
  if (matchedBySub) return { passengerId: matchedBySub._id, displayName: matchedBySub.displayName };
  return {
    passengerId: String(profileId || sub),
    displayName: request.user?.displayName || 'Demo Passenger',
  };
}

async function resolveCrewMember(request) {
  const crewMembers = await listRecords('crew');
  const profileId = request.user?.profileId;
  if (profileId) {
    const matched = crewMembers.find((item) => String(item._id) === String(profileId));
    if (matched) return matched;
  }
  const sub = String(request.user?.sub ?? '');
  return crewMembers.find((item) => String(item._id) === sub) ?? null;
}

async function isCrewAssignedToTrip(request, tripId) {
  const crew = await resolveCrewMember(request);
  if (!crew) return false;
  const trip = await getRecord('trips', tripId);
  if (!trip) return false;
  if (String(trip.crewId) === String(crew._id)) return true;
  const buses = await listRecords('buses');
  const bus = buses.find((item) => String(item._id) === String(trip.busId));
  return Boolean(bus && (String(bus.crewId) === String(crew._id) || String(crew.busId) === String(bus._id)));
}

// 1. Live trip seat map & fare quote
router.get(
  '/trips/:id/seats',
  optionalAuth,
  validateIdParam('id'),
  asyncHandler(async (request, response) => {
    const data = await getTripSeatInventory(request.params.id);
    response.json({ status: 'ok', data });
  }),
);

// 2. Crew/Admin PNR verification (must precede /:id)
router.get(
  '/verify/:pnr',
  requireAuth,
  requireRoles('crew', 'admin'),
  asyncHandler(async (request, response) => {
    const parsed = pnrParamSchema.safeParse(request.params.pnr);
    if (!parsed.success) {
      return response.status(400).json({ status: 'error', message: 'Invalid PNR format.' });
    }
    const data = await verifyBookingByPnr(parsed.data);
    response.json({ status: 'ok', data });
  }),
);

// 3. Create demonstration booking (passenger only)
router.post(
  '/',
  requireAuth,
  requireRoles('passenger'),
  validateBody(createBookingSchema),
  asyncHandler(async (request, response) => {
    const { passengerId, displayName } = await resolvePassengerActor(request);
    if (!passengerId) {
      return response.status(401).json({ status: 'error', message: 'Passenger identity could not be resolved.' });
    }

    const { booking, fareQuote } = await createDemoBooking({
      passengerId,
      passengerDisplayName: displayName,
      ...request.validatedBody,
    });

    const notification = await createRecord('notifications', {
      recipientRole: 'passenger',
      recipientId: passengerId,
      title: `Demo Booking Confirmed (${booking.pnr})`,
      message: `${booking.routeId}: ${booking.boardingStop} -> ${booking.alightingStop}, seats ${booking.seats.join(', ')} (Rs ${booking.fareTotal}). Demonstration only.`,
      type: 'success',
      relatedCollection: 'bookings',
      relatedId: booking._id,
      readBy: [],
      createdBy: request.user.sub,
    });
    emitToRecipient(request, { role: 'passenger', recipientId: passengerId }, 'notification:new', notification);
    notifyDemoDataChanged(request, 'bookings');
    notifyDemoDataChanged(request, 'trips');

    response.status(201).json({
      status: 'ok',
      data: booking,
      fareQuote,
      notice: DEMO_RESERVATION_NOTICE,
    });
  }),
);

// 4. List bookings (passenger own, admin all, crew scoped to assigned tripId)
router.get(
  '/',
  requireAuth,
  requireRoles('passenger', 'admin', 'crew'),
  asyncHandler(async (request, response) => {
    const role = request.user.role;
    const filters = {};
    if (request.query.status) filters.status = String(request.query.status).slice(0, 40);
    if (request.query.tripId) filters.tripId = String(request.query.tripId).slice(0, 80);

    if (role === 'passenger') {
      const { passengerId } = await resolvePassengerActor(request);
      filters.passengerId = passengerId;
    } else if (role === 'crew') {
      if (!filters.tripId) {
        return response.status(403).json({
          status: 'error',
          message: 'Crew queries must specify an assigned tripId.',
        });
      }
      const allowed = await isCrewAssignedToTrip(request, filters.tripId);
      if (!allowed) {
        return response.status(403).json({
          status: 'error',
          message: 'Insufficient permissions for this trip manifest.',
        });
      }
    } else if (role === 'admin') {
      if (request.query.routeId) filters.routeId = String(request.query.routeId).slice(0, 40);
      if (request.query.passengerId) filters.passengerId = String(request.query.passengerId).slice(0, 80);
      if (request.query.pnr) filters.pnr = String(request.query.pnr).trim().toUpperCase().slice(0, 40);
    }

    const records = await listRecords('bookings', filters, { sort: { createdAt: -1 } });
    const enriched = await enrichBookings(records);
    response.json({
      status: 'ok',
      data: enriched,
      count: enriched.length,
      demoNotice: DEMO_RESERVATION_NOTICE,
    });
  }),
);

// 5. Get single booking by id
router.get(
  '/:id',
  requireAuth,
  requireRoles('passenger', 'admin', 'crew'),
  validateIdParam('id'),
  asyncHandler(async (request, response) => {
    const booking = await getRecord('bookings', request.params.id);
    if (!booking) return response.status(404).json({ status: 'error', message: 'Booking not found.' });

    const role = request.user.role;
    if (role === 'passenger') {
      const { passengerId } = await resolvePassengerActor(request);
      if (String(booking.passengerId) !== String(passengerId)) {
        return response.status(403).json({ status: 'error', message: 'Insufficient permissions.' });
      }
    } else if (role === 'crew') {
      const allowed = await isCrewAssignedToTrip(request, booking.tripId);
      if (!allowed) {
        return response.status(403).json({ status: 'error', message: 'Insufficient permissions.' });
      }
    }

    const [enriched] = await enrichBookings([booking]);
    response.json({ status: 'ok', data: enriched });
  }),
);

// 6. Cancel booking & mark demo refund
router.post(
  '/:id/cancel',
  requireAuth,
  requireRoles('passenger', 'admin'),
  validateIdParam('id'),
  validateBody(cancelBookingSchema),
  asyncHandler(async (request, response) => {
    const actor = request.user.role === 'passenger' ? await resolvePassengerActor(request) : { passengerId: null };
    const updated = await cancelDemoBooking({
      bookingId: request.params.id,
      actorRole: request.user.role,
      actorPassengerId: actor.passengerId,
      reason: request.validatedBody?.reason,
    });

    if (updated.passengerId) {
      const notification = await createRecord('notifications', {
        recipientRole: 'passenger',
        recipientId: updated.passengerId,
        title: `Demo Booking Cancelled (${updated.pnr})`,
        message: `Reservation cancelled. Demo refund marked processed: Rs ${updated.refundAmount} (no real money involved).`,
        type: 'warning',
        relatedCollection: 'bookings',
        relatedId: updated._id,
        readBy: [],
        createdBy: request.user.sub,
      });
      emitToRecipient(request, { role: 'passenger', recipientId: updated.passengerId }, 'notification:new', notification);
    }
    notifyDemoDataChanged(request, 'bookings');
    notifyDemoDataChanged(request, 'trips');

    response.json({
      status: 'ok',
      data: updated,
      notice: 'Demonstration reservation cancelled; demo refund marked processed (no official APSRTC ticket or payment was affected).',
    });
  }),
);

export default router;
