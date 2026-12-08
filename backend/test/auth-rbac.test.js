import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { createDemoToken, verifyAuthToken } from '../src/middleware/auth.js';
import { invokeApp } from './http-helper.mjs';

async function demoLogin(role, profileId) {
  const res = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/demo-session',
    body: profileId ? { role, profileId } : { role },
  });
  assert.equal(res.status, 200, `Demo login failed for ${role}/${profileId}: ${res.text}`);
  return res.json;
}

test('auth register, login, me, and logout token revocation work end-to-end', async () => {
  const email = `qa.passenger.${Date.now()}@example.com`;
  const registerRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/register',
    body: { name: 'QA Passenger', email, phone: '9876543210', homeCity: 'Paderu', password: 'StrongPassword1!' },
  });
  assert.equal(registerRes.status, 201);
  assert.equal(registerRes.json.demo, false);
  assert.equal(registerRes.json.user.role, 'passenger');
  assert.equal(registerRes.json.user.passwordHash, undefined);

  const dupRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/register',
    body: { name: 'Duplicate', email, password: 'StrongPassword1!' },
  });
  assert.equal(dupRes.status, 409);

  const badLogin = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { email, password: 'WrongPassword' },
  });
  assert.equal(badLogin.status, 401);

  const loginRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { email, password: 'StrongPassword1!' },
  });
  assert.equal(loginRes.status, 200);
  const token = loginRes.json.token;

  const claims = verifyAuthToken(token);
  assert.equal(claims.role, 'passenger');
  assert.equal(claims.aud, 'apsrtc-smart-track');

  const meRes = await invokeApp(app, {
    method: 'GET',
    url: '/api/auth/me',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.json.data.email, email);

  const logoutRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/logout',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(logoutRes.status, 204);

  const afterLogout = await invokeApp(app, {
    method: 'GET',
    url: '/api/auth/me',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(afterLogout.status, 401);
});

test('IDOR prevention: passenger/me, complaints, and crew/trips isolate authenticated profileId', async () => {
  const p1 = await demoLogin('passenger', 'passenger-demo-01');
  const p2 = await demoLogin('passenger', 'passenger-demo-02');

  const p2Me = await invokeApp(app, {
    method: 'GET',
    url: '/api/passenger/me',
    headers: { Authorization: `Bearer ${p2.token}` },
  });
  assert.equal(p2Me.status, 200);
  assert.equal(p2Me.json.data.passenger._id, 'passenger-demo-02');
  assert.equal(p2Me.json.data.passenger.displayName, 'Meera Reddy');

  const createdComplaint = await invokeApp(app, {
    method: 'POST',
    url: '/api/complaints',
    headers: { Authorization: `Bearer ${p2.token}` },
    body: { category: 'service', routeCode: 'VSK-112', description: 'QA isolated complaint for p2' },
  });
  assert.equal(createdComplaint.status, 201);
  assert.equal(createdComplaint.json.data.passengerId, 'passenger-demo-02');

  const p1Complaints = await invokeApp(app, {
    method: 'GET',
    url: '/api/passenger/complaints',
    headers: { Authorization: `Bearer ${p1.token}` },
  });
  assert.equal(p1Complaints.status, 200);
  assert.ok(p1Complaints.json.data.every((item) => item.passengerId === 'passenger-demo-01'));
  assert.ok(!p1Complaints.json.data.some((item) => item._id === createdComplaint.json.data._id));

  const crew2 = await demoLogin('crew', 'crew-02');
  const crew2Me = await invokeApp(app, {
    method: 'GET',
    url: '/api/crew/me',
    headers: { Authorization: `Bearer ${crew2.token}` },
  });
  assert.equal(crew2Me.status, 200);
  assert.equal(crew2Me.json.data.crew._id, 'crew-02');
  assert.equal(crew2Me.json.data.bus._id, 'bus-02');

  // crew-02 must NOT be able to start crew-01's trip-01
  const crossCrewStart = await invokeApp(app, {
    method: 'POST',
    url: '/api/crew/trips/trip-01/start',
    headers: { Authorization: `Bearer ${crew2.token}` },
    body: {},
  });
  assert.equal(crossCrewStart.status, 404);
});

test('RBAC, trip crewId redaction, and request validation reject unauthorized/malformed calls', async () => {
  const passenger = await demoLogin('passenger', 'passenger-demo-01');
  const intelligence = await demoLogin('intelligence');
  const admin = await demoLogin('admin');

  // Public & passenger trips omit crewId; admin sees crewId
  const anonTrips = await invokeApp(app, { method: 'GET', url: '/api/trips' });
  assert.equal(anonTrips.status, 200);
  assert.ok(anonTrips.json.data.every((trip) => trip.crewId === undefined));

  const adminTrips = await invokeApp(app, {
    method: 'GET',
    url: '/api/trips',
    headers: { Authorization: `Bearer ${admin.token}` },
  });
  assert.equal(adminTrips.status, 200);
  assert.ok(adminTrips.json.data.some((trip) => Boolean(trip.crewId)));

  // Protected admin & analytics endpoints reject unauthenticated and passenger callers
  for (const [method, url] of [
    ['GET', '/api/crew'],
    ['GET', '/api/passengers'],
    ['GET', '/api/complaints'],
    ['POST', '/api/buses'],
    ['POST', '/api/simulation/start'],
    ['GET', '/api/analytics/delays'],
    ['GET', '/api/analytics/revenue'],
    ['GET', '/api/ai/insights'],
    ['GET', '/api/sos'],
  ]) {
    const anonRes = await invokeApp(app, { method, url, body: method === 'POST' ? {} : undefined });
    assert.equal(anonRes.status, 401, `Expected 401 for anon ${method} ${url}`);

    const passRes = await invokeApp(app, {
      method,
      url,
      headers: { Authorization: `Bearer ${passenger.token}` },
      body: method === 'POST' ? {} : undefined,
    });
    assert.equal(passRes.status, 403, `Expected 403 for passenger ${method} ${url}`);
  }

  // Intelligence can read analytics & AI insights, but cannot mutate fleet
  const intelDelays = await invokeApp(app, {
    method: 'GET',
    url: '/api/analytics/delays',
    headers: { Authorization: `Bearer ${intelligence.token}` },
  });
  assert.equal(intelDelays.status, 200);

  const intelCreateBus = await invokeApp(app, {
    method: 'POST',
    url: '/api/buses',
    headers: { Authorization: `Bearer ${intelligence.token}` },
    body: { busNumber: 'AP 00 X 0000', registrationNumber: 'AP00X0000' },
  });
  assert.equal(intelCreateBus.status, 403);

  // Validation: empty PATCH rejected, partial PATCH preserves omitted fields, invalid :id rejected, tampered JWT rejected
  const emptyPatch = await invokeApp(app, {
    method: 'PATCH',
    url: '/api/buses/bus-01',
    headers: { Authorization: `Bearer ${admin.token}` },
    body: {},
  });
  assert.equal(emptyPatch.status, 400);

  const partialPatch = await invokeApp(app, {
    method: 'PATCH',
    url: '/api/buses/bus-01',
    headers: { Authorization: `Bearer ${admin.token}` },
    body: { speedKph: 44 },
  });
  assert.equal(partialPatch.status, 200);
  assert.equal(partialPatch.json.data.routeId, 'VJA-041');
  assert.equal(partialPatch.json.data.crewId, 'crew-01');

  const badId = await invokeApp(app, {
    method: 'GET',
    url: '/api/stops/invalid$id!',
  });
  assert.equal(badId.status, 400);

  const badJwt = await invokeApp(app, {
    method: 'GET',
    url: '/api/crew',
    headers: { Authorization: `Bearer ${createDemoToken('admin', 'demo-admin', 'Admin').slice(0, -4)}xxxx` },
  });
  assert.equal(badJwt.status, 401);
});

test('auth status, admin portal user provisioning, and passenger follow-plan persistence work end-to-end', async () => {
  const statusRes = await invokeApp(app, { method: 'GET', url: '/api/auth/status' });
  assert.equal(statusRes.status, 200);
  assert.equal(typeof statusRes.json.data.demoAuthEnabled, 'boolean');

  const passenger = await demoLogin('passenger', 'passenger-demo-01');
  const admin = await demoLogin('admin');

  // Non-admin cannot list or provision staff accounts
  const forbiddenUsers = await invokeApp(app, {
    method: 'GET',
    url: '/api/auth/users',
    headers: { Authorization: `Bearer ${passenger.token}` },
  });
  assert.equal(forbiddenUsers.status, 403);

  // Admin creates a persistent crew account without explicit profileId (auto-creates Crew record)
  const crewEmail = `crew.staff.${Date.now()}@example.com`;
  const createCrewUser = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/users',
    headers: { Authorization: `Bearer ${admin.token}` },
    body: { name: 'QA Persistent Driver', email: crewEmail, password: 'CrewPassword1!', role: 'crew' },
  });
  assert.equal(createCrewUser.status, 201);
  assert.equal(createCrewUser.json.data.role, 'crew');
  assert.equal(createCrewUser.json.data.passwordHash, undefined);
  assert.ok(createCrewUser.json.data.profileId);

  const crewLogin = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { email: crewEmail, password: 'CrewPassword1!' },
  });
  assert.equal(crewLogin.status, 200);

  const crewMe = await invokeApp(app, {
    method: 'GET',
    url: '/api/crew/me',
    headers: { Authorization: `Bearer ${crewLogin.json.token}` },
  });
  assert.equal(crewMe.status, 200);
  assert.equal(crewMe.json.data.crew.displayName, 'QA Persistent Driver');

  // Admin disables the account, blocking subsequent login
  const disableRes = await invokeApp(app, {
    method: 'PATCH',
    url: `/api/auth/users/${createCrewUser.json.data.id}`,
    headers: { Authorization: `Bearer ${admin.token}` },
    body: { active: false },
  });
  assert.equal(disableRes.status, 200);
  assert.equal(disableRes.json.data.active, false);

  const blockedLogin = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { email: crewEmail, password: 'CrewPassword1!' },
  });
  assert.equal(blockedLogin.status, 403);

  // Passenger persists trustedContact and activeFollowPlan via PATCH /api/passenger/me
  const saveFollowRes = await invokeApp(app, {
    method: 'PATCH',
    url: '/api/passenger/me',
    headers: { Authorization: `Bearer ${passenger.token}` },
    body: {
      trustedContact: { name: 'Home Contact', contact: '9876543210' },
      activeFollowPlan: {
        origin: 'Paderu',
        destination: 'Visakhapatnam',
        busId: 'bus-pdr-01',
        busNumber: 'AP 39 P 9012',
        activeSegmentIndex: 0,
        segments: [{ routeCode: 'PDR-VSK-01', from: 'Paderu', to: 'Visakhapatnam' }],
      },
    },
  });
  assert.equal(saveFollowRes.status, 200);
  assert.equal(saveFollowRes.json.data.trustedContact.name, 'Home Contact');
  assert.equal(saveFollowRes.json.data.activeFollowPlan.busId, 'bus-pdr-01');

  const clearFollowRes = await invokeApp(app, {
    method: 'PATCH',
    url: '/api/passenger/me',
    headers: { Authorization: `Bearer ${passenger.token}` },
    body: { activeFollowPlan: null },
  });
  assert.equal(clearFollowRes.status, 200);
  assert.equal(clearFollowRes.json.data.activeFollowPlan, null);
});
