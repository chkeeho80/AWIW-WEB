import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {mkdtemp, mkdir, writeFile, readFile, readdir, rename, rm} from 'node:fs/promises';
import {promises as filesystem} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {createCivitaiService} from '../backend/civitai.mjs';
import {civitaiSearchSummary} from '../backend/civitai-mcp-projections.mjs';

const bytes = Buffer.from('a tiny isolated Civitai download'), hash = createHash('sha256').update(bytes).digest('hex').toUpperCase();
const deferred = () => Promise.withResolvers();
async function until(read, accept) {for (let n = 0; n < 300; n++) {const value = await read(); if (accept(value)) return value; await delay(5);} assert.fail('The tiny Civitai HTTP fixture did not settle.');}
async function fixture(t) {
  const base = await mkdtemp(path.join(tmpdir(), 'awiw-civitai-summary-')), dataDir = path.join(base, 'state'), destination = path.join(base, 'registered-models'); await mkdir(destination);
  const source = {id: 'source-fixture', path: destination, status: 'ready'}, state = {sources: [source], calls: [], scans: 0, mode: 'success', clock: Date.now(), metadataHook: null, metadataCount: 0, canceled: false};
  const version = {id: 11, modelId: 10, name: 'Fixture version', baseModel: 'SDXL 1.0', trainedWords: ['trigger'],
    files: [{id: 12, name: 'tiny.safetensors', type: 'Model', sizeKB: bytes.length / 1024, metadata: {format: 'SafeTensor', fp: 'fp16'}, hashes: {SHA256: hash}, downloadUrl: 'https://signed.invalid/?token=private'}],
    images: [{id: 13, url: 'https://image.civitai.com/fixture.jpg?token=private', nsfwLevel: 1, meta: {secret: 'private'}}]};
  const model = {id: 10, name: 'Fixture model', type: 'LoRA', creator: {username: 'fixture'}, modelVersions: [version]};
  const library = {listSources: () => state.sources, listModels: () => ({items: [], total: 0}), listResourceModels: () => [], getModel: () => null,
    scanSource: async () => {state.scans++;}, addSource: async folder => {const value = {...source, id: 'source-' + state.sources.length, path: folder}; state.sources.push(value); return value;}};
  const options = {dataDir, library, downloadReviewClock: () => state.clock, fetchImpl: async (url, request) => {
    state.calls.push({url, request});
    if (url.includes('/api/v1/model-versions/')) {state.metadataCount++; if (state.metadataHook) await state.metadataHook(request, state.metadataCount); return Response.json(version);}
    if (/\/api\/v1\/models\/[1-9][0-9]*$/.test(url)) return Response.json({...model, id: version.modelId});
    if (url.includes('/api/v1/models?')) return Response.json({items: state.searchItems || [model], metadata: {nextCursor: 'next'}});
    assert.ok(url.includes('/api/download/models/11?'), 'Only fixture provider requests are allowed.');
    if (state.mode === 'waiting') return new Response(new ReadableStream({start(stream) {stream.enqueue(bytes.subarray(0, 2));}, cancel() {state.canceled = true;}}), {headers: {'Content-Length': String(bytes.length)}});
    if (state.mode === 'bad-hash') return new Response(Buffer.alloc(bytes.length, 42));
    if (state.mode === 'bad-length') return new Response(bytes, {headers: {'Content-Length': String(bytes.length + 1)}});
    return new Response(bytes, {headers: {'Content-Length': String(bytes.length)}});
  }};
  let service = await createCivitaiService(options); const db = new DatabaseSync(path.join(dataDir, 'civitai.sqlite3'));
  const server = http.createServer(async (req, res) => {
    const controller = new AbortController(); res.once('close', () => {if (!res.writableEnded) controller.abort();});
    let raw = ''; for await (const chunk of req) raw += chunk; const url = new URL(req.url, 'http://127.0.0.1');
    try {const result = await service.handle({method: req.method, path: url.pathname, query: url.searchParams, body: raw ? JSON.parse(raw) : {}, signal: controller.signal});
      if (res.destroyed) return; res.writeHead(result?.status || 200, {'Content-Type': 'application/json'}); res.end(JSON.stringify(result?.data));
    } catch (error) {if (res.destroyed) return; res.writeHead(error.statusCode || 500, {'Content-Type': 'application/json'}); res.end(JSON.stringify({error: {message: error.message, code: error.code}}));}
  }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const send = (route, method = 'GET', body) => new Promise((resolve, reject) => {
    const req = http.request({host: '127.0.0.1', port: server.address().port, path: '/api/civitai' + route, method, headers: {'Content-Type': 'application/json'}}, res => {
      let raw = ''; res.setEncoding('utf8'); res.on('data', chunk => raw += chunk); res.on('end', () => resolve({status: res.statusCode, body: JSON.parse(raw)}));
    }); req.on('error', reject); req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  const summary = (route, body, query = {}) => send(route + '?' + new URLSearchParams({view: 'summary', ...query}), body === undefined ? 'GET' : 'POST', body);
  const selected = {versionId: 11, fileId: 12, destinationId: source.id};
  const done = id => until(async () => (await summary('/jobs/' + id)).body.job, job => !['queued', 'running'].includes(job.status));
  const insert = job => db.prepare('INSERT INTO jobs VALUES(?,?)').run(job.id, JSON.stringify(job));
  t.after(async () => {server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close(); db.close();
    const relative = path.relative(path.resolve(tmpdir()), path.resolve(base)); assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative) && path.basename(base).startsWith('awiw-civitai-summary-')); await rm(base, {recursive: true, force: true});});
  return {base, dataDir, destination, state, version, model, selected, source, summary, send, done, insert, server, db, service: () => service,
    reopen: async () => {await service.close(); service = await createCivitaiService(options);}};
}

test('Civitai summary browsing enforces existing preferences, allows default filters and exact identities, and never exposes previews or paths', async t => {
  const f = await fixture(t); assert.equal((await f.summary('/search', undefined, {q: ''})).status, 428); assert.equal(f.state.calls.length, 0);
  await f.send('/content-ratings', 'POST', {levels: ['PG']});
  for (const q of ['', 'fixture', 'version:11']) {
    const result = await f.summary('/search', undefined, {q}); assert.equal(result.status, 200); assert.equal(result.body.items[0].id, 10);
    assert.ok(!JSON.stringify(result.body).includes('private')); assert.ok(!('images' in result.body.items[0].versions[0]));
  }
  const resolved = await f.summary('/resolve', {identity: 'version:11'}); assert.equal(resolved.body.modelId, 10); assert.equal(resolved.body.versionId, 11); assert.equal(resolved.body.identityKind, 'version');
  const named = await f.summary('/resolve', {identity: 'fixture'}); assert.equal(named.body.modelId, 10); assert.equal(named.body.versions[0].id, 11); assert.equal(named.body.identityKind, 'text');
  const detail = await f.summary('/versions/11', undefined, {cached: '1', fileLimit: '1'}); assert.equal(detail.body.version.files[0].sha256, hash); assert.equal(detail.body.version.files[0].sizeBytes, bytes.length); assert.equal(detail.body.contentRatingsRevision, 1);
  const raw = await f.send('/versions/11?cached=1'); assert.ok(raw.body.images[0].url.includes('private')); assert.equal(raw.body.files[0].id, 12);
  const calls = f.state.calls.length, destinations = await f.summary('/download/destinations'); assert.equal(destinations.body.items[0].id, 'automatic'); assert.equal(destinations.body.items[1].id, f.source.id);
  assert.ok(!JSON.stringify(destinations.body).includes(f.destination)); assert.equal(f.state.calls.length, calls); assert.equal(f.state.scans, 0);
});

test('Civitai strict summary envelopes reject duplicate, extra, unsafe and unbounded inputs before provider or job effects', async t => {
  const f = await fixture(t);
  for (const route of ['/search?view=summary&view=summary', '/search?view=wrong', '/search?view=summary&nsfw=true', '/versions/11?view=summary&fileOffset=01',
    '/versions/11?view=summary&fileLimit=101', '/download/destinations?view=summary&path=C:/private', '/jobs?view=summary&status=retry', '/jobs?view=summary&reviewId=invalid']) {
    assert.equal((await f.send(route)).status, 400, route);
  }
  for (const body of [{...f.selected, sourceId: f.source.id}, {...f.selected, expectedDestination: f.destination}, {...f.selected, url: 'https://private.invalid/'}, {...f.selected, fileId: '12'}, {...f.selected, destinationId: 'missing'}]) assert.equal((await f.summary('/download/review', body)).status, 400);
  assert.equal((await f.summary('/download', {reviewId: randomUUID(), versionId: 11})).status, 400);
  assert.equal((await f.summary('/download/plan', f.selected)).status, 405); assert.equal((await f.summary('/resolve', {identity: 'https://private.invalid/models/10'})).status, 400);
  assert.equal(f.state.calls.length, 0); assert.equal((await f.summary('/jobs')).body.total, 0); assert.deepEqual(await readdir(f.destination), []);
});

test('Civitai review is exact and nonmutating; simultaneous starts accept one persisted receipt and replay older jobs beyond raw UI limit', async t => {
  const f = await fixture(t), reviewed = (await f.summary('/download/review', f.selected)).body;
  assert.equal(reviewed.destination, path.join(f.destination, 'tiny.safetensors')); assert.equal(reviewed.sha256, hash); assert.equal(reviewed.sizeBytes, bytes.length); assert.equal(reviewed.sourceUrl, 'https://civitai.com/models/10?modelVersionId=11');
  assert.equal(reviewed.privatePaths, true); assert.equal(reviewed.requiresReview, true); assert.equal(f.state.calls.some(call => call.url.includes('/api/download/')), false); assert.deepEqual(await readdir(f.destination), []);
  const [first, second] = await Promise.all([f.summary('/download', {reviewId: reviewed.reviewId}), f.summary('/download', {reviewId: reviewed.reviewId})]);
  assert.equal(first.status, 202); assert.equal(second.status, 202); assert.equal(first.body.job.id, second.body.job.id);
  assert.equal((await f.done(first.body.job.id)).committed, true); assert.deepEqual(await readFile(reviewed.destination), bytes); assert.equal(f.state.scans, 1);
  for (let n = 0; n < 105; n++) f.insert({id: 'job_' + randomUUID(), kind: 'sync', status: 'complete', createdAt: 'now', payload: {ids: []}});
  assert.equal((await f.send('/jobs')).body.items.length, 100);
  await f.reopen(); f.state.clock += 11 * 60 * 1000;
  const recovered = await f.summary('/download', {reviewId: reviewed.reviewId}); assert.equal(recovered.body.job.id, first.body.job.id);
  const listed = await f.summary('/jobs', undefined, {reviewId: reviewed.reviewId}); assert.equal(listed.body.total, 1); assert.equal(listed.body.items[0].id, first.body.job.id);
  assert.ok(!JSON.stringify(listed.body).includes(f.destination)); assert.equal(f.state.calls.filter(call => call.url.includes('/api/download/')).length, 1);
});

test('Civitai summary reads and cancel expose only download jobs and preserve raw UI records', async t => {
  const f = await fixture(t), sync = {id: 'job_' + randomUUID(), kind: 'sync', status: 'complete', payload: {ids: ['private-local-model']}, results: [{error: f.destination}]}; f.insert(sync);
  assert.equal((await f.summary('/jobs')).body.total, 0); assert.equal((await f.summary('/jobs/' + sync.id)).status, 404);
  assert.equal((await f.summary('/jobs/' + sync.id + '/cancel', {})).status, 404); assert.equal((await f.send('/jobs/' + sync.id)).body.kind, 'sync');
  f.state.mode = 'waiting'; const reviewed = (await f.summary('/download/review', f.selected)).body, job = (await f.summary('/download', {reviewId: reviewed.reviewId})).body.job;
  await until(async () => (await f.summary('/jobs/' + job.id)).body.job, value => value.completedBytes === 2);
  assert.equal((await f.summary('/jobs/' + job.id + '/cancel', {sourceId: f.source.id})).status, 400); assert.equal(f.state.canceled, false);
  assert.equal((await f.summary('/jobs/' + job.id + '/retry', {})).status, 405);
  assert.equal((await f.summary('/jobs/' + job.id + '/cancel', {})).status, 200); assert.equal((await f.done(job.id)).status, 'cancelled'); assert.equal(f.state.canceled, true);
  assert.deepEqual(await readdir(f.destination), []); assert.equal((await f.summary('/jobs', undefined, {status: 'cancelled'})).body.total, 1);
});

test('Civitai reviewed start rejects changed provider identity, query selectors, size, expiry and collisions before accepting work', async t => {
  const f = await fixture(t), original = structuredClone(f.version), selected = f.selected;
  for (const mutate of [() => f.version.files[0].hashes.SHA256 = 'A'.repeat(64), () => f.version.files[0].name = 'changed.safetensors', () => f.version.files[0].sizeKB += 1,
    () => f.version.files[0].metadata.fp = 'fp32', () => f.version.modelId = 20]) {
    Object.assign(f.version, structuredClone(original)); const review = (await f.summary('/download/review', selected)).body; mutate();
    const start = await f.summary('/download', {reviewId: review.reviewId}); assert.equal(start.status, 409); assert.equal(start.body.error.code, 'review-stale');
  }
  Object.assign(f.version, structuredClone(original)); const expired = (await f.summary('/download/review', selected)).body; f.state.clock += 10 * 60 * 1000;
  assert.equal((await f.summary('/download', {reviewId: expired.reviewId})).body.error.code, 'review-required');
  const collision = (await f.summary('/download/review', selected)).body; await writeFile(collision.destination, 'preserve another owner');
  assert.equal((await f.summary('/download', {reviewId: collision.reviewId})).body.error.code, 'destination-conflict'); assert.equal(await readFile(collision.destination, 'utf8'), 'preserve another owner');
  assert.equal((await f.summary('/jobs')).body.total, 0); assert.equal(f.state.calls.some(call => call.url.includes('/api/download/')), false);
});

test('Civitai review expiry is checked after a delayed fresh provider lookup before acceptance', async t => {
  const f = await fixture(t), reviewed = (await f.summary('/download/review', f.selected)).body;
  f.state.metadataHook = async () => {f.state.clock += 10 * 60 * 1000;};
  const result = await f.summary('/download', {reviewId: reviewed.reviewId}); assert.equal(result.status, 409); assert.equal(result.body.error.code, 'review-required');
  assert.equal((await f.summary('/jobs')).body.total, 0); assert.equal(f.state.calls.some(call => call.url.includes('/api/download/')), false);
});

test('Civitai fresh provider SHA and size are required; changed directory and routing cannot accept a reviewed write', async t => {
  const f = await fixture(t), original = structuredClone(f.version);
  for (const change of [() => delete f.version.files[0].hashes.SHA256, () => f.version.files[0].sizeKB = 0, () => f.version.files[0].sizeKB = Number.MAX_SAFE_INTEGER]) {
    Object.assign(f.version, structuredClone(original)); change(); assert.equal((await f.summary('/download/review', f.selected)).status, 409);
  }
  Object.assign(f.version, structuredClone(original)); const reviewed = (await f.summary('/download/review', f.selected)).body;
  await rename(f.destination, f.destination + '-original'); await mkdir(f.destination);
  assert.equal((await f.summary('/download', {reviewId: reviewed.reviewId})).status, 409); assert.deepEqual(await readdir(f.destination), []);
  const rerouted = (await f.summary('/download/review', f.selected)).body;
  await f.service().operations.saveSettings({downloadRouting: {defaultPath: path.join(f.base, 'other-downloads'), kinds: {}, categories: {}}});
  assert.equal((await f.summary('/download', {reviewId: rerouted.reviewId})).body.error.code, 'review-stale'); assert.equal((await f.summary('/jobs')).body.total, 0);
});

test('a raw UI plan cannot replace the pinned reviewed directory during the accepted worker fresh metadata lookup', async t => {
  const f = await fixture(t), reviewed = (await f.summary('/download/review', f.selected)).body, entered = deferred(), release = deferred();
  f.state.metadataHook = async (_request, count) => {if (count === 3) {entered.resolve(); await release.promise;}};
  const accepted = await f.summary('/download', {reviewId: reviewed.reviewId}); assert.equal(accepted.status, 202); await entered.promise;
  await rename(f.destination, f.destination + '-original'); await mkdir(f.destination);
  const raw = await f.send('/download/plan', 'POST', {versionId: 11, fileId: 12, sourceId: f.source.id}); assert.equal(raw.status, 200);
  release.resolve(); const finished = await f.done(accepted.body.job.id); assert.equal(finished.status, 'failed'); assert.equal(finished.hasError, true);
  assert.deepEqual(await readdir(f.destination), []); assert.equal(f.state.calls.some(call => call.url.includes('/api/download/')), false);
});

test('a directory replaced between reviewed-start inspections never becomes a new accepted pin', async t => {
  const f = await fixture(t), review = (await f.summary('/download/review', f.selected)).body, originalLstat = filesystem.lstat; let checks = 0;
  filesystem.lstat = async (file, ...args) => {
    if (path.resolve(file) === f.destination && ++checks === 2) {await rename(f.destination, f.destination + '-original'); await mkdir(f.destination);}
    return originalLstat(file, ...args);
  };
  let result; try {result = await f.summary('/download', {reviewId: review.reviewId});} finally {filesystem.lstat = originalLstat;}
  assert.ok(checks >= 2); assert.equal(result.status, 409); assert.equal((await f.summary('/jobs')).body.total, 0); assert.deepEqual(await readdir(f.destination), []);
  assert.equal(f.state.calls.some(call => call.url.includes('/api/download/')), false);
});

test('download history count and review recovery use safe matching indexes even with malformed legacy records', async t => {
  const f = await fixture(t), db = f.db;
  db.prepare('INSERT INTO jobs VALUES(?,?)').run('malformed-legacy', '{');
  const expression = field => `json_extract(CASE WHEN json_valid(data) THEN data ELSE '{}' END,'$.${field}')`;
  for (const [field, value, name] of [['reviewId', randomUUID(), 'civitai_jobs_kind_review'], ['status', 'complete', 'civitai_jobs_kind_status']]) {
    const plan = db.prepare(`EXPLAIN QUERY PLAN SELECT count(*) FROM jobs WHERE ${expression('kind')}='download' AND ${expression(field)}=?`).all(value);
    assert.ok(plan.some(row => row.detail.includes('INDEX ' + name) && row.detail.startsWith('SEARCH ')), JSON.stringify(plan));
  }
  assert.equal((await f.summary('/jobs')).status, 200); assert.equal((await f.summary('/jobs')).body.total, 0);
});

test('reviewed Civitai transfer keeps SHA and exact size checks and close cleans stages while accepted review stays recoverable', async t => {
  const f = await fixture(t);
  for (const mode of ['bad-hash', 'bad-length']) {
    f.state.mode = mode; const review = (await f.summary('/download/review', f.selected)).body, job = (await f.summary('/download', {reviewId: review.reviewId})).body.job;
    const failed = await f.done(job.id); assert.equal(failed.status, 'failed'); assert.equal(failed.hasError, true); assert.ok(!('error' in failed)); assert.deepEqual(await readdir(f.destination), []);
  }
  f.state.mode = 'waiting'; const review = (await f.summary('/download/review', f.selected)).body, job = (await f.summary('/download', {reviewId: review.reviewId})).body.job;
  await until(async () => (await f.summary('/jobs/' + job.id)).body.job, value => value.completedBytes === 2); await f.reopen(); assert.equal(f.state.canceled, true);
  const replay = await f.summary('/download', {reviewId: review.reviewId}); assert.equal(replay.body.job.id, job.id); assert.equal(replay.body.job.status, 'cancelled');
  assert.deepEqual(await readdir(f.destination), []); assert.equal(f.state.scans, 0);
});

test('HTTP caller disconnect cancels a nonaccepted reviewed start without creating jobs or model files', async t => {
  const f = await fixture(t), review = (await f.summary('/download/review', f.selected)).body, entered = deferred(); let observed;
  f.state.metadataHook = async ({signal}) => {observed = signal; entered.resolve(); await new Promise(resolve => signal.addEventListener('abort', resolve, {once: true})); signal.throwIfAborted();};
  const req = http.request({host: '127.0.0.1', port: f.server.address().port, path: '/api/civitai/download?view=summary', method: 'POST', headers: {'Content-Type': 'application/json'}});
  req.on('error', () => {}); req.end(JSON.stringify({reviewId: review.reviewId})); await entered.promise; req.destroy(); await until(() => observed.aborted, Boolean);
  assert.equal((await f.summary('/jobs')).body.total, 0); assert.deepEqual(await readdir(f.destination), []);
});

test('largest catalog summary bounds names and nested headers without retaining raw provider data', () => {
  const long = 'x'.repeat(10000), version = {id: 11, modelId: 10, modelName: long, name: long, type: long, creator: long, baseModel: long, files: []};
  const model = {id: 10, name: long, creator: long, type: long, description: long, tags: Array(200).fill(long), versions: Array(20).fill(version)};
  const result = civitaiSearchSummary({items: Array(50).fill(model), nextCursor: long}, 50);
  assert.equal(result.items[0].name.length, 200); assert.equal(result.items[0].description.length, 600); assert.equal(result.items[0].tags.length, 20); assert.equal(result.items[0].versions.length, 5);
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < 512 * 1024);
});

test('a full hostile Unicode catalog page fits the HTTP JSON budget without dropping models or its cursor', async t => {
  const f = await fixture(t), hostile = '\u0000\ud800한글🙂"\\'.repeat(120);
  await f.send('/content-ratings', 'POST', {levels: ['PG']});
  f.state.searchItems = Array.from({length: 50}, (_, modelIndex) => ({
    id: 1000 + modelIndex, name: hostile, type: hostile, creator: {username: hostile}, description: hostile, tags: Array(20).fill(hostile.slice(0, 100)),
    modelVersions: Array.from({length: 5}, (_, versionIndex) => ({id: 10000 + modelIndex * 5 + versionIndex, name: hostile, baseModel: hostile, files: [], images: []})),
  }));
  const result = await f.summary('/search', undefined, {limit: '50'}); assert.equal(result.status, 200); assert.equal(result.body.items.length, 50);
  assert.deepEqual(result.body.items.map(item => item.id), f.state.searchItems.map(item => item.id)); assert.equal(result.body.nextCursor, 'next');
  assert.ok(result.body.items.every(item => item.versions.length === 5 && item.tags.length === 20));
  const serializedBytes = value => Buffer.byteLength(JSON.stringify(value)) - 2;
  for (const item of result.body.items) {
    assert.ok(serializedBytes(item.name) <= 200); assert.ok(serializedBytes(item.creator) <= 200); assert.ok(serializedBytes(item.type) <= 100); assert.ok(serializedBytes(item.description) <= 600);
    assert.ok(item.tags.every(tag => serializedBytes(tag) <= 100));
    for (const version of item.versions) for (const key of ['name', 'modelName', 'baseModel', 'creator', 'type', 'previewStatus']) assert.ok(serializedBytes(version[key]) <= (key === 'type' ? 100 : key === 'previewStatus' ? 40 : 200));
  }
  assert.ok(Buffer.byteLength(JSON.stringify(result.body)) <= 512000);
});
