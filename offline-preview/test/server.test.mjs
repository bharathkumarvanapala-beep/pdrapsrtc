import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewHandler } from '../server.mjs';

async function invoke(handler, { method = 'GET', url = '/' } = {}) {
  let statusCode = 200;
  let headers = {};
  const chunks = [];
  const response = {
    writeHead(code, nextHeaders = {}) {
      statusCode = code;
      headers = Object.fromEntries(Object.entries(nextHeaders).map(([k, v]) => [k.toLowerCase(), v]));
      return this;
    },
    end(chunk) {
      if (chunk != null) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    },
  };
  await handler({ method, url }, response);
  return { statusCode, headers, body: Buffer.concat(chunks).toString('utf8') };
}

test('offline-preview server sets strict security headers on HTML responses', async () => {
  const handler = createPreviewHandler();
  const response = await invoke(handler, { method: 'GET', url: '/' });
  assert.equal(response.statusCode, 200);
  assert.match(response.headers['content-security-policy'] ?? '', /default-src 'self'/);
  assert.match(response.headers['content-security-policy'] ?? '', /script-src 'self'/);
  assert.match(response.headers['content-security-policy'] ?? '', /frame-ancestors 'none'/);
  assert.equal(response.headers['x-frame-options'], 'DENY');
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.equal(response.headers['referrer-policy'], 'no-referrer');
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.match(response.body, /APSRTC Smart Track/);
});

test('offline-preview server rejects disallowed methods, bad URLs, and directory traversal', async () => {
  const handler = createPreviewHandler();

  const postResponse = await invoke(handler, { method: 'POST', url: '/' });
  assert.equal(postResponse.statusCode, 405);
  assert.equal(postResponse.headers.allow, 'GET, HEAD');
  assert.equal(postResponse.headers['x-frame-options'], 'DENY');

  const encodedTraversalResponse = await invoke(handler, { method: 'GET', url: '/..%2Fbackend%2Fpackage.json' });
  assert.equal(encodedTraversalResponse.statusCode, 403);
  assert.equal(encodedTraversalResponse.headers['x-content-type-options'], 'nosniff');

  const normalizedTraversalResponse = await invoke(handler, { method: 'GET', url: '/../backend/package.json' });
  assert.ok([403, 404].includes(normalizedTraversalResponse.statusCode));

  const notFoundResponse = await invoke(handler, { method: 'GET', url: '/non-existent-file.js' });
  assert.equal(notFoundResponse.statusCode, 404);
  assert.equal(notFoundResponse.headers['x-frame-options'], 'DENY');
});
