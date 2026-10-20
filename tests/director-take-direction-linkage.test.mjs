import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createComfyVideoProjects } from '../backend/comfy-video-projects.mjs';
import { createDirectorTakeDirectionRevision } from '../backend/director-take-direction-revision.mjs';
import { directorContinuityStateDigest, directorStructuredShotPrompt, directorPromptProvenance } from '../backend/director-shot-contract.mjs';

const clone = structuredClone;
const source = 'A traveler opens an already held note once and places it on the same table. The traveler says, "I found it."\n';
const base = { recipeId: 'ltx23', prompt: source + 'Spoken language: English. Preserve the exact spoken words and timing.', width: 640, height: 384,
  frames: 49, fps: 24, seed: 17, generateAudio: true, models: { primary: 'fixture-video.safetensors' }, output: { embedWorkflow: true } };
const metadataRepair = 'The end_state verdict is uncertain; every failed or uncertain verdict needs its own positive correction within 220 characters. Preserve that visual verdict and observed evidence. Preserve these observed verdicts: end_end';
const positive = 'Show one traveler opening the already held note once and finishing with that note resting on the same table. Keep the original spoken line and timing, identity, place and camera direction.';
function context() {
  const shots = ['first', 'later'].map(id => ({ id, beatId: id, characterIds: [], locationId: '', startState: 'A note is already held.', action: source.trim(),
    endState: 'The opened note rests on the same table.', camera: { shotSize: 'medium', angle: 'eye-level', movement: 'static' } }));
  const project = { id: 'director-owner', environmentId: 'env', verificationMode: 'per-shot-v1', modelId: 'unused-writer', ai: { reviewModelId: 'writer' }, analysisModelId: 'analyst',
    idea: 'Preserve the original spoken words. 사용자 원문  그대로.\n', script: '', style: '', language: 'English', spokenLanguage: 'English', references: [],
    story: { id: 'story-one', status: 'confirmed', pipeline: 'narrative-first-v1', script: source + 'The later shot has a separate closing.\n', characters: [], locations: [],
      storyboard: { sourceRanges: [{ shotId: 'first', eventId: 'first', mode: 'temporal-source-coverage', startOffset: 0, endOffset: source.length, sourceText: source }] } },
    plan: { shots }, materials: { artifacts: [] }, comments: [{ text: 'Keep the speech exactly as written.' }] };
  for (const shot of shots) {
    shot.continuity = { groupId: 'fixture-set', cameraSide: 'south', start: { actors: [], props: [] }, end: { actors: [], props: [] }, transitionReason: '' };
    shot.continuity.stateDigest = directorContinuityStateDigest(shot);
    shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  }
  return project;
}
function inspection(take, passed, previousTake) {
  const end = take.trimEnd ?? take.settings.frames / take.settings.fps;
  const frames = Array.from({ length: 6 }, (_, i) => ({ time: i * (end - 1 / 24) / 5,
    facts: passed ? 'One traveler stands at the table; the note is opened once and comes to rest on its surface.' : 'One traveler keeps the note in hand; no completed set-down is visible.' }));
  return { passed, description: 'Synthetic recorded pixel-QA fixture, not native visual proof.', issues: passed ? [] : [{ code: 'end_state', message: 'The current required set-down remains unproved.' }],
    repairPrompt: passed ? '' : metadataRepair, scope: 'sampled-video-pixels', sourceHashes: { takeRevision: 'a'.repeat(64), previousRevision: previousTake?.sourceRevision || null },
    displayedTrim: { start: take.trimStart, end }, previousEndpointTime: previousTake ? previousTake.qualityReview.displayedTrim.end - 1 / 24 : null,
    frameObservations: { frames, pairs: [[0, 1], [2, 3], [4, 5]].map(([a, b]) => ({ times: [frames[a].time, frames[b].time], changes: 'The same traveler and table remain visible; the note support is unproved in the rejected fixture.' })) },
    sampleInspectionAttempts: [{ attempt: 1, raw: { verdicts: { end_state: { verdict: 'uncertain', evidence: 'Set-down is unproved.', correction: '' } } },
      error: { code: 'director_take_inspection_invalid', message: metadataRepair } }, { attempt: 2, raw: { verdicts: { end_state: { verdict: passed ? 'passed' : 'uncertain', evidence: 'Recorded original evidence.', correction: passed ? '' : metadataRepair } } } }],
    boundaryInspection: { rawJudgment: { endState: { verdict: passed ? 'passed' : 'uncertain', evidence: 'The current table support is inspected.', correction: passed ? '' : metadataRepair } } } };
}
async function fixture(t, { mode = 'pass', rejectAll = false, ordinary = false, previous = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-take-direction-linkage-')), jobs = new Map(), submissions = [], inspections = [], revisions = [], modelCalls = [];
  let service, serial = 0, sourceHash = 'a'.repeat(64), failBinding = false;
  const owner = context(); if (mode === 'budget') owner.idea += ' Complete unchanged human requirement.'.repeat(1600);
  const options = { directory, pollMs: 1, getEnvironment: id => ({ id }),
    generate: async (environmentId, { settings, executionBinding }) => { submissions.push(clone(settings)); const promptId = 'take-' + ++serial;
      const job = { promptId, environmentId, origin: 'composer-video', status: 'complete', outputsFinalized: true, settings: clone(settings),
        files: [{ filename: promptId + '.mp4', mimeType: 'video/mp4' }], ...(executionBinding ? { executionBinding } : {}) };
      jobs.set(promptId, job); return { job: clone(job), settings: clone(settings) }; },
    getJob: async (environmentId, id) => clone(jobs.get(id)), cancelJob: async () => { throw Error('A finalized rejected take must not be canceled.'); },
    validateExecutionBinding: async () => { if (failBinding) throw Object.assign(Error('Execution binding changed.'), { code: 'comfy_execution_binding_stale' }); return { registryId: 'fixture', identity: 'installation-one' }; },
    media: { probe: async () => ({ revision: sourceHash, duration: base.frames / base.fps, fps: base.fps, width: base.width, height: base.height }) },
  };
  const module = createDirectorTakeDirectionRevision({ modelState: async () => ({ ready: true, models: [{ id: mode === 'unavailable' ? 'other-writer' : 'writer',
    name: 'Selected fixture writer', provider: 'managed', installed: true, available: true, context: 8192 }] }), runtime: { generate: async args => {
    modelCalls.push(clone({ ...args, signal: undefined }));
    if (mode === 'cancel') await service.stop('env', video.id);
    if (mode === 'media stale') sourceHash = 'b'.repeat(64);
    if (mode === 'execution stale') failBinding = true;
    if (mode === 'registration stale') { const current = await service.get('env', video.id);
      await service.configureDirectorVerification('env', video.id, { revision: current.revision, ownerId: owner.id, project: owner }, port); }
    return { direction: mode === 'invalid' ? '' : positive };
  } } });
  const port = { preflight: async () => ({}), inspect: async args => { inspections.push(clone({ ...args, signal: undefined }));
    return inspection(args.take, args.shot.id === 'first' && previous || !rejectAll && args.take.promptId !== (previous ? 'take-2' : 'take-1'), args.previousTake); },
    ...(mode === 'missing' ? {} : { reviseTakeDirection: async args => { revisions.push(clone({ ...args, signal: undefined }));
      const receipt = await module.revise(args); return mode === 'receipt stale' ? { ...receipt, inputFingerprint: '0'.repeat(64) } : receipt; } }) };
  service = await createComfyVideoProjects(options);
  t.after(async () => { await service.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  let video = await service.create('env', { draft: base, scenes: owner.plan.shots.map(shot => ({ id: shot.id, name: shot.id, settings: base, random: false,
    selectedCandidateId: null, trimStart: 0, trimEnd: null })) });
  if (!ordinary) video = await service.configureDirectorVerification('env', video.id, { revision: video.revision, ownerId: owner.id, project: owner }, port);
  const start = () => service.generate('env', video.id, { revision: video.revision, sceneIds: previous ? ['first', 'later'] : ['first'],
    ...(mode === 'execution stale' ? { executionBinding: { registryId: 'fixture', identity: 'installation-one' } } : {}) });
  return { service, video, owner, submissions, inspections, revisions, modelCalls, directory, start,
    async settle() { for (let i = 0; i < 400; i++) { const current = await service.get('env', video.id);
      if (!['running', 'stopping'].includes(current.run?.status)) return current; await new Promise(resolve => setTimeout(resolve, 3)); }
      throw Error('Take direction linkage did not settle.'); } };
}

test('rejected raw format instructions reach the selected writer receipt, never the next native take, which still needs fresh pixel QA', async t => {
  const f = await fixture(t), original = clone(f.owner); await f.start(); const result = await f.settle();
  assert.equal(result.run.status, 'complete'); assert.equal(f.submissions.length, 2); assert.equal(f.inspections.length, 2); assert.equal(f.modelCalls.length, 1);
  const [rejected, accepted] = result.scenes[0].candidates, receipt = rejected.qualityReview.directionRevision.receipt;
  assert.equal(rejected.qualityReview.status, 'rejected'); assert.equal(rejected.qualityReview.repairPrompt, metadataRepair);
  assert.equal(accepted.qualityReview.status, 'passed'); assert.equal(accepted.qualityReview.appliedCorrection, positive);
  assert.equal(f.submissions[1].prompt, base.prompt + '\nPOSITIVE TAKE DIRECTION: ' + positive);
  assert.ok(!f.submissions[1].prompt.includes(metadataRepair)); assert.doesNotMatch(f.submissions[1].prompt, /end_end|verdict|validator|schema/);
  assert.equal(f.submissions[1].seed, base.seed + 104729);
  assert.deepEqual({ ...f.submissions[1], prompt: base.prompt, seed: base.seed }, base, 'Speech, language, models, audio and every original native setting remain intact.');
  assert.equal(receipt.model.id, 'writer'); assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
  assert.equal(receipt.input.target.sourcePassage.sourceText, source); assert.equal(receipt.input.target.humanDirections.idea, original.idea);
  assert.deepEqual(receipt.input.nativeBase.settings, base); assert.deepEqual(receipt.input.target.currentShot, original.plan.shots[0]);
  assert.deepEqual(receipt.input.rejectedEvidence.sampleInspectionAttempts, rejected.qualityReview.sampleInspectionAttempts);
  assert.equal(receipt.input.rejectedEvidence.repairPrompt, metadataRepair);
  assert.deepEqual(accepted.qualityReview.appliedDirectionRevision, rejected.qualityReview.directionRevision);
  assert.equal(rejected.qualityReview.directionRevision.nativePrompt, f.submissions[1].prompt);
  assert.equal(rejected.qualityReview.directionRevision.nativePromptFingerprint.length, 64);
  assert.equal(result.scenes[0].selectedCandidateId, accepted.promptId); assert.equal(result.scenes[1].candidates.length, 0);
  assert.deepEqual(f.owner, original);
  const saved = JSON.parse(await readFile(join(f.directory, result.id + '.json'), 'utf8'));
  assert.deepEqual(saved.scenes[0].candidates[0].qualityReview.directionRevision, rejected.qualityReview.directionRevision);
});

test('positive direction grants no acceptance and the existing three-take bound still stops with no selected result', async t => {
  const f = await fixture(t, { rejectAll: true }); await f.start(); const result = await f.settle();
  assert.equal(result.run.status, 'failed'); assert.equal(f.submissions.length, 3, result.run.error); assert.equal(f.modelCalls.length, 2); assert.equal(f.inspections.length, 3);
  assert.match(result.run.error, /after 3 takes/); assert.equal(result.scenes[0].selectedCandidateId, null);
  assert.ok(result.scenes[0].candidates.every(take => take.qualityReview.passed === false));
  assert.equal(f.submissions[2].prompt, base.prompt + '\nPOSITIVE TAKE DIRECTION: ' + positive, 'Retry3 starts from the same immutable base without accumulating prior repairs.');
  assert.equal(f.submissions[2].seed, base.seed + 2 * 104729);
});

test('take direction binds the actual approved preceding displayed END without changing its pixels or trim', async t => {
  const f = await fixture(t, { previous: true }); await f.start(); const result = await f.settle();
  assert.equal(result.run.status, 'complete'); assert.equal(f.submissions.length, 3);
  const previous = result.scenes[0].candidates[0], failed = result.scenes[1].candidates[0], input = failed.qualityReview.directionRevision.receipt.input;
  assert.equal(previous.qualityReview.status, 'passed'); assert.equal(input.target.previousEndpoint.promptId, previous.promptId);
  assert.equal(input.target.previousEndpoint.sourceRevision, 'a'.repeat(64));
  assert.deepEqual(input.target.previousEndpoint.displayedTrim, previous.qualityReview.displayedTrim);
  assert.equal(input.target.previousEndpoint.time, previous.qualityReview.displayedTrim.end - 1 / 24);
});

for (const mode of ['missing', 'unavailable', 'invalid', 'cancel', 'receipt stale', 'registration stale', 'media stale', 'execution stale', 'budget'])
test(`Director take revision ${mode} stops before another native request`, async t => {
  const f = await fixture(t, { mode }), original = clone(f.owner); await f.start(); const result = await f.settle();
  assert.equal(result.run.status, mode === 'cancel' ? 'canceled' : 'failed'); assert.equal(f.submissions.length, 1); assert.equal(f.inspections.length, 1);
  assert.equal(result.scenes[0].selectedCandidateId, null); assert.equal(result.scenes[1].candidates.length, 0);
  const take = result.scenes[0].candidates[0], failure = take.qualityReview.directionRevisionFailure;
  assert.equal(take.status, 'complete'); assert.equal(take.qualityReview.status, 'rejected'); assert.equal(take.qualityReview.repairPrompt, metadataRepair);
  assert.equal(failure.status, mode === 'cancel' ? 'canceled' : 'failed');
  if (mode === 'invalid') { assert.equal(f.modelCalls.length, 2); assert.deepEqual(failure.receipt.attempts.map(row => row.rawOutput), [{ direction: '' }, { direction: '' }]); }
  if (['unavailable', 'budget'].includes(mode)) { assert.equal(f.modelCalls.length, 0); assert.equal(failure.receipt.input.target.humanDirections.idea, original.idea); }
  if (mode === 'missing') assert.equal(failure.error.code, 'director_take_direction_revision_unavailable');
  if (['receipt stale', 'registration stale', 'media stale'].includes(mode)) assert.equal(failure.error.code, 'director_take_direction_revision_stale');
  if (mode === 'execution stale') assert.equal(failure.error.code, 'comfy_execution_binding_stale');
  if (mode === 'budget') assert.match(result.run.error, /Nothing was truncated/);
  assert.deepEqual(f.owner, original);
});

test('ordinary custom video generation remains one request with the exact original prompt and no Director language stage', async t => {
  const f = await fixture(t, { ordinary: true }); await f.start(); const result = await f.settle();
  assert.equal(result.run.status, 'complete'); assert.deepEqual(f.submissions, [base]); assert.equal(f.inspections.length, 0); assert.equal(f.modelCalls.length, 0);
  assert.equal(result.scenes[0].candidates[0].qualityReview, undefined);
});
