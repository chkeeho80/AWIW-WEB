import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createApp } from '../server.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { MINIMAX_H3_MODEL_NOTICE as notice } from '../backend/comfy-model-notices.mjs';

test('the installed notice HTTP endpoint uses existing same-origin mutation protection and survives an app restart', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-model-notice-http-'));
  const options = { dataDir, civitaiOptions: { fetchImpl() { throw new Error('This notice test must remain offline.'); } } };
  let app = await createApp(options);
  t.after(async () => { await app.close(); assert.ok(resolve(dataDir).startsWith(resolve(tmpdir()) + sep)); await rm(dataDir, { recursive: true, force: true }); });
  await listenForFetch(app.server);
  let origin = `http://127.0.0.1:${app.server.address().port}`;
  const call = (body, headers = {}) => fetch(origin + '/api/comfy/model-notices/minimax-h3', {
    method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const initial = await call(); assert.equal(initial.status, 200); assert.deepEqual(await initial.json(), { ...notice, acknowledged: false, acknowledgedAt: null });
  const body = { version: notice.version, acknowledged: true };
  assert.equal((await call(body)).status, 403);
  assert.equal((await call(body, { 'x-awiw-request': '1', Origin: 'https://external.example' })).status, 403);
  assert.equal((await call({ ...body, version: 'previous' }, { 'x-awiw-request': '1', Origin: origin })).status, 400);
  assert.equal((await (await call()).json()).acknowledged, false);
  const accepted = await call(body, { 'x-awiw-request': '1', Origin: origin }); assert.equal(accepted.status, 200);
  const saved = await accepted.json(); assert.equal(saved.acknowledged, true); assert.ok(Number.isFinite(Date.parse(saved.acknowledgedAt)));
  const persisted = JSON.parse(await readFile(join(dataDir, 'comfy', 'model-notices.json'), 'utf8'));
  assert.deepEqual(persisted.receipts, [{ ...notice, acknowledgedAt: saved.acknowledgedAt }]);
  await app.close(); app = await createApp(options); await listenForFetch(app.server); origin = `http://127.0.0.1:${app.server.address().port}`;
  assert.deepEqual(await (await call()).json(), saved);
  const otherDir = await mkdtemp(join(tmpdir(), 'awiw-model-notice-other-'));
  let other;
  try {
    other = await createApp({ ...options, dataDir: otherDir });
    const result = await other.comfy.handle({ method: 'GET', path: '/api/comfy/model-notices/minimax-h3' });
    assert.equal(result.data.acknowledged, false);
  } finally { await other?.close(); assert.ok(resolve(otherDir).startsWith(resolve(tmpdir()) + sep)); await rm(otherDir, { recursive: true, force: true }); }
});
