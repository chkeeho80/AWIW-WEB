import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { createComfyVideoProjects } from '../backend/comfy-video-projects.mjs';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { createDirectorTakeDirectionRevision } from '../backend/director-take-direction-revision.mjs';
import { H3_RELAY_REVISION, h3RelayDeliveryReceipt } from '../backend/comfy-h3-relay-workflow.mjs';
import { h3RefFixtureSchemas, h3RefFixtureSettings } from './helpers/comfy-video-h3-ref-fixture.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

const clone = structuredClone;
const revision = 'a'.repeat(64);
const settings = {
  recipeId: 'minimax-h3-ref2va', samplingProfileId: 'lightx2v-ref2va-4step', mode: 'reference',
  referenceSourceIds: ['canonical-character', 'canonical-location'], guideSourceId: 'opening-first',
  prompt: 'Continue the planned action from the current displayed state.', width: 512, height: 768,
  frames: 243, fps: 24, seed: 3, steps: 4, cfg: 1, generateAudio: true,
  models: { primary: 'h3.safetensors', textEncoder: 'h3-text.safetensors', vae: 'h3-video.safetensors', audioVae: 'h3-audio.safetensors' },
  output: { format: 'mp4', embedWorkflow: true },
};
const renderer = mode => ({ engine: 'h3-relay', mode, deliveredFrames: 240 });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const verdict = take => {
  const start = take.trimStart ?? 0, end = take.trimEnd ?? take.settings.frames / take.settings.fps;
  return { passed: true, description: 'Synthetic admission receipt; this test makes no claim about generated video quality.',
    issues: [], repairPrompt: '', model: { id: 'vision', provider: 'managed' }, scope: 'sampled-video-pixels',
    sourceHashes: { takeRevision: revision }, inspectedAt: new Date().toISOString(), displayedTrim: { start, end },
    frameObservations: {
      frames: Array.from({ length: 6 }, (_, i) => ({ label: `C${i + 1}`, time: start + (end - start) * i / 6, facts: `Synthetic chronological observation ${i + 1}.` })),
      pairs: Array.from({ length: 3 }, (_, i) => ({ labels: [`C${i * 2 + 1}`, `C${i * 2 + 2}`], evidence: 'Synthetic chronological pair.' })),
    },
  };
};

async function fixture(t, { cut = false, register = true, frameGate, historyGate, inspect, probe, trimEnd = 10, ports, useRelay = true, firstNative = false, sceneSettings = settings, nativeReceipt = false } = {}) {
  const parent = await ensureDevelopmentDirectory(undefined, 'tests', 'relay-runner');
  const directory = await mkdtemp(join(parent, 'project-'));
  const jobs = new Map(), submissions = [], receipts = [], inspections = [], frames = [], sourceUploads = [], histories = [];
  const options = { directory, pollMs: 1, getEnvironment: id => ({ id }),
    async generate(environmentId, body, trusted) {
      const promptId = `take-${submissions.length + 1}`;
      submissions.push({ environmentId, body: clone(body), renderer: clone(trusted.renderer), signal: trusted.signal });
      assert.ok(trusted.signal instanceof AbortSignal);
      assert.equal(trusted.signal.aborted, false);
      const job = { promptId, environmentId, status: 'complete', outputsFinalized: true, origin: 'composer-video', settings: clone(body.settings),
        files: [{ filename: `${promptId}.mp4`, mimeType: 'video/mp4', url: `/api/video/${promptId}` }] };
      // The real job endpoint need not repeat the compiler's immutable receipt.
      // Refresh must retain the receipt supplied with the submission.
      jobs.set(promptId, job);
      if (!trusted.renderer) return { job: clone(job), settings: clone(body.settings) };
      const relay = { engine: 'h3-relay', revision: H3_RELAY_REVISION, exactDelivery: true, requestedFrames: body.settings.frames, fps: 24,
        ...h3RelayDeliveryReceipt(trusted.renderer.deliveredFrames, Boolean(trusted.renderer.acceptedVideo)), contextFrames: 18,
        continuationMode: trusted.renderer.acceptedVideo ? 'accepted-video-endpoint' : 'first-shot',
        runName: trusted.renderer.runName, ...(trusted.renderer.acceptedVideo ? { acceptedVideo: clone(trusted.renderer.acceptedVideo) } : {}) };
      receipts.push(clone(relay));
      const graph = { nodes: [{ promptId, prompt: body.settings.prompt, renderer: clone(trusted.renderer) }] };
      if (nativeReceipt) Object.assign(job, { graph: clone(graph), relay: clone(relay) });
      return { job: clone(job), settings: clone(body.settings), relay, ...(nativeReceipt ? { graph } : {}) };
    },
    async getJob(environmentId, id) { assert.equal(jobs.get(id).environmentId, environmentId); return clone(jobs.get(id)); },
    async cancelJob() { assert.fail('All fixture jobs are complete, so Stop must not cancel a completed native job.'); },
    media: {
      async probe(...args) { return probe ? probe(...args) : { duration: 10, fps: 24, width: 512, height: 768, revision }; },
      async frame(environmentId, value) {
        const { signal, ...request } = value; frames.push({ environmentId, request: clone(request), signal });
        if (frameGate) { frameGate.entered.resolve(); await frameGate.release.promise; }
        return { dataUrl: 'data:image/png;base64,YQ==', name: 'Accepted displayed endpoint.png' };
      },
    },
    sources: { async source(environmentId, value) { sourceUploads.push({ environmentId, value: clone(value) }); return { id: 'accepted-boundary' }; } },
    async prepareRelayHistory(executionEnvironmentId, ownerEnvironmentId, value, params) {
      const { signal, ...trim } = params;
      histories.push({ executionEnvironmentId, ownerEnvironmentId, value: clone(value), trim: clone(trim), signal });
      if (historyGate) { historyGate.entered.resolve(); await historyGate.release.promise; }
      const promptId = value.promptId || value.source?.promptId;
      return { video: `awiw_video_inputs/accepted-${promptId}.mp4`, endFrame: Math.round(params.endSeconds * 24),
        sourceId: promptId, sha256: value.sourceRevision };
    },
  };
  const portOverrides = ports?.({ jobs, submissions }); Object.assign(options, portOverrides);
  let service = await createComfyVideoProjects(options);
  t.after(async () => {
    frameGate?.release.resolve(); historyGate?.release.resolve(); await service.close(); await portOverrides?.close?.();
    assert.ok(resolve(directory).startsWith(resolve(parent) + sep)); await rm(directory, { recursive: true, force: true });
  });
  const context = { id: 'director-owner', environmentId: 'env', modelId: 'writer', analysisModelId: 'vision',
    story: { id: 'story-one', status: 'confirmed', script: 'The planned action begins, progresses and resolves.' },
    plan: { shots: ['first', 'second'].map(id => ({ id, characterIds: [], locationId: '', startState: 'Current visible state.',
      action: settings.prompt, endState: 'The action reaches its planned result.' })) }, materials: { artifacts: [] } };
  const revisionRequests = [], directionRevision = createDirectorTakeDirectionRevision({
    runtime: { async generate(request) { revisionRequests.push(clone(request)); return { direction: 'Continue the same planned action from the accepted preceding endpoint, preserving the visible subject and place.' }; } },
    modelState: async () => ({ runtime: { ready: true, models: [{ id: 'writer', installed: true, context: 16384 }] } }) });
  const port = { preflight: async () => ({ model: { id: 'vision', provider: 'managed' } }),
    reviseTakeDirection: args => directionRevision.revise(args),
    async inspect(args) {
      inspections.push(args); const result = inspect ? await inspect(args) : verdict(args.take);
      if (args.previousTake) {
        result.sourceHashes.previousRevision = args.previousTake.sourceRevision;
        result.previousEndpointTime = args.previousTake.qualityReview.displayedTrim.end - 1 / 24;
      }
      return result;
    },
  };
  let project = await service.create('env', { draft: sceneSettings, scenes: ['first', 'second'].map((id, i) => ({
    id, name: id, settings: sceneSettings, random: false, selectedCandidateId: null, trimStart: 0, trimEnd,
    ...(useRelay && (!firstNative || i) ? { renderer: renderer(i && !cut ? 'continue' : 'start') } : {}), ...(i && !cut ? { continuation: { sceneId: 'first', target: 'guide' } } : {}),
  })) });
  if (register) project = await service.configureDirectorVerification('env', project.id, { revision: project.revision, ownerId: context.id, project: context }, port);
  return { get service() { return service; }, project, context, port, directory, jobs, submissions, receipts, inspections, frames, sourceUploads, histories, revisionRequests,
    async get() { return service.get('env', project.id); },
    async start(current = project, sceneIds = ['first', 'second']) { return service.generate('env', project.id, { revision: current.revision, sceneIds }); },
    async register(current) { return service.configureDirectorVerification('env', project.id, { revision: current.revision, ownerId: context.id, project: context }, port); },
    async restart() { await service.close(); service = await createComfyVideoProjects(options); },
  };
}
async function waitFor(f, predicate) {
  for (let i = 0; i < 400; i++) { const project = await f.get(); if (predicate(project)) return project; await new Promise(done => setTimeout(done, 2)); }
  throw new Error('Relay runner did not reach the requested state.');
}
const settle = f => waitFor(f, project => !['running', 'stopping'].includes(project.run?.status));

// Use the real service preparation/upload/admission code; only the external
// Comfy transport and source store are fakes. This tests the common runner race
// without executing a GPU graph, including native POST acknowledgement timing.
function realVideoPorts(evidence, { uploadGate, dispatchGate } = {}) {
  return ({ jobs, submissions }) => {
    const video = createComfyVideoService({ getEnvironment: id => ({ id }), check: async () => ({ connection: 'connected' }),
      request: async () => h3RefFixtureSchemas(),
      sources: { get: async () => {},
        async upload(environmentId, sourceId, { beforeMutation }) {
          await beforeMutation(); evidence.uploads.push(sourceId);
          if (uploadGate && evidence.uploads.length === 1) { uploadGate.entered.resolve(); await uploadGate.release.promise; }
          return `awiw_video_inputs/${sourceId}.png`;
        }, close: async () => {},
      },
      async submit(environment, body) {
        await body.assertExecutionAdmission?.();
        const promptId = 'native-ack'; submissions.push({ environmentId: environment.id, body: clone({ prompt: body.prompt, graph: body.graph, video: body.video }) });
        if (dispatchGate) { dispatchGate.entered.resolve(); await dispatchGate.release.promise; }
        const job = { promptId, environmentId: environment.id, origin: 'composer-video', status: dispatchGate ? 'queued' : 'complete',
          settings: clone(body.video.settings), files: [{ filename: `${promptId}.mp4`, mimeType: 'video/mp4' }] };
        jobs.set(promptId, job); return { prompt_id: promptId, job: clone(job) };
      },
    });
    return { generate(environmentId, body, options) { evidence.signal = options.signal; return video.generate(environmentId, body, options); },
      async cancelJob(environmentId, promptId) { evidence.canceled.push(promptId); assert.equal(jobs.get(promptId).environmentId, environmentId); jobs.get(promptId).status = 'canceled'; },
      close: () => video.close(),
    };
  };
}
const realVideoSettings = () => h3RefFixtureSettings({ samplingProfileId: 'lightx2v-ref2va-4step', generateAudio: true,
  frames: 243, fps: 24, width: 512, height: 768, steps: 4, cfg: 1, seed: 3, guideSourceId: 'opening-first', output: { format: 'mp4' } });

test('Director Relay starts and continues only from the approved displayed trim, with exact delivery and durable receipt metadata', async t => {
  const f = await fixture(t); await f.start(); const final = await settle(f);
  assert.equal(final.run.status, 'complete', final.run.error);
  assert.equal(f.submissions.length, 2); assert.equal(f.inspections.length, 2); assert.equal(f.histories.length, 1);
  const [first, second] = f.submissions;
  assert.deepEqual(first.renderer, { engine: 'h3-relay', runName: first.renderer.runName, deliveredFrames: 240 });
  assert.match(first.renderer.runName, /^awiw_[a-f0-9]{32}$/u); assert.notEqual(first.renderer.runName, second.renderer.runName);
  assert.deepEqual(second.renderer.acceptedVideo, { video: 'awiw_video_inputs/accepted-take-1.mp4', endFrame: 240, sourceId: 'take-1', sha256: revision });
  const history = f.histories[0];
  assert.equal(history.executionEnvironmentId, 'env'); assert.equal(history.ownerEnvironmentId, 'env');
  assert.deepEqual(history.value, { promptId: 'take-1', fileIndex: 0, sourceRevision: revision });
  assert.deepEqual(history.trim, { startSeconds: 0, endSeconds: 10 }); assert.ok(history.signal instanceof AbortSignal);
  assert.equal(f.frames[0].request.time, 10 - 1 / 24); assert.equal(f.frames[0].request.sourceRevision, revision);
  assert.equal(second.body.settings.guideSourceId, 'accepted-boundary');
  assert.deepEqual(second.body.settings.referenceSourceIds, settings.referenceSourceIds);
  assert.equal(final.scenes[0].renderer.deliveredFrames, 240); assert.equal(final.scenes[1].renderer.mode, 'continue');
  assert.equal(final.scenes[0].selectedCandidateId, 'take-1'); assert.equal(final.scenes[1].selectedCandidateId, 'take-2');
  assert.equal(final.scenes[0].candidates[0].settings.frames, 243, 'The authored display endpoint differs from the raw model grid.');
  assert.equal(f.inspections[1].previousTake.trimEnd, 10);
  assert.equal(f.inspections[1].previousTake.promptId, 'take-1');
  for (let i = 0; i < 2; i++) assert.deepEqual(final.scenes[i].candidates[0].relay, f.receipts[i]);
  const saved = JSON.parse(await readFile(join(f.directory, final.id + '.json'), 'utf8'));
  for (let i = 0; i < 2; i++) assert.deepEqual(saved.scenes[i].candidates[0].relay, f.receipts[i]);
  await f.restart(); const reopened = await f.get();
  for (let i = 0; i < 2; i++) assert.deepEqual(reopened.scenes[i].candidates[0].relay, f.receipts[i]);
});

test('ordinary Relay scenes start and continue without issuing synthetic inspection metadata', async t => {
  const f = await fixture(t, { register: false }); await f.start(); const final = await settle(f);
  assert.equal(final.run.status, 'complete', final.run.error);
  assert.equal(f.submissions.length, 2); assert.equal(f.histories.length, 1); assert.equal(f.inspections.length, 0);
  assert(final.scenes.every(scene => scene.candidates.every(take => take.qualityReview === undefined)));
});

test('an ordinary sequence continues one owned native take with displayed AV history and no visual inspector', async t => {
  const f = await fixture(t, { register: false, firstNative: true });
  await f.start(); const final = await settle(f);
  assert.equal(final.run.status, 'complete', final.run.error);
  assert.equal(f.submissions.length, 2); assert.equal(f.inspections.length, 0); assert.equal(f.revisionRequests.length, 0);
  assert.equal(final.directorVerification, undefined);
  assert.equal(f.submissions[0].renderer, undefined);
  assert.equal(f.histories.length, 1);
  assert.deepEqual(f.histories[0].value, { promptId: 'take-1', fileIndex: 0, sourceRevision: revision });
  assert.deepEqual(f.histories[0].trim, { startSeconds: 0, endSeconds: 10 });
  assert.equal(f.frames[0].request.time, 10 - 1 / 24); assert.equal(f.frames[0].request.sourceRevision, revision);
  const continued = final.scenes[1].candidates[0];
  assert.equal(continued.qualityReview, undefined);
  assert.equal(continued.relay.expectedDeliveredFrames, 240); assert.equal(continued.relay.historyFrames, 18);
  assert.equal(continued.relay.continuationMode, 'accepted-video-endpoint');
  assert.deepEqual(continued.relay.acceptedVideo, { video: 'awiw_video_inputs/accepted-take-1.mp4', endFrame: 240,
    sourceId: 'take-1', sha256: revision });
  assert.equal(final.scenes[1].selectedCandidateId, 'take-2'); assert.equal(final.scenes[1].trimEnd, 10);
  assert(final.scenes.every(scene => scene.candidates.length === 1 && scene.candidates.every(take => take.qualityReview === undefined)));
});

test('ordinary Relay uses the selected recorded predecessor and rejects changed prerequisites during history preparation', async t => {
  const historyGate = { entered: deferred(), release: deferred() };
  let currentRevision = revision;
  const f = await fixture(t, { register: false, firstNative: true, historyGate,
    probe: async () => ({ duration: 10, fps: 24, width: 512, height: 768, revision: currentRevision }) });
  await f.start(f.project, ['first']); let current = await settle(f);
  const chosen = current.scenes[0].selectedCandidateId;
  await f.start(current, ['first']); current = await settle(f);
  current = await f.service.save('env', current.id, { revision: current.revision,
    scenes: current.scenes.map(scene => scene.id === 'first' ? { ...scene, selectedCandidateId: chosen, trimStart: 1 } : scene) });
  await f.start(current, ['second']); await historyGate.entered.promise;
  assert.deepEqual(f.histories[0].value, { promptId: chosen, fileIndex: 0, sourceRevision: revision });
  assert.deepEqual(f.histories[0].trim, { startSeconds: 1, endSeconds: 10 });
  currentRevision = 'b'.repeat(64);
  historyGate.release.resolve(); const final = await settle(f);
  assert.equal(final.run.status, 'failed'); assert.match(final.run.error, /preceding take changed while its history/);
  assert.equal(f.submissions.length, 2, 'changed prerequisites cannot submit a continued render');
  assert.equal(f.inspections.length, 0); assert.equal(final.scenes[1].candidates.length, 0);
});

test('a required legacy Relay sequence still requires its registered inspector after restart', async t => {
  const f = await fixture(t); await f.restart();
  await assert.rejects(f.start(await f.get()), error => error.code === 'director_take_verification_required');
  assert.equal(f.submissions.length, 0); assert.equal(f.histories.length, 0);
});

test('an intentional cut uses a fresh Relay start and carries no previous temporal video', async t => {
  const f = await fixture(t, { cut: true }); await f.start(); const final = await settle(f);
  assert.equal(final.run.status, 'complete', final.run.error); assert.equal(f.submissions.length, 2);
  assert.equal(f.histories.length, 0); assert.equal(f.frames.length, 0);
  assert.ok(f.submissions.every(value => !Object.hasOwn(value.renderer, 'acceptedVideo')));
  assert.notEqual(f.submissions[0].renderer.runName, f.submissions[1].renderer.runName);
  assert.equal(final.scenes[1].renderer.mode, 'start'); assert.equal(final.scenes[1].candidates[0].relay.continuationMode, 'first-shot');
});

test('Stop during displayed-end frame preparation prevents boundary upload, accepted history upload and the next GPU submission', async t => {
  const frameGate = { entered: deferred(), release: deferred() };
  const f = await fixture(t, { frameGate }); await f.start(); await frameGate.entered.promise;
  const preparing = await f.get(), approved = clone(preparing.scenes[0].candidates[0]);
  assert.equal(preparing.run.phase, 'preparing'); assert.equal(approved.qualityReview.status, 'passed');
  await f.service.stop('env', f.project.id); frameGate.release.resolve(); const final = await settle(f);
  assert.equal(final.run.status, 'canceled'); assert.equal(f.frames[0].signal.aborted, true);
  assert.equal(f.sourceUploads.length, 0); assert.equal(f.histories.length, 0); assert.equal(f.submissions.length, 1);
  assert.deepEqual(final.scenes[0].candidates[0], approved); assert.equal(final.scenes[1].candidates.length, 0);
});

test('Stop during accepted history preparation propagates cancellation and cannot submit or select a continued take', async t => {
  const historyGate = { entered: deferred(), release: deferred() };
  const f = await fixture(t, { historyGate }); await f.start(); await historyGate.entered.promise;
  const approved = clone((await f.get()).scenes[0].candidates[0]);
  await f.service.stop('env', f.project.id); historyGate.release.resolve(); const final = await settle(f);
  assert.equal(final.run.status, 'canceled'); assert.equal(f.histories[0].signal.aborted, true);
  assert.equal(f.submissions.length, 1); assert.equal(f.inspections.length, 1);
  assert.deepEqual(final.scenes[0].candidates[0], approved); assert.equal(final.scenes[1].selectedCandidateId, null);
});

test('the continued Relay source is the explicitly selected approved take, rather than a newer unselected candidate', async t => {
  const f = await fixture(t); await f.start(f.project, ['first']); let current = await settle(f);
  assert.equal(current.run.status, 'complete', current.run.error);
  const chosen = current.scenes[0].selectedCandidateId;
  await f.start(current, ['first']); current = await settle(f);
  assert.equal(current.scenes[0].candidates.length, 2); assert.equal(current.scenes[0].selectedCandidateId, 'take-2');
  current = await f.service.save('env', current.id, { revision: current.revision,
    scenes: current.scenes.map(scene => scene.id === 'first' ? { ...scene, selectedCandidateId: chosen } : scene) });
  current = await f.register(current); await f.start(current, ['second']); const final = await settle(f);
  assert.equal(final.run.status, 'complete', final.run.error); assert.equal(f.histories[0].value.promptId, chosen);
  assert.equal(f.submissions[2].renderer.acceptedVideo.sourceId, chosen);
  assert.equal(f.inspections[2].previousTake.promptId, chosen);
  assert.equal(final.scenes[1].candidates[0].continuation.candidateId, chosen);
});

test('a null trim end uses the actual exact-delivery file duration for approval and temporal history instead of model padding', async t => {
  const f = await fixture(t, { trimEnd: null, inspect: async ({ take }) => verdict({ ...take, trimEnd: 10 }) });
  await f.start(); const final = await settle(f);
  assert.equal(final.run.status, 'complete', final.run.error); assert.equal(f.submissions.length, 2);
  assert.deepEqual(f.histories[0].trim, { startSeconds: 0, endSeconds: 10 });
  assert.equal(f.submissions[1].renderer.acceptedVideo.endFrame, 240);
  assert.equal(final.scenes[0].candidates[0].qualityReview.displayedTrim.end, 10);
  assert.equal(final.scenes[0].candidates[0].settings.frames, 243);
});

test('Stop during real video-service source upload cancels preparation before any native prompt dispatch', async t => {
  const uploadGate = { entered: deferred(), release: deferred() }, evidence = { uploads: [], canceled: [] };
  t.after(() => uploadGate.release.resolve());
  const f = await fixture(t, { useRelay: false, sceneSettings: realVideoSettings(), ports: realVideoPorts(evidence, { uploadGate }) });
  await f.start(f.project, ['first']); await uploadGate.entered.promise;
  assert.equal((await f.get()).run.phase, 'submitting'); assert.equal(f.submissions.length, 0);
  await f.service.stop('env', f.project.id);
  assert.equal(evidence.signal.aborted, true, 'The runner must stop preparation even while its coarse phase is submitting');
  uploadGate.release.resolve(); const final = await settle(f);
  assert.equal(final.run.status, 'canceled'); assert.equal(f.submissions.length, 0); assert.equal(evidence.uploads.length, 1);
  assert.equal(evidence.canceled.length, 0); assert.equal(f.inspections.length, 0); assert.equal(final.scenes[0].candidates.length, 0);
});

test('Stop after native dispatch retains its acknowledgement and cancels the same owned job without resubmission', async t => {
  const dispatchGate = { entered: deferred(), release: deferred() }, evidence = { uploads: [], canceled: [] };
  t.after(() => dispatchGate.release.resolve());
  const f = await fixture(t, { useRelay: false, sceneSettings: realVideoSettings(), ports: realVideoPorts(evidence, { dispatchGate }) });
  await f.start(f.project, ['first']); await dispatchGate.entered.promise;
  assert.equal(f.submissions.length, 1); assert.equal((await f.get()).run.currentPromptId, null);
  await f.service.stop('env', f.project.id); dispatchGate.release.resolve(); const final = await settle(f);
  assert.equal(final.run.status, 'canceled'); assert.equal(f.submissions.length, 1);
  assert.deepEqual(evidence.canceled, ['native-ack']); assert.equal(final.scenes[0].candidates[0].promptId, 'native-ack');
  assert.equal(final.scenes[0].candidates[0].status, 'canceled'); assert.equal(final.scenes[0].selectedCandidateId, null);
  assert.equal(f.inspections.length, 0);
});

test('a recovered continuation that needs a new take re-prepares its approved displayed video history instead of restarting the shot', async t => {
  let unavailable = true;
  const f = await fixture(t, { inspect: async ({ take }) => {
    if (take.promptId === 'take-2' && unavailable) throw Error('The analyst temporarily could not inspect this saved take.');
    const result = verdict(take);
    if (take.promptId === 'take-2') Object.assign(result, { passed: false, issues: [{ code: 'causal_action', message: 'The required current action is missing.' }],
      repairPrompt: 'Continue the current planned action.' });
    return result;
  } });
  await f.start(); let current = await settle(f);
  assert.equal(current.run.status, 'failed'); assert.equal(current.scenes[1].candidates[0].qualityReview.status, 'failed');
  assert.equal(f.submissions.length, 2); assert.equal(f.histories.length, 1);
  const approved = clone(current.scenes[0].candidates[0]);
  unavailable = false; await f.start(current, ['second']); const final = await settle(f);
  assert.equal(final.run.status, 'complete', final.run.error); assert.equal(f.submissions.length, 3);
  assert.deepEqual(f.inspections.map(value => value.take.promptId), ['take-1', 'take-2', 'take-2', 'take-3'], 'The saved take is reinspected before a new one is sampled');
  assert.equal(f.revisionRequests.length, 1); assert.equal(f.histories.length, 2);
  assert.deepEqual(f.histories[1].value, { promptId: 'take-1', fileIndex: 0, sourceRevision: revision });
  assert.deepEqual(f.histories[1].trim, { startSeconds: 0, endSeconds: 10 });
  assert.deepEqual(f.submissions[2].renderer.acceptedVideo, f.submissions[1].renderer.acceptedVideo);
  assert.equal(f.receipts[2].continuationMode, 'accepted-video-endpoint'); assert.equal(f.receipts[2].historyFrames, 18);
  assert.deepEqual(final.scenes[0].candidates[0], approved); assert.equal(final.scenes[1].selectedCandidateId, 'take-3');
  assert.equal(final.scenes[1].candidates[0].qualityReview.status, 'rejected'); assert.equal(final.scenes[1].candidates[1].qualityReview.status, 'passed');
  const dependency = { sceneId: 'first', candidateId: 'take-1', trimEnd: 10, fileIndex: 0,
    target: 'guide', boundarySourceId: 'accepted-boundary' };
  assert.deepEqual(final.scenes[1].candidates[1].continuation, dependency);
  assert.equal(final.scenes[1].staleContinuation, false);
  const saved = JSON.parse(await readFile(join(f.directory, final.id + '.json'), 'utf8'));
  assert.deepEqual(saved.scenes[1].candidates[1].continuation, dependency, 'The new recovered take persists its actual displayed predecessor');

  current = await f.service.save('env', final.id, { revision: final.revision,
    scenes: final.scenes.map(scene => scene.id === 'first' ? { ...scene, trimEnd: 9 } : scene) });
  assert.equal(current.scenes[1].staleContinuation, true, 'Changing only the predecessor displayed trim invalidates the recovered dependency');
  current = await f.register(current); await f.start(current, ['second']); current = await settle(f);
  assert.equal(current.run.status, 'failed'); assert.match(current.run.error, /preceding displayed take/);
  assert.equal(f.submissions.length, 3); assert.equal(f.histories.length, 2, 'Unreviewed changed trims cannot upload new history or submit');

  current = await f.service.save('env', current.id, { revision: current.revision,
    scenes: current.scenes.map(scene => scene.id === 'first' ? { ...scene, trimEnd: 10 } : scene) });
  current = await f.register(current); assert.equal(current.scenes[1].staleContinuation, false);
  await f.start(current, ['first']); current = await settle(f);
  assert.equal(current.run.status, 'complete', current.run.error); assert.equal(current.scenes[0].selectedCandidateId, 'take-4');
  assert.equal(current.scenes[1].staleContinuation, true, 'Selecting a new passed predecessor invalidates the recovered take made from the older one');
  assert.deepEqual(current.scenes[1].candidates[1].continuation, dependency, 'Changing current selection never rewrites an existing take dependency');
});

async function savedUninspectedContinuation(t) {
  let unavailable = true;
  const f = await fixture(t, { nativeReceipt: true, inspect: async ({ take }) => {
    if (unavailable && take.promptId === 'take-2') throw Error('Synthetic inspection transport is unavailable.');
    return verdict(take);
  } });
  await f.start(); const failed = await settle(f);
  assert.equal(failed.run.status, 'failed'); assert.equal(f.submissions.length, 2);
  await f.service.close();
  const file = join(f.directory, failed.id + '.json'), saved = JSON.parse(await readFile(file, 'utf8'));
  // Model the durable boundary reached by a real canceled run whose complete
  // native output arrived before its first inspection began. No QA is added.
  const take = saved.scenes[1].candidates[0];
  take.qualityReview.status = 'pending'; take.qualityReview.passed = false;
  delete take.qualityReview.error; delete take.qualityReview.finishedAt;
  delete take.qualityReview.inspectionAdmission.candidateFingerprint;
  Object.assign(saved.run, { status: 'canceled', phase: 'generating', currentPromptId: take.promptId, error: null });
  saved.runs = saved.runs.map(run => run.id === saved.run.id ? clone(saved.run) : run);
  await writeFile(file, JSON.stringify(saved)); unavailable = false;
  return { f, saved, file };
}

test('normal resumption actually inspects the complete pending continuation without resampling or promoting its canceled run', async t => {
  const { f, saved } = await savedUninspectedContinuation(t), approved = clone(saved.scenes[0].candidates[0]);
  await f.restart(); let current = await f.get(); current = await f.register(current);
  assert.equal(current.run.status, 'canceled'); assert.equal(current.scenes[1].candidates[0].qualityReview.passed, false);
  const frames = f.frames.length, histories = f.histories.length;
  await f.start(current, ['second']); const final = await settle(f);
  assert.equal(final.run.status, 'complete', final.run.error); assert.equal(f.submissions.length, 2);
  assert.deepEqual(f.inspections.map(value => value.take.promptId), ['take-1', 'take-2', 'take-2']);
  assert.equal(f.histories.length, histories); assert.equal(f.frames.length, frames, 'QA recovery needs no new renderer inputs.');
  assert.deepEqual(final.scenes[0].candidates[0], approved);
  const take = final.scenes[1].candidates[0];
  assert.equal(final.scenes[1].selectedCandidateId, 'take-2'); assert.equal(take.qualityReview.status, 'passed');
  assert.equal(take.runId, saved.run.id, 'The actual native generation identity is preserved.');
  assert.notEqual(take.qualityReview.reinspectionRunId, saved.run.id);
  assert.match(take.qualityReview.inspectionAdmission.candidateFingerprint, /^[a-f0-9]{64}$/);
  assert.equal(take.qualityReview.inspectionHistory.at(-1).status, 'pending');
  assert.equal(take.qualityReview.inspectionHistory.at(-1).passed, false);
  assert.equal(take.qualityReview.inspectionHistory.at(-1).inspectionAdmission.candidateFingerprint, undefined);
  assert.equal(final.runs.find(run => run.id === saved.run.id).status, 'canceled');
});

test('unfinished pending recovery preserves currentness and native provenance gates', async t => {
  const mutations = [
    ['native graph changed', ({ f }) => { f.jobs.get('take-2').graph.nodes[0].prompt = 'A different native graph.'; }, /saved video result changed/],
    ['native job missing', ({ f }) => { f.jobs.delete('take-2'); }, /./],
    ['context changed', ({ saved }) => { saved.scenes[1].candidates[0].qualityReview.contextFingerprint = 'stale'; }],
    ['scene changed', ({ saved }) => { saved.scenes[1].candidates[0].qualityReview.inspectionAdmission.sceneFingerprint = 'stale'; }],
    ['prerequisite changed', ({ saved }) => { saved.scenes[1].candidates[0].qualityReview.inspectionAdmission.prerequisiteFingerprint = 'b'.repeat(64); }],
    ['different native run', ({ saved }) => { saved.runs.find(run => run.id === saved.run.id).currentPromptId = 'another-native-job'; }],
    ['recorded fingerprint disagrees', ({ saved }) => { saved.scenes[1].candidates[0].qualityReview.inspectionAdmission.candidateFingerprint = 'c'.repeat(64); }],
  ];
  for (const [name, mutate, error] of mutations) await t.test(name, async t => {
    const value = await savedUninspectedContinuation(t), { f, saved, file } = value;
    mutate(value); await writeFile(file, JSON.stringify(saved)); await f.restart();
    let current = await f.get(); current = await f.register(current);
    await f.start(current, ['second']); const final = await settle(f);
    const newChecks = f.inspections.slice(2);
    assert.equal(newChecks.some(value => value.take.promptId === 'take-2'), false, 'Stale or unproved pixels cannot be reinspected through the recovery path.');
    if (error) { assert.equal(final.run.status, 'failed'); assert.match(final.run.error, error); assert.equal(f.submissions.length, 2); }
    else { assert.equal(final.run.status, 'complete', final.run.error); assert.equal(f.submissions.length, 3); assert.equal(final.scenes[1].selectedCandidateId, 'take-3'); }
    assert.equal(final.scenes[1].candidates[0].qualityReview.passed, false);
  });
});

test('a regenerated recovered timeline continuation records the validated source revision, displayed trim and retained guide', async t => {
  let unavailable = true;
  const f = await fixture(t, { inspect: async ({ take }) => {
    if (take.promptId === 'take-2' && unavailable) throw Error('The timeline take analyst is temporarily unavailable.');
    const result = verdict(take);
    if (take.promptId === 'take-2') Object.assign(result, { passed: false,
      issues: [{ code: 'causal_action', message: 'The current planned action is missing.' }], repairPrompt: 'Continue the current planned action.' });
    return result;
  } });
  await f.start(f.project, ['first']); let current = await settle(f);
  const source = { kind: 'job', promptId: 'take-1', fileIndex: 0 };
  current = await f.service.save('env', current.id, { revision: current.revision,
    scenes: current.scenes.map(scene => scene.id === 'second' ? { ...scene, continuation: { timelineId: 'preceding', target: 'guide' } } : scene),
    timeline: [{ id: 'preceding', name: 'Accepted preceding clip', source, trimStart: 0, trimEnd: 10 }] });
  current = await f.register(current); await f.start(current, ['second']); current = await settle(f);
  assert.equal(current.run.status, 'failed'); assert.equal(f.submissions.length, 2);
  unavailable = false; await f.start(current, ['second']); current = await settle(f);
  assert.equal(current.run.status, 'complete', current.run.error); assert.equal(f.submissions.length, 3); assert.equal(f.histories.length, 2);
  const dependency = { timelineId: 'preceding', source, trimStart: 0, trimEnd: 10, sourceRevision: revision,
    target: 'guide', boundarySourceId: 'accepted-boundary' };
  assert.deepEqual(current.scenes[1].candidates[1].continuation, dependency);
  assert.deepEqual(f.histories[1].value, { source, sourceRevision: revision });
  assert.deepEqual(f.histories[1].trim, { startSeconds: 0, endSeconds: 10 });
  assert.deepEqual(f.submissions[2].renderer.acceptedVideo, f.submissions[1].renderer.acceptedVideo);
  assert.equal(current.scenes[1].staleContinuation, false);
  current = await f.service.save('env', current.id, { revision: current.revision,
    timeline: current.timeline.map(clip => ({ ...clip, trimEnd: 9 })) });
  assert.equal(current.scenes[1].staleContinuation, true);
  current = await f.register(current); await f.start(current, ['second']); current = await settle(f);
  assert.equal(current.run.status, 'failed'); assert.equal(f.submissions.length, 3); assert.equal(f.histories.length, 2);
  assert.deepEqual(current.scenes[1].candidates[1].continuation, dependency);
});
