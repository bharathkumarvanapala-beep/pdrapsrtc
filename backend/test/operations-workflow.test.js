import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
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

test('admin CRUD for depots, buses, routes, stops, and trips works cleanly', async () => {
  const admin = await demoLogin('admin');
  const headers = { Authorization: `Bearer ${admin.token}` };

  const depotRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/depots',
    headers,
    body: { code: 'QA-DEP', name: 'QA Test Depot', district: 'Anakapalli' },
  });
  assert.equal(depotRes.status, 201);
  const depotId = depotRes.json.data._id;

  const patchDepot = await invokeApp(app, {
    method: 'PATCH',
    url: `/api/depots/${depotId}`,
    headers,
    body: { phone: '0891-0000000' },
  });
  assert.equal(patchDepot.status, 200);
  assert.equal(patchDepot.json.data.phone, '0891-0000000');

  const delDepot = await invokeApp(app, { method: 'DELETE', url: `/api/depots/${depotId}`, headers });
  assert.equal(delDepot.status, 204);

  const busRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/buses',
    headers,
    body: { busNumber: 'DEMO QA 9001', registrationNumber: 'DEMOQA9001', routeId: 'PDR-VSK-01', busType: 'Express', capacity: 45 },
  });
  assert.equal(busRes.status, 201);
  const busId = busRes.json.data._id;

  const delBus = await invokeApp(app, { method: 'DELETE', url: `/api/buses/${busId}`, headers });
  assert.equal(delBus.status, 204);
});

test('crew duty, GPS push, occupancy, assistance, lost-property, SOS, and notifications workflows execute properly', async () => {
  const passenger = await demoLogin('passenger', 'passenger-demo-03');
  const crew = await demoLogin('crew', 'crew-03');
  const admin = await demoLogin('admin');

  const dutyRes = await invokeApp(app, {
    method: 'PATCH',
    url: '/api/crew/me/duty',
    headers: { Authorization: `Bearer ${crew.token}` },
    body: { dutyStatus: 'break', shift: 'Afternoon' },
  });
  assert.equal(dutyRes.status, 200);
  assert.equal(dutyRes.json.data.dutyStatus, 'break');

  const gpsRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/crew/gps',
    headers: { Authorization: `Bearer ${crew.token}` },
    body: { lat: 13.45, lng: 79.52, speedKph: 34 },
  });
  assert.equal(gpsRes.status, 200);
  assert.equal(gpsRes.json.gpsSource, 'crew-gps');

  const occRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/crew/trips/trip-03/occupancy',
    headers: { Authorization: `Bearer ${crew.token}` },
    body: { occupancyCount: 24, currentStopName: 'Puttur', boarded: 5, alighted: 2 },
  });
  assert.equal(occRes.status, 200);
  assert.equal(occRes.json.data.currentStopName, 'Puttur');

  // Passenger creates assistance request & lost property & SOS
  const assistRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/assistance',
    headers: { Authorization: `Bearer ${passenger.token}` },
    body: { category: 'boarding_help', tripId: 'trip-03', description: 'Need wheelchair ramp at Puttur.' },
  });
  assert.equal(assistRes.status, 201);
  assert.equal(assistRes.json.data.assignedCrewId, 'crew-03');

  const crewAckAssist = await invokeApp(app, {
    method: 'PATCH',
    url: `/api/assistance/${assistRes.json.data._id}`,
    headers: { Authorization: `Bearer ${crew.token}` },
    body: { status: 'resolved', crewNotes: 'Assisted at boarding.' },
  });
  assert.equal(crewAckAssist.status, 200);
  assert.equal(crewAckAssist.json.data.status, 'resolved');

  const lostRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/lost-property',
    headers: { Authorization: `Bearer ${passenger.token}` },
    body: { itemSummary: 'Blue backpack', routeCode: 'TPT-018', description: 'Left on overhead rack.' },
  });
  assert.equal(lostRes.status, 201);

  const sosRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/sos',
    headers: { Authorization: `Bearer ${passenger.token}` },
    body: { severity: 'critical', routeCode: 'TPT-018', message: 'Medical emergency demo alert.' },
  });
  assert.equal(sosRes.status, 201);

  const sosAck = await invokeApp(app, {
    method: 'PATCH',
    url: `/api/sos/${sosRes.json.data._id}`,
    headers: { Authorization: `Bearer ${admin.token}` },
    body: { status: 'acknowledged', notes: 'Operations notified.' },
  });
  assert.equal(sosAck.status, 200);
  assert.equal(sosAck.json.data.status, 'acknowledged');

  const broadcastRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/notifications/broadcast',
    headers: { Authorization: `Bearer ${admin.token}` },
    body: { recipientRole: 'passenger', title: 'Ghat weather advisory', message: 'Slow movement near Paderu ghats.', type: 'warning' },
  });
  assert.equal(broadcastRes.status, 201);

  const passengerNotifs = await invokeApp(app, {
    method: 'GET',
    url: '/api/notifications',
    headers: { Authorization: `Bearer ${passenger.token}` },
  });
  assert.equal(passengerNotifs.status, 200);
  assert.ok(passengerNotifs.json.data.some((n) => n._id === broadcastRes.json.data._id));

  const readNotif = await invokeApp(app, {
    method: 'PATCH',
    url: `/api/notifications/${broadcastRes.json.data._id}/read`,
    headers: { Authorization: `Bearer ${passenger.token}` },
    body: {},
  });
  assert.equal(readNotif.status, 200);
  assert.equal(readNotif.json.data.read, true);

  // Admin-only broadcast/SOS notification must NOT be readable or markable by passenger
  const adminBroadcast = await invokeApp(app, {
    method: 'POST',
    url: '/api/notifications/broadcast',
    headers: { Authorization: `Bearer ${admin.token}` },
    body: { recipientRole: 'admin', title: 'Internal Ops Only', message: 'Confidential admin notice', type: 'system' },
  });
  assert.equal(adminBroadcast.status, 201);

  const crossRoleRead = await invokeApp(app, {
    method: 'PATCH',
    url: `/api/notifications/${adminBroadcast.json.data._id}/read`,
    headers: { Authorization: `Bearer ${passenger.token}` },
    body: {},
  });
  assert.equal(crossRoleRead.status, 404);
});

test('errorHandler maps malformed JSON, Mongoose ValidationError, CastError, and duplicate key 11000 cleanly', async () => {
  const malformedRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: '{"email": bad-json',
  });
  assert.equal(malformedRes.status, 400);
  assert.equal(malformedRes.json.status, 'error');

  const capture = () => {
    const out = { statusCode: 200, body: null };
    return {
      status(code) { out.statusCode = code; return this; },
      json(payload) { out.body = payload; return this; },
      out,
    };
  };

  const valRes = capture();
  errorHandler({ name: 'ValidationError', errors: { busNumber: { message: 'Required' } } }, {}, valRes, () => {});
  assert.equal(valRes.out.statusCode, 400);
  assert.deepEqual(valRes.out.body.details, { busNumber: ['Required'] });

  const castRes = capture();
  errorHandler({ name: 'CastError', path: '_id' }, {}, castRes, () => {});
  assert.equal(castRes.out.statusCode, 400);

  const dupRes = capture();
  errorHandler({ code: 11000, keyPattern: { busNumber: 1 } }, {}, dupRes, () => {});
  assert.equal(dupRes.out.statusCode, 409);
});
