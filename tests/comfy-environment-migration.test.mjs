import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, rename, readdir, rm, symlink } from 'node:fs/promises';
import { join, dirname, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createComfyEnvironmentMigration } from '../backend/comfy-environment-migration.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
const workflow = '{"1":{"class_type":"Fixture","inputs":{}}}';
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
async function fixture(t, options = {}) {
  const scope = join(dirname(fileURLToPath(import.meta.url)), '..', '.development', 'test-data');
  await mkdir(scope, { recursive: true }); const prefix = join(scope, 'awiw-comfy-migration-'), root = await mkdtemp(prefix);
  const sourceRoot = join(root, 'source'), targetRoot = join(root, 'target'), dataDir = join(root, 'data');
  await Promise.all([sourceRoot, targetRoot, dataDir].map(path => mkdir(path, { recursive: true })));
  const state = { envs: [{ id: 'old', root: sourceRoot, python: join(sourceRoot, 'python.exe') },
    { id: 'new', root: targetRoot, python: join(targetRoot, 'python.exe') }], sources: [], scans: [], workflows: [], presets: [],
    sourcePresets: [{ id: 'preset-one', name: 'Fast', config: { memory: 'auto', attention: 'sage', outputDirectory: 'not-transferred' } }] };
  const defaults = { dataDir, getEnvironment: id => state.envs.find(row => row.id === id),
    library: { listSources: () => state.sources,
      addSource: async path => { const row = { id: 'source-' + state.sources.length, path }; state.sources.push(row); return row; },
      scanSource: async id => state.scans.push(id) },
    readPresets: async () => state.sourcePresets,
    savePreset: async (id, body) => { state.presets.push({ environmentId: id, ...body }); return { id: 'preset-import', name: body.name }; },
    saveWorkflow: async body => { state.workflows.push(body); return { id: 'workflow-import', ...body }; } };
  let manager = await createComfyEnvironmentMigration({ ...defaults, ...options }); const managers = [manager];
  t.after(async () => {
    for (const instance of managers) await instance.close().catch(() => {});
    const offset = relative(scope, root); assert.ok(!isAbsolute(offset) && !offset.startsWith('..') && root.startsWith(prefix));
    await rm(root, { recursive: true, force: true });
  });
  const put = async (path, content) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, content); return path; };
  return { state, root, sourceRoot, targetRoot, dataDir, put, get manager() { return manager; },
    review: () => manager.review({ sourceEnvironmentId: 'old', targetEnvironmentId: 'new' }),
    async restart(extra = {}) { await manager.close().catch(() => {}); manager = await createComfyEnvironmentMigration({ ...defaults, ...extra }); managers.push(manager); return manager; } };
}
const select = (plan, kind, mode) => ({ reviewId: plan.id, items: plan.items.filter(item => item.kind === kind).map(item => ({ id: item.id, ...(mode ? { mode } : {}) })) });

test('review includes both supported legacy node user directories, preserves sources and excludes runtimes/code', async t => {
  const f = await fixture(t);
  const source = await f.put(join(f.sourceRoot, 'user', 'Anythingwhatiwant', 'ModelStudio', 'model_presets.json'), '{"first":true}');
  const legacy = await f.put(join(f.sourceRoot, 'user', 'default', 'Anythingwhatiwant', 'SamplerStudio', 'sampler_presets.json'), '{"second":true}');
  await f.put(join(f.sourceRoot, 'custom_nodes', 'unknown', 'node.py'), 'do not copy');
  await f.put(join(f.sourceRoot, '.venv', 'pyvenv.cfg'), 'do not copy');
  const plan = await f.review();
  assert.equal(plan.items.filter(item => item.kind === 'node-data').length, 2);
  assert.ok(!plan.items.some(item => /\.py$|pyvenv/.test(item.path)));
  assert.deepEqual(plan.items.find(item => item.kind === 'launch-preset').config, { memory: 'auto', attention: 'sage' });
  const receipt = await f.manager.apply(select(plan, 'node-data'));
  assert.equal(receipt.status, 'complete'); assert.equal(receipt.items.length, 2);
  assert.equal(await readFile(source, 'utf8'), '{"first":true}'); assert.equal(await readFile(legacy, 'utf8'), '{"second":true}');
  assert.equal(await readFile(join(f.dataDir, 'node-data', 'ModelStudio', 'model_presets.json'), 'utf8'), '{"first":true}');
  const response = await f.manager.handle({ method: 'GET', path: '/api/comfy/migration/receipts' });
  assert.deepEqual(response.data.items.map(item => item.type), ['receipt'], 'Review documents are not presented as completed receipts.');
});

test('model copies have per-file hashes, preserve originals and reuse the same receipt without duplicate registrations', async t => {
  const f = await fixture(t);
  const model = await f.put(join(f.sourceRoot, 'models', 'diffusion_models', 'family', 'tiny.safetensors'), 'fixture model bytes');
  await f.put(join(f.sourceRoot, 'models', 'diffusion_models', 'ignored.py'), 'not imported');
  const plan = await f.review(), request = select(plan, 'models', 'copy');
  const first = await f.manager.apply(request);
  assert.equal(first.status, 'complete'); assert.equal(first.items[0].files[0].sha256, digest('fixture model bytes'));
  const output = join(f.dataDir, 'model-library', 'imports', plan.id, 'diffusion_models', 'family', 'tiny.safetensors');
  assert.equal(await readFile(output, 'utf8'), 'fixture model bytes'); assert.equal(await readFile(model, 'utf8'), 'fixture model bytes');
  assert.match(first.items[0].setupNeeded, /model paths/);
  const second = await f.manager.apply(request);
  assert.equal(second.id, first.id); assert.equal(f.state.sources.length, 1); assert.equal(f.state.scans.length, 1);
  await assert.rejects(f.manager.apply(select(plan, 'models', 'link')), /cannot change migration mode/);
  assert.ok(!(await readdir(dirname(output))).some(name => name.endsWith('.partial')));
});

test('source model changes after review prevent linking or copying, with no asset registrations', async t => {
  const f = await fixture(t); const path = await f.put(join(f.sourceRoot, 'models', 'loras', 'tiny.gguf'), 'one');
  const plan = await f.review(); await writeFile(path, 'changed size');
  const receipt = await f.manager.apply(select(plan, 'models', 'copy'));
  assert.equal(receipt.status, 'partial'); assert.match(receipt.items[0].error, /folder changed/); assert.equal(f.state.sources.length, 0);
});

test('copied model conflicts are preserved and identical pre-existing copies resume safely', async t => {
  const f = await fixture(t); await f.put(join(f.sourceRoot, 'models', 'loras', 'tiny.gguf'), 'original');
  const plan = await f.review(), output = join(f.dataDir, 'model-library', 'imports', plan.id, 'loras', 'tiny.gguf');
  await f.put(output, 'conflicting');
  const receipt = await f.manager.apply(select(plan, 'models', 'copy'));
  assert.equal(receipt.status, 'partial'); assert.equal(await readFile(output, 'utf8'), 'conflicting'); assert.equal(f.state.sources.length, 0);
  await writeFile(output, 'original');
  const retried = await f.manager.apply(select(plan, 'models', 'copy'));
  assert.equal(retried.status, 'complete'); assert.equal(f.state.sources.length, 1);
});

test('node data conflict keeps both versions; an identical destination is accepted without overwriting', async t => {
  const f = await fixture(t); const suffix = join('ModelStudio', 'model_presets.json');
  const source = await f.put(join(f.sourceRoot, 'user', 'Anythingwhatiwant', suffix), '{"version":1}');
  const output = await f.put(join(f.dataDir, 'node-data', suffix), '{"version":2}');
  const plan = await f.review(), first = await f.manager.apply(select(plan, 'node-data'));
  assert.equal(first.status, 'partial'); assert.match(first.items[0].error, /different file/);
  assert.equal(await readFile(source, 'utf8'), '{"version":1}'); assert.equal(await readFile(output, 'utf8'), '{"version":2}');
  await writeFile(output, '{"version":1}');
  assert.equal((await f.manager.apply(select(plan, 'node-data'))).status, 'complete');
});

test('duplicate apply calls are rejected before an asynchronous admission check, then imports stay idempotent', async t => {
  const entered = deferred(), resume = deferred();
  const f = await fixture(t, { isBusy: async () => { entered.resolve(); await resume.promise; return false; } });
  await f.put(join(f.sourceRoot, 'user', 'default', 'workflows', 'simple.json'), workflow);
  const plan = await f.review(), request = select(plan, 'workflow');
  const pending = f.manager.apply(request); await entered.promise;
  await assert.rejects(f.manager.apply(request), /already running/); resume.resolve();
  const receipt = await pending; assert.equal(receipt.status, 'complete');
  await f.manager.apply(request); assert.equal(f.state.workflows.length, 1);
  assert.deepEqual(f.state.workflows[0].migration, { reviewId: plan.id, itemId: request.items[0].id });
  assert.deepEqual(receipt.items[0].destination, { id: 'workflow-import', name: 'simple.json (imported)', environmentId: 'new' });
});

test('environment replacement and changed configuration reject stale reviewed state', async t => {
  const f = await fixture(t); await f.put(join(f.sourceRoot, 'user', 'workflows', 'simple.json'), workflow);
  const plan = await f.review(); f.state.envs[1].python += '-replacement';
  await assert.rejects(f.manager.apply(select(plan, 'workflow')), /environment changed/);
  assert.equal(f.state.workflows.length, 0);
});

test('failed native import is not silently replayed and explicit owner reconciliation completes it', async t => {
  let calls = 0;
  const f = await fixture(t, { saveWorkflow: async () => { calls++; throw new Error('owner disconnected after request'); } });
  await f.put(join(f.sourceRoot, 'user', 'default', 'workflows', 'simple.json'), workflow);
  const plan = await f.review(), request = select(plan, 'workflow');
  assert.equal((await f.manager.apply(request)).status, 'reconciliation-required');
  await f.restart({ saveWorkflow: async () => { calls++; return { id: 'wrong-duplicate' }; } });
  assert.equal((await f.manager.apply(request)).status, 'reconciliation-required'); assert.equal(calls, 1);
  await f.restart({ reconcileImport: async () => ({ exists: true, destination: { id: 'confirmed-owner-result' } }) });
  const reconciled = await f.manager.apply(request); assert.equal(reconciled.status, 'complete');
  assert.equal(reconciled.items[0].destination.id, 'confirmed-owner-result'); assert.equal(calls, 1);
});

test('interrupted journal write after a verified model copy resumes by hashes after restart', async t => {
  let breakWrites = false;
  const f = await fixture(t, { receiptFs: { writeFile: async (path, text, options) => {
    if (breakWrites || JSON.parse(text).items.some(item => item.files?.length)) { breakWrites = true; throw new Error('Injected interruption'); }
    return writeFile(path, text, options);
  }, rename } });
  await f.put(join(f.sourceRoot, 'models', 'loras', 'one.gguf'), 'one');
  await f.put(join(f.sourceRoot, 'models', 'loras', 'two.gguf'), 'two');
  const plan = await f.review(), request = select(plan, 'models', 'copy');
  await assert.rejects(f.manager.apply(request), /Injected interruption/);
  await f.restart();
  assert.equal((await f.manager.listReceipts())[0].status, 'interrupted');
  const receipt = await f.manager.apply(request); assert.equal(receipt.status, 'complete'); assert.equal(receipt.items[0].files.length, 2);
  assert.equal(f.state.sources.length, 1);
});

test('interrupted receipt after native owner success is retained and cannot cause a duplicate import', async t => {
  let calls = 0;
  const f = await fixture(t, { saveWorkflow: async () => { calls++; return { id: 'original-import' }; },
    receiptFs: { writeFile: async (path, text, options) => {
      if (JSON.parse(text).items.some(item => item.status === 'complete')) throw new Error('Injected receipt failure');
      return writeFile(path, text, options);
    }, rename } });
  await f.put(join(f.sourceRoot, 'user', 'workflows', 'one.json'), workflow);
  const plan = await f.review(), request = select(plan, 'workflow');
  await assert.rejects(f.manager.apply(request), /Injected receipt failure/);
  await f.restart({ saveWorkflow: async () => { calls++; return { id: 'duplicate-import' }; } });
  assert.equal((await f.manager.apply(request)).status, 'reconciliation-required'); assert.equal(calls, 1);
});

test('tampered migration paths cannot redirect writes outside the approved data layout', async t => {
  const f = await fixture(t); await f.put(join(f.sourceRoot, 'user', 'Anythingwhatiwant', 'ModelStudio', 'model_presets.json'), '{}');
  const plan = await f.review(), item = plan.items.find(item => item.kind === 'node-data'); item.suffix = '../../target/escape.json';
  await writeFile(join(f.dataDir, 'migration', plan.id + '.json'), JSON.stringify(plan));
  await assert.rejects(f.manager.apply(select(plan, 'node-data')), /Invalid node data/);
  assert.deepEqual(await readdir(f.targetRoot), []);
});

test('linked destination directories cannot redirect migration writes', async t => {
  const f = await fixture(t); await f.put(join(f.sourceRoot, 'user', 'Anythingwhatiwant', 'ModelStudio', 'model_presets.json'), '{}');
  const clean = await f.review();
  try { await symlink(f.targetRoot, join(f.dataDir, 'node-data'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (['EPERM', 'EACCES'].includes(error.code)) return t.skip('This host does not permit fixture junctions.'); throw error; }
  const receipt = await f.manager.apply(select(clean, 'node-data'));
  assert.equal(receipt.status, 'partial'); assert.match(receipt.items[0].error, /Linked migration/);
  assert.deepEqual(await readdir(f.targetRoot), []);
});

test('migration admission wraps callbacks and releases the whole reservation on partial failure', async t => {
  const events = [], admission = { leases: [{ id: 'a' }, { id: 'b' }], release: async outcome => events.push(['release', outcome.status]) };
  const f = await fixture(t, { acquireEnvironments: async input => { events.push(['acquire', input]); return admission; },
    withEnvironmentAdmission: async (lease, operation) => { assert.equal(lease, admission); events.push(['scope']); return operation(); },
    saveWorkflow: async () => { events.push(['native']); throw new Error('owner unavailable'); } });
  await f.put(join(f.sourceRoot, 'user', 'workflows', 'one.json'), workflow);
  const plan = await f.review(); const receipt = await f.manager.apply(select(plan, 'workflow'));
  assert.equal(receipt.status, 'reconciliation-required'); assert.deepEqual(events.map(event => event[0]), ['acquire', 'scope', 'native', 'release']);
  assert.deepEqual(events[0][1], { sourceEnvironmentId: 'old', targetEnvironmentId: 'new', reviewId: plan.id });
  assert.equal(events.at(-1)[1], 'failed');
});

test('only this service owned migration groups can confirm lost reservations after restart', async t => {
  const f = await fixture(t), plan = await f.review();
  const migration = { consumer: 'comfy-migration', kind: 'environment-mutation', groupId: 'owned-group', owner: { kind: 'migration', id: plan.id } };
  assert.deepEqual(f.manager.reconcileExecutionOperation(migration), { exists: false, confirmed: true });
  assert.equal(f.manager.reconcileExecutionOperation({ ...migration, consumer: 'image', kind: 'generation' }), null);
  assert.equal(f.manager.reconcileExecutionOperation({ ...migration, owner: { kind: 'prompt', id: plan.id } }), null);
  assert.equal(f.manager.reconcileExecutionOperation({ ...migration, groupId: undefined }), null);
});

test('migration cancellation keeps admission until an in-flight native import settles and preserves that import', async t => {
  const entered = deferred(), resume = deferred(), releases = []; let calls = 0;
  const f = await fixture(t, { acquireEnvironments: async () => ({ leases: [], release: async outcome => releases.push(outcome.status) }),
    saveWorkflow: async () => { calls++; entered.resolve(); await resume.promise; return { id: 'settled-import' }; } });
  await f.put(join(f.sourceRoot, 'user', 'workflows', 'one.json'), workflow);
  await f.put(join(f.sourceRoot, 'user', 'workflows', 'two.json'), workflow);
  const plan = await f.review(), request = select(plan, 'workflow'), pending = f.manager.apply(request);
  await entered.promise;
  const operation = { consumer: 'comfy-migration', kind: 'environment-mutation', groupId: 'group', owner: { kind: 'migration', id: plan.id } };
  assert.deepEqual(f.manager.cancelExecutionOperation(operation), { status: 'running' });
  assert.deepEqual(releases, []); resume.resolve();
  const receipt = await pending;
  assert.equal(receipt.status, 'canceled'); assert.equal(calls, 1); assert.equal(receipt.items[0].status, 'complete');
  assert.deepEqual(releases, ['canceled']);
  assert.deepEqual(f.manager.reconcileExecutionOperation(operation), { exists: false, confirmed: true });
});

test('completed model imports connect their reviewed categories inside the admission scope and persist manual restart guidance', async t => {
  const calls=[],lease={leases:[],release:async()=>{} };let admitted=false;
  const f=await fixture(t,{acquireEnvironments:async()=>lease,
    withEnvironmentAdmission:async(actual,operation)=>{assert.equal(actual,lease);admitted=true;try{return await operation();}finally{admitted=false;}},
    configureModelPaths:async body=>{assert.equal(admitted,true);calls.push(body);return {configPath:'C:/awiw/migration.yaml',presetId:'current',restartRequired:true};}});
  const original=await f.put(join(f.sourceRoot,'models','loras','tiny.gguf'),'original');
  const plan=await f.review(),request=select(plan,'models','link'),receipt=await f.manager.apply(request);
  assert.equal(receipt.status,'complete');assert.equal(calls.length,1);assert.equal(calls[0].targetEnvironmentId,'new');
  assert.deepEqual(calls[0].sources,[{id:'source-0',path:join(f.sourceRoot,'models','loras'),category:'loras'}]);
  assert.equal(receipt.modelPaths.restartRequired,true);assert.equal(receipt.modelPaths.automaticRestart,false);assert.equal(receipt.items[0].setupNeeded,undefined);
  assert.equal((await f.manager.apply(request)).modelPaths.configPath,'C:/awiw/migration.yaml');assert.equal(calls.length,1);assert.equal(f.state.sources.length,1);
  assert.equal(await readFile(original,'utf8'),'original');
});

test('failed target path connection resumes after restart without copying or registering models a second time', async t => {
  let calls=0;const f=await fixture(t,{configureModelPaths:async()=>{calls++;throw new Error('Target option is not supported');}});
  await f.put(join(f.sourceRoot,'models','vae','tiny.safetensors'),'model');
  const plan=await f.review(),request=select(plan,'models','copy'),failed=await f.manager.apply(request);
  assert.equal(failed.status,'partial');assert.equal(failed.items[0].status,'complete');assert.equal(failed.modelPaths.status,'failed');
  assert.match(failed.modelPaths.error,/not supported/);assert.match(failed.items[0].setupNeeded,/model paths/);
  await f.restart({configureModelPaths:async body=>{calls++;assert.equal(body.sources[0].path,join(f.dataDir,'model-library','imports',plan.id,'vae'));return {configPath:'C:/awiw/recovered.yaml',restartRequired:false};}});
  const resumed=await f.manager.apply(request);assert.equal(resumed.status,'complete');assert.equal(resumed.items[0].setupNeeded,undefined);
  assert.equal(calls,2);assert.equal(f.state.sources.length,1);assert.equal(f.state.scans.length,1);
});

test('review excludes hidden workflow metadata and unrelated JSON while retaining frontend and API workflows', async t => {
  const f=await fixture(t),base=join(f.sourceRoot,'user','default','workflows');
  const hidden=await f.put(join(base,'.index.json'),'{"name":"index"}');await f.put(join(base,'index.json'),'{"name":"index"}');
  await f.put(join(base,'settings.json'),'{"theme":"dark"}');await f.put(join(base,'invalid.json'),'{bad');
  await f.put(join(base,'api.json'),workflow);await f.put(join(base,'ui.json'),'{"nodes":[{"id":1,"type":"Fixture"}],"links":[]}');
  const plan=await f.review();assert.deepEqual(plan.items.filter(row=>row.kind==='workflow').map(row=>row.name),['api.json','ui.json']);
  assert.equal(plan.warnings.filter(row=>/preserved|Unexpected/.test(row)).length>=3,true);
  assert.equal(await readFile(hidden,'utf8'),'{"name":"index"}');
});
