import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import sharp from 'sharp';
import { createApp } from '../server.mjs';
import { createVideoIdeasService } from '../backend/video-ideas.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const prefix = '/api/video/ideas';
const input = { environmentId: 'env-local', projectId: 'project-one', sceneId: 'scene-one', recipeId: 'ltx23',
  mode: 'text', sourceId: '', idea: 'A person standing beside a window', prompt: 'Keep this private scene description.',
  duration: 49 / 16, language: 'English' };
const active = run => ['queued', 'running'].includes(run?.status);
const plans = () => ({ candidates: [
  { approachId: 'action', title: 'A gentle turn', summary: 'The person turns toward the window.', motion: 'The head turns slowly and settles into a new pose.', camera: 'An unmoving close portrait holds the composition.',
    beats: [{ phase: 'start', description: 'The person looks forward.' }, { phase: 'middle', description: 'The head turns toward the window.' }, { phase: 'end', description: 'The profile rests in the window light.' }],
    prompt: 'A person stands beside a window in a close portrait. Their head slowly turns toward the window and settles into a quiet profile. The camera holds still throughout the gentle movement.' },
  { approachId: 'camera', title: 'A lateral reveal', summary: 'The camera reveals the window beside the subject.', motion: 'The person remains stationary.', camera: 'A short sideways glide creates parallax and reveals the frame.',
    beats: [{ phase: 'start', description: 'The camera faces the person.' }, { phase: 'middle', description: 'The view slides gently to the right.' }, { phase: 'end', description: 'The window frame becomes visible beside the still subject.' }],
    prompt: 'The person remains still beside the window as the camera glides a short distance to the right. The changing angle gently reveals more of the window frame with natural parallax, keeping the same subject and setting.' },
  { approachId: 'atmosphere', title: 'A passing cloud', summary: 'The light softens as a cloud passes.', motion: 'Warm reflections gradually dim across the room.', camera: 'A locked wide composition observes the lighting change.',
    beats: [{ phase: 'start', description: 'Warm light rests across the room.' }, { phase: 'middle', description: 'A passing cloud softens the reflections.' }, { phase: 'end', description: 'The room settles into muted daylight.' }],
    prompt: 'In a locked wide composition, the person stays still beside the window. A passing cloud gradually softens the warm reflections across the room until the scene settles into muted daylight, preserving the original composition.' },
] });
const reviseBody = (run, candidate = run.candidates[1], patch = {}) => ({
  baseRunId: run.id, candidateId: candidate.id, instruction: 'Keep the camera fixed and simplify the movement.',
  ...Object.fromEntries(['environmentId', 'projectId', 'sceneId', 'recipeId', 'mode', 'sourceId', 'duration', 'includeAudio', 'language'].map(key => [key, run.input[key]])),
  ...patch,
});

async function fixture(t, { generate = () => plans(), textEncoderRuntime } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-video-ideas-http-'));
  const calls = [], sourceReads = [], external = [];
  let app, closed = 0;
  const runtime = {
    async status() { return { ready: true, selectedModelIds: ['writer', 'vision'], runtime: { installed: true },
      models: [{ id: 'writer', installed: true }, { id: 'vision', installed: true, vision: { installed: true } }] }; },
    async generate(args) { calls.push(args); const output = await generate(args); return !output?.candidates ? output : { ...output, candidates: output.candidates.map(candidate => ({ ...candidate, approachId: ({ action: 'plan1', camera: 'plan2', atmosphere: 'plan3' })[candidate.approachId] || candidate.approachId })) }; },
    async close() { closed++; },
  };
  t.after(async () => {
    try { await app?.close(); if (app) assert.equal(closed, 1, 'Prompt AI closes the shared runtime exactly once'); }
    finally {
      const target = resolve(dataDir);
      assert.equal(dirname(target), resolve(tmpdir()));
      assert.ok(basename(target).startsWith('awiw-video-ideas-http-'));
      await rm(target, { recursive: true, force: true });
    }
    assert.deepEqual(external, [], 'Video planning must not download models or contact a provider');
  });
  app = await createApp({ dataDir, promptAiOptions: { runtime },
    civitaiOptions: { fetchImpl: async url => { external.push(String(url)); throw new Error('No external requests allowed.'); } },
    serviceFactories: { videoIdeas: options => createVideoIdeasService({ ...options, ...(textEncoderRuntime ? { textEncoderRuntime,
      validateExecutionBinding: async environmentId => ({ adapterId: 'comfy', environmentId, identity: 'mock-native-' + environmentId }),
    } : {}),
      readSourceImage: async (...args) => { sourceReads.push(args); return options.readSourceImage(...args); },
    }) },
  });
  await listenForFetch(app.server);
  const base = 'http://127.0.0.1:' + app.server.address().port;
  async function request(path, { method = 'GET', body = {}, rawBody, marked = true } = {}) {
    const response = await fetch(base + path, { method, ...(['GET', 'HEAD'].includes(method) ? {} : {
      headers: { 'Content-Type': 'application/json', ...(marked ? { 'X-AWIW-Request': '1' } : {}) },
      body: rawBody ?? JSON.stringify(body),
    }) });
    return { status: response.status, data: await response.json() };
  }
  async function finished(id) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const response = await request(prefix + '/runs/' + id);
      assert.equal(response.status, 200);
      if (!active(response.data.run)) return response.data.run;
      await pause(5);
    }
    assert.fail('Video planning did not reach a terminal state.');
  }
  return { app, request, finished, calls, sourceReads, closed: () => closed };
}

test('Video planning HTTP exposes environment text encoders and dispatches the explicit native choice without mutating shared models', async t => {
  const nativeCalls = [], catalogCalls = [];
  const model = { id: 'comfy-te-current', name: 'gemma4_e4b_it_fp8_scaled.safetensors', filename: 'gemma4_e4b_it_fp8_scaled.safetensors', provider: 'comfy', environmentId: input.environmentId, installed: true, available: true, vision: { installed: true }, supportsEndingFrame: true };
  const f = await fixture(t, { textEncoderRuntime: {
    async status(id) { catalogCalls.push(id); return { ready: true, models: [model] }; },
    async generate(args) { nativeCalls.push(args); return { candidates: plans().candidates.map(candidate => ({ ...candidate, approachId: ({ action: 'plan1', camera: 'plan2', atmosphere: 'plan3' })[candidate.approachId] })) }; },
  } });
  const noEnvironment = await f.request(prefix + '/status');
  assert.equal(noEnvironment.data.textEncoders, undefined); assert.deepEqual(catalogCalls, []);
  const status = await f.request(prefix + '/status?environmentId=' + input.environmentId);
  assert.equal(status.status, 200); assert.equal(status.data.textEncoders.models[0].id, model.id);
  assert.equal(status.data.runtime.models.at(-1).filename, model.filename);
  assert.equal(status.data.imageModelId, 'vision', 'The managed default is preserved');
  assert.equal((await f.request(prefix + '/status?environmentId=../foreign')).status, 400);
  const response = await f.request(prefix + '/runs', { method: 'POST', body: { ...input, modelId: model.id } });
  assert.equal(response.status, 202);
  const run = await f.finished(response.data.run.id);
  assert.equal(run.status, 'complete'); assert.equal(run.input.modelProvider, 'comfy');
  assert.equal(run.input.modelFilename, model.filename); assert.equal(nativeCalls.length, 1);
  assert.equal(nativeCalls[0].environmentId, input.environmentId); assert.equal(nativeCalls[0].modelId, model.id);
  assert.equal(nativeCalls[0].unloadAfter, undefined); assert.deepEqual(f.calls, []);
  assert.deepEqual(status.data.runtime.selectedModelIds, ['writer', 'vision']);
});

test('Video planning HTTP forwards explicit compatible model choice and keeps the actual writer in history', async t => {
  const f = await fixture(t, { generate: args => args.schema.properties.candidates.maxItems === 1 ? { candidates: [plans().candidates[1]] } : plans() });
  const response = await f.request(prefix + '/runs', { method: 'POST', body: { ...input, modelId: 'vision' } });
  assert.equal(response.status, 202);
  const run = await f.finished(response.data.run.id);
  assert.equal(run.status, 'complete'); assert.equal(run.input.modelId, 'vision'); assert.equal(run.input.modelName, 'vision');
  assert.equal(f.calls[0].modelId, 'vision');
  const revision = await f.request(prefix + '/revisions', { method: 'POST', body: { ...reviseBody(run), modelId: 'writer' } });
  assert.equal(revision.status, 202);
  const revised = await f.finished(revision.data.run.id);
  assert.equal(revised.status, 'complete'); assert.equal(revised.input.modelId, 'writer');
  const status = await f.request(prefix + '/status');
  assert.equal(status.data.runs.find(item => item.id === run.id).input.modelId, 'vision');
  assert.deepEqual(status.data.runtime.selectedModelIds, ['writer', 'vision']);
  const before = f.calls.length;
  const denied = await f.request(prefix + '/runs', { method: 'POST', body: { ...input, modelId: 'unknown' } });
  assert.equal(denied.status, 400); assert.equal(f.calls.length, before); assert.deepEqual(f.sourceReads, []);
});

test('Video planning uses guarded HTTP routes and exposes three durable plans without generating video', async t => {
  const f = await fixture(t);
  const status = await f.request(prefix + '/status');
  assert.equal(status.status, 200); assert.equal(status.data.textReady, true); assert.equal(status.data.imageReady, true);
  assert.equal(status.data.textModelId, 'writer'); assert.equal(status.data.imageModelId, 'vision');
  const denied = await f.request(prefix + '/runs', { method: 'POST', body: input, marked: false });
  assert.equal(denied.status, 403); assert.equal(f.calls.length, 0);

  const started = await f.request(prefix + '/runs', { method: 'POST', body: input });
  assert.equal(started.status, 202); assert.equal(started.data.run.status, 'queued');
  assert.deepEqual(started.data.run.candidates, []);
  const run = await f.finished(started.data.run.id);
  assert.equal(run.status, 'complete'); assert.equal(run.candidates.length, 3);
  assert.deepEqual(run.candidates.map(candidate => candidate.approachId), ['action', 'camera', 'atmosphere']);
  assert.equal(new Set(run.candidates.map(candidate => candidate.id)).size, 3);
  assert.ok(run.candidates.every(candidate => candidate.status === 'ready' && candidate.prompt.trim()));
  assert.equal(run.input.prompt, input.prompt); assert.equal(run.input.duration, input.duration);
  assert.equal(run.input.includeAudio, false, 'Requests from existing clients default to disabled audio');
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].modelId, 'writer'); assert.equal(f.calls[0].unloadAfter, true);
  assert.equal(JSON.parse(f.calls[0].messages[1].content).includeAudio, false);
  assert.match(f.calls[0].messages[0].content, /Audio generation: disabled/);
  assert.equal(f.sourceReads.length, 0, 'Text planning does not read a stale image');
  assert.deepEqual(f.app.comfy.activityJobs(), [], 'Planning does not submit a Comfy generation');

  const history = await f.request('/api/activity?view=history&domain=prompts');
  assert.equal(history.status, 200); assert.equal(history.data.total, 1);
  const task = history.data.items[0];
  assert.equal(task.status, 'complete'); assert.equal(task.domain, 'prompts'); assert.equal(task.route, '#composer/video');
  assert.deepEqual(task.progress, { completed: 3, total: 3, unit: 'candidates' }); assert.deepEqual(task.controls, []);
  assert.doesNotMatch(JSON.stringify(task), /private scene description/);
  const refreshed = await f.request(prefix + '/status');
  assert.equal(refreshed.data.runs[0].id, run.id); assert.equal(refreshed.data.runs[0].candidateCount, 3);
  assert.equal((await f.request(prefix + '/runs/' + run.id + '/cancel', { method: 'POST', marked: false })).status, 403);
});

test('selected-plan revision HTTP is guarded, rejects unrelated context and produces one durable history item without Comfy work', async t => {
  const f = await fixture(t, { generate: args => ({ candidates: plans().candidates.filter(candidate => args.schema.properties.candidates.items.properties.approachId.enum.includes(({ action: 'plan1', camera: 'plan2', atmosphere: 'plan3' })[candidate.approachId])) }) });
  const initial = await f.request(prefix + '/runs', { method: 'POST', body: input }), base = await f.finished(initial.data.run.id);
  const body = reviseBody(base, undefined, { duration: 2.04, includeAudio: true });
  const denied = await f.request(prefix + '/revisions', { method: 'POST', body, marked: false });
  assert.equal(denied.status, 403); assert.equal(f.calls.length, 1);
  for (const patch of [{ projectId: 'new-project' }, { sceneId: 'new-scene' }, { environmentId: 'wrong-owner' }]) {
    const stale = await f.request(prefix + '/revisions', { method: 'POST', body: { ...body, ...patch } });
    assert.equal(stale.status, 409); assert.match(stale.data.error.message, /scene changed/);
  }
  for (const patch of [{ prompt: 'An old frame unrelated to the selected plan' }, { instruction: '' }, { instruction: 'x'.repeat(2001) }]) assert.equal((await f.request(prefix + '/revisions', { method: 'POST', body: { ...body, ...patch } })).status, 400);
  assert.equal((await f.request(prefix + '/revisions', { method: 'POST', body: { ...body, candidateId: 'video_idea_not-in-run' } })).status, 404);
  assert.equal(f.calls.length, 1);
  const response = await f.request(prefix + '/revisions', { method: 'POST', body });
  assert.equal(response.status, 202); assert.equal(response.data.run.kind, 'revision'); assert.equal(response.data.run.totalStages, 1);
  const revision = await f.finished(response.data.run.id);
  assert.equal(revision.status, 'complete'); assert.equal(revision.candidates.length, 1); assert.equal(revision.input.operation, 'revision');
  assert.equal(revision.input.baseRunId, base.id); assert.equal(revision.input.prompt, base.candidates[1].prompt); assert.equal(revision.input.duration, 2.04); assert.equal(revision.input.includeAudio, true);
  assert.equal(revision.candidates[0].approachId, 'camera'); assert.deepEqual((await f.request(prefix + '/runs/' + base.id)).data.run, base);
  assert.equal(f.calls.length, 2); assert.doesNotMatch(JSON.stringify(f.calls[1].messages), /private scene description/);
  const history = await f.request('/api/activity?view=history&domain=prompts');
  assert.equal(history.status, 200); assert.equal(history.data.total, 2);
  const task = history.data.items.find(item => item.progress.total === 1);
  assert.equal(task.status, 'complete'); assert.equal(task.route, '#composer/video'); assert.deepEqual(task.progress, { completed: 1, total: 1, unit: 'candidates' });
  assert.doesNotMatch(JSON.stringify(task), /private scene description|Keep the camera fixed/);
  assert.deepEqual(f.app.comfy.activityJobs(), []);
});

test('revision cancellation reuses owned polling and activity control and rejects an unfinished base plan', async t => {
  let count = 0, signal;
  const f = await fixture(t, { generate: args => {
    if (++count === 1) return plans();
    signal = args.signal; return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Canceled', 'AbortError')), { once: true }));
  } });
  const initial = await f.request(prefix + '/runs', { method: 'POST', body: input }), base = await f.finished(initial.data.run.id);
  const response = await f.request(prefix + '/revisions', { method: 'POST', body: reviseBody(base) });
  assert.equal(response.status, 202); assert.ok(signal);
  const unfinished = await f.request(prefix + '/revisions', { method: 'POST', body: reviseBody(base, undefined, { baseRunId: response.data.run.id }) });
  assert.equal(unfinished.status, 409); assert.match(unfinished.data.error.message, /finish before revising/);
  const tasks = await f.request('/api/activity/tasks?domain=prompts'), task = tasks.data.items[0];
  assert.equal(task.status, 'running'); assert.equal(task.progress.total, 1); assert.equal(task.controls[0].url, prefix + '/runs/' + response.data.run.id + '/cancel');
  const canceled = await f.request('/api/activity/' + task.id + '/control', { method: 'POST', body: { action: 'cancel' } });
  assert.equal(canceled.status, 200); assert.equal(canceled.data.run.cancelRequested, true); assert.equal(signal.aborted, true);
  const run = await f.finished(response.data.run.id); assert.equal(run.status, 'canceled'); assert.deepEqual(run.candidates, []);
  assert.deepEqual((await f.request(prefix + '/runs/' + base.id)).data.run, base); assert.deepEqual(f.app.comfy.activityJobs(), []);
});

test('Video planning HTTP accepts boolean audio snapshots and rejects other types before local inference', async t => {
  const f = await fixture(t, { generate: () => {
    const output = plans(); output.candidates.forEach(candidate => { candidate.prompt += ' The person says "좋은 아침.".'; }); return output;
  } });
  for (const includeAudio of ['true', null, 1, {}]) {
    const rejected = await f.request(prefix + '/runs', { method: 'POST', body: { ...input, includeAudio } });
    assert.equal(rejected.status, 400); assert.match(rejected.data.error.message, /audio/);
  }
  assert.equal(f.calls.length, 0);
  for (const includeAudio of [false, true]) {
    const authored = { ...input, includeAudio, idea: 'The person remains still; keep the camera fixed.',
      prompt: 'Keep the spoken line "좋은 아침." and the requested piano music.' };
    const started = await f.request(prefix + '/runs', { method: 'POST', body: authored });
    assert.equal(started.status, 202); assert.equal(started.data.run.input.includeAudio, includeAudio);
    const run = await f.finished(started.data.run.id), call = f.calls.at(-1);
    assert.equal(run.status, 'complete'); assert.equal(run.input.includeAudio, includeAudio);
    assert.ok(run.candidates.every(candidate => candidate.prompt.includes('"좋은 아침."')));
    assert.equal(run.input.prompt, authored.prompt); assert.equal(run.input.duration, input.duration);
    assert.deepEqual(JSON.parse(call.messages[1].content), { idea: authored.idea, currentPrompt: authored.prompt,
      durationSeconds: input.duration, includeAudio });
    assert.match(call.messages[0].content, includeAudio ? /Audio generation: enabled/ : /Audio generation: disabled/);
    assert.match(call.messages[0].content, /Preserve explicitly authored dialogue, sound or music directions/);
    const history = await f.request(prefix + '/status');
    assert.equal(history.data.runs[0].input.includeAudio, includeAudio);
    assert.deepEqual(f.app.comfy.activityJobs(), [], 'Audio planning does not create a generation job');
  }
  assert.equal(f.calls.length, 2);
});

test('Video planning HTTP keeps duplicate plans private while bounded automatic revisions expose stable failure codes', async t => {
  const duplicated = plans(); duplicated.candidates = duplicated.candidates.map(candidate => ({ ...structuredClone(duplicated.candidates[0]), approachId: candidate.approachId }));
  const f = await fixture(t, { generate: args => ({ candidates: duplicated.candidates.filter(candidate => args.schema.properties.candidates.items.properties.approachId.enum.includes(({ action: 'plan1', camera: 'plan2', atmosphere: 'plan3' })[candidate.approachId])) }) });
  const authored = { ...input, idea: '', prompt: input.prompt.repeat(30), duration: 10.04, includeAudio: true };
  const started = await f.request(prefix + '/runs', { method: 'POST', body: authored });
  assert.equal(started.status, 202);
  const run = await f.finished(started.data.run.id);
  assert.equal(run.status, 'failed'); assert.equal(run.errorCode, 'video-ideas-diversity-exhausted');
  assert.equal(run.diversityRepairAttempts, 2); assert.equal(f.calls.length, 3); assert.deepEqual(run.candidates, []);
  assert.equal(run.input.prompt, authored.prompt); assert.equal(run.input.duration, authored.duration); assert.equal(run.input.includeAudio, true);
  assert.match(run.error, /AI couldn't create three different video plans/); assert.doesNotMatch(run.error, /required|must return|prepare.*concept/i);
  assert.ok(run.validationFailures.every(item => item.code === 'video-ideas-duplicate-concepts' && item.conflictingApproachIds.length >= 2 && item.fields.length));
  assert.doesNotMatch(JSON.stringify(run.validationFailures), /private scene description|previousCandidates|a gentle turn/i);
  for (const call of f.calls.slice(1)) {
    assert.deepEqual(call.schema.properties.candidates.items.properties.approachId.enum, ['plan2', 'plan3']);
    const correction = JSON.parse(call.messages[1].content);
    assert.deepEqual(correction.replaceApproachIds, ['plan2', 'plan3']);
    assert.equal(correction.currentPrompt, authored.prompt); assert.equal(correction.durationSeconds, authored.duration); assert.equal(correction.includeAudio, true);
    assert.ok(correction.previousCandidates.every(candidate => !Object.hasOwn(candidate, 'prompt')));
  }
  const status = await f.request(prefix + '/status');
  assert.equal(status.data.runs[0].errorCode, 'video-ideas-diversity-exhausted'); assert.equal(status.data.runs[0].candidateCount, 0);
  assert.deepEqual(f.app.comfy.activityJobs(), []);
});

test('Video planning HTTP separates invalid AI output from a real runtime connection failure', async t => {
  let calls = 0;
  const f = await fixture(t, { generate: () => {
    calls++;
    if (calls <= 2) throw Object.assign(new Error('The local AI returned invalid structured output.'), { code: 'invalid-ai-output', rawOutput: 'private raw output' });
    throw Object.assign(new Error('Engine disconnected'), { code: 'ai-generation-failed' });
  } });
  const started = await f.request(prefix + '/runs', { method: 'POST', body: input }), invalid = await f.finished(started.data.run.id);
  assert.equal(invalid.status, 'failed'); assert.equal(invalid.errorCode, 'video-ideas-output-exhausted'); assert.equal(f.calls.length, 2);
  assert.match(invalid.error, /AI couldn't finish valid video plans/); assert.doesNotMatch(JSON.stringify(invalid), /private raw output/);
  const next = await f.request(prefix + '/runs', { method: 'POST', body: input }), disconnected = await f.finished(next.data.run.id);
  assert.equal(disconnected.status, 'failed'); assert.equal(disconnected.errorCode, 'ai-generation-failed'); assert.equal(disconnected.error, 'Engine disconnected');
  assert.equal(f.calls.length, 3); assert.deepEqual(disconnected.candidates, []);
});

test('Video run submission accepts Unicode beyond 8 KiB and enforces its exact 128 KiB byte cap', async t => {
  const f = await fixture(t), requestInput = { ...input, prompt: '가'.repeat(4000) };
  const serialized = JSON.stringify(requestInput);
  assert.ok(Buffer.byteLength(serialized) > 8192);
  const exactLimit = serialized + ' '.repeat(128 * 1024 - Buffer.byteLength(serialized));
  assert.equal(Buffer.byteLength(exactLimit), 128 * 1024);
  const started = await f.request(prefix + '/runs', { method: 'POST', rawBody: exactLimit });
  assert.equal(started.status, 202);
  const run = await f.finished(started.data.run.id);
  assert.equal(run.status, 'complete'); assert.equal(run.input.prompt, requestInput.prompt);
  assert.equal(f.calls.length, 1);

  const tooLarge = await f.request(prefix + '/runs', { method: 'POST', rawBody: exactLimit + ' ' });
  assert.equal(tooLarge.status, 413); assert.match(tooLarge.data.error.message, /too large/);
  const tooLong = await f.request(prefix + '/runs', { method: 'POST', body: { ...input, prompt: 'x'.repeat(16001) } });
  assert.equal(tooLong.status, 400); assert.match(tooLong.data.error.message, /16000/);
  const cancelBody = await f.request(prefix + '/runs/' + run.id + '/cancel', { method: 'POST', body: { extra: 'x'.repeat(9000) } });
  assert.equal(cancelBody.status, 413, 'Only run creation gets the larger request limit');
  assert.equal(f.calls.length, 1, 'Rejected bodies never start local inference');
});

test('revision HTTP accepts escaped Unicode feedback beyond 8 KiB while preserving 128 KiB and 2000-character limits', async t => {
  const f = await fixture(t, { generate: args => ({ candidates: plans().candidates.filter(candidate => args.schema.properties.candidates.items.properties.approachId.enum.includes(({ action: 'plan1', camera: 'plan2', atmosphere: 'plan3' })[candidate.approachId])) }) });
  const initial = await f.request(prefix + '/runs', { method: 'POST', body: input }), base = await f.finished(initial.data.run.id);
  const instruction = '가'.repeat(2000), body = reviseBody(base, undefined, { instruction });
  const serialized = JSON.stringify(body).replace(/가/g, '\\uac00');
  assert.ok(Buffer.byteLength(serialized) > 8192); assert.equal(JSON.parse(serialized).instruction, instruction);
  const exactLimit = serialized + ' '.repeat(128 * 1024 - Buffer.byteLength(serialized));
  assert.equal(Buffer.byteLength(exactLimit), 128 * 1024);
  const response = await f.request(prefix + '/revisions', { method: 'POST', rawBody: exactLimit });
  assert.equal(response.status, 202);
  const run = await f.finished(response.data.run.id);
  assert.equal(run.status, 'complete'); assert.equal(run.input.instruction, instruction); assert.equal(run.input.prompt, base.candidates[1].prompt); assert.equal(run.candidates.length, 1);
  assert.equal(f.calls.length, 2); assert.deepEqual((await f.request(prefix + '/runs/' + base.id)).data.run, base);
  const tooLarge = await f.request(prefix + '/revisions', { method: 'POST', rawBody: exactLimit + ' ' });
  assert.equal(tooLarge.status, 413); assert.match(tooLarge.data.error.message, /too large/);
  const tooLong = await f.request(prefix + '/revisions', { method: 'POST', body: { ...body, instruction: '가'.repeat(2001) } });
  assert.equal(tooLong.status, 400); assert.match(tooLong.data.error.message, /2000/);
  const cancelBody = await f.request(prefix + '/runs/' + run.id + '/cancel', { method: 'POST', body: { extra: 'x'.repeat(9000) } });
  assert.equal(cancelBody.status, 413, 'Only generation and revision submission get the larger request limit');
  assert.equal(f.calls.length, 2, 'Rejected bodies never start local inference'); assert.deepEqual(f.app.comfy.activityJobs(), []);
});

test('Activity exposes the video planning owner and dispatches cancellation through its guarded task control', async t => {
  let signal;
  const f = await fixture(t, { generate: args => {
    signal = args.signal;
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Canceled', 'AbortError')), { once: true }));
  } });
  const started = await f.request(prefix + '/runs', { method: 'POST', body: input });
  assert.equal(started.status, 202); assert.ok(signal);
  const tasks = await f.request('/api/activity/tasks?domain=prompts');
  assert.equal(tasks.status, 200); assert.equal(tasks.data.total, 1);
  const task = tasks.data.items[0];
  assert.equal(task.action, 'video-ai'); assert.equal(task.route, '#composer/video'); assert.equal(task.status, 'running');
  assert.deepEqual(task.progress, { completed: 0, total: 3, unit: 'candidates' });
  assert.equal(task.controls.length, 1); assert.equal(task.controls[0].action, 'cancel');
  assert.equal(task.controls[0].url, prefix + '/runs/' + started.data.run.id + '/cancel');
  const controlPath = '/api/activity/' + task.id + '/control';
  const denied = await f.request(controlPath, { method: 'POST', body: { action: 'cancel' }, marked: false });
  assert.equal(denied.status, 403); assert.equal(signal.aborted, false);
  const canceled = await f.request(controlPath, { method: 'POST', body: { action: 'cancel' } });
  assert.equal(canceled.status, 200); assert.equal(canceled.data.run.id, started.data.run.id);
  assert.equal(canceled.data.run.cancelRequested, true); assert.equal(signal.aborted, true);
  const run = await f.finished(started.data.run.id);
  assert.equal(run.status, 'canceled'); assert.deepEqual(run.candidates, []);
  const completed = await f.request('/api/activity/' + task.id);
  assert.equal(completed.data.status, 'canceled'); assert.deepEqual(completed.data.controls, []);
  assert.equal((await f.request(controlPath, { method: 'POST', body: { action: 'cancel' } })).status, 409);
  assert.equal(f.calls.length, 1);
  await f.app.videoIdeas.close(); assert.equal(f.closed(), 0, 'The planning owner does not close the shared runtime');
});

test('Image planning delegates verified source reads to Comfy and rejects a source from another environment', async t => {
  const f = await fixture(t);
  const { item: owner } = await f.app.comfy.environments.save({ name: 'Planning source owner', url: 'http://127.0.0.1:9/' });
  const { item: other } = await f.app.comfy.environments.save({ name: 'Other environment', url: 'http://127.0.0.1:10/' });
  const image = await sharp({ create: { width: 16, height: 12, channels: 3, background: '#d8b28b' } }).png().toBuffer();
  const stored = await f.request('/api/comfy/environments/' + owner.id + '/video/sources', { method: 'POST',
    body: { dataUrl: 'data:image/png;base64,' + image.toString('base64'), name: 'Starting frame.png' } });
  assert.equal(stored.status, 201);
  const sourceId = stored.data.id, imageInput = { ...input, environmentId: owner.id, mode: 'image', sourceId, idea: '', includeAudio: true };
  const crossEnvironment = await f.request(prefix + '/runs', { method: 'POST', body: { ...imageInput, environmentId: other.id } });
  assert.equal(crossEnvironment.status, 404); assert.equal(f.calls.length, 0);
  assert.deepEqual(f.sourceReads, [[other.id, sourceId]]);

  const started = await f.request(prefix + '/runs', { method: 'POST', body: imageInput });
  assert.equal(started.status, 202);
  const run = await f.finished(started.data.run.id);
  assert.equal(run.status, 'complete'); assert.equal(run.candidates.length, 3);
  assert.equal(run.input.sourceId, sourceId); assert.equal(run.input.sourceName, 'Starting frame.png');
  assert.equal(run.input.includeAudio, true);
  assert.deepEqual(f.sourceReads, [[other.id, sourceId], [owner.id, sourceId]]);
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].modelId, 'vision');
  const attachedImage = f.calls[0].messages[1].content.find(part => part.type === 'image_url');
  assert.equal(JSON.parse(f.calls[0].messages[1].content.find(part => part.type === 'text').text).includeAudio, true);
  assert.match(attachedImage.image_url.url, /^data:image\/jpeg;base64,/);
  assert.deepEqual(f.app.comfy.activityJobs(), [], 'Image analysis does not queue native video work');
});

test('Ref2VA HTTP ideas and revisions retain ordered owned sources and attach every actual image to vision',async t=>{
  const f=await fixture(t,{generate:args=>({candidates:plans().candidates.filter(candidate=>args.schema.properties.candidates.items.properties.approachId.enum.includes(({action:'plan1',camera:'plan2',atmosphere:'plan3'})[candidate.approachId]))})});
  const {item:environment}=await f.app.comfy.environments.save({name:'Reference owner',url:'http://127.0.0.1:8193/'});
  const refs=[];
  for(const [index,color] of ['#cc1100','#0011cc'].entries()){
    const image=await sharp({create:{width:8,height:8,channels:3,background:color}}).png().toBuffer();
    const saved=await f.request('/api/comfy/environments/'+environment.id+'/video/sources',{method:'POST',body:{dataUrl:'data:image/png;base64,'+image.toString('base64'),name:'Reference '+(index+1)+'.png'}});
    assert.equal(saved.status,201);refs.push(saved.data.id);
  }
  const body={...input,environmentId:environment.id,recipeId:'minimax-h3-ref2va',mode:'reference',sourceId:'',referenceSourceIds:refs,idea:'',prompt:''};
  const response=await f.request(prefix+'/runs',{method:'POST',body});assert.equal(response.status,202);
  const run=await f.finished(response.data.run.id);assert.equal(run.status,'complete');assert.deepEqual(run.input.referenceSourceIds,refs);
  assert.equal(f.calls[0].modelId,'vision');assert.equal(f.calls[0].messages.filter(message=>Array.isArray(message.content)).length,2);
  assert.deepEqual(f.sourceReads,refs.map(id=>[environment.id,id]));
  const revision=reviseBody(run,undefined,{referenceSourceIds:[...refs]});
  assert.equal((await f.request(prefix+'/revisions',{method:'POST',body:{...revision,referenceSourceIds:[...refs].reverse()}})).status,409);
  const revised=await f.request(prefix+'/revisions',{method:'POST',body:revision});assert.equal(revised.status,202);
  assert.equal((await f.finished(revised.data.run.id)).status,'complete');assert.equal(f.calls.length,2);
  assert.deepEqual((await f.request(prefix+'/runs/'+run.id)).data.run.input.referenceSourceIds,refs);
  assert.deepEqual(f.app.comfy.activityJobs(),[],'Prompt assistance never starts video generation.');
});
