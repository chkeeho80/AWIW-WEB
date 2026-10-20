import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, realpath, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createCivitaiCurate } from '../backend/civitai-curate.mjs';
import { createCurateQueryTools } from '../mcp/curate-query-tools.mjs';
import { MCP_SCOPE_FLAGS } from '../mcp/scopes.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url)), cwd = fileURLToPath(new URL('../', import.meta.url));
const secret = 'curate-query-fixture-private-token', reads = ['rules_query', 'query_get', 'image_resources_resolve'], writes = ['query_start', 'query_cancel'];
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const gate = () => ({ entered: deferred(), release: deferred(), aborted: deferred() });
const rules = { creators: [{ username: 'artist' }], resources: [{ kind: 'version', modelVersionId: 42 }],
  baseModels: ['Pony'], includeTerms: ['coast'], excludeTerms: ['blocked'], sort: 'Newest', period: 'AllTime' };
const publicOnly = value => assert.doesNotMatch(JSON.stringify(value), /curate-query-fixture-private-token|awiw-curate-query-|signed\.example|"(?:path|apiKey|raw|meta|error|previewUrl|downloadUrl|filename|command)":/);
const assertError = (value, status) => { assert.equal(value.isError, true); if (status !== undefined) assert.equal(value.structuredContent.error.status, status); publicOnly(value.structuredContent.error); assert.doesNotMatch(JSON.stringify(value), /curate-query-fixture-private-token|awiw-curate-query-|signed\.example/); };

// Provider and local model resolver are intercepted. Real owner persistence,
// cursor buffers, HTTP summaries and official SDK stdio remain in the loop.
async function fixture(t) {
  const dataDir = await realpath(await mkdtemp(join(tmpdir(), 'awiw-curate-query-'))), localId = 'model_' + randomUUID();
  const state = { requests: [], provider: [], resolutions: [], prefs: { configured: true, mask: 1, revision: 1 }, hold: null,
    poison: false, badResponse: null, failStartReply: false, holdStartReply: null, providerFailure: null, prompt: 'coast fixture', resourceCount: 1, candidateCount: 1 };
  const image = (id, rating = 1) => ({ id, type: 'image', nsfwLevel: rating, createdAt: `2026-10-02T00:00:${50 - id}Z`,
    username: 'artist', width: 512, height: 768, url: 'https://signed.example/pixels?token=' + secret,
    path: dataDir, apiKey: secret, resources: Array.from({ length: state.resourceCount }, (_, index) => ({ modelId: 41, modelVersionId: 42 + index, name: 'Selected model', type: 'LoRA' })),
    meta: { prompt: state.prompt, negativePrompt: 'negative fixture', seed: 123, steps: 20, cfgScale: 7, sampler: 'Euler', raw: secret, path: dataDir } });
  const client = { async request(path, options = {}) {
    state.provider.push({ path, signal: options.signal });
    const wait = state.hold;
    if (wait) { options.signal?.addEventListener('abort', () => wait.aborted.resolve(), { once: true }); wait.entered.resolve(); await wait.release.promise; }
    if (state.providerFailure) throw Object.assign(new Error(secret + ' at ' + dataDir), { statusCode: state.providerFailure });
    assert.ok(path.startsWith('/api/v1/images?'), path);
    const params = new URL(path, 'https://fixture.invalid').searchParams, wanted = Number(params.get('imageId'));
    if (params.has('imageId')) return { items: wanted === 999 ? [] : [image(wanted, wanted === 13 ? 8 : 1)], metadata: {} };
    return { items: [image(11), image(12), image(13, 8)], metadata: {} };
  } };
  const options = { dataDir, client, getContentRatings: () => state.prefs, async resolveResources(references, input) {
    state.resolutions.push({ references: structuredClone(references), remote: input.remote, signal: input.signal });
    return references.map(reference => ({ reference, status: 'matched', candidates: Array.from({ length: state.candidateCount }, () => ({ id: localId, name: 'Registered model', confidence: 'candidate', basis: 'name', provider: { modelId: 41, versionId: 42 }, path: dataDir, apiKey: secret })),
      remote: input.remote ? { modelId: 41, versionId: reference.versionId, name: 'Provider model', version: 'v1', type: 'LoRA', creator: 'artist', previewUrl: 'https://signed.example/?token=' + secret, apiKey: secret, path: dataDir } : null }));
  } };
  let service = await createCivitaiCurate(options);
  const poison = value => Array.isArray(value) ? value.map(poison) : value && typeof value === 'object'
    ? { ...Object.fromEntries(Object.entries(value).map(([key, item]) => [key, poison(item)])), apiKey: secret, path: dataDir, raw: secret, meta: { apiKey: secret }, previewUrl: 'https://signed.example/?token=' + secret, downloadUrl: secret, error: secret }
    : value;
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), body = raw ? JSON.parse(raw) : {};
    state.requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, marker: req.headers['x-awiw-request'] });
    const startReply = req.method === 'POST' && url.pathname.endsWith('/queries') ? state.holdStartReply : null;
    const controller = new AbortController(); res.once('close', () => { if (!res.writableEnded) { controller.abort(); startReply?.aborted.resolve(); } });
    const send = (data, status = 200) => { if (res.destroyed) return; res.writeHead(status, { 'Content-Type': 'application/json', ...(status >= 400 ? { Connection: 'close' } : {}) }); res.end(JSON.stringify(data)); };
    try {
      const result = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body, signal: controller.signal });
      if (!result) return send({ error: secret }, 404);
      if (req.method === 'POST' && url.pathname.endsWith('/queries')) {
        startReply?.entered.resolve(); if (startReply) await startReply.release.promise;
        if (state.failStartReply) { state.failStartReply = false; return send({ error: secret }, 502); }
      }
      const output = state.badResponse ? state.badResponse(result.data) : result.data;
      send(state.poison ? poison(output) : output, result.status ?? 200);
    } catch (error) { send({ error: { message: secret, path: dataDir, apiKey: secret } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => { state.hold?.release.resolve(); state.holdStartReply?.release.resolve(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close();
    const child = relative(await realpath(tmpdir()), dataDir); assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(dataDir, { recursive: true, force: true }); });
  return { dataDir, localId, state, url: `http://127.0.0.1:${server.address().port}`, get service() { return service; },
    async restart() { await service.close(); service = await createCivitaiCurate(options); } };
}

async function connect(t, url, flags = ['--allow-curate-queries'], mode = 'legacy') {
  const client = new Client({ name: 'awiw-curate-query-sdk-test', version: '1' }, { versionNegotiation: { mode } });
  const errors = []; client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, '--timeout-ms', '10000', ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += String(chunk); });
  t.after(async () => { await client.close(); assert.equal(stderr, ''); assert.deepEqual(errors, []); }); await client.connect(transport);
  const call = (name, input = {}, options) => client.callTool({ name: 'awiw_civitai_curate_' + name, arguments: input }, options);
  const data = async (name, input) => { const result = await call(name, input); assert.notEqual(result.isError, true, JSON.stringify(result)); publicOnly(result.structuredContent.data); return result.structuredContent.data; };
  return { client, call, data };
}
async function finished(data, jobId) {
  for (let count = 0; count < 50; count++) { const result = await data('query_get', { jobId }); if (result.status !== 'running') return result; await new Promise(resolve => setTimeout(resolve, 2)); }
  assert.fail('Fixture query did not finish.');
}

test('Curate query tools use only independent literal grant, strict schemas and fixed named routes', async () => {
  let calls = 0; const http = { request() { calls++; assert.fail('Input must not reach HTTP.'); } };
  for (const grant of [undefined, false, 'true', 1, null]) assert.equal(createCurateQueryTools(http, { allowCurateQueries: grant }).length, 3);
  const tools = createCurateQueryTools(http, { allowCurateQueries: true }); assert.equal(tools.length, 5);
  for (const name of reads) assert.equal(tools.find(tool => tool.name.endsWith(name)).annotations.readOnlyHint, true);
  for (const name of writes) assert.equal(tools.find(tool => tool.name.endsWith(name)).annotations.readOnlyHint, false);
  let getterCalls = 0; const bad = {}; Object.defineProperty(bad, 'requestId', { enumerable: true, get() { getterCalls++; return randomUUID(); } });
  assert.throws(() => tools.find(tool => tool.name.endsWith('query_start')).execute(bad), error => error.statusCode === 400);
  const nested = { rules: { creators: [{}] } }; Object.defineProperty(nested.rules.creators[0], 'username', { get() { getterCalls++; return 'artist'; } });
  assert.throws(() => tools.find(tool => tool.name.endsWith('rules_query')).execute(nested), error => error.statusCode === 400);
  assert.throws(() => tools[0].execute(Object.create({ rules: {} })), error => error.statusCode === 400);
  const directBad = [{ rules: {}, [Symbol('unknown')]: true }, { rules: { creators: Object.assign([], { extra: true }) } }, { rules: { creators: Array(1) } }, { rules: { creators: [{ username: 'artist', [Symbol('unknown')]: true }] } }];
  for (const path of ['top', 'nested', 'array']) {
    const value = { rules: { creators: [] } }, target = path === 'top' ? value : path === 'nested' ? value.rules : value.rules.creators;
    Object.defineProperty(target, 'hidden', { value: true }); directBad.push(value);
  }
  for (const value of directBad) assert.throws(() => tools[0].execute(value), error => error.statusCode === 400);
  const blankSelectors = [{ baseModels: ['  '] }, { includeTerms: ['　'] }, { excludeTerms: ['\u00a0'] }, { creators: [{ username: '@' }] }, { creators: [{ username: '＠' }] }];
  assert.deepEqual(await Promise.all(blankSelectors.map(async rules => { try { await tools[0].execute({ rules }); return false; } catch { return true; } })), blankSelectors.map(() => true));
  assert.equal(getterCalls, 0); assert.equal(calls, 0);
});

test('default and unrelated scopes do not authorize detached queries or cancellations', { timeout: 25000 }, async t => {
  const f = await fixture(t);
  for (const flags of [[], Object.keys(MCP_SCOPE_FLAGS).filter(flag => flag !== '--allow-curate-queries')]) {
    const { client, call } = await connect(t, f.url, flags), tools = (await client.listTools()).tools;
    assert.equal(tools.length, flags.length ? 153 : 81);
    for (const name of reads) assert.ok(tools.some(tool => tool.name === 'awiw_civitai_curate_' + name));
    for (const name of writes) { assert.equal(tools.some(tool => tool.name === 'awiw_civitai_curate_' + name), false);
      await call(name, { requestId: randomUUID(), rules: {} }).then(reply => assert.equal(reply.isError, true), error => assert.match(error.message, /tool|found|available/i)); }
  }
  assert.equal(f.state.requests.length, 0); assert.equal(f.state.provider.length, 0);
});

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`unsaved and saved background Curate queries use genuine owner through ${era} official SDK`, { timeout: 30000 }, async t => {
    const f = await fixture(t), { client, data, call } = await connect(t, f.url, ['--allow-curate-queries'], mode);
    assert.equal(client.getProtocolEra(), era); assert.equal((await client.listTools()).tools.length, 83);
    const first = await data('rules_query', { rules, limit: 1 }); assert.equal(first.items[0].id, 11); assert.equal(first.feedId, null); assert.ok(first.nextCursor);
    assert.equal(first.items[0].pageUrl, 'https://civitai.com/images/11'); assert.equal(Object.hasOwn(first.items[0], 'prompt'), false);
    const second = await data('rules_query', { rules, limit: 1, cursor: first.nextCursor }); assert.equal(second.items[0].id, 12);
    assertError(await call('rules_query', { rules, limit: 1, cursor: first.nextCursor }), 409);
    assert.deepEqual((await f.service.operations.listFeeds()).items, []);
    const requestId = randomUUID(), initial = await data('query_start', { requestId, rules: {}, limit: 50 });
    assert.equal(initial.jobId, 'query_' + requestId); assert.equal(initial.requestId, requestId); assert.equal(initial.ephemeral, true); assert.equal(initial.reused, false);
    const completed = await finished(data, initial.jobId); assert.equal(completed.status, 'done'); assert.equal(completed.result.total, 2); assert.equal(completed.canCancel, false); assert.ok(completed.expiresAt);
    const before = f.state.provider.length, replay = await data('query_start', { requestId, rules: {}, limit: 50 }); assert.equal(replay.reused, true); assert.equal(replay.jobId, initial.jobId); assert.equal(f.state.provider.length, before);
    assertError(await call('query_start', { requestId, rules: { sort: 'Oldest' }, limit: 50 }), 409);
    const page = await data('query_get', { jobId: initial.jobId, offset: 1, limit: 1, includePrompts: true }); assert.equal(page.result.items[0].id, 12); assert.equal(page.result.total, 2); assert.equal(page.result.offset, 1); assert.equal(page.result.hasMore, false); assert.equal(page.result.items[0].prompt, 'coast fixture');
    const empty = await data('query_get', { jobId: initial.jobId, offset: 50, limit: 1 }); assert.deepEqual(empty.result.items, []); assert.equal(empty.result.hasMore, false);
    assert.equal((await data('query_cancel', { jobId: initial.jobId })).status, 'done');
    const feed = await f.service.operations.saveFeed({ name: 'Retained feed', rules: {} }), savedId = randomUUID();
    assertError(await call('query_start', { requestId: savedId, feedId: feed.id, feedRevision: feed.revision + 1 }), 409);
    const saved = await data('query_start', { requestId: savedId, feedId: feed.id, feedRevision: feed.revision }); await finished(data, saved.jobId);
    assert.ok((await f.service.operations.readFeedCache({ feedId: feed.id })).result);
    const disk = JSON.parse(await readFile(join(f.dataDir, 'civitai-curate.json'), 'utf8')); assert.equal(disk.feeds.length, 1);
    await f.restart(); assertError(await call('query_get', { jobId: initial.jobId }), 404); assert.equal((await f.service.operations.getFeed({ feedId: feed.id })).id, feed.id);
    assert.ok(f.state.requests.every(request => request.marker === '1' && request.query.view === 'summary'));
    assert.ok(f.state.provider.every(request => request.path.startsWith('/api/v1/images?') && request.path.includes('browsingLevel=1')));
  });
}

test('strict Curate query inputs reject unknown fields, unsafe aliases and bounds before HTTP', { timeout: 20000 }, async t => {
  const f = await fixture(t), { call } = await connect(t, f.url), requestId = randomUUID(), jobId = 'query_' + requestId, feedId = 'feed_' + randomUUID();
  for (const [name, input] of [
    ['rules_query', {}], ['rules_query', { rules: {}, feedId }], ['rules_query', { rules: {}, mature: true }], ['rules_query', { rules: {}, limit: 51 }],
    ['rules_query', { rules: {}, cursor: 'https://provider.invalid/cursor' }], ['rules_query', { rules: { includeTerms: ['x'.repeat(97)] } }],
    ['rules_query', { rules: { creators: Array.from({ length: 9 }, () => ({ username: 'artist' })) } }], ['rules_query', { rules: { resources: [{ kind: 'version', modelVersionId: 0 }] } }],
    ['rules_query', { rules: { creators: [{ username: 'space user' }] } }], ['rules_query', { rules: { resources: [{ kind: 'model', modelId: 1, path: 'C:\\private' }] } }],
    ['rules_query', { rules: { sort: 'Arbitrary' } }], ['rules_query', { rules: { period: 'Forever' } }], ['rules_query', { rules: { includeTerms: ['\ud800'] } }],
    ['rules_query', { rules: { baseModels: ['　'], includeTerms: ['  '], excludeTerms: ['\u00a0'] } }], ['rules_query', { rules: { creators: [{ username: '＠' }] } }],
    ['query_start', { rules: {} }], ['query_start', { requestId: requestId.toUpperCase(), rules: {} }], ['query_start', { requestId, feedId }],
    ['query_start', { requestId, feedId, feedRevision: 1, rules: {} }], ['query_start', { requestId, rules: {}, feedRevision: 1 }], ['query_start', { requestId, rules: {}, includePrompts: true }],
    ['query_start', { requestId, rules: {}, background: true }], ['query_get', { jobId: '../query' }], ['query_get', { jobId, offset: 51 }], ['query_get', { jobId, limit: 0 }],
    ['query_get', { jobId, includePrompts: 'true' }], ['query_start', { requestId: requestId + '\n', rules: {} }], ['query_start', { requestId, feedId: feedId + '\n', feedRevision: 1 }],
    ['query_get', { jobId: jobId + '\n' }], ['rules_query', { rules: {}, cursor: 'curate_' + requestId + '\n' }],
    ['query_cancel', { jobId, pid: 123 }], ['image_resources_resolve', { imageId: 1, references: [] }],
    ['image_resources_resolve', { imageId: 1, remote: false }], ['image_resources_resolve', { imageId: 1, hash: 'abcd1234' }], ['image_resources_resolve', { imageId: 0 }],
  ]) {
    const before = f.state.requests.length; await call(name, input).then(reply => assert.equal(reply.isError, true), error => assert.match(error.message, /invalid|argument|schema|validation/i));
    assert.equal(f.state.requests.length, before, name + ' invalid input reached HTTP');
  }
  assert.equal(f.state.provider.length, 0); assert.equal(f.state.resolutions.length, 0);
});

test('resource resolution checks exact provider image and rating, with no caller metadata or private outputs', { timeout: 25000 }, async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url, []); f.state.poison = true; f.state.candidateCount = 10;
  const value = await data('image_resources_resolve', { imageId: 11 }); assert.equal(value.imageId, 11); assert.equal(value.references[0].versionId, 42); assert.equal(value.referenceCount, 1);
  assert.equal(value.items[0].localCandidates.length, 8); assert.equal(value.items[0].localCandidateCount, 10); assert.equal(value.items[0].localCandidatesTruncated, true);
  assert.equal(value.items[0].localCandidates[0].assetId, f.localId); assert.equal(value.items[0].remote.modelVersionId, 42);
  assert.ok(f.state.resolutions.some(value => value.remote === true)); assert.ok(f.state.provider[0].path.includes('imageId=11'));
  const count = f.state.resolutions.length; assertError(await call('image_resources_resolve', { imageId: 13 })); assertError(await call('image_resources_resolve', { imageId: 999 }), 404);
  assert.equal(f.state.resolutions.length, count);
  f.state.resourceCount = 42; const many = await data('image_resources_resolve', { imageId: 12 }); assert.ok(many.references.length <= 40); assert.equal(many.referenceLimitReached, true);
  assert.ok(f.state.resolutions.filter(item => item.remote).length <= 9, 'Each selected image resolves at most eight unknown remote identities');
  f.state.prefs = { configured: false, mask: 0, revision: 2 }; const calls = f.state.provider.length; assertError(await call('image_resources_resolve', { imageId: 11 }), 428); assert.equal(f.state.provider.length, calls);
});

test('prompt opt-in and independent projections bound and reject malformed backend summaries', { timeout: 25000 }, async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url); f.state.poison = true; f.state.prompt = 'coast ' + '가🌿'.repeat(2000);
  const basic = await data('rules_query', { rules: {}, limit: 2 }); assert.equal(Object.hasOwn(basic.items[0], 'prompt'), false);
  const opted = await data('rules_query', { rules: {}, includePrompts: true, limit: 2 }); assert.ok(Buffer.byteLength(JSON.stringify(opted.items[0].prompt)) - 2 <= 2048); assert.equal(opted.items[0].promptTruncated, true); assert.equal(opted.items[0].prompt.isWellFormed(), true);
  for (const fields of [{ feedId: 'feed_' + randomUUID(), feedRevision: 1 }, { feedId: 'C:\\private', feedRevision: 1 }]) {
    f.state.badResponse = value => ({ ...value, ...fields }); assertError(await call('rules_query', { rules: {} }), 502);
  }
  f.state.badResponse = null;
  const id = randomUUID(), receipt = await data('query_start', { requestId: id, rules: {} }); await finished(data, receipt.jobId);
  for (const mutate of [value => ({ ...value, jobId: 'query_' + randomUUID() }), value => ({ ...value, status: 'ready' }), value => ({ ...value, progress: { completed: 513, total: 513 } }),
    value => ({ ...value, ephemeral: false }), value => ({ ...value, issueCode: secret }), value => ({ ...value, result: { ...value.result, total: 51 } }),
    value => ({ ...value, result: { ...value.result, feedId: 'C:\\private', feedRevision: 1 } }), value => ({ ...value, result: { ...value.result, feedId: null, feedRevision: 1 } })]) {
    f.state.badResponse = mutate; assertError(await call('query_get', { jobId: receipt.jobId }), 502);
  }
  f.state.badResponse = value => ({ ...value, imageId: 999 }); assertError(await call('image_resources_resolve', { imageId: 11 }), 502);
  f.state.badResponse = value => ({ ...value, references: Array.from({ length: 41 }, () => value.references[0]) }); assertError(await call('image_resources_resolve', { imageId: 11 }), 502);
  f.state.badResponse = value => ({ ...value, warnings: [secret] }); assertError(await call('image_resources_resolve', { imageId: 11 }), 502);
  f.state.badResponse = value => ({ ...value, items: value.items.map(item => ({ ...item, remote: { ...item.remote, name: 'Bearer ' + secret } })) }); assertError(await call('image_resources_resolve', { imageId: 11 }), 502);
  f.state.badResponse = null;
});

test('foreground abort reaches provider while detached caller abort and cancellation stay separate', { timeout: 30000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  let wait = gate(); f.state.hold = wait; const foregroundController = new AbortController();
  const foreground = call('rules_query', { rules: {}, refresh: true }, { signal: foregroundController.signal }); const rejection = assert.rejects(foreground, /abort|cancel|stop waiting/i);
  await wait.entered.promise; foregroundController.abort('stop waiting'); await rejection; await wait.aborted.promise; wait.release.resolve(); f.state.hold = null;
  const requestId = randomUUID(); wait = gate(); f.state.hold = wait; const replyWait = gate(); f.state.holdStartReply = replyWait;
  const detachedController = new AbortController(), detached = call('query_start', { requestId, rules: {}, refresh: true }, { signal: detachedController.signal }); const stopped = assert.rejects(detached, /abort|cancel|stop waiting/i);
  await replyWait.entered.promise; await wait.entered.promise; detachedController.abort('stop waiting'); await stopped;
  // Local SDK rejection precedes delivery of the cancellation notification.
  // Observe the aborted HTTP wait before allowing its held response to finish.
  await replyWait.aborted.promise; replyWait.release.resolve(); f.state.holdStartReply = null;
  const retained = await data('query_get', { jobId: 'query_' + requestId }); assert.equal(retained.status, 'running'); assert.equal(retained.cancelRequested, false);
  assert.equal(f.state.provider.at(-1).signal.aborted, false);
  const canceled = await data('query_cancel', { jobId: retained.jobId }); assert.equal(canceled.cancelRequested, true); assert.equal(canceled.issueCode, 'cancelled'); assert.equal(canceled.canCancel, false); assert.equal(canceled.result, null);
  await wait.aborted.promise; wait.release.resolve(); f.state.hold = null;
  const final = await finished(data, retained.jobId); assert.equal(final.status, 'failed'); assert.equal(final.result, null); assert.equal(final.cancelRequested, true);
});

test('uncertain accepted start is read with original ID, never automatically retried, and reset loses receipt', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url); f.state.failStartReply = true; const requestId = randomUUID();
  const error = await call('query_start', { requestId, rules: {}, refresh: true }); assertError(error, 502); assert.match(JSON.stringify(error), /original|requestId|query_get/i);
  const recovered = await finished(data, 'query_' + requestId); assert.equal(recovered.status, 'done'); assert.equal(f.state.requests.filter(value => value.method === 'POST' && value.path.endsWith('/queries')).length, 1);
  const before = f.state.provider.length; assert.equal((await data('query_start', { requestId, rules: {}, refresh: true })).reused, true); assert.equal(f.state.provider.length, before);
  await f.service.resetProviderCache(); assertError(await call('query_get', { jobId: recovered.jobId }), 404);
  assert.equal(f.state.provider.length, before);
});

test('MCP jobs reject UI receipts, changed ratings, feed revisions and unsafe provider failures', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  const ui = await f.service.operations.startFeedQuery({ rules: {} }); assertError(await call('query_get', { jobId: ui.jobId }), 404); assertError(await call('query_cancel', { jobId: ui.jobId }), 404);
  const requestId = randomUUID(), current = await data('query_start', { requestId, rules: {} }); await finished(data, current.jobId);
  f.state.prefs = { configured: true, mask: 2, revision: 2 }; assertError(await call('query_get', { jobId: current.jobId }), 409); assertError(await call('query_start', { requestId, rules: {} }), 409);
  f.state.prefs = { configured: true, mask: 1, revision: 3 }; const feed = await f.service.operations.saveFeed({ name: 'Changing', rules: {} });
  const saved = await data('query_start', { requestId: randomUUID(), feedId: feed.id, feedRevision: feed.revision }); await finished(data, saved.jobId);
  await f.service.operations.saveFeed({ id: feed.id, revision: feed.revision, name: 'Changed', rules: { sort: 'Oldest' } }); assertError(await call('query_get', { jobId: saved.jobId }), 409);
  f.state.providerFailure = 429; const failed = await data('query_start', { requestId: randomUUID(), rules: {}, refresh: true }); const final = await finished(data, failed.jobId);
  assert.equal(final.status, 'failed'); assert.equal(final.issueCode, 'provider_rate_limited'); assert.equal(final.result, null);
});
