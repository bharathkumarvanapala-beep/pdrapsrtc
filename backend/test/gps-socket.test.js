import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { app } from '../src/app.js';
import { attachSocketServer } from '../src/config/socket.js';
import { createDemoToken } from '../src/middleware/auth.js';
import { invokeApp } from './http-helper.mjs';

test('Socket.IO allows tokenless public fleet/bus/route subscriptions while rejecting invalid JWTs', async () => {
  const fakeHttpServer = createServer();
  const io = attachSocketServer(fakeHttpServer);

  try {
    const authMw = io._nsps.get('/')._fns[0];
    assert.equal(typeof authMw, 'function');

    // Guest connection succeeds as unauthenticated
    const guestSocket = { handshake: { headers: {}, auth: {} } };
    let guestErr = null;
    await new Promise((resolve) => authMw(guestSocket, (err) => { guestErr = err; resolve(); }));
    assert.equal(guestErr, undefined);
    assert.equal(guestSocket.user.authenticated, false);
    assert.equal(guestSocket.user.role, 'guest');

    // Invalid token is rejected
    const badSocket = { handshake: { headers: { authorization: 'Bearer forged.jwt.token' }, auth: {} } };
    let badErr = null;
    await new Promise((resolve) => authMw(badSocket, (err) => { badErr = err; resolve(); }));
    assert.match(badErr?.message ?? '', /Invalid or expired real-time token/);

    // Valid token authenticates
    const token = createDemoToken('passenger', 'passenger-demo-01', 'Aarav Kumar');
    const authSocket = { handshake: { headers: {}, auth: { token } } };
    let authErr = null;
    await new Promise((resolve) => authMw(authSocket, (err) => { authErr = err; resolve(); }));
    assert.equal(authErr, undefined);
    assert.equal(authSocket.user.authenticated, true);
    assert.equal(authSocket.user.role, 'passenger');

    // Connection handler joins rooms for both string and object subscribe payloads
    const joined = [];
    const left = [];
    const emitted = [];
    const handlers = {};
    const mockConn = {
      user: { role: 'guest', authenticated: false },
      join(room) { joined.push(room); },
      leave(room) { left.push(room); },
      emit(event, data) { emitted.push({ event, data }); },
      on(event, fn) { handlers[event] = fn; },
    };
    const connHandlers = io.sockets.listeners('connection');
    assert.ok(connHandlers.length >= 1);
    connHandlers[0](mockConn);
    assert.ok(joined.includes('fleet'));
    assert.ok(!joined.some((r) => r.startsWith('role:') || r.startsWith('user:')));

    handlers['subscribe:bus']('bus-01');
    handlers['subscribe:bus']({ busId: 'bus-02' });
    handlers['subscribe:bus']('invalid$room!');
    handlers['subscribe:route']({ routeCode: 'PDR-VSK-01' });
    handlers['unsubscribe:bus']('bus-01');

    assert.ok(joined.includes('bus:bus-01'));
    assert.ok(joined.includes('bus:bus-02'));
    assert.ok(!joined.includes('bus:invalid$room!'));
    assert.ok(joined.includes('route:PDR-VSK-01'));
    assert.ok(left.includes('bus:bus-01'));
    assert.equal(emitted[0].event, 'system:ready');
  } finally {
    await io.close();
  }
});

test('POST /api/crew/gps delegates to gpsTracking and records VehicleLocation history with crew-gps source', async () => {
  const crewLogin = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/demo-session',
    body: { role: 'crew', profileId: 'crew-02' },
  });
  assert.equal(crewLogin.status, 200);

  const gpsRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/crew/gps',
    headers: { Authorization: `Bearer ${crewLogin.json.token}` },
    body: {
      lat: 17.7045,
      lng: 83.129,
      speedKph: 36,
      heading: 240,
      accuracyMeters: 18,
      recordedAt: new Date().toISOString(),
    },
  });
  assert.equal(gpsRes.status, 200);
  assert.equal(gpsRes.json.gpsSource, 'crew-gps');
  assert.equal(gpsRes.json.trackingStatus, 'live');

  const historyRes = await invokeApp(app, { method: 'GET', url: '/api/gps/buses/bus-02/history?limit=5' });
  assert.equal(historyRes.status, 200);
  assert.equal(historyRes.json.gpsSource, 'crew-gps');
  assert.ok(historyRes.json.data.some((entry) => entry.gpsSource === 'crew-gps'));
});
