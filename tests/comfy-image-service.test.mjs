import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { createComfyService } from '../backend/comfy.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { imageFixtureSchemas, imageFixtureSnapshot } from './helpers/comfy-image-fixture.mjs';
import { imageOutputLocation } from '../backend/comfy-image-service.mjs';

const settings = () => ({ recipeId: 'sdxl-checkpoint', modelName: 'sdxl.safetensors', prompt: 'A quiet forest 한글', negativePrompt: 'blur',
  generation: { seed: 42, steps: 12, cfg: 6, sampler: 'euler', scheduler: 'normal' }, output: { format: 'png', quality: 95, embedWorkflow: true } });

function previewPacket(promptId, nodeId) {
  const metadata = Buffer.from(JSON.stringify({ prompt_id: promptId, node_id: nodeId, image_type: 'image/jpeg' }));
  const head = Buffer.alloc(8); head.writeUInt32BE(4, 0); head.writeUInt32BE(metadata.length, 4);
  return Buffer.concat([head, metadata, Buffer.from([255, 216, 255, 224, 1, 2, 255, 217])]);
}

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-image-service-'));
  const OriginalWebSocket = globalThis.WebSocket, sockets = [];
  globalThis.WebSocket = class extends EventTarget {
    readyState = 1;
    constructor(url) { super(); this.url = url; sockets.push(this); }
    send(data) { this.sent = data; }
    close() { this.readyState = 3; }
    emit(type, data) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type, data }) })); }
  };
  const schemas = imageFixtureSchemas(), snapshot = imageFixtureSnapshot();
  const posted = [], cancellations = [], deletes = [], records = {}, historyRequests = [], viewRequests = [];
  const removed = new Set();
  let offline = false, missingPack = false, mode = 'queued', targetedCancel = true, earlyEvents = null, outputFailure = false, viewHold = null, modelFailure = false;
  let baseImage = { buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2]), mime: 'image/png' };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost'); let body = '';
    for await (const chunk of req) body += chunk;
    body = body ? JSON.parse(body) : {};
    res.setHeader('Content-Type', 'application/json');
    const reply = value => res.end(JSON.stringify(value));
    if (offline) { res.statusCode = 503; return reply({ error: 'offline' }); }
    if (url.pathname === '/system_stats') return reply({ system: { comfyui_version: 'fixture' }, devices: [] });
    if (url.pathname === '/object_info') return reply(schemas);
    if (url.pathname === '/anythingwhatiwant/model-studio') {
      if (missingPack) { res.statusCode = 404; return reply({}); }
      return reply(snapshot);
    }
    if (url.pathname === '/prompt') {
      posted.push(body); const promptId = `image-${posted.length}`;
      if (modelFailure) { res.statusCode = 400; return reply({ error: { message: 'The selected encoder is incompatible with the diffusion model.' },
        node_errors: { '1': { errors: [{ type: 'model_incompatible', message: 'Wrong encoder architecture' }] } } }); }
      earlyEvents?.(promptId, sockets.at(-1));
      return reply({ prompt_id: promptId, number: posted.length });
    }
    if (url.pathname === '/queue') {
      if (req.method === 'POST') { deletes.push(body); for (const id of body.delete || []) removed.add(id); return reply({}); }
      const jobs = posted.map((_, index) => [index + 1, `image-${index + 1}`]).filter(row => !records[row[1]] && !removed.has(row[1]));
      return reply({ queue_running: mode === 'running' ? jobs : [], queue_pending: [[0, 'outside-awiw'], ...(mode === 'queued' ? jobs : [])] });
    }
    if (/^\/api\/jobs\/[^/]+\/cancel$/.test(url.pathname)) {
      if (!targetedCancel) { res.statusCode = 404; return reply({}); }
      cancellations.push(url.pathname); if (mode === 'queued') removed.add(url.pathname.split('/')[3]); return reply({ cancelled: true });
    }
    if (url.pathname.startsWith('/history')) {
      historyRequests.push(url.pathname);
      const id = url.pathname.split('/')[2]; return reply(id ? (records[id] ? { [id]: records[id] } : {}) : records);
    }
    if (url.pathname === '/view') {
      viewRequests.push(Object.fromEntries(url.searchParams));
      await viewHold?.();
      if (outputFailure) { res.statusCode = 404; return reply({ error: { message: 'The result was removed from ComfyUI.' } }); }
      if (url.searchParams.get('filename') === 'base.png') {
        assert.equal(url.searchParams.get('type'), 'temp');
        res.setHeader('Content-Type', baseImage.mime); return res.end(baseImage.buffer);
      }
      assert.equal(url.searchParams.get('filename'), 'result.png');
      res.setHeader('Content-Type', 'image/png'); return res.end(Buffer.from([137, 80, 78, 71]));
    }
    res.statusCode = 404; reply({});
  });
  await listenForFetch(server);
  let service = await createComfyService({ dataDir: directory });
  const environment = (await service.handle({ method: 'POST', path: '/api/comfy/environments', body: { name: 'Image fixture', url: `http://127.0.0.1:${server.address().port}` } })).data;
  const base = `/api/comfy/environments/${environment.id}`;
  const call = (suffix, body, method = body ? 'POST' : 'GET', query) => service.handle({ method, path: base + suffix, body, query });
  t.after(async () => {
    await service.close(); globalThis.WebSocket = OriginalWebSocket;
    server.closeAllConnections(); await new Promise(done => server.close(done));
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    await rm(directory, { recursive: true, force: true });
  });
  return { call, posted, cancellations, deletes, records, historyRequests, viewRequests, directory, environment, schemas, snapshot,
    get service() { return service; },
    async restart(editState) { await service.close(); if (editState) { const path = join(directory, 'comfy', 'state.json'), saved = JSON.parse(await readFile(path, 'utf8')); editState(saved); await writeFile(path, JSON.stringify(saved)); } service = await createComfyService({ dataDir: directory }); },
    mode(value) { mode = value; }, offline(value = true) { offline = value; }, missingPack(value = true) { missingPack = value; }, targetedCancel(value) { targetedCancel = value; },
    modelFailure(value = true) { modelFailure = value; },
    earlyEvents(callback) { earlyEvents = callback; }, outputFailure(value = true) { outputFailure = value; },
    holdView(callback) { viewHold = callback; }, baseImage(value) { baseImage = value; },
    emit(type, data) { sockets.at(-1).emit(type, data); },
    get socket() { return sockets.at(-1); },
    finish(id = 'image-1', status = { completed: true, status_str: 'success', messages: [] }) {
      records[id] = { prompt: [1, id, posted[Number(id.split('-')[1]) - 1]?.prompt], status,
        outputs: { '8': { images: [{ filename: 'result.png', subfolder: 'AWIW', type: 'output' }, { filename: '../invalid.png', type: 'output' }] } } };
    },
  };
}

function installManualBundle(f) {
  const selections = { modelName: 'custom/user-model.safetensors', clipName1: 'custom/user-encoder.safetensors',
    clipName2: 'custom/user-encoder-2.safetensors', vaeName: 'custom/user-vae.safetensors' };
  for (const [key, asset, slot] of [['modelName', 'diffusion_models', 'diffusion_name'], ['clipName1', 'text_encoders', 'clip_name1'],
    ['clipName2', 'text_encoders', 'clip_name2'], ['vaeName', 'vae', 'vae_name']]) {
    f.snapshot.assets[asset].push(selections[key]);
    const spec = f.schemas.Anythingwhatiwant_ModelStudio.input.required[slot];
    spec[1].options.push(selections[key]);
  }
  return selections;
}

test('Image prepare and generate use complete manual files when the recommended preset is absent', async t => {
  const f = await fixture(t), selections = installManualBundle(f);
  f.snapshot.profiles = f.snapshot.profiles.filter(profile => profile.id !== 'builtin:flux1-dev');
  const recipe = (await f.call('/image/catalog')).data.recipes.find(recipe => recipe.id === 'flux1-dev');
  assert.equal(recipe.available, true); assert.equal(recipe.setupRequired, true); assert.equal(recipe.manualReady, true);
  await assert.rejects(f.call('/image/prepare', { settings: { recipeId: 'flux1-dev', prompt: 'A calm robot' } }), /Choose every/);
  assert.equal(f.posted.length, 0);
  const input = { recipeId: 'flux1-dev', prompt: 'A calm robot', ...selections };
  const prepared = (await f.call('/image/prepare', { settings: input })).data;
  const generated = (await f.call('/image/generate', { settings: input })).data;
  assert.equal(f.posted.length, 1); assert.equal(f.posted[0].prompt['1'].inputs.preset_id, 'manual');
  assert.equal(f.posted[0].prompt['1'].inputs.diffusion_name, selections.modelName);
  assert.equal(f.posted[0].prompt['1'].inputs.clip_name2, selections.clipName2);
  assert.deepEqual(normalizeWorkflow(generated.graph, f.schemas).prompt, f.posted[0].prompt);
  for (const key of Object.keys(selections)) assert.equal(generated.settings[key], selections[key]);
  input.modelName = 'mutated'; input.clipName1 = 'mutated';
  const job = (await f.call('/image/jobs/image-1')).data;
  assert.deepEqual(job.graph.extra.awiw_composer.model_bundle, prepared.graph.extra.awiw_composer.model_bundle);
  assert.equal(job.settings.modelName, selections.modelName); assert.equal(job.settings.clipName1, selections.clipName1);
  f.finish(); await f.restart();
  const restored = (await f.call('/image/jobs/image-1')).data;
  assert.equal(restored.settings.modelName, selections.modelName);
  assert.deepEqual(restored.graph.extra.awiw_composer.components.map(component => component.name), Object.values(selections));
});

test('MCP image adapter reuses the native single-image recipe and durable job instead of accepting graphs', async t => {
  const f = await fixture(t), requestId = '019a021b-65db-7000-8000-333333333333';
  const { output: _output, ...mcpSettings } = settings();
  const body = { requestId, name: 'MCP integration image', settings: mcpSettings };
  const first = (await f.call('/mcp-image/generate', body)).data;
  assert.equal(first.status, 'queued'); assert.equal(first.reused, false); assert.equal(first.promptId, 'image-1');
  assert.equal(f.posted.length, 1);
  const latent = Object.values(f.posted[0].prompt).find(node => node.class_type === 'Anythingwhatiwant_EmptyLatentStudio');
  assert.equal(latent.inputs.batch_size, 1);
  const archive = Object.values(f.posted[0].prompt).find(node => node.class_type === 'Anythingwhatiwant_GenerationArchive');
  assert.match(archive.inputs.filename_prefix, /^MCP Images\//);
  assert.doesNotMatch(JSON.stringify(first), /class_type|filename_prefix|raw graph/);
  f.finish();
  const completed = (await f.call('/mcp-image/jobs/' + requestId)).data;
  assert.equal(completed.status, 'complete'); assert.equal(completed.outputs[0].filename, 'result.png');
  await f.restart();
  const repeated = (await f.call('/mcp-image/generate', body)).data;
  assert.equal(repeated.reused, true); assert.equal(repeated.promptId, 'image-1'); assert.equal(f.posted.length, 1);
  await assert.rejects(f.call('/mcp-image/generate', { ...body, workflow: {} }), { statusCode: 400 });
});

test('manual selection is revalidated against the current slot catalog and native incompatibility never retries a default', async t => {
  const f = await fixture(t), selections = installManualBundle(f), { clipName2, ...single } = selections;
  const input = { recipeId: 'krea2-turbo', prompt: 'A calm robot', ...single };
  await f.call('/image/prepare', { settings: input });
  f.schemas.Anythingwhatiwant_ModelStudio.input.required.clip_name1[1].options = ['clip-krea.safetensors'];
  await assert.rejects(f.call('/image/generate', { settings: input }), /installed text encoder/);
  assert.equal(f.posted.length, 0);
  f.schemas.Anythingwhatiwant_ModelStudio.input.required.clip_name1[1].options.push(single.clipName1);
  f.modelFailure();
  await assert.rejects(f.call('/image/generate', { settings: input }), error => error.statusCode === 400 && /incompatible/.test(error.message));
  assert.equal(f.posted.length, 1); assert.equal(f.posted[0].prompt['1'].inputs.diffusion_name, single.modelName);
  assert.equal(f.posted[0].prompt['1'].inputs.clip_name1, single.clipName1);
  assert.equal((await f.call('/image/jobs')).data.items.length, 0, 'failed submission has no fabricated successful job');
});

test('Image catalog and prepare keep a wireless editable graph with exact executable inputs without submitting', async t => {
  const f = await fixture(t), catalog = (await f.call('/image/catalog')).data;
  assert.equal(catalog.environment.connection, 'connected');
  assert.ok(catalog.recipes.find(recipe => recipe.id === 'sdxl-checkpoint').available);
  assert.deepEqual(catalog.options.loras, ['watercolor.safetensors']);
  const prepared = (await f.call('/image/prepare', { settings: settings() })).data;
  assert.equal(Object.values(prepared.prompt).find(node => node.class_type === 'Anythingwhatiwant_SamplerStudio').inputs.preview_enabled, true, 'The image sampler requests native previews when the launch policy enables them');
  assert.deepEqual(prepared.graph.links, []); assert.equal(f.posted.length, 0);
  const translated = normalizeWorkflow(prepared.graph, f.schemas).prompt;
  for (const [id, node] of Object.entries(prepared.prompt)) assert.deepEqual(translated[id].inputs, node.inputs, `${id} editable graph keeps the executed values`);
  assert.deepEqual(prepared.prompt['5'].inputs.model, ['2', 0]);
  assert.equal(prepared.settings.generation.seed, 42);
  delete f.schemas.Anythingwhatiwant_SeedMemory;
  assert.equal((await f.call('/image/catalog')).data.recipes[0].available, false);
  await assert.rejects(f.call('/image/generate', { settings: settings() }), error => error.statusCode === 400 && /missing|unavailable|Install/i.test(error.message));
  assert.equal(f.posted.length, 0);
});

test('Image generation snapshots settings and graph, ignores injected prompts and scopes job details', async t => {
  const f = await fixture(t), input = settings();
  const result = await f.call('/image/generate', { settings: input, prompt: { evil: { class_type: 'NotAllowed', inputs: {} } } });
  assert.equal(result.status, 202); assert.equal(result.data.prompt_id, 'image-1');
  assert.ok(f.posted[0].client_id); assert.equal(f.posted[0].prompt.evil, undefined);
  const archivedGraph=f.posted[0].extra_data.extra_pnginfo.workflow;
  assert.deepEqual(archivedGraph.links,[]);
  assert.deepEqual(normalizeWorkflow(archivedGraph,f.schemas).prompt,f.posted[0].prompt,
    'the actual saved PNG workflow keeps wireless authoring and reproduces every submitted input');
  input.prompt = 'mutated'; input.generation.seed = 999;
  const job = (await f.call('/image/jobs/image-1')).data;
  assert.equal(job.settings.prompt, 'A quiet forest 한글'); assert.equal(job.settings.generation.seed, 42);
  assert.ok(job.graph.nodes.length); assert.ok(job.prompt['1']); assert.equal(job.origin, 'composer-image');
  const listed = (await f.call('/image/jobs')).data.items[0];
  assert.equal(listed.graph, undefined); assert.equal(listed.prompt, undefined); assert.equal(listed.settings.generation.seed, 42);
  await assert.rejects(f.call('/image/jobs/outside-awiw'), error => error.statusCode === 404);
  const state = JSON.parse(await readFile(join(f.directory, 'comfy', 'state.json'), 'utf8'));
  assert.deepEqual(state.jobs[0].settings, job.settings); assert.deepEqual(state.jobs[0].graph, job.graph);
});

test('native preview negotiation and owned frame delivery stay ephemeral and clear on terminal execution', async t => {
  const f = await fixture(t);
  await f.call('/image/generate', { settings: settings() });
  f.mode('running');
  assert.equal(f.socket.binaryType, 'arraybuffer');
  f.socket.dispatchEvent(new Event('open'));
  assert.deepEqual(JSON.parse(f.socket.sent), { type: 'feature_flags', data: { supports_preview_metadata: true } });
  f.emit('execution_start', { prompt_id: 'image-1' });
  f.emit('progress', { prompt_id: 'image-1', node: '5', value: 1, max: 12 });
  f.socket.dispatchEvent(new MessageEvent('message', { data: previewPacket('outside-awiw', '5') }));
  assert.equal((await f.call('/image/jobs/image-1')).data.preview, undefined);
  f.socket.dispatchEvent(new MessageEvent('message', { data: previewPacket('image-1', '5') }));
  const job = (await f.call('/image/jobs/image-1')).data;
  assert.equal(job.preview.promptId, 'image-1');
  const route = new URL(job.preview.url, 'http://localhost');
  const frame = await f.call('/preview', undefined, 'GET', route.searchParams);
  assert.equal(frame.mime, 'image/jpeg'); assert.ok(Buffer.isBuffer(frame.buffer));
  assert.equal((await f.call('/image/jobs')).data.items[0].preview.revision, job.preview.revision);
  assert.equal(JSON.parse(await readFile(join(f.directory, 'comfy', 'state.json'), 'utf8')).jobs[0].preview, undefined);
  await assert.rejects(f.call('/preview', undefined, 'GET', new URLSearchParams({ promptId: 'outside-awiw', revision: job.preview.revision })), error => error.statusCode === 404);
  f.emit('execution_success', { prompt_id: 'image-1' });
  f.socket.dispatchEvent(new MessageEvent('message', { data: previewPacket('image-1', '5') }));
  assert.equal((await f.call('/image/jobs/image-1')).data.preview, undefined);
  await assert.rejects(f.call('/preview', undefined, 'GET', route.searchParams), error => error.statusCode === 404);
});

test('decoded base images are proxied during optional processing and terminal history lag without creating outputs', async t => {
  const f = await fixture(t);
  await f.call('/image/generate', { settings: { ...settings(), includeUpscale: true, upscale: { target: '2k' } } });
  const nodeId = name => Object.entries(f.posted[0].prompt).find(([, entry]) => entry.class_type === `Anythingwhatiwant_${name}`)[0];
  const output = { image_preview_images: [{ filename: 'base.png', subfolder: '', type: 'temp' }] };
  f.mode('running'); f.emit('execution_start', { prompt_id: 'image-1' });
  f.emit('executed', { prompt_id: 'outside-awiw', node: nodeId('ImagePreview'), output });
  f.emit('executed', { prompt_id: 'image-1', node: nodeId('SamplerStudio'), output });
  assert.equal((await f.call('/image/jobs/image-1')).data.basePreview, undefined);
  f.emit('executed', { prompt_id: 'image-1', node: nodeId('ImagePreview'), output });
  f.emit('executing', { prompt_id: 'image-1', node: nodeId('UpscaleStudio') });
  const job = (await f.call('/image/jobs/image-1')).data;
  assert.equal(job.stage.id, 'upscaling'); assert.equal(job.files.length, 0);
  assert.equal(job.basePreview.kind, 'base'); assert.equal(job.basePreview.promptId, 'image-1');
  assert.equal((await f.call('/image/jobs')).data.items[0].basePreview.revision, job.basePreview.revision);
  const query = new URL(job.basePreview.url, 'http://localhost').searchParams;
  const frame = await f.call('/preview', undefined, 'GET', query);
  assert.equal(frame.mime, 'image/png'); assert.equal(frame.kind, 'base'); assert.equal(frame.buffer.length, 10);
  assert.deepEqual(f.viewRequests, [{ filename: 'base.png', subfolder: '', type: 'temp' }]);
  f.emit('execution_success', { prompt_id: 'image-1' });
  const finishing = (await f.call('/image/jobs/image-1')).data;
  assert.equal(finishing.status, 'complete'); assert.ok(finishing.basePreview); assert.equal(finishing.files.length, 0);
  assert.equal((await f.call('/preview', undefined, 'GET', query)).mime, 'image/png');
  const saved = JSON.parse(await readFile(join(f.directory, 'comfy', 'state.json'), 'utf8')).jobs[0];
  assert.equal(saved.basePreview, undefined); assert.equal(saved.preview, undefined); assert.equal(saved.files.length, 0);
  f.finish(); f.records['image-1'].outputs[nodeId('ImagePreview')] = output;
  const final = (await f.call('/image/jobs/image-1')).data;
  assert.equal(final.basePreview, undefined); assert.equal(final.files.filter(file => file.type === 'output').length, 1);
  await assert.rejects(f.call('/preview', undefined, 'GET', query), error => error.statusCode === 404);
});

test('base preview reads disappear on disconnect and cancellation and reject unsafe native temp descriptors', async t => {
  const f = await fixture(t); await f.call('/image/generate', { settings: settings() }); f.mode('running');
  const node = Object.entries(f.posted[0].prompt).find(([, entry]) => entry.class_type === 'Anythingwhatiwant_ImagePreview')[0];
  const emit = filename => f.emit('executed', { prompt_id: 'image-1', node, output: { image_preview_images: [{ filename, type: 'temp' }] } });
  f.emit('execution_start', { prompt_id: 'image-1' }); emit('../base.png');
  assert.equal((await f.call('/image/jobs/image-1')).data.basePreview, undefined);
  emit('base.png'); const first = (await f.call('/image/jobs/image-1')).data.basePreview;
  f.socket.dispatchEvent(new Event('close'));
  await assert.rejects(f.call('/preview', undefined, 'GET', new URL(first.url, 'http://localhost').searchParams), error => error.statusCode === 404);
  f.emit('progress', { prompt_id: 'image-1', node: '5', value: 1, max: 12 }); emit('base.png');
  assert.ok((await f.call('/image/jobs/image-1')).data.basePreview);
  await f.call('/cancel', { promptId: 'image-1' }); emit('base.png');
  assert.equal((await f.call('/image/jobs/image-1')).data.basePreview, undefined);
});

test('concurrent base reads share a bounded upstream request and discard a result canceled while loading', async t => {
  const f = await fixture(t); await f.call('/image/generate', { settings: settings() }); f.mode('running');
  const node = Object.entries(f.posted[0].prompt).find(([, entry]) => entry.class_type === 'Anythingwhatiwant_ImagePreview')[0];
  f.emit('execution_start', { prompt_id: 'image-1' });
  f.emit('executed', { prompt_id: 'image-1', node, output: { image_preview_images: [{ filename: 'base.png', type: 'temp' }] } });
  const job = (await f.call('/image/jobs/image-1')).data, query = new URL(job.basePreview.url, 'http://localhost').searchParams;
  let release; const blocked = new Promise(resolve => { release = resolve; }); f.holdView(() => blocked);
  const requests = [f.call('/preview', undefined, 'GET', query), f.call('/preview', undefined, 'GET', query)];
  const results = Promise.allSettled(requests);
  for (let attempt = 0; attempt < 100 && !f.viewRequests.length; attempt++) await pause(2);
  assert.equal(f.viewRequests.length, 1, 'both reads use the same owned temporary-image request');
  await f.call('/cancel', { promptId: 'image-1' }); release();
  for (const result of await results) { assert.equal(result.status, 'rejected'); assert.equal(result.reason.statusCode, 404); }
});

test('the base proxy rejects an upstream MIME mismatch instead of returning provider HTML as pixels', async t => {
  const f = await fixture(t); await f.call('/image/generate', { settings: settings() }); f.mode('running');
  const node = Object.entries(f.posted[0].prompt).find(([, entry]) => entry.class_type === 'Anythingwhatiwant_ImagePreview')[0];
  f.emit('execution_start', { prompt_id: 'image-1' });
  f.emit('executed', { prompt_id: 'image-1', node, output: { image_preview_images: [{ filename: 'base.png', type: 'temp' }] } });
  const job = (await f.call('/image/jobs/image-1')).data, query = new URL(job.basePreview.url, 'http://localhost').searchParams;
  f.baseImage({ buffer: Buffer.from('<html>error</html>'), mime: 'image/png' });
  await assert.rejects(f.call('/preview', undefined, 'GET', query), error => error.statusCode === 502);
  f.baseImage({ buffer: Buffer.from([255, 216, 255, 224]), mime: 'image/jpeg' });
  assert.equal((await f.call('/preview', undefined, 'GET', query)).mime, 'image/jpeg', 'a later valid retry remains available');
});

test('external execution and disconnected websocket cannot leave a legacy frame attributed to the current job', async t => {
  const f = await fixture(t); await f.call('/image/generate', { settings: settings() });
  f.mode('running');
  f.emit('execution_start', { prompt_id: 'image-1' });
  f.emit('progress', { prompt_id: 'image-1', node: '5', value: 1, max: 12 });
  const legacy = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 255, 216, 255, 224]);
  f.socket.dispatchEvent(new MessageEvent('message', { data: legacy }));
  assert.ok((await f.call('/image/jobs/image-1')).data.preview);
  f.emit('execution_start', { prompt_id: 'outside-awiw' });
  f.socket.dispatchEvent(new MessageEvent('message', { data: legacy }));
  assert.equal((await f.call('/image/jobs/image-1')).data.preview, undefined);
  f.emit('progress', { prompt_id: 'image-1', node: '5', value: 2, max: 12 });
  f.socket.dispatchEvent(new MessageEvent('message', { data: legacy }));
  assert.ok((await f.call('/image/jobs/image-1')).data.preview);
  f.socket.dispatchEvent(new Event('close'));
  f.socket.dispatchEvent(new MessageEvent('message', { data: legacy }));
  assert.equal((await f.call('/image/jobs/image-1')).data.preview, undefined);
});

test('preview reads reject mutated queries, superseded sockets and packets after a targeted cancellation request', async t => {
  const f = await fixture(t); await f.call('/image/generate', { settings: settings() }); f.mode('running');
  f.emit('execution_start', { prompt_id: 'image-1' }); f.emit('progress', { prompt_id: 'image-1', node: '5', value: 1, max: 12 });
  f.socket.dispatchEvent(new MessageEvent('message', { data: previewPacket('image-1', '5') }));
  const preview = (await f.call('/image/jobs/image-1')).data.preview, query = new URL(preview.url, 'http://localhost').searchParams;
  await assert.rejects(f.call('/preview', {}, 'POST', query), error => error.statusCode === 405);
  const repeated = new URLSearchParams(query); repeated.append('promptId', 'outside');
  await assert.rejects(f.call('/preview', undefined, 'GET', repeated), error => error.statusCode === 400);
  const retired = f.socket; retired.close(); await f.call('/check', {});
  assert.notEqual(f.socket, retired);
  retired.emit('progress', { prompt_id: 'image-1', node: '5', value: 2, max: 12 });
  retired.dispatchEvent(new MessageEvent('message', { data: previewPacket('image-1', '5') }));
  assert.equal((await f.call('/image/jobs/image-1')).data.preview, undefined);
  f.emit('progress', { prompt_id: 'image-1', node: '5', value: 2, max: 12 });
  f.socket.dispatchEvent(new MessageEvent('message', { data: previewPacket('image-1', '5') }));
  assert.ok((await f.call('/image/jobs/image-1')).data.preview);
  await f.call('/cancel', { promptId: 'image-1' });
  f.emit('progress', { prompt_id: 'image-1', node: '5', value: 3, max: 12 });
  f.socket.dispatchEvent(new MessageEvent('message', { data: previewPacket('image-1', '5') }));
  assert.equal((await f.call('/image/jobs/image-1')).data.preview, undefined);
});

test('Image output folders reach the native archive and survive job storage and restart', async t => {
  const f = await fixture(t), input = settings();
  input.output.subfolder = '여행\\Portraits';
  const result = (await f.call('/image/generate', { settings: input })).data;
  assert.equal(result.settings.output.subfolder, '여행/Portraits');
  assert.equal(f.posted[0].prompt['8'].inputs.filename_prefix, '여행/Portraits/%time:HHmmss%_Generation');
  assert.equal(f.posted[0].extra_data.extra_pnginfo.workflow.extra.awiw_composer.settings.output.subfolder, '여행/Portraits');
  f.finish();
  await f.call('/image/jobs/image-1');
  await f.restart();
  const job = (await f.call('/image/jobs/image-1')).data;
  assert.equal(job.settings.output.subfolder, '여행/Portraits');
  assert.equal(job.graph.extra.awiw_template.output.subfolder, '여행/Portraits');
  for (const subfolder of ['../outside', 'C:\\outside', '/outside']) {
    input.output.subfolder = subfolder;
    await assert.rejects(f.call('/image/generate', { settings: input }), error => error.code === 'invalid_output' && error.statusCode === 400);
  }
  assert.equal(f.posted.length, 1, 'invalid folders never reach the Comfy prompt queue');
});

test('output root metadata uses live launch arguments and does not guess an unresolved or remote filesystem', () => {
  const environment = { url: 'http://127.0.0.1:8188', root: 'C:\\WrongPresetRoot' };
  const location = (argv, os = 'win32', env = environment) => imageOutputLocation(env, { system: { system: { argv, os } } });
  assert.deepEqual(location(['C:\\ComfyUI\\main.py', '--output-directory', 'D:\\Output_Backup']), {
    root: 'D:\\Output_Backup', source: 'live-output-argument', browseable: process.platform === 'win32', maxSubfolderLength: 180,
  });
  assert.equal(location(['C:\\ComfyUI\\main.py', '--output-directory=D:\\Images']).root, 'D:\\Images');
  assert.equal(location(['C:\\ComfyUI\\main.py', '--base-directory=D:\\ComfyBase']).root, 'D:\\ComfyBase\\output');
  assert.equal(location(['C:\\ComfyUI\\main.py']).root, 'C:\\ComfyUI\\output');
  assert.equal(location(['/srv/comfy/main.py', '--output-directory=/mnt/images'], 'posix').root, '/mnt/images');
  assert.equal(location(['/srv/comfy/main.py'], 'posix', { url: 'http://other-pc:8188' }).browseable, false);
  for (const os of ['linux', 'darwin', 'unknown']) {
    assert.equal(location(['/srv/comfy/main.py'], os).browseable, os === process.platform,
      'the local picker requires the exact live OS, not merely compatible path separators');
  }
  for (const argv of [['main.py'], ['C:\\ComfyUI\\main.py', '--output-directory', 'relative'],
    ['C:\\ComfyUI\\main.py', '--base-directory=relative'], ['C:\\ComfyUI\\main.py', '--output-directory']]) {
    assert.equal(location(argv).root, '');
    assert.equal(location(argv).browseable, false);
  }
});

test('Image jobs expose owned websocket progress without a canvas and ignore other jobs', async t => {
  const f = await fixture(t); await f.call('/image/generate', { settings: settings() }); f.mode('running');
  f.emit('execution_start', { prompt_id: 'image-1', timestamp: 1000 });
  f.emit('execution_cached', { prompt_id: 'image-1', nodes: ['1', '2', '3', '4'] });
  f.emit('progress', { prompt_id: 'image-1', node: '5', value: 6, max: 12 });
  let job = (await f.call('/image/jobs/image-1')).data;
  assert.equal(job.status, 'running'); assert.equal(job.progress.node.percent, 50);
  assert.ok(job.progress.percent > 0 && job.progress.percent < 100); assert.ok(job.startedAt);
  f.emit('progress', { prompt_id: 'outside-awiw', node: '5', value: 12, max: 12 });
  job = (await f.call('/image/jobs/image-1')).data; assert.equal(job.progress.node.percent, 50);
  f.finish(); job = (await f.call('/image/jobs/image-1')).data;
  assert.equal(job.status, 'complete'); assert.equal(job.progress.percent, 100); assert.equal(job.files.length, 1);
});

test('Image list and detail stages follow actual execution from base sampling through polish, upscale children and saving', async t => {
  const f = await fixture(t);
  const submitted = (await f.call('/image/generate', { settings: { ...settings(), includeRefiner: true,
    includeUpscale: true, upscale: { target: '4k' } } })).data;
  assert.equal(submitted.job.stage.id, 'queued');
  const nodeId = name => Object.entries(f.posted[0].prompt).find(([, entry]) => entry.class_type === `Anythingwhatiwant_${name}`)[0];
  const assertStage = async (id, name) => {
    const detail = (await f.call('/image/jobs/image-1')).data;
    const listed = (await f.call('/image/jobs')).data.items[0];
    const expected = { id, nodeId: name ? nodeId(name) : null, nodeType: name ? `Anythingwhatiwant_${name}` : null };
    assert.deepEqual(detail.stage, expected); assert.deepEqual(listed.stage, expected);
    assert.equal(listed.prompt, undefined, 'stage metadata is usable without exposing the full prompt');
    return detail;
  };
  f.mode('running'); f.emit('execution_start', { prompt_id: 'image-1' });
  await assertStage('preparing');
  f.emit('executing', { prompt_id: 'image-1', node: nodeId('SamplerStudio') });
  await assertStage('preparing-sampling', 'SamplerStudio');
  f.emit('progress', { prompt_id: 'image-1', node: nodeId('SamplerStudio'), value: 12, max: 12 });
  await assertStage('sampling', 'SamplerStudio');
  f.emit('executing', { prompt_id: 'image-1', node: nodeId('VAEDecodeStudio') });
  await assertStage('decoding', 'VAEDecodeStudio');
  f.emit('executing', { prompt_id: 'image-1', node: nodeId('ImageRefiner') });
  await assertStage('polishing', 'ImageRefiner');
  const upscaleId = nodeId('UpscaleStudio');
  f.emit('executing', { prompt_id: 'image-1', node: upscaleId });
  await assertStage('upscaling', 'UpscaleStudio');
  // The parent's prepared UI output is emitted before its native children run.
  f.emit('executed', { prompt_id: 'image-1', node: upscaleId, output: { upscale_studio_status: [{ status: 'prepared' }] } });
  f.emit('executing', { prompt_id: 'image-1', node: `${upscaleId}.0.0.core_model_loader`, display_node: upscaleId });
  await assertStage('upscaling', 'UpscaleStudio');
  f.emit('progress_state', { prompt_id: 'image-1', nodes: {
    [upscaleId]: { node_id: upscaleId, state: 'running', value: 0, max: 1 },
    [`${upscaleId}.0.0.core_sampler`]: { node_id: `${upscaleId}.0.0.core_sampler`, display_node_id: upscaleId,
      parent_node_id: upscaleId, real_node_id: upscaleId, state: 'running', value: 1, max: 4 },
  } });
  const upscaling = await assertStage('upscaling', 'UpscaleStudio');
  assert.equal(upscaling.progress.node.percent, 25); assert.equal(upscaling.status, 'running');
  f.emit('executing', { prompt_id: 'outside-awiw', node: nodeId('GenerationArchive') });
  await assertStage('upscaling', 'UpscaleStudio');
  f.emit('executing', { prompt_id: 'image-1', node: nodeId('GenerationArchive') });
  await assertStage('saving', 'GenerationArchive');
  f.finish(); await assertStage('complete');
});

test('cached Image execution events received before submit confirmation remain owned and complete', async t => {
  const f = await fixture(t);
  f.earlyEvents((promptId, socket) => {
    socket.emit('execution_start', { prompt_id: promptId, timestamp: 1000 });
    socket.emit('progress', { prompt_id: promptId, node: '5', value: 12, max: 12 });
    socket.emit('execution_success', { prompt_id: promptId, timestamp: 2000 });
    socket.emit('execution_error', { prompt_id: 'outside-awiw', exception_message: 'Do not claim this' });
  });
  const result = (await f.call('/image/generate', { settings: settings() })).data;
  assert.equal(result.job.status, 'complete'); assert.equal(result.job.progress.percent, 100);
  assert.equal(result.job.startedAt, new Date(1000).toISOString());
  assert.equal((await f.call('/image/jobs')).data.items.length, 1);
});

test('in-progress history and repeated polls preserve measured progress and do not invent finish time', async t => {
  const f = await fixture(t); await f.call('/image/generate', { settings: settings() }); f.mode('running');
  f.emit('execution_start', { prompt_id: 'image-1', timestamp: 1000 });
  f.emit('progress', { prompt_id: 'image-1', node: '5', value: 6, max: 12 });
  f.records['image-1'] = { status: { completed: false, status_str: 'running', messages: [['execution_start', { prompt_id: 'image-1', timestamp: 1000 }]] }, outputs: {} };
  for (let index = 0; index < 3; index++) {
    const job = (await f.call('/image/jobs/image-1')).data;
    assert.equal(job.status, 'running'); assert.equal(job.progress.node.percent, 50); assert.equal(job.finishedAt, undefined);
  }
  f.emit('execution_interrupted', { prompt_id: 'image-1', timestamp: 3000 });
  f.emit('execution_error', { prompt_id: 'image-1', exception_message: 'Processing interrupted' });
  f.records['image-1'].status = { status_str: 'error', completed: false, messages: [['execution_error', { prompt_id: 'image-1', exception_message: 'Processing interrupted' }]] };
  const job = (await f.call('/image/jobs/image-1')).data;
  assert.equal(job.status, 'canceled'); assert.equal(job.progress.status, 'interrupted'); assert.equal(job.error, undefined);
});

test('completed Image outputs and settings survive history eviction and application restart', async t => {
  const f = await fixture(t); await f.call('/image/generate', { settings: settings() }); f.finish();
  const completed = (await f.call('/image/jobs/image-1')).data;
  assert.equal(completed.files.length, 1); delete f.records['image-1'];
  await f.restart();
  const recovered = (await f.call('/image/jobs/image-1')).data;
  assert.deepEqual(recovered.settings, completed.settings); assert.deepEqual(recovered.files, completed.files);
  const output = await f.call('/output', null, 'GET', new URLSearchParams({ promptId: 'image-1', index: '0' }));
  assert.deepEqual(await output.file.handle.readFile(), Buffer.from([137, 80, 78, 71])); await output.file.handle.close();
  f.offline();
  const cached = await f.call('/output', null, 'GET', new URLSearchParams({ promptId: 'image-1', index: '0' }));
  await cached.file.handle.close();
});

test('native archive output and preview keys are collected and an older finalized empty job is repaired once', async t => {
  const f = await fixture(t); await f.call('/image/generate', { settings: settings() }); f.finish();
  f.records['image-1'].outputs = {
    '7': { image_preview_images: [{ filename: 'preview.png', subfolder: '', type: 'temp' }] },
    '8': { generation_archive_files: [{ filename: 'result.png', subfolder: 'AWIW\\Krea2\\2026-09-27', type: 'output' }] },
  };
  let job = (await f.call('/image/jobs/image-1')).data;
  assert.equal(job.files.length, 2); assert.equal(job.files[0].type, 'temp');
  assert.deepEqual({ ...job.files[1], url: undefined }, { nodeId: '8', filename: 'result.png', subfolder: 'AWIW/Krea2/2026-09-27', type: 'output', kind: 'images', index: 1, url: undefined });
  await f.restart(saved => { saved.jobs[0].files = []; delete saved.jobs[0].outputParserVersion; });
  f.historyRequests.length = 0;
  job = (await f.call('/image/jobs/image-1')).data;
  assert.equal(job.files.filter(file => file.type === 'output').length, 1);
  await f.call('/image/jobs/image-1'); await f.call('/image/jobs');
  assert.deepEqual(f.historyRequests, ['/history/image-1']);
  const result = await f.call('/output', null, 'GET', new URLSearchParams({ promptId: 'image-1', index: '1' }));
  assert.deepEqual(await result.file.handle.readFile(), Buffer.from([137, 80, 78, 71])); await result.file.handle.close();
});

test('legacy empty output repair stops after one exact history check when that history was evicted', async t => {
  const f = await fixture(t); await f.call('/image/generate', { settings: settings() }); f.finish(); await f.call('/image/jobs/image-1');
  await f.restart(saved => { saved.jobs[0].files = []; delete saved.jobs[0].outputParserVersion; });
  delete f.records['image-1']; f.historyRequests.length = 0;
  for (let index = 0; index < 3; index++) assert.deepEqual((await f.call('/image/jobs/image-1')).data.files, []);
  assert.deepEqual(f.historyRequests, ['/history/image-1']);
  await f.restart(); await f.call('/image/jobs/image-1');
  assert.deepEqual(f.historyRequests, ['/history/image-1']);
});

test('recovered Image history distinguishes a running job from a finished failure', async t => {
  const f = await fixture(t); await f.call('/image/generate', { settings: settings() }); await f.restart();
  f.records['image-1'] = { status: { completed: false, status_str: 'running', messages: [['execution_start', { timestamp: 1000 }]] }, outputs: {} };
  let job = (await f.call('/image/jobs/image-1')).data;
  assert.equal(job.status, 'running'); assert.equal(job.finishedAt, undefined); assert.equal(job.startedAt, new Date(1000).toISOString());
  f.records['image-1'].status = { completed: false, status_str: 'error', messages: [['execution_error', { exception_message: 'Insufficient memory' }]] };
  job = (await f.call('/image/jobs/image-1')).data;
  assert.equal(job.status, 'failed'); assert.equal(job.error, 'Insufficient memory'); assert.ok(job.finishedAt); assert.equal(job.progress.status, 'error');
});

test('Image cancellation never falls back to global interrupt, and interruption remains canceled', async t => {
  const f = await fixture(t); await f.call('/image/generate', { settings: settings() });
  await assert.rejects(f.call('/cancel', { promptId: 'outside-awiw' }), error => error.statusCode === 403);
  f.targetedCancel(false); await f.call('/cancel', { promptId: 'image-1' }); assert.deepEqual(f.deletes, [{ delete: ['image-1'] }]);
  await f.call('/image/generate', { settings: settings() }); f.mode('running');
  f.targetedCancel(false); await assert.rejects(f.call('/cancel', { promptId: 'image-2' }), error => error.statusCode === 409);
  assert.equal(f.cancellations.length, 0);
  f.targetedCancel(true); await f.call('/cancel', { promptId: 'image-2' });
  assert.deepEqual(f.cancellations, ['/api/jobs/image-2/cancel']);
  f.finish('image-2', { completed: false, status_str: 'error', messages: [['execution_interrupted', { prompt_id: 'image-2' }]] });
  assert.equal((await f.call('/image/jobs/image-2')).data.status, 'canceled');
});

test('offline and missing-node states give actionable errors while retaining image jobs', async t => {
  const f = await fixture(t); f.missingPack();
  await assert.rejects(f.call('/image/catalog'), error => error.statusCode === 409 && /Install|update/.test(error.message));
  f.missingPack(false); await f.call('/image/generate', { settings: settings() }); f.offline();
  await assert.rejects(f.call('/image/catalog'), error => error.statusCode === 409 && /Launcher/.test(error.message));
  const list = (await f.call('/image/jobs')).data;
  assert.equal(list.items.length, 1); assert.ok(list.error); assert.equal(list.items[0].settings.generation.seed, 42);
  assert.equal(f.posted.length, 1);
});

test('Image output references reject invented indices and preserve removed-output diagnostics', async t => {
  const f = await fixture(t); await f.call('/image/generate', { settings: settings() }); f.finish(); await f.call('/image/jobs/image-1');
  await assert.rejects(f.call('/output', null, 'GET', new URLSearchParams({ promptId: 'image-1', index: '3', filename: '../../private.png' })), error => error.statusCode === 404);
  f.outputFailure();
  await assert.rejects(f.call('/output', null, 'GET', new URLSearchParams({ promptId: 'image-1', index: '0' })), error => error.statusCode === 502 && error.upstreamStatus === 404 && /removed/.test(error.message));
});
