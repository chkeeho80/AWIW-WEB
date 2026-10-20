import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { createComfyManagement } from '../backend/comfy-management.mjs';

async function fixture(t, { inspectUpdateRuntime, stopUpdateRuntime, execute = async () => {} } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'awiw-update-status-')), root = join(dir, 'ComfyUI');
  await mkdir(root); await writeFile(join(root, 'main.py'), '# fixture');
  let activity = { runtime: { state: 'running', owned: true, pid: 123 }, consoleBusy: false }, reviewCount = 0, checkCount = 0, pauseReview = null;
  const env = { id: 'test', root, python: '', url: 'http://127.0.0.1:1' };
  const service = await createComfyManagement({ dir, getEnv: () => env, saveEnvironments: async () => {}, log: () => {},
    getEnvironmentActivity: () => activity, inspectUpdateRuntime, stopUpdateRuntime,
    createOperations: () => ({ inventory: async () => ({ root, core: {}, nodes: [] }), check: async () => { checkCount++; return { rows: [] }; },
      review: async (_, body, plan) => { reviewCount++; if (pauseReview) await pauseReview; plan.description = 'Fixture preview'; plan.targets = []; }, execute }) });
  const call = (action, body) => service.handle({ path: '/api/comfy/environments/test/' + action, method: body ? 'POST' : 'GET', body });
  t.after(async () => { await service.close(); await rm(dir, { recursive: true, force: true }); });
  return { service, env, call, counts: () => ({ reviewCount, checkCount }), setActivity: value => { activity = value; }, pause: promise => { pauseReview = promise; } };
}

test('running Comfy allows update previews and checks, exposes accurate ownership, and blocks apply and installation actions', async t => {
  const f = await fixture(t);
  for (const endpoint of ['management', 'jobs']) {
    const data = (await f.call(endpoint)).data;
    assert.deepEqual(data.runtime, { state: 'running', owned: true, pid: 123 });
    assert.equal(data.operation.canReview, true); assert.equal(data.operation.canApply, false);
    assert.equal(data.operation.blocker.code, 'runtime_running');
  }
  for (const kind of ['core-update', 'nodes-update', 'git-update']) {
    const plan = (await f.call('review', { kind, names: ['fixture'] })).data;
    assert.equal(plan.operation.blocker.kind, 'runtime', 'own review lock must not become the blocker');
    assert.equal(plan.canApply, false); assert.equal(plan.applyBlocker.code, 'runtime_running');
    await assert.rejects(f.call('apply', { planId: plan.id }), error => error.statusCode === 409 && error.code === 'runtime_running');
  }
  await f.call('update-check', {}); assert.equal(f.counts().checkCount, 1);
  await assert.rejects(f.call('review', { kind: 'node-remove' }), error => error.code === 'runtime_running');
  await assert.rejects(f.call('review', { kind: 'node-registry-install' }), error => error.code === 'runtime_running');
  f.setActivity({ runtime: { state: 'starting', owned: false, pid: null }, consoleBusy: false });
  assert.equal((await f.call('jobs')).data.operation.canApply, false);
  f.setActivity({ runtime: { state: 'starting-slow', owned: true, pid: 123 }, consoleBusy: false });
  assert.equal((await f.call('jobs')).data.operation.canApply, false);
});

test('review and check cannot overlap, and a busy console has a distinct actionable blocker', async t => {
  const f = await fixture(t); let release;
  f.pause(new Promise(resolve => { release = resolve; }));
  const first = f.call('review', { kind: 'core-update' });
  try {
    assert.equal(f.service.hasActiveAction('test'), true);
    await assert.rejects(f.call('review', { kind: 'nodes-update' }), error => error.code === 'management_busy');
    await assert.rejects(f.call('update-check', {}), error => error.code === 'management_busy');
    assert.equal((await f.call('jobs')).data.operation.canReview, false);
    const summary = await f.service.handle({ method: 'GET', path: '/api/comfy/environments/test/management/mcp/jobs',
      query: new URLSearchParams() });
    assert.equal(summary.data.operation.canReview, false);
    assert.equal(summary.data.operation.blocker.code, 'management_busy');
  } finally { release(); await first; }
  assert.equal(f.service.hasActiveAction('test'), false); assert.equal(f.counts().reviewCount, 1);
  f.setActivity({ runtime: { state: 'running', owned: true, pid: 123 }, consoleBusy: true });
  await assert.rejects(f.call('review', { kind: 'core-update' }), error => error.code === 'console_busy');
  await assert.rejects(f.call('update-check', {}), error => error.code === 'console_busy');
});

test('apply rechecks a runtime started after review and independently checks the actual listening port', async t => {
  const f = await fixture(t);
  f.setActivity({ runtime: { state: 'stopped', owned: false, pid: null }, consoleBusy: false });
  const plan = (await f.call('review', { kind: 'core-update' })).data;
  assert.equal(plan.operation.blocker, null); assert.equal(plan.canApply, true);
  f.setActivity({ runtime: { state: 'running', owned: true, pid: 456 }, consoleBusy: false });
  await assert.rejects(f.call('apply', { planId: plan.id }), error => error.code === 'runtime_running');
  f.setActivity({ runtime: { state: 'stopped', owned: false, pid: null }, consoleBusy: false });
  const listener = createServer(); await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => listener.close(resolve)));
  f.env.url = `http://127.0.0.1:${listener.address().port}`;
  const external = (await f.call('review', { kind: 'nodes-update' })).data;
  assert.equal(external.canApply, false); assert.equal(external.operation.runtime.owned, false);
  for (const endpoint of ['management', 'jobs']) assert.equal((await f.call(endpoint)).data.operation.blocker.code, 'runtime_unowned');
  await assert.rejects(f.call('apply', { planId: external.id }), error => error.code === 'runtime_running');
});

async function finished(f, id) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const job = f.service.jobs().find(row => row.id === id);
    if (job && !['queued', 'running'].includes(job.status)) return job;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail('Fixture job did not finish.');
}

test('owned idle Comfy update publishes stopping stage under reservation, then applies and remains stopped', async t => {
  let f, stopCalls = 0, executions = 0, stopEntered, releaseStop;
  const entered = new Promise(resolve => { stopEntered = resolve; });
  const gate = new Promise(resolve => { releaseStop = resolve; });
  t.after(() => releaseStop());
  f = await fixture(t, {
    inspectUpdateRuntime: async () => ({canStopForUpdate:true,runId:'owned-run-one'}),
    stopUpdateRuntime: async (env, body) => {
      assert.equal(f.service.hasActiveAction(env.id), true);
      assert.deepEqual(body, {runId:'owned-run-one'});
      stopCalls++; stopEntered(); await gate;
      f.setActivity({runtime:{state:'stopped',owned:false,pid:null}});
    },
    execute: async () => { assert.equal(stopCalls,1); executions++; },
  });
  const plan = (await f.call('review',{kind:'core-update'})).data;
  assert.equal(plan.operation.canStopForUpdate,true,'review itself exposes fresh capability despite its inspection lock');
  assert.equal(plan.canApply,false,'ordinary Apply remains forbidden');
  await assert.rejects(f.call('apply',{planId:plan.id}),error=>error.code==='runtime_running');
  const accepted = (await f.call('apply',{planId:plan.id,stopRuntime:true})).data;
  await entered;
  const running = (await f.call('jobs')).data;
  assert.equal(running.jobs.find(job=>job.id===accepted.id).stage,'stopping-runtime');
  assert.equal(running.operation.blocker.code,'management_busy');
  assert.equal(executions,0);
  await assert.rejects(f.call('apply',{planId:plan.id,stopRuntime:true}),error=>error.code==='management_busy');
  releaseStop();
  const result = await finished(f,accepted.id);
  assert.equal(result.status,'complete'); assert.equal(executions,1);
  assert.deepEqual(result.runtimeStop,{runId:'owned-run-one',status:'stopped',automaticRestart:false,stoppedAt:result.runtimeStop.stoppedAt});
  assert.match(result.output,/remain stopped/);
  assert.equal((await f.call('jobs')).data.runtime.owned,false);
});

test('fresh busy readiness blocks before stopping and retains the reviewed plan for a later idle retry', async t => {
  let f, busy = true, stops = 0, inspectionsUnderLock = 0;
  f = await fixture(t, {
    inspectUpdateRuntime: async () => {
      if(f.service.hasActiveAction('test'))inspectionsUnderLock++;
      return busy ? {canStopForUpdate:false,blocker:{kind:'generation',code:'generation_busy',message:'Fixture generation is queued.'}} : {canStopForUpdate:true,runId:'idle-run'};
    },
    stopUpdateRuntime: async () => {stops++;f.setActivity({runtime:{state:'stopped',owned:false,pid:null}});},
  });
  const plan=(await f.call('review',{kind:'nodes-update'})).data;
  assert.equal(plan.operation.canStopForUpdate,false);assert.equal(plan.applyBlocker.code,'generation_busy');
  await assert.rejects(f.call('apply',{planId:plan.id,stopRuntime:true}),error=>error.code==='generation_busy');
  assert.equal(stops,0);assert.equal(f.service.jobs().length,0);assert.equal(f.service.hasActiveAction('test'),false);
  busy=false;
  const job=(await f.call('apply',{planId:plan.id,stopRuntime:true})).data;
  assert.equal((await finished(f,job.id)).status,'complete');assert.equal(stops,1);assert.ok(inspectionsUnderLock>=3);
});

test('managed stop fails closed for missing inspectors, unowned sessions and malformed boolean options', async t => {
  const f=await fixture(t);
  const plan=(await f.call('review',{kind:'git-update'})).data;
  assert.equal(plan.operation.canStopForUpdate,false);
  await assert.rejects(f.call('apply',{planId:plan.id,stopRuntime:'true'}),{statusCode:400});
  await assert.rejects(f.call('apply',{planId:plan.id,stopRuntime:true}),error=>error.code==='runtime_running');
  f.setActivity({runtime:{state:'running',owned:false,pid:null}});
  await assert.rejects(f.call('apply',{planId:plan.id,stopRuntime:true}),error=>error.code==='runtime_unowned');
  f.setActivity({runtime:{state:'starting',owned:true,pid:123}});
  await assert.rejects(f.call('apply',{planId:plan.id,stopRuntime:true}),error=>error.code==='runtime_transition');
  f.setActivity({runtime:{state:'stopped',owned:false,pid:null}});
  const install=(await f.call('review',{kind:'node-registry-install'})).data;
  await assert.rejects(f.call('apply',{planId:install.id,stopRuntime:true}),{statusCode:400});
  assert.equal(f.service.jobs().length,0);
});

test('failed owned stop or a still-listening address never executes update commands', async t => {
  for(const mode of ['stop-failed','port-still-open'])await t.test(mode,async t=>{
    let f, executions=0;
    f=await fixture(t,{inspectUpdateRuntime:async()=>({canStopForUpdate:true,runId:'owned'}),
      stopUpdateRuntime:async()=>{if(mode==='stop-failed')throw Error('Fixture owned stop failed.');f.setActivity({runtime:{state:'stopped',owned:false,pid:null}});},
      execute:async()=>{executions++;}});
    let listener;
    if(mode==='port-still-open'){
      listener=createServer();await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve));
      f.env.url=`http://127.0.0.1:${listener.address().port}`;
      t.after(()=>new Promise(resolve=>listener.close(resolve)));
    }
    const plan=(await f.call('review',{kind:'core-update'})).data;
    const job=(await f.call('apply',{planId:plan.id,stopRuntime:true})).data;
    const result=await finished(f,job.id);
    assert.equal(result.status,'failed');assert.equal(executions,0);assert.equal(f.service.hasActiveAction('test'),false);
    assert.match(result.error,mode==='stop-failed'?/stop failed/:/still in use/);
    if(mode==='port-still-open')assert.equal(result.runtimeStop.status,'stopped');
  });
});

test('environment changes during owned stop prevent subsequent update mutation', async t => {
  let f, executions=0;
  f=await fixture(t,{inspectUpdateRuntime:async()=>({canStopForUpdate:true,runId:'owned'}),
    stopUpdateRuntime:async()=>{f.setActivity({runtime:{state:'stopped',owned:false,pid:null}});f.env.url='http://127.0.0.1:2';},
    execute:async()=>{executions++;}});
  const plan=(await f.call('review',{kind:'core-update'})).data;
  const job=(await f.call('apply',{planId:plan.id,stopRuntime:true})).data;
  const result=await finished(f,job.id);
  assert.equal(result.status,'failed');assert.match(result.error,/environment changed/);assert.equal(executions,0);
});
