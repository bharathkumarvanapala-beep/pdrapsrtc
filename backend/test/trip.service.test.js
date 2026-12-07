import test from 'node:test';
import assert from 'node:assert/strict';
import { transitionTripStatus } from '../src/services/trip.service.js';

test('crew trip lifecycle allows start, delay and completion', () => {
  assert.equal(transitionTripStatus('scheduled', 'in_progress'), 'in_progress');
  assert.equal(transitionTripStatus('in_progress', 'delayed'), 'delayed');
  assert.equal(transitionTripStatus('delayed', 'completed'), 'completed');
});

test('crew cannot report a delay before starting a trip', () => {
  assert.throws(() => transitionTripStatus('scheduled', 'delayed'), { statusCode: 409 });
});

test('completed trips cannot be started again', () => {
  assert.throws(() => transitionTripStatus('completed', 'in_progress'), { statusCode: 409 });
});
