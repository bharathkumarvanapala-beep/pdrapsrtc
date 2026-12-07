import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAppMarkup, esc, routes, safeNum, safeStatusClass, state } from '../app.js';

test('esc escapes HTML metacharacters and attributes', () => {
  const payload = `<img src=x onerror="alert('xss')">&`;
  assert.equal(esc(payload), '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;');
});

test('safeStatusClass and safeNum neutralize tampered values', () => {
  assert.equal(safeStatusClass('active'), 'active');
  assert.equal(safeStatusClass('in progress'), 'in-progress');
  assert.equal(safeStatusClass('active" onclick="alert(1)'), 'scheduled');
  assert.equal(safeNum('42'), 42);
  assert.equal(safeNum('12 onclick=alert(1)', 0), 0);
});

test('offline-preview markup escapes XSS payloads across route, bus, complaint and incident views', () => {
  const xss = '<script>alert(1)</script>" onmouseover="alert(2)';
  const snapshot = {
    portal: state.portal,
    section: state.section,
    buses: [...state.buses],
    complaints: [...state.complaints],
    incidents: [...state.incidents],
    routeResults: state.routeResults,
    routesLen: routes.length,
  };

  try {
    routes.push({
      code: xss,
      name: xss,
      origin: xss,
      destination: xss,
      km: 40,
      mins: 60,
      stops: [xss, 'Guntur'],
      points: [[50, 50], [100, 100]],
    });
    state.buses.push({
      id: xss,
      number: xss,
      route: xss,
      status: 'active" onclick="alert(1)',
      speed: 25,
      occupancy: 50,
      progress: 0.2,
      crew: xss,
    });
    state.complaints.unshift({ id: xss, category: xss, route: xss, description: xss, status: 'received' });
    state.incidents.unshift({ id: xss, type: xss, route: xss, severity: 'high', description: xss, status: 'open' });

    const views = [
      ['admin', 'admin-routes'],
      ['admin', 'buses'],
      ['admin', 'trips'],
      ['admin', 'admin-complaints'],
      ['admin', 'admin-incidents'],
      ['passenger', 'complaints'],
      ['passenger', 'tracking'],
      ['intelligence', 'performance'],
    ];

    for (const [portal, section] of views) {
      state.portal = portal;
      state.section = section;
      const html = buildAppMarkup();
      assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/i, `Unescaped script tag in ${portal}/${section}`);
      assert.doesNotMatch(html, /onmouseover="alert/i, `Unescaped event handler in ${portal}/${section}`);
      assert.doesNotMatch(html, /onclick="alert/i, `Unescaped status attribute in ${portal}/${section}`);
    }
  } finally {
    routes.length = snapshot.routesLen;
    state.portal = snapshot.portal;
    state.section = snapshot.section;
    state.buses = snapshot.buses;
    state.complaints = snapshot.complaints;
    state.incidents = snapshot.incidents;
    state.routeResults = snapshot.routeResults;
  }
});
