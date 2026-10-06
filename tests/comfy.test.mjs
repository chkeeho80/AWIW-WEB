import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComfyService, validateComfyUrl } from '../backend/comfy.mjs';
import { createComfyImageService } from '../backend/comfy-image-service.mjs';
import { normalizeWorkflow, resultFiles } from '../backend/comfy-workflows.mjs';
const schema = { CLIPTextEncode: { input: { required: { text: ['STRING', { multiline: true }], clip: ['CLIP'] } }, output: ['CONDITIONING'] }, CheckpointLoaderSimple: { input: { required: { ckpt_name: [['actual.safetensors']] } }, output: ['MODEL', 'CLIP', 'VAE'] }, SaveImage: { input: { required: { images: ['IMAGE'], filename_prefix: ['STRING', { default: 'ComfyUI' }] } }, output: [] } };
const prompt = { '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'actual.safetensors' } }, '2': { class_type: 'CLIPTextEncode', inputs: { text: 'Test', clip: ['1', 1] } } };
async function fixture(t, { token = '', historyReady = true, executionManager, captureBindingValidator } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-comfy-')); let posted, deleted, failPrompt = false, historyRequests = 0, handedOff;
  const server = createServer(async (req, res) => {
    if (token) assert.equal(req.headers.authorization, `Bearer ${token}`);
    const url = new URL(req.url, 'http://localhost'); let body = ''; for await (const chunk of req) body += chunk; body = body ? JSON.parse(body) : {};
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/system_stats') return res.end(JSON.stringify({ system: { comfyui_version: 'test' }, devices: [] }));
    if (url.pathname.startsWith('/userdata/')) { handedOff={path:decodeURIComponent(url.pathname),overwrite:url.searchParams.get('overwrite'),workflow:body};return res.end(JSON.stringify(handedOff.path)); }
    if (url.pathname === '/object_info') return res.end(JSON.stringify(schema));
    if (url.pathname === '/prompt') { posted = body; if (failPrompt) { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: 'Bad workflow' }, node_errors: { '2': { errors: ['Missing input'] } } })); } return res.end(JSON.stringify({ prompt_id: 'job-1', number: 0 })); }
    if (url.pathname === '/queue') { if (req.method === 'POST') { deleted = body; return res.end('{}'); } return res.end(JSON.stringify({ queue_pending: [[0, 'job-1'], [1, 'external']], queue_running: [] })); }
    if (url.pathname.startsWith('/history')) { historyRequests++; return res.end(JSON.stringify(historyReady ? { 'job-1': { prompt: [0, 'job-1', prompt], status: { completed: true }, outputs: { '3': { images: [{ filename: 'test.png', subfolder: 'images', type: 'output' }, { filename: '../../secret.txt', type: 'output' }] } } } } : {})); }
    if (url.pathname === '/view') { assert.equal(url.searchParams.get('filename'), 'test.png'); res.setHeader('Content-Type', 'image/png'); return res.end(Buffer.from([137, 80, 78, 71])); }
    res.statusCode = 404; res.end('{}');
  });
  await listenForFetch(server);
  const service = await createComfyService({ dataDir, ...(captureBindingValidator ? { serviceFactories:{image:options=>{captureBindingValidator(options.validateExecutionBinding);return createComfyImageService(options);}} } : {}) });
  const call = (path, body, method = body ? 'POST' : 'GET', query) => service.handle({ method, path: '/api/comfy' + path, body, query });
  const environment = (await call('/environments', { name: 'Fixture', url: `http://127.0.0.1:${server.address().port}`, token })).data;
  if (executionManager) service.attachExecutionManager(executionManager);
  t.after(async () => { await service.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(dataDir, { recursive: true, force: true }); });
  return { call, environment, dataDir, attachExecutionManager:manager=>service.attachExecutionManager(manager), get handedOff(){return handedOff;}, get posted() { return posted; }, get deleted() { return deleted; }, get historyRequests() { return historyRequests; }, complete() { historyReady = true; }, fail() { failPrompt = true; } };
}

test('native workspace handoff saves an unchanged graph under a unique Comfy workflow name',async t=>{
  const f=await fixture(t),path=`/environments/${f.environment.id}/workspace-workflow`;
  const workflow={nodes:[{id:1,type:'CustomNode',pos:[1,2],widgets_values:['original']}],links:[],extra:{layout:'keep'}};
  const first=await f.call(path,{name:'../original',workflow});assert.equal(first.status,201);
  assert.deepEqual(f.handedOff.workflow,workflow);assert.equal(f.handedOff.overwrite,'false');assert.match(f.handedOff.path,/^\/userdata\/workflows\/AWIW\/[^/]+\.json$/);
  const second=await f.call(path,{name:'../original',workflow});assert.notEqual(first.data.path,second.data.path);
  await assert.rejects(f.call(path,{workflow:[]}),/Provide a ComfyUI workflow/);
});
test('Comfy connection, schema, API workflow persistence and submit preserve actual inputs', async t => {
  const f = await fixture(t), path = `/environments/${f.environment.id}`;
  const checked = await f.call(path + '/check', {}); assert.equal(checked.data.connection, 'connected'); assert.equal(checked.data.system.system.comfyui_version, 'test');
  assert.deepEqual((await f.call(path + '/schema')).data.nodes, schema);
  const saved = await f.call('/workflows', { name: 'Persisted', workflow: prompt }); assert.deepEqual(saved.data.prompt, prompt);
  const persisted = JSON.parse(await readFile(join(f.dataDir, 'comfy', 'state.json'), 'utf8')); assert.equal(persisted.workflows[0].name, 'Persisted');
  assert.equal((await f.call(path + '/submit', { workflow: prompt })).status, 202); assert.deepEqual(f.posted.prompt, prompt); assert.ok(f.posted.client_id);
  const queue = (await f.call(path + '/queue')).data.items; assert.equal(queue[0].own, true); assert.equal(queue[1].own, false);
  await assert.rejects(f.call(path + '/cancel', { promptId: 'external' }), /Only jobs/);
  await f.call(path + '/cancel', { promptId: 'job-1' }); assert.deepEqual(f.deleted, { delete: ['job-1'] });
});

test('native cancellation cannot contact a replacement installation for an older queued job', async t => {
  let current='first';
  const binding=env=>({adapterId:'comfy',environmentId:env,registryId:'comfy:'+env,identity:current});
  const manager={refresh:async()=>{},selection:()=>({environment:null}),busy:()=>false,
    bindingForEnvironment:({environmentId})=>binding(environmentId),
    assertBinding:supplied=>{if(supplied.identity!==current)throw Object.assign(new Error('Installation changed.'),{statusCode:409,code:'execution_binding_changed'});return binding(supplied.environmentId);},
    acquire:async({environmentId})=>({binding:binding(environmentId),attachOwner:async()=>{},release:async()=>{}}),observeOwner:async()=>{}};
  const f=await fixture(t,{executionManager:manager,historyReady:false}),base=`/environments/${f.environment.id}`;
  await f.call(base+'/submit',{workflow:prompt});current='replacement';
  await assert.rejects(f.call(base+'/cancel',{promptId:'job-1'}),{code:'execution_binding_changed'});
  assert.equal(f.deleted,undefined);assert.equal(f.historyRequests,0);
  const native=JSON.parse(await readFile(join(f.dataDir,'comfy','state.json'),'utf8'));
  assert.equal(native.jobs[0].status,'queued');assert.equal(native.jobs[0].executionBinding.identity,'first');
});

test('an unbound historical job cannot send cancellation to an unidentified current installation',async t=>{
  const f=await fixture(t,{historyReady:false}),base=`/environments/${f.environment.id}`;
  await f.call(base+'/submit',{workflow:prompt});
  const before=await readFile(join(f.dataDir,'comfy','state.json'),'utf8');f.attachExecutionManager({});
  await assert.rejects(f.call(base+'/cancel',{promptId:'job-1'}),error=>error.code==='execution_owner_unverified'&&/originating installation/.test(error.message));
  assert.equal(f.deleted,undefined);assert.equal(f.historyRequests,0);
  assert.equal(await readFile(join(f.dataDir,'comfy','state.json'),'utf8'),before);
});

test('execution capture returns the authoritative profile instead of caller supplied provenance', async t => {
  let validate;
  const canonical={adapterId:'comfy',environmentId:'',registryId:'',identity:'same-installation',profileRevision:'current',profile:{software:{version:'verified'}}};
  const manager={refresh:async()=>{},selection:()=>({environment:null}),bindingForEnvironment:()=>structuredClone(canonical),
    assertBinding:value=>{assert.equal(value.identity,canonical.identity);return structuredClone(canonical);}};
  const f=await fixture(t,{executionManager:manager,captureBindingValidator:value=>{validate=value;}});
  canonical.environmentId=f.environment.id;canonical.registryId='comfy:'+f.environment.id;
  const forged={...structuredClone(canonical),profileRevision:'invented',profile:{software:{version:'caller supplied'}}};
  const captured=await validate(f.environment.id,forged);assert.deepEqual(captured,canonical);assert.notDeepEqual(captured,forged);
  captured.profile.software.version='mutated';assert.equal((await validate(f.environment.id,forged)).profile.software.version,'verified');
});
test('Comfy outputs are scoped to exact history entries and preserve validation errors', async t => {
  const f = await fixture(t), path = `/environments/${f.environment.id}`;
  const history = (await f.call(path + '/history')).data.items; assert.equal(history[0].files.length, 1);
  const output = await f.call(path + '/output', null, 'GET', new URLSearchParams({ promptId: 'job-1', index: '0', filename: '../../secret' }));
  assert.equal(output.file.mime, 'image/png'); assert.deepEqual(await output.file.handle.readFile(), Buffer.from([137, 80, 78, 71])); await output.file.handle.close();
  await assert.rejects(f.call(path + '/output', null, 'GET', new URLSearchParams({ promptId: 'job-1', index: '1' })), /not in ComfyUI history/);
  f.fail(); await assert.rejects(f.call(path + '/submit', { workflow: prompt }), error => error.statusCode === 400 && error.message === 'Bad workflow' && Boolean(error.details['2']));
});
test('Tasks events polling persists provider completion without opening Workspace history', async t => {
  const f = await fixture(t, { token: 'fixture-token', historyReady: false }), path = `/environments/${f.environment.id}`;
  await f.call(path + '/submit', { workflow: prompt });
  assert.equal(f.historyRequests, 0);
  const waiting = (await f.call('/events')).data.jobs.find(job => job.promptId === 'job-1');
  assert.equal(waiting.status, 'queued'); assert.equal(f.historyRequests, 1);
  f.complete();
  const finished = (await f.call('/events')).data.jobs.find(job => job.promptId === 'job-1');
  assert.equal(finished.status, 'complete'); assert.ok(finished.finishedAt); assert.equal(f.historyRequests, 2);
  const persisted = JSON.parse(await readFile(join(f.dataDir, 'comfy', 'state.json'), 'utf8'));
  assert.equal(persisted.jobs.find(job => job.promptId === 'job-1').status, 'complete');
  await f.call('/events'); assert.equal(f.historyRequests, 2, 'completed jobs no longer trigger provider polling');
});
test('standard graph translation resolves connections and rejects unsupported custom controls', () => {
  const graph = { nodes: [{ id: 1, type: 'CheckpointLoaderSimple', widgets_values: ['actual.safetensors'] }, { id: 2, type: 'CLIPTextEncode', inputs: [{ name: 'clip', link: 8 }], widgets_values: ['Test'] }], links: [[8, 1, 1, 2, 1, 'CLIP']] };
  const converted = normalizeWorkflow(graph, schema).prompt; assert.deepEqual(converted['2'].inputs, prompt['2'].inputs);
  graph.nodes[1].widgets_values.push('unrecognized'); assert.throws(() => normalizeWorkflow(graph, schema), /unsupported custom controls/);
  assert.throws(() => normalizeWorkflow({ '2': { class_type: 'Test', inputs: { x: ['missing', 0] } } }), /unavailable output/);
  assert.deepEqual(resultFiles({ outputs: { x: { images: [{ filename: 'ok.png', subfolder: '../private' }, { filename: 'ok.png', subfolder: '/private' }] } } }), []);
});
test('Comfy URL validation rejects secrets, redirect-style URLs and metadata hosts', async () => {
  for (const url of ['file:///tmp/a', 'http://user:secret@localhost:8188', 'http://localhost/?token=secret', 'http://169.254.169.254/', 'http://metadata.google.internal/']) await assert.rejects(validateComfyUrl(url, { resolveDns: false }));
  assert.equal((await validateComfyUrl('http://127.0.0.1:8188/comfy', { resolveDns: false })).href, 'http://127.0.0.1:8188/comfy/');
});

test('native output keys use the same exact-file validation and deduplicate standard aliases', () => {
  const image = { filename: 'result.png', subfolder: 'AWIW\\Krea2\\2026-09-27', type: 'output' };
  const files = resultFiles({ outputs: { '8': { images: [image], generation_archive_files: [image, { filename: 'secret.png', subfolder: '..\\private' }, { filename: '../secret.png', type: 'output' }] },
    '7': { image_preview_images: [{ filename: 'preview.png', type: 'temp' }] }, '9': null } });
  assert.deepEqual(files, [
    { nodeId: '7', filename: 'preview.png', subfolder: '', type: 'temp', kind: 'images' },
    { nodeId: '8', filename: 'result.png', subfolder: 'AWIW/Krea2/2026-09-27', type: 'output', kind: 'images' },
  ]);
});
