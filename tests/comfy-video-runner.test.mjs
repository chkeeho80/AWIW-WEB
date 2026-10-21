import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile, stat, readdir, readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join, resolve, sep, dirname } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { videoFixtureSchemas, videoFixtureSettings } from './helpers/comfy-video-fixture.mjs';
import { h3FixtureModels, h3FixtureSchemas, h3FixtureSettings } from './helpers/comfy-video-h3-fixture.mjs';
import { compileVideoWorkflow, inspectVideoCatalog } from '../backend/comfy-video-workflow.mjs';
import { MINIMAX_H3_MODEL_NOTICE as h3Notice } from '../backend/comfy-model-notices.mjs';

test('LTX audio model preflight validates headers before uploading source images or submitting jobs', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-ltx-audio-preflight-')), schemas = videoFixtureSchemas(), calls = [];
  const primaryPath = join(directory, 'model.safetensors'), audioVaePath = join(directory, 'audio.safetensors');
  const header = async (path, value) => { const data = Buffer.from(JSON.stringify(value)), length = Buffer.alloc(8); length.writeBigUInt64LE(BigInt(data.length)); await writeFile(path, Buffer.concat([length, data])); };
  await header(primaryPath, { 'video_only.weight': {} }); await header(audioVaePath, { 'vocoder.resblocks.0.convs1.0.weight': {} });
  const service = createComfyVideoService({
    getEnvironment: id => ({ id, root: directory }), check: async () => ({ connection: 'connected' }), request: async () => schemas,
    storageInspector: { async inspect(env, models) { calls.push('inspect'); return { models: models.map(item => ({ ...item, path: item.role === 'diffusion_models' ? primaryPath : audioVaePath })) }; } },
    sources: { async get() { calls.push('source-get'); }, async upload() { calls.push('upload'); return 'fixture/image.png'; }, close() {} },
    async submit(env, body) { calls.push('submit'); return { job: { promptId: 'audio-test', settings: body.video.settings } }; },
  });
  t.after(async () => { await service.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  const settings = { ...videoFixtureSettings(), mode: 'image', sourceId: 'image-source', generateAudio: true };
  await assert.rejects(service.generate('env', { settings }), /no LTX audio branch/);
  assert.deepEqual(calls, ['source-get', 'inspect']);
  calls.length = 0; await header(primaryPath, { 'audio_adaln_single.linear.weight': {} }); await header(audioVaePath, { 'video_vae.weight': {} });
  await assert.rejects(service.generate('env', { settings }), /not an LTX audio VAE/); assert.deepEqual(calls, ['source-get', 'inspect']);
  calls.length = 0; await header(audioVaePath, { 'vocoder.resblocks.0.convs1.0.weight': {} });
  const prepared = await service.prepare('env', { settings }); assert.deepEqual(prepared.audioValidation, { model: 'verified', vae: 'verified' });
  assert.deepEqual(calls, ['source-get', 'inspect', 'upload']); assert.ok(Object.values(prepared.prompt).some(node => node.class_type === 'CreateVideo' && node.inputs.audio));
  calls.length = 0; await header(primaryPath, { 'video_only.weight': {} });
  const silent = await service.generate('env', { settings: { ...settings, generateAudio: false } });
  assert.equal(silent.settings.generateAudio, false); assert.deepEqual(calls, ['source-get', 'upload', 'submit']);
});

async function fixture(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-video-runner-'));
  const originalWebSocket = globalThis.WebSocket, sockets = [], requests = [], records = {}, schemas = videoFixtureSchemas();
  const posted = []; let earlyEvents, objectInfoHook, externalQueued = true;
  globalThis.WebSocket = class extends EventTarget {
    readyState = 1;
    constructor() { super(); sockets.push(this); }
    close() { this.readyState = 3; }
    emit(type, data) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type, data }) })); }
  };
  const queued = new Set(['video-1']), running = new Set(); let offline = false, targeted = true;
  const bytes = options.bytes || Buffer.from('recorded-video-output'), output = join(directory, 'output');
  if (options.localOutput) await mkdir(output);
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost'), chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    requests.push({ path: url.pathname, method: req.method, body });
    const reply = value => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)); };
    if (offline) { res.statusCode = 503; return reply({ error: 'Offline fixture' }); }
    if (url.pathname === '/system_stats') return reply(options.systemStats ?? { system: { os: process.platform, ...(options.localOutput ? { argv: [join(directory, 'main.py'), '--output-directory', output] } : {}) }, devices: [] });
    if (url.pathname === '/object_info') { await objectInfoHook?.(); return reply(schemas); }
    if (url.pathname === '/prompt') {
      posted.push(body); const id = 'video-' + (posted.length + 1); queued.add(id);
      earlyEvents?.(id, sockets.at(-1)); return reply({ prompt_id: id });
    }
    if (url.pathname === '/queue') {
      if (req.method === 'POST') { for (const id of body.delete || []) queued.delete(id); return reply({}); }
      return reply({ queue_running: [...running].map(id => [1, id]), queue_pending: [...(externalQueued ? [[0, 'external']] : []), ...[...queued].map(id => [2, id])] });
    }
    if (url.pathname === '/free') return reply({});
    if (/^\/api\/jobs\/[^/]+\/cancel$/.test(url.pathname)) {
      if (!targeted) { res.statusCode = 404; return reply({}); }
      const id = url.pathname.split('/')[3]; queued.delete(id); running.delete(id); return reply({ cancelled: true });
    }
    if (url.pathname.startsWith('/history')) {
      const id = url.pathname.split('/')[2]; return reply(id ? records[id] ? { [id]: records[id] } : {} : records);
    }
    if (url.pathname === '/view') { assert.equal(url.searchParams.get('filename'), 'clip.mp4'); res.setHeader('Content-Type', 'video/mp4'); return res.end(bytes); }
    res.statusCode = 404; reply({});
  });
  await listenForFetch(server);
  await mkdir(join(directory, 'comfy'));
  const graph = { nodes: [{ id: 1, type: 'KSampler', widgets_values: [] }], links: [] };
  const prompt = { '1': { class_type: 'KSampler', inputs: { steps: 20 }, _meta: { title: 'Video sampler' } } };
  const job = { id: 'video-1', promptId: 'video-1', environmentId: 'environment', kind: 'execution', origin: 'composer-video', status: 'queued', name: 'Composer Video', submittedAt: new Date().toISOString(), recipeId: 'fixture-video', settings: { prompt: 'moving clouds', seed: 42, ...options.settings }, prompt, graph, outputNodeIds: ['1'], files: [] };
  await writeFile(join(directory, 'comfy', 'state.json'), JSON.stringify({ environments: [{ id: 'environment', name: 'Fixture', url: `http://127.0.0.1:${server.address().port}/`, clientId: 'fixture-client' }], workflows: [], jobs: [job, { ...job, id: 'image-1', promptId: 'image-1', origin: 'composer-image', status: 'complete', outputsFinalized: true, outputParserVersion: 2 }] }));
  let service = await createComfyService({ dataDir: directory });
  const call = (suffix, body, method = body ? 'POST' : 'GET', query) => service.handle({ method, path: '/api/comfy/environments/environment' + suffix, body, query });
  t.after(async () => {
    await service.close(); globalThis.WebSocket = originalWebSocket;
    server.closeAllConnections(); await new Promise(done => server.close(done));
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true });
  });
  return { call, records, queued, running, requests, bytes, schemas, posted, output, directory, get service() { return service; },
    notice(body, method = body ? 'POST' : 'GET') { return service.handle({ method, path: '/api/comfy/model-notices/minimax-h3', body }); },
    earlyEvents(value) { earlyEvents = value; },
    objectInfo(value) { objectInfoHook = value; }, idleQueue() { queued.clear(); running.clear(); externalQueued = false; },
    async restart() { await service.close(); service = await createComfyService({ dataDir: directory }); },
    emit(type, data) { sockets.at(-1).emit(type, data); }, offline() { offline = true; }, targeted(value) { targeted = value; },
    finish() { queued.delete('video-1'); running.delete('video-1'); records['video-1'] = { status: { completed: true, status_str: 'success', messages: [] }, outputs: { '2': { videos: [{ filename: 'clip.mp4', subfolder: 'AWIW/Video', type: 'output' }] } } }; },
  };
}

test('the installed Comfy service gates H3 preparation and generation before native lookup and persists the local notice receipt', async t => {
  const f = await fixture(t, { localOutput: true }); Object.assign(f.schemas, h3FixtureSchemas());
  const settings = h3FixtureSettings({ mode: 'image', sourceId: 'unavailable-source', generateAudio: false });
  assert.deepEqual((await f.notice()).data, { ...h3Notice, acknowledged: false, acknowledgedAt: null });
  for (const action of ['prepare', 'generate']) await assert.rejects(f.call('/video/' + action, { settings }), { statusCode: 409, code: 'model_notice_required' });
  assert.deepEqual(f.requests, []); assert.deepEqual(await readdir(f.output), []); assert.equal(f.posted.length, 0);
  const saved = (await f.notice({ version: h3Notice.version, acknowledged: true })).data;
  assert.equal(saved.acknowledged, true); assert.ok(Number.isFinite(Date.parse(saved.acknowledgedAt)));
  const prepared = (await f.call('/video/prepare', { settings: h3FixtureSettings({ mode: 'text', generateAudio: false }) })).data;
  assert.equal(prepared.recipeId, 'minimax-h3'); assert.equal(f.posted.length, 0);
  await f.restart(); assert.deepEqual((await f.notice()).data, saved);
  const generated = (await f.call('/video/generate', { settings: h3FixtureSettings({ mode: 'text', generateAudio: false }) })).data;
  assert.equal(generated.settings.recipeId, 'minimax-h3'); assert.equal(f.posted.length, 1);
});

test('owned native video timing events enter the video job snapshot and survive application restart', async t => {
  const f = await fixture(t);
  await f.call('/video/jobs');
  f.emit('execution_start', { prompt_id: 'video-1', timestamp: 1000 });
  f.emit('executing', { prompt_id: 'video-1', node: '1', timestamp: 1100 });
  f.emit('execution_success', { prompt_id: 'video-1', timestamp: 1500 });
  f.finish();
  const job = (await f.call('/video/jobs/video-1')).data;
  assert.equal(job.timings.source, 'native-events');
  assert.equal(job.timings.complete, true);
  // Deliberately unrelated server timestamps must not become wall durations.
  assert.ok(job.timings.phaseDurationsMs.sampling >= 0);
  assert.ok(job.timings.phaseDurationsMs.sampling < 400);
  await f.restart();
  assert.deepEqual((await f.call('/video/jobs/video-1')).data.timings, job.timings);
});

test('H3 raw prompts, wrappers, graphs, saved workflows and reruns are gated before an owned reservation or upstream request', async t => {
  const f = await fixture(t); Object.assign(f.schemas, h3FixtureSchemas());
  const compiled = compileVideoWorkflow({ settings: h3FixtureSettings({ mode: 'text', generateAudio: false }), schemas: f.schemas });
  const saved = (await f.service.workflows.save({ environmentId: 'environment', name: 'H3 example', workflow: compiled.graph })).item;
  const statePath = join(f.directory, 'comfy', 'state.json'), before = await readFile(statePath, 'utf8'), initialRequestCount = f.requests.length;
  for (const [index, workflow] of [compiled.prompt, { prompt: compiled.prompt }, compiled.graph].entries()) {
    await assert.rejects(f.service.execution.submit('environment', { workflow }), { statusCode: 409, code: 'model_notice_required' });
    await assert.rejects(f.service.jobs.submit('environment', { requestId: 'blocked-' + index, workflow }), { statusCode: 409, code: 'model_notice_required' });
  }
  await assert.rejects(f.service.jobs.submit('environment', { requestId: 'blocked-saved', savedWorkflowId: saved.id }), { statusCode: 409, code: 'model_notice_required' });
  assert.equal(await readFile(statePath, 'utf8'), before); assert.equal(f.requests.length, initialRequestCount); assert.equal(f.posted.length, 0);
  await f.notice({ version: h3Notice.version, acknowledged: true });
  const accepted = await f.service.jobs.submit('environment', { requestId: 'accepted', workflow: { prompt: compiled.prompt } });
  assert.equal(accepted.job.status, 'queued'); assert.equal(f.posted.length, 1);
  const storedJob = JSON.parse(await readFile(statePath, 'utf8')).jobs.find(job => job.promptId === accepted.job.promptId);
  await f.service.jobs.submit('environment', { requestId: 'accepted-saved', savedWorkflowId: saved.id });
  assert.equal(f.posted.length, 2);
  // An older receipt must not authorize rerunning a persisted native H3 graph.
  await writeFile(join(f.directory, 'comfy', 'model-notices.json'), JSON.stringify({ schemaVersion: 1, receipts: [{ ...h3Notice, version: 'previous', acknowledgedAt: '2026-10-04T00:00:00.000Z' }] }));
  await f.restart(); assert.equal((await f.notice()).data.acknowledged, false);
  const requestCount = f.requests.length, persisted = await readFile(statePath, 'utf8');
  await assert.rejects(f.service.execution.submit('environment', { prompt: storedJob.prompt }), { statusCode: 409, code: 'model_notice_required' });
  await assert.rejects(f.service.jobs.submit('environment', { requestId: 'blocked-rerun', workflow: storedJob.graph || storedJob.prompt }), { statusCode: 409, code: 'model_notice_required' });
  assert.equal(f.requests.length, requestCount); assert.equal(f.posted.length, 2); assert.equal(await readFile(statePath, 'utf8'), persisted);
});

test('public Video project creation rejects a mixed H3 batch before saving any project or contacting native Comfy', async t => {
  const f = await fixture(t), scenes = [
    { id: 'ltx', settings: videoFixtureSettings() },
    { id: 'h3', settings: h3FixtureSettings({ mode: 'text', generateAudio: false }) },
  ];
  const before = await f.service.videos.projects.list('environment'), requestCount = f.requests.length;
  await assert.rejects(f.call('/video/projects', { scenes }), { statusCode: 409, code: 'video_arrange_retired' });
  assert.deepEqual(await f.service.videos.projects.list('environment'), before);
  assert.equal(f.requests.length, requestCount); assert.equal(f.posted.length, 0);
});

test('installed trusted shared project admission rejects a mixed H3 batch before project mutations or preceding LTX submission', async t => {
  const f = await fixture(t), scenes = [
    { id: 'ltx', settings: videoFixtureSettings() },
    { id: 'h3', settings: h3FixtureSettings({ mode: 'text', generateAudio: false }) },
  ];
  // Music Video and Director retain the trusted multi-scene project owner.
  // Public Video Composer no longer admits this authoring shape.
  const owner = f.service.videos.projects, created = await owner.create('environment', { scenes }), requestCount = f.requests.length;
  const before = await owner.get('environment', created.id);
  await assert.rejects(f.call(`/video/projects/${created.id}/generate`, { revision: created.revision, sceneIds: ['ltx', 'h3'] }), { statusCode: 409, code: 'video_arrange_retired' });
  await assert.rejects(owner.generate('environment', created.id, { revision: created.revision, sceneIds: ['ltx', 'h3'] }), { statusCode: 409, code: 'model_notice_required' });
  assert.equal(f.requests.length, requestCount); assert.equal(f.posted.length, 0);
  assert.deepEqual(await owner.get('environment', created.id), before);
});

test('Video and Image jobs remain isolated while sharing owned progress and history', async t => {
  const f = await fixture(t); await f.call('/check', {});
  assert.deepEqual((await f.call('/video/jobs')).data.items.map(job => job.promptId), ['video-1']);
  assert.deepEqual((await f.call('/image/jobs')).data.items.map(job => job.promptId), ['image-1']);
  await assert.rejects(f.call('/video/jobs/image-1'), error => error.statusCode === 404);
  await assert.rejects(f.call('/image/jobs/video-1'), error => error.statusCode === 404);
  f.queued.clear(); f.running.add('video-1');
  f.emit('execution_start', { prompt_id: 'video-1', timestamp: 1000 });
  f.emit('progress', { prompt_id: 'video-1', node: '1', value: 5, max: 20 });
  f.emit('progress', { prompt_id: 'external', node: '1', value: 20, max: 20 });
  const current = (await f.call('/video/jobs/video-1')).data;
  assert.equal(current.status, 'running'); assert.equal(current.progress.node.percent, 25);
  assert.deepEqual(current.stage, { id: 'sampling', nodeId: '1', nodeType: 'KSampler' });
  assert.equal(current.settings.seed, 42); assert.ok(current.graph.nodes.length);
  assert.equal((await f.call('/video/jobs')).data.items[0].graph, undefined);
});

test('timeline projects integrate with owned Video jobs, active environment protection and restart persistence', async t => {
  const f = await fixture(t); f.finish();
  const initial = (await f.call('/video/projects', { name: 'Timeline', draft: videoFixtureSettings() })).data;
  assert.equal(initial.scenes.length, 1);
  const scene = { ...initial.scenes[0], importPromptId: 'video-1' };
  const saved = (await f.call(`/video/projects/${initial.id}/save`, { revision: initial.revision, name: initial.name, scenes: [scene] })).data;
  assert.equal(saved.scenes[0].selectedCandidateId, 'video-1');
  assert.equal(saved.scenes[0].candidates[0].files[0].filename, 'clip.mp4');
  await assert.rejects(f.call(`/video/projects/${initial.id}/save`, { revision: initial.revision, scenes: [scene] }), { statusCode: 409 });
  await assert.rejects(f.call('/video/projects', { scenes: [{ id: 'foreign-import', settings: videoFixtureSettings(), importPromptId: 'image-1' }] }), { statusCode: 404 });
  const running = await f.call(`/video/projects/${initial.id}/generate`, { revision: saved.revision, sceneIds: [scene.id] });
  assert.equal(running.status, 202);
  await assert.rejects(f.call('', undefined, 'DELETE'), { statusCode: 409 });
  for (let i = 0; i < 100 && !f.posted.length; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(f.posted.length, 1);
  await f.call(`/video/projects/${initial.id}/stop`, {});
  await f.restart();
  const restored = (await f.call(`/video/projects/${initial.id}`)).data;
  assert.equal(restored.name, 'Timeline');
  assert.ok(restored.scenes[0].candidates.some(item => item.promptId === 'video-1' && item.files[0].filename === 'clip.mp4'));
  assert.equal(f.posted.length, 1, 'Restoring a timeline must never submit another generation');
  await assert.rejects(f.call('/video/project-exports/00000000-0000-0000-0000-000000000000/file'), { statusCode: 404 });
});

test('clip titles persist through the Video service without changing owned generation history', async t => {
  const f = await fixture(t); f.finish();
  const initial = (await f.call('/video/projects', { name: 'Named clips', draft: videoFixtureSettings() })).data;
  const imported = (await f.call(`/video/projects/${initial.id}/save`, { revision: initial.revision, scenes: [{ ...initial.scenes[0], importPromptId: 'video-1' }] })).data;
  const candidate = structuredClone(imported.scenes[0].candidates[0]);
  const clipNames = [{ source: { kind: 'job', promptId: 'video-1', fileIndex: 0 }, name: 'Clouds at dawn' }];
  const saved = (await f.call(`/video/projects/${initial.id}/save`, { revision: imported.revision, clipNames })).data;
  assert.deepEqual(saved.clipNames, clipNames);
  assert.deepEqual(saved.scenes[0].candidates[0], candidate);
  assert.equal((await f.call('/video/jobs/video-1')).data.name, 'Composer Video');
  await assert.rejects(f.call(`/video/projects/${initial.id}/save`, { revision: saved.revision, clipNames: [{ source: { kind: 'job', promptId: 'image-1', fileIndex: 0 }, name: 'Wrong workspace' }] }), { statusCode: 404 });
  await f.restart();
  const restored = (await f.call(`/video/projects/${initial.id}`)).data;
  assert.deepEqual(restored.clipNames, clipNames);
  assert.deepEqual(restored.scenes[0].candidates[0], candidate);
  assert.equal(f.posted.length, 0, 'Renaming a clip must not submit GPU work');
});

test('removing a project take persists its bin exclusion without deleting the recorded Video job', async t => {
  const f = await fixture(t); f.finish();
  const initial = (await f.call('/video/projects', { name: 'Clean clip bin', draft: videoFixtureSettings() })).data;
  const imported = (await f.call(`/video/projects/${initial.id}/save`, { revision: initial.revision, scenes: [{ ...initial.scenes[0], importPromptId: 'video-1' }] })).data;
  const before = (await f.call('/video/jobs/video-1')).data;
  const removed = (await f.call(`/video/projects/${initial.id}/takes/remove`, { revision: imported.revision, sceneId: imported.scenes[0].id, promptId: 'video-1' })).data;
  assert.deepEqual(removed.hiddenJobIds, ['video-1']);
  assert.equal(removed.scenes[0].candidates.length, 0);
  assert.deepEqual((await f.call('/video/jobs/video-1')).data, before);
  const separate = (await f.call('/video/projects', { name: 'Separate project', draft: videoFixtureSettings() })).data;
  assert.deepEqual(separate.hiddenJobIds, []);
  await f.restart();
  assert.deepEqual((await f.call(`/video/projects/${initial.id}`)).data.hiddenJobIds, ['video-1']);
  assert.deepEqual((await f.call('/video/jobs/video-1')).data, before);
  assert.equal(f.posted.length, 0);
});

test('Video generation compiles fresh settings and cannot accept an injected graph', async t => {
  const f = await fixture(t), settings = videoFixtureSettings();
  const catalog = (await f.call('/video/catalog')).data;
  assert.equal(catalog.recipes.find(recipe => recipe.id === 'ltx23').available, true);
  const result = (await f.call('/video/generate', { settings, prompt: { evil: { class_type: 'DeleteFiles', inputs: {} } }, graph: { nodes: [] } })).data;
  assert.equal(result.job.origin, 'composer-video'); assert.equal(f.posted[0].prompt.evil, undefined);
  assert.ok(f.posted[0].extra_data.extra_pnginfo.workflow.nodes.length);
  settings.prompt = 'Changed after submission';
  const saved = (await f.call('/video/jobs/video-2')).data;
  assert.notEqual(saved.settings.prompt, settings.prompt); assert.ok(saved.graph.nodes.length);
  const missing = videoFixtureSettings(); delete f.schemas.LTXVConditioning;
  await assert.rejects(f.call('/video/generate', { settings: missing }), error => error.statusCode === 400);
  assert.equal(f.posted.length, 1, 'live node removal prevents stale catalog submission');
});

test('completed Video jobs retain the actual selected Comfy hardware receipt and match guidance across restart', async t => {
  const GiB=1024**3,systemStats={system:{os:process.platform,ram_total:48*GiB,ram_free:28*GiB},devices:[
    {name:'Fixture selected RTX 3060',type:'cuda',index:1,vram_total:12*GiB,vram_free:8*GiB},
    {name:'Fixture unused RTX 5090',type:'cuda',index:0,vram_total:32*GiB,vram_free:30*GiB},
  ]};
  const f=await fixture(t,{systemStats}),settings={...videoFixtureSettings(),generateAudio:false};
  // /prompt is the fixture HTTP responder; no model or real Comfy job executes.
  const generated=(await f.call('/video/generate',{settings})).data,job=generated.job,snapshot=job.resourceSnapshot;
  assert.equal(snapshot.environmentId,'environment');assert.equal(snapshot.hardware.gpuName,'Fixture selected RTX 3060');
  assert.equal(snapshot.hardware.vramBytes,12*GiB);assert.equal(snapshot.hardware.ramBytes,48*GiB);assert.equal(snapshot.hardware.deviceIndex,1);
  assert.match(snapshot.hardware.fingerprint,/^[a-f0-9]{64}$/);assert.ok(Number.isFinite(Date.parse(snapshot.checkedAt)));
  assert.equal(job.settings.resourceSnapshot,undefined);
  const statePath=join(f.directory,'comfy','state.json'),persisted=JSON.parse(await readFile(statePath,'utf8')).jobs.find(item=>item.promptId===job.promptId);
  assert.deepEqual(persisted.resourceSnapshot,snapshot,'the submission receipt is durably stored on the owned job');
  const outputNode=Object.entries(f.posted[0].prompt).find(([,node])=>node.class_type==='SaveVideo')[0];
  f.queued.delete(job.promptId);f.records[job.promptId]={status:{completed:true,status_str:'success',messages:[]},outputs:{[outputNode]:{videos:[{filename:'clip.mp4',subfolder:'AWIW/Video',type:'output'}]}}};
  const complete=(await f.call('/video/jobs/'+job.promptId)).data;assert.equal(complete.status,'complete');assert.equal(complete.files[0].filename,'clip.mp4');assert.deepEqual(complete.resourceSnapshot,snapshot);
  const schemaReads=f.requests.filter(request=>request.path==='/object_info').length;
  const first=(await f.call('/video/guidance')).data,row=first.observations.find(item=>item.promptId===job.promptId);
  assert.ok(row);assert.equal(row.hardwareMatch,true);assert.equal(row.hardware.gpuName,'Fixture selected RTX 3060');assert.equal(row.settings.prompt,undefined);assert.equal(row.frames,complete.settings.frames);assert.equal(row.seconds,complete.settings.frames/complete.settings.fps);
  assert.equal(f.requests.filter(request=>request.path==='/object_info').length,schemaReads,'guidance checks hardware without another schema read');
  await f.restart();
  const restored=(await f.call('/video/jobs/'+job.promptId)).data;assert.deepEqual(restored.resourceSnapshot,snapshot);
  const after=(await f.call('/video/guidance')).data.observations.find(item=>item.promptId===job.promptId);assert.equal(after.hardwareMatch,true);assert.equal(after.hardware.fingerprint,row.hardware.fingerprint);
  assert.equal(f.posted.length,1,'restarting and reading observations do not submit another mock generation');
});

test('Video workflow embedding is optional without losing the saved editable graph', async t => {
  const f = await fixture(t), settings = videoFixtureSettings(); settings.output = { embedWorkflow: false };
  await f.call('/video/generate', { settings });
  assert.equal(f.posted[0].extra_data, undefined);
  assert.ok((await f.call('/video/jobs/video-2')).data.graph.nodes.length);
});

test('audio-enabled LTX settings reach native generation and survive project and job restoration', async t => {
  const f = await fixture(t), draft = { ...videoFixtureSettings(), generateAudio: true };
  const recipe = (await f.call('/video/catalog')).data.recipes.find(item => item.id === 'ltx23');
  assert.equal(recipe.defaults.generateAudio, true);
  draft.models = { ...recipe.defaults.models };
  const project = (await f.call('/video/projects', { name: 'Audio settings', draft })).data;
  const prepared = (await f.call('/video/prepare', { settings: project.scenes[0].settings })).data;
  const types = Object.values(prepared.prompt).map(node => node.class_type);
  assert.ok(types.includes('LTXVConcatAVLatent'));
  assert.ok(types.includes('LTXVAudioVAEDecode'));
  const video = Object.values(prepared.prompt).find(node => node.class_type === 'CreateVideo');
  assert.ok(video.inputs.audio);
  assert.equal(f.posted.length, 0, 'Preparation does not submit any generation.');
  await f.call('/video/generate', { settings: project.scenes[0].settings });
  await f.restart();
  const job = (await f.call('/video/jobs/video-2')).data;
  assert.equal(job.settings.generateAudio, true);
  assert.equal(job.settings.models.audioVae, draft.models.audioVae);
  assert.equal((await f.call(`/video/projects/${project.id}`)).data.scenes[0].settings.generateAudio, true);
  const legacy = (await f.call('/video/prepare', { settings: videoFixtureSettings() })).data;
  assert.equal(legacy.settings.generateAudio, false);
  assert.equal(Object.values(legacy.prompt).find(node => node.class_type === 'CreateVideo').inputs.audio, undefined);
  assert.equal(f.posted.length, 1, 'Restoration and preparing legacy settings must not generate more work.');
});

test('cached Video execution events arriving before prompt acknowledgment remain owned', async t => {
  const f = await fixture(t);
  f.earlyEvents((promptId, socket) => {
    socket.emit('execution_start', { prompt_id: promptId, timestamp: 1000 });
    socket.emit('execution_success', { prompt_id: promptId, timestamp: 2000 });
    socket.emit('execution_error', { prompt_id: 'external', exception_message: 'Unrelated error' });
  });
  const { job } = (await f.call('/video/generate', { settings: videoFixtureSettings() })).data;
  assert.equal(job.status, 'complete'); assert.equal(job.progress.percent, 100); assert.equal(job.error, undefined);
});

test('I2V validates settings and source ownership before uploading, then uses only the trusted source path', async t => {
  const schemas = videoFixtureSchemas(), uploads = [], submitted = [];
  const service = createComfyVideoService({ getEnvironment: id => ({ id }), check: async () => ({ connection: 'connected' }), request: async () => schemas,
    submit: async (env, body) => { submitted.push(body); return { prompt_id: 'generated' }; }, listJobs: async () => [], getJob: async () => null,
    sources: { handle: async () => null, get: (env, id) => { if (env !== 'env' || id !== 'source-1') throw Object.assign(Error('Wrong source'), { statusCode: 404 }); },
      upload: async (env, id) => { uploads.push({ env, id }); return 'awiw_video_inputs/trusted.png'; }, close: async () => {} },
  });
  t.after(() => service.close());
  const settings = { ...videoFixtureSettings('wan22-i2v'), sourceId: 'source-1' }; delete settings.mode;
  await assert.rejects(service.generate('env', { settings: { ...settings, width: 1 } }), error => error.statusCode === 400);
  await assert.rejects(service.generate('another', { settings }), error => error.statusCode === 404);
  assert.equal(uploads.length, 0); assert.equal(submitted.length, 0);
  await service.generate('env', { settings, sourceImage: '../../private.png' });
  assert.deepEqual(uploads, [{ env: 'env', id: 'source-1' }]);
  assert.equal(Object.values(submitted[0].prompt).find(node => node.class_type === 'LoadImage').inputs.image, 'awiw_video_inputs/trusted.png');
  assert.equal(submitted[0].video.settings.sourceId, 'source-1');
});

test('Video files and cached playback survive history eviction and an offline application restart', async t => {
  const f = await fixture(t); f.finish();
  const job = (await f.call('/video/jobs/video-1')).data;
  assert.equal(job.status, 'complete'); assert.equal(job.progress.percent, 100); assert.equal(job.files[0].kind, 'videos');
  const query = new URLSearchParams({ promptId: 'video-1', index: '0' });
  const output = await f.call('/output', null, 'GET', query);
  assert.equal(output.file.mime, 'video/mp4'); assert.deepEqual(await output.file.handle.readFile(), f.bytes); await output.file.handle.close();
  delete f.records['video-1']; f.offline(); await f.restart();
  const recovered = (await f.call('/video/jobs/video-1')).data;
  assert.deepEqual(recovered.files, job.files); assert.deepEqual(recovered.settings, job.settings);
  const cached = await f.call('/output', null, 'GET', query);
  assert.deepEqual(await cached.file.handle.readFile(), f.bytes); await cached.file.handle.close();
  await assert.rejects(f.call('/output', null, 'GET', new URLSearchParams({ promptId: 'video-1', index: '9' })), error => error.statusCode >= 400);
});

test('Video cancellation is targeted and finalizes owned progress without a global interrupt', async t => {
  const f = await fixture(t); await f.call('/check', {});
  await assert.rejects(f.call('/cancel', { promptId: 'external' }), error => error.statusCode === 403);
  const result = (await f.call('/cancel', { promptId: 'video-1' })).data;
  assert.equal(result.job.status, 'canceled'); assert.equal(result.job.progress.status, 'interrupted');
  assert.ok(f.requests.some(request => request.path === '/api/jobs/video-1/cancel'));
  assert.ok(!f.requests.some(request => request.path === '/interrupt'));
  assert.equal((await f.call('/video/jobs/video-1')).data.status, 'canceled');
});

test('legacy Comfy versions cannot globally interrupt a running Video job', async t => {
  const f = await fixture(t); f.targeted(false); f.queued.clear(); f.running.add('video-1');
  await assert.rejects(f.call('/cancel', { promptId: 'video-1' }), error => error.statusCode === 409);
  assert.ok(!f.requests.some(request => request.path === '/interrupt' || request.path === '/queue' && request.method === 'POST'));
  assert.equal((await f.call('/video/jobs/video-1')).data.status, 'running');
});

async function directVideoFixture(t, overrides = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-video-preflight-')), output = join(directory, 'output');
  await mkdir(output);
  const schemas = videoFixtureSchemas(), uploads = [], submissions = [];
  const service = createComfyVideoService({ getEnvironment: id => ({ id, url: 'http://127.0.0.1:8188' }),
    check: async () => ({ connection: 'connected', system: { system: { os: process.platform, argv: [join(directory, 'main.py'), '--output-directory', output] }, devices: [] } }),
    request: async () => schemas, listJobs: async () => [], getJob: async () => null,
    submit: async (env, body) => { submissions.push(body); return { prompt_id: 'generated' }; },
    sources: { handle: async () => null, get: async () => {}, upload: async () => { uploads.push('upload'); return 'awiw_video_inputs/trusted.png'; }, close: async () => {} },
    ...overrides,
  });
  t.after(async () => { await service.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  return { service, schemas, output, uploads, submissions };
}

test('an injected H3 notice guard runs before every lookup, source, output and submission operation while leaving Wan and LTX alone', async t => {
  const calls = [], f = await directVideoFixture(t, {
    assertModelNoticeAcknowledged(id) { calls.push('notice:' + id); throw Object.assign(new Error('Read the notice first'), { statusCode: 409, code: 'model_notice_required' }); },
    check: async () => { calls.push('check'); throw new Error('No connection lookup before acknowledgment'); },
    request: async () => { calls.push('schema'); throw new Error('No schema lookup before acknowledgment'); },
    sources: { close: async () => {}, get: async () => { calls.push('source'); }, upload: async () => { calls.push('upload'); } },
    storageInspector: { inspect: async () => { calls.push('storage'); } },
  });
  for (const action of ['prepare', 'generate']) await assert.rejects(f.service[action]('env', { settings: h3FixtureSettings({ mode: 'image', sourceId: 'first' }) }), { code: 'model_notice_required' });
  assert.deepEqual(calls, ['notice:minimax-h3', 'notice:minimax-h3']); assert.deepEqual(await readdir(f.output), []); assert.deepEqual(f.submissions, []);
  calls.length = 0;
  for (const recipeId of ['wan22-i2v', 'ltx23']) await assert.rejects(f.service.prepare('env', { settings: videoFixtureSettings(recipeId) }), /No connection lookup/);
  assert.deepEqual(calls, ['check', 'check']);
});

test('H3 preparation verifies both source owners and output before uploads, then submits native audio without LTX checks', async t => {
  const schemas = h3FixtureSchemas(), calls = [];
  const f = await directVideoFixture(t, { request: async () => schemas,
    storageInspector: { inspect: async () => { calls.push('ltx-preflight'); throw new Error('H3 must not use the LTX audio tensor check'); } },
    sources: { handle: async () => null, close: async () => {},
      get: async (env, id) => { assert.equal(env, 'env'); calls.push('get:' + id); if (!['first', 'last'].includes(id)) throw Object.assign(new Error('Wrong image owner'), { statusCode: 404 }); },
      upload: async (env, id) => { assert.equal(env, 'env'); calls.push('upload:' + id); return `awiw_video_inputs/${id}.png`; },
    },
  });
  const settings = h3FixtureSettings({ mode: 'image', sourceId: 'first', lastSourceId: 'last', generateAudio: true });
  await assert.rejects(f.service.prepare('env', { settings: { ...settings, lastSourceId: 'foreign' } }), { statusCode: 404 });
  assert.deepEqual(calls, ['get:first', 'get:foreign']); calls.length = 0;
  await assert.rejects(f.service.prepare('env', { settings: { ...settings, frames: 125 } }), { statusCode: 400 });
  assert.deepEqual(calls, ['get:first', 'get:last']); calls.length = 0;
  await writeFile(join(f.output, 'blocked'), 'Not a directory');
  await assert.rejects(f.service.generate('env', { settings: { ...settings, output: { folder: 'blocked/child' } } }), { statusCode: 409 });
  assert.deepEqual(calls, ['get:first', 'get:last']); assert.equal(f.submissions.length, 0); calls.length = 0;
  const prepared = await f.service.generate('env', { settings });
  assert.deepEqual(calls, ['get:first', 'get:last', 'upload:first', 'upload:last']);
  assert.equal(prepared.audioValidation, undefined); assert.equal(f.submissions.length, 1);
  const body = f.submissions[0], conditioning = Object.values(body.prompt).find(node => node.class_type === 'MiniMaxH3ImageToVideo');
  assert.equal(body.prompt[conditioning.inputs.first_frame[0]].inputs.image, 'awiw_video_inputs/first.png');
  assert.equal(body.prompt[conditioning.inputs.last_frame[0]].inputs.image, 'awiw_video_inputs/last.png');
  assert.equal(body.video.settings.lastSourceId, 'last'); assert.equal(body.video.settings.models.audioVae, h3FixtureModels.audioVae);
  assert.ok(Object.values(body.prompt).some(node => node.class_type === 'VAEDecodeAudio'));
});

test('H3 identical first and ending images reuse one upload and silent mode skips audio decoding', async t => {
  const calls = [], f = await directVideoFixture(t, { request: async () => h3FixtureSchemas(),
    sources: { handle: async () => null, close: async () => {}, get: async () => {}, upload: async (env, id) => { calls.push(id); return 'awiw_video_inputs/first.png'; } },
  });
  const prepared = await f.service.generate('env', { settings: h3FixtureSettings({ mode: 'image', sourceId: 'same-image', lastSourceId: 'same-image', generateAudio: false }) });
  assert.deepEqual(calls, ['same-image']);
  assert.equal(prepared.settings.models.audioVae, '');
  assert.ok(Object.values(f.submissions[0].prompt).filter(node => node.class_type === 'LoadImage').every(node => node.inputs.image === 'awiw_video_inputs/first.png'));
  assert.equal(Object.values(f.submissions[0].prompt).some(node => node.class_type === 'VAEDecodeAudio'), false);
});

test('full composer drafts with an empty ending field prepare for Wan, LTX and H3', async t => {
  const schemas = h3FixtureSchemas(), f = await directVideoFixture(t, { request: async () => schemas,
    sources: { handle: async () => null, close: async () => {}, get: async () => {}, upload: async () => 'awiw_video_inputs/first.png' },
  });
  for (const recipe of inspectVideoCatalog({ schemas }).recipes.filter(recipe => recipe.available && !recipe.supportsReferenceImages)) {
    const settings = { ...recipe.defaults, prompt: 'A paper boat drifts down a quiet stream.', sourceId: recipe.defaults.mode === 'image' ? 'source-one' : '', lastSourceId: '', negativePrompt: '', generateAudio: false };
    const prepared = await f.service.generate('env', { settings });
    assert.equal(prepared.settings.recipeId, recipe.id); assert.equal(Object.hasOwn(prepared.settings, 'lastSourceId'), false);
  }
  assert.equal(f.submissions.length, 3);
});

test('Video save preflight rejects an unusable destination before source upload or GPU submission', async t => {
  const f = await directVideoFixture(t);
  await writeFile(join(f.output, 'blocked'), 'This is a file, not a folder.');
  await assert.rejects(f.service.generate('env', { settings: { ...videoFixtureSettings('wan22-i2v'), output: { folder: 'blocked/child' } } }), error => error.statusCode === 409 && /Generation has not started/.test(error.message));
  assert.deepEqual(f.uploads, []); assert.deepEqual(f.submissions, []); assert.equal(f.service.isPreparing('env'), false);
  await assert.rejects(f.service.prepare('env', { settings: { ...videoFixtureSettings(), output: { folder: 'AWIW/%date:yyyy-MM-dd%' } } }), { statusCode: 400 });
  assert.deepEqual(await readdir(f.output), ['blocked']);
});

test('default Video output is created with a real date before upload and uses that same path at submission', async t => {
  let f, uploadedFolder;
  f = await directVideoFixture(t, { sources: { handle: async () => null, get: async () => {}, close: async () => {},
    upload: async () => {
      const folders = await readdir(join(f.output, 'AWIW', 'Video', 'wan22-i2v'));
      assert.equal(folders.length, 1); assert.match(folders[0], /^\d{4}-\d{2}-\d{2}$/); uploadedFolder = folders[0];
      return 'awiw_video_inputs/trusted.png';
    },
  } });
  const prepared = await f.service.generate('env', { settings: { ...videoFixtureSettings('wan22-i2v'), output: { format: 'webm' } } });
  const save = Object.values(f.submissions[0].prompt).find(node => node.class_type === 'SaveVideo');
  assert.equal(save.inputs.filename_prefix, `AWIW/Video/wan22-i2v/${uploadedFolder}/Video`);
  assert.ok((await stat(dirname(join(f.output, save.inputs.filename_prefix)))).isDirectory());
  assert.equal(save.inputs.format, 'mp4'); assert.equal(prepared.settings.output.format, 'webm');
  assert.deepEqual(await readdir(dirname(join(f.output, save.inputs.filename_prefix))), [], 'The write probe is cleaned up before GPU submission');
});

test('Video preparation busy state covers submission and independent failures cannot clear another operation', async t => {
  let release, submitted;
  const waiting = new Promise(resolve => { release = resolve; }), entered = new Promise(resolve => { submitted = resolve; });
  t.after(() => release());
  const f = await directVideoFixture(t, { submit: async () => { submitted(); await waiting; return { prompt_id: 'done' }; } });
  const first = f.service.generate('env', { settings: videoFixtureSettings() });
  assert.equal(f.service.isPreparing('env'), true); assert.equal(f.service.isPreparing('other'), false); assert.equal(f.service.isPreparing(), true);
  await entered;
  await assert.rejects(f.service.prepare('env', { settings: { ...videoFixtureSettings(), width: 1 } }), { statusCode: 400 });
  assert.equal(f.service.isPreparing('env'), true);
  release(); await first;
  assert.equal(f.service.isPreparing(), false);
});

test('Video storage inspects a small initial selection and validates only explicitly requested installed files', async t => {
  const calls = [];
  const f = await directVideoFixture(t, { storageInspector: { inspect: async (environmentId, models) => { calls.push({ environmentId, models }); return { models: models.map(model => ({ ...model, mediaType: 'hdd', drive: 'D:\\' })), issues: [] }; } } });
  const diffusion = f.schemas.UNETLoader.input.required.unet_name[0];
  diffusion.push(...Array.from({ length: 1000 }, (_, index) => `custom-${index}.safetensors`));
  const catalog = await f.service.catalog('env');
  assert.ok(catalog.storage.models.length > 0); assert.ok(calls[0].models.length < 12);
  assert.ok(calls[0].models.every(model => !model.name.startsWith('custom-')));
  const request = { models: [{ role: 'diffusion_models', name: 'custom-40.safetensors' }, { role: 'diffusion_models', name: 'custom-40.safetensors' }] };
  const result = await f.service.handle({ method: 'POST', path: '/api/comfy/environments/env/video/storage', body: request });
  assert.equal(result.data.models[0].mediaType, 'hdd'); assert.equal(calls.at(-1).models.length, 1);
  const count = calls.length;
  for (const body of [{ models: [{ role: 'diffusion_models', name: '../private.safetensors' }] }, { models: [{ role: '__proto__', name: 'custom-40.safetensors' }] }, { models: Array(33).fill(request.models[0]) }, { models: [], path: 'D:\\' }]) {
    await assert.rejects(f.service.storage('env', body), { statusCode: 400 });
  }
  assert.equal(calls.length, count);
  await assert.rejects(f.service.handle({ method: 'GET', path: '/api/comfy/environments/env/video/storage' }), { statusCode: 405 });
});

test('unavailable storage information does not block Video catalog or claim HDD usage', async t => {
  const f = await directVideoFixture(t, { storageInspector: { inspect: async () => { throw new Error('Device inventory denied'); } } });
  const catalog = await f.service.catalog('env');
  assert.ok(catalog.recipes.some(recipe => recipe.available)); assert.equal(catalog.storage.issues.length, 1);
  assert.ok(catalog.storage.models.every(model => model.mediaType === 'unknown' && model.path === null));
});

test('Video memory endpoint honors the entire Comfy queue and releases only the idle selected environment', async t => {
  const f = await fixture(t);
  let result = await f.call('/video/memory/release', {});
  assert.equal(result.status, 409); assert.equal(result.data.reason, 'busy');
  assert.ok(!f.requests.some(item => item.path === '/free'));
  f.queued.clear();
  result = await f.call('/video/memory/release', {});
  assert.equal(result.status, 409, 'An external queued job also prevents unloading');
  f.idleQueue(); f.running.add('external-running');
  assert.equal((await f.call('/video/memory/release', {})).status, 409);
  f.running.clear();
  result = await f.call('/video/memory/release', {});
  assert.equal(result.status, 200); assert.equal(result.data.requested, true);
  const requests = f.requests.filter(item => item.path === '/free');
  assert.equal(requests.length, 1); assert.deepEqual(requests[0].body, { unload_models: true, free_memory: true });
  assert.ok(!f.requests.some(item => ['/interrupt', '/shutdown'].includes(item.path)));
  await assert.rejects(f.call('/video/memory/release', undefined, 'GET'), { statusCode: 405 });
});

test('Video memory endpoint cannot unload while a generation is preparing before it enters the Comfy queue', async t => {
  const f = await fixture(t); f.idleQueue();
  let release, entered;
  const gate = new Promise(resolve => { release = resolve; }), ready = new Promise(resolve => { entered = resolve; });
  f.objectInfo(async () => { entered(); await gate; });
  const generation = f.call('/video/generate', { settings: videoFixtureSettings() });
  await ready;
  try {
    const requestsBefore = f.requests.length, result = await f.call('/video/memory/release', {});
    assert.equal(result.status, 409); assert.equal(result.data.reason, 'busy');
    assert.ok(!f.requests.slice(requestsBefore).some(item => item.path === '/free' || item.path === '/queue'));
  } finally { release(); await generation; }
  assert.equal(f.posted.length, 1);
});

test('real Video service defers requested-format completion, preserves MP4 and serves the converted file after restart', async t => {
  const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
  const { stdout: bytes } = await promisify(execFile)(ffmpeg, ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=c=blue:s=80x80:r=8:d=0.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '1', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'], { encoding: 'buffer', windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 });
  const f = await fixture(t, { bytes, localOutput: true, settings: { output: { format: 'webm' } } }); f.finish();
  const first = (await f.call('/video/jobs/video-1')).data;
  assert.equal(first.status, 'running'); assert.equal(first.delivery.status, 'processing');
  assert.equal(first.stage.id, 'saving');
  let result = first;
  for (let i = 0; i < 300 && result.delivery.status === 'processing'; i++) {
    await new Promise(resolve => setTimeout(resolve, 20)); result = (await f.call('/video/jobs/video-1')).data;
  }
  assert.equal(result.delivery.status, 'complete', JSON.stringify(result.delivery));
  assert.equal(result.status, 'complete'); assert.equal(result.files.length, 2); assert.equal(result.delivery.localSaved, true);
  const preview = result.files.find(file => file.role === 'preview'), download = result.files.find(file => file.role === 'download');
  assert.equal(preview.filename, 'clip.mp4'); assert.equal(download.mimeType, 'video/webm');
  assert.equal(download.localPath, join(f.output, 'AWIW', 'Video', 'clip.webm'));
  const file = await f.call(download.url.replace('/api/comfy/environments/environment', ''));
  const converted = await file.file.handle.readFile(); await file.file.handle.close();
  assert.deepEqual([...converted.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3]);
  assert.deepEqual(await readFile(download.localPath), converted);
  const original = await f.call('/output', null, 'GET', new URLSearchParams({ promptId: 'video-1', index: '0' }));
  assert.deepEqual(await original.file.handle.readFile(), bytes); await original.file.handle.close();
  const viewCount = f.requests.filter(item => item.path === '/view').length;
  delete f.records['video-1']; f.offline(); await f.restart();
  const restored = (await f.call('/video/jobs/video-1')).data;
  assert.equal(restored.delivery.status, 'complete'); assert.equal(restored.files.find(file => file.role === 'download').url, download.url);
  assert.equal(f.requests.filter(item => item.path === '/view').length, viewCount, 'A completed conversion must not re-download or regenerate');
  const persisted = await f.call(download.url.replace('/api/comfy/environments/environment', ''));
  assert.deepEqual(await persisted.file.handle.readFile(), converted); await persisted.file.handle.close();
  assert.equal(f.posted.length, 0, 'CPU delivery never generates a new Comfy job');
});
