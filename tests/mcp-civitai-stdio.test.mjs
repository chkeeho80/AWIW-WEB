import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { mkdtemp, mkdir, readFile, readdir, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createCivitaiService } from '../backend/civitai.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const reads = ['civitai_search', 'civitai_resolve', 'civitai_version_get', 'civitai_download_destinations_list', 'civitai_download_jobs_list', 'civitai_download_job_get'];
const writes = ['civitai_download_review', 'civitai_download_start', 'civitai_download_cancel'];
const otherFlags = ['--allow-workflow-write', '--allow-execution', '--allow-task-control', '--allow-runtime-control', '--allow-settings-write', '--allow-model-downloads'];
const privateValue = 'civitai-protocol-fixture-secret';
const bytes = Buffer.from('tiny Civitai verified download fixture');
const sha256 = createHash('sha256').update(bytes).digest('hex').toUpperCase();
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function until(read, accept) {
  let value;
  for (let attempt = 0; attempt < 300; attempt++) { value = await read(); if (accept(value)) return value; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.fail('The isolated Civitai job did not reach the expected state: ' + JSON.stringify(value));
}

// Run the actual catalog/download owner and HTTP adapter behind SDK stdio.
// Temporary storage, registered-folder fixtures and intercepted provider calls
// keep user settings/models, external Civitai and installed Comfy untouched.
async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-mcp-civitai-'))), dataDir = join(base, 'state'), destination = join(base, 'private-models');
  await mkdir(destination);
  const previousKey = process.env.CIVITAI_API_KEY; process.env.CIVITAI_API_KEY = '';
  let clock = Date.now(), streamController, streamCanceled = false;
  const source = { id: 'source-fixture', path: destination, name: 'Fixture folder', status: 'ready', civitaiAutoSync: false };
  const state = { source, sources: [source], scans: 0, hashes: 0, registrations: 0, calls: [], requests: [], events: [] };
  const behavior = { stalled: false, failPayload: false, providerStatus: 200, holdStartReply: false, failStartReply: false, poison: false, fileName: 'fixture.safetensors', fileHash: sha256 };
  const accepted = deferred(), disconnected = deferred();
  const rawVersion = () => ({ id: 11, modelId: 10, name: 'Fixture version', baseModel: 'SDXL 1.0', trainedWords: ['fixture trigger'],
    description: '<p>Fixture version description.</p>', apiKey: privateValue,
    files: [{ id: 12, name: behavior.fileName, type: 'Model', primary: true, sizeKB: bytes.length / 1024,
      metadata: { format: 'SafeTensor', fp: 'fp16' }, hashes: { SHA256: behavior.fileHash }, path: destination,
      downloadUrl: `https://files.example.r2.cloudflarestorage.com/model?token=${privateValue}` }],
    images: [{ id: 15, url: `https://image.civitai.com/fixture/image.png?token=${privateValue}`, nsfwLevel: 1, meta: { apiKey: privateValue } }] });
  const rawModel = () => ({ id: 10, name: 'Fixture model', type: 'LoRA', creator: { username: 'fixture-creator', apiKey: privateValue },
    tags: ['fixture-tag'], description: '<p>Fixture catalog description.</p>', modelVersions: [rawVersion()], apiKey: privateValue, path: destination });
  const library = { listSources: () => state.sources, listResourceModels: () => [], listModels: () => ({ items: [], total: 0 }), getModel: () => null,
    async scanSource() { state.scans++; }, async hashModel() { state.hashes++; },
    async addSource(path) { state.registrations++; const added = { ...source, id: 'registered-' + state.registrations, path }; state.sources.push(added); return added; } };
  const fetchImpl = async (url, options = {}) => {
    const value = String(url); state.calls.push({ url: value, headers: options.headers });
    if (behavior.providerStatus !== 200 && value.includes('/api/v1/')) return Response.json({ error: { message: privateValue, path: destination } }, { status: behavior.providerStatus });
    if (value.includes('/api/v1/model-versions/by-hash/')) return Response.json(rawVersion());
    if (value.endsWith('/api/v1/model-versions/11')) return Response.json(rawVersion());
    if (value.endsWith('/api/v1/models/10')) return Response.json(rawModel());
    if (value.includes('/api/v1/models?')) return Response.json({ items: [rawModel()], metadata: { nextCursor: 'next-fixture-page' } });
    if (value.includes('/api/download/models/11?')) {
      if (behavior.failPayload) throw new Error(`authorization: Bearer ${privateValue}; ${destination}`);
      if (behavior.stalled) {
        streamCanceled = false;
        return new Response(new ReadableStream({ start(controller) { streamController = controller; controller.enqueue(bytes.subarray(0, 4)); },
          cancel() { streamCanceled = true; streamController = undefined; } }), { headers: { 'Content-Length': String(bytes.length) } });
      }
      return new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } });
    }
    return Response.json({ error: privateValue }, { status: 404 });
  };
  const options = { dataDir, library, fetchImpl, downloadReviewClock: () => clock, onActivity: event => { state.events.push(event); } };
  let service = await createCivitaiService(options);
  await service.operations.saveContentRatings({ levels: ['PG'] }); await service.operations.saveSettings({ apiKey: privateValue });
  const db = new DatabaseSync(join(dataDir, 'civitai.sqlite3'));
  const poison = value => {
    if (Array.isArray(value)) return value.map(poison);
    if (!value || typeof value !== 'object') return value;
    return { ...Object.fromEntries(Object.entries(value).map(([key, item]) => [key, poison(item)])),
      apiKey: privateValue, path: destination, downloadUrl: `https://signed.example/model?token=${privateValue}`, raw: { privateValue }, error: privateValue };
  };
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), body = raw ? JSON.parse(raw) : undefined;
    state.requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, marker: req.headers['x-awiw-request'] });
    const controller = new AbortController(); res.once('close', () => { if (!res.writableEnded) { controller.abort(); disconnected.resolve(); } });
    const json = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
    try {
      const result = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body, signal: controller.signal });
      if (!result) return json({ error: privateValue }, 404);
      if (req.method === 'POST' && url.pathname === '/api/civitai/download') {
        if (behavior.holdStartReply) { behavior.holdStartReply = false; accepted.resolve(result.data); return; }
        if (behavior.failStartReply) { behavior.failStartReply = false; return json({ error: { message: privateValue, path: destination } }, 502); }
      }
      json(behavior.poison ? poison(result.data) : result.data, result.status ?? 200);
    } catch (error) { json({ error: { message: error.message, apiKey: privateValue, path: destination } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close(); db.close();
    if (previousKey === undefined) delete process.env.CIVITAI_API_KEY; else process.env.CIVITAI_API_KEY = previousKey;
    const child = relative(await realpath(tmpdir()), base); assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(base, { recursive: true, force: true });
  });
  return { base, destination, state, behavior, accepted, disconnected, db, url: `http://127.0.0.1:${server.address().port}`,
    get service() { return service; }, selection: { versionId: 11, fileId: 12, destinationId: source.id },
    advance: ms => { clock += ms; }, get streamCanceled() { return streamCanceled; },
    releaseDownload() { assert.ok(streamController); streamController.enqueue(bytes.subarray(4)); streamController.close(); streamController = undefined; },
    async reopen() { await service.close(); service = await createCivitaiService(options); },
  };
}

async function connect(t, url, flags = [], mode = 'legacy') {
  const client = new Client({ name: 'awiw-civitai-protocol-fixture', version: '1' }, { versionNegotiation: { mode } });
  const errors = []; client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, '--timeout-ms', '10000', ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => client.close()); await client.connect(transport);
  const call = (name, args = {}, options) => client.callTool({ name: 'awiw_' + name, arguments: args }, options);
  const data = async (name, args) => { const result = await call(name, args); assert.notEqual(result.isError, true, JSON.stringify(result)); return result.structuredContent.data; };
  return { client, call, data, errors, stderr: () => stderr };
}
function assertPublic(value) {
  assert.doesNotMatch(JSON.stringify(value), /civitai-protocol-fixture-secret|signed\.example|cloudflarestorage|private-models|"(?:path|routing|destination|downloadUrl|apiKey|images|raw|error|warning|payload|staging)":/);
}
const payloadCalls = f => f.state.calls.filter(call => call.url.includes('/api/download/models/'));

for (const flags of [[], otherFlags]) {
  test(`Civitai download permissions remain independent of ${flags.join(' ') || 'default reads'}`, { timeout: 20000 }, async t => {
    const f = await fixture(t), { client, call } = await connect(t, f.url, flags), tools = (await client.listTools()).tools, names = tools.map(tool => tool.name);
    assert.equal(tools.length, flags.length ? 98 : 81); assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0);
    for (const name of reads) assert.ok(names.includes('awiw_' + name));
    for (const [name, args] of [['civitai_download_review', f.selection], ['civitai_download_start', { reviewId: randomUUID() }], ['civitai_download_cancel', { jobId: 'job_' + randomUUID() }]]) {
      assert.equal(names.includes('awiw_' + name), false);
      await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /tool|found|available/i));
    }
    assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0); assert.deepEqual(await readdir(f.destination), []); assert.equal(f.service.jobs().length, 0);
  });
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`Civitai catalog and reviewed download share the actual owner through ${era} SDK stdio`, { timeout: 30000 }, async t => {
    const f = await fixture(t), { client, call, data, errors, stderr } = await connect(t, f.url, ['--allow-civitai-downloads'], mode);
    assert.equal(client.getProtocolEra(), era);
    const tools = (await client.listTools()).tools, names = tools.map(tool => tool.name); assert.equal(tools.length, 84);
    for (const name of writes) { const tool = tools.find(tool => tool.name === 'awiw_' + name); assert.ok(tool); assert.equal(tool.inputSchema.additionalProperties, false); assert.equal(tool.annotations.readOnlyHint, false); }
    for (const name of ['workflow_submit', 'saved_workflow_save', 'task_control', 'runtime_start', 'settings_civitai_update', 'model_hub_download_start']) assert.equal(names.includes('awiw_' + name), false);
    assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0);
    const search = await data('civitai_search', { q: 'fixture', limit: 1 }); assert.equal(search.items[0].id, 10); assert.equal(search.items[0].versions[0].id, 11); assert.equal(search.limit, 1); assertPublic(search);
    const resolved = await data('civitai_resolve', { identity: 'version:11' }); assert.equal(resolved.versionId, 11); assert.equal(resolved.versions[0].modelId, 10); assert.equal(resolved.versionCount, 1); assertPublic(resolved);
    const beforeCached = f.state.calls.length;
    const detail = await data('civitai_version_get', { versionId: 11, cached: true, fileLimit: 1 });
    assert.equal(detail.version.id, 11); assert.equal(detail.fileCount, 1); assert.equal(detail.version.files[0].id, 12); assert.equal(detail.version.files[0].sha256.toUpperCase(), sha256); assertPublic(detail);
    assert.equal(f.state.calls.length, beforeCached, 'explicit cached version reads do not contact Civitai');
    const destinations = await data('civitai_download_destinations_list', { limit: 1 }); assert.equal(destinations.total, 2); assert.equal(destinations.items[0].id, 'automatic'); assert.equal(destinations.hasMore, true); assertPublic(destinations);
    const source = await data('civitai_download_destinations_list', { offset: 1, limit: 1 }); assert.equal(source.items[0].id, 'source-fixture'); assertPublic(source);
    assert.equal(payloadCalls(f).length, 0); assert.equal(f.state.scans, 0); assert.equal(f.state.hashes, 0); assert.equal(f.state.registrations, 0); assert.deepEqual(await readdir(f.destination), []);
    f.behavior.poison = true;
    const review = await data('civitai_download_review', f.selection);
    assert.ok(review.reviewId); assert.equal(review.privatePaths, true); assert.equal(review.requiresReview, true); assert.equal(review.versionId, 11); assert.equal(review.fileId, 12);
    assert.equal(review.sha256.toUpperCase(), sha256); assert.equal(review.sizeBytes, bytes.length); assert.equal(review.destination, join(f.destination, 'fixture.safetensors'));
    assert.match(review.sourceUrl, /^https:\/\/civitai\.com\/models\/10\?modelVersionId=11$/); assert.doesNotMatch(JSON.stringify(review), /civitai-protocol-fixture-secret|signed\.example|"apiKey"|"downloadUrl"|"raw"/);
    assert.equal(payloadCalls(f).length, 0); assert.equal(f.state.scans, 0); assert.deepEqual(await readdir(f.destination), []);
    const started = await data('civitai_download_start', { reviewId: review.reviewId }); assert.equal(started.job.reviewId, review.reviewId); assertPublic(started);
    const complete = await until(() => data('civitai_download_job_get', { jobId: started.job.id }), result => ['complete', 'failed'].includes(result.job.status));
    assert.equal(complete.job.status, 'complete'); assert.equal(complete.job.committed, true); assert.equal(complete.job.completedBytes, bytes.length); assert.equal(complete.job.totalBytes, bytes.length); assertPublic(complete);
    assert.deepEqual(await readFile(review.destination), bytes); assert.deepEqual(await readdir(f.destination), ['fixture.safetensors']); assert.equal(payloadCalls(f).length, 1); assert.equal(f.state.scans, 1); assert.equal(f.state.registrations, 0);
    const jobs = await data('civitai_download_jobs_list', { reviewId: review.reviewId, status: 'complete', limit: 1 }); assert.equal(jobs.total, 1); assert.equal(jobs.items[0].id, started.job.id); assertPublic(jobs);
    assert.equal((await data('civitai_download_jobs_list', { status: 'failed' })).total, 0);
    await f.reopen();
    const replay = await data('civitai_download_start', { reviewId: review.reviewId }); assert.equal(replay.job.id, started.job.id); assert.equal(payloadCalls(f).length, 1);
    const canceled = await data('civitai_download_cancel', { jobId: started.job.id }); assert.equal(canceled.job.status, 'complete'); assertPublic(canceled);
    const missing = await call('civitai_download_job_get', { jobId: 'job_' + randomUUID() }); assert.equal(missing.isError, true); assert.equal(missing.structuredContent.error.status, 404);
    assert.ok(f.state.requests.every(request => request.marker === '1' && request.query.view === 'summary'));
    assert.equal(f.state.requests.some(request => /\/retry|\/settings|\/media\//.test(request.path)), false);
    assert.deepEqual(errors, []); assert.equal(stderr(), '');
  });
}

test('Civitai default summaries apply browsing preferences and discard hostile HTTP fields', { timeout: 20000 }, async t => {
  const f = await fixture(t), { data } = await connect(t, f.url); f.behavior.poison = true;
  const browse = await data('civitai_search'); assert.equal(browse.items[0].id, 10); assert.equal(browse.limit, 20); assertPublic(browse);
  const exact = await data('civitai_search', { q: 'version:11' }); assert.equal(exact.items[0].id, 10); assert.equal(exact.items[0].versions[0].id, 11); assertPublic(exact);
  assertPublic(await data('civitai_search', { q: 'q'.repeat(1024), tag: 't'.repeat(200) }));
  for (const [name, args] of [['civitai_search', { q: 'fixture' }], ['civitai_resolve', { identity: 'model:10' }],
    ['civitai_version_get', { versionId: 11 }], ['civitai_download_destinations_list', {}], ['civitai_download_jobs_list', {}]]) assertPublic(await data(name, args));
  assert.ok(f.state.calls.some(call => /nsfw=false/.test(call.url)), 'configured PG browsing rules are supplied by the shared catalog owner');
  assert.equal(payloadCalls(f).length, 0); assert.equal(f.state.scans, 0); assert.equal(f.state.hashes, 0); assert.equal(f.state.registrations, 0); assert.deepEqual(await readdir(f.destination), []);
});

test('Civitai catalog tools require configured browsing levels before contacting a provider', { timeout: 20000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  f.db.prepare("DELETE FROM settings WHERE key='contentRatings'").run(); await f.reopen();
  for (const [name, args] of [['civitai_search', {}], ['civitai_resolve', { identity: 'version:11' }], ['civitai_version_get', { versionId: 11 }]]) {
    const result = await call(name, args); assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, 428);
    assert.match(JSON.stringify(result), /browsing levels|content ratings/i); assert.doesNotMatch(JSON.stringify(result), /civitai-protocol-fixture-secret|private-models/);
  }
  assert.equal(f.state.calls.length, 0); assert.equal((await data('civitai_download_destinations_list')).total, 2);
  assert.equal(f.state.scans, 0); assert.equal(f.state.hashes, 0); assert.deepEqual(await readdir(f.destination), []);
});

test('Civitai tool schemas reject arbitrary URL, destination, credential, policy and retry inputs before HTTP', { timeout: 20000 }, async t => {
  const f = await fixture(t), { client, call } = await connect(t, f.url, [...otherFlags, '--allow-civitai-downloads']); assert.equal((await client.listTools()).tools.length, 101);
  for (const [name, args] of [
    ['civitai_search', { q: 'fixture', nsfw: true }], ['civitai_search', { q: 'fixture', apiKey: privateValue }], ['civitai_search', { q: 'fixture', limit: 51 }],
    ['civitai_search', { sort: 'anything' }], ['civitai_search', { period: 'anything' }], ['civitai_resolve', { identity: 'version:11', scope: 'raw' }],
    ['civitai_version_get', { versionId: 0 }], ['civitai_version_get', { versionId: 11, fileOffset: -1 }], ['civitai_version_get', { versionId: 11, fileLimit: 101 }],
    ['civitai_download_destinations_list', { path: f.destination }], ['civitai_download_jobs_list', { limit: 101 }], ['civitai_download_jobs_list', { status: 'all' }],
    ['civitai_download_review', { versionId: 11, fileId: 12, destination: f.destination }], ['civitai_download_review', { versionId: 11, fileId: 12, sourceId: 'source-fixture' }],
    ['civitai_download_review', { versionId: 11, fileId: 12, expectedDestination: f.destination }], ['civitai_download_review', { versionId: 11, fileId: 12, url: 'https://example.com/file' }],
    ['civitai_download_review', { versionId: 11, fileId: 12, sha256 }], ['civitai_download_start', { reviewId: randomUUID(), versionId: 11, fileId: 12 }],
    ['civitai_download_cancel', { jobId: 'job_' + randomUUID(), retry: true }],
  ]) {
    const before = f.state.requests.length;
    await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /invalid|argument|schema|validation/i));
    assert.equal(f.state.requests.length, before, 'invalid arguments never reach the Civitai HTTP owner');
  }
  assert.equal(f.state.calls.length, 0); assert.equal(f.service.jobs().length, 0); assert.deepEqual(await readdir(f.destination), []);
});

test('Civitai exact file and fresh reviewed identities block invalid or changed downloads', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-civitai-downloads']);
  const absent = await call('civitai_download_review', { ...f.selection, fileId: 99 }); assert.equal(absent.isError, true); assert.equal(absent.structuredContent.error.status, 404);
  const invalid = await call('civitai_download_start', { reviewId: randomUUID() }); assert.equal(invalid.isError, true); assert.equal(invalid.structuredContent.error.status, 409);
  const changed = await data('civitai_download_review', f.selection); f.behavior.fileHash = 'A'.repeat(64);
  const stale = await call('civitai_download_start', { reviewId: changed.reviewId }); assert.equal(stale.isError, true); assert.equal(stale.structuredContent.error.status, 409);
  assert.equal((await data('civitai_download_jobs_list')).total, 0); assert.equal(payloadCalls(f).length, 0); assert.deepEqual(await readdir(f.destination), []);
  assert.doesNotMatch(JSON.stringify([absent, invalid, stale]), /civitai-protocol-fixture-secret|private-models/);
});

test('expired Civitai reviews and removed destination sources remain nonmutating', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-civitai-downloads']);
  const review = await data('civitai_download_review', f.selection); f.advance(10 * 60 * 1000 + 1);
  const expired = await call('civitai_download_start', { reviewId: review.reviewId }); assert.equal(expired.isError, true); assert.equal(expired.structuredContent.error.status, 409);
  const fresh = await data('civitai_download_review', f.selection); f.state.sources = [];
  const missingSource = await call('civitai_download_start', { reviewId: fresh.reviewId }); assert.equal(missingSource.isError, true); assert.ok([400, 404, 409].includes(missingSource.structuredContent.error.status));
  assert.equal((await data('civitai_download_jobs_list')).total, 0); assert.equal(payloadCalls(f).length, 0); assert.deepEqual(await readdir(f.destination), []);
  assert.equal(f.state.scans, 0); assert.equal(f.state.registrations, 0); assert.doesNotMatch(JSON.stringify([expired, missingSource]), /civitai-protocol-fixture-secret|private-models/);
});

test('Civitai download tools never reveal or cancel synchronization jobs', { timeout: 20000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-civitai-downloads']);
  const id = 'job_' + randomUUID(), sync = { id, kind: 'sync', status: 'running', title: 'Unrelated synchronization', payload: { ids: ['asset'] }, error: privateValue, destination: f.destination };
  f.db.prepare('INSERT INTO jobs VALUES(?,?)').run(id, JSON.stringify(sync));
  assert.equal((await data('civitai_download_jobs_list')).total, 0);
  for (const name of ['civitai_download_job_get', 'civitai_download_cancel']) { const result = await call(name, { jobId: id }); assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, 404); assert.doesNotMatch(JSON.stringify(result), new RegExp(privateValue)); }
  assert.equal(JSON.parse(f.db.prepare('SELECT data FROM jobs WHERE id=?').get(id).data).status, 'running'); assert.equal(f.state.calls.length, 0);
  f.db.prepare('DELETE FROM jobs WHERE id=?').run(id);
});

test('Civitai exact download cancellation drains its stalled payload and removes its isolated partial', { timeout: 25000 }, async t => {
  const f = await fixture(t), { data } = await connect(t, f.url, ['--allow-civitai-downloads']); f.behavior.stalled = true;
  const review = await data('civitai_download_review', f.selection), started = await data('civitai_download_start', { reviewId: review.reviewId });
  await until(() => data('civitai_download_job_get', { jobId: started.job.id }), result => result.job.completedBytes === 4);
  await data('civitai_download_cancel', { jobId: started.job.id });
  const canceled = await until(() => data('civitai_download_job_get', { jobId: started.job.id }), result => result.job.status === 'cancelled');
  assert.equal(canceled.job.committed, false); assertPublic(canceled); assert.equal(f.streamCanceled, true); assert.deepEqual(await readdir(f.destination), []); assert.equal(f.state.scans, 0);
  assert.equal((await data('civitai_download_jobs_list', { reviewId: review.reviewId, status: 'cancelled' })).total, 1); assert.equal(payloadCalls(f).length, 1);
});

test('canceling a Civitai MCP wait preserves accepted work and review-ID recovery never starts another payload', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-civitai-downloads']); f.behavior.stalled = true;
  const review = await data('civitai_download_review', f.selection); f.behavior.holdStartReply = true;
  const controller = new AbortController(), pending = call('civitai_download_start', { reviewId: review.reviewId }, { signal: controller.signal });
  const rejected = assert.rejects(pending, /cancel|abort|stop waiting/i);
  const accepted = await f.accepted.promise; controller.abort('stop waiting'); await rejected; await f.disconnected.promise;
  const recovered = await data('civitai_download_jobs_list', { reviewId: review.reviewId }); assert.equal(recovered.total, 1); assert.equal(recovered.items[0].id, accepted.job.id);
  const replay = await data('civitai_download_start', { reviewId: review.reviewId }); assert.equal(replay.job.id, accepted.job.id);
  await until(() => data('civitai_download_job_get', { jobId: accepted.job.id }), result => result.job.completedBytes === 4);
  assert.equal(f.streamCanceled, false); assert.equal(payloadCalls(f).length, 1); assert.equal(f.state.requests.some(request => request.path.endsWith('/cancel')), false);
  f.releaseDownload(); const complete = await until(() => data('civitai_download_job_get', { jobId: accepted.job.id }), result => result.job.status === 'complete'); assertPublic(complete);
  assert.deepEqual(await readFile(review.destination), bytes); assert.equal(f.state.scans, 1);
});

test('Civitai provider errors and uncertain starts are redacted and never trigger an automatic retry', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-civitai-downloads']); f.behavior.providerStatus = 403;
  const denied = await call('civitai_search', { q: 'fixture' }); assert.equal(denied.isError, true); assert.doesNotMatch(JSON.stringify(denied), /civitai-protocol-fixture-secret|private-models/);
  f.behavior.providerStatus = 200; f.behavior.failPayload = true;
  const review = await data('civitai_download_review', f.selection); f.behavior.failStartReply = true;
  const lost = await call('civitai_download_start', { reviewId: review.reviewId }); assert.equal(lost.isError, true); assert.equal(lost.structuredContent.error.status, 502);
  assert.doesNotMatch(JSON.stringify(lost), /civitai-protocol-fixture-secret|private-models/); assert.match(JSON.stringify(lost), /reviewId|review ID|civitai_download_jobs_list/i);
  const failed = await until(() => data('civitai_download_jobs_list', { reviewId: review.reviewId }), result => result.items[0]?.status === 'failed'); assert.equal(failed.total, 1); assert.equal(failed.items[0].hasError, true); assertPublic(failed);
  const replay = await data('civitai_download_start', { reviewId: review.reviewId }); assert.equal(replay.job.id, failed.items[0].id); assert.equal(payloadCalls(f).length, 1);
  assert.deepEqual(await readdir(f.destination), []); assert.equal(f.state.scans, 0);
});
