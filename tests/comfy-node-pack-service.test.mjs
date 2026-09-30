import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import test from 'node:test';
import { createComfyNodePackService, probeNodePackRuntime } from '../backend/comfy-node-pack-service.mjs';

const required = ['ModelStudio', 'LoRAStudio', 'PromptEncoder', 'EmptyLatentStudio', 'SamplerStudio', 'VAEDecodeStudio', 'ImagePreview', 'GenerationArchive', 'SeedMemory'].map(name => `Anythingwhatiwant_${name}`);
const status = code => error => error.statusCode === code;
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function fixture(options = {}) {
  const root = resolve('fixture-comfy-root');
  const environment = { id: 'one', root, url: 'http://127.0.0.1:8188/' };
  const environments = new Map([[environment.id, environment]]);
  const control = { runtime: 'stopped', active: false, busy: false, disk: 'missing', missingSchema: '', requestError: false };
  const calls = { inspect: [], install: [], preview:[], update:[], probe: [], request: [], activity: [] };
  const disk = () => ({ state: control.disk, targetPath: root + '/custom_nodes/Anythingwhatiwant', bundleVersion: '0.1.0', bundleId: 'test-bundle', canInstall: control.disk === 'missing',canUpdate:control.disk==='update-available' });
  const service = createComfyNodePackService({
    pack: {
      inspect: async value => { calls.inspect.push(value); return disk(); },
      install: async value => {
        calls.install.push(value);
        if (options.install) return options.install(value);
        const installedNow = control.disk === 'missing';
        control.disk = 'installed';
        return { ...disk(), installedNow, restartRequired: installedNow };
      },
      previewUpdate:async value=>{calls.preview.push(value);return {reviewId:'review',fromVersion:'0.0.9',toVersion:'0.1.0'};},
      update:async(value,args)=>{calls.update.push({value,reviewId:args.reviewId});if(options.update)return options.update(value,args);await args.beforeCommit();control.disk='installed';return {...disk(),updatedNow:true,previousVersion:'0.0.9',backupPath:root+'/.awiw-node-backups/test/Anythingwhatiwant'};},
    },
    getEnvironment: id => { const value = environments.get(id); if (!value) throw Object.assign(new Error('Unknown environment.'), { statusCode: 404 }); return value; },
    getEnvironments:()=>[...environments.values()],
    request: async (env, path) => {
      calls.request.push({ id: env.id, path });
      if (control.requestError) throw new Error('Disconnected');
      const name = path.slice('object_info/'.length);
      return name === control.missingSchema ? {} : { [name]: { input: {} } };
    },
    isBusy: id => options.isBusy?.(id) ?? control.busy,
    runtimeActive: id => options.runtimeActive?.(id) ?? control.active,
    onActivity: event => { calls.activity.push(event); options.onActivity?.(event); },
    probe: async env => { calls.probe.push(env.id); return options.probe?options.probe(env):control.runtime; },
  });
  const call = (method = 'GET', suffix = '', id = environment.id,body={}) => service.handle({ method, path: `/api/comfy/environments/${id}/node-pack${suffix}`,body });
  return { service, call, environment, environments, control, calls, disk };
}

test('missing nodes in a stopped local installation can be installed without querying live schemas', async () => {
  const f = fixture();
  const { data } = await f.call();
  assert.equal(data.state, 'missing');
  assert.equal(data.runtime, 'stopped');
  assert.equal(data.loaded, false);
  assert.equal(data.canInstall, true);
  assert.equal(data.restartRequired, false);
  assert.deepEqual(f.calls.request, []);
  assert.deepEqual(f.calls.install, []);
  assert.equal(data.bundleVersion, '0.1.0');
});

test('an externally running ComfyUI blocks installation even when AWIW owns no runtime', async () => {
  const f = fixture();
  f.control.runtime = 'running';
  const { data } = await f.call();
  assert.equal(data.canInstall, false);
  assert.equal(data.runtime, 'running');
  await assert.rejects(f.call('POST', '/install'), status(409));
  assert.deepEqual(f.calls.install, []);
  assert.deepEqual(f.calls.activity, []);
});

test('owned active runtime and management actions also block installation', async () => {
  const f = fixture();
  f.control.active = true;
  assert.equal((await f.call()).data.runtime, 'running');
  assert.deepEqual(f.calls.probe, []);
  await assert.rejects(f.call('POST', '/install'), status(409));
  f.control.active = false;
  f.control.busy = true;
  assert.equal((await f.call()).data.canInstall, false);
  await assert.rejects(f.call('POST', '/install'), status(409));
  assert.deepEqual(f.calls.install, []);
});

test('a stopped installation emits one activity and idempotent retries return 200 without another activity', async () => {
  const f = fixture();
  const first = await f.call('POST', '/install');
  assert.equal(first.status, 201);
  assert.equal(first.data.state, 'installed');
  assert.equal(first.data.installedNow, true);
  assert.equal(first.data.loaded, false);
  assert.equal(first.data.restartRequired, true);
  assert.equal(f.calls.activity.length, 1);
  assert.equal(f.calls.activity[0].data.action, 'node-pack-installed');
  assert.equal(f.calls.activity[0].data.environmentId, 'one');
  assert.equal(f.calls.activity[0].data.route, '#comfy/workspace');
  const second = await f.call('POST', '/install');
  assert.equal(second.status, 200);
  assert.equal(second.data.installedNow, false);
  assert.equal(f.calls.activity.length, 1);
  assert.equal(f.service.busy('one'), false);
});

test('unknown reachability cannot authorize filesystem installation', async () => {
  const f = fixture();
  f.control.runtime = 'unknown';
  const { data } = await f.call();
  assert.equal(data.runtime, 'unknown');
  assert.equal(data.loaded, null);
  assert.equal(data.canInstall, false);
  await assert.rejects(f.call('POST', '/install'), status(409));
  assert.deepEqual(f.calls.request, []);
  assert.deepEqual(f.calls.install, []);
});

test('running status requires all nine workflow schemas and distinguishes a failed query', async () => {
  const f = fixture();
  f.control.runtime = 'running';
  f.control.disk = 'installed';
  const healthy = (await f.call()).data;
  assert.equal(healthy.loaded, true);
  assert.equal(healthy.restartRequired, false);
  assert.deepEqual(f.calls.request.map(call => call.path).sort(), required.map(name => `object_info/${name}`).sort());
  f.control.missingSchema = required.at(-1);
  const missing = (await f.call()).data;
  assert.equal(missing.loaded, false);
  assert.equal(missing.restartRequired, true);
  f.control.requestError = true;
  const disconnected = (await f.call()).data;
  assert.equal(disconnected.loaded, null);
  assert.equal(disconnected.restartRequired, false);
});

test('remote, URL-only, token-protected and non-root connections report unavailable without touching files', async () => {
  const cases = [
    { url: 'http://remote.example:8188/' },
    { root: '' },
    { token: 'private-token' },
    { url: 'https://127.0.0.1:8188/' },
    { url: 'http://localhost:8188/comfy/' },
  ];
  for (const value of cases) {
    const f = fixture();
    Object.assign(f.environment, value);
    const { data } = await f.call();
    assert.equal(data.state, 'unavailable', JSON.stringify(value));
    assert.equal(data.canInstall, false);
    await assert.rejects(f.call('POST', '/install'), status(400));
    assert.deepEqual(f.calls.inspect, []);
    assert.deepEqual(f.calls.install, []);
    assert.deepEqual(f.calls.probe, []);
  }
});

test('install rechecks runtime after the browser observed a stopped environment', async () => {
  const f = fixture();
  assert.equal((await f.call()).data.canInstall, true);
  f.control.runtime = 'running';
  await assert.rejects(f.call('POST', '/install'), status(409));
  assert.deepEqual(f.calls.install, []);
  assert.equal(f.service.busy('one'), false);
  f.control.runtime = 'stopped';
  assert.equal((await f.call('POST', '/install')).status, 201);
});

test('an in-progress installation blocks concurrent requests and aliases of the same root', async () => {
  const entered = deferred(), release = deferred();
  const f = fixture({ install: async () => { entered.resolve(); await release.promise; return { ...f.disk(), state: 'installed', canInstall: false, installedNow: true }; } });
  const alias = { ...f.environment, id: 'alias', root: resolve(f.environment.root, 'child', '..') };
  f.environments.set(alias.id, alias);
  if (process.platform === 'win32') f.environments.set('case-alias', { ...alias, id: 'case-alias', root: alias.root.toUpperCase() });
  const pending = f.call('POST', '/install');
  await entered.promise;
  assert.equal(f.service.busy('one'), true);
  assert.equal(f.service.busy('alias'), true);
  assert.equal((await f.call()).data.canInstall, false);
  await assert.rejects(f.call('POST', '/install'), status(409));
  await assert.rejects(f.call('POST', '/install', 'alias'), status(409));
  if (process.platform === 'win32') await assert.rejects(f.call('POST', '/install', 'case-alias'), status(409));
  assert.equal(f.calls.install.length, 1);
  release.resolve();
  assert.equal((await pending).status, 201);
  assert.equal(f.service.busy('one'), false);
});

test('close waits for an installation already started and rejects new installation requests', async () => {
  const entered = deferred(), release = deferred();
  const f = fixture({ install: async () => { entered.resolve(); await release.promise; return { ...f.disk(), state: 'installed', installedNow: true }; } });
  const pending = f.call('POST', '/install');
  await entered.promise;
  let closed = false;
  const closing = f.service.close().then(() => { closed = true; });
  await Promise.resolve();
  assert.equal(closed, false);
  await assert.rejects(f.call('POST', '/install'), status(503));
  release.resolve();
  await pending;
  await closing;
  assert.equal(closed, true);
  assert.equal(f.service.busy('one'), false);
  await assert.rejects(f.call('POST', '/install'), status(503));
});

test('installation failure releases service lock without producing a success activity', async () => {
  const f = fixture({ install: async () => { throw new Error('copy failed'); } });
  await assert.rejects(f.call('POST', '/install'), /copy failed/);
  assert.equal(f.service.busy('one'), false);
  assert.deepEqual(f.calls.activity, []);
  await f.service.close();
});

test('an activity observer failure cannot turn a completed installation into an API failure', async () => {
  const f = fixture({ onActivity: () => { throw new Error('observer failed'); } });
  const installed = await f.call('POST', '/install');
  assert.equal(installed.status, 201);
  assert.equal(installed.data.installedNow, true);
  assert.equal(f.service.busy('one'), false);
});

test('only supported node-pack routes and methods are handled', async () => {
  const f = fixture();
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/comfy/environments/one/another-route' }), null);
  await assert.rejects(f.call('PUT'), status(405));
  await assert.rejects(f.call('POST'), status(405));
  await assert.rejects(f.call('GET', '/install'), status(405));
  await assert.rejects(f.call('GET', '', 'missing'), status(404));
  assert.deepEqual(f.calls.install, []);
});

test('the runtime probe differentiates an open local listener from a refused connection', async t => {
  const server = createServer(socket => socket.destroy());
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => { if (server.listening) server.close(); });
  const environment = { url: `http://127.0.0.1:${server.address().port}/` };
  assert.equal(await probeNodePackRuntime(environment), 'running');
  await new Promise(done => server.close(done));
  assert.equal(await probeNodePackRuntime(environment), 'stopped');
});


test('managed update status, review and apply are distinct, stopped-only actions with a recovery activity',async()=>{
  const f=fixture();f.control.disk='update-available';
  assert.equal((await f.call()).data.canUpdate,true);
  assert.equal((await f.call('POST','/update/preview')).data.reviewId,'review');
  assert.deepEqual(f.calls.update,[]);
  const result=await f.call('POST','/update','one',{reviewId:'review'});
  assert.equal(result.data.updatedNow,true);assert.equal(result.data.restartRequired,true);
  assert.deepEqual(f.calls.update,[{value:f.environment.root,reviewId:'review'}]);
  assert.equal(f.calls.activity.length,1);assert.equal(f.calls.activity[0].data.action,'node-pack-updated');
  assert.ok(f.calls.activity[0].data.detail.facts.some(row=>row.value.includes('.awiw-node-backups')));
});

test('running, unknown and busy runtimes cannot review or apply updates',async()=>{
  for(const state of ['running','unknown','busy']) {
    const f=fixture();f.control.disk='update-available';
    if(state==='busy')f.control.busy=true;else f.control.runtime=state;
    assert.equal((await f.call()).data.canUpdate,false);
    await assert.rejects(f.call('POST','/update/preview'),status(409));
    await assert.rejects(f.call('POST','/update','one',{reviewId:'review'}),status(409));
    assert.deepEqual(f.calls.preview,[]);assert.deepEqual(f.calls.update,[]);
  }
});

test('update rechecks runtime and registered URL immediately before disk replacement',async()=>{
  for(const changed of ['runtime','url']) {
    const f=fixture({update:async(_root,args)=>{
      if(changed==='runtime')f.control.runtime='running';else f.environment.url='http://127.0.0.1:8189/';
      await args.beforeCommit();throw new Error('must not commit');
    }});
    f.control.disk='update-available';
    await assert.rejects(f.call('POST','/update','one',{reviewId:'review'}),status(409));
    assert.deepEqual(f.calls.activity,[]);assert.equal(f.service.busy('one'),false);
  }
});

test('update payloads reject arbitrary file paths and malformed review tokens',async()=>{
  const f=fixture();
  for(const body of [null,[],{}, {reviewId:123},{reviewId:'review',targetPath:'elsewhere'}]) await assert.rejects(f.call('POST','/update','one',body),status(400));
  await assert.rejects(f.call('POST','/update/preview','one',{replace:true}),status(400));
  assert.deepEqual(f.calls.update,[]);assert.deepEqual(f.calls.preview,[]);
});


test('same-folder registrations on other ports block file changes when running, unknown or busy',async()=>{
  for(const scenario of ['owned','external','unknown','console']) {
    const f=fixture({runtimeActive:id=>scenario==='owned'&&id==='alias',isBusy:id=>scenario==='console'&&id==='alias',probe:env=>env.id==='alias'&&scenario==='external'?'running':env.id==='alias'&&scenario==='unknown'?'unknown':'stopped'});
    f.environments.set('alias',{...f.environment,id:'alias',url:'http://127.0.0.1:8288/'});
    f.control.disk='update-available';assert.equal((await f.call()).data.canUpdate,false);
    await assert.rejects(f.call('POST','/update/preview'),status(409));
    await assert.rejects(f.call('POST','/update','one',{reviewId:'review'}),status(409));
    f.control.disk='missing';assert.equal((await f.call()).data.canInstall,false);
    await assert.rejects(f.call('POST','/install'),status(409));
    assert.equal(f.calls.update.length,0);assert.equal(f.calls.install.length,0);
  }
});

test('a same-folder alias starting while files are staged is caught before commit',async()=>{
  let aliasRunning=false;
  const f=fixture({probe:env=>env.id==='alias'&&aliasRunning?'running':'stopped',update:async(_root,args)=>{aliasRunning=true;await args.beforeCommit();throw new Error('must not commit');}});
  f.environments.set('alias',{...f.environment,id:'alias',url:'http://127.0.0.1:8288/'});
  f.control.disk='update-available';
  await assert.rejects(f.call('POST','/update','one',{reviewId:'review'}),status(409));
  assert.deepEqual(f.calls.activity,[]);assert.equal(f.service.busy('one'),false);
});
