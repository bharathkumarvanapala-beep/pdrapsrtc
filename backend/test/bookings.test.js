import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { invokeApp } from './http-helper.mjs';

async function demoLogin(role, profileId) {
  const res = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/demo-session',
    body: profileId ? { role, profileId } : { role },
  });
  assert.equal(res.status, 200);
  return res.json;
}

test('booking lifecycle: seat inventory, server-side fare, seat conflict 409, PNR verify, IDOR protection, and cancel refund', async () => {
  const p1 = await demoLogin('passenger', 'passenger-demo-01');
  const p2 = await demoLogin('passenger', 'passenger-demo-02');
  const crew1 = await demoLogin('crew', 'crew-01');
  const crew2 = await demoLogin('crew', 'crew-02');
  const admin = await demoLogin('admin');

  const invBefore = await invokeApp(app, { method: 'GET', url: '/api/bookings/trips/trip-01/seats' });
  assert.equal(invBefore.status, 200);
  const candidateSeats = invBefore.json.data.availableSeats.slice(0, 2);
  assert.equal(candidateSeats.length, 2);

  // Unauthenticated and non-passenger callers cannot create bookings
  const anonCreate = await invokeApp(app, {
    method: 'POST',
    url: '/api/bookings',
    body: {
      tripId: 'trip-01',
      boardingStop: 'Vijayawada Bus Station',
      alightingStop: 'Guntur Bus Station',
      seats: [candidateSeats[0]],
    },
  });
  assert.equal(anonCreate.status, 401);

  const crewCreate = await invokeApp(app, {
    method: 'POST',
    url: '/api/bookings',
    headers: { Authorization: `Bearer ${crew1.token}` },
    body: {
      tripId: 'trip-01',
      boardingStop: 'Vijayawada Bus Station',
      alightingStop: 'Guntur Bus Station',
      seats: [candidateSeats[0]],
    },
  });
  assert.equal(crewCreate.status, 403);

  // Server computes fare (client-tampered fareTotal is ignored) and applies concession
  const createRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/bookings',
    headers: { Authorization: `Bearer ${p1.token}` },
    body: {
      tripId: 'trip-01',
      boardingStop: 'Vijayawada Bus Station',
      alightingStop: 'Guntur Bus Station',
      seats: candidateSeats,
      fareTotal: 1,
      passengers: [
        { name: 'Aarav Kumar', age: 30, gender: 'male', seat: candidateSeats[0], concessionType: 'none' },
        { name: 'Senior Companion', age: 65, gender: 'female', seat: candidateSeats[1], concessionType: 'senior_citizen' },
      ],
    },
  });
  assert.equal(createRes.status, 201);
  const booking = createRes.json.data;
  assert.match(booking.pnr, /^DEMO-PNR-/);
  assert.match(booking.qrPayload, /^APSRTC-DEMO\|DEMO-PNR-/);
  assert.ok(booking.fareTotal > 10, 'Server-side fare must override client-tampered values');
  assert.equal(booking.status, 'confirmed');

  // Double-booking the same seat fails with 409 conflict
  const conflictRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/bookings',
    headers: { Authorization: `Bearer ${p2.token}` },
    body: {
      tripId: 'trip-01',
      boardingStop: 'Vijayawada Bus Station',
      alightingStop: 'Guntur Bus Station',
      seats: [candidateSeats[0]],
    },
  });
  assert.equal(conflictRes.status, 409);

  // Invalid stop or seat code rejected with 400
  const badStopRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/bookings',
    headers: { Authorization: `Bearer ${p1.token}` },
    body: {
      tripId: 'trip-01',
      boardingStop: 'Nonexistent Stop',
      alightingStop: 'Guntur Bus Station',
      seats: ['99Z'],
    },
  });
  assert.equal(badStopRes.status, 400);

  // IDOR checks: p2 cannot view or cancel p1's booking; crew2 cannot read trip-01 manifest; passenger cannot verify PNR
  const p2Read = await invokeApp(app, {
    method: 'GET',
    url: `/api/bookings/${booking._id}`,
    headers: { Authorization: `Bearer ${p2.token}` },
  });
  assert.equal(p2Read.status, 403);

  const p2Cancel = await invokeApp(app, {
    method: 'POST',
    url: `/api/bookings/${booking._id}/cancel`,
    headers: { Authorization: `Bearer ${p2.token}` },
    body: { reason: 'Trying IDOR cancel' },
  });
  assert.equal(p2Cancel.status, 403);

  const crew2Manifest = await invokeApp(app, {
    method: 'GET',
    url: '/api/bookings?tripId=trip-01',
    headers: { Authorization: `Bearer ${crew2.token}` },
  });
  assert.equal(crew2Manifest.status, 403);

  const passVerify = await invokeApp(app, {
    method: 'GET',
    url: `/api/bookings/verify/${booking.pnr}`,
    headers: { Authorization: `Bearer ${p1.token}` },
  });
  assert.equal(passVerify.status, 403);

  // Crew1 can verify PNR and read trip-01 manifest; Admin can view all bookings
  const crewVerify = await invokeApp(app, {
    method: 'GET',
    url: `/api/bookings/verify/${booking.pnr}`,
    headers: { Authorization: `Bearer ${crew1.token}` },
  });
  assert.equal(crewVerify.status, 200);
  assert.equal(crewVerify.json.data.valid, true);
  assert.equal(crewVerify.json.data.booking._id, booking._id);

  const adminList = await invokeApp(app, {
    method: 'GET',
    url: '/api/bookings',
    headers: { Authorization: `Bearer ${admin.token}` },
  });
  assert.equal(adminList.status, 200);
  assert.ok(adminList.json.data.some((item) => item._id === booking._id));

  // Passenger cancels own booking -> demo refund processed & seats released
  const cancelRes = await invokeApp(app, {
    method: 'POST',
    url: `/api/bookings/${booking._id}/cancel`,
    headers: { Authorization: `Bearer ${p1.token}` },
    body: { reason: 'Change of plans' },
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.json.data.status, 'cancelled');
  assert.equal(cancelRes.json.data.refundStatus, 'demo_refund_processed');
  assert.equal(cancelRes.json.data.refundAmount, booking.fareTotal);

  const invAfter = await invokeApp(app, { method: 'GET', url: '/api/bookings/trips/trip-01/seats' });
  assert.equal(invAfter.status, 200);
  assert.ok(invAfter.json.data.availableSeats.includes(candidateSeats[0]));
});
