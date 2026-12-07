import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { invokeApp } from './http-helper.mjs';

test('AI chat validates inputs, answers grounded Paderu queries, and refuses to fabricate schedules', async () => {
  const emptyRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/ai/chat',
    body: { message: '   ' },
  });
  assert.equal(emptyRes.status, 400);

  const paderuContactRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/ai/chat',
    body: { message: 'What is the Paderu depot enquiry phone number and email?' },
  });
  assert.equal(paderuContactRes.status, 200);
  assert.match(paderuContactRes.json.data.reply, /dmpdr@apsrtc\.ap\.gov\.in/);
  assert.match(paderuContactRes.json.data.reply, /9491016325/);
  assert.ok(paderuContactRes.json.data.citations.length >= 1);

  const unverifiedScheduleRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/ai/chat',
    body: { message: 'Give me the exact 4-digit OPRS service number and exact departure time from Paderu to Visakhapatnam' },
  });
  assert.equal(unverifiedScheduleRes.status, 200);
  assert.match(unverifiedScheduleRes.json.data.reply, /apsrtconline\.in|not statically|not published|confirm/i);
  assert.ok(unverifiedScheduleRes.json.data.unverifiedNotice || /not published|not statically/i.test(unverifiedScheduleRes.json.data.reply));

  const outOfScopeRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/ai/chat',
    body: { message: 'Show me buses from Delhi to Mumbai' },
  });
  assert.equal(outOfScopeRes.status, 200);
  assert.match(outOfScopeRes.json.data.reply, /do not have|no matching|not available|apsrtconline/i);

  const teluguRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/ai/chat',
    body: { message: 'Paderu nundi Visakhapatnam bussu eppudu?' },
  });
  assert.equal(teluguRes.status, 200);
  assert.equal(teluguRes.json.data.detectedLanguage, 'te-en');
});

test('AI operational insights endpoint enforces intelligence/admin RBAC and returns grounded metrics', async () => {
  const unauthRes = await invokeApp(app, { method: 'GET', url: '/api/ai/insights' });
  assert.equal(unauthRes.status, 401);

  const intelLogin = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/demo-session',
    body: { role: 'intelligence' },
  });
  assert.equal(intelLogin.status, 200);

  const insightsRes = await invokeApp(app, {
    method: 'GET',
    url: '/api/ai/insights',
    headers: { Authorization: `Bearer ${intelLogin.json.token}` },
  });
  assert.equal(insightsRes.status, 200);
  assert.ok(insightsRes.json.data.summary);
  assert.ok(Array.isArray(insightsRes.json.data.narratives));
  assert.ok(Array.isArray(insightsRes.json.data.anomalyExplanations));
});
