import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { invokeApp } from './http-helper.mjs';

test('health endpoint returns ok status and security headers', async () => {
  const response = await invokeApp(app, { method: 'GET', url: '/api/health' });
  assert.equal(response.status, 200);
  assert.equal(response.json.status, 'ok');
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.equal(response.headers['x-frame-options'], 'DENY');
  assert.equal(response.headers['referrer-policy'], 'no-referrer');
  assert.match(String(response.headers['content-security-policy'] ?? ''), /default-src 'none'/);
  assert.equal(response.headers['x-powered-by'], undefined);
});

test('unknown routes return 404 JSON error without stack trace', async () => {
  const response = await invokeApp(app, { method: 'GET', url: '/api/does-not-exist' });
  assert.equal(response.status, 404);
  assert.equal(response.json.status, 'error');
  assert.equal(response.json.stack, undefined);
});
