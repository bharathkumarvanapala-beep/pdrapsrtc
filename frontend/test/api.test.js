import test from 'node:test';
import assert from 'node:assert/strict';
import {
  apiRequest,
  clearAuthSession,
  computeRoadRoute,
  createDemoSession,
  fetchBusGpsHistory,
  fetchGpsBus,
  fetchGpsFleet,
  fetchMapsConfig,
  fetchStopById,
  ingestGpsTelemetry,
  loginAccount,
  logoutAccount,
  readActiveToken,
  readActiveUser,
  readDemoToken,
  registerAccount,
  searchJourneys,
  searchPlaces,
  sendAiChat,
  setAuthSession,
  verifyBookingPnr,
} from '../src/lib/api.js';

function installLocalStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, value) { store.set(key, String(value)); },
    removeItem(key) { store.delete(key); },
    clear() { store.clear(); },
  };
  return store;
}

test('session helpers store, resolve active role/user, and clear auth state cleanly', () => {
  installLocalStorage();
  setAuthSession('passenger', { token: 'tok-p1', user: { id: 'p1', role: 'passenger', displayName: 'Aarav' }, demo: false });
  setAuthSession('crew', { token: 'tok-c1', user: { id: 'c1', role: 'crew', displayName: 'Driver 1' }, demo: true });

  assert.equal(readDemoToken('passenger'), 'tok-p1');
  assert.equal(readActiveToken(), 'tok-c1');
  assert.equal(readActiveToken('passenger'), 'tok-p1');
  assert.equal(readActiveUser()?.id, 'c1');
  assert.equal(readActiveUser('passenger')?.displayName, 'Aarav');

  clearAuthSession('crew');
  assert.equal(readDemoToken('crew'), '');
  assert.equal(readActiveToken(), 'tok-p1');

  clearAuthSession();
  assert.equal(readActiveToken(), '');
  assert.equal(readActiveUser(), null);
});

test('apiRequest attaches auth and JSON headers, handles 204, and propagates HTTP error status', async () => {
  installLocalStorage();
  setAuthSession('passenger', { token: 'jwt-pass', user: { id: 'p1', role: 'passenger' } });

  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/api/empty')) return new Response(null, { status: 204 });
    if (url.endsWith('/api/fail')) {
      return new Response(JSON.stringify({ status: 'error', message: 'Denied' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ status: 'ok' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    const empty = await apiRequest('/empty', { method: 'DELETE' });
    assert.equal(empty, null);
    assert.equal(calls[0].options.headers.get('Authorization'), 'Bearer jwt-pass');

    await assert.rejects(
      () => apiRequest('/fail', { method: 'POST', body: JSON.stringify({ x: 1 }) }),
      (error) => error.status === 403 && error.message === 'Denied'
    );
    assert.equal(calls[1].options.headers.get('Content-Type'), 'application/json');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('auth and resource helpers encode parameters and clear local session even on logout network failure', async () => {
  installLocalStorage();
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    requests.push({ url, method: options.method ?? 'GET' });
    if (url.endsWith('/api/auth/logout')) throw new Error('Network down');
    if (url.includes('/api/auth/')) {
      return new Response(JSON.stringify({ token: 'tok-auth', user: { id: 'u1', role: 'passenger' }, demo: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ status: 'ok' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    await registerAccount({ email: 'a@example.com', password: 'Password123!', displayName: 'Test' });
    assert.equal(readDemoToken('passenger'), 'tok-auth');

    await loginAccount({ email: 'a@example.com', password: 'Password123!' });
    await createDemoSession('admin', 'admin-01');
    assert.equal(readDemoToken('admin'), 'tok-auth');

    await logoutAccount('passenger');
    assert.equal(readDemoToken('passenger'), '');

    await searchJourneys({ from: 'Paderu', to: 'Visakhapatnam', busType: '', maxTransfers: 2 });
    await fetchStopById('stop/with space');
    await verifyBookingPnr('DEMO PNR/1');

    assert.equal(requests.at(-3).url, '/api/journeys/search?from=Paderu&to=Visakhapatnam&maxTransfers=2');
    assert.equal(requests.at(-2).url, '/api/stops/stop%2Fwith%20space');
    assert.equal(requests.at(-1).url, '/api/bookings/verify/DEMO%20PNR%2F1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('maps, gps, and multi-turn AI API helpers send expected endpoints, queries, and ingest headers', async () => {
  installLocalStorage();
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    requests.push({
      url,
      method: options.method ?? 'GET',
      headers: options.headers,
      body: options.body ? JSON.parse(options.body) : null,
    });
    return new Response(JSON.stringify({ status: 'ok', data: {} }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    await fetchMapsConfig();
    await computeRoadRoute({ origin: { lat: 18.08, lng: 82.66 }, destination: { lat: 17.72, lng: 83.3 }, travelMode: 'DRIVE', alternatives: true });
    await searchPlaces({ q: 'Paderu', lat: 18.08, lng: 82.66 });
    await fetchGpsFleet({ routeCode: 'PDR-VSK-01' });
    await fetchGpsBus('bus/01');
    await fetchBusGpsHistory('bus-01', { limit: 25 });
    await ingestGpsTelemetry({ busId: 'bus-01', lat: 18.08, lng: 82.66, speedKph: 30, recordedAt: '2026-12-04T00:00:00Z' }, { apiKey: 'secret-ingest-key' });
    await sendAiChat({ message: 'From Paderu', language: 'te', history: [{ role: 'user', text: 'Bus timing?' }], context: { to: 'Visakhapatnam' } });

    assert.equal(requests[0].url, '/api/maps/config');
    assert.equal(requests[1].url, '/api/maps/routes');
    assert.equal(requests[1].method, 'POST');
    assert.equal(requests[1].body.travelMode, 'DRIVE');
    assert.equal(requests[2].url, '/api/maps/places?q=Paderu&lat=18.08&lng=82.66');
    assert.equal(requests[3].url, '/api/gps/fleet?routeCode=PDR-VSK-01');
    assert.equal(requests[4].url, '/api/gps/buses/bus%2F01');
    assert.equal(requests[5].url, '/api/gps/buses/bus-01/history?limit=25');
    assert.equal(requests[6].url, '/api/gps/ingest');
    assert.equal(requests[6].headers.get('x-gps-api-key'), 'secret-ingest-key');
    assert.equal(requests[7].url, '/api/ai/chat');
    assert.equal(requests[7].body.language, 'te');
    assert.equal(requests[7].body.history.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
