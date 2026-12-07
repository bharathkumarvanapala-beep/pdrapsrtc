import { randomInt } from 'node:crypto';
import {
  createRecord,
  findOneRecord,
  getRecord,
  listRecords,
  updateRecord,
} from './repository.js';

export const DEMO_RESERVATION_NOTICE =
  'Functional demonstration reservation only; not an official APSRTC ticket or payment.';

export const BUS_TYPE_MULTIPLIER = {
  Pallevelugu: 1.0,
  'Metro Express': 1.1,
  Express: 1.25,
  'Ultra Deluxe': 1.5,
  'Super Luxury': 1.75,
  Indra: 2.0,
};

export const CONCESSION_DISCOUNTS = {
  none: 0,
  senior_citizen: 0.25,
  student: 0.25,
  divyangjan: 0.5,
};

const ACTIVE_BOOKING_STATUSES = new Set(['confirmed', 'checked_in']);
const tripLocks = new Map();

function withTripLock(tripId, task) {
  const key = String(tripId);
  const previous = tripLocks.get(key) ?? Promise.resolve();
  const next = previous.then(task, task);
  const settled = next.then(
    () => {
      if (tripLocks.get(key) === settled) tripLocks.delete(key);
    },
    () => {
      if (tripLocks.get(key) === settled) tripLocks.delete(key);
    },
  );
  tripLocks.set(key, settled);
  return next;
}

function httpError(statusCode, message, details = null) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (details) error.details = details;
  return error;
}

function normalizeText(value) {
  return String(value ?? '').trim().toLocaleLowerCase('en-IN');
}

export function buildSeatLayout(capacity = 40, bookedSet = new Set()) {
  const total = Math.min(100, Math.max(10, Number(capacity) || 40));
  const cols = ['A', 'B', 'C', 'D'];
  const seats = [];
  for (let index = 0; index < total; index += 1) {
    const row = Math.floor(index / 4) + 1;
    const col = cols[index % 4];
    const code = `${row}${col}`;
    const booked = bookedSet.has(code);
    seats.push({
      code,
      row,
      col,
      side: col === 'A' || col === 'D' ? 'window' : 'aisle',
      available: !booked,
      status: booked ? 'booked' : 'available',
    });
  }
  return seats;
}

function resolveStopIndex(stops, targetName) {
  const target = normalizeText(targetName);
  if (!target || !Array.isArray(stops) || !stops.length) return -1;
  const exact = stops.findIndex((stop) => normalizeText(stop) === target);
  if (exact >= 0) return exact;
  return stops.findIndex((stop) => {
    const candidate = normalizeText(stop);
    return candidate.includes(target) || target.includes(candidate);
  });
}

export function computeFareQuote({
  trip,
  route,
  bus,
  boardingStop,
  alightingStop,
  passengers = [],
  seats = [],
}) {
  const stops = Array.isArray(route?.stops) ? route.stops : [];
  const rawBoarding = String(boardingStop ?? '').trim();
  const rawAlighting = String(alightingStop ?? '').trim();

  if (!rawBoarding || !rawAlighting) {
    throw httpError(400, 'Both boardingStop and alightingStop are required.');
  }
  if (normalizeText(rawBoarding) === normalizeText(rawAlighting)) {
    throw httpError(400, 'Boarding and alighting stops must be different.');
  }

  let normalizedBoarding = rawBoarding;
  let normalizedAlighting = rawAlighting;
  let segmentRatio = 1;

  if (stops.length >= 2) {
    const boardingIdx = resolveStopIndex(stops, rawBoarding);
    const alightingIdx = resolveStopIndex(stops, rawAlighting);
    if (boardingIdx < 0) {
      throw httpError(400, `Boarding stop "${rawBoarding}" is not served on route ${route.code}.`);
    }
    if (alightingIdx < 0) {
      throw httpError(400, `Alighting stop "${rawAlighting}" is not served on route ${route.code}.`);
    }
    if (boardingIdx === alightingIdx) {
      throw httpError(400, 'Boarding and alighting stops must be different.');
    }
    normalizedBoarding = stops[boardingIdx];
    normalizedAlighting = stops[alightingIdx];
    segmentRatio = Math.max(0.25, Math.abs(alightingIdx - boardingIdx) / (stops.length - 1));
  }

  const busType = trip?.busType || bus?.busType || route?.serviceType || 'Express';
  const totalDistance = Number(route?.distanceKm) > 0 ? Number(route.distanceKm) : 40;
  const segmentDistanceKm = Math.round(totalDistance * segmentRatio * 10) / 10;

  let farePerSeat;
  if (Number(trip?.fare) > 0) {
    farePerSeat = Math.max(15, Math.round(Number(trip.fare) * segmentRatio));
  } else {
    const baseFare = Number(route?.baseFare ?? 15);
    const farePerKm = Number(route?.farePerKm ?? 1.2);
    const multiplier = BUS_TYPE_MULTIPLIER[busType] ?? 1.25;
    farePerSeat = Math.max(15, Math.round((baseFare + segmentDistanceKm * farePerKm) * multiplier));
  }

  const effectivePassengers = passengers.length
    ? passengers
    : (seats.length ? seats : ['1A']).map((seat) => ({ seat, concessionType: 'none' }));

  const passengerBreakdown = effectivePassengers.map((person) => {
    const concessionType = person.concessionType || 'none';
    const discountRate = CONCESSION_DISCOUNTS[concessionType] ?? 0;
    const finalFare = Math.max(10, Math.round(farePerSeat * (1 - discountRate)));
    return {
      seat: person.seat,
      concessionType,
      baseFare: farePerSeat,
      discountAmount: farePerSeat - finalFare,
      finalFare,
    };
  });

  const baseSubtotal = farePerSeat * passengerBreakdown.length;
  const fareTotal = passengerBreakdown.reduce((sum, item) => sum + item.finalFare, 0);
  const totalDiscount = baseSubtotal - fareTotal;

  return {
    busType,
    boardingStop: normalizedBoarding,
    alightingStop: normalizedAlighting,
    segmentDistanceKm,
    farePerSeat,
    seatCount: passengerBreakdown.length,
    baseSubtotal,
    totalDiscount,
    fareTotal,
    passengerBreakdown,
    demoNotice: DEMO_RESERVATION_NOTICE,
  };
}

async function loadTripContext(tripId) {
  const trip = await getRecord('trips', tripId);
  if (!trip) throw httpError(404, 'Trip not found.');
  const [routes, bus, tripBookings] = await Promise.all([
    listRecords('routes'),
    trip.busId ? getRecord('buses', trip.busId) : Promise.resolve(null),
    listRecords('bookings', { tripId: trip._id }),
  ]);
  const route = routes.find((item) => item.code === trip.routeId) ?? null;
  return { trip, route, bus, tripBookings };
}

export async function getTripSeatInventory(tripId) {
  const { trip, route, bus, tripBookings } = await loadTripContext(tripId);
  const activeBookings = tripBookings.filter((booking) => ACTIVE_BOOKING_STATUSES.has(booking.status));
  const bookedSet = new Set(activeBookings.flatMap((booking) => booking.seats ?? []));
  const capacity = Math.min(100, Math.max(10, Number(trip.capacity) || Number(bus?.capacity) || 40));
  const seats = buildSeatLayout(capacity, bookedSet);
  const bookedSeats = seats.filter((seat) => !seat.available).map((seat) => seat.code);
  const availableSeats = seats.filter((seat) => seat.available).map((seat) => seat.code);

  const defaultBoarding = route?.stops?.[0] || route?.origin || 'Origin';
  const defaultAlighting = route?.stops?.at(-1) || route?.destination || 'Destination';
  const fareQuote = defaultBoarding !== defaultAlighting
    ? computeFareQuote({
      trip,
      route,
      bus,
      boardingStop: defaultBoarding,
      alightingStop: defaultAlighting,
      seats: ['1A'],
    })
    : { busType: trip.busType || bus?.busType || 'Express', farePerSeat: Number(trip.fare) || 45 };

  return {
    tripId: trip._id,
    tripCode: trip.tripCode,
    serviceNumber: trip.serviceNumber || trip.tripCode,
    routeId: trip.routeId,
    routeName: route?.name ?? trip.routeId,
    busId: trip.busId,
    busNumber: bus?.busNumber ?? '',
    busType: fareQuote.busType,
    capacity,
    scheduledDeparture: trip.scheduledDeparture,
    estimatedArrival: trip.estimatedArrival ?? null,
    status: trip.status,
    delayMinutes: trip.delayMinutes ?? 0,
    stops: route?.stops ?? [],
    bookedSeats,
    availableSeats,
    seats,
    fareInr: fareQuote.farePerSeat,
    fareRules: {
      baseFare: route?.baseFare ?? 15,
      farePerKm: route?.farePerKm ?? 1.2,
      busType: fareQuote.busType,
      concessions: CONCESSION_DISCOUNTS,
    },
    source: 'demo-booking',
    demoNotice: DEMO_RESERVATION_NOTICE,
  };
}

async function generateUniquePnr() {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = `DEMO-PNR-${randomInt(100000, 999999)}`;
    const existing = await findOneRecord('bookings', { pnr: candidate });
    if (!existing) return candidate;
  }
  return `DEMO-PNR-${Date.now().toString().slice(-6)}`;
}

function normalizePassengerEntries({ seats, passengers, fallbackName }) {
  if (!passengers || passengers.length === 0) {
    return seats.map((seat) => ({
      name: fallbackName || 'Demo Passenger',
      age: 28,
      gender: 'prefer_not_to_say',
      seat,
      concessionType: 'none',
    }));
  }
  if (passengers.length !== seats.length) {
    throw httpError(400, `Expected ${seats.length} passenger detail(s) to match selected seats.`);
  }
  const seatSet = new Set(seats);
  const seenSeats = new Set();
  return passengers.map((person, index) => {
    const seat = String(person.seat || seats[index]).trim().toUpperCase();
    if (!seatSet.has(seat)) {
      throw httpError(400, `Passenger seat "${seat}" is not in selected seats.`);
    }
    if (seenSeats.has(seat)) {
      throw httpError(400, `Duplicate passenger entry for seat "${seat}".`);
    }
    seenSeats.add(seat);
    return {
      name: String(person.name ?? '').trim() || fallbackName || 'Demo Passenger',
      age: Number(person.age) || 28,
      gender: person.gender || 'prefer_not_to_say',
      seat,
      concessionType: person.concessionType || 'none',
    };
  });
}

export async function enrichBookings(bookings = []) {
  if (!bookings.length) return [];
  const [trips, routes, buses] = await Promise.all([
    listRecords('trips'),
    listRecords('routes'),
    listRecords('buses'),
  ]);
  const tripMap = new Map(trips.map((item) => [String(item._id), item]));
  const routeMap = new Map(routes.map((item) => [String(item.code), item]));
  const busMap = new Map(buses.map((item) => [String(item._id), item]));

  return bookings.map((booking) => {
    const trip = tripMap.get(String(booking.tripId));
    const route = routeMap.get(String(booking.routeId));
    const bus = busMap.get(String(booking.busId || trip?.busId || ''));
    return {
      ...booking,
      tripCode: trip?.tripCode ?? '',
      serviceNumber: trip?.serviceNumber || trip?.tripCode || '',
      routeName: route?.name ?? booking.routeId,
      busNumber: bus?.busNumber ?? '',
      scheduledDeparture: trip?.scheduledDeparture ?? null,
      estimatedArrival: trip?.estimatedArrival ?? null,
      tripStatus: trip?.status ?? '',
      delayMinutes: trip?.delayMinutes ?? 0,
      demoNotice: booking.demoNotice || DEMO_RESERVATION_NOTICE,
    };
  });
}

export async function createDemoBooking({
  passengerId,
  passengerDisplayName,
  tripId,
  boardingStop,
  alightingStop,
  journeyDate,
  seats,
  passengers,
}) {
  return withTripLock(tripId, async () => {
    const { trip, route, bus, tripBookings } = await loadTripContext(tripId);
    if (['cancelled', 'completed'].includes(trip.status)) {
      throw httpError(409, `Cannot book seats on a ${trip.status} trip.`);
    }

    const normalizedSeats = [...new Set((seats ?? []).map((seat) => String(seat).trim().toUpperCase()).filter(Boolean))];
    if (!normalizedSeats.length) {
      throw httpError(400, 'Select at least one seat.');
    }
    if (normalizedSeats.length > 6) {
      throw httpError(400, 'A single demonstration booking can reserve at most 6 seats.');
    }

    const capacity = Math.min(100, Math.max(10, Number(trip.capacity) || Number(bus?.capacity) || 40));
    const validSeatCodes = new Set(buildSeatLayout(capacity).map((seat) => seat.code));
    const invalidSeats = normalizedSeats.filter((seat) => !validSeatCodes.has(seat));
    if (invalidSeats.length) {
      throw httpError(400, `Invalid seat code(s): ${invalidSeats.join(', ')}.`, { invalidSeats });
    }

    const bookedSet = new Set(
      tripBookings
        .filter((booking) => ACTIVE_BOOKING_STATUSES.has(booking.status))
        .flatMap((booking) => booking.seats ?? []),
    );
    const conflictingSeats = normalizedSeats.filter((seat) => bookedSet.has(seat));
    if (conflictingSeats.length) {
      throw httpError(409, `Seat(s) already booked: ${conflictingSeats.join(', ')}.`, { conflictingSeats });
    }

    const normalizedPassengers = normalizePassengerEntries({
      seats: normalizedSeats,
      passengers,
      fallbackName: passengerDisplayName,
    });

    const fareQuote = computeFareQuote({
      trip,
      route,
      bus,
      boardingStop,
      alightingStop,
      passengers: normalizedPassengers,
      seats: normalizedSeats,
    });

    const pnr = await generateUniquePnr();
    const resolvedDate =
      journeyDate ||
      (trip.scheduledDeparture ? new Date(trip.scheduledDeparture).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10));
    const qrPayload = `APSRTC-DEMO|${pnr}|${trip.routeId}|${normalizedSeats.join(',')}|${resolvedDate}`;

    const created = await createRecord('bookings', {
      pnr,
      passengerId: String(passengerId),
      tripId: String(trip._id),
      routeId: String(trip.routeId),
      busId: String(trip.busId ?? ''),
      busType: fareQuote.busType,
      boardingStop: fareQuote.boardingStop,
      alightingStop: fareQuote.alightingStop,
      journeyDate: resolvedDate,
      seats: normalizedSeats,
      passengers: normalizedPassengers,
      farePerSeat: fareQuote.farePerSeat,
      fareTotal: fareQuote.fareTotal,
      status: 'confirmed',
      refundStatus: 'none',
      refundAmount: 0,
      cancellationReason: '',
      qrPayload,
      demoNotice: DEMO_RESERVATION_NOTICE,
    });

    const nextBookedTotal = bookedSet.size + normalizedSeats.length;
    const nextOccupancy = Math.min(capacity, Math.max(nextBookedTotal, (Number(trip.occupancyCount) || 0) + normalizedSeats.length));
    await updateRecord('trips', trip._id, { occupancyCount: nextOccupancy });

    const [enriched] = await enrichBookings([created]);
    return { booking: enriched, fareQuote };
  });
}

export async function cancelDemoBooking({ bookingId, actorRole, actorPassengerId, reason = '' }) {
  const booking = await getRecord('bookings', bookingId);
  if (!booking) throw httpError(404, 'Booking not found.');

  if (actorRole !== 'admin' && String(booking.passengerId) !== String(actorPassengerId)) {
    throw httpError(403, 'Insufficient permissions to cancel this booking.');
  }
  if (booking.status === 'cancelled') {
    throw httpError(409, 'Booking is already cancelled.');
  }
  if (booking.status === 'completed') {
    throw httpError(400, 'Completed bookings cannot be cancelled.');
  }

  return withTripLock(booking.tripId, async () => {
    const latest = await getRecord('bookings', bookingId);
    if (!latest) throw httpError(404, 'Booking not found.');
    if (latest.status === 'cancelled') throw httpError(409, 'Booking is already cancelled.');

    const refundAmount = Number(latest.fareTotal) || 0;
    const updated = await updateRecord('bookings', latest._id, {
      status: 'cancelled',
      refundStatus: 'demo_refund_processed',
      refundAmount,
      cancelledAt: new Date(),
      cancellationReason: String(reason ?? '').trim() || (actorRole === 'admin' ? 'Cancelled by administrator' : 'Cancelled by passenger'),
    });

    const trip = await getRecord('trips', latest.tripId);
    if (trip) {
      const released = latest.seats?.length ?? 0;
      const nextOccupancy = Math.max(0, (Number(trip.occupancyCount) || 0) - released);
      await updateRecord('trips', trip._id, { occupancyCount: nextOccupancy });
    }

    const [enriched] = await enrichBookings([updated]);
    return enriched;
  });
}

export async function verifyBookingByPnr(pnr) {
  const normalizedPnr = String(pnr ?? '').trim().toUpperCase();
  if (!normalizedPnr) throw httpError(400, 'Provide a valid PNR code.');

  let booking = await findOneRecord('bookings', { pnr: normalizedPnr });
  if (!booking) {
    const all = await listRecords('bookings');
    booking = all.find((item) => String(item.pnr ?? '').toUpperCase() === normalizedPnr) ?? null;
  }
  if (!booking) throw httpError(404, `No demonstration booking found for PNR ${normalizedPnr}.`);

  const [enriched] = await enrichBookings([booking]);
  const [trip, passenger] = await Promise.all([
    getRecord('trips', booking.tripId),
    getRecord('passengers', booking.passengerId),
  ]);
  const routes = await listRecords('routes');
  const route = routes.find((item) => item.code === booking.routeId) ?? null;
  const bus = booking.busId ? await getRecord('buses', booking.busId) : null;

  return {
    valid: ACTIVE_BOOKING_STATUSES.has(booking.status),
    verificationStatus: booking.status,
    booking: enriched,
    trip: trip ? {
      _id: trip._id,
      tripCode: trip.tripCode,
      serviceNumber: trip.serviceNumber || trip.tripCode,
      status: trip.status,
      scheduledDeparture: trip.scheduledDeparture,
      delayMinutes: trip.delayMinutes ?? 0,
    } : null,
    route: route ? { code: route.code, name: route.name } : null,
    bus: bus ? { _id: bus._id, busNumber: bus.busNumber, busType: bus.busType } : null,
    passenger: passenger ? { _id: passenger._id, demoCode: passenger.demoCode, displayName: passenger.displayName } : null,
    demoNotice: DEMO_RESERVATION_NOTICE,
  };
}
