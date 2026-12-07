import test from 'node:test';
import assert from 'node:assert/strict';
import { rateLimit } from '../src/middleware/rateLimit.js';

function responseDouble() {
  return {
    headers: {}, statusCode: 200, body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('rateLimit allows requests through until the configured limit', () => {
  const middleware = rateLimit({ max: 2 });
  let passed = 0;
  for (let index = 0; index < 2; index++) middleware({ ip: 'test-client' }, responseDouble(), () => { passed += 1; });
  assert.equal(passed, 2);
});

test('rateLimit rejects requests beyond the configured limit', () => {
  const middleware = rateLimit({ max: 1, message: 'Slow down.' });
  const request = { ip: 'limited-client' };
  middleware(request, responseDouble(), () => {});
  const response = responseDouble();
  middleware(request, response, () => assert.fail('request should have been blocked'));
  assert.equal(response.statusCode, 429);
  assert.equal(response.body.message, 'Slow down.');
  assert.equal(response.headers['RateLimit-Remaining'], 0);
});
