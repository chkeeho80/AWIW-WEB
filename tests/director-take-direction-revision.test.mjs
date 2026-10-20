import test from 'node:test';
import assert from 'node:assert/strict';
import { createDirectorTakeDirectionRevision, directorTakeDirectionRevisionCurrent,
  directorTakeDirectionRevisionSchema, directorTakeDirectionRevisionPreflight, directorTakeReconstructedNativePrompt } from '../backend/director-take-direction-revision.mjs';
import { directorH3NativeShotPrompt } from '../backend/director-h3-native-prompt.mjs';
import { bindReviewedProductionFixture } from './helpers/director-reviewed-production-fixture.mjs';
import { directorContinuityStateDigest, directorStructuredShotPrompt, directorPromptProvenance, directorTimelineProvenance } from '../backend/director-shot-contract.mjs';
import { packDirectorNarrativePlanFacts, unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';
import { directorShotTimelineBoundaries } from '../backend/director-shot-timeline.mjs';
import { directorOpeningRequirementPolicy, directorOpeningRequirementFingerprint, directorOpeningRequirementContext, directorApprovedOpeningEvidence,
  directorOpeningSourceBinding } from '../backend/director-opening-requirements.mjs';
import { DIRECTOR_OPENING_INSPECTION_VERSION } from '../backend/director-materials.mjs';
import { bindDirectorOpeningProofFixture } from './helpers/director-opening-criteria-fixture.mjs';

const clone = structuredClone;
const sha = 'a'.repeat(64), previousSha = 'b'.repeat(64);
const diagnostic = 'A validator-format diagnostic is not a depicted physical action.';
function fixture(kind = 'human', { previous = false, final = false } = {}) {
  const source = kind === 'animal' ? 'A small striped animal sits on a wooden platform in soft morning light.\n'
    : kind === 'empty' ? 'An empty wet garden lies beneath a cloudy evening sky. Its paving reflects the pale light.\n'
      : 'A person opens the already held note and places it on the same table at dusk.\n';
  const id = kind === 'empty' ? null : 'subject', state = { presence: 'in-scene', position: 'By the table.', facing: 'Toward the window.', travel: 'stationary', pose: 'Standing at the table.' };
  const project = { id: 'director-revision', verificationMode: 'per-shot-v1', environmentId: 'env', modelId: 'writer', ai: { reviewModelId: 'reviewer' },
    language: 'English', spokenLanguage: 'English', idea: '', script: '', style: '', references: [], comments: [],
    story: { id: 'story-one', pipeline: 'narrative-first-v1', status: 'confirmed', script: source,
      characters: id ? [{ id, name: kind === 'animal' ? 'Animal' : 'Person', appearance: 'The source subject.', referenceIds: [] }] : [],
      locations: [{ id: 'place', name: 'Place', description: 'The complete source place.', referenceIds: [] }],
      continuity: { version: 1, groups: [{ id: 'set', locationId: 'place', layout: 'The fixed place geometry.', axis: 'Window to table.', cameraSide: 'Near the table.', props: [] }] } },
    materials: { artifacts: [{ id: 'canonical-place', kind: 'location', entityId: 'place', sourceId: 'place-image', environmentId: 'env', fingerprint: 'f'.repeat(64) }] }, plan: { shots: [] } };
  const shot = { id: 'current', beatId: 'event', duration: 10, connection: 'cut', action: source.trim(), startState: 'The source opening state.', endState: 'The source current endpoint.',
    characterIds: id ? [id] : [], locationId: 'place', generatedReferenceIds: ['canonical-place'], dialogue: [],
    camera: { movement: 'static', shotSize: 'wide', angle: 'eye-level' },
    timeline: { windows: [{ range: [0, 2], sourceCue: source, sourceSpeech: [] }], firstPicture: { version: 1, text: source.trim() } },
    continuity: { groupId: 'set', cameraSide: 'Near the table.', start: { actors: id ? [{ id, ...state }] : [], props: [] },
      end: { actors: id ? [{ id, ...state }] : [], props: [] }, transitionReason: '' } };
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  project.story.storyboard = { sourceRanges: [{ shotId: shot.id, eventId: shot.beatId, mode: 'temporal-source-coverage', startFraction: 0, endFraction: 1,
    startOffset: 0, endOffset: source.length, sourceText: source }] };
  project.plan.shots = [...(previous ? [{ ...clone(shot), id: 'previous', beatId: 'previous-event' }] : []), shot,
    ...(final ? [] : [{ ...clone(shot), id: 'future', beatId: 'future-event' }])];
  const baseSettings = { recipeId: 'minimax-h3-ref2va', mode: 'reference', guideSourceId: 'starting-image', referenceSourceIds: ['place-image'],
    prompt: 'The complete original native direction.\n' + source + 'Preserve exact Picture roles and spoken language.', seed: 17, frames: 241, fps: 24, generateAudio: true };
  const take = { id: 'candidate', status: 'complete', promptId: 'native-job', environmentId: 'env', sourceRevision: sha,
    files: [{ filename: 'current.mp4', path: '/actual/current.mp4' }], settings: clone(baseSettings), trimStart: 0, trimEnd: 10 };
  const frames = [0, 2, 4, 6, 8, 9.958].map((time, index) => ({ label: 'C' + (index + 1), time,
    facts: 'Observed frame ' + (index + 1) + ': the same actual place has a visibly uncompleted source action.',
    uncertainties: ['An unseen physical detail is not proved.'] }));
  const inspection = { status: 'rejected', passed: false, scope: 'sampled-video-pixels',
    issues: [{ code: 'end_state', message: 'The required current result is unproved.' }], description: 'Actual independent sampled-pixel judgment.', repairPrompt: diagnostic,
    displayedTrim: { start: 0, end: 10 }, previousEndpointTime: previous ? 9.958 : null,
    sourceHashes: { takeRevision: sha, previousRevision: previous ? previousSha : null, frames: frames.map(frame => ({ label: frame.label, sha256: 'c'.repeat(64) })) },
    frameObservations: { frames, pairs: [[0, 1], [2, 3], [4, 5]].map(([a, b]) => ({ labels: [frames[a].label, frames[b].label], evidence: 'Actual direct pair has no established completed change.', uncertainty: 'The hidden result is not visible.' })),
      attempts: [{ labels: ['C1', 'C2'], attempts: [{ attempt: 1, raw: { observed: 'The complete original direct-pixel output.' }, model: { id: 'analyst' }, sourceHash: 'c'.repeat(64) }] }] },
    sampleInspection: { verdicts: { end_state: { verdict: 'uncertain', evidence: 'The current source action remains unproved.', correction: diagnostic } } },
    sampleInspectionAttempts: [{ attempt: 1, raw: { verdicts: { end_state: { verdict: 'uncertain', evidence: 'Actual observed fact.', correction: '' } } },
      error: { code: 'director_take_inspection_invalid', message: diagnostic }, request: { schema: { archive: 'Complete native schema retained in the receipt.' }, messages: [{ content: 'Original copied expected target.' }] }, model: { id: 'analyst' } }],
    boundaryInspection: { rawJudgment: { endState: { verdict: 'uncertain', evidence: 'No current completed result.', correction: diagnostic } },
      judgmentAttempts: [{ attempt: 1, raw: { correction: diagnostic }, error: { code: 'format', message: diagnostic }, model: { id: 'reviewer' } }],
      physicalRequirementAuthority: { copiedTarget: source }, stagingProposal: { copiedTimeline: clone(shot.timeline) } },
    physicalRequirementAuthority: { sourcePassage: clone(project.story.storyboard.sourceRanges[0]) },
    inspectionAdmission: { entireArchive: 'Frozen admission and transport proof retained outside the language projection.' },
    model: { id: 'analyst', provider: 'managed' }, semanticModel: { id: 'reviewer', provider: 'managed' } };
  const previousTake = previous ? { id: 'previous-candidate', status: 'complete', promptId: 'previous-native-job', environmentId: 'env', sourceRevision: previousSha,
    files: [{ filename: 'previous.mp4' }], trimStart: 0, trimEnd: 10,
    qualityReview: { status: 'passed', passed: true, sourceHashes: { takeRevision: previousSha }, displayedTrim: { start: 0, end: 10 }, frameObservations: { frames: clone(frames) } } } : undefined;
  take.qualityReview = clone(inspection);
  return { project, shot, take, inspection, baseSettings, previousTake, environmentId: 'env' };
}
function port(generate, options = {}) {
  const requests = [], models = [{ id: 'writer', name: 'Writer', installed: true, available: true, context: options.context || 8192, sha256: 'd'.repeat(64), modelPath: '/writer.gguf' },
    { id: 'reviewer', name: 'Reviewer', installed: true, available: true, context: options.context || 8192, sha256: 'e'.repeat(64), modelPath: '/reviewer.gguf' }];
  const service = createDirectorTakeDirectionRevision({ runtime: { generate: async args => { requests.push(clone({ ...args, signal: undefined })); return generate(args, requests.length); } },
    modelState: options.modelState || (async () => ({ ready: true, models })) });
  return { service, requests, models };
}
const direction = 'Complete the original current action in the same source place and light, retaining its identity, native picture roles, exact dialogue and camera path.';

function reviewedRepairFixture(kind = 'human') {
  const args = fixture(kind, { final: true }), { project, shot } = args;
  const id = shot.characterIds[0], state = id ? clone(shot.continuity.start.actors[0]) : undefined;
  if (state) delete state.id;
  const line = id ? { characterId: id, text: '기다려. Welcome, Ω.', delivery: 'quietly' } : undefined;
  project.spokenLanguage = 'Korean'; shot.dialogue = line ? [line] : [];
  shot.timeline = { version: 1, duration: 10, firstPicture: { version: 1, text: 'The approved opening establishes the shared current place.' },
    opening: { actors: id ? { [id]: clone(state) } : {}, props: [] },
    segments: [0, 1, 2, 3].map(index => ({ index, startSeconds: index * 2.5, endSeconds: (index + 1) * 2.5,
      actors: id ? { [id]: { action: `APPROVED OLD PERFORMANCE ${index}`, endState: clone(state) } } : {}, propChanges: {},
      dialogue: index === 1 && line ? [{ index: 0, ...line }] : [],
      camera: { shotSize: 'wide', angle: 'eye-level', movement: 'static', focusEntityId: 'place', framedActorIds: id ? [id] : [], direction: 'Hold the approved composition.', endPicture: 'scene' },
      sound: { ambience: 'Soft natural room tone.', effects: '', music: '' } })) };
  Object.assign(shot.continuity, directorShotTimelineBoundaries(shot.timeline));
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  bindReviewedProductionFixture(project, { originalStory: 'A shared moment unfolds in one quiet place.' });
  args.baseSettings.prompt = directorH3NativeShotPrompt(project, shot, args.baseSettings,
    { referenceBindings: [{ sourceId: 'place-image', role: 'location', entityId: 'place' }] });
  args.take.settings = clone(args.baseSettings);
  return args;
}
const reconstructedDirection = 'From 0 to 2.5 seconds, retain the actual opening and begin the approved visible action.\n'
  + 'From 2.5 to 5 seconds, progress the approved action smoothly with the planned camera.\n'
  + 'From 5 to 7.5 seconds, make the intended physical result visible without resetting the opening.\n'
  + 'From 7.5 to 10 seconds, complete and hold the approved current endpoint.';
const reconstructedWindows = () => ({ windows: Object.fromEntries(reconstructedDirection.split('\n')
  .map((line, index) => [`W${index}`, line.slice(line.indexOf(' seconds, ') + ' seconds, '.length)])) });
// Explicit synthetic text comparisons only, never native or pixel approval.
const meaningPassed = request => {
  const packet = unpackDirectorNarrativePlanFacts(JSON.parse(request.messages[1].content));
  return { sourceCueChecks: Object.fromEntries(Object.entries(packet.approvedComparisons.sourceCues).map(([key, item]) => [key, {
    verdict: 'preserved', requiredMeaning: item.cue.text, proposalEvidence: [{ windowKey: item.assignedWindow, quote: packet.proposedWindows[item.assignedWindow] }],
    comparison: 'Explicit fixture comparison of the complete source meaning and its assigned proposed performance.', correction: '',
  }])), windowChecks: Object.fromEntries(Object.keys(packet.approvedComparisons.windows).map(key => [key, {
    verdict: 'preserved', proposalQuote: packet.proposedWindows[key],
    comparison: 'Explicit fixture comparison of every approved timed actor, prop, camera and resulting state.', correction: '',
  }])), summary: 'Explicit source-cue and complete timed-window comparison fixture; no actual generated video approval.' };
};
const meaningFailed = (request, comparison, correction) => {
  const reply = meaningPassed(request), first = Object.values(reply.windowChecks)[0];
  Object.assign(first, { verdict: 'changed', comparison, correction }); return reply;
};
function reviewedCueRepairFixture(kind = 'human') {
  const args = reviewedRepairFixture(kind), { project, shot } = args;
  const descriptions = kind === 'human' ? ['The person opens the held note slowly. ', 'The folded note is placed inside the red box.']
    : kind === 'animal' ? ['The animal notices a leaf moving in the wind. ', 'It follows the drifting leaf toward the open gate.']
      : ['The rain eases over the empty garden. ', 'Sunlight reaches the wet paving and a rainbow appears.'];
  let offset = 0;
  const cues = descriptions.map((text, index) => { const startOffset = offset; offset += text.length;
    return { index, startOffset, endOffset: offset, text }; });
  shot.action = descriptions.join('');
  shot.timeline.sourceCues = clone(cues);
  for (const segment of shot.timeline.segments) segment.sourceCues = [];
  shot.timeline.segments[0].sourceCues = [clone(cues[0])];
  shot.timeline.segments[1].sourceCues = [clone(cues[1])];
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  bindReviewedProductionFixture(project);
  args.baseSettings.prompt = directorH3NativeShotPrompt(project, shot, args.baseSettings,
    { referenceBindings: [{ sourceId: 'place-image', role: 'location', entityId: 'place' }] });
  args.take.settings = clone(args.baseSettings); return args;
}

for (const kind of ['human', 'animal', 'empty']) test(`reviewed ${kind} repair requires every complete app-owned source cue and timed window comparison with actual proposal quotes`, async () => {
  const args = reviewedCueRepairFixture(kind), before = clone(args);
  const p = port(async request => request.schema.properties.windowChecks ? meaningPassed(request) : reconstructedWindows(), { context: 16384 });
  const receipt = await p.service.revise(args), request = p.requests[1];
  const packet = unpackDirectorNarrativePlanFacts(JSON.parse(request.messages[1].content));
  assert.deepEqual(request.schema.properties.sourceCueChecks.required, ['Q0', 'Q1']);
  assert.deepEqual(request.schema.properties.windowChecks.required, ['W0', 'W1', 'W2', 'W3']);
  assert.equal(Object.hasOwn(request.schema.properties, 'passed'), false);
  assert.equal(request.schema.properties.sourceCueChecks.additionalProperties, false);
  assert.equal(request.schema.properties.windowChecks.additionalProperties, false);
  assert.equal(packet.approvedComparisons.sourceCues.Q1.assignedWindow, 'W1');
  assert.deepEqual(packet.approvedComparisons.sourceCues.Q1.cue, before.shot.timeline.sourceCues[1]);
  assert.deepEqual(packet.proposedWindows, reconstructedWindows().windows);
  for (const [index, segment] of before.shot.timeline.segments.entries()) {
    const current = packet.approvedComparisons.windows[`W${index}`];
    assert.deepEqual(current.approved, segment); assert.equal(current.startSeconds, segment.startSeconds); assert.equal(current.endSeconds, segment.endSeconds);
  }
  assert.equal(receipt.attempts[0].planMeaningReview.passed, true);
  assert.equal(receipt.attempts[0].planMeaningReview.verdictDerivation, 'all-app-owned-source-cues-and-windows-preserved');
  assert.equal(receipt.version, 2); assert.equal(receipt.input.version, 2);
  assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true); assert.deepEqual(args, before);
  const legacy = clone(receipt); legacy.version = 1;
  assert.equal(directorTakeDirectionRevisionCurrent(args, legacy), false);
});

for (const malformed of ['global-pass-only', 'missing-cue', 'missing-window', 'invented-quote', 'wrong-window-quote', 'empty-preserved-quote'])
  test(`reviewed ${malformed} cannot approve an omitted source detail with a global verdict or fabricated quote`, async () => {
    const args = reviewedCueRepairFixture(), before = clone(args);
    const p = port(async request => {
      if (!request.schema.properties.windowChecks) return reconstructedWindows();
      const reply = meaningPassed(request);
      if (malformed === 'global-pass-only') return { passed: true, evidence: 'All states and cameras look correct.', correction: '' };
      if (malformed === 'missing-cue') delete reply.sourceCueChecks.Q1;
      if (malformed === 'missing-window') delete reply.windowChecks.W2;
      if (malformed === 'invented-quote') reply.sourceCueChecks.Q1.proposalEvidence[0].quote = args.shot.timeline.sourceCues[1].text;
      if (malformed === 'wrong-window-quote') reply.sourceCueChecks.Q1.proposalEvidence[0].windowKey = 'W0';
      if (malformed === 'empty-preserved-quote') reply.sourceCueChecks.Q1.proposalEvidence = [];
      return reply;
    }, { context: 16384 });
    await assert.rejects(() => p.service.revise(args), error => {
      assert.equal(error.code, 'director_take_direction_meaning_invalid');
      assert.equal(error.takeDirectionRevision.status, 'failed'); assert.equal(error.takeDirectionRevision.attempts.length, 2);
      assert.equal(error.takeDirectionRevision.direction, undefined); assert.equal(error.takeDirectionRevision.pixelApproval, false);
      return true;
    });
    assert.equal(p.requests.length, 4); assert.deepEqual(args, before);
  });

test('a missing source meaning triggers a positive automatic rewrite even when every coarse timed-window check passes', async () => {
  const args = reviewedCueRepairFixture('empty'), before = clone(args); let reviews = 0;
  const p = port(async request => {
    if (!request.schema.properties.windowChecks) return reconstructedWindows();
    const reply = meaningPassed(request);
    if (++reviews === 1) Object.assign(reply.sourceCueChecks.Q1, { verdict: 'missing', proposalEvidence: [],
      comparison: 'The proposal keeps the weather progression but leaves the specific resulting appearance unexpressed.',
      correction: 'Express the complete source-described result visibly within the allocated window.' });
    return reply;
  }, { context: 16384 });
  const receipt = await p.service.revise(args);
  assert.equal(receipt.attempts[0].planMeaningReview.passed, false);
  assert.equal(receipt.attempts[0].planMeaningReview.rawOutput.sourceCueChecks.Q1.verdict, 'missing');
  assert.equal(Object.values(receipt.attempts[0].planMeaningReview.rawOutput.windowChecks).every(check => check.verdict === 'preserved'), true);
  assert.equal(receipt.attempts[0].status, 'rejected'); assert.equal(receipt.attempts[1].status, 'accepted');
  assert.match(p.requests[2].messages[1].content, /Express the complete source-described result visibly/);
  assert.equal(receipt.rawOutput.windows.W1, reconstructedWindows().windows.W1);
  assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true); assert.deepEqual(args, before);
});

for (const kind of ['human', 'animal', 'empty']) test(`reviewed ${kind} repair replaces the old directing body while retaining the complete Plan and exact native payload`, async () => {
  const args = reviewedRepairFixture(kind), before = clone(args), p = port(async request => request.schema.properties.windowChecks ? meaningPassed(request) : reconstructedWindows(), { context: 16384 });
  const receipt = await p.service.revise(args), data = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[0].messages[1].content));
  const native = directorTakeReconstructedNativePrompt(receipt.input, receipt.direction);
  assert.deepEqual(data.target.currentShot.timeline, args.shot.timeline);
  assert.equal(receipt.input.target.reviewedPlan.originalStory, args.project.story.script);
  assert.equal(Object.hasOwn(data.target.reviewedPlan, 'originalStory'), false);
  assert.equal(Object.hasOwn(data.target.reviewedPlan, 'productionScript'), false);
  assert.equal(Object.hasOwn(data.nativeBase, 'prompt'), false);
  assert.equal(native.includes('APPROVED OLD PERFORMANCE'), false); assert.equal(native.includes('POSITIVE TAKE DIRECTION'), false);
  assert.ok(native.includes(reconstructedDirection)); assert.ok(native.startsWith(receipt.input.nativeParts.prefix));
  assert.ok(native.endsWith(receipt.input.nativeParts.suffix));
  if (kind !== 'empty') { assert.ok(native.includes('<d>[Korean] 기다려. Welcome, Ω.</d>')); assert.equal(native.split('<d>').length - 1, 1); }
  assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
  assert.equal(receipt.attempts[0].planMeaningReview.status, 'passed'); assert.equal(p.requests.length, 2);
  assert.equal(receipt.attempts[0].planMeaningReview.reviewFingerprint, receipt.input.target.reviewedPlan.reviewFingerprint);
  assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true); assert.deepEqual(args, before);
  const changed = clone(args); changed.shot.timeline.segments[2].camera.direction = 'A newly edited camera instruction.';
  assert.equal(directorTakeDirectionRevisionCurrent(changed, receipt), false);
});

for (const audio of ['enabled', 'disabled', 'no-speech']) test(`reviewed repair retains exact timed effects and unchanged ambience/music once with audio ${audio}`, async () => {
  const args = reviewedRepairFixture(), { project, shot } = args;
  const enabled = audio !== 'disabled';
  project.videoSettings = { generateAudio: enabled }; args.baseSettings.generateAudio = enabled;
  if (audio === 'no-speech') project.idea = 'A silent film.';
  const effects = ['A metallic click, then “Ω”.', ' none. ', 'Water taps twice.', 'A metallic click, then “Ω”.'];
  for (const [index, segment] of shot.timeline.segments.entries()) {
    segment.sound.effects = effects[index];
    segment.sound.ambience = index < 2 ? 'Soft natural room tone.' : 'Quiet wind outside.';
    segment.sound.music = index < 2 ? 'A low sustained cello note.' : 'Three slow piano notes.';
  }
  shot.prompt = directorStructuredShotPrompt(shot, project.story, { audioEnabled: enabled });
  shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  bindReviewedProductionFixture(project);
  args.baseSettings.prompt = directorH3NativeShotPrompt(project, shot, args.baseSettings,
    { referenceBindings: [{ sourceId: 'place-image', role: 'location', entityId: 'place' }] });
  args.take.settings = clone(args.baseSettings);
  const before = clone(args), p = port(async request => request.schema.properties.windowChecks ? meaningPassed(request)
    : reconstructedWindows(), { context: 16384 });
  const receipt = await p.service.revise(args), native = directorTakeReconstructedNativePrompt(receipt.input, receipt.direction);
  const expectedEffects = enabled ? [0, 2, 3].map(index => {
    const segment = shot.timeline.segments[index];
    return `From ${segment.startSeconds} to ${segment.endSeconds} seconds, ${effects[index]}`;
  }) : [];
  assert.deepEqual(receipt.input.nativeParts.effects, expectedEffects);
  for (const clause of expectedEffects) assert.equal(native.split(clause).length - 1, 1);
  assert.equal(native.split('overall_soundscape:').length - 1, 1);
  assert.equal(native.split('non_diegetic_music:').length - 1, 1);
  assert.equal(native.endsWith(receipt.input.nativeParts.suffix), true);
  for (const text of ['Soft natural room tone.', 'Quiet wind outside.', 'A low sustained cello note.', 'Three slow piano notes.'])
    assert.equal(native.split(text).length - 1, enabled ? 1 : 0);
  assert.equal(native.split('<d>').length - 1, audio === 'enabled' ? 1 : 0);
  assert.equal(native.includes('APPROVED OLD PERFORMANCE'), false);
  assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true); assert.deepEqual(args, before);
});

test('reviewed repair retries a missing timeline range without accepting it or changing the target', async () => {
  const args = reviewedRepairFixture(), before = clone(args), p = port(async (request, count) => {
    if (request.schema.properties.windowChecks) return meaningPassed(request);
    const output = reconstructedWindows(); if (count === 1) delete output.windows.W3; return output;
  }, { context: 16384 });
  const receipt = await p.service.revise(args);
  assert.equal(p.requests.length, 3); assert.equal(receipt.attempts[0].status, 'rejected');
  assert.equal(receipt.attempts[1].status, 'accepted'); assert.deepEqual(args, before);
});

test('reviewed window bodies compile every exact fractional range in Plan order while raw object order remains archived', async () => {
  const args = reviewedRepairFixture(), { project, shot } = args, ranges = [[0, 1.25], [1.25, 4.5], [4.5, 10]];
  shot.timeline.segments = ranges.map(([startSeconds, endSeconds], index) => ({
    ...clone(shot.timeline.segments[index]), index, startSeconds, endSeconds,
  }));
  Object.assign(shot.continuity, directorShotTimelineBoundaries(shot.timeline));
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  bindReviewedProductionFixture(project);
  args.baseSettings.prompt = directorH3NativeShotPrompt(project, shot, args.baseSettings,
    { referenceBindings: [{ sourceId: 'place-image', role: 'location', entityId: 'place' }] });
  args.take.settings = clone(args.baseSettings);
  const raw = { windows: { W2: 'Complete the same approved endpoint, retaining Ω and the shared setting.',
    W0: 'Begin the approved action from the actual opening.', W1: 'Carry the same physical action forward with the approved camera.' } };
  const before = clone(args), p = port(async request => request.schema.properties.windowChecks ? meaningPassed(request) : clone(raw), { context: 16384 });
  const receipt = await p.service.revise(args), packet = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[0].messages[1].content));
  assert.deepEqual(packet.visualWindows, ranges.map(([startSeconds, endSeconds], index) => ({ key: `W${index}`, startSeconds, endSeconds })));
  assert.deepEqual(p.requests[0].schema.properties.windows.required, ['W0', 'W1', 'W2']);
  assert.equal(p.requests[0].schema.properties.windows.additionalProperties, false);
  assert.deepEqual(receipt.rawOutput, raw); assert.deepEqual(Object.keys(receipt.rawOutput.windows), ['W2', 'W0', 'W1']);
  assert.equal(receipt.direction, ranges.map(([start, end], index) => `From ${start} to ${end} seconds, ${raw.windows[`W${index}`]}`).join('\n'));
  assert.equal(receipt.attempts[0].planMeaningReview.status, 'passed');
  const meaningPacket = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[1].messages[1].content));
  assert.equal(meaningPacket.proposedVisualDirection, receipt.direction);
  assert.deepEqual(meaningPacket.target.currentShot.timeline, shot.timeline);
  assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true); assert.deepEqual(args, before);
});

for (const malformed of ['extra-window', 'empty-body', 'unfinished-body', 'spoken-tag', 'aggregate-overflow', 'old-free-direction'])
  test(`reviewed ${malformed} never receives inferred windows, truncation, audio repair or meaning approval`, async () => {
    const args = reviewedRepairFixture(), before = clone(args);
    const raw = reconstructedWindows();
    if (malformed === 'extra-window') raw.windows.W4 = 'Invent an additional range.';
    if (malformed === 'empty-body') raw.windows.W1 = ' ';
    if (malformed === 'unfinished-body') raw.windows.W1 = 'An unfinished visual instruction';
    if (malformed === 'spoken-tag') raw.windows.W1 = 'The subject says <d>invented words</d>.';
    if (malformed === 'aggregate-overflow') for (const key of Object.keys(raw.windows)) raw.windows[key] = 'A'.repeat(1999) + '.';
    const output = malformed === 'old-free-direction' ? { direction: reconstructedDirection } : raw;
    const p = port(async () => clone(output), { context: 16384 });
    await assert.rejects(() => p.service.revise(args), error => {
      const receipt = error.takeDirectionRevision;
      assert.equal(error.code, 'director_take_direction_output_invalid'); assert.equal(receipt.status, 'failed');
      assert.equal(receipt.attempts.length, 2); assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
      for (const attempt of receipt.attempts) {
        assert.deepEqual(attempt.rawOutput, output); assert.equal(attempt.planMeaningReview, undefined);
      }
      assert.equal(receipt.direction, undefined); return true;
    });
    assert.equal(p.requests.length, 2); assert.deepEqual(args, before);
  });

test('a reviewed repair meaning mismatch triggers one automatic rewrite while the approved Plan remains unchanged', async () => {
  const args = reviewedRepairFixture(), before = clone(args); let reviews = 0;
  const p = port(async request => request.schema.properties.windowChecks ? ++reviews === 1
    ? meaningFailed(request, 'The candidate substitutes a camera move for an approved physical result.', 'Restore the approved visible actor result in its allocated range.')
    : meaningPassed(request) : reconstructedWindows(), { context: 16384 });
  const receipt = await p.service.revise(args);
  assert.equal(p.requests.length, 4); assert.equal(receipt.attempts.length, 2);
  assert.equal(receipt.attempts[0].planMeaningReview.status, 'failed'); assert.equal(receipt.attempts[1].planMeaningReview.status, 'passed');
  assert.match(p.requests[2].messages[1].content, /Restore the approved visible actor result/);
  assert.equal(receipt.pixelApproval, false); assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true); assert.deepEqual(args, before);
});

for (const kind of ['human', 'animal', 'empty']) test(`reviewed ${kind} proposal meaning review uses approved requirements and preserves failed QA only as writer evidence and immutable archive`, async () => {
  const args = reviewedRepairFixture(kind), { project, shot } = args;
  project.idea = 'A new idea with Ω, without a required anatomy inventory.';
  project.script = '완전한 사용자 지시\n마지막도 그대로.';
  project.style = 'Preserve these literal style words.';
  project.references = [{ id: 'user-reference', sourceId: 'user-picture', description: 'Every supplied reference description.', notes: 'All notes remain here.' }];
  project.comments = [{ shotId: shot.id, text: 'Keep the exact authored endpoint.' }];
  shot.timeline.segments[1].camera.movement = 'pan-left';
  shot.timeline.segments[1].camera.shotSize = 'medium';
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  bindReviewedProductionFixture(project);
  args.baseSettings.prompt = directorH3NativeShotPrompt(project, shot, args.baseSettings,
    { referenceBindings: [{ sourceId: 'place-image', role: 'location', entityId: 'place' }] });
  args.take.settings = clone(args.baseSettings);
  const invented = 'ARCHIVED_FAILED_VIDEO_ONLY: show every body region although the approved shot does not require it.';
  args.inspection.boundaryInspection.verdicts = { requiredEndVisibility: { verdict: 'fail', evidence: invented,
    requiredBodyRegions: ['head', 'shoulders', 'torso', 'hands', 'hips', 'legs', 'feet'] } };
  args.inspection.repairPrompt = invented;
  args.inspection.frameObservations.frames[5].facts = 'ARCHIVED_C6: the discarded video does not yet reach the endpoint.';
  const before = clone(args), p = port(async request => request.schema.properties.windowChecks ? meaningPassed(request) : reconstructedWindows(), { context: 16384 });
  const receipt = await p.service.revise(args), decode = request => unpackDirectorNarrativePlanFacts(JSON.parse(request.messages[1].content));
  const writer = decode(p.requests[0]), reviewer = decode(p.requests[1]);
  assert.equal(writer.rejectedEvidence.repairPrompt, invented);
  assert.deepEqual(writer.rejectedEvidence.boundaryInspection.verdicts, args.inspection.boundaryInspection.verdicts);
  assert.deepEqual(writer.rejectedEvidence.frameObservations.frames, args.inspection.frameObservations.frames);
  assert.equal(Object.hasOwn(reviewer, 'rejectedEvidence'), false);
  assert.equal(Object.hasOwn(reviewer, 'rejectedGeneration'), false);
  assert.equal(p.requests[1].messages[1].content.includes('ARCHIVED_FAILED_VIDEO_ONLY'), false);
  assert.equal(p.requests[1].messages[1].content.includes('ARCHIVED_C6'), false);
  assert.deepEqual(reviewer.scope, { kind: 'proposed-visual-text', newVideoGenerated: false, pixelApproval: false });
  assert.equal(reviewer.proposedVisualDirection, reconstructedDirection);
  assert.deepEqual(reviewer.target.currentShot.timeline, before.shot.timeline);
  assert.deepEqual(reviewer.target.sourcePassage, before.project.story.storyboard.sourceRanges[0]);
  assert.deepEqual(reviewer.nativeBase.retainedSections, receipt.input.nativeParts);
  assert.deepEqual(reviewer.visualWindows, before.shot.timeline.segments.map((segment, index) => ({ key: `W${index}`,
    startSeconds: segment.startSeconds, endSeconds: segment.endSeconds })));
  for (const key of ['idea', 'script', 'style', 'references', 'comments']) assert.deepEqual(reviewer.target.humanDirections[key], before.project[key]);
  assert.equal(Object.hasOwn(reviewer.target.currentShot, 'camera'), false);
  assert.deepEqual(reviewer.target.cameraReading, { authority: 'currentShot.timeline.segments[].camera', overviewScope: 'opening-only', openingOverview: before.shot.camera });
  assert.equal(reviewer.target.currentShot.timeline.segments[1].camera.movement, 'pan-left');
  assert.equal(reviewer.target.cameraReading.openingOverview.movement, 'static');
  assert.match(p.requests[1].messages[0].content, /compare the proposal, not a rejected video/);
  assert.match(p.requests[1].messages[0].content, /does not prohibit approved later movements or framing/);
  assert.deepEqual(receipt.input.rejectedEvidence, before.inspection);
  assert.deepEqual(receipt.input.target.currentShot.camera, before.shot.camera);
  assert.equal(receipt.pixelApproval, false); assert.equal(receipt.semanticApproval, false);
  assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true); assert.deepEqual(args, before);
  const changed = clone(args); changed.inspection.boundaryInspection.verdicts.requiredEndVisibility.evidence += ' Changed archive.';
  assert.equal(directorTakeDirectionRevisionCurrent(changed, receipt), false);
});

test('reviewed proposal text preserves the actual approved preceding displayed END while omitting discarded candidate pixels', async () => {
  const args = reviewedRepairFixture(), previous = fixture('human', { previous: true }).previousTake;
  const precedingShot = clone(args.shot); precedingShot.id = 'previous'; precedingShot.beatId = 'previous-event';
  args.project.plan.shots.unshift(precedingShot); args.project.targetSeconds = 20;
  bindReviewedProductionFixture(args.project);
  previous.qualityReview.frameObservations.frames.at(-1).facts = 'APPROVED_PRECEDING_END: the subject stands at the shared table with the held note.';
  args.previousTake = previous;
  args.inspection.sourceHashes.previousRevision = previous.sourceRevision; args.inspection.previousEndpointTime = 9.958;
  args.baseSettings.prompt = directorH3NativeShotPrompt(args.project, args.shot, args.baseSettings,
    { referenceBindings: [{ sourceId: 'place-image', role: 'location', entityId: 'place' }] });
  args.take.settings = clone(args.baseSettings);
  const before = clone(args), p = port(async request => request.schema.properties.windowChecks ? meaningPassed(request) : reconstructedWindows(), { context: 16384 });
  const receipt = await p.service.revise(args), reviewer = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[1].messages[1].content));
  assert.equal(reviewer.target.previousEndpoint.time, 9.958);
  assert.deepEqual(reviewer.target.previousEndpoint.observation, before.previousTake.qualityReview.frameObservations.frames.at(-1));
  assert.equal(reviewer.target.previousEndpoint.sourceRevision, previous.sourceRevision);
  assert.deepEqual(reviewer.target.previousEndpoint.displayedTrim, before.previousTake.qualityReview.displayedTrim);
  assert.deepEqual(reviewer.target.previousEndpoint.files, before.previousTake.files);
  assert.deepEqual(reviewer.target.currentShot.timeline, before.shot.timeline);
  assert.equal(Object.hasOwn(reviewer, 'rejectedEvidence'), false);
  assert.deepEqual(receipt.input.rejectedEvidence, before.inspection);
  assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true); assert.deepEqual(args, before);
  const changed = clone(args); changed.previousTake.qualityReview.frameObservations.frames.at(-1).facts += ' Changed approved END.';
  assert.equal(directorTakeDirectionRevisionCurrent(changed, receipt), false);
});

test('two reviewed repair meaning mismatches never produce an executable approved repair', async () => {
  const args = reviewedRepairFixture(), p = port(async request => request.schema.properties.windowChecks
    ? meaningFailed(request, 'The required reviewed physical endpoint remains missing.', 'Preserve the exact approved endpoint.')
    : reconstructedWindows(), { context: 16384 });
  await assert.rejects(() => p.service.revise(args), error => {
    assert.equal(error.code, 'director_take_direction_meaning_mismatch'); assert.equal(error.takeDirectionRevision.status, 'failed');
    assert.equal(error.takeDirectionRevision.pixelApproval, false); assert.equal(error.takeDirectionRevision.attempts.length, 2); return true;
  });
  assert.equal(p.requests.length, 4);
});

test('take repair archives bounded runtime diagnostics without retrying or changing the complete writer request',async()=>{
  const args=fixture(),diagnostic={version:1,processId:'owned-process',runtimeId:'pinned-engine',modelId:'writer',endpoint:'/tokenize',operation:'fetch',
    error:{name:'TypeError',code:'',message:'fetch failed'},transportCause:{name:'Error',code:'ECONNRESET',message:'socket closed'},
    process:{exited:true,outcome:'failed',exitCode:null,exitSignal:'SIGABRT',cleanupRequested:false},contextMeasurement:null,log:'Safe final engine log.'};
  const failure=new TypeError('fetch failed');Object.defineProperty(failure,'runtimeDiagnostic',{value:clone(diagnostic),enumerable:false});
  const failed=port(()=>{throw failure;}),healthy=port(()=>({direction}));await healthy.service.revise(args);
  await assert.rejects(failed.service.revise(args),cause=>{
    assert.equal(cause,failure);assert.equal(cause.message,'fetch failed');const receipt=cause.takeDirectionRevision;
    assert.equal(receipt.status,'failed');assert.equal(receipt.attempts.length,1);assert.deepEqual(receipt.runtimeDiagnostic,diagnostic);
    assert.deepEqual(receipt.attempts[0].runtimeDiagnostic,diagnostic);assert.deepEqual(receipt.error,{name:'TypeError',code:'',message:'fetch failed'});
    assert.equal(receipt.semanticApproval,false);assert.equal(receipt.pixelApproval,false);
    diagnostic.log='later mutation';assert.equal(receipt.runtimeDiagnostic.log,'Safe final engine log.');return true;
  });assert.equal(failed.requests.length,1);assert.deepEqual(failed.requests[0],healthy.requests[0]);
});
function approvedOpeningFixture({ reviewed = false } = {}) {
  const args = fixture('human', { final: reviewed }), { project, shot } = args;
  project.analysisModelId = 'analyst';
  const initial = clone(shot.continuity.start.actors[0]); delete initial.id;
  shot.camera.frameCast = { startIds: ['subject'], endIds: ['subject'] };
  shot.timeline = { version: 1, duration: shot.duration, firstPicture: { version: 1, text: shot.action },
    opening: { actors: { subject: clone(initial) }, props: [] },
    segments: [0, 1, 2, 3].map(index => ({ index, startSeconds: index * 2.5, endSeconds: (index + 1) * 2.5,
      actors: { subject: { action: '', endState: clone(initial) } }, propChanges: {}, dialogue: [],
      camera: { shotSize: 'wide', angle: 'eye-level', movement: 'static', focusEntityId: 'place', framedActorIds: ['subject'], direction: 'Hold the person and table.', endPicture: 'scene' },
      sound: { ambience: '', effects: '', music: '' } })) };
  Object.assign(shot.continuity, directorShotTimelineBoundaries(shot.timeline));
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(project, shot) });
  if (reviewed) bindReviewedProductionFixture(project);
  const comparisonModel = { id: project.analysisModelId, name: 'Image analyst', provider: 'managed' };
  const inventory = { items: [{ category: 'scene-setting', kind: 'room', visibility: 'visible', region: 'whole picture', facts: 'The actual room contains a window and table.' },
    { category: 'image-appearance', kind: 'dusk photograph', visibility: 'visible', region: 'whole picture', facts: 'Actual soft dusk light reaches the room.' },
    { category: 'living-figure', kind: 'person', visibility: 'visible', region: 'beside the table', facts: 'The actual person stands by the table facing the window, with arms relaxed.' }], limitations: 'Unseen details remain unknown.' };
  const actor = { id: 'subject', verdict: 'observed', evidence: inventory.items[2].facts };
  const scenes = ['setting', 'appearance'].map((aspect, index) => ({ aspect, verdict: 'observed', evidence: inventory.items[index].facts }));
  const evidenceBindings = Object.fromEntries([['scene:setting', 0], ['scene:appearance', 1], ['subject', 2]].map(([key, index]) =>
    [key, { inventoryItemIndices: [index], observedFacts: [clone(inventory.items[index])] }]));
  const evidence = { version: 2, policy: directorOpeningRequirementPolicy(project, shot), requirementFingerprint: directorOpeningRequirementFingerprint(project, shot),
    sourceId: 'starting-image', sourceHash: '8'.repeat(64), actorStates: [actor], propStates: [], sceneStates: scenes,
    evidenceBindings, independentCandidateInventory: inventory, observation: { facts: 'An actual person stands by the table in dusk light, facing the window.' } };
  evidence.actualComparison = { version: 1, model: clone(comparisonModel), role: 'image-analyst', visualInputFormat: 'direct',
    sourceId: evidence.sourceId, sourceHash: evidence.sourceHash };
  evidence.sourceBinding = directorOpeningSourceBinding(project, shot);
  bindDirectorOpeningProofFixture(project, shot, evidence);
  const artifact = { id: 'opening-material', kind: 'opening', shotId: shot.id, sourceId: evidence.sourceId, environmentId: 'env', fingerprint: '7'.repeat(64),
    inspection: { passed: true, inspectionVersion: DIRECTOR_OPENING_INSPECTION_VERSION, taskFingerprint: '7'.repeat(64), sourceId: evidence.sourceId, sourceHash: evidence.sourceHash,
      model: clone(comparisonModel),
      openingStateGate: { expectedMatch: true, sourceId: evidence.sourceId, sourceHash: evidence.sourceHash,
        model: { ...clone(comparisonModel), role: 'image-analyst' }, actualComparison: clone(evidence.actualComparison),
        actorStates: clone(evidence.actorStates), propStates: [], sceneStates: clone(scenes), evidenceBindings: clone(evidenceBindings),
        sourceBinding: clone(evidence.sourceBinding), intentReview: clone(evidence.intentReview), authority: { projectId: project.id || '', shotId: shot.id, ...directorOpeningRequirementContext(project, shot) },
        independentCandidateInventory: clone(inventory), observation: { frames: [clone(evidence.observation)] }, acceptedOpeningEvidence: clone(evidence) } } };
  project.materials.artifacts.push(artifact); assert.deepEqual(directorApprovedOpeningEvidence(project, shot, artifact), evidence);
  args.inspection.approvedOpeningEvidence = clone(evidence);
  args.inspection.sourceHashes.opening = { sourceId: evidence.sourceId, sha256: evidence.sourceHash, requirementFingerprint: evidence.requirementFingerprint };
  if (reviewed) {
    args.baseSettings.prompt = directorH3NativeShotPrompt(project, shot, args.baseSettings,
      { openingEvidence: evidence, referenceBindings: [{ sourceId: 'place-image', role: 'location', entityId: 'place' }] });
    args.take.settings = clone(args.baseSettings);
  }
  args.take.qualityReview = clone(args.inspection); return args;
}

test('reviewed proposal meaning review retains exact approved START observations and bindings without old candidate QA', async () => {
  const args = approvedOpeningFixture({ reviewed: true }), before = clone(args);
  const p = port(async request => request.schema.properties.windowChecks ? meaningPassed(request) : reconstructedWindows(), { context: 16384 });
  const receipt = await p.service.revise(args), reviewer = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[1].messages[1].content));
  const opening = reviewer.target.approvedOpeningEvidence, full = before.inspection.approvedOpeningEvidence;
  for (const key of ['sourceId', 'sourceHash', 'requirementFingerprint', 'sourceBinding', 'actorStates', 'propStates', 'sceneStates',
    'evidenceBindings', 'independentCandidateInventory', 'observation']) assert.deepEqual(opening[key], full[key]);
  assert.equal(Object.hasOwn(opening, 'actualComparison'), false);
  assert.equal(Object.hasOwn(reviewer, 'rejectedEvidence'), false);
  assert.deepEqual(receipt.input.target.approvedOpeningEvidence, full);
  assert.deepEqual(receipt.input.rejectedEvidence, before.inspection);
  assert.deepEqual(reviewer.target.currentShot.timeline, before.shot.timeline);
  assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true); assert.deepEqual(args, before);
});
for (const kind of ['human', 'animal', 'empty']) test(`positive ${kind} take revision preserves source, six actual views and raw diagnostics without granting approval`, async () => {
  const args = fixture(kind), before = clone(args), p = port(async () => ({ direction }));
  const receipt = await p.service.revise(args), request = p.requests[0], data = unpackDirectorNarrativePlanFacts(JSON.parse(request.messages[1].content));
  assert.equal(request.modelId, 'reviewer'); assert.equal(request.maxTokens, 640); assert.equal(request.reasoningTokens, 0);
  assert.deepEqual(data.target.sourcePassage, args.project.story.storyboard.sourceRanges[0]); assert.deepEqual(data.target.currentShot.timeline, args.shot.timeline);
  assert.deepEqual(data.nativeBase.settings, args.baseSettings); assert.equal(data.nativeBase.prompt, args.baseSettings.prompt);
  assert.deepEqual(data.rejectedEvidence.frameObservations.frames, args.inspection.frameObservations.frames);
  assert.deepEqual(data.rejectedEvidence.frameObservations.pairs, args.inspection.frameObservations.pairs);
  assert.equal(Object.hasOwn(data.rejectedEvidence, 'sampleInspectionAttempts'), false);
  assert.equal(Object.hasOwn(data.rejectedEvidence.frameObservations, 'attempts'), false);
  assert.deepEqual(receipt.input.rejectedEvidence.sampleInspectionAttempts, args.inspection.sampleInspectionAttempts);
  assert.equal(Object.hasOwn(data.rejectedEvidence, 'inspectionAdmission'), false);
  assert.deepEqual(receipt.input.rejectedEvidence, args.inspection); assert.deepEqual(receipt.rawOutput, { direction });
  assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false); assert.equal(receipt.direction, direction);
  assert.equal(receipt.input.target.finalShot, false); assert.equal(receipt.input.target.endingScope, 'current-shot-endpoint');
  assert.match(request.messages[0].content, /schema\/validator correction is not a depicted motion/);
  assert.equal(receipt.attempts[0].budget.contextTokens, 8192); assert.ok(receipt.attempts[0].budget.totalTokens < 8192);
  assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true); assert.deepEqual(args, before);
});

test('exact non-English authored timing, whole native prompt and reference notes remain literal without translation or clipping', async () => {
  const args = fixture(); args.project.idea = '0–2초 정지한 다음 천천히 움직여. Ω'; args.project.script = '그녀는 “기다려”라고 말한다.\n원문 끝 🌌';
  args.project.style = '파란 저녁빛'; args.project.references = [{ id: 'reference', label: 'Portrait', sourceId: 'source', description: '그대로 8초 정지', notes: '손 위치 유지.' }];
  args.project.comments = [{ shotId: args.shot.id, text: 'Keep this exact authored endpoint.' }]; args.baseSettings.prompt += '\nLiteral authored whole prompt with <Picture 1> and the exact quoted words.';
  const before = clone(args), p = port(async () => ({ direction })), r = await p.service.revise(args);
  const data = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[0].messages[1].content));
  for (const key of ['idea', 'script', 'style', 'references', 'comments']) assert.deepEqual(data.target.humanDirections[key], args.project[key]);
  assert.equal(data.nativeBase.prompt, args.baseSettings.prompt); assert.deepEqual(args, before); assert.equal(directorTakeDirectionRevisionCurrent(args, r), true);
});

test('only the actual final shot has film-ending scope and a preceding approved displayed END stays bound', async () => {
  const args = fixture('human', { previous: true, final: true }), p = port(async () => ({ direction })), r = await p.service.revise(args);
  assert.equal(r.input.target.finalShot, true); assert.equal(r.input.target.endingScope, 'final-film-ending');
  assert.deepEqual(r.input.target.previousEndpoint.displayedTrim, args.previousTake.qualityReview.displayedTrim);
  assert.equal(r.input.target.previousEndpoint.time, args.inspection.previousEndpointTime);
  assert.equal(r.input.target.previousEndpoint.observation.facts, args.previousTake.qualityReview.frameObservations.frames.at(-1).facts);
  const changed = clone(args); changed.previousTake.files[0].filename = 'another.mp4'; assert.equal(directorTakeDirectionRevisionCurrent(changed, r), false);
});

test('past direction receipts remain archived while successive rejected actual observations stay complete language evidence', async () => {
  const args = fixture(), archive = { input: { nativeBase: { prompt: 'A previous generated transport archive.'.repeat(1000) } }, requests: ['X'.repeat(12000)], direction: 'Earlier fallible direction.' };
  args.inspection.appliedDirectionRevision = clone(archive); args.inspection.directionRevision = clone(archive);
  args.take.qualityReview = clone(args.inspection); const before = clone(args), p = port(async () => ({ direction })), r = await p.service.revise(args);
  const data = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[0].messages[1].content));
  assert.equal(Object.hasOwn(data.rejectedEvidence, 'appliedDirectionRevision'), false); assert.equal(Object.hasOwn(data.rejectedEvidence, 'directionRevision'), false);
  assert.deepEqual(r.input.rejectedEvidence.appliedDirectionRevision, archive);
  assert.deepEqual(data.rejectedEvidence.frameObservations.frames, args.inspection.frameObservations.frames);
  assert.deepEqual(data.rejectedEvidence.frameObservations.pairs, args.inspection.frameObservations.pairs);
  assert.deepEqual(args, before); assert.equal(directorTakeDirectionRevisionCurrent(args, r), true);
});

test('prior independent opening review stays fully bound while its archive is excluded from the corrective language target', async () => {
  const args = approvedOpeningFixture(), before = clone(args), p = port(async () => ({ direction })), r = await p.service.revise(args);
  const data = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[0].messages[1].content)), full = args.inspection.approvedOpeningEvidence;
  assert.equal(Object.hasOwn(data.target.approvedOpeningEvidence.actorStates[0], 'aspectComparisons'), false);
  assert.equal(Object.hasOwn(data.target.approvedOpeningEvidence, 'actualComparison'), false);
  assert.deepEqual(r.input.target.approvedOpeningEvidence.actualComparison, full.actualComparison);
  assert.deepEqual(r.input.rejectedEvidence.approvedOpeningEvidence.actualComparison, full.actualComparison);
  assert.deepEqual(data.target.approvedOpeningEvidence.intentReview, { version: full.intentReview.version, status: full.intentReview.status,
    passed: full.intentReview.passed, receiptDigest: full.intentReview.receiptDigest, modelId: full.intentReview.model.id });
  assert.equal(Object.hasOwn(data.target.approvedOpeningEvidence.intentReview, 'input'), false);
  assert.deepEqual(r.input.target.approvedOpeningEvidence.intentReview, full.intentReview);
  assert.deepEqual(data.target.approvedOpeningEvidence.actorStates, full.actorStates);
  for (const key of ['observation', 'independentCandidateInventory', 'evidenceBindings', 'propStates', 'sceneStates']) assert.deepEqual(data.target.approvedOpeningEvidence[key], full[key]);
  assert.deepEqual(r.input.target.approvedOpeningEvidence, full); assert.deepEqual(r.input.rejectedEvidence.approvedOpeningEvidence, full);
  assert.equal(Object.hasOwn(data.rejectedEvidence, 'sampleInspectionAttempts'), false);
  assert.deepEqual(r.input.rejectedEvidence.sampleInspectionAttempts, args.inspection.sampleInspectionAttempts);
  assert.deepEqual(data.rejectedEvidence.frameObservations.frames, args.inspection.frameObservations.frames);
  assert.deepEqual(data.rejectedEvidence.frameObservations.pairs, args.inspection.frameObservations.pairs);
  assert.deepEqual(data.target.sourcePassage, args.project.story.storyboard.sourceRanges[0]); assert.deepEqual(data.target.humanDirections.comments, args.project.comments);
  assert.equal(directorTakeDirectionRevisionCurrent(args, r), true); assert.deepEqual(args, before);
  const changed = clone(args); changed.inspection.approvedOpeningEvidence.intentReview.input.originalInspection.description = 'Different archived interpretation.';
  assert.equal(directorTakeDirectionRevisionCurrent(changed, r), false);
  const changedComparison = clone(args); changedComparison.inspection.approvedOpeningEvidence.actualComparison.sourceHash = '9'.repeat(64);
  assert.equal(directorTakeDirectionRevisionCurrent(changedComparison, r), false);
  const changedAnalyst = clone(args); changedAnalyst.project.analysisModelId = 'other-analyst';
  assert.equal(directorTakeDirectionRevisionCurrent(changedAnalyst, r), false);
  const tampered = clone(r); tampered.input.target.approvedOpeningEvidence.intentReview.input.originalInspection.description += 'Tampered.';
  assert.equal(directorTakeDirectionRevisionCurrent(args, tampered), false);
});

test('copied review input diagnostics and raw attempts stay immutable archives while actual verdicts and observations remain corrective input', async () => {
  const args = fixture(), archive = { expected: clone(args.shot), data: { completeHuman: 'An exact copied authority archive.'.repeat(800) }, schema: { retained: 'The full archived grammar.' } };
  args.inspection.reviewInputDiagnostics = clone(archive); args.inspection.boundaryInspection.reviewInputDiagnostics = clone(archive);
  args.take.qualityReview = clone(args.inspection); const before = clone(args), p = port(async () => ({ direction })), r = await p.service.revise(args);
  const data = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[0].messages[1].content));
  assert.equal(Object.hasOwn(data.rejectedEvidence, 'reviewInputDiagnostics'), false);
  assert.equal(Object.hasOwn(data.rejectedEvidence.boundaryInspection, 'reviewInputDiagnostics'), false);
  assert.deepEqual(r.input.rejectedEvidence.reviewInputDiagnostics, archive); assert.deepEqual(r.input.rejectedEvidence.boundaryInspection.reviewInputDiagnostics, archive);
  assert.equal(Object.hasOwn(data.rejectedEvidence.boundaryInspection, 'rawJudgment'), false);
  assert.equal(Object.hasOwn(data.rejectedEvidence, 'sampleInspectionAttempts'), false);
  assert.deepEqual(data.rejectedEvidence.sampleInspection.verdicts, args.inspection.sampleInspection.verdicts);
  assert.deepEqual(r.input.rejectedEvidence.boundaryInspection.rawJudgment, args.inspection.boundaryInspection.rawJudgment);
  assert.deepEqual(data.rejectedEvidence.frameObservations.frames, args.inspection.frameObservations.frames);
  assert.deepEqual(data.rejectedEvidence.frameObservations.pairs, args.inspection.frameObservations.pairs);
  assert.ok(r.preflight.totalTokens <= 8192); assert.deepEqual(args, before); assert.equal(directorTakeDirectionRevisionCurrent(args, r), true);
  const changed = clone(args); changed.inspection.reviewInputDiagnostics.data.completeHuman += 'Different archived source.';
  assert.equal(directorTakeDirectionRevisionCurrent(changed, r), false);
});

test('immutable whole-source opening binding stays archived while exact source and observed relationships remain corrective input', async () => {
  const args = approvedOpeningFixture(), before = clone(args), p = port(async () => ({ direction })), first = await p.service.revise(args);
  const decode = request => unpackDirectorNarrativePlanFacts(JSON.parse(request.messages[1].content));
  const data = decode(p.requests[0]), full = args.inspection.approvedOpeningEvidence;
  assert.deepEqual(full.sourceBinding, directorOpeningSourceBinding(args.project, args.shot));
  assert.deepEqual(first.input.target.approvedOpeningEvidence.sourceBinding, full.sourceBinding);
  assert.deepEqual(first.input.rejectedEvidence.approvedOpeningEvidence.sourceBinding, full.sourceBinding);
  assert.equal(Object.hasOwn(full, 'sourceCriteria'), false);
  assert.equal(full.version, 3); assert.equal(full.actorStates[0].evidence, full.evidenceBindings.subject.observedFacts[0].facts);
  assert.equal(Object.hasOwn(full.actorStates[0], 'aspectComparisons'), false);
  assert.deepEqual(data.target.approvedOpeningEvidence.actorStates, full.actorStates);
  for (const key of ['observation', 'independentCandidateInventory', 'evidenceBindings', 'propStates', 'sceneStates']) assert.deepEqual(data.target.approvedOpeningEvidence[key], full[key]);
  assert.deepEqual(data.target.sourcePassage, first.input.target.sourcePassage);
  assert.deepEqual(data.target.currentShot.timeline, args.shot.timeline);
  assert.deepEqual(data.target.humanDirections, first.input.target.humanDirections);
  assert.equal(Object.hasOwn(data.rejectedEvidence, 'sampleInspectionAttempts'), false);
  assert.deepEqual(first.input.rejectedEvidence.sampleInspectionAttempts, args.inspection.sampleInspectionAttempts);
  assert.deepEqual(data.rejectedEvidence.frameObservations.frames, args.inspection.frameObservations.frames);
  assert.deepEqual(data.rejectedEvidence.frameObservations.pairs, args.inspection.frameObservations.pairs);
  assert.equal(directorTakeDirectionRevisionCurrent(args, first), true); assert.deepEqual(args, before);
  for (const change of [a => a.inspection.approvedOpeningEvidence.sourceBinding.targetDigest = '9'.repeat(64),
    a => a.project.materials.artifacts.at(-1).inspection.openingStateGate.authority.currentAction += 'Different source.',
    a => a.project.idea = 'Exact new human timing.', a => a.shot.timeline.firstPicture.text += 'Different first instant.',
    a => a.project.story.storyboard.sourceRanges[0].sourceText += 'Different allocated source.']) {
    const changed = clone(args); change(changed); assert.equal(directorTakeDirectionRevisionCurrent(changed, first), false);
  }
});

test('large independent opening input archives do not expand writer language or erase actual source and observed pixels', async () => {
  const args = approvedOpeningFixture(), p = port(async () => ({ direction })), first = await p.service.revise(args), changed = clone(args);
  const full = changed.inspection.approvedOpeningEvidence, originalInspection = clone(full.intentReview.input.originalInspection);
  originalInspection.runtimeDiagnosticArchive = 'Exact old decoder and source input kept only for diagnostic currentness. 한글 🐾\n'.repeat(1000);
  bindDirectorOpeningProofFixture(changed.project, changed.shot, full, { inspection: originalInspection });
  const gate = changed.project.materials.artifacts.at(-1).inspection.openingStateGate;
  gate.intentReview = clone(full.intentReview); gate.acceptedOpeningEvidence = clone(full); changed.take.qualityReview = clone(changed.inspection);
  const q = port(async () => ({ direction })), second = await q.service.revise(changed);
  assert.notEqual(first.inputFingerprint, second.inputFingerprint);
  assert.equal(second.input.rejectedEvidence.approvedOpeningEvidence.intentReview.input.originalInspection.runtimeDiagnosticArchive, originalInspection.runtimeDiagnosticArchive);
  const decode = request => unpackDirectorNarrativePlanFacts(JSON.parse(request.messages[1].content));
  const a = decode(p.requests[0]), b = decode(q.requests[0]);
  assert.notEqual(a.target.approvedOpeningEvidence.intentReview.receiptDigest, b.target.approvedOpeningEvidence.intentReview.receiptDigest);
  delete a.target.approvedOpeningEvidence.intentReview.receiptDigest; delete b.target.approvedOpeningEvidence.intentReview.receiptDigest;
  assert.deepEqual(a.target, b.target); assert.deepEqual(a.rejectedEvidence, b.rejectedEvidence);
  assert.equal(JSON.stringify(b).includes('runtimeDiagnosticArchive'), false);
  assert.deepEqual(b.rejectedEvidence.frameObservations.frames, changed.inspection.frameObservations.frames);
  assert.deepEqual(b.rejectedEvidence.frameObservations.pairs, changed.inspection.frameObservations.pairs);
  assert.ok(second.preflight.totalTokens <= 8192); assert.equal(directorTakeDirectionRevisionCurrent(changed, second), true);
});

test('source-execution archives can grow without replaying their requests while every current cue decision and indexed blind fact remains exact', async () => {
  for (const kind of ['human', 'animal', 'empty']) {
    const args = fixture(kind), { frames, pairs } = args.inspection.frameObservations;
    const coverage = [{ cueIndex: 0, cueId: 'source_0_' + args.project.story.script.length,
      source: { index: 0, startOffset: 0, endOffset: args.project.story.script.length, text: args.project.story.script },
      visualRequired: true, modalitySpans: [{ startOffset: 0, endOffset: args.project.story.script.length, modality: 'visual' }],
      expectedVisualResult: args.project.story.script, observedVisualResult: 'The required current outcome remains unproved.',
      frameIndices: [0, 3, 5], pairIndices: [0, 2], verdict: 'uncertain', correction: 'Fulfill the exact current source outcome.',
      evidence: 'The indexed actual views retain their own complete visible facts.',
      frameEvidence: [0, 3, 5].map(index => ({ frameIndex: index, ...clone(frames[index]) })),
      pairEvidence: [0, 2].map(index => ({ pairIndex: index, ...clone(pairs[index]) })) }];
    Object.assign(args.inspection.boundaryInspection, { sourceCoverage: clone(coverage),
      verdicts: { sourceCoverage: { verdict: 'uncertain', evidence: coverage[0].observedVisualResult, correction: coverage[0].correction } },
      sourceExecution: { coverage: clone(coverage), batches: [{ input: { cues: clone(coverage), frames: clone(frames), pairs: clone(pairs) },
        raw: { cueExecutions: clone(coverage) }, attempts: [{ attempt: 1, raw: { cueExecutions: clone(coverage) } }] }] } });
    args.take.qualityReview = clone(args.inspection);
    const p = port(async () => ({ direction }), { context: 16384 }), first = await p.service.revise(args);
    const original = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[0].messages[1].content));
    const changed = clone(args), archival = 'An original rejected decoder request Ω 한글\n'.repeat(1800);
    changed.inspection.boundaryInspection.sourceExecution.batches[0].input.oldRequest = archival;
    changed.inspection.boundaryInspection.sourceExecution.batches[0].attempts.push({ attempt: 2, request: { messages: [archival], schema: { oldGrammar: archival } }, raw: { oldFormatError: archival } });
    changed.inspection.frameObservations.attempts[0].attempts.push({ attempt: 2, request: { messages: [archival] }, raw: { rejectedFormat: archival } });
    changed.inspection.sampleInspectionAttempts.push({ attempt: 2, raw: { rejectedFormat: archival }, error: { message: archival } });
    changed.take.qualityReview = clone(changed.inspection);
    const q = port(async () => ({ direction }), { context: 16384 }), second = await q.service.revise(changed);
    const projected = unpackDirectorNarrativePlanFacts(JSON.parse(q.requests[0].messages[1].content));
    assert.deepEqual(projected, original, 'Only the immutable receipt grows; the repair language reads the unchanged current evidence once.');
    assert.notEqual(first.inputFingerprint, second.inputFingerprint);
    assert.deepEqual(second.input.rejectedEvidence, changed.inspection);
    assert.equal(directorTakeDirectionRevisionCurrent(changed, first), false);
    assert.equal(directorTakeDirectionRevisionCurrent(changed, second), true);
    assert.deepEqual(projected.rejectedEvidence.frameObservations.frames, frames);
    assert.deepEqual(projected.rejectedEvidence.frameObservations.pairs, pairs);
    const row = projected.rejectedEvidence.boundaryInspection.sourceCoverage[0], expected = clone(coverage[0]);
    delete expected.frameEvidence; delete expected.pairEvidence;
    assert.deepEqual(row, expected, 'Complete literal cue, offsets, verdict, correction and evidence indices are retained without copying the same frames again.');
    assert.deepEqual(projected.rejectedEvidence.boundaryInspection.verdicts, changed.inspection.boundaryInspection.verdicts);
    assert.equal(Object.hasOwn(projected.rejectedEvidence.boundaryInspection, 'sourceExecution'), false);
    assert.deepEqual(projected.target.sourcePassage, args.project.story.storyboard.sourceRanges[0]);
    assert.deepEqual(projected.target.humanDirections, first.input.target.humanDirections);
    assert.equal(projected.nativeBase.prompt, args.baseSettings.prompt);
    assert.deepEqual(directorTakeDirectionRevisionPreflight(second.input, second.model), second.preflight, 'The exact immutable native-size preflight requires no model call.');
    assert.ok(second.preflight.totalTokens < 16384);
  }
});

test('a nonidentical copied cue observation is preserved whole instead of silently replaced by an index', async () => {
  const args = fixture(), frame = clone(args.inspection.frameObservations.frames[0]);
  frame.facts += ' Additional independent visible fact Ω.';
  args.inspection.boundaryInspection.sourceCoverage = [{ cueIndex: 0, source: { text: args.project.story.script, startOffset: 0, endOffset: args.project.story.script.length },
    frameIndices: [0], pairIndices: [], verdict: 'failed', correction: 'Fulfill the unchanged current action.',
    frameEvidence: [{ frameIndex: 0, ...frame }], pairEvidence: [] }];
  const p = port(async () => ({ direction })), r = await p.service.revise(args);
  const data = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[0].messages[1].content));
  assert.deepEqual(data.rejectedEvidence.boundaryInspection.sourceCoverage[0].frameEvidence, args.inspection.boundaryInspection.sourceCoverage[0].frameEvidence);
  assert.deepEqual(r.input.rejectedEvidence, args.inspection);
});

test('repair reads one exact typed frame representation while the full source and rejected receipt stay current', async () => {
  const args = fixture();
  args.project.idea = '원문 조명과 창문을 유지해 Ω';
  args.project.comments = [{ shotId: args.shot.id, text: 'Keep the exact source endpoint.' }];
  for (const frame of args.inspection.frameObservations.frames) {
    frame.observedFacts = { scene: 'The actual room has soft dusk light Ω.', subjects: 'The person holds the note.',
      relations: 'The person remains beside the same table.' };
    frame.facts = ['scene', 'subjects', 'relations'].map(key => frame.observedFacts[key]).join(' ');
  }
  args.take.qualityReview = clone(args.inspection);
  const before = clone(args), p = port(async () => ({ direction }), { context: 16384 });
  const receipt = await p.service.revise(args), data = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[0].messages[1].content));
  assert.match(p.requests[0].messages[0].content, /observedFacts \(scene, subjects, relations\), any distinct facts/);
  for (const [index, frame] of data.rejectedEvidence.frameObservations.frames.entries()) {
    const expected = clone(before.inspection.frameObservations.frames[index]); delete expected.facts;
    assert.deepEqual(frame, expected, 'Only the exact joined duplicate is omitted; labels, times, typed facts and uncertainties remain.');
  }
  assert.deepEqual(data.rejectedEvidence.frameObservations.pairs, before.inspection.frameObservations.pairs);
  assert.deepEqual(data.rejectedEvidence.issues, before.inspection.issues);
  assert.deepEqual(data.rejectedEvidence.sampleInspection, before.inspection.sampleInspection);
  assert.deepEqual(data.target.sourcePassage, before.project.story.storyboard.sourceRanges[0]);
  assert.equal(data.target.humanDirections.idea, before.project.idea);
  assert.deepEqual(data.target.humanDirections.comments, before.project.comments);
  assert.deepEqual(data.nativeBase, { prompt: before.baseSettings.prompt, settings: before.baseSettings });
  assert.deepEqual(data.rejectedGeneration.settings, before.take.settings);
  assert.deepEqual(receipt.input.rejectedEvidence, before.inspection);
  assert.deepEqual(args, before); assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true);
  const changed = clone(args); changed.inspection.frameObservations.frames[0].facts += ' A new independent observation.';
  assert.equal(directorTakeDirectionRevisionCurrent(changed, receipt), false, 'Full joined text remains part of the immutable fingerprint.');
});

test('repair retains distinct, partially typed and differently spaced frame text without reinterpretation', async () => {
  const args = fixture();
  for (const frame of args.inspection.frameObservations.frames) {
    frame.observedFacts = { scene: 'Observed room.', subjects: 'Observed person.', relations: 'Observed table contact.' };
    frame.facts = ['scene', 'subjects', 'relations'].map(key => frame.observedFacts[key]).join(' ');
  }
  args.inspection.frameObservations.frames[0].facts += ' The actual note has fallen.';
  delete args.inspection.frameObservations.frames[1].observedFacts.relations;
  args.inspection.frameObservations.frames[2].facts = args.inspection.frameObservations.frames[2].facts.replace(' ', '  ');
  delete args.inspection.frameObservations.frames[3].observedFacts;
  args.take.qualityReview = clone(args.inspection);
  const before = clone(args), p = port(async () => ({ direction })), receipt = await p.service.revise(args);
  const data = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[0].messages[1].content));
  for (const index of [0, 1, 2, 3]) assert.deepEqual(data.rejectedEvidence.frameObservations.frames[index], before.inspection.frameObservations.frames[index]);
  for (const index of [4, 5]) {
    const expected = clone(before.inspection.frameObservations.frames[index]); delete expected.facts;
    assert.deepEqual(data.rejectedEvidence.frameObservations.frames[index], expected);
  }
  assert.deepEqual(receipt.input.rejectedEvidence, before.inspection);
  assert.deepEqual(args, before); assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true);
});

test('one malformed output receives a fresh bounded format retry, without forwarding validator language as scene instructions', async () => {
  const args = fixture(), raw = { direction: 'X'.repeat(1201), approved: true }, p = port(async (_, n) => n === 1 ? raw : { direction });
  const r = await p.service.revise(args), first = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[0].messages[1].content));
  const second = unpackDirectorNarrativePlanFacts(JSON.parse(p.requests[1].messages[1].content));
  assert.equal(p.requests.length, 2); assert.deepEqual(r.attempts[0].rawOutput, raw); assert.equal(r.attempts[0].status, 'rejected');
  assert.match(second.correction, /fresh complete direction JSON/); delete second.correction; assert.deepEqual(first, second);
  assert.equal(r.attempts[1].status, 'accepted'); assert.equal(args.inspection.passed, false);
});

test('two malformed answers stop with raw diagnostics and no hidden truncation or field repair', async () => {
  const p = port(async () => ({ direction: 'First line\nSecond line' }));
  await assert.rejects(p.service.revise(fixture()), e => {
    assert.equal(e.code, 'director_take_direction_output_invalid'); assert.equal(e.takeDirectionRevision.status, 'failed');
    assert.equal(e.takeDirectionRevision.attempts.length, 2); assert.ok(e.takeDirectionRevision.attempts.every(a => a.rawOutput.direction === 'First line\nSecond line')); return true;
  }); assert.equal(p.requests.length, 2); assert.equal(directorTakeDirectionRevisionSchema.properties.direction.maxLength, 1200);
});

test('currentness binds source, timing, native base, exact rejected raw evidence, media, references, model and receipt', async () => {
  const args = fixture(), p = port(async () => ({ direction })), r = await p.service.revise(args);
  for (const change of [a => a.project.story.script += 'Changed source.', a => a.project.idea = 'New human instruction.',
    a => a.shot.timeline.windows[0].range[1] = 3, a => a.baseSettings.prompt += 'Changed native direction.', a => a.baseSettings.seed++,
    a => a.take.sourceRevision = '9'.repeat(64), a => a.inspection.sampleInspectionAttempts[0].raw.verdicts.end_state.evidence += 'Changed raw fact.',
    a => a.inspection.frameObservations.frames[3].facts += 'Changed observed fact.', a => a.take.trimEnd = 9,
    a => a.project.materials.artifacts[0].sourceId = 'other-place', a => a.project.ai.reviewModelId = 'writer']) {
    const changed = clone(args); change(changed); assert.equal(directorTakeDirectionRevisionCurrent(changed, r), false);
  }
  for (const change of [x => x.direction += 'Tampered.', x => x.input.target.currentShot.action = 'Changed source.', x => x.rawOutput.direction = 'Tampered.',
    x => x.model.id = 'writer', x => x.semanticApproval = true, x => x.pixelApproval = true]) {
    const changed = clone(r); change(changed); assert.equal(directorTakeDirectionRevisionCurrent(args, changed), false);
  }
});

test('authority or model catalog changes during inference reject the returned raw answer', async () => {
  for (const type of ['source', 'model']) {
    const args = fixture(), p = port(async () => { if (type === 'source') args.project.idea = 'Changed source intent.'; else p.models[1].sha256 = '8'.repeat(64); return { direction }; });
    await assert.rejects(p.service.revise(args), e => {
      assert.equal(e.code, type === 'source' ? 'director_take_direction_authority_stale' : 'director_take_direction_model_stale');
      assert.deepEqual(e.takeDirectionRevision.attempts[0].rawOutput, { direction }); assert.equal(e.takeDirectionRevision.attempts.length, 1); return true;
    });
  }
});

test('selected reviewer unavailable, uninstalled or Comfy is never replaced; absent reviewer uses only selected writer', async () => {
  for (const models of [[], [{ id: 'reviewer', installed: false }], [{ id: 'reviewer', installed: true, provider: 'comfy' }]]) {
    const p = port(async () => assert.fail('An unavailable selected model must not infer'), { modelState: async () => ({ ready: true, models }) });
    await assert.rejects(p.service.revise(fixture()), { code: 'director_take_direction_model_unavailable' }); assert.equal(p.requests.length, 0);
  }
  const args = fixture(); delete args.project.ai.reviewModelId; const p = port(async () => ({ direction })); await p.service.revise(args); assert.equal(p.requests[0].modelId, 'writer');
});

test('full oversized authored source or actual verdict fails honest preflight before inference with immutable tails retained', async () => {
  for (const field of ['source', 'diagnostic']) {
    const args = fixture(), tail = 'Exact complete tail Ω';
    const complete = Array.from({ length: 1600 }, (_, index) => `完整的人类原文${index} unique record ${index}\n`).join('') + tail;
    if (field === 'source') args.project.script = complete;
    else args.inspection.sampleInspection.verdicts.end_state.evidence = complete;
    const before = clone(args), p = port(async () => assert.fail('Over-budget input must never infer'), { context: 16384 });
    await assert.rejects(p.service.revise(args), e => {
      assert.equal(e.code, 'director_take_direction_context_too_large'); assert.equal(e.contextTokens, 16384); assert.ok(e.totalTokens > 16384); assert.equal(e.outputTokens, 640);
      const value = field === 'source' ? e.takeDirectionRevision.input.target.humanDirections.script : e.takeDirectionRevision.input.rejectedEvidence.sampleInspection.verdicts.end_state.evidence;
      assert.ok(value.endsWith(tail)); assert.equal(e.takeDirectionRevision.attempts.length, 0); return true;
    }); assert.equal(p.requests.length, 0); assert.deepEqual(args, before);
  }
});

const tokenEstimate = text => {
  let ascii = 0, unicode = 0;
  for (const character of String(text)) character.codePointAt(0) < 128 ? ascii++
    : unicode += Math.max(2, Math.ceil(Buffer.byteLength(character) / 2));
  return Math.ceil(ascii / 3 + unicode);
};
const largeRejectedFindingRecords = () => Array.from({ length: 120 }, (_, index) => ({
  completeOriginalEvidenceReference: `actual-finding-${index}`,
  completeExpectedCurrentShotFinding: `Specific source-supported finding ${index}. The actual observed scene has the same fixed landmarks and unfinished required relation. The complete current action must preserve its established opening and required resulting state. Exact independent finding ${index}.`,
  completeActualEvidenceCorrection: `Current correction ${index}. The actual observed scene has the same fixed landmarks and unfinished required relation. The complete current action must preserve its established opening and required resulting state. Exact corrective result ${index}.`,
}));

test('overflow writer chooses the smallest complete exact wire candidate while every rejected finding and currentness stays bound', async () => {
  const args = fixture(), records = largeRejectedFindingRecords();
  args.inspection.sampleInspection.completeRejectedFindings = records;
  const before = clone(args), p = port(async () => ({ direction }), { context: 16384 });
  const receipt = await p.service.revise(args), request = p.requests[0], wire = JSON.parse(request.messages[1].content);
  const complete = unpackDirectorNarrativePlanFacts(wire);
  const baseSystem = request.messages[0].content.replace(' Decode factRows by pairing its columns with every ordered row value to restore complete objects.', '');
  const candidates = [{}, { shareExactSegments: true, minimumStringLength: 24 }, { shareRecordRows: true },
    { shareExactSegments: true, minimumStringLength: 24, shareRecordRows: true }].map(options => {
    const packed = packDirectorNarrativePlanFacts(complete, options), content = JSON.stringify(packed);
    assert.deepEqual(unpackDirectorNarrativePlanFacts(JSON.parse(content)), complete);
    const system = baseSystem + (content.includes('"factRows":') ? ' Decode factRows by pairing its columns with every ordered row value to restore complete objects.' : '');
    return tokenEstimate(system) + tokenEstimate(content) + 32 + tokenEstimate(JSON.stringify(request.schema)) + request.maxTokens + 256;
  });
  assert.ok(candidates[0] > 16384, 'The established unmodified packet really exceeds the selected context.');
  assert.equal(receipt.attempts[0].budget.totalTokens, Math.min(...candidates));
  assert.ok(receipt.preflight.totalTokens <= 16384); assert.equal(receipt.preflight.contextTokens, 16384);
  assert.deepEqual(complete.rejectedEvidence.sampleInspection.completeRejectedFindings, records);
  assert.deepEqual(complete.rejectedEvidence.issues, before.inspection.issues);
  assert.deepEqual(complete.target.humanDirections, receipt.input.target.humanDirections);
  assert.deepEqual(receipt.input.rejectedEvidence, before.inspection);
  assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
  assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true); assert.deepEqual(args, before);
  const changed = clone(args); changed.inspection.sampleInspection.completeRejectedFindings.at(-1).completeActualEvidenceCorrection += ' Different actual finding.';
  assert.equal(directorTakeDirectionRevisionCurrent(changed, receipt), false);
});

test('literal codec-shaped evidence keeps an overflowing complete request rejected instead of reinterpreting or removing it', async () => {
  const args = fixture(); args.inspection.sampleInspection.completeRejectedFindings = largeRejectedFindingRecords();
  args.inspection.sampleInspection.literalCodecValue = { factRows: { columns: ['authored'], rows: [['literal source']] } };
  const before = clone(args), p = port(async () => assert.fail('A literal collision cannot gain a packed approval.'), { context: 32768 });
  await assert.rejects(p.service.revise(args), error => {
    assert.equal(error.code, 'director_take_direction_context_too_large'); assert.equal(error.contextTokens, 16384);
    assert.ok(error.totalTokens > 16384); assert.equal(error.takeDirectionRevision.attempts.length, 0);
    assert.deepEqual(error.takeDirectionRevision.input.rejectedEvidence, before.inspection); return true;
  });
  assert.equal(p.requests.length, 0); assert.deepEqual(args, before);
});

test('an admitted small writer packet retains the established exact codec shape and system instructions', async () => {
  const args = fixture(), before = clone(args), p = port(async () => ({ direction }), { context: 16384 });
  const receipt = await p.service.revise(args), request = p.requests[0], wire = JSON.parse(request.messages[1].content);
  assert.deepEqual(wire, packDirectorNarrativePlanFacts(unpackDirectorNarrativePlanFacts(wire)));
  assert.doesNotMatch(request.messages[0].content, /Decode factRows/);
  assert.equal(directorTakeDirectionRevisionCurrent(args, receipt), true); assert.deepEqual(args, before);
});

test('cancellation before and after runtime never accepts direction and retains returned raw evidence', async () => {
  const canceled = new AbortController(); canceled.abort(); const p = port(async () => assert.fail('Canceled input must not infer'));
  await assert.rejects(p.service.revise({ ...fixture(), signal: canceled.signal }), e => e.name === 'AbortError' && e.takeDirectionRevision.status === 'canceled');
  const controller = new AbortController(), q = port(async () => { controller.abort(); return { direction }; });
  await assert.rejects(q.service.revise({ ...fixture(), signal: controller.signal }), e => {
    assert.equal(e.name, 'AbortError'); assert.equal(e.takeDirectionRevision.status, 'canceled'); assert.deepEqual(e.takeDirectionRevision.attempts[0].rawOutput, { direction }); return true;
  }); assert.equal(q.requests.length, 1);
});

test('only a complete rejected pixel record with exact displayed trim and preceding media can be revised', async () => {
  for (const change of [a => a.take.status = 'failed', a => a.inspection.passed = true, a => a.inspection.frameObservations.frames.pop(),
    a => a.inspection.frameObservations.pairs.pop(), a => a.inspection.sourceHashes.takeRevision = 'unknown', a => a.take.trimEnd = 8,
    a => a.inspection.frameObservations.frames[2].time = -1, a => a.inspection.previousEndpointTime = 4]) {
    const args = fixture(); change(args); const p = port(async () => assert.fail('Invalid provenance must never infer')); await assert.rejects(p.service.revise(args)); assert.equal(p.requests.length, 0);
  }
  const args = fixture('human', { previous: true }); args.previousTake.sourceRevision = '7'.repeat(64);
  const p = port(async () => assert.fail('Mismatched preceding END must not infer')); await assert.rejects(p.service.revise(args), { code: 'director_take_direction_previous_invalid' });
});
