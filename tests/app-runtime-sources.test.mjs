import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppRuntimeSources } from '../backend/app-runtime-sources.mjs';
import { createAppRuntime } from '../backend/app-runtime.mjs';

const jobs = items => ({ activityJobs: () => items });

test('Director planning prevents server restart until its asynchronous owner has finished', async () => {
  let status = 'running';
  const sources = createAppRuntimeSources({ comfy: fakeComfy(), director: { activityJobs: () => [{ id: 'plan-one', status }] } });
  const runtime = createAppRuntime({ managed: true, requestAction() {}, ...sources });
  const snapshot = await runtime.snapshot();
  assert.equal(snapshot.activeTasks[0].action, 'director-ai');
  await assert.rejects(runtime.handle({ method: 'POST', path: '/api/app/runtime/restart', body: {} }), error => error.code === 'runtime_busy');
  status = 'complete';
  assert.equal((await runtime.snapshot()).activeTaskCount, 0);
});

test('external Director admissions protect restart before a shared native job or Video activity record exists', async () => {
  let status = 'queued';
  const calls = [], director = { activityJobs: () => [], mcpExecution: { activityJobs: () => [{ id: 'operation-one', status,
    phase: 'accepted', projectId: 'work-one', shotId: 'shot-one', title: 'private prompt and path', operationId: 'operation-one' }] } };
  const sources = createAppRuntimeSources({ comfy: fakeComfy(), director });
  const runtime = createAppRuntime({ managed: true, requestAction: action => calls.push(action), ...sources });
  for (status of ['queued', 'running', 'canceling']) {
    const snapshot = await runtime.snapshot();
    assert.equal(snapshot.activeTaskCount, 1); assert.equal(snapshot.activeTasks[0].id, 'director-operation:operation-one');
    assert.equal(snapshot.activeTasks[0].action, 'director-operation'); assert.match(snapshot.activeTasks[0].titleEn, /shot generation/);
    assert.equal(JSON.stringify(snapshot.activeTasks).includes('private'), false);
    for (const action of ['restart', 'stop']) await assert.rejects(runtime.handle({ method: 'POST', path: '/api/app/runtime/' + action, body: {} }), error => error.code === 'runtime_busy');
  }
  status = 'succeeded'; assert.equal((await runtime.snapshot()).activeTaskCount, 0); assert.deepEqual(calls, []);
});

test('external Film assembly protects restart independently from shot generation and unknown is not claimed active', async () => {
  let status = 'queued';
  const sources = createAppRuntimeSources({ comfy: fakeComfy(), director: { activityJobs: () => [],
    mcpFilm: { activityJobs: () => [{ id: 'render-one', status, phase: 'rendering' }] } } });
  const runtime = createAppRuntime({ managed: true, requestAction() {}, ...sources });
  for (status of ['queued', 'running', 'canceling']) {
    const snapshot = await runtime.snapshot();
    assert.equal(snapshot.activeTaskCount, 1); assert.equal(snapshot.activeTasks[0].action, 'director-film-render');
    assert.match(snapshot.activeTasks[0].titleEn, /film assembly/);
    await assert.rejects(runtime.handle({ method: 'POST', path: '/api/app/runtime/restart', body: {} }), error => error.code === 'runtime_busy');
  }
  status = 'unknown'; assert.equal((await runtime.snapshot()).activeTaskCount, 0);
});

test('unknown external Director ownership is preserved without claiming a GPU job and native queue guards remain authoritative', async () => {
  const queue = [], operation = { id: 'unknown-operation', status: 'unknown', phase: 'native-ack-unknown' };
  const comfy = fakeComfy({ environments: [{ id: 'env', connection: 'connected' }], runtimes: { env: { owned: true, state: 'running' } }, queues: { env: queue } });
  const director = { activityJobs: () => [], mcpExecution: { activityJobs: () => [operation] } };
  const sources = createAppRuntimeSources({ comfy, director });
  assert.deepEqual(await sources.getActiveTasks(), []); assert.equal(operation.status, 'unknown');
  queue.push({ promptId: 'exact-unresolved-native', status: 'running' });
  let active = await sources.getActiveTasks(); assert.equal(active.length, 1); assert.equal(active[0].action, 'execution');
  comfy.execution.queue = async () => { throw Error('Cannot verify native queue'); };
  active = await sources.getActiveTasks(); assert.equal(active.length, 1); assert.equal(active[0].action, 'queue-check');
  assert.equal(operation.status, 'unknown', 'Runtime inspection never adopts, cancels or resolves retained external ownership.');
});

test('Director planning and external shot activity keep separate owners without legacy cancel controls', async () => {
  const sources = createAppRuntimeSources({ comfy: fakeComfy(), director: {
    activityJobs: () => [{ id: 'same-id', status: 'running' }],
    mcpExecution: { activityJobs: () => [{ id: 'same-id', status: 'queued' }] },
  } });
  const active = await sources.getActiveTasks();
  assert.deepEqual(active.map(item => item.action), ['director-ai', 'director-operation']);
  assert.equal(new Set(active.map(item => item.id)).size, 2);
  assert.equal(active.some(item => Object.hasOwn(item, 'controls')), false);
});

test('editing image guidance counts as an active task during both inference and preflight reservations', async () => {
  const comfy = fakeComfy({ environments: [{ id: 'edit-env', connection: 'unchecked' }] });
  const service = { activityJobs: () => [], busy: id => id === 'edit-env' };
  const adapter = createAppRuntimeSources({ comfy, imageEditGuidance: service });
  const preparing = await adapter.getActiveTasks(); assert.equal(preparing.length, 1); assert.equal(preparing[0].action, 'image-edit-guidance');
  service.activityJobs = () => [{ id: 'guidance-one', status: 'running', environmentId: 'edit-env' }];
  const running = await adapter.getActiveTasks(); assert.equal(running.length, 1); assert.match(running[0].id, /guidance-one/);
  service.activityJobs = () => [{ id: 'guidance-one', status: 'complete', environmentId: 'edit-env' }];
  assert.equal((await adapter.getActiveTasks()).length, 1, 'A completed older analysis cannot hide the next preflight reservation.');
  service.busy = () => false;
  assert.deepEqual(await adapter.getActiveTasks(), []);
});
const operations = items => ({ activityOperations: () => items });
function fakeComfy({ environments = [], runtimes = {}, queues = {}, activity = [], events = [] } = {}) {
  const calls = [];
  return { calls, listEnvironments: () => environments,
    runtime: { async readRuntime(input) {
      calls.push(['runtime', input]);
      const result = runtimes[input.environmentId] ?? { owned: false, state: 'stopped' };
      if (result instanceof Error) throw result;
      return { runtime: result, history: [{ token: 'secret' }], logs: 'private' };
    } },
    execution: { async queue(id) { calls.push(['queue', id]); const result = queues[id] ?? [];
      if (result instanceof Error) throw result;
      return { items: result, workflow: 'do-not-copy', token: 'private' };
    } },
    activityJobs: () => activity, videos: { projects: { activityEvents: () => events } },
  };
}

test('runtime sources collect authoritative foreground owners without relying on paginated Activity history', async () => {
  const services = {
    civitai: jobs([{ id: 'download', kind: 'download', status: 'running' }, { id: 'sync', kind: 'sync', status: 'queued' },
      { id: 'scan', kind: 'scan', status: 'running' }]),
    modelHub: jobs([{ id: 'model-download', status: 'queued', path: 'private' }]),
    modelActions: operations([{ id: 'rename', kind: 'rename', status: 'applying', files: ['private'] }]),
    assetMoves: operations([{ id: 'move', status: 'applying' }]), assetDeletions: operations([{ id: 'delete', status: 'applying' }]),
    promptReferences: jobs([{ id: 'references', status: 'running' }]), promptAi: jobs([{ id: 'prompt', status: 'queued' }]),
    radioAi: jobs([{ id: 'radio', status: 'running' }]), musicAi: jobs([{ id: 'lyrics', status: 'running' }]),
    videoIdeas: jobs([{ id: 'video-idea', status: 'running' }]),
    studio: { activityDrafts: () => [{ id: 'draft', kind: 'article', state: 'creating', title: 'private' }] },
    comfy: fakeComfy({ activity: [{ id: 'generation', kind: 'execution', status: 'submitting' },
      { id: 'update', kind: 'core-update', status: 'running' }], events: [
      { kind: 'video-project-run', data: { id: 'sequence', status: 'stopping' } },
      { kind: 'video-project-export', data: { id: 'export', status: 'exporting' } },
    ] }),
  };
  const active = await createAppRuntimeSources(services).getActiveTasks();
  assert.equal(active.length, 16);
  assert.deepEqual(new Set(active.map(item => item.action)), new Set(['download', 'sync', 'model-download', 'model-operation',
    'asset-move', 'asset-deletion', 'prompt-reference', 'ai', 'radio-ai', 'music-ai', 'video-ai', 'studio-submit', 'execution', 'core-update', 'video-sequence', 'video-export']));
  assert.equal(active.filter(item => item.action === 'scan').length, 0);
  assert.equal(JSON.stringify(active).includes('private'), false);
});

test('owned idle Comfy sessions can close while reachable external sessions remain outside AWIW ownership', async () => {
  const comfy = fakeComfy({ environments: [
    { id: 'owned', name: 'Local Comfy', connection: 'connected', path: 'private' },
    { id: 'external', name: 'External Comfy', connection: 'connected' },
    { id: 'unchecked', connection: 'unchecked' }, { id: 'stale', connection: 'connected' },
  ], runtimes: { owned: { owned: true, state: 'running', commandLine: 'private' } },
  queues: { stale: new Error('unavailable') },
  });
  const sources = createAppRuntimeSources({ comfy });
  const [active, impact] = await Promise.all([sources.getActiveTasks(), sources.getComfyImpact()]);
  assert.deepEqual(active, []);
  assert.deepEqual(impact, { ownedComfy: [{ name: 'Local Comfy' }], externalComfyCount: 1 });
  assert.equal(comfy.calls.filter(([kind]) => kind === 'runtime').length, 4);
  assert.deepEqual(comfy.calls.filter(([kind]) => kind === 'queue').map(([, id]) => id).sort(), ['external', 'owned', 'stale']);
  assert.equal(JSON.stringify(impact).includes('private'), false);
});

test('native canvas queue work is protected even when it has no AWIW Activity record', async () => {
  const comfy = fakeComfy({ environments: [{ id: 'comfy', connection: 'connected' }],
    runtimes: { comfy: { owned: true, state: 'running' } }, queues: { comfy: [
      { promptId: 'awiw-prompt', status: 'running' }, { promptId: 'native-prompt', status: 'pending' },
    ] }, activity: [{ id: 'stored-job', environmentId: 'comfy', promptId: 'awiw-prompt', kind: 'execution', status: 'running' }],
  });
  const active = await createAppRuntimeSources({ comfy }).getActiveTasks();
  assert.equal(active.length, 2); assert.deepEqual(active.map(item => item.status), ['running', 'queued']);
  assert.ok(active.some(item => item.id.includes('native-prompt')));
  const runtime = createAppRuntime({ managed: true, requestAction() { assert.fail('Busy generation must not stop.'); },
    ...createAppRuntimeSources({ comfy }) });
  await assert.rejects(runtime.handle({ method: 'POST', path: '/api/app/runtime/stop', body: {} }), error => error.code === 'runtime_busy');
});

test('an unavailable owned generation queue blocks shutdown with a clear task instead of declaring idle', async () => {
  const comfy = fakeComfy({ environments: [{ id: 'comfy', name: 'Local Comfy' }],
    runtimes: { comfy: { owned: true, state: 'running' } }, queues: { comfy: new Error('private network failure') },
  });
  const sources = createAppRuntimeSources({ comfy });
  const [active, impact] = await Promise.all([sources.getActiveTasks(), sources.getComfyImpact()]);
  assert.equal(active.length, 1); assert.equal(active[0].action, 'queue-check');
  assert.match(active[0].titleEn, /could not be checked/); assert.equal(JSON.stringify(active).includes('private'), false);
  assert.deepEqual(impact.ownedComfy, [{ name: 'Local Comfy' }]);
});

test('an obsolete unverified execution record does not block a verified idle queue while current native work stays protected', async () => {
  const queue = [], activity = [{ id: 'old-job', environmentId: 'comfy', promptId: 'old-prompt',
    kind: 'execution', status: 'running', activityUnverified: true }];
  const comfy = fakeComfy({ environments: [{ id: 'comfy', connection: 'connected' }],
    runtimes: { comfy: { owned: true, state: 'running' } }, queues: { comfy: queue }, activity });
  const sources = createAppRuntimeSources({ comfy });
  assert.deepEqual(await sources.getActiveTasks(), []);
  queue.push({ promptId: 'native-current', status: 'pending' });
  const active = await sources.getActiveTasks();
  assert.equal(active.length, 1); assert.equal(active[0].status, 'queued'); assert.match(active[0].id, /native-current/);
  queue.push({ promptId: 'old-prompt', status: 'running' });
  assert.equal((await sources.getActiveTasks()).length, 2, 'An unverified record still blocks when the native queue confirms it.');
});

test('genuine active jobs, pre-submission reservations and unreachable queues retain their shutdown protection', async () => {
  const queues = { comfy: [] }, activity = [
    { id: 'active', environmentId: 'comfy', promptId: 'active-prompt', kind: 'execution', status: 'running' },
    { id: 'submitting', environmentId: 'comfy', kind: 'execution', status: 'submitting', activityUnverified: true },
    { id: 'unverified', environmentId: 'comfy', promptId: 'old-prompt', kind: 'execution', status: 'queued', activityUnverified: true },
  ];
  const comfy = fakeComfy({ environments: [{ id: 'comfy' }], runtimes: { comfy: { owned: true, state: 'running' } }, queues, activity });
  const sources = createAppRuntimeSources({ comfy });
  const verified = await sources.getActiveTasks();
  assert.deepEqual(verified.map(item => item.id), ['comfy:active', 'comfy:submitting']);
  queues.comfy = new Error('Unable to verify');
  const unknown = await sources.getActiveTasks();
  assert.equal(unknown.length, 4);
  assert.ok(unknown.some(item => item.id === 'comfy:unverified')); assert.ok(unknown.some(item => item.action === 'queue-check'));
});

test('Comfy ownership summary failures also prevent an unverified shutdown', async () => {
  const comfy = fakeComfy({ environments: [{ id: 'comfy', connection: 'unchecked' }],
    runtimes: { comfy: new Error('private local state failed') },
  });
  const sources = createAppRuntimeSources({ comfy }), active = await sources.getActiveTasks();
  assert.equal(active[0].action, 'runtime-check'); assert.match(active[0].titleEn, /ownership/);
  assert.equal(comfy.calls.some(([kind]) => kind === 'queue'), false);
  assert.deepEqual(await sources.getComfyImpact(), { ownedComfy: [], externalComfyCount: 0 });
});

test('malformed native queue rows never count as a verified idle owned server', async () => {
  const comfy = fakeComfy({ environments: [{ id: 'comfy' }],
    runtimes: { comfy: { owned: true, state: 'running' } }, queues: { comfy: [{ status: 'unexpected', promptId: 'job' }] },
  });
  const active = await createAppRuntimeSources({ comfy }).getActiveTasks();
  assert.equal(active.length, 1); assert.equal(active[0].action, 'queue-check');
});

test('prompt assistance and generation preparation are protected before native queue submission', async () => {
  const comfy = fakeComfy({ environments: [{ id: 'comfy', connection: 'unchecked' }] });
  const isPreparing = id => id === 'comfy';
  comfy.videos.isPreparing = isPreparing; comfy.videoPrompts = { isPreparing }; comfy.videoIdeasRuntime = { isPreparing }; comfy.imageRemixRuntime = { isPreparing }; comfy.music = { isPreparing }; comfy.radio = { isPreparing };
  const active = await createAppRuntimeSources({ comfy, imageEditPromptAssist: { busy: isPreparing } }).getActiveTasks();
  assert.equal(active.length, 7); assert.ok(active.some(item => item.action === 'prompt-assist'));
  assert.equal(active.filter(item => item.action === 'generation-preparation').length, 6);
});

test('ownership and queue inspections refresh for later reads and do not reuse an obsolete idle result', async () => {
  const queue = [], comfy = fakeComfy({ environments: [{ id: 'comfy', connection: 'connected' }], queues: { comfy: queue } });
  const sources = createAppRuntimeSources({ comfy });
  assert.deepEqual(await sources.getActiveTasks(), []);
  queue.push({ promptId: 'later-job', status: 'running' });
  assert.equal((await sources.getActiveTasks()).length, 1);
  assert.equal(comfy.calls.filter(([kind]) => kind === 'queue').length, 2);
});

test('runtime sources allow applications with no Comfy environments or optional task owners', async () => {
  const sources = createAppRuntimeSources();
  assert.deepEqual(await sources.getActiveTasks(), []);
  assert.deepEqual(await sources.getComfyImpact(), { ownedComfy: [], externalComfyCount: 0 });
});

