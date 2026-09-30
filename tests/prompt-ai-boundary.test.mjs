import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import { createPromptAiService } from '../backend/prompt-ai.mjs';
import { reviewSchema } from '../backend/prompt-ai-workflow.mjs';

const ids = ['boundary-writer', 'boundary-reviewer'];
const draft = { kind: 'draft', topic: 'A red sailboat on a calm lake.', language: 'en' };
const deferred = () => Promise.withResolvers();
function runtimeFixture({ generate, status } = {}) {
  const state = { ready: true, selectedModelIds: [...ids], defaultModelIds: [...ids], models: ids.map(id => ({ id, family: id, installed: true })) };
  const runtime = {
    state, calls: [], preparations: [], closes: 0, preparationCancels: 0,
    async status() { return status ? status(state) : state; },
    async setPreferences({ modelIds }) { state.selectedModelIds = modelIds; return state; },
    async prepare(input) { runtime.preparations.push(input); return state; },
    async cancelPreparation() { runtime.preparationCancels++; },
    async generate(request) {
      runtime.calls.push(request);
      if (generate) return generate(request);
      if (request.schema === reviewSchema) return { summary: 'Checked the source.', issues: [] };
      return { positive: 'A red sailboat on a calm lake.', negative: '', summary: 'Preserved the requested scene.' };
    },
    async close() { runtime.closes++; },
  };
  return runtime;
}
async function fixture(t, runtime = runtimeFixture()) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-ai-boundary-')), events = [];
  let service = await createPromptAiService({ dataDir, runtime, onActivity: event => events.push(structuredClone(event)) });
  t.after(async () => { await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  return {
    dataDir, events, runtime,
    get service() { return service; },
    http(method, suffix, body) { return service.handle({ method, path: '/api/prompts/ai/' + suffix, body }); },
    async reopen(nextRuntime = runtimeFixture()) { await service.close(); service = await createPromptAiService({ dataDir, runtime: nextRuntime, onActivity: event => events.push(structuredClone(event)) }); return nextRuntime; },
  };
}
async function terminal(service, id) {
  for (let i = 0; i < 500; i++) {
    const run = service.readRun(id);
    if (!['queued', 'running'].includes(run.status)) return run;
    await pause(5);
  }
  assert.fail('Fixture did not reach a terminal run state.');
}
const statusCode = (fn, expected) => assert.rejects(async () => fn(), { statusCode: expected });

test('direct runs and HTTP share persisted snapshots, summaries, activity and terminal cancellation', async t => {
  const f = await fixture(t), direct = await f.service.startRun(draft);
  const completed = await terminal(f.service, direct.id);
  assert.equal(completed.status, 'complete');
  assert.deepEqual((await f.http('GET', 'runs/' + direct.id)).data, completed);
  const startedOverHttp = await f.http('POST', 'runs', { kind: 'refine', positive: completed.candidates[0].positive });
  assert.equal(startedOverHttp.status, 202);
  const second = await terminal(f.service, startedOverHttp.data.id);
  assert.equal(second.status, 'complete');
  assert.deepEqual((await f.http('GET', 'runs')).data.items, f.service.listRuns());
  assert.deepEqual((await f.http('GET', 'status')).data, await f.service.status());
  assert.deepEqual(await f.service.cancelRun(second.id), second);
  assert.deepEqual((await f.http('POST', 'runs/' + direct.id + '/cancel')).data, completed);
  direct.input.topic = 'Outside mutation'; completed.candidates[0].positive = 'Outside mutation';
  const summaries = f.service.listRuns(); summaries[0].title = 'Outside mutation';
  assert.equal(f.service.readRun(direct.id).input.topic, draft.topic);
  assert.notEqual(f.service.readRun(direct.id).candidates[0].positive, 'Outside mutation');
  assert.notEqual(f.service.listRuns()[0].title, 'Outside mutation');
  assert.ok(f.events.some(event => event.kind === 'prompt-ai' && event.data.id === direct.id && event.data.status === 'complete'));
  const before = f.service.readRun(second.id); await f.reopen();
  assert.deepEqual(f.service.readRun(second.id), before);
  assert.deepEqual((await f.http('GET', 'runs/' + second.id)).data, before);
});

test('one queue limit and cancellation lifecycle govern mixed direct and HTTP callers', async t => {
  const entered = deferred();
  const runtime = runtimeFixture({ generate: ({ signal }) => new Promise((resolve, reject) => {
    entered.resolve(); signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }) });
  const f = await fixture(t, runtime), active = await f.service.startRun(draft); await entered.promise;
  const queued = [await f.service.startRun(draft), (await f.http('POST', 'runs', draft)).data, await f.service.startRun(draft)];
  assert.equal(f.service.listRuns().filter(run => ['queued', 'running'].includes(run.status)).length, 4);
  await statusCode(() => f.service.startRun(draft), 409);
  await statusCode(() => f.http('POST', 'runs', draft), 409);
  for (const call of [() => f.service.prepareRuntime(), () => f.http('POST', 'runtime/prepare', {}), () => f.service.setPreferences({ modelIds: ids }), () => f.http('POST', 'preferences', { modelIds: ids })]) await statusCode(call, 409);
  assert.equal((await f.service.cancelRun(queued[0].id)).status, 'canceled');
  assert.equal((await f.http('POST', 'runs/' + queued[1].id + '/cancel')).data.status, 'canceled');
  assert.equal((await f.service.cancelRun(queued[2].id)).status, 'canceled');
  const canceled = (await f.http('POST', 'runs/' + active.id + '/cancel')).data;
  assert.equal(canceled.cancelRequested, true);
  assert.equal((await terminal(f.service, active.id)).status, 'canceled');
  assert.equal(runtime.calls.length, 1, 'Queued cancellations must never reach inference.');
  assert.equal(runtime.preparations.length, 0);
  assert.deepEqual((await f.http('GET', 'runs')).data.items, f.service.listRuns());
});

test('runtime methods preserve HTTP envelopes and return detached runtime snapshots', async t => {
  const f = await fixture(t), status = await f.service.status();
  status.runtime.models[0].installed = false; status.preferences.modelIds[0] = 'mutated';
  assert.equal(f.runtime.state.models[0].installed, true); assert.deepEqual(f.runtime.state.selectedModelIds, ids);
  const prepared = await f.service.prepareRuntime({ modelIds: ids }); prepared.models[0].family = 'mutated';
  assert.equal(f.runtime.state.models[0].family, ids[0]);
  const response = await f.http('POST', 'runtime/prepare', { modelIds: ids });
  assert.equal(response.status, 202); assert.deepEqual(response.data.runtime, f.runtime.state);
  assert.deepEqual(await f.service.cancelRuntimePreparation(), (await f.http('POST', 'runtime/cancel')).data.runtime);
  assert.equal(f.runtime.preparationCancels, 2);
  const input = { modelIds: [...ids] }, preferences = await f.service.setPreferences(input);
  input.modelIds[0] = 'outside'; preferences.runtime.selectedModelIds[0] = 'outside';
  assert.deepEqual(f.runtime.state.selectedModelIds, ids);
  assert.deepEqual((await f.http('POST', 'preferences', { modelIds: ids })).data, await f.service.setPreferences({ modelIds: ids }));
  for (const input of [{ modelIds: 'wrong' }, { modelIds: ['x'.repeat(121)] }]) {
    await statusCode(() => f.service.prepareRuntime(input), 400);
    await statusCode(() => f.http('POST', 'runtime/prepare', input), 400);
  }
  for (const input of [null, { topic: '' }, { kind: 'refine', positive: '', operation: 'remix' }]) {
    await statusCode(() => f.service.startRun(input), 400);
    await statusCode(() => f.http('POST', 'runs', input), 400);
  }
  for (const id of ['missing-run', '../outside', 12]) {
    await statusCode(() => f.service.readRun(id), 404);
    await statusCode(() => f.service.cancelRun(id), 404);
  }
  await statusCode(() => f.http('GET', 'runs/missing-run'), 404);
  f.runtime.state.ready = false;
  await statusCode(() => f.service.startRun(draft), 409);
  await statusCode(() => f.http('POST', 'runs', draft), 409);
  await f.service.close(); await f.service.close(); assert.equal(f.runtime.closes, 1);
  for (const call of [() => f.service.status(), () => f.service.listRuns(), () => f.service.readRun('missing-run'), () => f.service.startRun(draft), () => f.service.cancelRun('missing-run'), () => f.service.prepareRuntime(), () => f.service.cancelRuntimePreparation(), () => f.service.setPreferences({ modelIds: ids }), () => f.http('GET', 'status')]) await statusCode(call, 503);
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/unrelated' }), null);
});

test('a direct start snapshots caller input before awaiting runtime status', async t => {
  const gate = deferred(), entered = deferred(); let first = true;
  const runtime = runtimeFixture({ status: async state => { if (first) { first = false; entered.resolve(); await gate.promise; } return state; } });
  const f = await fixture(t, runtime), input = { ...draft, requiredPhrases: ['sailboat'] }, pending = f.service.startRun(input);
  await entered.promise; input.topic = 'Mutated later'; input.requiredPhrases.push('new phrase'); gate.resolve();
  const run = await pending; assert.equal(run.input.topic, draft.topic); assert.deepEqual(run.input.requiredPhrases, ['sailboat']);
  assert.equal((await terminal(f.service, run.id)).status, 'complete');
});

test('close during an awaited status rejects direct/HTTP starts without touching a closed database', async t => {
  const gate = deferred(), entered = deferred(); let waiting = 0;
  const runtime = runtimeFixture({ status: async state => { if (++waiting === 3) entered.resolve(); await gate.promise; return state; } });
  const f = await fixture(t, runtime);
  const starts = [f.service.startRun(draft), f.http('POST', 'runs', draft), f.service.status()];
  const outcomes = Promise.all(starts.map(promise => promise.then(() => null, error => error)));
  await entered.promise; await f.service.close(); gate.resolve();
  for (const error of await outcomes) assert.equal(error?.statusCode, 503);
  assert.equal(runtime.calls.length, 0); assert.equal(runtime.closes, 1);
  await f.reopen(); assert.deepEqual(f.service.listRuns(), []);
});

test('direct shutdown preserves unfinished runs as interrupted without replay on reopen', async t => {
  const entered = deferred();
  const runtime = runtimeFixture({ generate: ({ signal }) => new Promise((resolve, reject) => {
    entered.resolve(); signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }) });
  const f = await fixture(t, runtime), active = await f.service.startRun(draft); await entered.promise;
  const queued = (await f.http('POST', 'runs', draft)).data;
  const nextRuntime = await f.reopen();
  for (const id of [active.id, queued.id]) {
    assert.equal(f.service.readRun(id).status, 'interrupted');
    assert.deepEqual((await f.http('GET', 'runs/' + id)).data, f.service.readRun(id));
  }
  assert.equal(nextRuntime.calls.length, 0); assert.equal(runtime.closes, 1);
});
