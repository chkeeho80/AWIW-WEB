import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { createApp } from '../server.mjs';

test('disconnecting a foreground Curate HTTP request cancels its upstream query and permits the next query', async t => {
  const root = await mkdtemp(join(tmpdir(), 'awiw-curate-disconnect-'));
  let entered, cancelled, first = true;
  const started = new Promise(resolve => { entered = resolve; });
  const aborted = new Promise(resolve => { cancelled = resolve; });
  const fetchImpl = async (url, { signal } = {}) => {
    if (new URL(url).pathname !== '/api/v1/images') return Response.json({}, { status: 404 });
    if (first) {
      first = false; entered();
      await new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => { cancelled(); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
      });
    }
    return Response.json({ items: [], metadata: {} });
  };
  const app = await createApp({ dataDir: root, civitaiOptions: { fetchImpl } });
  await listenForFetch(app.server);
  t.after(async () => {
    await app.close(); assert.equal(dirname(root), tmpdir()); assert.ok(basename(root).startsWith('awiw-curate-disconnect-'));
    await rm(root, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const headers = { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' };
  const ratings = await fetch(base + '/api/civitai/content-ratings', { method: 'POST', headers, body: JSON.stringify({ levels: ['PG'] }) });
  assert.equal(ratings.status, 200, await ratings.text());
  const controller = new AbortController();
  const pending = fetch(base + '/api/civitai/curate/query', { method: 'POST', headers, body: JSON.stringify({ rules: {} }), signal: controller.signal });
  const failure = assert.rejects(pending, { name: 'AbortError' });
  await started; controller.abort(); await failure;
  await Promise.race([aborted, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('Upstream was not cancelled.')), 1000); timer.unref(); })]);
  const next = await fetch(base + '/api/civitai/curate/query', { method: 'POST', headers, body: JSON.stringify({ rules: {} }) });
  assert.equal(next.status, 200, await next.text());
});
