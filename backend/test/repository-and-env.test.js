import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { countRecords, findOneRecord, listRecords, listRecordsPaginated } from '../src/services/repository.js';

const execFileAsync = promisify(execFile);

test('repository supports $in filtering, boolean string normalization, pagination, and rejects unknown collections', async () => {
  const subset = await listRecords('buses', { status: { $in: ['maintenance', 'offline'] } });
  assert.ok(subset.length >= 1);
  assert.ok(subset.every((bus) => ['maintenance', 'offline'].includes(bus.status)));

  const activeRoutesCount = await countRecords('routes', { active: 'true' });
  assert.ok(activeRoutesCount >= 1);

  const page1 = await listRecordsPaginated('stops', {}, { page: 1, limit: 5, sort: { code: 1 } });
  assert.equal(page1.items.length, 5);
  assert.equal(page1.page, 1);
  assert.ok(page1.total >= 26);
  assert.ok(page1.pages >= 6);

  const paderuStop = await findOneRecord('stops', { code: 'PDR-CBS' });
  assert.equal(paderuStop?.city, 'Paderu');

  await assert.rejects(() => listRecords('non_existent_collection'), /Unknown data collection/);
});

test('production env rejects DEMO_MODE=true or short JWT_SECRET and disables demo-session when DEMO_MODE=false', async () => {
  const rejectedDemo = await execFileAsync(
    process.execPath,
    ['-e', "import('./backend/src/config/env.js')"],
    { env: { ...process.env, NODE_ENV: 'production', DEMO_MODE: 'true', JWT_SECRET: 'a'.repeat(32) } }
  ).then(() => ({ ok: true }), (err) => ({ ok: false, code: err.code, stderr: err.stderr }));

  assert.equal(rejectedDemo.ok, false);
  assert.match(rejectedDemo.stderr, /Set DEMO_MODE=false in production/);

  const rejectedSecret = await execFileAsync(
    process.execPath,
    ['-e', "import('./backend/src/config/env.js')"],
    { env: { ...process.env, NODE_ENV: 'production', DEMO_MODE: 'false', JWT_SECRET: 'short' } }
  ).then(() => ({ ok: true }), (err) => ({ ok: false, code: err.code, stderr: err.stderr }));

  assert.equal(rejectedSecret.ok, false);
  assert.match(rejectedSecret.stderr, /at least 32 characters/);

  const disabledDemoRes = await execFileAsync(
    process.execPath,
    [
      '-e',
      "import('./backend/src/middleware/auth.js').then(({ createDemoToken }) => { try { createDemoToken('admin'); process.exit(2); } catch (e) { console.log(e.statusCode); } })",
    ],
    { env: { ...process.env, NODE_ENV: 'production', DEMO_MODE: 'false', JWT_SECRET: 'x'.repeat(40) } }
  );
  assert.equal(disabledDemoRes.stdout.trim(), '503');
});

test('text indexes across KnowledgeDoc, Route, and Stop use language-neutral options so te/hi/multi docs succeed', async () => {
  const { models } = await import('../src/models/index.js');
  for (const name of ['knowledgeDocs', 'routes', 'stops']) {
    const indexes = models[name].schema.indexes();
    const textIdx = indexes.find(([fields]) => Object.values(fields).includes('text'));
    assert.ok(textIdx, `${name} should define a text index`);
    const [, options] = textIdx;
    assert.equal(options.default_language, 'none', `${name} default_language must be none`);
    assert.equal(options.language_override, 'textIndexLanguage', `${name} language_override must not use document language field`);
  }
});
