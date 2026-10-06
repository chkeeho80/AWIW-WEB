import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve, join, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { createCivitaiCurate } from '../backend/civitai-curate.mjs';

// A reproducible synthetic transport benchmark. No Civitai traffic or user data.
const creators = Array.from({ length: 40 }, (_, index) => 'benchmark_' + index);
const latencyMs = 40, rows = creators.flatMap((username, index) => Array.from({ length: 3 }, (_, page) => ({
  id: 1 + index + page * creators.length, username, type: 'image',
  createdAt: new Date(Date.UTC(2026, 8, 24) - index * 1000 - page * 100000).toISOString(),
  url: `https://image.civitai.com/benchmark/${index}-${page}.jpg`, width: 768, height: 1024, meta: { prompt: 'Synthetic landscape' },
})));
const stats = { requests: 0, active: 0, maximumActive: 0 };
const client = { async request(path, { signal } = {}) {
  const url = new URL(path, 'https://civitai.com'); assert.equal(url.pathname, '/api/v1/images');
  stats.requests++; stats.active++; stats.maximumActive = Math.max(stats.maximumActive, stats.active);
  try {
    await delay(latencyMs, undefined, { signal });
    const source = rows.filter(item => item.username === url.searchParams.get('username'));
    const offset = Number(url.searchParams.get('cursor') || 0), limit = Number(url.searchParams.get('limit') || 24);
    const items = source.slice(offset, offset + limit), next = offset + items.length;
    return { items, metadata: next < source.length ? { nextCursor: String(next) } : {} };
  }
  finally { stats.active--; }
} };
const parent = resolve('.development', 'benchmarks'); await mkdir(parent, { recursive: true });
const dataDir = await mkdtemp(join(parent, 'curate-benchmark-')); let service;
try {
  const sequentialStart = performance.now();
  for (const username of creators) await client.request('/api/v1/images?' + new URLSearchParams({ username }));
  const sequentialMs = performance.now() - sequentialStart;
  Object.assign(stats, { requests: 0, maximumActive: 0 });
  service = await createCivitaiCurate({ dataDir, client });
  const call = async (path, body) => (await service.handle({ method: body ? 'POST' : 'GET', path: '/api/civitai/curate/' + path, body })).data;
  const feed = await call('feeds', { name: 'Synthetic 40 creators', rules: { creators, sort: 'Newest', period: 'AllTime' } });
  const started = performance.now(); let firstPreviewMs = null;
  let job = await call('query', { feedId: feed.id, limit: 24, background: true });
  assert.ok(job.jobId, 'Progressive query contract is required.');
  while (job.status === 'running') {
    if (job.result?.items?.length && firstPreviewMs === null) firstPreviewMs = performance.now() - started;
    assert.ok(performance.now() - started < 30000, 'Synthetic job must complete within 30 seconds.');
    await delay(10); job = await call('queries/' + job.jobId);
  }
  assert.equal(job.status, 'done', job.error); assert.equal(job.result.partial, false);
  const coldCompleteMs = performance.now() - started, coldRequests = stats.requests;
  assert.ok(firstPreviewMs !== null, 'Cold query should expose images before completion.');
  assert.deepEqual(job.result.items.map(item => item.id), rows.slice().sort((a,b) => b.createdAt.localeCompare(a.createdAt)).slice(0,24).map(item => item.id));
  const warmStart = performance.now(), requestsBeforeWarm = stats.requests;
  const warm = await call('query', { feedId: feed.id, limit: 24 });
  const warmMs = performance.now() - warmStart, warmRequests = stats.requests - requestsBeforeWarm;
  assert.equal(warmRequests, 0, 'Warm source pages must reuse the source cache.');
  assert.deepEqual(warm.items.map(item => item.id), job.result.items.map(item => item.id));
  let page = job.result; const ids = [...page.items.map(item => item.id)];
  for (let remaining = 20; page.nextCursor && remaining > 0; remaining--) {
    page = await call('query', { feedId: feed.id, limit: 24, cursor: page.nextCursor }); ids.push(...page.items.map(item => item.id));
  }
  assert.equal(page.nextCursor, null); assert.equal(new Set(ids).size, rows.length); assert.equal(ids.length, rows.length);
  assert.deepEqual(ids, rows.slice().sort((a,b) => b.createdAt.localeCompare(a.createdAt)).map(item => item.id));
  assert.ok(stats.maximumActive > 1 && stats.maximumActive <= 4);
  console.log(JSON.stringify({ synthetic: true, creators: creators.length, providerLatencyMs: latencyMs, sequentialMs: Math.round(sequentialMs), firstPreviewMs: Math.round(firstPreviewMs), coldCompleteMs: Math.round(coldCompleteMs), coldRequests, maximumConcurrentRequests: stats.maximumActive, warmMs: Math.round(warmMs), warmRequests, pagedImages: ids.length, duplicateOrMissingImages: false }, null, 2));
} finally {
  await service?.close(); const target = resolve(dataDir);
  assert.ok(target.startsWith(parent + sep) && target.split(sep).at(-1).startsWith('curate-benchmark-'));
  await rm(target, { recursive: true, force: true });
}
