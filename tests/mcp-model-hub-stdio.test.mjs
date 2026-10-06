import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createComfyModelHub } from '../backend/comfy-model-hub.mjs';
import { tinyHubCatalog, hubFixtureRevision } from './fixtures/model-hub.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const readNames = ['model_hub_list', 'model_hub_bundle_get', 'model_hub_jobs_list', 'model_hub_job_get'];
const writeNames = ['model_hub_download_review', 'model_hub_download_start', 'model_hub_download_cancel'];
const otherFlags = ['--allow-workflow-write', '--allow-execution', '--allow-task-control', '--allow-runtime-control', '--allow-settings-write'];
const privateValue = 'model-hub-fixture-secret';
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const pause = () => new Promise(resolve => setTimeout(resolve, 10));
async function until(read, accept) {
  let result;
  for (let attempt = 0; attempt < 300; attempt++) { result = await read(); if (accept(result)) return result; await pause(); }
  assert.fail('Isolated Model Hub job did not reach the expected state: ' + JSON.stringify(result));
}

// The real owner and HTTP adapter run with temporary stores and tiny pinned
// catalog files. Provider requests are intercepted; no installed Comfy process,
// user model, application setting or external network is involved.
async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-mcp-model-hub-')));
  const root = join(base, 'ComfyUI'), otherRoot = join(base, 'OtherComfyUI'), dataDir = join(base, 'state');
  const declarations = ['diffusion_models', 'text_encoders'].map(role =>
    `folder_names_and_paths["${role}"] = ([os.path.join(models_dir, "${role}")], supported_pt_extensions)`).join('\n');
  for (const folder of [root, otherRoot]) {
    await mkdir(join(folder, 'models'), { recursive: true });
    await writeFile(join(folder, 'main.py'), '# never executed\n');
    await writeFile(join(folder, 'folder_paths.py'), declarations);
  }
  const { catalog, payloads } = tinyHubCatalog();
  const second = structuredClone(catalog.bundles[0]); second.id = 'another'; second.name = 'Another bundle'; second.family = 'Another family';
  catalog.bundles.push(second);
  const context = { environment: { id: 'fixture', name: 'Isolated Comfy', root, url: 'http://127.0.0.1:8188/' }, launchConfig: {} };
  const otherContext = { environment: { ...context.environment, id: 'other', name: 'Other isolated Comfy', root: otherRoot }, launchConfig: {} };
  const calls = [], requests = [], published = [], verified = [], events = [];
  const accepted = deferred(), disconnected = deferred(), behavior = { holdStartReply: false, failStartReply: false, gated: false, stalled: false, failDownload: false };
  let clock = Date.now(), streamController, streamFile, streamCanceled = false;
  const fetchImpl = async (url, options = {}) => {
    const value = String(url); calls.push({ url: value, method: options.method ?? 'GET' });
    if (value.includes('/api/models/')) {
      if (behavior.gated) return new Response(JSON.stringify({ error: `authorization: Bearer ${privateValue}` }), { status: 403 });
      return new Response(JSON.stringify({ id: 'Comfy-Org/fixture', sha: hubFixtureRevision, gated: false,
        siblings: [...payloads].map(([rfilename, bytes]) => ({ rfilename, lfs: { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') } })) }),
      { headers: { 'Content-Type': 'application/json' } });
    }
    const file = decodeURI(value.split('/resolve/' + hubFixtureRevision + '/')[1] ?? ''), bytes = payloads.get(file);
    assert.ok(bytes, 'only the selected official pinned fixture file can be downloaded');
    if (behavior.failDownload) throw new Error(`authorization: Bearer ${privateValue}; ${join(root, 'private-provider-path')}`);
    if (behavior.stalled) {
      streamFile = bytes; streamCanceled = false;
      return new Response(new ReadableStream({ start(controller) { streamController = controller; controller.enqueue(bytes.subarray(0, 2)); },
        cancel() { streamCanceled = true; streamController = undefined; } }), { headers: { 'Content-Length': String(bytes.length) } });
    }
    return new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } });
  };
  const makeService = () => createComfyModelHub({ dataDir, catalog, fetchImpl, clock: () => clock,
    getEnvironment: async id => { if (id === 'fixture') return context; if (id === 'other') return otherContext; throw Object.assign(new Error(privateValue), { statusCode: 404 }); },
    getLocalModels: async () => [], onVerified: value => { verified.push(value); },
    onFilesPublished: value => { published.push(value); }, onActivity: value => { events.push(value); } });
  let service = await makeService();
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), body = raw ? JSON.parse(raw) : undefined;
    requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, marker: req.headers['x-awiw-request'] });
    const controller = new AbortController();
    res.once('close', () => { if (!res.writableEnded) { controller.abort(); disconnected.resolve(); } });
    const json = (data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    try {
      const result = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body, signal: controller.signal });
      if (!result) return json({ error: privateValue }, 404);
      if (req.method === 'POST' && url.pathname.endsWith('/downloads')) {
        if (behavior.holdStartReply) { behavior.holdStartReply = false; accepted.resolve(result.data); return; }
        if (behavior.failStartReply) { behavior.failStartReply = false; return json({ error: { message: privateValue, path: root } }, 502); }
      }
      json(result.data, result.status ?? 200);
    } catch (error) { json({ error: { message: error.message, credentials: privateValue, path: root } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close();
    const child = relative(await realpath(tmpdir()), base); assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(base, { recursive: true, force: true });
  });
  return { root, otherRoot, context, calls, requests, published, verified, events, behavior, accepted, disconnected, payloads,
    url: `http://127.0.0.1:${server.address().port}`, get service() { return service; },
    selection: { environmentId: 'fixture', bundleId: 'fixture', files: [{ componentId: 'model', variantId: 'default' }] },
    advance: ms => { clock += ms; }, get streamCanceled() { return streamCanceled; },
    releaseDownload() { assert.ok(streamController); streamController.enqueue(streamFile.subarray(2)); streamController.close(); streamController = undefined; },
    async reopen() { await service.close(); service = await makeService(); },
  };
}

async function connect(t, url, flags = [], mode = 'legacy') {
  const client = new Client({ name: 'awiw-model-hub-protocol-fixture', version: '1' }, { versionNegotiation: { mode } });
  const errors = []; client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, '--timeout-ms', '10000', ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => client.close()); await client.connect(transport);
  const call = (name, args = {}, options) => client.callTool({ name: 'awiw_' + name, arguments: args }, options);
  const data = async (name, args) => { const result = await call(name, args); assert.notEqual(result.isError, true, JSON.stringify(result)); return result.structuredContent.data; };
  return { client, call, data, errors, stderr: () => stderr };
}

function assertPublic(value) {
  assert.doesNotMatch(JSON.stringify(value), /model-hub-fixture-secret|private-provider-path|ComfyUI|OtherComfyUI|"(?:root|path|destination|installedPaths|verifiedPaths|matches|error|warning|downloadUrl|request|contextFingerprint|staging)"/);
}
function transfers(f) { return f.calls.filter(call => call.url.includes('/resolve/')); }
function metadata(f) { return f.calls.filter(call => call.url.includes('/api/models/')); }

for (const flags of [[], otherFlags]) {
  test(`model downloads remain absent without their independent scope: ${flags.join(' ') || 'default'}`, { timeout: 20000 }, async t => {
    const f = await fixture(t), { client, call, data } = await connect(t, f.url, flags);
    const tools = (await client.listTools()).tools, names = tools.map(tool => tool.name);
    assert.equal(tools.length, flags.length ? 95 : 81); assert.equal(f.requests.length, 0); assert.equal(f.calls.length, 0);
    for (const name of readNames) assert.ok(names.includes('awiw_' + name));
    for (const [name, args] of [['model_hub_download_review', f.selection],
      ['model_hub_download_start', { environmentId: 'fixture', reviewId: 'not-granted' }],
      ['model_hub_download_cancel', { environmentId: 'fixture', jobId: 'job_' + '1'.repeat(36) }]]) {
      assert.equal(names.includes('awiw_' + name), false);
      await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /tool|found|available/i));
    }
    assert.equal(f.requests.length, 0, 'other scopes cannot send model-download requests');
    assert.equal((await data('model_hub_jobs_list', { environmentId: 'fixture' })).total, 0);
    assert.equal(f.calls.length, 0); assert.deepEqual(await readdir(join(f.root, 'models')), []);
  });
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`model hub reads, reviews and verifies one tiny download through ${era} stdio SDK`, { timeout: 30000 }, async t => {
    const f = await fixture(t), { client, call, data, errors, stderr } = await connect(t, f.url, ['--allow-model-downloads'], mode);
    assert.equal(client.getProtocolEra(), era);
    const tools = (await client.listTools()).tools, names = tools.map(tool => tool.name);
    assert.equal(tools.length, 84); assert.equal(f.requests.length, 0); assert.equal(f.calls.length, 0);
    for (const name of writeNames) { const tool = tools.find(tool => tool.name === 'awiw_' + name); assert.ok(tool); assert.equal(tool.inputSchema.additionalProperties, false); assert.equal(tool.annotations.readOnlyHint, false); }
    for (const name of ['workflow_submit', 'saved_workflow_save', 'task_control', 'runtime_start', 'settings_downloads_update']) assert.equal(names.includes('awiw_' + name), false);
    const page = await data('model_hub_list', { environmentId: 'fixture', family: 'Fixture', q: 'fixture', limit: 1 });
    assert.equal(page.total, 1); assert.equal(page.items[0].id, 'fixture'); assert.equal(page.items[0].availabilityStatus, 'missing'); assert.equal(page.limit, 1); assertPublic(page);
    const bundle = (await data('model_hub_bundle_get', { environmentId: 'fixture', bundleId: 'fixture' })).bundle;
    assert.equal(bundle.components[0].variants[0].status, 'missing'); assert.equal(bundle.components[0].variants[0].remoteStatus, 'unchecked');
    assert.equal(bundle.components[0].variants[0].evidence.filenamePresent, false); assertPublic(bundle);
    await mkdir(join(f.root, 'models', 'text_encoders')); await writeFile(join(f.root, 'models', 'text_encoders', 'fixture-encoder.safetensors'), f.payloads.get('text_encoders/fixture-encoder.safetensors'));
    const present = (await data('model_hub_bundle_get', { environmentId: 'fixture', bundleId: 'fixture' })).bundle.components[1].variants[0];
    assert.equal(present.status, 'present'); assert.equal(present.evidence.filenamePresent, true); assert.equal(present.evidence.verifiedConfigured, false);
    assert.equal(f.calls.length, 0, 'default reads do not request official metadata or payloads');
    assert.equal(f.verified.length, 0, 'filename presence does not hash or certify local files');
    assert.deepEqual(await readdir(join(f.root, 'models')), ['text_encoders']);
    const review = await data('model_hub_download_review', f.selection);
    assert.ok(review.reviewId); assert.equal(review.privatePaths, true); assert.equal(review.requiresReview, true);
    assert.equal(review.downloadSize, f.payloads.get('diffusion_models/fixture.safetensors').length);
    assert.equal(review.files[0].destination, join(f.root, 'models', 'diffusion_models', 'fixture.safetensors'));
    assert.equal(review.files[0].revision, hubFixtureRevision); assert.match(review.files[0].sha256, /^[a-f0-9]{64}$/);
    assert.equal(metadata(f).length, 1); assert.equal(transfers(f).length, 0); assert.deepEqual(await readdir(join(f.root, 'models')), ['text_encoders']);
    const start = await data('model_hub_download_start', { environmentId: 'fixture', reviewId: review.reviewId });
    assert.equal(start.job.reviewId, review.reviewId); assertPublic(start);
    const complete = await until(() => data('model_hub_job_get', { environmentId: 'fixture', jobId: start.job.id }), result => ['complete', 'failed'].includes(result.job.status));
    assert.equal(complete.job.status, 'complete'); assert.equal(complete.job.completedBytes, review.downloadSize); assert.equal(complete.job.totalBytes, review.downloadSize); assert.equal(complete.job.hasError, false); assertPublic(complete);
    assert.deepEqual(await readFile(review.files[0].destination), f.payloads.get('diffusion_models/fixture.safetensors')); assert.equal(transfers(f).length, 1); assert.equal(f.published.length, 1);
    const jobs = await data('model_hub_jobs_list', { environmentId: 'fixture', reviewId: review.reviewId, status: 'complete', limit: 1 });
    assert.equal(jobs.total, 1); assert.equal(jobs.items[0].id, start.job.id); assert.equal(jobs.offset, 0); assert.equal(jobs.hasMore, false); assertPublic(jobs);
    assert.equal((await data('model_hub_jobs_list', { environmentId: 'other', reviewId: review.reviewId })).total, 0);
    assert.equal((await data('model_hub_jobs_list', { environmentId: 'fixture', status: 'failed' })).total, 0);
    await f.reopen();
    const replay = await data('model_hub_download_start', { environmentId: 'fixture', reviewId: review.reviewId });
    assert.equal(replay.job.id, start.job.id); assert.equal(replay.job.reviewId, review.reviewId); assert.equal(transfers(f).length, 1, 'an accepted review is recoverable without another payload after owner reopen');
    const verified = (await data('model_hub_bundle_get', { environmentId: 'fixture', bundleId: 'fixture' })).bundle.components[0].variants[0];
    assert.equal(verified.status, 'verified'); assert.equal(verified.evidence.verifiedConfigured, true); assertPublic(verified);
    const finishedCancel = await data('model_hub_download_cancel', { environmentId: 'fixture', jobId: start.job.id }); assert.equal(finishedCancel.job.status, 'complete');
    const foreign = await call('model_hub_job_get', { environmentId: 'other', jobId: start.job.id }); assert.equal(foreign.isError, true); assert.equal(foreign.structuredContent.error.status, 404);
    assert.ok(f.requests.every(request => request.marker === '1' && request.query.view === 'summary' && request.query.environmentId));
    const mutations = f.requests.filter(request => request.method === 'POST');
    assert.ok(mutations.every(request => !Object.hasOwn(request.body, 'environmentId')), 'the fixed environment query supplies owner identity');
    assert.deepEqual(mutations[0].body, { bundleId: 'fixture', files: f.selection.files });
    assert.equal(f.requests.some(request => /inventory\/check|\/retry/.test(request.path)), false);
    assert.deepEqual(errors, []); assert.equal(stderr(), '');
  });
}

test('model hub strict tool arguments reject path, URL, credential, hash and retry injection before HTTP', { timeout: 20000 }, async t => {
  const f = await fixture(t), { client, call } = await connect(t, f.url, [...otherFlags, '--allow-model-downloads']);
  assert.equal((await client.listTools()).tools.length, 98);
  for (const [name, input] of [
    ['model_hub_list', {}], ['model_hub_list', { environmentId: 'fixture', path: f.root }], ['model_hub_list', { environmentId: 'fixture', offset: -1 }],
    ['model_hub_jobs_list', { environmentId: 'fixture', limit: 101 }], ['model_hub_jobs_list', { environmentId: 'fixture', status: 'any' }],
    ['model_hub_bundle_get', { environmentId: 'fixture', bundleId: 'fixture', url: 'https://example.com' }],
    ['model_hub_download_review', { ...f.selection, files: [] }], ['model_hub_download_review', { ...f.selection, files: Array(17).fill(f.selection.files[0]) }],
    ['model_hub_download_review', { ...f.selection, folderPath: f.root }], ['model_hub_download_review', { ...f.selection, token: privateValue }],
    ['model_hub_download_review', { ...f.selection, files: [{ componentId: 'model', variantId: 'default', destination: f.root }] }],
    ['model_hub_download_review', { ...f.selection, files: [{ componentId: 'model', variantId: 'default', sha256: 'a'.repeat(64) }] }],
    ['model_hub_download_start', { environmentId: 'fixture', reviewId: 'review', overwrite: true }],
    ['model_hub_download_cancel', { environmentId: 'fixture', jobId: 'job_' + '1'.repeat(36), retry: true }],
  ]) {
    const before = f.requests.length;
    await call(name, input).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /invalid|argument|schema|validation/i));
    assert.equal(f.requests.length, before, 'invalid tool arguments never reach an owner');
  }
  assert.equal(f.calls.length, 0); assert.deepEqual(await readdir(join(f.root, 'models')), []);
});

test('wrong environment, invalid, expired and changed reviews cannot start a download or create its destination', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-model-downloads']);
  const review = await data('model_hub_download_review', f.selection);
  for (const input of [{ environmentId: 'other', reviewId: review.reviewId }, { environmentId: 'fixture', reviewId: '11111111-1111-4111-8111-111111111111' }]) {
    const result = await call('model_hub_download_start', input); assert.equal(result.isError, true); assert.ok([400, 404, 409].includes(result.structuredContent.error.status));
  }
  f.advance(10 * 60 * 1000 + 1);
  const expired = await call('model_hub_download_start', { environmentId: 'fixture', reviewId: review.reviewId }); assert.equal(expired.isError, true); assert.equal(expired.structuredContent.error.status, 409);
  const fresh = await data('model_hub_download_review', f.selection); f.context.launchConfig.modelsDirectory = join(f.root, 'changed-models');
  const stale = await call('model_hub_download_start', { environmentId: 'fixture', reviewId: fresh.reviewId }); assert.equal(stale.isError, true); assert.equal(stale.structuredContent.error.status, 409);
  assert.equal((await data('model_hub_jobs_list', { environmentId: 'fixture' })).total, 0); assert.equal(transfers(f).length, 0); assert.equal(f.published.length, 0);
  assert.deepEqual(await readdir(join(f.root, 'models')), []); assert.deepEqual((await readdir(f.root)).sort(), ['folder_paths.py', 'main.py', 'models']);
  assert.doesNotMatch(JSON.stringify([expired, stale]), new RegExp(privateValue));
});

test('model download cancel is scoped to the exact environment and removes only its isolated partial', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-model-downloads']); f.behavior.stalled = true;
  const review = await data('model_hub_download_review', f.selection), started = await data('model_hub_download_start', { environmentId: 'fixture', reviewId: review.reviewId });
  const input = { environmentId: 'fixture', jobId: started.job.id };
  await until(() => data('model_hub_job_get', input), result => result.job.completedBytes === 2);
  const foreign = await call('model_hub_download_cancel', { ...input, environmentId: 'other' }); assert.equal(foreign.isError, true); assert.equal(foreign.structuredContent.error.status, 404);
  assert.equal((await data('model_hub_job_get', input)).job.status, 'running'); assert.equal(f.streamCanceled, false);
  await data('model_hub_download_cancel', input);
  const canceled = await until(() => data('model_hub_job_get', input), result => result.job.status === 'canceled'); assertPublic(canceled);
  assert.equal(f.streamCanceled, true); assert.deepEqual(await readdir(join(f.root, 'models', 'diffusion_models')), []); assert.equal(f.published.length, 0);
  assert.equal((await data('model_hub_jobs_list', { environmentId: 'fixture', status: 'canceled', reviewId: review.reviewId })).total, 1);
  assert.equal(transfers(f).length, 1); assert.equal(f.requests.some(request => request.path.endsWith('/retry')), false);
});

test('canceling an MCP wait preserves an accepted download and its review ID recovers the same job', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-model-downloads']); f.behavior.stalled = true;
  const review = await data('model_hub_download_review', f.selection); f.behavior.holdStartReply = true;
  const controller = new AbortController(), pending = call('model_hub_download_start', { environmentId: 'fixture', reviewId: review.reviewId }, { signal: controller.signal });
  const rejected = assert.rejects(pending, /cancel|abort|stop waiting/i);
  const accepted = await f.accepted.promise; controller.abort('stop waiting'); await rejected; await f.disconnected.promise;
  const recovered = await data('model_hub_jobs_list', { environmentId: 'fixture', reviewId: review.reviewId });
  assert.equal(recovered.total, 1); assert.equal(recovered.items[0].id, accepted.job.id);
  const replay = await data('model_hub_download_start', { environmentId: 'fixture', reviewId: review.reviewId }); assert.equal(replay.job.id, accepted.job.id);
  await until(() => data('model_hub_job_get', { environmentId: 'fixture', jobId: accepted.job.id }), result => result.job.completedBytes === 2);
  assert.equal(f.streamCanceled, false, 'transport cancellation does not cancel accepted model work');
  assert.equal(f.requests.some(request => request.path.endsWith('/cancel')), false); assert.equal(transfers(f).length, 1);
  f.releaseDownload();
  const complete = await until(() => data('model_hub_job_get', { environmentId: 'fixture', jobId: accepted.job.id }), result => result.job.status === 'complete');
  assert.equal(complete.job.reviewId, review.reviewId); assertPublic(complete); assert.deepEqual(await readFile(review.files[0].destination), f.payloads.get('diffusion_models/fixture.safetensors'));
});

test('provider and lost-reply errors are redacted while recovery uses persisted review IDs', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-model-downloads']); f.behavior.gated = true;
  const gated = await call('model_hub_download_review', f.selection); assert.equal(gated.isError, true); assert.equal(gated.structuredContent.error.status, 403);
  assert.doesNotMatch(JSON.stringify(gated), new RegExp(privateValue)); assert.equal(transfers(f).length, 0);
  f.behavior.gated = false; f.behavior.failDownload = true;
  const review = await data('model_hub_download_review', f.selection); f.behavior.failStartReply = true;
  const lost = await call('model_hub_download_start', { environmentId: 'fixture', reviewId: review.reviewId }); assert.equal(lost.isError, true); assert.equal(lost.structuredContent.error.status, 502);
  assert.doesNotMatch(JSON.stringify(lost), /model-hub-fixture-secret|ComfyUI/); assert.match(JSON.stringify(lost), /reviewId|review ID|model_hub_jobs_list/i);
  const jobs = await until(() => data('model_hub_jobs_list', { environmentId: 'fixture', reviewId: review.reviewId }), result => result.items[0]?.status === 'failed');
  assert.equal(jobs.total, 1); assert.equal(jobs.items[0].hasError, true); assertPublic(jobs);
  const job = await data('model_hub_job_get', { environmentId: 'fixture', jobId: jobs.items[0].id }); assertPublic(job); assert.equal(job.job.hasError, true);
  const repeated = await data('model_hub_download_start', { environmentId: 'fixture', reviewId: review.reviewId }); assert.equal(repeated.job.id, job.job.id);
  assert.equal(transfers(f).length, 1, 'an accepted failed download is not automatically retried'); assert.equal(f.published.length, 0);
});
