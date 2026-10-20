import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, readdir, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createComfyVideoProjects } from '../backend/comfy-video-projects.mjs';
import { createDirectorTakeInspector } from '../backend/director-take-inspector.mjs';
import { createDirectorTakeDirectionRevision } from '../backend/director-take-direction-revision.mjs';
import sharp from 'sharp';
import { directorShotVerificationFingerprint } from '../backend/director-verification-context.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';

const settings = { recipeId: 'ltx23', prompt: 'Open the already held note once, then place it on the table.', width: 640, height: 384,
  frames: 49, fps: 24, seed: 3, models: { primary: 'ltx.safetensors' }, output: { embedWorkflow: true } };
const clone = structuredClone;
const positiveDirection = 'Keep the same subject and table. Open the already held note once, then leave it resting on the table while the subject remains beside it.';
const sampledFacts = take => { const start = take.trimStart ?? 0, end = take.trimEnd ?? take.settings.frames / take.settings.fps;
  return { frames: Array.from({ length: 6 }, (_, index) => ({ label: `C${index + 1}`, time: start + (end - start) * index / 6,
    facts: `Explicit synthetic sample ${index + 1}: the held-note action and table remain visible.` })),
  pairs: Array.from({ length: 3 }, (_, index) => ({ labels: [`C${index * 2 + 1}`, `C${index * 2 + 2}`], evidence: 'Explicit synthetic chronological pair, not native quality evidence.' })) }; };
const verdict = (take, passed = true) => ({ passed, description: 'Explicit synthetic verdict for worker admission, not native quality proof.',
  issues: passed ? [] : [{ code: 'causal_action', message: 'The completed reveal was repeated and the required set-down is missing.' }],
  repairPrompt: passed ? '' : 'Open the already held note exactly once and finish with it resting on the same table.',
  model: { id: 'vision', provider: 'managed' }, scope: 'sampled-video-pixels', sourceHashes: { takeRevision: 'a'.repeat(64) },
  frameObservations: sampledFacts(take), displayedTrim: { start: take.trimStart, end: take.trimEnd ?? take.settings.frames / take.settings.fps }, inspectedAt: new Date().toISOString() });

async function fixture(t, inspector, overrides = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-director-take-worker-')), jobs = new Map(), submissions = [], inspections = [], canceled = [], exports = [];
  let serial = 0;
  const options = { directory, pollMs: 1, getEnvironment: id => ({ id }),
    generate: async (environmentId, body) => {
      submissions.push(clone(body.settings)); const promptId = 'take-' + ++serial;
      const job = { promptId, environmentId, status: 'complete', outputsFinalized: true, origin: 'composer-video', settings: clone(body.settings),
        files: [{ filename: promptId + '.mp4', mimeType: 'video/mp4', url: '/api/video/' + promptId }] };
      jobs.set(promptId, job); return { job: clone(job), settings: clone(body.settings) };
    }, getJob: async (environmentId, id) => { assert.equal(jobs.get(id).environmentId, environmentId); return clone(jobs.get(id)); },
    cancelJob: async (environmentId, id) => canceled.push(id),
    media: { probe: async () => ({ duration: 49 / 24, fps: 24, width: 640, height: 384, revision: 'a'.repeat(64) }),
      export: async (environmentId, value) => { exports.push(value); return { id: value.exportId, duration: 3, url: '/api/export' }; } },
    ...overrides,
  };
  let service = await createComfyVideoProjects(options);
  t.after(async () => { await service.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  const revisionRequests = [], directionRevision = createDirectorTakeDirectionRevision({
    runtime: { async generate(request) { revisionRequests.push(clone(request)); return { direction: positiveDirection }; } },
    modelState: async () => ({ runtime: { ready: true, models: [{ id: 'writer', installed: true, context: 16384 }] } }) });
  const port = { preflight: inspector.preflight || (async () => ({ model: { id: 'vision', provider: 'managed' } })),
    reviseTakeDirection: args => directionRevision.revise(args),
    inspect: async args => { inspections.push(args); const result = await inspector.inspect(args);
      if (args.previousTake && result.sourceHashes?.takeRevision) { result.sourceHashes.previousRevision = args.previousTake.sourceRevision;
        result.previousEndpointTime = args.previousTake.qualityReview.displayedTrim.end - 1 / 24; }
      return result; } };
  const shots = ['first', 'second'].map(id => ({ id, characterIds: [], locationId: '', startState: 'A note is held.', action: settings.prompt, endState: 'The note rests on the table.' }));
  const context = { id: 'director-owner', environmentId: 'env', modelId: 'writer', analysisModelId: 'vision', story: { id: 'story-one', status: 'confirmed' }, plan: { shots }, materials: { artifacts: [] } };
  let project = await service.create('env', { draft: settings, scenes: shots.map(({ id }) => ({ id, name: id, settings, random: false, selectedCandidateId: null, trimStart: 0, trimEnd: 1.5 })) });
  project = await service.configureDirectorVerification('env', project.id, { revision: project.revision, ownerId: context.id, project: context }, port);
  return { get service() { return service; }, project, context, directory, submissions, inspections, canceled, exports, port, revisionRequests,
    async start(p = project, sceneIds = ['first', 'second']) { return service.generate('env', p.id, { revision: p.revision, sceneIds }); },
    async get() { return service.get('env', project.id); },
    async restart() { await service.close(); service = await createComfyVideoProjects(options); },
  };
}
async function waitFor(f, predicate) {
  for (let i = 0; i < 400; i++) { const project = await f.get(); if (predicate(project)) return project; await new Promise(resolve => setTimeout(resolve, 2)); }
  throw new Error('Director verification worker did not reach the requested state.');
}
const settle = f => waitFor(f, project => !['running', 'stopping'].includes(project.run?.status));

test('durable sequential QA retains a passed first take when later material inputs arrive and keeps it after three rejected next takes', async t => {
  const f = await fixture(t, { inspect: async ({ shot, take, project }) => {
    assert.ok(project.materials.artifacts.some(item => item.entityId === 'mara'), 'The inspector receives complete current canonical metadata.');
    if (shot.id === 'second') assert.ok(project.materials.artifacts.some(item => item.shotId === 'second'));
    return verdict(take, shot.id === 'first');
  } });
  const context = f.context; context.verificationMode = 'per-shot-v1';
  context.plan.shots.forEach(shot => { shot.characterIds = ['mara']; shot.locationId = 'room'; shot.sourceId = ''; shot.generatedReferenceIds = []; });
  context.materials.artifacts = [{ id: 'canonical-mara', kind: 'character', entityId: 'mara', sourceId: 'mara-pixels' },
    { id: 'canonical-room', kind: 'location', entityId: 'room', sourceId: 'room-pixels' },
    { id: 'opening-first', kind: 'opening', shotId: 'first', sourceId: 'first-pixels' }];
  context.automaticMaterialInputs = { artifactIds: context.materials.artifacts.map(item => item.id), openingSources: { first: ['first-pixels'], second: [] } };
  context.plan.shots[0].sourceId = 'first-pixels'; context.plan.shots[0].generatedReferenceIds = context.automaticMaterialInputs.artifactIds.slice();
  let current = await f.service.save('env', f.project.id, { revision: f.project.revision, scenes: [f.project.scenes[0]] });
  current = await f.service.configureDirectorVerification('env', current.id, { revision: current.revision, ownerId: context.id, project: context }, f.port);
  await f.start(current, ['first']); current = await settle(f);
  assert.equal(current.run.status, 'complete'); const approved = clone(current.scenes[0].candidates[0]);
  assert.equal(approved.qualityReview.contextFingerprint, directorShotVerificationFingerprint(context, 'first'));
  assert.equal(approved.qualityReview.shotId, 'first'); assert.equal(f.submissions.length, 1);
  context.materials.artifacts.push({ id: 'opening-second', kind: 'opening', shotId: 'second', sourceId: 'second-pixels' });
  context.automaticMaterialInputs.artifactIds.push('opening-second'); context.automaticMaterialInputs.openingSources.second.push('second-pixels');
  context.plan.shots[1].sourceId = 'second-pixels'; context.plan.shots[1].generatedReferenceIds = ['canonical-mara', 'canonical-room', 'opening-second'];
  current = await f.service.save('env', current.id, { revision: current.revision, scenes: [...current.scenes, f.project.scenes[1]] });
  current = await f.service.configureDirectorVerification('env', current.id, { revision: current.revision, ownerId: context.id, project: context }, f.port);
  assert.equal(directorShotVerificationFingerprint(context, 'first'), approved.qualityReview.contextFingerprint);
  assert.deepEqual(current.scenes[0].candidates[0], approved);
  await f.start(current, ['second']); const rejected = await settle(f);
  assert.equal(rejected.run.status, 'failed'); assert.equal(f.submissions.length, 4); assert.equal(rejected.scenes[1].selectedCandidateId, null);
  assert.deepEqual(rejected.scenes[1].candidates.map(take => take.qualityReview.attempt), [1, 2, 3]);
  assert.deepEqual(rejected.scenes[0].candidates[0], approved); assert.equal(rejected.scenes[0].selectedCandidateId, approved.promptId);
  await assert.rejects(f.service.save('env', rejected.id, { revision: rejected.revision, scenes: rejected.scenes.map(scene => ({ ...scene, ...(scene.id === 'second' ? { selectedCandidateId: scene.candidates[0].promptId } : {}) })) }), { code: 'director_take_verification_required' });
  const changed = clone(context); changed.materials.artifacts.find(item => item.id === 'canonical-mara').sourceHash = 'new-identity-pixels';
  current = await f.service.configureDirectorVerification('env', rejected.id, { revision: rejected.revision, ownerId: changed.id, project: changed }, f.port);
  await assert.rejects(f.service.exportProject('env', current.id, { revision: current.revision, target: 'clip', source: { kind: 'job', promptId: approved.promptId, fileIndex: 0 }, trimStart: 0, trimEnd: 1.5 }), { code: 'director_take_verification_required' });
  assert.equal(f.exports.length, 0, 'Changed identity inputs make the old take unexportable while retaining its saved pixels.');
});

test('the durable worker preserves rejected pixels, appends correction to the original prompt, and advances only after visual approval', async t => {
  let entered, release; const started = new Promise(resolve => { entered = resolve; }), held = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { async inspect({ take, previousTake }) {
    if (take.promptId === 'take-1') { entered(); await held; return verdict(take, false); }
    if (take.promptId === 'take-3') { assert.equal(previousTake.promptId, 'take-2'); assert.equal(previousTake.trimEnd, 1.5); assert.equal(previousTake.sourceRevision, 'a'.repeat(64)); }
    return verdict(take);
  } });
  await f.start(); await started; const checking = await f.get();
  assert.equal(checking.run.phase, 'checking-take'); assert.equal(checking.scenes[0].selectedCandidateId, null);
  assert.equal(checking.scenes[0].candidates[0].qualityReview.status, 'pending'); assert.equal(f.submissions.length, 1);
  release(); const final = await settle(f);
  assert.equal(final.run.status, 'complete'); assert.equal(f.submissions.length, 3); assert.equal(f.inspections.length, 3);
  const [bad, good] = final.scenes[0].candidates;
  assert.equal(bad.status, 'complete'); assert.equal(bad.qualityReview.status, 'rejected'); assert.equal(bad.files.length, 1);
  assert.equal(good.qualityReview.status, 'passed'); assert.equal(good.qualityReview.attempt, 2); assert.equal(final.scenes[0].selectedCandidateId, 'take-2');
  assert.equal(f.submissions[1].prompt, settings.prompt + '\nPOSITIVE TAKE DIRECTION: ' + positiveDirection);
  assert.equal(bad.qualityReview.directionRevision.receipt.direction, positiveDirection);
  assert.deepEqual(bad.qualityReview.directionRevision.receipt.input.rejectedEvidence.frameObservations, bad.qualityReview.frameObservations);
  assert.deepEqual(good.qualityReview.appliedDirectionRevision, bad.qualityReview.directionRevision);
  assert.equal(good.qualityReview.appliedCorrection, positiveDirection);
  assert.notEqual(good.qualityReview.appliedCorrection, bad.qualityReview.repairPrompt);
  assert.equal(f.revisionRequests.length, 1); assert.equal(f.revisionRequests[0].modelId, 'writer');
  assert.equal(f.submissions[1].seed, settings.seed + 104729); assert.equal(f.submissions[1].frames, settings.frames);
  assert.equal(good.qualityReview.basePrompt, settings.prompt); assert.equal(good.qualityReview.actualPrompt, f.submissions[1].prompt);
  const raw = JSON.parse(await readFile(join(f.directory, final.id + '.json'), 'utf8'));
  assert.equal(raw.directorVerification.required, true); assert.equal(raw.scenes[0].candidates[0].qualityReview.status, 'rejected');
  await assert.rejects(f.service.save('env', final.id, { revision: final.revision, scenes: final.scenes.map((scene, i) => ({ ...scene, ...(i ? {} : { selectedCandidateId: bad.promptId }) })) }), { code: 'director_take_verification_required' });
  await assert.rejects(f.service.exportProject('env', final.id, { revision: final.revision, target: 'clip', source: { kind: 'job', promptId: bad.promptId, fileIndex: 0 }, trimStart: 0, trimEnd: 1.5 }), { code: 'director_take_verification_required' });
  assert.equal(f.exports.length, 0);
});

test('three rejected attempts fail visibly without selecting a candidate or submitting the next shot', async t => {
  const f = await fixture(t, { inspect: async ({ take }) => verdict(take, false) }); await f.start(); const final = await settle(f);
  assert.equal(final.run.status, 'failed'); assert.match(final.run.error, /after 3 takes.*set-down/);
  assert.equal(f.submissions.length, 3); assert.equal(final.scenes[0].selectedCandidateId, null); assert.equal(final.scenes[1].candidates.length, 0);
  assert.deepEqual(final.scenes[0].candidates.map(take => take.qualityReview.attempt), [1, 2, 3]);
  assert.ok(final.scenes[0].candidates.every(take => take.qualityReview.status === 'rejected' && take.files.length === 1));
  assert.equal(f.submissions[2].prompt, settings.prompt + '\nPOSITIVE TAKE DIRECTION: ' + positiveDirection);
  assert.equal(f.revisionRequests.length, 2);
  assert.ok(final.scenes[0].candidates.slice(0, 2).every(take => take.qualityReview.directionRevision.receipt.direction === positiveDirection));
  assert.equal(f.submissions[2].seed, settings.seed + 2 * 104729);
});

test('stopping during pixel analysis rejects a late passing verdict without canceling a completed native job or retrying', async t => {
  let entered, release; const started = new Promise(resolve => { entered = resolve; }), held = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { async inspect({ take }) { entered(); await held; return verdict(take); } });
  await f.start(); await started; await f.service.stop('env', f.project.id); release(); const final = await settle(f);
  assert.equal(final.run.status, 'canceled'); assert.equal(final.scenes[0].selectedCandidateId, null);
  assert.equal(final.scenes[0].candidates[0].qualityReview.status, 'canceled'); assert.equal(f.submissions.length, 1); assert.deepEqual(f.canceled, []);
});

test('reload retains mandatory verification, public fields cannot register an inspector, and unavailable analysts admit no video job', async t => {
  const f = await fixture(t, { inspect: async ({ take }) => verdict(take) }); await f.restart(); let current = await f.get();
  assert.equal(current.directorVerification.required, true);
  await assert.rejects(f.service.handle({ method: 'POST', path: '/api/comfy/environments/env/video/projects/' + current.id + '/generate', body: { revision: current.revision, sceneIds: ['first'], directorVerification: { required: false }, inspector: { passed: true } } }), { code: 'director_take_verification_required' });
  assert.equal(f.submissions.length, 0);
  await assert.rejects(f.service.configureDirectorVerification('env', current.id, { revision: current.revision, ownerId: 'different-owner', project: { ...f.context, id: 'different-owner' } }, f.port), { code: 'director_take_verification_required' });
  current = await f.service.configureDirectorVerification('env', current.id, { revision: current.revision, ownerId: f.context.id, project: f.context }, { ...f.port, preflight: async () => { throw Object.assign(new Error('Selected image analyst is unavailable.'), { code: 'director_take_analysis_model_unavailable' }); } });
  await assert.rejects(f.start(current), { code: 'director_take_analysis_model_unavailable' });
  assert.equal((await f.get()).revision, current.revision); assert.equal(f.submissions.length, 0);
});

test('incomplete visual verdicts fail closed while preserving native candidate files', async t => {
  const f = await fixture(t, { inspect: async ({ take }) => ({ ...verdict(take), sourceHashes: {} }) }); await f.start(); const final = await settle(f);
  assert.equal(final.run.status, 'failed'); assert.equal(final.scenes[0].selectedCandidateId, null); assert.equal(f.submissions.length, 1);
  assert.equal(final.scenes[0].candidates[0].qualityReview.status, 'failed'); assert.equal(final.scenes[0].candidates[0].files.length, 1);
});

test('failed pixel QA durably retains its exact bounded raw attempts without approving, selecting or regenerating the take', async t => {
  const attempts = [1, 2].map(attempt => ({ attempt,
    raw: { requiredEndVisibility: { verdict: 'uncertain', requiredBodyRegions: ['head', 'head'], evidence: 'The final head crop is unclear.' } },
    error: { code: 'director_take_boundary_invalid', message: 'List each required body region only once.' } }));
  const failure = Object.assign(new Error('Body-region count grammar is invalid.'), { boundaryInspectionAttempts: clone(attempts) });
  const f = await fixture(t, { async inspect() { throw failure; } });
  await f.start(); const final = await settle(f), take = final.scenes[0].candidates[0];
  assert.equal(final.run.status, 'failed'); assert.equal(take.qualityReview.status, 'failed'); assert.equal(take.qualityReview.passed, false);
  assert.equal(take.qualityReview.error, failure.message); assert.deepEqual(take.qualityReview.boundaryInspectionAttempts, attempts);
  assert.equal(final.scenes[0].selectedCandidateId, null); assert.equal(take.files.length, 1); assert.equal(f.submissions.length, 1); assert.equal(f.inspections.length, 1);
  assert.equal(final.scenes[1].candidates.length, 0);
  failure.boundaryInspectionAttempts[0].raw.requiredEndVisibility.evidence = 'External later mutation';
  await f.restart(); const restored = (await f.get()).scenes[0].candidates[0];
  assert.deepEqual(restored.qualityReview.boundaryInspectionAttempts, attempts);
  assert.equal(restored.qualityReview.status, 'failed'); assert.equal(restored.qualityReview.passed, false);
  const stored = JSON.parse(await readFile(join(f.directory, final.id + '.json'), 'utf8'));
  assert.deepEqual(stored.scenes[0].candidates[0].qualityReview.boundaryInspectionAttempts, attempts);
});

test('canceled QA retains supplied bounded diagnostics while oversized request/image payloads never enter the receipt', async t => {
  let entered, release;
  const began = new Promise(resolve => { entered = resolve; }), waiting = new Promise(resolve => { release = resolve; });
  const attempts = [
    { attempt: 1, raw: { evidence: 'One completed observation.' }, error: { code: 'AbortError', message: 'Inspection canceled after observation.' } },
    { attempt: 2, raw: { evidence: 'X'.repeat(16385) }, error: { code: 'bad-output', message: 'X'.repeat(501) } },
    { attempt: 3, raw: { evidence: 'Not an allowed extra request.' } },
  ];
  const f = await fixture(t, { async inspect() {
    entered(); await waiting;
    throw Object.assign(new Error('Inspection canceled.'), { name: 'AbortError', boundaryInspectionAttempts: attempts,
      takeInspectionAttempts: [{ attempt: 1, raw: { messages: [{ role: 'user', content: 'Request contents' }] } },
        { attempt: 2, raw: { image: 'data:image/png;base64,YQ==' } }] });
  } });
  await f.start(); await began; await f.service.stop('env', f.project.id); release();
  const final = await settle(f), review = final.scenes[0].candidates[0].qualityReview;
  assert.equal(final.run.status, 'canceled'); assert.equal(review.status, 'canceled'); assert.equal(review.passed, false);
  assert.deepEqual(review.boundaryInspectionAttempts[0], attempts[0]); assert.equal(review.boundaryInspectionAttempts.length, 2);
  assert.match(review.boundaryInspectionAttempts[1].raw.omitted, /Unbounded output/); assert.equal(review.boundaryInspectionAttempts[1].error.message.length, 500);
  assert.ok(review.takeInspectionAttempts.every(attempt => /image\/message payload omitted/.test(attempt.raw.omitted)));
  assert.equal(final.scenes[0].selectedCandidateId, null); assert.equal(final.scenes[0].candidates[0].files.length, 1);
  assert.equal(f.submissions.length, 1); assert.equal(f.inspections.length, 1); assert.deepEqual(f.canceled, []);
});

test('timeline continuity records the verified frame revision and genuine source refreshes remain stale and blocked', async t => {
  const qaRevision = 'a'.repeat(64), oldTimelineRevision = 'b'.repeat(64), changedRevision = 'c'.repeat(64), frames = [];
  let timelineRevision = oldTimelineRevision, physicalRevision = qaRevision;
  const f = await fixture(t, { inspect: async ({ take }) => verdict(take) }, {
    media: {
      async probe() { return { duration: 49 / 24, fps: 24, width: 640, height: 384, revision: timelineRevision }; },
      async frame(environmentId, value) {
        frames.push(clone(value)); assert.equal(environmentId, 'env'); assert.equal(value.sourceRevision, qaRevision);
        if (value.sourceRevision !== physicalRevision) throw Object.assign(new Error('The recorded source file changed.'), { statusCode: 409 });
        return { dataUrl: 'data:image/png;base64,YQ==', name: 'Verified endpoint.png' };
      },
    },
    sources: { async source(environmentId, value) { assert.equal(environmentId, 'env'); assert.match(value.dataUrl, /^data:image\/png/); return { id: 'verified-endpoint' }; } },
  });
  await f.start(f.project, ['first']); let current = await settle(f);
  const source = { kind: 'job', promptId: current.scenes[0].selectedCandidateId, fileIndex: 0 };
  current = await f.service.save('env', current.id, { revision: current.revision,
    scenes: current.scenes.map(scene => scene.id === 'second' ? { ...scene, continuation: { timelineId: 'preceding' } } : scene),
    timeline: [{ id: 'preceding', name: 'Preceding approved take', source, trimStart: 0, trimEnd: 1.5 }] });
  assert.equal(current.timeline[0].sourceInfo.revision, oldTimelineRevision);
  current = await f.service.configureDirectorVerification('env', current.id, { revision: current.revision, ownerId: f.context.id, project: f.context }, f.port);
  await f.start(current, ['second']); current = await settle(f);
  assert.equal(current.run.status, 'complete'); assert.equal(f.submissions.length, 2); assert.equal(f.inspections.length, 2);
  assert.equal(frames.length, 1); assert.deepEqual(frames[0].source, source); assert.equal(frames[0].sourceRevision, qaRevision);
  assert.equal(frames[0].time, 1.5 - 1 / 24);
  const dependency = clone(current.scenes[1].candidates[0].continuation);
  assert.deepEqual(dependency, { timelineId: 'preceding', source, trimStart: 0, trimEnd: 1.5, sourceRevision: qaRevision });
  assert.equal(current.timeline[0].sourceInfo.revision, qaRevision); assert.equal(current.scenes[1].staleContinuation, false);
  const saved = JSON.parse(await readFile(join(f.directory, current.id + '.json'), 'utf8'));
  assert.equal(saved.timeline[0].sourceInfo.revision, qaRevision); assert.deepEqual(saved.scenes[1].candidates[0].continuation, dependency);

  // A real new revision is neither normalized back to the old QA approval nor
  // admitted for continuation. Failed extraction must not rewrite metadata.
  timelineRevision = physicalRevision = changedRevision;
  current = await f.service.save('env', current.id, { revision: current.revision, timeline: [{ ...current.timeline[0], refreshSource: true }] });
  assert.equal(current.timeline[0].sourceInfo.revision, changedRevision); assert.equal(current.scenes[1].staleContinuation, true);
  await f.start(current, ['second']); const failed = await settle(f);
  assert.equal(failed.run.status, 'failed'); assert.match(failed.run.error, /recorded source file changed/);
  assert.equal(frames.length, 2); assert.equal(f.submissions.length, 2); assert.equal(f.inspections.length, 2);
  assert.equal(failed.timeline[0].sourceInfo.revision, changedRevision); assert.equal(failed.scenes[1].staleContinuation, true);
  assert.equal(failed.scenes[1].candidates.length, 1); assert.deepEqual(failed.scenes[1].candidates[0].continuation, dependency);
});

test('temporary saved-file locks retry the same atomic receipt and keep concurrent edits behind its project lock', async t => {
  let lockedRevision = null, remaining = 0; const attempted = [], previous = [];
  const f = await fixture(t, { inspect: async ({ take }) => verdict(take) }, {
    async persistRename(from, to) {
      const staged = await readFile(from, 'utf8'), next = JSON.parse(staged);
      if (next.revision === lockedRevision) {
        attempted.push({ from, to, staged }); previous.push(await readFile(to, 'utf8'));
        if (remaining-- > 0) throw Object.assign(new Error('Synthetic temporary Windows saved-file lock.'), { code: 'EPERM' });
      }
      return rename(from, to);
    },
  });
  const before = await readFile(join(f.directory, f.project.id + '.json'), 'utf8');
  lockedRevision = f.project.revision + 1; remaining = 2;
  const [registered, staleEdit] = await Promise.allSettled([
    f.service.configureDirectorVerification('env', f.project.id, { revision: f.project.revision, ownerId: f.context.id, project: f.context }, f.port),
    f.service.save('env', f.project.id, { revision: f.project.revision, name: 'An overlapping stale edit' }),
  ]);
  assert.equal(registered.status, 'fulfilled'); assert.equal(staleEdit.status, 'rejected'); assert.equal(staleEdit.reason.statusCode, 409);
  assert.equal(attempted.length, 3); assert.ok(attempted.every(row => row.from === attempted[0].from && row.staged === attempted[0].staged));
  assert.deepEqual(previous, [before, before, before]);
  assert.equal(JSON.parse(await readFile(attempted[0].to, 'utf8')).revision, lockedRevision);
  lockedRevision = null;
  await f.start(registered.value, ['first']); const final = await settle(f);
  assert.equal(final.run.status, 'complete'); assert.equal(final.scenes[0].candidates[0].qualityReview.status, 'passed');
  assert.equal(f.submissions.length, 1); assert.equal(f.inspections.length, 1);
});

test('permanent or unrelated saved-file failures preserve the prior verification receipt and leave no staged file', async t => {
  let fault = null, attempts = 0;
  const f = await fixture(t, { inspect: async ({ take }) => verdict(take) }, {
    async persistRename(from, to) { if (fault) { attempts++; throw fault; } return rename(from, to); },
  });
  const path = join(f.directory, f.project.id + '.json'), before = await readFile(path, 'utf8');
  const context = { ...f.context, analysisModelId: 'another-vision' };
  const register = () => f.service.configureDirectorVerification('env', f.project.id, { revision: f.project.revision, ownerId: context.id, project: context }, f.port);
  for (const [code, count] of [['EPERM', 6], ['EIO', 1]]) {
    fault = Object.assign(new Error('Synthetic permanent saved-file failure.'), { code }); attempts = 0;
    await assert.rejects(register(), { code }); assert.equal(attempts, count);
    assert.equal(await readFile(path, 'utf8'), before); assert.equal((await f.get()).revision, f.project.revision);
    assert.equal((await f.get()).directorVerification.project.analysisModelId, f.context.analysisModelId);
    assert.deepEqual(await readdir(f.directory), [f.project.id + '.json']); assert.equal(f.submissions.length, 0);
  }
  fault = null; const recovered = await register();
  assert.equal(recovered.revision, f.project.revision + 1); assert.equal(recovered.directorVerification.project.analysisModelId, context.analysisModelId);
});

test('the native worker owns the idle-memory handoff before analysis, and a failed handoff preserves its candidate without admission', async t => {
  let f; const releases = [];
  f = await fixture(t, { inspect: async ({ take }) => { assert.equal(releases.length, 1); return verdict(take); } }, {
    prepareTakeInspection: async (env, input) => {
      assert.equal(env, 'env'); assert.equal(f.service.isDirectorInspectionOwner(input), true);
      assert.equal(f.service.busy(env), true); assert.equal(f.service.busy(env, { exceptInspection: input }), false);
      releases.push(input); return { requested: true, reason: 'visual-inspection', environmentId: env };
    },
  });
  await f.start(f.project, ['first']); const final = await settle(f);
  assert.equal(final.run.status, 'complete'); assert.equal(final.scenes[0].candidates[0].qualityReview.inspectionMemoryRelease.requested, true);
  const bad = await fixture(t, { inspect: async ({ take }) => verdict(take) }, {
    prepareTakeInspection: async () => { throw Object.assign(new Error('Other native work owns the GPU.'), { code: 'director_inspection_memory_unavailable' }); },
  });
  await bad.start(); const failed = await settle(bad);
  assert.equal(failed.run.status, 'failed'); assert.equal(bad.inspections.length, 0); assert.equal(bad.submissions.length, 1);
  assert.equal(failed.scenes[0].selectedCandidateId, null); assert.equal(failed.scenes[0].candidates[0].files.length, 1);
  assert.equal(failed.scenes[0].candidates[0].qualityReview.status, 'failed');
});

test('generic Video edits cannot reuse an old Director generation admission, and only an internal current context can admit the new intent', async t => {
  const f = await fixture(t, { inspect: async ({ take }) => verdict(take) });
  let current = await f.service.save('env', f.project.id, { revision: f.project.revision,
    scenes: f.project.scenes.map((scene, i) => i ? scene : { ...scene, settings: { ...scene.settings, prompt: 'Walk through the visible doorway.' } }) });
  await assert.rejects(f.start(current), { code: 'director_take_verification_required' }); assert.equal(f.submissions.length, 0);
  const context = clone(f.context); context.plan.shots[0].action = 'Walk through the visible doorway.';
  current = await f.service.configureDirectorVerification('env', current.id, { revision: current.revision, ownerId: context.id, project: context }, f.port);
  await f.start(current, ['first']); const final = await settle(f);
  assert.equal(final.run.status, 'complete'); assert.equal(f.submissions[0].prompt, context.plan.shots[0].action);
  assert.equal(f.inspections[0].project.plan.shots[0].action, context.plan.shots[0].action);
});

test('the sequence invokes the actual pixel inspector with trimmed chronological frames, canonical images and the previous accepted endpoint', async t => {
  const f = await fixture(t, { inspect: async ({ take }) => verdict(take) }), frames = [], requests = [], references = [];
  const buffer = await sharp({ create: { width: 40, height: 64, channels: 3, background: '#906030' } }).png().toBuffer();
  const context = clone(f.context);
  context.modelId = 'writer';
  context.story.characters = [{ id: 'clara', name: 'Clara', appearance: 'Short bob and gray pullover' }];
  context.story.locations = [{ id: 'room', name: 'Room', description: 'Window left, table right' }];
  context.materials.artifacts = [{ id: 'film_clara', kind: 'character', entityId: 'clara', sourceId: 'image_clara', environmentId: 'env' },
    { id: 'film_room', kind: 'location', entityId: 'room', sourceId: 'image_room', environmentId: 'env' }];
  context.plan.shots.forEach(shot => Object.assign(shot, { characterIds: ['clara'], locationId: 'room', generatedReferenceIds: ['film_clara', 'film_room'] }));
  let latestVisualResult;
  const inspector = createDirectorTakeInspector({
    modelState: async () => ({ runtime: { ready: true, models: [{ id: 'vision', installed: true, vision: { installed: true }, context: 16384 },
      { id: 'writer', installed: true, context: 16384 }] } }),
    runtime: { async generate(request) {
      requests.push(request);
      if (request.schema.properties.sourceModalities) {
        const input = JSON.parse(request.messages[1].content);
        return { sourceModalities: input.cues.map(cue => ({ cueIndex: cue.cueIndex, modality: 'visual' })) };
      }
      if (request.schema.properties.verdicts) {
        const failed = requests.filter(value => value.schema.properties.verdicts).length === 1;
        latestVisualResult = { verdicts: Object.fromEntries(Object.keys(request.schema.properties.verdicts.properties).map(category => [category,
          failed && category === 'causal_action' ? { verdict: 'failed', evidence: 'The note reveal repeats instead of progressing from the held state.', correction: 'Read the already held note once and place it on the table.' }
            : { verdict: 'passed', evidence: 'The mocked actual frames visibly establish this planned criterion.', correction: '' }])),
          description: failed ? 'C1 holds note, C3 repeats its reveal, C6 places it on the table.' : 'C1 holds the note; C3 reads it; C6 places it on the table.' };
        assert.equal(request.modelId, 'vision');
        return clone(latestVisualResult);
      }
      if (request.schema.properties.first) {
        const bodyRegions = Object.fromEntries(['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'].map(region => [region, 'visible']));
        const frame = facts => ({ subjectCount: 1, framing: 'full-body', bodyRegions, facts: {
          scene: 'The room and table are visible.', subjects: 'The visible person remains beside the table.', relations: facts,
        } });
        return { first: frame('The visible person holds a note beside the table.'), last: frame('The visible person has placed the note on the table.'),
          framingChange: 'unchanged', evidence: 'The full body and table remain visible at the same scale in both frames.' };
      }
      if (request.schema.properties.cueExecutions) return { cueExecutions: request.schema.properties.cueExecutions.items.oneOf[0].properties.cueIndex.enum.map(cueIndex => ({
        cueIndex, expectedVisualResult: 'The current source action progresses to its intended visible result.',
        observedVisualResult: 'The mocked sampled facts establish the current action and result.', verdict: 'passed', correction: '', frameIndices: [0, 5], pairIndices: [0],
        requirementKind: 'event', support: 'directly-observed', evidenceRefs: [{ frameIndex: 0, factIndex: 2 }, { frameIndex: 5, factIndex: 2 }],
        beforeEvidence: [{ frameIndex: 0, factIndex: 2 }], afterEvidence: [{ frameIndex: 5, factIndex: 2 }],
      })) };
      assert.ok(request.schema.properties.camera && request.schema.properties.requiredEndVisibility && request.schema.properties.endState);
      assert.equal(request.modelId, 'writer'); assert.ok(request.schema.properties.sourceSemantics);
      const passed = evidence => ({ verdict: 'passed', evidence, correction: '' });
      return { camera: passed('The unchanged full-body framing agrees with the current static view.'),
        requiredEndVisibility: { ...passed('The last blind frame shows the hands and placed note on the table.'), requiredBodyRegions: ['hands'] },
        endState: passed('The last blind observation explicitly places the note on the table.'),
        sourceSemantics: Object.fromEntries(Object.keys(request.schema.properties.sourceSemantics.properties).map(key => [key, clone(latestVisualResult.verdicts[key])])) };
    } },
    probeTake: async (env, value) => { assert.equal(env, 'env'); if (value.sourceRevision) assert.equal(value.sourceRevision, 'a'.repeat(64)); return { duration: 49 / 24, fps: 24, width: 640, height: 384, revision: 'a'.repeat(64) }; },
    extractFrame: async (env, value) => { frames.push({ env, ...value }); return { buffer, time: value.time }; },
    readSourceImage: async (env, sourceId) => { references.push(sourceId); assert.equal(env, 'env'); return { buffer }; },
  });
  inspector.reviseTakeDirection = f.port.reviseTakeDirection;
  const registered = await f.service.configureDirectorVerification('env', f.project.id, { revision: f.project.revision, ownerId: context.id, project: context }, inspector);
  await f.start(registered); const final = await settle(f);
  assert.equal(final.run.status, 'complete'); assert.equal(requests.length, 21); assert.equal(frames.length, 19); assert.equal(references.length, 6);
  assert.ok(frames.every(frame => frame.time < 1.5)); assert.equal(frames.at(-1).source.promptId, 'take-2'); assert.equal(frames.at(-1).time, 35 / 24);
  const review = final.scenes[1].candidates[0].qualityReview;
  assert.equal(review.scope, 'sampled-video-pixels'); assert.equal(review.previousEndpointTime, 35 / 24); assert.equal(review.sourceHashes.materials.length, 2);
  assert.deepEqual(review.inspectionRoles, { observation: 'vision', visualComparison: 'vision', sourceChronology: 'writer' });
  assert.equal(review.model.id, 'vision'); assert.equal(review.semanticModel.id, 'writer');
  assert.deepEqual(review.sampleTimestamps, [0, 7, 14, 21, 28, 35].map(frame => frame / 24));
  assert.equal(final.scenes[0].candidates[0].qualityReview.status, 'rejected'); assert.match(f.submissions[1].prompt, /POSITIVE TAKE DIRECTION/);
  assert.equal(f.revisionRequests.length, 1);
  assert.equal(review.boundaryInspection.version, 11); assert.equal(review.boundaryInspection.passed, true);
  assert.equal(review.boundaryInspection.scope, 'blind-first-last-pixels-to-current-shot');
  assert.match(review.boundaryInspection.inputFingerprint, /^[a-f0-9]{64}$/u);
  assert.deepEqual(review.boundaryInspection.requiredChecks, ['requiredEndVisibility', 'endState', 'causal_action', 'transition', 'sourceCoverage', 'ending', 'camera']);
  assert.equal(review.boundaryInspection.cameraReviewPolicy.camera, 'required', 'unverified authored camera direction remains a mandatory boundary check');
  assert.deepEqual(review.boundaryInspection.sampleTimestamps, [0, 35 / 24]);
  assert.deepEqual(review.boundaryInspection.sourceHashes.frames.map(frame => frame.label), ['C1', 'C6']);
  assert.deepEqual(review.boundaryInspection.sourceHashes.sampledFrames.map(frame => frame.label), ['C1', 'C2', 'C3', 'C4', 'C5', 'C6']);
  assert.equal(final.scenes[0].candidates[0].qualityReview.sampleInspection.checks.causal_action, false);
  assert.equal(final.scenes[0].candidates[0].qualityReview.sampleInspection.verdicts.causal_action.verdict, 'failed');
  assert.equal(final.scenes[0].candidates[0].qualityReview.sampleInspection.verdicts.causal_action.correction, 'Read the already held note once and place it on the table.');
  assert.equal(review.sampleInspection.verdicts.causal_action.verdict, 'passed');
  assert.deepEqual(final.scenes[0].candidates[0].qualityReview.endingApplicability, { applicable: false, reason: 'not-final-shot' });
  assert.equal(final.scenes[0].candidates[0].qualityReview.sampleInspection.verdicts.ending, undefined);
  assert.deepEqual(review.endingApplicability, { applicable: true, reason: 'final-shot' });
  assert.equal(review.sampleInspection.verdicts.ending.verdict, 'passed');
  assert.equal(final.scenes[0].candidates[0].qualityReview.boundaryInspection.passed, false);
  assert.equal(final.scenes[0].candidates[0].qualityReview.boundaryInspection.checks.causal_action, false,
    'The selected writer independently preserves the real repeated-event defect rather than approving matching boundary pictures.');
  for (let index = 0; index < requests.length; index += 7) {
    assert.ok(requests[index + 4].schema.properties.verdicts);
    assert.equal(requests[index + 4].modelId, 'vision'); assert.equal(requests[index + 5].modelId, 'writer');
    for (let pair = 0; pair < 3; pair++) {
      const blindRequest = requests[index + pair + 1], blind = JSON.parse(blindRequest.messages[1].content[0].text);
      assert.equal(blindRequest.modelId, 'vision');
      assert.deepEqual(Object.keys(blind).sort(), ['frames', 'scope']); assert.equal(blind.scope, 'blind-direct-images');
      assert.deepEqual(blind.frames.map(frame => frame.label), [`C${pair * 2 + 1}`, `C${pair * 2 + 2}`]);
      assert.equal(blindRequest.messages[1].content.filter(part => part.type === 'image_url').length, 2);
    }
    const judgment = unpackDirectorNarrativePlanFacts(JSON.parse(requests[index + 5].messages[1].content));
    assert.equal(judgment.scope, 'current-shot-source-chronology'); assert.ok(judgment.currentAuthority.shot);
    assert.equal(judgment.frameObservations.frames[0].observedFacts.relations, 'The visible person holds a note beside the table.');
    assert.equal(judgment.frameObservations.frames[5].observedFacts.relations, 'The visible person has placed the note on the table.');
    assert.equal(judgment.observations.first.facts, 'The room and table are visible. The visible person remains beside the table. The visible person holds a note beside the table.');
    assert.equal(judgment.frameObservations.frames.length, 6); assert.equal(judgment.frameObservations.pairs.length, 3);
    assert.ok(requests[index + 5].schema.properties.requiredEndVisibility);
    const execution = JSON.parse(requests[index + 6].messages[1].content);
    assert.equal(execution.scope, 'source-visual-execution'); assert.equal(requests[index + 6].modelId, 'writer');
    assert.deepEqual(Object.keys(execution).sort(), ['cues', 'frames', 'pairs', 'scope']);
    assert.equal(execution.frames.length, 6); assert.equal(execution.pairs.length, 3);
  }
  const sheet = unpackDirectorNarrativePlanFacts(JSON.parse(requests[18].messages[1].content[0].text)).sheet;
  assert.deepEqual(sheet.labels.map(tile => tile.kind), ['sample', 'sample', 'sample', 'sample', 'sample', 'sample', 'previous', 'reference', 'reference']);
});
