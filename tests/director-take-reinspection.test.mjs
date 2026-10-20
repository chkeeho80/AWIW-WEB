import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createComfyVideoProjects } from '../backend/comfy-video-projects.mjs';
import { createDirectorTakeDirectionRevision } from '../backend/director-take-direction-revision.mjs';

const clone = structuredClone;
const positiveDirection = 'Keep the same subject and table. Place the already held object on the table once and retain its resulting position.';
const sampledFacts = take => { const start = take.trimStart ?? 0, end = take.trimEnd ?? take.settings.frames / take.settings.fps;
  return { frames: Array.from({ length: 6 }, (_, index) => ({ label: `C${index + 1}`, time: start + (end - start) * index / 6,
    facts: `Explicit synthetic sample ${index + 1}: the held object and table are visible.` })),
    pairs: Array.from({ length: 3 }, (_, index) => ({ labels: [`C${index * 2 + 1}`, `C${index * 2 + 2}`], evidence: 'Explicit synthetic chronological pair, not native quality evidence.' })) }; };
const settings = { recipeId: 'ltx23', prompt: 'A held object is placed on the table once.', width: 640, height: 384,
  frames: 49, fps: 24, seed: 3, models: { primary: 'model.safetensors' }, output: { embedWorkflow: true } };
const diagnostic = { attempt: 1, raw: { verdict: 'passed', correction: 'Unexpected grammar field.' },
  error: { code: 'invalid-boundary', message: 'The structured boundary answer is inconsistent.' } };
const exception = () => Object.assign(new Error('The structured boundary answer is inconsistent.'), { boundaryInspectionAttempts: [clone(diagnostic)] });
const verdict = (take, passed = true) => ({ passed, issues: passed ? [] : [{ code: 'causal_action', message: 'The visible action is repeated.' }],
  repairPrompt: passed ? '' : 'Perform the source action once and preserve its resulting state.', scope: 'sampled-video-pixels',
  sourceHashes: { takeRevision: 'a'.repeat(64) }, frameObservations: sampledFacts(take), displayedTrim: { start: take.trimStart, end: take.trimEnd ?? take.settings.frames / take.settings.fps } });

async function fixture(t, inspect, { random = false, continuation = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-reinspection-')), jobs = new Map(), submissions = [], inspections = [], frames = [];
  let serial = 0, sourceSerial = 0;
  const options = { directory, pollMs: 1, getEnvironment: id => ({ id }),
    generate: async (environmentId, body) => {
      submissions.push(clone(body.settings)); const promptId = 'take-' + ++serial;
      const normalized = { ...clone(body.settings), negativePrompt: body.settings.negativePrompt ?? '' };
      const job = { promptId, environmentId, origin: 'composer-video', status: 'complete', outputsFinalized: true, settings: normalized,
        files: [{ filename: promptId + '.mp4', mimeType: 'video/mp4', url: '/api/video/' + promptId }] };
      jobs.set(promptId, job); return { job: clone(job), settings: normalized, graph: { nodes: [{ id: promptId }] } };
    }, getJob: async (environmentId, id) => { assert.equal(jobs.get(id).environmentId, environmentId); return clone(jobs.get(id)); },
    cancelJob: async () => assert.fail('Completed media must not be canceled.'),
    media: { probe: async () => ({ duration: 49 / 24, fps: 24, revision: 'a'.repeat(64) }),
      frame: async (environmentId, value) => { frames.push(clone(value)); return { dataUrl: 'data:image/png;base64,YQ==' }; } },
    sources: { source: async () => ({ id: 'endpoint-' + ++sourceSerial }) } };
  let service = await createComfyVideoProjects(options);
  t.after(async () => { await service.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  const context = { id: 'director-owner', environmentId: 'env', modelId: 'writer', story: { id: 'story', status: 'confirmed', script: 'An exact human story remains unchanged.' },
    plan: { shots: ['first', 'second'].map(id => ({ id, characterIds: [], locationId: '', action: settings.prompt })) }, materials: { artifacts: [] } };
  const revisionRequests = [], directionRevision = createDirectorTakeDirectionRevision({
    runtime: { async generate(request) { revisionRequests.push(clone(request)); return { direction: positiveDirection }; } },
    modelState: async () => ({ runtime: { ready: true, models: [{ id: 'writer', installed: true, context: 16384 }] } }) });
  const port = { preflight: async () => ({ model: { id: 'analyst' } }), reviseTakeDirection: args => directionRevision.revise(args),
    inspect: async args => { inspections.push(clone(args)); const result = await inspect(args, inspections.length);
      if (args.previousTake && result.sourceHashes?.takeRevision) { result.sourceHashes.previousRevision = args.previousTake.sourceRevision;
        result.previousEndpointTime = args.previousTake.qualityReview.displayedTrim.end - 1 / 24; }
      return result; } };
  let project = await service.create('env', { draft: settings, scenes: context.plan.shots.map(({ id }, index) => ({ id, name: id, settings,
    random, trimStart: 0, trimEnd: 1.5, ...(continuation && index ? { continuation: { sceneId: 'first' } } : {}) })) });
  project = await service.configureDirectorVerification('env', project.id, { revision: project.revision, ownerId: context.id, project: context }, port);
  const f = { get service() { return service; }, project, context, port, directory, jobs, submissions, inspections, frames, revisionRequests,
    get: () => service.get('env', project.id),
    async start(sceneIds = ['first']) { const current = await f.get(); return service.generate('env', current.id, { revision: current.revision, sceneIds }); },
    async register() { const current = await f.get(); return service.configureDirectorVerification('env', current.id, { revision: current.revision, ownerId: context.id, project: context }, port); },
    async edit(transform) { const current = await f.get(); const scenes = clone(current.scenes); transform(scenes); await service.save('env', current.id, { revision: current.revision, scenes }); return f.register(); },
    async restart() { await service.close(); service = await createComfyVideoProjects(options); return f.register(); } };
  return f;
}
async function settle(f) {
  for (let i = 0; i < 500; i++) { const project = await f.get(); if (!['running', 'stopping'].includes(project.run?.status)) return project; await new Promise(resolve => setTimeout(resolve, 2)); }
  throw new Error('Synthetic inspection worker did not settle.');
}

test('Generate reinspects the same signed MP4, preserves failed diagnostics and generation provenance, and selects only a new passing pixel verdict', async t => {
  const f = await fixture(t, (args, count) => { if (count === 1) throw exception(); return verdict(args.take); }, { random: true });
  await f.start(); let current = await settle(f); const original = clone(current.scenes[0].candidates[0]);
  assert.equal(original.qualityReview.status, 'failed'); assert.equal(current.scenes[0].selectedCandidateId, null);
  assert.match(original.qualityReview.inspectionAdmission.candidateFingerprint, /^[a-f0-9]{64}$/);
  await f.restart(); await f.start(); current = await settle(f); const recovered = current.scenes[0].candidates[0];
  assert.equal(current.run.status, 'complete'); assert.equal(f.submissions.length, 1); assert.equal(f.inspections.length, 2);
  assert.equal(current.scenes[0].candidates.length, 1); assert.equal(current.scenes[0].selectedCandidateId, original.promptId);
  for (const key of ['promptId', 'settings', 'graph', 'files', 'environmentId', 'executionBinding', 'runId', 'takeNumber', 'continuation']) assert.deepEqual(recovered[key], original[key]);
  assert.equal(recovered.qualityReview.status, 'passed'); assert.equal(recovered.qualityReview.passed, true);
  assert.equal(recovered.qualityReview.reinspectionRunId, current.run.id); assert.notEqual(recovered.runId, current.run.id);
  assert.deepEqual(recovered.qualityReview.inspectionHistory, [original.qualityReview]);
  assert.equal(recovered.qualityReview.sourceHashes.takeRevision, 'a'.repeat(64));
  assert.equal(recovered.qualityReview.error, undefined); assert.equal(recovered.qualityReview.boundaryInspectionAttempts, undefined);
  assert.deepEqual(f.inspections[1].project, f.context); assert.equal(f.inspections[1].take.promptId, original.promptId);
  assert.equal(f.inspections[1].take.sourceRevision, undefined, 'An exception before a saved byte hash must not manufacture an original-byte identity.');
  const stored = JSON.parse(await readFile(join(f.directory, current.id + '.json'), 'utf8'));
  assert.deepEqual(stored.scenes[0].candidates[0].qualityReview.inspectionHistory[0].boundaryInspectionAttempts, [diagnostic]);
});

test('a repeated metadata exception keeps the original media unapproved and exits without any new native submission', async t => {
  const f = await fixture(t, () => { throw exception(); });
  await f.start(); let current = await settle(f); const original = clone(current.scenes[0].candidates[0]);
  await f.start(); current = await settle(f);
  assert.equal(current.run.status, 'failed'); assert.equal(f.submissions.length, 1); assert.equal(f.inspections.length, 2);
  assert.equal(current.scenes[0].selectedCandidateId, null); assert.equal(current.scenes[1].candidates.length, 0);
  assert.equal(current.scenes[0].candidates[0].qualityReview.status, 'failed');
  assert.deepEqual(current.scenes[0].candidates[0].qualityReview.inspectionHistory, [original.qualityReview]);
  await f.start(); current = await settle(f); assert.equal(f.submissions.length, 1);
  assert.equal(current.scenes[0].candidates[0].qualityReview.inspectionHistory.length, 2);
  assert.deepEqual(current.scenes[0].candidates[0].qualityReview.inspectionHistory[0], original.qualityReview);
});

test('a genuine rejection on same-media reinspection enters the existing bounded content-correction path', async t => {
  const f = await fixture(t, (args, count) => { if (count === 1) throw exception(); return verdict(args.take, count >= 3); });
  await f.start(); await settle(f); await f.start(); const current = await settle(f), [rejected, approved] = current.scenes[0].candidates;
  assert.equal(current.run.status, 'complete'); assert.equal(f.submissions.length, 2); assert.equal(f.inspections.length, 3);
  assert.equal(rejected.qualityReview.status, 'rejected'); assert.equal(rejected.qualityReview.inspectionHistory[0].status, 'failed');
  assert.equal(approved.qualityReview.attempt, 2); assert.equal(current.scenes[0].selectedCandidateId, approved.promptId);
  assert.equal(f.submissions[1].prompt, settings.prompt + '\nPOSITIVE TAKE DIRECTION: ' + positiveDirection);
  assert.equal(rejected.qualityReview.directionRevision.receipt.direction, positiveDirection);
  assert.deepEqual(rejected.qualityReview.directionRevision.receipt.input.rejectedEvidence.frameObservations, rejected.qualityReview.frameObservations);
  assert.deepEqual(approved.qualityReview.appliedDirectionRevision, rejected.qualityReview.directionRevision);
  assert.equal(approved.qualityReview.appliedCorrection, positiveDirection);
  assert.notEqual(approved.qualityReview.appliedCorrection, rejected.qualityReview.repairPrompt);
  assert.equal(f.revisionRequests.length, 1); assert.equal(f.revisionRequests[0].modelId, 'writer');
  assert.equal(f.submissions[1].seed, settings.seed + 104729);
});

test('content-rejected latest media is regenerated rather than reinspected and the three-take rejection cap stays intact', async t => {
  const f = await fixture(t, ({ take }) => verdict(take, false));
  await f.start(); let current = await settle(f); assert.equal(f.submissions.length, 3);
  assert.ok(current.scenes[0].candidates.every(take => take.qualityReview.status === 'rejected'));
  await f.start(); current = await settle(f); assert.equal(f.submissions.length, 6); assert.equal(f.inspections.length, 6);
  assert.equal(current.scenes[0].selectedCandidateId, null);
  assert.ok(current.scenes[0].candidates.every(take => !take.qualityReview.inspectionHistory));
});

for (const [label, change] of [
  ['prompt', scene => { scene.settings.prompt += ' Exact new human directions.'; }],
  ['source', scene => { scene.settings.sourceId = 'different-source'; }],
  ['models', scene => { scene.settings.models.primary = 'different-model.safetensors'; }],
  ['trim', scene => { scene.trimEnd = 1; }],
  ['random preference', scene => { scene.random = true; }],
]) test('changed ' + label + ' admission never reuses a failed candidate', async t => {
  const f = await fixture(t, (args, count) => { if (count === 1) throw exception(); return verdict(args.take); });
  await f.start(); await settle(f); await f.edit(scenes => change(scenes[0])); await f.start(); const current = await settle(f);
  assert.equal(current.run.status, 'complete'); assert.equal(f.submissions.length, 2); assert.equal(f.inspections[1].take.promptId, 'take-2');
  assert.equal(current.scenes[0].candidates[0].qualityReview.status, 'failed'); assert.equal(current.scenes[0].candidates[0].qualityReview.inspectionHistory, undefined);
});

test('changed exact story authority makes the failed old media ineligible', async t => {
  const f = await fixture(t, (args, count) => { if (count === 1) throw exception(); return verdict(args.take); });
  await f.start(); await settle(f); f.context.story.script += ' Full human-authored continuation.'; await f.register(); await f.start(); const current = await settle(f);
  assert.equal(f.submissions.length, 2); assert.equal(f.inspections[1].take.promptId, 'take-2');
  assert.equal(f.inspections[1].project.story.script, f.context.story.script); assert.equal(current.scenes[0].candidates[0].qualityReview.status, 'failed');
});

test('an unchanged continuation reinspects its original endpoint-conditioned video without preparing a new source image', async t => {
  const f = await fixture(t, (args, count) => { if (count === 2) throw exception(); return verdict(args.take); }, { continuation: true });
  await f.start(['first', 'second']); let current = await settle(f); const original = clone(current.scenes[1].candidates[0]);
  assert.equal(f.frames.length, 1); await f.start(['second']); current = await settle(f);
  assert.equal(current.run.status, 'complete'); assert.equal(f.submissions.length, 2); assert.equal(f.frames.length, 1);
  assert.equal(current.scenes[1].selectedCandidateId, original.promptId); assert.deepEqual(current.scenes[1].candidates[0].continuation, original.continuation);
  assert.equal(f.inspections[2].previousTake.promptId, 'take-1'); assert.equal(f.inspections[2].previousTake.sourceRevision, 'a'.repeat(64));
});

test('a different approved previous endpoint makes later failed media ineligible', async t => {
  const f = await fixture(t, (args, count) => { if (count === 2) throw exception(); return verdict(args.take); }, { continuation: true });
  await f.start(['first', 'second']); await settle(f); await f.start(['first']); await settle(f); await f.start(['second']); const current = await settle(f);
  assert.equal(current.run.status, 'complete'); assert.equal(f.submissions.length, 4); assert.equal(f.frames.length, 2);
  assert.equal(f.inspections[3].take.promptId, 'take-4'); assert.equal(f.inspections[3].previousTake.promptId, 'take-3');
  assert.equal(current.scenes[1].candidates[0].qualityReview.inspectionHistory, undefined);
});

test('changed native job files fail closed before inspection without falling through to regeneration', async t => {
  const f = await fixture(t, (args, count) => { if (count === 1) throw exception(); return verdict(args.take); });
  await f.start(); await settle(f); f.jobs.get('take-1').files[0].filename = 'replacement.mp4'; await f.start(); const current = await settle(f);
  assert.equal(current.run.status, 'failed'); assert.match(current.run.error, /saved video result changed/);
  assert.equal(f.submissions.length, 1); assert.equal(f.inspections.length, 1); assert.equal(current.scenes[0].selectedCandidateId, null);
});

test('canceling same-media inspection cannot approve or regenerate completed media', async t => {
  let entered, release; const started = new Promise(resolve => { entered = resolve; }), held = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, async (args, count) => { if (count === 1) throw exception(); entered(); await held; return verdict(args.take); });
  await f.start(); await settle(f); await f.start(); await started; await f.service.stop('env', f.project.id); release(); const current = await settle(f);
  assert.equal(current.run.status, 'canceled'); assert.equal(current.scenes[0].candidates[0].qualityReview.status, 'canceled');
  assert.equal(current.scenes[0].candidates[0].qualityReview.inspectionHistory[0].status, 'failed');
  assert.equal(f.submissions.length, 1); assert.equal(f.inspections.length, 2); assert.equal(current.scenes[0].selectedCandidateId, null);
});

test('reinspection of the third generated take cannot create a fourth take after a real content rejection', async t => {
  const f = await fixture(t, (args, count) => { if (count === 3) throw exception(); return verdict(args.take, false); });
  await f.start(); let current = await settle(f); assert.equal(f.submissions.length, 3);
  assert.equal(current.scenes[0].candidates[2].qualityReview.status, 'failed');
  await f.start(); current = await settle(f);
  assert.equal(current.run.status, 'failed'); assert.equal(f.submissions.length, 3); assert.equal(f.inspections.length, 4);
  assert.match(current.run.error, /after 3 takes/); assert.equal(current.scenes[0].candidates[2].qualityReview.status, 'rejected');
  assert.equal(current.scenes[0].candidates[2].qualityReview.inspectionHistory[0].attempt, 3);
  assert.equal(current.scenes[0].selectedCandidateId, null);
});

test('changed source bytes reported by the actual inspector fail without native regeneration or approval', async t => {
  const f = await fixture(t, (args, count) => { if (count === 1) throw exception(); throw Object.assign(new Error('The recorded media source revision changed during inspection.'), { statusCode: 409 }); });
  await f.start(); await settle(f); await f.start(); const current = await settle(f);
  assert.equal(f.submissions.length, 1); assert.equal(f.inspections.length, 2); assert.equal(current.run.status, 'failed');
  assert.equal(current.scenes[0].candidates[0].qualityReview.status, 'failed'); assert.match(current.run.error, /source revision changed/);
  assert.equal(current.scenes[0].selectedCandidateId, null); assert.equal(current.scenes[0].candidates[0].qualityReview.inspectionHistory.length, 1);
});

test('pixel verdicts cannot replace the server-owned recovery admission or original diagnostics history', async t => {
  const f = await fixture(t, (args, count) => { if (count === 1) throw exception(); return { ...verdict(args.take),
    inspectionAdmission: { version: 0 }, inspectionHistory: [], ownerId: 'other-owner', contextFingerprint: 'b'.repeat(64), attempt: 0 }; });
  await f.start(); let current = await settle(f); const original = clone(current.scenes[0].candidates[0]);
  await f.start(); current = await settle(f); const review = current.scenes[0].candidates[0].qualityReview;
  assert.equal(current.run.status, 'complete'); assert.deepEqual(review.inspectionAdmission, original.qualityReview.inspectionAdmission);
  assert.deepEqual(review.inspectionHistory, [original.qualityReview]); assert.equal(review.ownerId, f.context.id);
  assert.equal(review.contextFingerprint, original.qualityReview.contextFingerprint); assert.equal(review.attempt, 1);
  assert.equal(f.submissions.length, 1);
});

test('a durable prior inspector byte hash is a hard anchor during same-media reinspection', async t => {
  const f = await fixture(t, (args, count) => { if (count === 1) throw exception(); assert.equal(args.take.sourceRevision, 'b'.repeat(64)); return verdict(args.take); });
  await f.start(); await settle(f); await f.service.close();
  // A private synthetic saved receipt represents a failed inspection that
  // already recorded its source revision. This never touches app storage.
  const file = join(f.directory, f.project.id + '.json'), saved = JSON.parse(await readFile(file, 'utf8'));
  saved.scenes[0].candidates[0].qualityReview.sourceHashes = { takeRevision: 'b'.repeat(64) };
  await writeFile(file, JSON.stringify(saved)); await f.restart(); await f.start(); const current = await settle(f);
  assert.equal(f.submissions.length, 1); assert.equal(f.inspections.length, 2); assert.equal(current.run.status, 'failed');
  assert.equal(current.scenes[0].selectedCandidateId, null); assert.equal(current.scenes[0].candidates[0].qualityReview.status, 'failed');
  assert.equal(current.scenes[0].candidates[0].qualityReview.inspectionHistory[0].sourceHashes.takeRevision, 'b'.repeat(64));
});
