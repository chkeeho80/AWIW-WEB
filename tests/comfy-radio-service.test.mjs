import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readdir, rm, writeFile, readFile, stat, open, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createComfyRadioService } from '../backend/comfy-radio-service.mjs';
import { createRadioAudioAssets } from '../backend/comfy-radio-assets.mjs';
import { createComfyService } from '../backend/comfy.mjs';
import { musicFixtureSchemas } from './helpers/comfy-music-fixture.mjs';

const MODEL = 'Qwen3-TTS-12Hz-1.7B-CustomVoice', STAGED = 'awiw_radio/' + 'b'.repeat(64) + '.flac';
function schemasFixture() {
  const schemas = musicFixtureSchemas();
  schemas.AWIWRadioSpeech = { input: { required: { model: [[MODEL], {}], language: [['Korean', 'English'], {}],
    script_json: ['STRING', { multiline: true }], seed: ['INT', { min: 0, max: Number.MAX_SAFE_INTEGER }] } }, output: ['AUDIO'] };
  schemas.AWIWRadioMix = { input: { required: { audio: ['AUDIO'], background: ['AUDIO'], volume_db: ['FLOAT', { min: -60, max: 0 }], loop: ['BOOLEAN', {}] } }, output: ['AUDIO'] };
  schemas.LoadAudio = { input: { required: { audio: [['example.wav'], {}] } }, output: ['AUDIO'], python_module: 'comfy_extras.nodes_audio' };
  return schemas;
}
const settingsFixture = () => ({ model: MODEL, language: 'Korean', seed: 42, format: 'flac', folder: '', background: null,
  cast: [{ id: 'host', name: '해설', speaker: 'sohee', instruct: '차분하게' }],
  lines: [{ id: 'line1', castId: 'host', text: '새로운 이야기가 시작된다.', pause: .4 }] });
function fixture(t, options = {}) {
  const schemas = options.schemas ?? schemasFixture(), environment = options.environment ?? { id: 'studio', url: 'http://127.0.0.1:8188' };
  const connection = options.connection ?? { connection: 'connected' }, posted = [], requests = [], jobReads = [], stages = [];
  const service = createComfyRadioService({
    getEnvironment(id) { if (id !== environment.id) throw Object.assign(new Error('Unknown environment'), { statusCode: 404 }); return environment; },
    check: async () => { await options.beforeCheck?.(); return connection; },
    request: async (env, path) => { requests.push(path); await options.beforeCatalog?.(); return options.badSchemas ?? structuredClone(schemas); },
    submit: async (env, body) => { posted.push(structuredClone(body)); if (options.submitError) throw options.submitError;
      return { promptId: 'radio-1', job: { promptId: 'radio-1', origin: 'radio', status: 'queued' } }; },
    listJobs: async id => { jobReads.push(['list', id]); return { items: [{ promptId: 'radio-1', origin: 'radio', settings: settingsFixture() }] }; },
    getJob: async (id, promptId) => { jobReads.push(['get', id, promptId]); return { promptId, origin: 'radio', settings: settingsFixture() }; },
    audioAssets: options.noAssets ? undefined : { stage: async (assetId, env, status) => {
      stages.push({ assetId, environment: env, connection: status }); await options.beforeStage?.();
      if (options.stageError) throw options.stageError;
      return { file: STAGED, revision: 'verified-index-revision', filename: 'Background.flac', ...options.stageResult };
    } },
  });
  t.after(() => service.close());
  const call = (action, method = 'GET', body) => service.handle({ path: `/api/comfy/environments/studio/radio/${action}`, method, body });
  return { service, schemas, environment, connection, posted, requests, jobReads, stages, call };
}
async function temporaryRoot(t) {
  const root = await mkdtemp(join(tmpdir(), 'awiw-radio-service-'));
  assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep));
  t.after(() => rm(root, { recursive: true, force: true })); return root;
}
const connectionAt = root => ({ connection: 'connected', system: { system: { os: process.platform, argv: [join(root, 'main.py'), '--output-directory', root] } } });
const background = () => ({ assetId: 'bg1', volumeDb: -18, loop: true });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

test('Radio service catalog uses the live native schema and output location, and reports absent runtime/model setup', async t => {
  const root = await temporaryRoot(t), f = fixture(t, { connection: connectionAt(root) });
  const { data } = await f.call('catalog');
  assert.equal(data.ready, true); assert.deepEqual(data.formats, ['flac', 'mp3']); assert.equal(data.options.output.root, root);
  assert.equal(data.options.output.browseable, true); assert.deepEqual(f.requests, ['object_info']); assert.equal(f.posted.length, 0);
  f.schemas.AWIWRadioSpeech.input.required.model[0] = ['[Setup required]'];
  assert.equal((await f.service.catalog('studio')).ready, false);
  await assert.rejects(f.service.generate('studio', { settings: settingsFixture() }), error => error.statusCode === 400 && /isolated/i.test(error.message));
  assert.equal(f.posted.length, 0);
});

test('prepare preflights the output and generation submits a server-owned graph and immutable recipe', async t => {
  const root = await temporaryRoot(t), f = fixture(t, { connection: connectionAt(root) });
  const settings = { ...settingsFixture(), folder: 'Radio/Draft' };
  const { data: prepared } = await f.call('prepare', 'POST', { settings });
  assert.equal(prepared.outputPrefix, 'Radio/Draft/AWIW_Radio'); assert.equal(f.posted.length, 0);
  assert.deepEqual(await readdir(join(root, 'Radio', 'Draft')), [], 'write probe must be removed before native submission');
  const generated = await f.call('generate', 'POST', { settings, name: '  Morning drama  ', prompt: { unsafe: {} }, graph: { unsafe: true } });
  assert.equal(generated.status, 202); assert.equal(generated.data.promptId, 'radio-1'); assert.equal(f.posted[0].name, 'Morning drama');
  assert.equal(f.posted[0].graph.extra.awiw_composer.title, 'Morning drama');
  assert.equal(generated.data.graph.extra.awiw_composer.title, 'Morning drama');
  assert.deepEqual(f.posted[0].radio, { settings, recipeId: 'qwen3-tts-custom-voice' });
  assert.equal(f.posted[0].prompt.unsafe, undefined); assert.equal(f.posted[0].graph.unsafe, undefined);
  assert.deepEqual(f.posted[0].graph.extra.awiw_composer.settings, settings);
  settings.lines[0].text = 'Caller changed after submission'; assert.notEqual(f.posted[0].radio.settings.lines[0].text, settings.lines[0].text);
  delete f.schemas.AWIWRadioSpeech;
  await assert.rejects(f.service.generate('studio', { settings }), error => error.statusCode === 400 && /speech nodes/i.test(error.message));
  assert.equal(f.posted.length, 1, 'prepared client graphs cannot bypass a new live catalog check');
  assert.equal(f.service.isPreparing(), false); assert.deepEqual(f.requests, ['object_info', 'object_info', 'object_info']);
});

test('public generate snapshots settings and title before asynchronous catalog preparation', async t => {
  for (const mode of ['generate', 'handle']) {
    const gate = deferred(), entered = deferred(), f = fixture(t, { beforeCatalog: () => { entered.resolve(); return gate.promise; } });
    const body = { settings: settingsFixture(), name: 'Initial title' }, expected = structuredClone(body);
    const pending = mode === 'generate' ? f.service.generate('studio', body) : f.call('generate', 'POST', body);
    await entered.promise;
    body.settings.lines[0].text = 'Changed while waiting'; body.settings.cast[0].speaker = 'ryan'; body.name = 'Changed title';
    gate.resolve(); await pending;
    assert.deepEqual(f.posted[0].radio.settings, expected.settings, mode + ' must retain the initial request recipe');
    assert.equal(f.posted[0].name, expected.name);
    assert.equal(f.posted[0].graph.extra.awiw_composer.title, expected.name, mode + ' must retain the initial title in output metadata');
  }
});

test('background generation stages only the registered asset and archives server provenance, not client paths or hashes', async t => {
  const root = await temporaryRoot(t), f = fixture(t, { connection: connectionAt(root) });
  const settings = { ...settingsFixture(), background: { ...background(), revision: 'spoofed', filename: '../spoofed.wav' } };
  const generated = await f.service.generate('studio', { settings, prompt: { arbitrary: {} }, graph: { arbitrary: true } });
  assert.equal(f.stages.length, 1); assert.equal(f.stages[0].assetId, 'bg1'); assert.equal(f.stages[0].environment, f.environment);
  assert.equal(f.stages[0].connection, f.connection); assert.deepEqual(f.requests, ['object_info']);
  const recipe = generated.settings.background;
  assert.deepEqual(recipe, { ...background(), revision: 'verified-index-revision', filename: 'Background.flac' });
  assert.deepEqual(f.posted[0].radio.settings.background, recipe); assert.deepEqual(f.posted[0].graph.extra.awiw_composer.settings.background, recipe);
  assert.equal(Object.values(f.posted[0].prompt).find(node => node.class_type === 'LoadAudio').inputs.audio, STAGED);
  assert.deepEqual(f.schemas.LoadAudio.input.required.audio[0], ['example.wav']);
});

test('invalid settings or output locations fail before background staging or GPU submission', async t => {
  const f = fixture(t);
  for (const values of [{ lines: [] }, { cast: [] }, { folder: '../escape' }, { seed: -1 }, { format: 'unsupported' },
    { background: { ...background(), path: 'C:\\private.wav' } }, { background: { ...background(), volumeDb: 1 } }]) {
    await assert.rejects(f.service.generate('studio', { settings: { ...settingsFixture(), ...values } }), error => error.statusCode === 400);
  }
  assert.equal(f.stages.length, 0); assert.equal(f.posted.length, 0); assert.equal(f.service.isPreparing(), false);
  const root = await temporaryRoot(t), outputFile = join(root, 'not-directory'); await writeFile(outputFile, 'file');
  const blocked = fixture(t, { connection: connectionAt(outputFile) });
  await assert.rejects(blocked.service.generate('studio', { settings: { ...settingsFixture(), background: background() } }),
    error => error.statusCode === 409 && /radio cannot be saved/i.test(error.message) && !/video/i.test(error.message));
  assert.equal(blocked.stages.length, 0); assert.equal(blocked.posted.length, 0); assert.equal(blocked.service.isPreparing(), false);
  const directory = join(root, 'output'); await mkdir(directory); await writeFile(join(directory, 'Radio'), 'file');
  const badChild = fixture(t, { connection: connectionAt(directory) });
  await assert.rejects(badChild.service.generate('studio', { settings: { ...settingsFixture(), folder: 'Radio/Draft', background: background() } }), error => error.statusCode === 409);
  assert.equal(badChild.stages.length, 0); assert.equal(badChild.posted.length, 0);
});

test('offline, missing live schemas, unavailable assets, unsafe staged paths and submission failures clear preparing state', async t => {
  const failure = Object.assign(new Error('Current audio revision is missing'), { statusCode: 409 });
  const cases = [
    [{ connection: { connection: 'offline' } }, false, 409], [{ badSchemas: [] }, false, 409],
    [{ noAssets: true }, true, 409], [{ stageError: failure }, true, 409],
    [{ stageResult: { file: '../external.wav' } }, true, 400],
  ];
  for (const [options, withBackground, statusCode] of cases) {
    const f = fixture(t, options);
    await assert.rejects(f.service.generate('studio', { settings: { ...settingsFixture(), background: withBackground ? background() : null } }), error => error.statusCode === statusCode);
    assert.equal(f.posted.length, 0); assert.equal(f.service.isPreparing(), false);
  }
  const f = fixture(t, { submitError: Object.assign(new Error('Native queue refused'), { statusCode: 503 }) });
  await assert.rejects(f.service.generate('studio', { settings: settingsFixture() }), error => error.statusCode === 503);
  assert.equal(f.service.isPreparing(), false);
});

test('Radio history uses shared owned-job lifecycle adapters while offline, and cannot invoke arbitrary actions', async t => {
  const f = fixture(t); f.connection.connection = 'offline';
  assert.equal((await f.call('jobs')).data.items[0].origin, 'radio'); assert.equal((await f.call('jobs/radio%2D1')).data.promptId, 'radio-1');
  assert.deepEqual(f.jobReads, [['list', 'studio'], ['get', 'studio', 'radio-1']]); assert.deepEqual(f.requests, []);
  await assert.rejects(f.call('jobs/radio-1', 'POST'), error => error.statusCode === 405);
  await assert.rejects(f.call('catalog/radio-1'), error => error.statusCode === 405);
  assert.equal(await f.service.handle({ path: '/api/comfy/environments/studio/radio/reset', method: 'POST' }), null);
  assert.equal(await f.service.handle({ path: '/api/comfy/environments/studio/music/catalog', method: 'GET' }), null);
  await assert.rejects(f.service.handle({ path: '/api/comfy/environments/missing/radio/jobs', method: 'GET' }), error => error.statusCode === 404);
});

test('preparing covers concurrent preflight and staging, close drains them, and no new operation starts after shutdown', async t => {
  const gate = deferred(), entered = deferred(), f = fixture(t, { beforeStage: () => { entered.resolve(); return gate.promise; } });
  const first = f.service.generate('studio', { settings: { ...settingsFixture(), background: background() } });
  const second = f.service.prepare('studio', { settings: { ...settingsFixture(), background: background() } });
  assert.equal(f.service.isPreparing('studio'), true); assert.equal(f.service.isPreparing('other'), false); await entered.promise;
  const closing = f.service.close(); let closed = false; closing.then(() => { closed = true; }); assert.equal(f.service.close(), closing);
  await assert.rejects(f.service.catalog('studio'), error => error.statusCode === 503);
  await assert.rejects(f.call('generate', 'POST', { settings: settingsFixture() }), error => error.statusCode === 503);
  assert.equal(f.service.isPreparing('studio'), true); assert.equal(closed, false); gate.resolve();
  await Promise.all([first, second, closing]); assert.equal(closed, true); assert.equal(f.service.isPreparing(), false); assert.equal(f.posted.length, 1);
});

const fileSignature = info => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].map(String).join(':');
async function assetFixture(t, options = {}) {
  const root = await temporaryRoot(t), assetRoot = join(root, 'assets'), comfy = join(root, 'comfy');
  await mkdir(assetRoot); await mkdir(comfy); await mkdir(join(comfy, 'input'));
  const filename = join(assetRoot, 'Background.flac'); await writeFile(filename, 'registered background audio fixture');
  const asset = { id: 'bg1', root: assetRoot, path: filename, name: 'Background.flac', rootIdentity: 'root-identity', availability: 'available', signature: fileSignature(await stat(filename, { bigint: true })) };
  const audio = { duration: 20, sampleRate: 24000, channels: 1 }, reads = [], handles = [];
  const gallery = {
    async getDeletionAsset(id) { reads.push(['asset', id]); return structuredClone({ ...asset, ...options.assetOverride }); },
    async handle({ method, path }) {
      reads.push([method, path]);
      if (path === '/api/gallery/images/bg1') return { data: { metadata: { audio: options.noMetadata ? null : { ...audio, ...options.audio } } } };
      if (path === '/api/gallery/images/bg1/file') {
        const handle = await open(filename, 'r'); handles.push(handle); await options.afterOpen?.({ asset, filename });
        return { file: { handle, mime: options.mime ?? 'audio/flac' } };
      }
      throw new Error('Unexpected gallery route');
    },
  };
  const environment = { id: 'studio', url: 'http://127.0.0.1:8188', root: comfy }, connection = connectionAt(comfy);
  return { root, comfy, assetRoot, filename, asset, reads, handles, environment, connection, audioAssets: createRadioAudioAssets({ gallery }) };
}

test('registered background import copies a verified immutable revision into a private input folder', async t => {
  const f = await assetFixture(t), staged = await f.audioAssets.stage('bg1', f.environment, f.connection);
  assert.match(staged.file, /^awiw_radio\/[a-f0-9]{64}\.flac$/); assert.equal(staged.revision, staged.file.split('/')[1].slice(0, 64));
  assert.equal(staged.filename, 'Background.flac'); assert.deepEqual(await readFile(join(f.comfy, 'input', staged.file)), await readFile(f.filename));
  assert.deepEqual(await readdir(join(f.comfy, 'input', 'awiw_radio')), [staged.file.split('/')[1]]);
  assert.ok(f.reads.some(read => read[1] === '/api/gallery/images/bg1'));
  for (const handle of f.handles) await assert.rejects(handle.stat(), error => error.code === 'EBADF');
  assert.equal((await f.audioAssets.stage('bg1', f.environment, f.connection)).file, staged.file, 'same revision has the same server-derived destination');
});

test('background import validates decoded duration/memory and source size before copying', async t => {
  for (const options of [{ noMetadata: true }, { audio: { duration: 0 } }, { audio: { duration: 601 } },
    { audio: { duration: Infinity } }, { audio: { sampleRate: NaN } }, { audio: { channels: .5 } },
    { audio: { duration: 600, sampleRate: 192000, channels: 8 } }]) {
    const f = await assetFixture(t, options);
    await assert.rejects(f.audioAssets.stage('bg1', f.environment, f.connection), error => error.statusCode === 413);
    assert.equal(f.handles.length, 0); assert.deepEqual(await readdir(join(f.comfy, 'input', 'awiw_radio')), []);
  }
  const f = await assetFixture(t); const handle = await open(f.filename, 'r+'); await handle.truncate(128 * 1024 * 1024 + 1); await handle.close();
  f.asset.signature = fileSignature(await stat(f.filename, { bigint: true }));
  await assert.rejects(f.audioAssets.stage('bg1', f.environment, f.connection), error => error.statusCode === 413 && /128 MiB/.test(error.message));
  assert.equal(f.handles.length, 0); assert.deepEqual(await readdir(join(f.comfy, 'input', 'awiw_radio')), []);
});

test('background import rejects unregistered, external, changed and redirected sources without leftover copies', async t => {
  for (const options of [{ assetOverride: { availability: 'missing' } }, { assetOverride: { id: 'different' } },
    { assetOverride: { path: '/outside/audio.flac' } }, { mime: 'application/octet-stream' }]) {
    const f = await assetFixture(t, options);
    await assert.rejects(f.audioAssets.stage('bg1', f.environment, f.connection), error => [409, 413].includes(error.statusCode));
    assert.deepEqual(await readdir(join(f.comfy, 'input', 'awiw_radio')), []);
    for (const handle of f.handles) await assert.rejects(handle.stat(), error => error.code === 'EBADF');
  }
  const changed = await assetFixture(t, { afterOpen: ({ asset }) => { asset.signature = 'changed-index-revision'; } });
  await assert.rejects(changed.audioAssets.stage('bg1', changed.environment, changed.connection), error => error.statusCode === 409);
  assert.deepEqual(await readdir(join(changed.comfy, 'input', 'awiw_radio')), [], 'copy and temporary file are removed if the indexed revision changes before completion');
  const f = await assetFixture(t);
  await assert.rejects(f.audioAssets.stage('../bg1', f.environment, f.connection), error => error.statusCode === 400);
  await assert.rejects(f.audioAssets.stage('bg1', { ...f.environment, url: 'https://example.com' }, f.connection), error => error.statusCode === 409);
  const unrelated = structuredClone(f.connection); unrelated.system.system.argv[0] = join(f.root, 'elsewhere', 'main.py');
  await assert.rejects(f.audioAssets.stage('bg1', f.environment, unrelated), error => error.statusCode === 409);
  const linked = join(f.root, 'linked-input');
  await symlink(join(f.comfy, 'input'), linked, process.platform === 'win32' ? 'junction' : 'dir');
  const redirected = structuredClone(f.connection); redirected.system.system.argv.push('--input-directory', linked);
  await assert.rejects(f.audioAssets.stage('bg1', f.environment, redirected), error => error.statusCode === 403);
});

test('Radio shares owned-job cancellation, busy memory guards, playable output caching and restart persistence', { timeout: 30000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-radio-runner-')), schemas = schemasFixture(), posted = [], nativeCalls = [], records = {}, pending = new Set(), sockets = [];
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
  const schemaGate = deferred(), schemaEntered = deferred(), previousWebSocket = globalThis.WebSocket;
  let pauseSchema = true, outputReads = 0, service;
  globalThis.WebSocket = class extends EventTarget {
    readyState = 1;
    constructor() { super(); sockets.push(this); }
    close() { this.readyState = 3; }
    emit(type, data) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type, data }) })); }
  };
  const audioBytes = Buffer.concat([Buffer.from('fLaC'), Buffer.alloc(1024, 0x61)]);
  const remote = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost'), chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    nativeCalls.push({ path: url.pathname, method: req.method, body });
    res.setHeader('Content-Type', 'application/json'); const reply = value => res.end(JSON.stringify(value));
    if (url.pathname === '/system_stats') return reply({ system: { comfyui_version: 'fixture' }, devices: [] });
    if (url.pathname === '/object_info') {
      if (pauseSchema) { schemaEntered.resolve(); await schemaGate.promise; }
      return reply(schemas);
    }
    if (url.pathname === '/prompt') { const id = 'radio-' + (posted.length + 1); posted.push(body); pending.add(id); return reply({ prompt_id: id, number: posted.length }); }
    if (url.pathname === '/queue') return reply({ queue_running: [], queue_pending: [...pending].map((id, i) => [i + 1, id]) });
    if (url.pathname.startsWith('/api/jobs/') && url.pathname.endsWith('/cancel')) {
      const id = url.pathname.split('/')[3]; assert.ok(pending.has(id)); pending.delete(id); return reply({ cancelled: true });
    }
    if (url.pathname.startsWith('/history')) { const id = url.pathname.split('/')[2]; return reply(id ? records[id] ? { [id]: records[id] } : {} : records); }
    if (url.pathname === '/free') return reply({});
    if (url.pathname === '/view') { outputReads++; assert.equal(url.searchParams.get('filename'), 'drama.flac'); res.setHeader('Content-Type', 'audio/flac'); return res.end(audioBytes); }
    res.statusCode = 404; reply({});
  });
  await listenForFetch(remote);
  t.after(async () => {
    pauseSchema = false; schemaGate.resolve(); await service?.close(); globalThis.WebSocket = previousWebSocket;
    remote.closeAllConnections(); await new Promise(done => remote.close(done));
    await rm(directory, { recursive: true, force: true });
  });
  service = await createComfyService({ dataDir: directory });
  const environment = (await service.handle({ method: 'POST', path: '/api/comfy/environments', body: { name: 'Radio fixture', url: `http://127.0.0.1:${remote.address().port}` } })).data;
  const base = `/api/comfy/environments/${environment.id}`;
  const call = (suffix, body) => service.handle({ method: body ? 'POST' : 'GET', path: base + suffix, body });
  const settings = settingsFixture(), original = structuredClone(settings), generation = call('/radio/generate', { settings });
  await schemaEntered.promise;
  assert.equal((await call('/memory/release', {})).status, 409, 'speech preparation must be protected before its native queue entry exists');
  assert.equal(nativeCalls.filter(call => call.path === '/free').length, 0);
  pauseSchema = false; schemaGate.resolve();
  const submitted = await generation; assert.equal(submitted.status, 202); assert.equal(submitted.data.job.origin, 'composer-radio');
  assert.deepEqual(submitted.data.job.settings, original);
  assert.equal(posted[0].extra_data.extra_pnginfo.workflow.extra.awiw_composer.kind, 'radio');
  settings.lines[0].text = 'Edited after generation';
  assert.equal((await call('/memory/release', {})).status, 409, 'queued speech also prevents cache release');
  const started = '2026-09-30T00:00:00.000Z', finished = '2026-09-30T00:00:15.000Z';
  sockets.at(-1).emit('execution_start', { prompt_id: 'radio-1', timestamp: Date.parse(started) });
  records['radio-1'] = { status: { completed: true, status_str: 'success', messages: [
    ['execution_start', { timestamp: Date.parse(started) }], ['execution_success', { timestamp: Date.parse(finished) }],
  ] }, outputs: { '2': { audio: [{ filename: 'drama.flac', subfolder: 'AWIW/Radio', type: 'output' }] } } }; pending.delete('radio-1');
  const list = (await call('/radio/jobs')).data.items;
  assert.equal(list[0].status, 'complete'); assert.equal(list[0].files[0].kind, 'audio'); assert.equal(list[0].graph, undefined);
  const detail = (await call('/radio/jobs/radio-1')).data;
  assert.deepEqual(detail.settings, original); assert.equal(detail.startedAt, started); assert.ok(detail.graph.nodes.length);
  await assert.rejects(call('/music/jobs/radio-1'), error => error.statusCode === 404);
  await assert.rejects(call('/radio/jobs/not-owned'), error => error.statusCode === 404);
  const query = new URLSearchParams({ promptId: 'radio-1', index: '0' });
  const output = await service.handle({ method: 'GET', path: base + '/output', query });
  assert.equal(output.file.mime, 'audio/flac'); assert.deepEqual(await output.file.handle.readFile(), audioBytes); await output.file.handle.close();
  assert.equal((await call('/memory/release', {})).status, 200);
  assert.deepEqual(nativeCalls.find(call => call.path === '/free').body, { unload_models: true, free_memory: true });
  const second = await call('/radio/generate', { settings: settingsFixture() }); assert.equal(second.data.job.promptId, 'radio-2');
  await assert.rejects(call('/cancel', { promptId: 'not-owned' }), error => error.statusCode === 403);
  const canceled = (await call('/cancel', { promptId: 'radio-2' })).data;
  assert.equal(canceled.requested, true); assert.equal(canceled.job.status, 'canceled'); assert.equal(canceled.job.origin, 'composer-radio');
  assert.deepEqual(nativeCalls.filter(call => call.path.endsWith('/cancel')).map(call => call.path), ['/api/jobs/radio-2/cancel']);
  assert.equal(nativeCalls.some(call => call.path === '/interrupt'), false, 'cancel must never issue a global interruption');
  assert.equal((await call('/radio/jobs/radio-2')).data.status, 'canceled');
  await service.close(); service = await createComfyService({ dataDir: directory });
  const restored = (await call('/radio/jobs/radio-1')).data; assert.deepEqual(restored.settings, original); assert.deepEqual(restored.files, detail.files);
  const cached = await service.handle({ method: 'GET', path: base + '/output', query });
  assert.deepEqual(await cached.file.handle.readFile(), audioBytes); await cached.file.handle.close(); assert.equal(outputReads, 1);
  const state = JSON.parse(await readFile(join(directory, 'comfy', 'state.json'), 'utf8'));
  assert.deepEqual(state.jobs.map(job => job.origin), ['composer-radio', 'composer-radio']);
});
