import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../server.mjs';

async function until(read, predicate) {
  for (let i = 0; i < 200; i++) { const value = await read(); if (predicate(value)) return value; await delay(10); }
  assert.fail('Expected Curate job state did not arrive.');
}

test('HTTP Curate returns provisional results before a slow source, then correct final results; cancellation uses the mutation guard', async t => {
  const root = await mkdtemp(join(tmpdir(), 'awiw-curate-http-'));
  let releaseSlow, releaseCancel, cancelSignal, sourceRequests = 0;
  const slow = new Promise(resolve => { releaseSlow = resolve; });
  const cancel = new Promise(resolve => { releaseCancel = resolve; });
  const upstream = async (url, { signal } = {}) => {
    const parsed = new URL(url); if (parsed.pathname !== '/api/v1/images') return Response.json({}, { status: 404 });
    sourceRequests++; const name = parsed.searchParams.get('username');
    if (name === 'creator_11') await slow;
    if (name === 'cancel_me') { cancelSignal = signal; await Promise.race([cancel, new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }))]); }
    const number = name === 'cancel_me' ? 100 : Number(name.split('_').at(-1));
    return Response.json({ items: [{ id: number + 1, username: name, type: 'image', createdAt: new Date(Date.UTC(2026, 8, 24) + number * 1000).toISOString(), meta: { prompt: 'Fixture' } }], metadata: {} });
  };
  const app = await createApp({ dataDir: root, civitaiOptions: { fetchImpl: upstream } });
  await listenForFetch(app.server);
  const base = 'http://127.0.0.1:' + app.server.address().port + '/api/civitai/curate/';
  t.after(async () => {
    releaseSlow(); releaseCancel(); await app.close();
    const target = resolve(root); assert.ok(target.startsWith(resolve(tmpdir()) + sep) && target.split(sep).at(-1).startsWith('awiw-curate-http-'));
    await rm(target, { recursive: true, force: true });
  });
  const request = async (path, body, method = body ? 'POST' : 'GET', authorized = true) => {
    const response = await fetch(base + path, { method, headers: body ? { 'Content-Type': 'application/json', ...(authorized ? { 'X-AWIW-Request': '1' } : {}) } : {}, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, data: await response.json() };
  };
  const ratings = await fetch(base.replace('/curate/', '/content-ratings'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify({ levels: ['PG', 'PG13', 'R', 'X', 'XXX'] }) });
  assert.equal(ratings.status, 200, await ratings.text());
  const rules = { creators: Array.from({ length: 12 }, (_, index) => 'creator_' + index), sort: 'Newest', period: 'AllTime' };
  const started = await request('query', { rules, background: true, limit: 24 });
  assert.equal(started.status, 200); assert.equal(started.data.status, 'running'); assert.ok(started.data.jobId);
  const endpoint = 'queries/' + started.data.jobId;
  const partial = await until(() => request(endpoint), value => value.data.result?.items?.length > 0);
  assert.equal(partial.data.status, 'running'); assert.equal(partial.data.result.partial, true); assert.equal(partial.data.result.nextCursor, null);
  assert.ok(partial.data.progress.completed < partial.data.progress.total);
  releaseSlow();
  const done = await until(() => request(endpoint), value => value.data.status !== 'running');
  assert.equal(done.data.status, 'done', done.data.error); assert.equal(done.data.result.partial, false);
  assert.deepEqual(done.data.result.items.map(item => item.id), Array.from({ length: 12 }, (_, index) => 12 - index));
  const requestsBeforeWarm = sourceRequests;
  assert.equal((await request('query', { rules, limit: 24 })).status, 200);
  assert.equal(sourceRequests, requestsBeforeWarm, 'An unchanged query should reuse provider pages.');
  const settings = await fetch(base.replace('/curate/', '/settings'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify({ apiKey: 'synthetic-curate-credential' }) });
  assert.equal(settings.status, 200, await settings.text());
  assert.equal((await request(endpoint)).status, 404, 'Credential changes invalidate completed query jobs.');
  assert.equal((await request('query', { rules, limit: 24 })).status, 200);
  assert.ok(sourceRequests > requestsBeforeWarm, 'Provider pages from the previous credential context must not be reused.');
  const cancellable = await request('query', { rules: { creators: ['cancel_me'] }, background: true });
  await until(async () => Boolean(cancelSignal), Boolean);
  const cancelEndpoint = 'queries/' + cancellable.data.jobId;
  assert.equal((await request(cancelEndpoint, {}, 'DELETE', false)).status, 403);
  assert.equal(cancelSignal.aborted, false);
  assert.equal((await request(cancelEndpoint, {}, 'DELETE')).status, 200);
  await until(async () => cancelSignal.aborted, Boolean);
  const after = await request(cancelEndpoint);
  assert.ok(after.status === 404 || ['failed', 'cancelled'].includes(after.data.status));
});
