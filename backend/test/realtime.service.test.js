import test from 'node:test';
import assert from 'node:assert/strict';
import { notifyDemoDataChanged } from '../src/services/realtime.service.js';

test('data mutations emit a demo update notice to connected portals', () => {
  let eventName;
  let message;
  const request = { app: { locals: { io: { emit(name, payload) { eventName = name; message = payload; } } } } };
  notifyDemoDataChanged(request, 'incidents');
  assert.equal(eventName, 'demo:data-updated');
  assert.equal(message.collection, 'incidents');
  assert.equal(message.mode, 'demo');
  assert.ok(message.updatedAt);
});

test('data update notifications are safe before Socket.IO is attached', () => {
  assert.doesNotThrow(() => notifyDemoDataChanged({ app: { locals: {} } }, 'routes'));
});
