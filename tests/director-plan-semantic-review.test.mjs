import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { directorPlanSemanticReviewFingerprint, directorPlanSemanticReviewScopes, directorPlanSemanticReviewMessages,
  directorPlanSemanticReviewSchema, normalizeDirectorPlanSemanticReview, directorPlanSemanticReviewCheckpointScope,
  directorPlanSemanticReviewCheckpointMessages, directorPlanSemanticReviewCheckpointFingerprint,
  directorPlanSemanticReviewCheckpointCurrent, directorPlanSemanticReviewGlobalScope,
  unpackDirectorPlanSemanticReviewFacts, directorPlanSemanticRepairFinding, directorPlanSemanticExactFactTransport,
  directorPlanStoryCoverageScope, directorPlanStoryCoverageMessages, directorPlanStoryCoverageSchema,
  normalizeDirectorPlanStoryCoverage, directorPlanStoryCoverageCurrent } from '../backend/director-plan-semantic-review.mjs';
import { directorBuildProductionSource } from '../backend/director-production-source.mjs';
import { normalizeDirectorShotSchedule, normalizeDirectorShotTimeline, directorShotScheduleScope } from '../backend/director-shot-timeline.mjs';
import { directorTimelineScheduleFixture } from './helpers/director-timeline-fixture.mjs';
import { directorNarrativeSourceCues } from '../backend/director-narrative-source.mjs';
import { directorContinuityStateText, directorContinuityStateDigest, directorPromptProvenance, directorStructuredShotPrompt, directorTimedDirectionReview,
  directorTimelineProvenance } from '../backend/director-shot-contract.mjs';
import { directorGeneratedStoryInputAuthorityDigest, directorGeneratedStoryScriptDigest } from '../backend/director-story.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const copy = value => structuredClone(value);
const reviewer = { id: 'writer', provider: 'llama', context: 16384, modelPath: 'writer.gguf' };
const unpack = unpackDirectorPlanSemanticReviewFacts;
test('optional exact repair transport preserves repeated complete records, raw negatives, Unicode and marker literals', () => {
  const repeated = { source: 'Full original words Ω\n' + 'complete exact source passage '.repeat(20),
    intervals: [0, 2, 5, 8, 10], state: { exists: true, ownerId: '', visibility: 'visible', falseFlag: false, optional: null } };
  const input = { completeSource: repeated, current: copy(repeated), rejected: { passed: false, semanticApproval: false,
    pixelApproval: false, windows: [copy(repeated), copy(repeated)], unknownFields: { text: '@T:0: is authored, not a transport marker.', literalEmpty: '' } },
  correction: { original: copy(repeated), rejectedDirection: 'Different complete words must remain distinct Ω.' } };
  const before = copy(input), candidate = directorPlanSemanticExactFactTransport(input);
  assert.ok(candidate); assert.ok(candidate.payload.sharedFacts);
  assert.deepEqual(unpack(candidate.payload), input);
  assert.match(candidate.instruction, /recursively resolve factRef from that table/);
  assert.equal(unpack(candidate.payload).rejected.passed, false);
  assert.deepEqual(input, before);
});

test('optional exact repair transport declines lossy codec-control collisions and preserves safe literals without editing input', () => {
  for (const control of [
    { factRef: 'authored-unknown-pointer' },
    { sharedFacts: { authored: 'This dictionary is ordinary source data.' } },
    { sourceRef: 'productionScript', startOffset: 0, endOffset: 10 },
  ]) {
    const input = { source: 'Complete authored source.', rejected: { passed: false, userMetadata: control },
      duplicate: copy(control), complete: ['Ω', false, null] };
    const before = copy(input);
    assert.equal(directorPlanSemanticExactFactTransport(input), undefined);
    assert.deepEqual(input, before);
  }
  for (const control of [{ factRef: 0 }, { transportText: { encoding: 'ordinary-authored-metadata', values: ['Ω'] } },
    { transportFacts: { encoding: 'ordinary-authored-metadata' } }]) {
    const input = { source: 'Complete source Ω.', rejected: { passed: false, userMetadata: control }, duplicate: copy(control) };
    const before = copy(input), candidate = directorPlanSemanticExactFactTransport(input);
    if (candidate) assert.deepEqual(unpack(candidate.payload), input, 'a literal is usable only if it remains exact, never interpreted as an alias');
    assert.deepEqual(input, before);
  }
  const ordinary = { source: 'Small complete input.', rejected: { passed: false, count: 0 } };
  const candidate = directorPlanSemanticExactFactTransport(ordinary);
  assert.deepEqual(candidate.payload, ordinary); assert.deepEqual(unpack(candidate.payload), ordinary);
  assert.ok(JSON.stringify(candidate.payload).length + candidate.instruction.length > JSON.stringify(ordinary).length,
    'the caller must measure and decline a larger optional representation');
});
const data = scope => unpack(JSON.parse(scope.messages[1].content));
// Existing negative mocks keep their independently chosen verdict/diagnosis.
// They now declare which exact scope facts that diagnosis compared. New v22
// contract tests below supply explicit selectors and test malformed output.
function mockComparison(scope) {
  const sources = scope.objectEvidenceBinding.sourcePaths;
  const source = Object.keys(sources).find(ref => sources[ref] === '/currentShotFocus/allocatedSource/sourceText')
    || Object.keys(sources).find(ref => sources[ref] === '/currentShotFocus/sourceEvent/description');
  return { sourceRefs: source ? [source] : [], timedFactRefs: Object.keys(scope.timedEvidenceBinding.facts),
    requirementMeaning: 'Preserve this allocated event and its exact incoming boundary.',
    comparison: 'This explicit negative mock compares the selected literal event with every supplied current timed START, performed action, END and camera fact.' };
}
function bindMockComparison(scope, value) {
  return !['shot-detail', 'shot-checkpoint'].includes(scope.kind) || !Array.isArray(value?.issues) ? value : {
    ...copy(value), issues: value.issues.map(issue => ({ ...copy(issue),
      ...(issue.comparisonEvidence ? {} : { comparisonEvidence: mockComparison(scope) }) })) };
}
function diagnosisFields(value) {
  if (Array.isArray(value?.issues)) return { ...value, issues: value.issues.map(diagnosisFields) };
  const { comparisonEvidence, ...remaining } = value;
  return remaining;
}
const atPointer = (value, path) => path.slice(1).split('/').reduce((item, part) =>
  item[part.replaceAll('~1', '/').replaceAll('~0', '~')], value);
function timedAlias(scope, role, windowIndex = 0) {
  const alias = Object.keys(scope.timedEvidenceBinding.facts).find(ref => {
    const fact = scope.timedEvidenceBinding.facts[ref]; return fact.role === role && fact.windowIndex === windowIndex;
  });
  assert.ok(alias, 'Select an exact app-owned fact role in the requested window.'); return alias;
}
function tracedFinding(scope, overrides = {}) {
  return { passed: false, summary: 'This independent mock reports a current temporal inconsistency.', issues: [{
    shotIds: scope.coverage.focusShotIds, comparisonEvidence: {
      sourceRefs: [evidenceAlias(scope, '/currentShotFocus/allocatedSource/sourceText')],
      timedFactRefs: ['START', 'performed', 'END', 'camera'].map(role => timedAlias(scope, role)),
      requirementMeaning: 'The allocated action must be performed from START and its result retained in END.',
      comparison: 'Compare the selected exact START, performed action, END and camera at this window interval.',
    }, objectEvidence: [], reason: 'The critic reports a mismatch between its required result and this window.',
    repairDirection: 'Repair only the current directed realization while preserving source and incoming facts.',
    origin: 'shot_plan', ...overrides,
  }] };
}
function assertLiteral(value) {
  if (Array.isArray(value)) return value.forEach(assertLiteral);
  if (value && typeof value === 'object') {
    assert.equal(Object.hasOwn(value, 'factRef'), false, 'Current and adjacent evidence must be directly readable, without alias lookup.');
    assert.equal(Object.hasOwn(value, 'sourceRef'), false, 'Current and adjacent evidence must not require production substring lookup.');
    Object.values(value).forEach(assertLiteral);
  }
}

// A complete, causally ordered transport fixture. Only the independently
// supplied reviewer result judges meaning; mocks do not prove native quality.
function fixture(count = 6) {
  const basicActions = ['The courier waits at the entrance carrying the sealed letter.',
    'The courier walks along the clear path to the table.', 'The courier places the letter on the table.',
    'The courier turns toward the entrance.', 'The courier walks back to the entrance.', 'The courier opens the door and waits.'];
  const start = { position: 'at the entrance', facing: 'toward the table', travel: 'stationary', pose: 'holding the letter in the right hand' };
  const basicEnds = [start, { ...start, position: 'beside the table' }, { ...start, position: 'beside the table', pose: 'empty hands lowered' },
    { ...start, position: 'beside the table', facing: 'toward the entrance', pose: 'empty hands lowered' },
    { ...start, facing: 'toward the entrance', pose: 'empty hands lowered' },
    { ...start, facing: 'toward the open doorway', pose: 'right hand on the door handle' }];
  const actions = count > 6 ? [...basicActions.slice(0, 5), ...Array.from({ length: count - 6 }, (_, index) => `The courier waits at the entrance, listening to quiet pause ${index + 1}.`), basicActions[5]] : basicActions;
  const ends = count > 6 ? [...basicEnds.slice(0, 5), ...Array.from({ length: count - 6 }, () => basicEnds[4]), basicEnds[5]] : basicEnds;
  const initialLetter = { exists: true, ownerId: 'courier', location: 'in the courier right hand', visibility: 'visible' };
  const story = { id: 'story', title: 'The delivery', synopsis: 'A courier delivers a letter and opens the door.',
    script: actions.slice(0, count).join('\n\n'), bible: 'One gray-coated courier, one letter, one room. The table is right of the entrance.',
    endingPrompt: actions[count - 1], characters: [{ id: 'courier', name: 'Courier', appearance: 'A young adult wearing a gray coat.', referenceIds: [] }],
    locations: [{ id: 'room', name: 'Room', description: 'The table is right of the entrance with a clear path between them.', referenceIds: [] }],
    beats: actions.slice(0, count).map((action, index) => ({ id: 'beat-' + index, title: 'Event ' + index, description: action,
      cause: index ? actions[index - 1] : 'The courier carries a sealed letter.', result: action, characterIds: ['courier'], locationId: 'room', groupId: 'set', referenceIds: [] })),
    continuity: { objective: 'Deliver the letter.', groups: [{ id: 'set', locationId: 'room', layout: 'An entrance on the left and table on the right.',
      axis: 'Entrance to table.', cameraSide: 'Near wall.', props: [{ id: 'letter', description: 'One sealed white letter.', initialState: initialLetter }] }] },
    storyboard: { sourceRanges: [] } };
  const project = { idea: '', script: '', style: 'Quiet realistic film.', language: 'English', spokenLanguage: 'English', targetSeconds: count * 10,
    references: [], referenceAnalysis: [], comments: [], videoSettings: { generateAudio: true }, story };
  const shots = [], transport = []; let current = { actors: [{ id: 'courier', ...start }], props: [{ id: 'letter', ...initialLetter }] }, offset = 0;
  for (let index = 0; index < count; index++) {
    const action = actions[index], sourceCues = directorNarrativeSourceCues({ version: 1, source: 'current-screenplay-passage', actionOwned: true, actionText: action });
    const letter = index < 2 ? initialLetter : { ...initialLetter, ownerId: '', location: 'on the table' };
    const raw = { connection: index ? 'continue' : 'cut', dialogueWindows: {},
      sourceWindows: Object.fromEntries(sourceCues.map(cue => [cue.index, 0])),
      ...(!index ? { openingPlacements: { courier: { presence: 'in-scene', ...start } } } : {}),
      windows: Array.from({ length: 4 }, (_, window) => ({ actors: { courier: { performance: 'Completes the current action and holds its resulting pose.', placementChanges: { presence: 'in-scene', ...ends[index] } } },
        propChanges: window ? {} : { letter }, camera: { shotSize: 'medium', angle: 'eye-level', movement: 'static', focusEntityId: 'courier',
          framedActorIds: ['courier'], endPicture: 'scene', viewInstruction: 'Show the current action from the near wall.' },
        sound: { ambience: 'Quiet room tone.', effects: '', music: '' } })) };
    const input = { duration: 10, characterIds: ['courier'], locationId: 'room',
      inheritedStart: Boolean(index), startingState: current, sourceAction: action, sourcePassage: action, sourceCues, dialogue: [] };
    const directed = normalizeDirectorShotTimeline(raw, input); transport.push({ raw: copy(raw), input: copy(input) });
    const shot = { id: 'shot-' + index, beatId: 'beat-' + index, scene: index + 1, title: 'Shot ' + index, duration: 10,
      characterIds: ['courier'], locationId: 'room', referenceIds: [], action, dialogue: [], connection: directed.connection,
      camera: directed.camera, sound: directed.sound, timeline: directed.timeline,
      continuity: { groupId: 'set', ...directed.continuity, transitionReason: index ? 'Continue from the preceding action.' : '' } };
    shot.startState = directorContinuityStateText(shot.continuity.start); shot.endState = directorContinuityStateText(shot.continuity.end);
    shot.continuity.stateDigest = directorContinuityStateDigest(shot);
    shot.timelineProvenance = directorTimelineProvenance(shot);
    shot.prompt = directorStructuredShotPrompt(shot, story, { audioEnabled: true }); shot.promptProvenance = directorPromptProvenance(action, shot.prompt);
    shots.push(shot); current = copy(directed.continuity.end);
    story.storyboard.sourceRanges.push({ shotId: shot.id, eventId: shot.beatId, startOffset: offset, endOffset: offset + action.length, sourceText: action,
      mode: 'temporal-source-coverage', startFraction: index / count, endFraction: (index + 1) / count });
    offset += action.length + 2;
  }
  const plan = { storyId: story.id, title: story.title, script: story.script, bible: story.bible, endingPrompt: story.endingPrompt, shots };
  project.plan = plan;
  return { project, plan, transport };
}

test('a complete 60-second plan separates global story and endpoint review from every exact four-window shot review in 16K', () => {
  const { project, plan } = fixture(), scopes = directorPlanSemanticReviewScopes(project, plan);
  assert.equal(scopes.length, 7); const scope = scopes[0], input = data(scope);
  assert.equal(scope.kind, 'story-overview'); assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
  assert.equal(input.confirmedStory.script, project.story.script); assert.equal(input.plan.shots.length, 6);
  assert.deepEqual(scope.coverage.detailedShotIds, []); assert.equal(scope.coverage.allWindowDetails, false);
  assert.equal(scope.coverage.boundaryPairs.length, 5);
  input.plan.shots.forEach((shot, index) => {
    const original = plan.shots[index]; assert.equal(shot.action, original.action); assert.equal(shot.allocatedSource.sourceText, original.action);
    assert.deepEqual(shot.continuity.start, original.continuity.start); assert.deepEqual(shot.continuity.end, original.continuity.end);
    assert.equal(shot.timedDirection, undefined, 'Global review retains the complete action and results without competing intermediate windows.');
    assert.equal(shot.authoredPrompt, undefined, 'Receipt-verified rendered prompt must not duplicate complete typed direction.');
  });
  for (const [index, focused] of scopes.slice(1).entries()) {
    const detail = data(focused);
    assert.equal(focused.kind, 'shot-detail'); assert.equal(focused.coverage.purpose, 'focused-source-and-state');
    assert.deepEqual(focused.coverage.focusShotIds, [plan.shots[index].id]);
    assert.equal(detail.currentShotFocus.shotId, plan.shots[index].id); assert.equal(detail.currentShotFocus.position, index + 1);
    assert.deepEqual(detail.currentShotFocus.filmTimeSeconds, { start: index * 10, end: (index + 1) * 10 });
    assert.equal(detail.currentShotFocus.allocatedSource.sourceText, plan.shots[index].action);
    assert.equal(detail.currentShotFocus.allocatedSource.mode, 'temporal-source-coverage');
    assert.equal(detail.currentShotFocus.allocatedSource.startFraction, index / plan.shots.length);
    assert.equal(detail.currentShotFocus.allocatedSource.endFraction, (index + 1) / plan.shots.length);
    assert.deepEqual(focused.coverage.boundaryPairs, index ? [[plan.shots[index - 1].id, plan.shots[index].id]] : []);
    assert.equal(detail.adjacentPhysicalEndpoints.previousEnd?.id ?? null, index ? plan.shots[index - 1].id : null);
    assert.equal(detail.adjacentPhysicalEndpoints.nextStart, undefined, 'The following focus owns the next boundary, without a duplicate review here.');
    assert.equal(detail.completeShotDirections.length, 1); assert.equal(detail.completeShotDirections[0].timedDirection.segments.length, 4);
    const raw = JSON.parse(focused.messages[1].content), names = Object.keys(raw);
    assert.ok(names.indexOf('currentShotFocus') < names.indexOf('sourceConstraints'));
    assert.ok(names.indexOf('completeShotDirections') < names.indexOf('sourceConstraints'));
    assert.equal(detail.confirmedStory, undefined); assert.equal(detail.plan, undefined);
    assert.equal(focused.coverage.completeStory, false);
    for (const key of ['currentShotFocus', 'completeShotDirections', 'adjacentPhysicalEndpoints']) assertLiteral(raw[key]);
    let preceding = plan.shots[index].timeline.opening;
    detail.completeShotDirections[0].timedDirection.segments.forEach((window, position) => {
      const original = plan.shots[index].timeline.segments[position];
      assert.deepEqual(window.START, preceding);
      for (const [id, actor] of Object.entries(original.actors)) {
        assert.equal(window.performed[id].action, actor.action); assert.deepEqual(window.END.actors[id], actor.endState);
      }
      assert.deepEqual(window.END.props, preceding.props.map(prop => ({ ...prop, ...(original.propChanges[prop.id] || {}) })));
      preceding = window.END;
    });
  }
});

test('a normal 29-second three-shot plan with multiple references and props fits an 8K model without clipping or raising its context', () => {
  const { project, plan } = fixture(3); project.targetSeconds = 29;
  project.references = [{ id: 'one', label: 'Courier', role: 'character', sourceId: 'img1', description: '' }, { id: 'two', label: 'Room', role: 'location', sourceId: 'img2', description: '' }];
  project.referenceAnalysis = project.references.map(item => ({ referenceId: item.id, description: 'A gray-coated courier in a room.', subjects: ['A courier'], setting: 'A room.', style: 'Natural light.', uncertainties: [] }));
  const scopes = directorPlanSemanticReviewScopes(project, plan, { contextTokens: 8192 });
  assert.equal(scopes.length, 4); assert.equal(scopes.filter(scope => scope.coverage.purpose === 'focused-source-and-state').length, 3);
  assert.ok(scopes.every(scope => scope.contextTokens === 8192 && scope.estimatedInputTokens <= scope.inputTokenBudget));
  assert.ok(scopes.some(scope => scope.coverage.detailedShotIds.includes('shot-2')));
  assert.equal(data(scopes[0]).confirmedStory.script, project.story.script);
});

test('source-compiled first-instant prose and short repeated provenance facts survive lossless packing with literal focused states', () => {
  const { project, plan } = fixture(3), original = copy({ project, plan });
  const range = project.story.storyboard.sourceRanges[0];
  const still = { version: 1, text: 'In amber evening light, the courier stands at the entrance with the sealed letter in the right hand, ready to begin the delivery.' };
  project.story.storyboard.initialStaging = { version: 2, scriptDigest: directorGeneratedStoryScriptDigest(project.story.script),
    sets: [{ groupId: 'set', locationId: 'room', openingSourceRange: copy(range), openingStill: still,
      actors: { courier: { presenceTiming: 'opening', ...plan.shots[0].timeline.opening.actors.courier,
        source: { startOffset: range.startOffset, endOffset: range.endOffset, text: range.sourceText } } } }] };
  const shortFact = 'f2d4f2f6-133c-42b7-a90b-bec2f97d2130';
  project.references = Array.from({ length: 12 }, (_, index) => ({ id: 'ref-' + index, label: shortFact, notes: shortFact }));
  const before = copy({ project, plan }), scopes = directorPlanSemanticReviewScopes(project, plan, { contextTokens: 8192 });
  const global = data(scopes[0]), packed = JSON.parse(scopes[0].messages[1].content);
  assert.ok(Object.values(packed.sharedFacts || {}).includes(shortFact), 'Profitable exact facts below 48 characters are shared rather than needlessly repeated.');
  assert.deepEqual(global.confirmedStory.initialStaging, project.story.storyboard.initialStaging);
  assert.deepEqual(global.humanInput.references, project.references);
  for (const focused of scopes.slice(1)) {
    const input = data(focused), raw = JSON.parse(focused.messages[1].content);
    assert.equal(input.confirmedStory, undefined, 'Global review owns exact whole-source preparation proposals.');
    assert.equal(input.sourceConstraints.characters[0].appearance, project.story.characters[0].appearance);
    for (const field of ['currentShotFocus', 'completeShotDirections', 'adjacentPhysicalEndpoints']) assertLiteral(raw[field]);
    assert.equal(input.currentShotFocus.allocatedSource.sourceText, plan.shots[focused.start].action);
    assert.equal(input.completeShotDirections[0].timedDirection.segments.length, 4);
    assert.ok(focused.estimatedInputTokens <= focused.inputTokenBudget);
  }
  assert.deepEqual({ project, plan }, before);
  assert.deepEqual(plan, original.plan, 'Compilation and transport packing do not rewrite authored or timed shot meaning.');
});

test('exact human input, reference notes, manual state prose and manual prompt tails survive the review representation', () => {
  const { project, plan } = fixture(1);
  project.idea = '한글 소재와 "exact quotation" 끝'; project.script = 'A human says: لا تغير هذه الجملة.';
  project.comments = [{ id: 'note', shotId: 'shot-0', text: 'Keep the hands visible. ORIGINAL HUMAN TAIL', status: 'pending' }];
  project.references = [{ id: 'r', role: 'character', label: '소재', notes: 'Exact handwritten reference note tail.' }];
  plan.shots[0].prompt += '\nThis is an authored whole-prompt change. ORIGINAL PROMPT TAIL';
  plan.shots[0].endState += '\nKeep this author-written nuance. ORIGINAL STATE TAIL';
  const input = data(directorPlanSemanticReviewScopes(project, plan)[0]), shot = input.plan.shots[0];
  assert.equal(input.humanInput.idea, project.idea); assert.equal(input.humanInput.script, project.script);
  assert.equal(input.humanInput.comments[0].text, project.comments[0].text); assert.equal(input.humanInput.references[0].notes, project.references[0].notes);
  assert.equal(shot.directionAuthority, 'authored-whole-prompt'); assert.equal(shot.authoredPrompt, plan.shots[0].prompt);
  assert.equal(shot.endState, plan.shots[0].endState); assert.equal(shot.timedDirection, undefined, 'Stale typed metadata must not replace the active authored prompt.');
  const focused = data(directorPlanSemanticReviewScopes(project, plan)[1]);
  assert.equal(focused.plan, undefined, 'Only the current exact authored direction belongs to a focused call.');
  assert.equal(focused.completeShotDirections[0].authoredPrompt, plan.shots[0].prompt);
  assert.equal(focused.humanInput.comments[0].text, project.comments[0].text);
});

test('scope decomposition reserves the entire exact overview for global review and retains every detailed window in its current focus', () => {
  // Four substantial shots still require overview/detail decomposition at
  // 8K while reserving space for the now-explicit physical-custody semantics.
  const { project, plan, transport } = fixture(4);
  for (const [shotIndex, shot] of plan.shots.entries()) {
    for (const [index, window] of transport[shotIndex].raw.windows.entries()) {
      window.camera.viewInstruction = `View ${shot.id}/${index}: Keep entrance left, table right and visible hands in this complete composition. TAIL ${shot.id}/${index}`;
      window.actors.courier.performance = 'The courier holds the resulting pose during this distinct pause ' + shot.id + '/' + index + ', retaining its exact action consequence.';
    }
    shot.timeline = normalizeDirectorShotTimeline(transport[shotIndex].raw, transport[shotIndex].input).timeline;
    shot.timelineProvenance = directorTimelineProvenance(shot); shot.prompt = directorStructuredShotPrompt(shot, project.story);
    shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  }
  const scopes = directorPlanSemanticReviewScopes(project, plan, { contextTokens: 8192 });
  assert.ok(['story-overview', 'narrative-overview'].includes(scopes[0].kind));
  const detailed = scopes.slice(1).flatMap(scope => data(scope).completeShotDirections);
  assert.deepEqual(detailed.map(shot => shot.id), plan.shots.map(shot => shot.id));
  for (const scope of scopes) {
    const input = data(scope);
    if (scope.kind === 'shot-detail') {
      assert.equal(input.confirmedStory, undefined); assert.equal(input.plan, undefined);
      assert.equal(input.currentShotFocus.allocatedSource.sourceText, plan.shots[scope.start].action);
    } else {
      assert.equal(input.confirmedStory.script, project.story.script);
      assert.deepEqual(input.plan.shots.map(shot => shot.action), plan.shots.map(shot => shot.action));
    }
  }
  detailed.forEach((shot, index) => assert.deepEqual(shot.timedDirection.segments.map(window => window.camera.viewInstruction), plan.shots[index].timeline.segments.map(window => window.camera.viewInstruction)));
});

test('an oversized exact screenplay or authored whole prompt fails honest preflight even when detail calls are divided', () => {
  for (const field of ['script', 'prompt']) {
    const { project, plan } = fixture(1), full = ('Unshortened human text with every exact detail. '.repeat(2000)) + 'FULL HUMAN TAIL';
    if (field === 'script') project.story.script = full; else plan.shots[0].prompt = full;
    assert.throws(() => directorPlanSemanticReviewScopes(project, plan, { contextTokens: 8192 }), error =>
      error.code === 'director_plan_semantic_review_context_too_large' && error.inputTokens > error.inputBudget && /Nothing was truncated/.test(error.message));
    assert.equal(field === 'script' ? project.story.script : plan.shots[0].prompt, full);
  }
});

test('conflicting compiled ledgers cannot gain timed authority while exact declared source evidence remains inspectable', () => {
  const { project, plan } = fixture(2), shot = plan.shots[0], originalOpening = copy(shot.timeline.opening);
  shot.continuity.start.actors[0].position = 'An independently declared position that differs from the timed opening.';
  shot.continuity.end.actors[0].pose = 'An independently declared hand pose that differs from the timed outcome.';
  shot.startState = directorContinuityStateText(shot.continuity.start); shot.endState = directorContinuityStateText(shot.continuity.end);
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  assert.throws(() => directorTimelineProvenance(shot), /exact compiled START\/END/);
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  const range = project.story.storyboard.sourceRanges[0];
  project.story.storyboard.initialStaging = { version: 2, sets: [{ groupId: 'set', locationId: 'room', openingSourceRange: copy(range),
    actors: { courier: { presenceTiming: 'opening', ...originalOpening.actors.courier,
      source: { startOffset: range.startOffset, endOffset: range.endOffset, text: range.sourceText } } } }] };
  const baseline = directorPlanSemanticReviewFingerprint(project, plan, { reviewer });
  const focused = directorPlanSemanticReviewScopes(project, plan)[1], input = data(focused), detail = input.completeShotDirections[0];
  assert.equal(detail.timedDirection, undefined, 'A conflicting compiler contract is never promoted to current timed review authority.');
  assert.deepEqual(shot.timeline.opening, originalOpening, 'Rejecting receipt authority preserves the original rejected ledger for diagnosis.');
  assert.deepEqual(detail.continuity.start, shot.continuity.start, 'Different coarse declarations are independent evidence, never duplicate projections.');
  assert.deepEqual(detail.continuity.end, shot.continuity.end);
  assert.deepEqual(data(directorPlanSemanticReviewScopes(project, plan)[0]).confirmedStory.initialStaging, project.story.storyboard.initialStaging);
  project.story.storyboard.initialStaging.sets[0].actors.courier.presenceTiming = 'pre-existing-static';
  assert.notEqual(directorPlanSemanticReviewFingerprint(project, plan, { reviewer }), baseline, 'Source-owned appearance timing is review authority.');
});

test('every exact repeated string/object alias resolves without mutation and manual corrections are preflighted in full', () => {
  const { project, plan } = fixture(), original = copy({ project, plan }), scope = directorPlanSemanticReviewScopes(project, plan)[0];
  assert.equal(scope.encoding, 'shared-facts'); assert.ok(Object.values(JSON.parse(scope.messages[1].content).sharedFacts).some(value => value && typeof value === 'object'));
  const correction = 'Retain every correction word through its exact TAIL';
  const input = unpack(JSON.parse(directorPlanSemanticReviewMessages(project, plan, scope, { correction })[1].content)); assert.equal(input.correction, correction);
  assert.deepEqual({ project, plan }, original);
  assert.throws(() => directorPlanSemanticReviewMessages(project, plan, scope, { correction: '完整修改'.repeat(20000) }), { code: 'director_plan_semantic_review_context_too_large' });
});

test('scope currentness and fingerprints bind exact story, active directions, timings, references and reviewer identity', () => {
  const { project, plan } = fixture(1), baseline = directorPlanSemanticReviewFingerprint(project, plan, { reviewer });
  for (const edit of [p => p.story.script += ' New source tail.', p => p.story.bible += ' Keep a new human rule.', p => p.style += ' Authored style.',
    p => p.plan.shots[0].prompt += ' Manual direction tail.', p => p.plan.shots[0].duration = 11,
    p => p.story.storyboard.sourceRanges[0].mode = 'whole-story-progression',
    p => p.story.storyboard.sourceRanges[0].startFraction = 0.25,
    p => p.story.storyboard.sourceRanges[0].endFraction = 0.75,
    p => p.plan.shots[0].timeline.segments[0].actors.courier.endState.pose = 'holding a different object']) {
    const changed = copy(project); edit(changed);
    assert.notEqual(directorPlanSemanticReviewFingerprint(changed, changed.plan, { reviewer }), baseline);
  }
  for (const changedReviewer of [{ ...reviewer, id: 'other' }, { ...reviewer, context: 8192 }, { ...reviewer, modelPath: 'other.gguf' }])
    assert.notEqual(directorPlanSemanticReviewFingerprint(project, plan, { reviewer: changedReviewer }), baseline);
  const scope = directorPlanSemanticReviewScopes(project, plan)[0], changed = copy(project); changed.story.script += ' Changed ending.';
  assert.throws(() => directorPlanSemanticReviewMessages(changed, changed.plan, scope), /current server-built/);
});

test('AI progress, review receipts, material links and applied-comment bookkeeping cannot invalidate an unchanged semantic authority', () => {
  const { project, plan } = fixture(1); project.comments = [{ id: 'c', text: 'Keep this exact human direction.', status: 'pending', appliedAt: '' }];
  const baseline = directorPlanSemanticReviewFingerprint(project, plan, { reviewer }), changed = copy(project);
  changed.ai = { completedStages: 10 }; changed.execution = { status: 'running' }; changed.planSemanticReview = { passed: true };
  changed.plan.review = { status: 'passed' }; changed.plan.shots[0].sourceId = 'new-material'; changed.plan.shots[0].generatedReferenceIds = ['new-guide'];
  changed.comments[0].status = 'applied'; changed.comments[0].appliedAt = '2026-10-09';
  assert.equal(directorPlanSemanticReviewFingerprint(changed, changed.plan, { reviewer: { ...reviewer, available: false } }), baseline);
});

test('only provenance-current generated stories are labeled revisable AI proposals, while source words and human facts remain exact', () => {
  const { project, plan } = fixture(1);
  assert.equal(data(directorPlanSemanticReviewScopes(project, plan)[0]).confirmedStory.sourceAuthority, 'human-or-unverified-story');
  project.story.generatedSource = { version: 1, scriptDigest: directorGeneratedStoryScriptDigest(project.story.script), inputAuthorityDigest: directorGeneratedStoryInputAuthorityDigest(project) };
  const input = data(directorPlanSemanticReviewScopes(project, plan)[0]); assert.equal(input.confirmedStory.sourceAuthority, 'current-generated-story'); assert.equal(input.confirmedStory.script, project.story.script);
  project.story.manualStoryEdit = true;
  assert.equal(data(directorPlanSemanticReviewScopes(project, plan)[0]).confirmedStory.sourceAuthority, 'human-or-unverified-story');
  project.story.manualStoryEdit = false;
  project.idea = 'A newly supplied human constraint.';
  assert.equal(data(directorPlanSemanticReviewScopes(project, plan)[0]).confirmedStory.sourceAuthority, 'human-or-unverified-story');
});

test('review instructions distinguish feasible cinematic preference/quietness/ambiguity from real narrative or physical contradictions', () => {
  const { project, plan } = fixture(1), system = directorPlanSemanticReviewScopes(project, plan)[0].messages[0].content;
  for (const concept of ['automatically chosen cinematic preference', 'quiet holds', 'actual source contradictions', 'source_story', 'smallest story-preserving'])
    assert.ok(system.includes(concept), 'Generic review instruction retains ' + concept);
  assert.match(system, /Coherent ambiguity is valid/i); assert.match(system, /humanInput remain exact authority/); assert.match(system, /not whether video pixels will succeed/);
  assert.match(system, /previous END with the next START/); assert.match(system, /actual timed shots/);
});

test('generated material prompts and runtime data do not displace full semantic identity, source or human directions', () => {
  const { project, plan } = fixture(3), nativeOnly = 'Internal image generation material prompt. '.repeat(3000);
  project.story.characters[0].imagePrompt = nativeOnly; project.story.characters[0].humanDirections = 'Exact authored identity tail.';
  project.story.locations[0].imagePrompt = nativeOnly; project.story.locations[0].notes = 'Exact authored spatial note.';
  const input = data(directorPlanSemanticReviewScopes(project, plan, { contextTokens: 8192 })[0]);
  assert.equal(input.confirmedStory.characters[0].imagePrompt, undefined); assert.equal(input.confirmedStory.locations[0].imagePrompt, undefined);
  assert.equal(input.confirmedStory.characters[0].appearance, project.story.characters[0].appearance);
  assert.equal(input.confirmedStory.characters[0].humanDirections, project.story.characters[0].humanDirections);
  assert.equal(input.confirmedStory.locations[0].notes, project.story.locations[0].notes);
});

test('a 24-shot plan has complete global source coverage and all actual window/boundary details within 16K', () => {
  const { project, plan, transport } = fixture(24);
  for (const [shotIndex, shot] of plan.shots.entries()) {
    for (const [index, window] of transport[shotIndex].raw.windows.entries()) window.camera.viewInstruction =
      `View ${shot.id}/${index}: Keep current actor, entrance and table visible from near wall; preserve this pause. TAIL ${shot.id}/${index}`;
    shot.timeline = normalizeDirectorShotTimeline(transport[shotIndex].raw, transport[shotIndex].input).timeline;
    shot.timelineProvenance = directorTimelineProvenance(shot); shot.prompt = directorStructuredShotPrompt(shot, project.story);
    shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  }
  const scopes = directorPlanSemanticReviewScopes(project, plan, { contextTokens: 16384 });
  assert.equal(scopes.length, 25); assert.ok(scopes.every(scope => scope.estimatedInputTokens <= scope.inputTokenBudget));
  assert.deepEqual(data(scopes[0]).plan.shots.map(shot => shot.action), plan.shots.map(shot => shot.action));
  const global = data(scopes[0]), wire = JSON.parse(scopes[0].messages[1].content);
  assert.ok(wire.transportText, 'Repeated exact directions are shared, not omitted to admit the complete Plan.');
  assert.equal(wire.transportFacts?.encoding, 'indexed-facts-v1');
  assert.ok(Array.isArray(wire.sharedFacts));
  for (const [index, shot] of plan.shots.entries()) for (const [window, direction] of shot.timeline.segments.entries())
    assert.equal(global.plan.shots[index].timedEventRealization[window].cameraDirection, direction.camera.direction);
  const tampered = copy(wire); tampered.transportText.values[0] += ' changed';
  assert.throws(() => unpack(tampered), /restore every exact canonical review fact/);
  const unknownFact = copy(wire), references = [];
  const visit = value => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    if (Object.keys(value).length === 1 && Number.isSafeInteger(value.factRef)) references.push(value);
    else Object.values(value).forEach(visit);
  };
  visit(unknownFact);
  assert.ok(references.length, 'Indexed shared values retain explicit exact reference nodes.');
  references[0].factRef = unknownFact.sharedFacts.length;
  assert.throws(() => unpack(unknownFact), /known exact shared-fact index/);
  const detailedIds = scopes.slice(1).flatMap(scope => scope.coverage.detailedShotIds);
  assert.deepEqual(detailedIds, plan.shots.map(shot => shot.id));
  const boundaryCoverage = new Set(scopes.flatMap(scope => scope.coverage.boundaryPairs.map(pair => JSON.stringify(pair))));
  assert.equal(boundaryCoverage.size, 23);
  const focusedBoundaries = scopes.slice(1).flatMap(scope => scope.coverage.boundaryPairs);
  assert.deepEqual(focusedBoundaries, plan.shots.slice(1).map((shot, index) => [plan.shots[index].id, shot.id]),
    'Every incoming boundary is reviewed once by its right-hand focus, including the first and last pair.');
  for (const scope of scopes.slice(1)) for (const shot of data(scope).completeShotDirections) {
    const original = plan.shots.find(item => item.id === shot.id);
    for (const [boundary, state] of [['start', shot.timedDirection.segments[0].START], ['end', shot.timedDirection.segments.at(-1).END]]) {
      for (const actor of original.continuity[boundary].actors) {
        const { presence, ...placement } = state.actors[actor.id]; assert.deepEqual({ id: actor.id, ...placement }, actor);
      }
      assert.deepEqual(state.props, original.continuity[boundary].props);
    }
    assert.equal(shot.timedDirection.segments.length, 4);
  }
});

test('a global pass never replaces independent source-and-state checks of each current shot, without competing future-event commands', () => {
  const { project, plan } = fixture(3), scopes = directorPlanSemanticReviewScopes(project, plan);
  const global = normalizeDirectorPlanSemanticReview({ passed: true, summary: 'Global source order appears coherent.', issues: [] }, scopes[0]);
  const focused = scopes[1], input = data(focused), current = input.completeShotDirections[0];
  assert.equal(global.passed, true); assert.equal(current.id, 'shot-0');
  assert.equal(input.currentShotFocus.allocatedSource.sourceText, project.story.beats[0].description);
  assert.equal(input.plan, undefined);
  assert.equal(input.currentShotFocus.contextRole, 'Current allocated event only; whole-story chronology is reserved for global review.');
  assert.deepEqual(focused.coverage.chronologicalShotIds, ['shot-0']);
  assert.equal(input.adjacentPhysicalEndpoints.nextStart, undefined); assert.equal(input.adjacentPhysicalEndpoints.previousEnd, null);
  assert.match(focused.messages[0].content, /authored rules\/identities, not extra performance targets/);
  assert.match(focused.messages[0].content, /Lasting changes need source\/established conditions/);
  const finding = normalizeDirectorPlanSemanticReview({ passed: false, summary: 'The current state performs a later event early.',
    issues: [{ shotIds: ['shot-0'], comparisonEvidence: mockComparison(focused), objectEvidence: [], reason: 'The settled state contradicts this current source and belongs to a later allocation.',
      repairDirection: 'Keep the opening consequence until the allocated event occurs.' }] }, focused);
  assert.equal(finding.passed, false); assert.equal(finding.issues[0].origin, 'shot_plan');
  assert.equal([global, finding].every(review => review.passed), false);
  assert.equal(input.version, 22, 'Current task/authority semantics invalidate earlier incomplete review inputs.');
});

test('native result schema and normalizer preserve concrete multi-shot/source findings without lexical plot gates', () => {
  const { project, plan } = fixture(2), scope = directorPlanSemanticReviewScopes(project, plan)[0];
  const result = { passed: false, summary: 'The stated movement and physical result disagree.', issues: [{ shotIds: ['shot-0', 'shot-1'], objectEvidence: [],
    reason: '행동 뒤에도 이전 위치가 남아 다음 샷과 모순됩니다.', repairDirection: '현재 원문의 이동을 수행한 위치에서 다음 샷을 시작하세요.' },
  { shotIds: [], objectEvidence: [], origin: 'source_story', reason: 'The source requires two incompatible results at the same instant.', repairDirection: 'Revise only the generated proposal to preserve the intended causal outcome.' }] };
  validateLocalAiOutput(result, directorPlanSemanticReviewSchema(scope)); const normalized = normalizeDirectorPlanSemanticReview(bindMockComparison(scope, result), scope);
  assert.equal(normalized.issues[0].origin, 'shot_plan'); assert.equal(normalized.issues[0].reason, result.issues[0].reason); assert.equal(normalized.issues[1].origin, 'source_story');
  assert.deepEqual(normalizeDirectorPlanSemanticReview({ passed: true, summary: 'The quiet action consistently preserves the physical state.', issues: [] }, scope),
    { passed: true, summary: 'The quiet action consistently preserves the physical state.', issues: [] });
  assert.equal(normalized.filmPassed, undefined); assert.equal(normalized.semanticApproval, undefined);
});

test('false-without-findings, unknown or repeated IDs and unexplained findings remain invalid output', () => {
  const { project, plan } = fixture(1), scope = directorPlanSemanticReviewScopes(project, plan)[0];
  const issue = { shotIds: ['shot-0'], objectEvidence: [], reason: 'The actual states contradict the directed action.', repairDirection: 'Keep the source action and record its complete resulting state.' };
  for (const result of [{ passed: false, summary: 'Incomplete', issues: [] },
    { passed: false, summary: 'Unknown', issues: [{ ...issue, shotIds: ['shortened-id'] }] },
    { passed: false, summary: 'Duplicate', issues: [{ ...issue, shotIds: ['shot-0', 'shot-0'] }] },
    { passed: false, summary: 'Empty reason', issues: [{ ...issue, reason: '' }] },
    { passed: false, summary: 'Unknown origin', issues: [{ ...issue, origin: 'particular-scene-rule' }] }])
    assert.throws(() => normalizeDirectorPlanSemanticReview(bindMockComparison(scope, result), scope), error => error.code === 'director_plan_semantic_review_invalid' && error.retryableOutput === true);
});

const allocationFor = ({ project, plan }) => ({ targetSeconds: project.targetSeconds,
  shots: plan.shots.map(shot => ({ id: shot.id, beatId: shot.beatId, duration: shot.duration })) });
function checkpointReceipt(project, plan, allocation, index, selectedReviewer = reviewer) {
  const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, index);
  return { version: 1, status: 'passed', passed: true, issues: [], scopeId: scope.id, shotId: plan.shots[index].id,
    coverage: copy(scope.coverage), reviewer: copy(selectedReviewer),
    inputFingerprint: directorPlanSemanticReviewCheckpointFingerprint(project, plan, allocation, index, { reviewer: selectedReviewer }) };
}

function bindSceneActivity(project, activities, { participant = 'person' } = {}) {
  const shot = project.plan.shots[0];
  if (participant === 'empty') {
    const source = 'Wind moves the reeds while reflections drift across the quiet pool.';
    project.story.characters = []; project.story.beats[0].characterIds = [];
    project.story.beats[0].description = source; project.story.beats[0].result = source;
    project.story.script = source; project.story.endingPrompt = source; project.story.bible = 'One quiet pool with drifting reflections.';
    project.story.continuity.groups[0].props = [];
    Object.assign(project.story.storyboard.sourceRanges[0], { sourceText: source, endOffset: source.length });
    Object.assign(project.plan, { script: source, endingPrompt: source, bible: project.story.bible });
    Object.assign(shot, { action: source, characterIds: [], dialogue: [], startState: '', endState: '' });
    shot.continuity.start = { actors: [], props: [] }; shot.continuity.end = { actors: [], props: [] };
    shot.timeline.opening = { actors: {}, props: [] };
    shot.timeline.sourceCues = directorNarrativeSourceCues({ version: 1, source: 'current-screenplay-passage', actionOwned: true, actionText: source });
    shot.timeline.segments.forEach((window, index) => {
      window.actors = {}; window.propChanges = {}; window.sourceCues = index ? [] : copy(shot.timeline.sourceCues);
      window.camera.focusEntityId = shot.locationId; window.camera.framedActorIds = [];
    });
  } else if (participant === 'animal') {
    project.story.characters[0].name = 'Fox'; project.story.characters[0].appearance = 'A small gray fox with pointed ears.';
  }
  const input = { physicalSchedule: true, duration: shot.duration, characterIds: copy(shot.characterIds), locationId: shot.locationId,
    inheritedStart: false, startingState: copy(shot.continuity.start), sourceAction: shot.action, sourcePassage: shot.action,
    sourceCues: copy(shot.timeline.sourceCues), dialogue: copy(shot.dialogue) };
  const raw = { connection: 'cut', openingPlacements: copy(shot.timeline.opening.actors), dialogueWindows: {},
    sourceWindows: Object.fromEntries(shot.timeline.segments.flatMap((window, position) => window.sourceCues.map(cue => [cue.index, position]))),
    windows: shot.timeline.segments.map((window, index) => ({ actors: Object.fromEntries(Object.entries(window.actors)
      .map(([id, actor]) => [id, { performance: actor.action, ...copy(actor.endState) }])),
      propChanges: copy(window.propChanges), ...(activities ? { sceneActivity: activities[index] } : {}) })) };
  const schedule = normalizeDirectorShotSchedule(raw, input);
  const directed = normalizeDirectorShotTimeline({ firstPicture: 'The source-grounded place and current subjects before this allocated action.',
    windows: shot.timeline.segments.map(window => ({ camera: Object.fromEntries(Object.entries(window.camera)
      .filter(([key]) => !['direction', 'viewInstruction'].includes(key))), sound: copy(window.sound) })) }, input, { schedule });
  Object.assign(shot, { timeline: directed.timeline, camera: directed.camera, sound: directed.sound });
  Object.assign(shot.continuity, directed.continuity);
  shot.startState = directorContinuityStateText(shot.continuity.start); shot.endState = directorContinuityStateText(shot.continuity.end);
  shot.continuity.stateDigest = directorContinuityStateDigest(shot); shot.timelineProvenance = directorTimelineProvenance(shot);
  shot.prompt = directorStructuredShotPrompt(shot, project.story);
  shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  return schedule;
}

test('optional sceneActivity is exact proposed staging in focused, whole-source and ending coverage for people, animals and empty cast', () => {
  const activities = ['Soft light moves across the place while the current action begins.',
    'The background remains steady while the current action develops.',
    'Reflections settle alongside the completed current action.', 'The reached scene remains still through the final interval.'];
  for (const participant of ['person', 'animal', 'empty']) {
    const { project, plan } = fixture(1);
    bindSceneActivity(project, activities, { participant });
    project.comments = [{ id: 'literal-human', text: 'Preserve the authored weather and quiet interval. HUMAN Ω TAIL' }];
    const original = copy({ project, plan }), allocation = allocationFor({ project, plan });
    const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0), focused = data(scope);
    assert.deepEqual(focused.completeShotDirections[0].timedDirection.segments.map(window => window.sceneActivity), activities);
    assert.equal(focused.currentShotFocus.allocatedSource.sourceText, project.story.script);
    assert.deepEqual(focused.humanInput.comments, project.comments);
    for (let index = 0; index < 4; index++) {
      const alias = timedAlias(scope, 'sceneActivity', index), fact = scope.timedEvidenceBinding.facts[alias];
      assert.equal(fact.exactValue, activities[index]);
      assert.equal(atPointer(focused, fact.path), activities[index]);
      assert.equal(fact.windowIndex, index);
      assert.equal(timedAlias(scope, 'window', index) in scope.timedEvidenceBinding.facts, true);
    }
    const coverage = data(directorPlanStoryCoverageScope(project, plan));
    assert.deepEqual(coverage.plan.shots[0].timedEventRealization.map(window => window.sceneActivity), activities);
    assert.equal(coverage.confirmedStory.script, project.story.script);
    assert.equal(coverage.confirmedStory.endingPrompt, project.story.endingPrompt);
    assert.deepEqual(coverage.humanInput.comments, project.comments);
    const global = data(directorPlanSemanticReviewGlobalScope(project, plan));
    const realization = global.plan.shots[0].timedDirection?.segments || global.plan.shots[0].timedEventRealization;
    assert.deepEqual(realization.map(window => window.sceneActivity), activities);
    if (participant === 'empty') assert.ok(focused.completeShotDirections[0].timedDirection.segments.every(window =>
      Object.keys(window.performed).length === 0 && Object.keys(window.END.actors).length === 0));
    const rawReview = { passed: false, summary: 'The proposed environmental action disagrees with this allocated source.', issues: [{
      shotIds: ['shot-0'], comparisonEvidence: { sourceRefs: [evidenceAlias(scope, '/currentShotFocus/allocatedSource/sourceText')],
        timedFactRefs: [timedAlias(scope, 'sceneActivity', 3), timedAlias(scope, 'window', 3)],
        requirementMeaning: 'Preserve the allocated scene activity and its reached outcome.',
        comparison: 'The proposed final environmental action changes that outcome instead of retaining it.' },
      objectEvidence: [], reason: 'Independent review rejects this proposed staging.', repairDirection: 'Revise the proposal while preserving literal source.', origin: 'shot_plan' }] };
    const result = normalizeDirectorPlanSemanticReview(rawReview, scope);
    assert.equal(result.passed, false); assert.equal(result.issues[0].reason, rawReview.issues[0].reason);
    assert.equal(result.issues[0].comparisonEvidence.timedEvidence[0].exactValue, activities[3]);
    assert.deepEqual({ project, plan }, original, 'Review transport and a supplied negative verdict do not change source or admit the proposed staging.');
  }
});

test('sceneActivity changes stale the exact checkpoint, global authority and ending coverage without editing original source', () => {
  const { project, plan } = fixture(1), activities = ['Rain reaches the scene.', 'Rain settles softly.', 'Rain slows.', 'Rain continues quietly.'];
  bindSceneActivity(project, activities);
  const source = copy(project.story), allocation = allocationFor({ project, plan });
  const fingerprint = directorPlanSemanticReviewFingerprint(project, plan, { reviewer });
  const checkpoint = checkpointReceipt(project, plan, allocation, 0);
  const coverage = directorPlanStoryCoverageScope(project, plan);
  const changed = copy(project);
  bindSceneActivity(changed, [...activities.slice(0, 3), 'A different proposed environment result now occurs.']);
  assert.notEqual(directorPlanSemanticReviewFingerprint(changed, changed.plan, { reviewer }), fingerprint);
  assert.equal(directorPlanSemanticReviewCheckpointCurrent(changed, changed.plan, allocation, 0, checkpoint, { reviewer }), false);
  assert.notEqual(directorPlanStoryCoverageScope(changed, changed.plan).authorityFingerprint, coverage.authorityFingerprint);
  assert.deepEqual(project.story, source); assert.deepEqual(changed.story, source);
});

test('absent sceneActivity is not inserted into legacy schedule, timed review, evidence or source coverage', () => {
  const { project, plan } = fixture(1);
  const schedule = bindSceneActivity(project);
  assert.ok(schedule.windows.every(window => !Object.hasOwn(window, 'sceneActivity')));
  assert.ok(plan.shots[0].timeline.segments.every(window => !Object.hasOwn(window, 'sceneActivity')));
  const allocation = allocationFor({ project, plan }), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0);
  assert.ok(data(scope).completeShotDirections[0].timedDirection.segments.every(window => !Object.hasOwn(window, 'sceneActivity')));
  assert.ok(Object.values(scope.timedEvidenceBinding.facts).every(fact => fact.role !== 'sceneActivity'));
  assert.ok(data(directorPlanStoryCoverageScope(project, plan)).plan.shots[0].timedEventRealization.every(window => !Object.hasOwn(window, 'sceneActivity')));
  assert.equal(data(scope).version, 22);
});

test('exact camera end pictures survive global and ending transport for people, animals and empty cast without an application verdict', () => {
  for (const participant of ['person', 'animal', 'empty']) {
    const { project, plan } = fixture(1);
    const shot = plan.shots[0], pictures = ['scene', 'black', 'scene', 'black'];
    shot.timeline.segments.forEach((window, index) => { window.camera.endPicture = pictures[index]; });
    bindSceneActivity(project, ['The current activity begins.', 'The activity develops.', 'Its result settles.', 'The result is held.'], { participant });
    const original = copy({ project, plan });
    const global = directorPlanSemanticReviewGlobalScope(project, plan, { nativeInputAdmission: true });
    const globalData = data(global), windows = globalData.plan.shots[0].timedEventRealization
      || globalData.plan.shots[0].timedDirection.segments;
    assert.deepEqual(windows.map(window => window.cameraEndPicture ?? window.camera.endPicture), pictures);
    const coverage = data(directorPlanStoryCoverageScope(project, plan, { nativeInputAdmission: true }));
    assert.deepEqual(coverage.plan.shots[0].timedEventRealization.map(window => window.cameraEndPicture), pictures);
    assert.equal(globalData.confirmedStory.script, original.project.story.script);
    assert.equal(coverage.confirmedStory.endingPrompt, original.project.story.endingPrompt);
    const negative = { passed: false, summary: 'The independent mock finds a displayed-frame/source mismatch.', issues: [{
      shotIds: [shot.id], objectEvidence: [], origin: 'shot_plan',
      reason: 'The source calls for a visible development at an endpoint where the candidate proposes full black.',
      repairDirection: 'Reauthor only the conflicting candidate presentation, preserving source and genuine closing intent.' }] };
    validateLocalAiOutput(negative, global.schema);
    assert.deepEqual(normalizeDirectorPlanSemanticReview(negative, global), negative);
    const positive = { passed: true, summary: 'An independent mock accepts source-supported presentation.', issues: [] };
    assert.deepEqual(normalizeDirectorPlanSemanticReview(positive, global), positive, 'The app neither bans black nor chooses the meaning verdict.');
    assert.match(global.messages[0].content, /actual full-black displayed frame, not a crop or advisory preference/);
    const focused = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 0);
    assert.equal(data(focused).completeShotDirections[0].timedDirection.segments[1].camera.endPicture, 'black');
    assert.match(focused.messages[0].content, /source-supported black is valid/);
    assert.deepEqual({ project, plan }, original);
  }
});

test('absent legacy camera end picture is not inserted into chronological realization or ending coverage', () => {
  const { project, plan } = fixture(1);
  for (const window of plan.shots[0].timeline.segments) delete window.camera.endPicture;
  // Rebind a legacy exact timeline payload without manufacturing a semantic
  // approval or allowing normalization to insert the current optional field.
  const { timelineDigest, ...body } = plan.shots[0].timeline;
  plan.shots[0].timeline.timelineDigest = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  plan.shots[0].timelineProvenance = directorTimelineProvenance(plan.shots[0]);
  plan.shots[0].prompt = directorStructuredShotPrompt(plan.shots[0], project.story);
  plan.shots[0].promptProvenance = directorPromptProvenance(plan.shots[0].action, plan.shots[0].prompt);
  const original = copy({ project, plan });
  const global = data(directorPlanSemanticReviewGlobalScope(project, plan, { nativeInputAdmission: true }));
  const windows = global.plan.shots[0].timedEventRealization || global.plan.shots[0].timedDirection.segments;
  assert.ok(windows.every(window => !Object.hasOwn(window, 'cameraEndPicture') && !Object.hasOwn(window.camera || {}, 'endPicture')));
  const coverage = data(directorPlanStoryCoverageScope(project, plan, { nativeInputAdmission: true }));
  assert.ok(coverage.plan.shots[0].timedEventRealization.every(window => !Object.hasOwn(window, 'cameraEndPicture')));
  assert.deepEqual({ project, plan }, original);
});

test('focused visual changes retain exact performed evidence and unchanged physical rows without an application verdict', () => {
  const { project, plan, transport } = fixture(1), shot = plan.shots[0], { raw, input } = transport[0];
  const source = 'The courier remains at the entrance holding the letter as a worried expression relaxes into a smile. '
    + 'Warm light gradually spreads across the coat and the room.';
  const performance = ['The courier releases the tense brow while keeping the letter steady.',
    'A small smile grows as warm light spreads across the gray coat.',
    'The courier maintains the smile and holds the letter steady.', 'The warm light and settled smile persist.'];
  Object.assign(input, { sourceAction: source, sourcePassage: source, sourceCues: directorNarrativeSourceCues({
    version: 1, source: 'current-screenplay-passage', actionOwned: true, actionText: source }) });
  raw.sourceWindows = Object.fromEntries(input.sourceCues.map(cue => [cue.index, Math.min(cue.index, 1)]));
  raw.windows.forEach((window, index) => { window.actors.courier.performance = performance[index]; window.propChanges = {}; });
  const directed = normalizeDirectorShotTimeline(raw, input);
  Object.assign(shot, { action: source, timeline: directed.timeline, camera: directed.camera, sound: directed.sound });
  Object.assign(shot.continuity, directed.continuity);
  shot.startState = directorContinuityStateText(shot.continuity.start); shot.endState = directorContinuityStateText(shot.continuity.end);
  shot.continuity.stateDigest = directorContinuityStateDigest(shot); shot.timelineProvenance = directorTimelineProvenance(shot);
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(source, shot.prompt);
  Object.assign(project.story, { script: source, endingPrompt: source });
  Object.assign(project.story.beats[0], { description: source, result: source });
  Object.assign(project.story.storyboard.sourceRanges[0], { sourceText: source, endOffset: source.length });
  Object.assign(plan, { script: source, endingPrompt: source });
  const before = copy({ project, plan }), allocation = allocationFor({ project, plan });
  const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0, { contextTokens: 8192 });
  assert.match(scope.messages[0].content, /facing is body orientation/);
  assert.match(scope.messages[0].content, /performed\/camera may change head\/eye\/attention independently/);
  assert.match(scope.messages[0].content, /Body turns require compatible END\/next START/);
  const evidence = data(scope), windows = evidence.completeShotDirections[0].timedDirection.segments;
  assert.equal(evidence.currentShotFocus.allocatedSource.sourceText, source);
  assert.deepEqual(windows.map(window => window.performed.courier.action), performance);
  assert.deepEqual(windows.flatMap(window => window.sourceCues), input.sourceCues);
  for (const window of windows) assert.deepEqual(window.END, window.START, 'An expression/light event does not require invented physical or custody deltas.');
  assert.match(scope.messages[0].content, /performed\/camera may change head\/eye\/attention independently/);
  assert.match(scope.messages[0].content, /Unchanged rows prove neither realization nor failure/);
  assert.match(scope.messages[0].content, /copied allocation\/state alone proves no performance/);
  assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
  const rawReview = { passed: true, summary: 'Independent textual review finds the assigned visible changes coherent.', issues: [] };
  assert.equal(normalizeDirectorPlanSemanticReview(rawReview, scope).passed, true);
  assert.deepEqual({ project, plan }, before, 'Transport and a supplied review never rewrite source, timed action, physical rows or project approval.');

  // The same stable physical ledger may also contain a real source violation.
  // Role guidance cannot turn arbitrary visible prose into a mandatory pass.
  for (const defect of [
    { source: 'The courier places the held letter on the table while smiling.',
      action: 'A smile brightens while the letter stays in the right hand.',
      reason: 'The letter remains held instead of reaching the required table.', repairDirection: 'Perform the source-owned placement and record its custody result.' },
    { source: 'The courier smiles and the room light becomes warm.', action: 'Hope grows.',
      reason: 'A theme label supplies no observable smile or directed lighting change.', repairDirection: 'Direct the source-owned expression and visible lighting change.' },
    { source: 'The courier turns the whole body away from the table and finishes facing the entrance.',
      action: 'Moves the eyes toward the entrance while keeping the body facing the table.',
      reason: 'Attention changes but the explicit whole-body turn and its facing result are absent.',
      repairDirection: 'Perform the source-owned body turn and retain its resulting orientation in END and next START.' },
  ]) {
    const changed = copy(project), candidate = changed.plan.shots[0];
    candidate.action = defect.source; candidate.prompt = defect.action;
    Object.assign(changed.story.storyboard.sourceRanges[0], { sourceText: defect.source, endOffset: defect.source.length });
    const reviewScope = directorPlanSemanticReviewCheckpointScope(changed, changed.plan, allocation, 0, { contextTokens: 8192 });
    const actual = data(reviewScope);
    assert.equal(actual.currentShotFocus.allocatedSource.sourceText, defect.source);
    assert.equal(actual.completeShotDirections[0].authoredPrompt, defect.action);
    assert.deepEqual(actual.completeShotDirections[0].continuity.end.props, candidate.continuity.end.props);
    assert.deepEqual(actual.completeShotDirections[0].continuity.end.actors, candidate.continuity.end.actors);
    const negative = { passed: false, summary: defect.reason, issues: [{ shotIds: [candidate.id], objectEvidence: [],
      origin: 'shot_plan', reason: defect.reason, repairDirection: defect.repairDirection }] };
    const normalized = normalizeDirectorPlanSemanticReview(bindMockComparison(reviewScope, negative), reviewScope);
    assert.equal(normalized.passed, false); assert.equal(normalized.issues[0].reason, defect.reason);
    assert.equal(normalized.issues[0].repairDirection, defect.repairDirection);
  }
});

function objectUsageFixture() {
  const value = fixture(3), { project, plan } = value, group = project.story.continuity.groups[0];
  const future = { id: 'flower', description: 'A small red flower revealed in a later doorway scene.',
    initialState: { exists: false, ownerId: '', location: 'not formed yet', visibility: 'hidden' } };
  group.props.push(copy(future));
  project.story.beats[2].description += ' A small red flower appears beside the doorway.';
  project.story.storyboard.objectInventories = [{ groupId: group.id, locationId: group.locationId,
    props: copy(group.props), evidence: [{ propId: 'letter', eventId: 'beat-0', quote: project.story.beats[0].description },
      { propId: 'flower', eventId: 'beat-2', quote: project.story.beats[2].description }],
    roles: [{ propId: 'letter', kind: 'movable-object', origin: 'already-present-at-film-start' },
      { propId: 'flower', kind: 'movable-object', origin: 'physically-created-later-on-camera' }],
    stateEvidence: [{ propId: 'flower', custody: 'unheld', eventId: 'beat-2', evidence: project.story.beats[2].description }],
    coverage: { version: 1, scope: 'source-object-coverage', sourceFingerprint: 'exact-source-fixture', registryFingerprint: 'exact-registry-fixture',
      eventUsage: { 'beat-0': ['letter'], 'beat-1': ['letter'], 'beat-2': ['letter', 'flower'] },
      originalReply: { causalProps: [{ id: 'flower', sourceEvidence: { eventId: 'beat-2', field: 'description' }, usedByEventIds: ['beat-2'] }] },
      semanticApproval: false, pixelApproval: false } }];
  let current = copy(plan.shots[0].continuity.start);
  current.props.push({ id: future.id, ...copy(future.initialState) });
  for (const [index, shot] of plan.shots.entries()) {
    const input = { ...copy(value.transport[index].input), startingState: current }, raw = copy(value.transport[index].raw);
    for (const window of raw.windows) window.propChanges.flower = copy(future.initialState);
    const directed = normalizeDirectorShotTimeline(raw, input);
    value.transport[index] = { raw, input };
    shot.timeline = directed.timeline; shot.continuity = { ...shot.continuity, ...directed.continuity };
    shot.startState = directorContinuityStateText(shot.continuity.start); shot.endState = directorContinuityStateText(shot.continuity.end);
    shot.continuity.stateDigest = directorContinuityStateDigest(shot); shot.timelineProvenance = directorTimelineProvenance(shot);
    shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
    current = copy(directed.continuity.end);
  }
  return value;
}

test('focused object context archives automatic future-use directives while preserving current witnesses and full physical states', () => {
  const { project, plan } = objectUsageFixture(), allocation = allocationFor({ project, plan }), before = copy({ project, plan });
  const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0), input = data(scope);
  const context = input.currentShotFocus.objectUseContext, flower = context.objects.find(row => row.registryRef === 'P1');
  assert.equal(context.currentEventId, 'beat-0'); assert.equal(context.semanticApproval, false); assert.equal(context.pixelApproval, false);
  assert.deepEqual(flower, { registryRef: 'P1', inventoryPath: '/objectInventoryProposals/0' });
  assert.equal(input.sourceConstraints.objectInventories, undefined);
  assert.deepEqual(input.objectInventoryProposals[0].props, project.story.storyboard.objectInventories[0].props.map(({ initialState, ...identity }) => identity));
  assert.deepEqual(input.objectInventoryProposals[0].evidence, [project.story.storyboard.objectInventories[0].evidence[0]]);
  assert.deepEqual(input.objectInventoryProposals[0].roles, []); assert.deepEqual(input.objectInventoryProposals[0].stateEvidence, []);
  assert.equal(input.objectInventoryProposals[0].coverage.eventUsage, undefined);
  assert.equal(input.objectInventoryProposals[0].coverage.originalReply, undefined);
  assert.ok(input.inventoryPreparationArchives[0].omittedFieldPaths.includes('/evidence/1'));
  assert.ok(input.inventoryPreparationArchives[0].omittedFieldPaths.includes('/coverage/eventUsage'));
  assert.equal(flower.inventoryPath, '/objectInventoryProposals/0');
  assert.deepEqual(input.objectIdentityAuthority.registry.map(row => row.id), ['letter', 'flower']);
  for (const window of input.completeShotDirections[0].timedDirection.segments) for (const boundary of ['START', 'END'])
    assert.deepEqual(window[boundary].props.find(prop => prop.id === 'flower'), { id: 'flower', ...project.story.continuity.groups[0].props[1].initialState });
  const focusOrder = Object.keys(JSON.parse(scope.messages[1].content).currentShotFocus);
  assert.ok(focusOrder.indexOf('allocatedSource') < focusOrder.indexOf('objectUseContext'));
  assert.match(scope.messages[0].content, /Registry imposes no visibility\/existence\/custody\/performance/);
  assert.match(scope.messages[0].content, /Omitted use cannot override current literal requirements/);
  const reviewed = normalizeDirectorPlanSemanticReview({ passed: true, summary: 'The current delivery keeps the later flower absent; the current letter and performed action agree.', issues: [] }, scope);
  assert.equal(reviewed.passed, true, 'Only a supplied independent review judges this contextual fixture; inventory metadata itself never approves a shot.');
  assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget); assert.ok(JSON.stringify(scope.schema).length < 16384);
  assert.deepEqual({ project, plan }, before);
});

test('a current or performed object defect remains exact critic evidence even when the fallible use map omits it', () => {
  const { project, plan, transport } = objectUsageFixture(), allocation = allocationFor({ project, plan });
  project.story.storyboard.objectInventories[0].coverage.eventUsage['beat-0'] = [];
  const shot = plan.shots[0];
  const timelineInput = copy(transport[0].input);
  timelineInput.startingState.props[0] = { ...timelineInput.startingState.props[0], exists: false, ownerId: '', location: 'absent', visibility: 'hidden' };
  const directed = normalizeDirectorShotTimeline(transport[0].raw, timelineInput);
  shot.timeline = directed.timeline; shot.continuity = { ...shot.continuity, ...directed.continuity };
  shot.startState = directorContinuityStateText(shot.continuity.start); shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  shot.timelineProvenance = directorTimelineProvenance(shot); shot.prompt = directorStructuredShotPrompt(shot, project.story);
  shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0), input = data(scope);
  assert.deepEqual(input.currentShotFocus.objectUseContext.objects[0], { registryRef: 'P0', inventoryPath: '/objectInventoryProposals/0' });
  assert.equal(input.currentShotFocus.allocatedSource.sourceText, shot.action);
  assert.equal(input.completeShotDirections[0].timedDirection.segments[0].START.props[0].exists, false);
  const sourceRef = Object.keys(scope.objectEvidenceBinding.sourcePaths).find(ref => scope.objectEvidenceBinding.sourcePaths[ref] === '/currentShotFocus/allocatedSource/sourceText');
  const raw = { passed: false, summary: 'The current source requires a carried letter, but its opening is absent.', issues: [{ shotIds: [shot.id],
    objectEvidence: [{ target: { kind: 'registered-object', registryRef: 'P0', description: project.story.continuity.groups[0].props[0].description }, sourceRef }],
    reason: 'The current source explicitly carries the letter; the empty starting ledger disagrees despite the incomplete use map.',
    repairDirection: 'Prepare the source-established letter in the courier hand before the current delivery.', origin: 'shot_plan' }] };
  const reviewed = normalizeDirectorPlanSemanticReview(bindMockComparison(scope, raw), scope);
  assert.equal(reviewed.passed, false); assert.equal(reviewed.issues[0].objectEvidence[0].resolvedObject.id, 'letter');
  assert.equal(reviewed.issues[0].objectEvidence[0].exactText, shot.action);
  assert.equal(reviewed.issues[0].objectEvidence[0].semanticApproval, false);
  assert.equal(reviewed.issues[0].reason, raw.issues[0].reason); assert.equal(reviewed.issues[0].repairDirection, raw.issues[0].repairDirection);
});

test('extracted global initial-state proposals stay archived while current source, human rules and timed physical custody retain their roles', () => {
  const { project, plan } = objectUsageFixture(), allocation = allocationFor({ project, plan });
  const receipt = checkpointReceipt(project, plan, allocation, 0);
  const proposal = project.story.storyboard.objectInventories[0];
  proposal.props[0].initialState = { exists: true, ownerId: '', location: 'a separate storage space', visibility: 'hidden' };
  proposal.roles[0].kind = 'worn-object';
  const human = 'The letter remains visibly carried in the right hand at this current opening.';
  project.story.continuity.groups[0].props[0].humanDirections = human;
  project.comments = [{ id: 'human-current', shotId: plan.shots[0].id, text: human }];
  const before = copy({ project, plan }), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0), input = data(scope);
  assert.equal(input.objectInventoryProposals[0].props[0].initialState, undefined);
  assert.deepEqual(input.objectInventoryProposals[0].roles, []);
  assert.deepEqual(input.objectInventoryProposals[0].evidence, [proposal.evidence[0]], 'The complete current-event original witness stays exact.');
  assert.equal(data(directorPlanSemanticReviewGlobalScope(project, plan)).confirmedStory.objectInventories[0].roles[0].kind, 'worn-object');
  assert.equal(input.sourceConstraints.objectInventories, undefined, 'An extracted state guess is not an authored current-source constraint.');
  assert.equal(input.sourceConstraints.continuityGroups[0].props[0].humanDirections, human);
  assert.equal(input.humanInput.comments[0].text, human);
  assert.equal(input.currentShotFocus.allocatedSource.sourceText, plan.shots[0].action);
  const start = input.completeShotDirections[0].timedDirection.segments[0].START.props[0];
  assert.equal(start.ownerId, 'courier'); assert.equal(start.visibility, 'visible');
  assert.equal(start.location, 'in the courier right hand');
  const system = scope.messages[0].content;
  assert.match(system, /Automatic roles\/start guesses\/other-event use\/actions remain exact hash\/path-bound/);
  assert.match(system, /repair staging preserving source/);
  assert.ok(system.indexOf('objectInventoryProposals witnesses identity') < system.indexOf('START\/END='));
  assert.equal(directorPlanSemanticReviewCheckpointCurrent(project, plan, allocation, receipt, { reviewer }), false, 'Changing extraction/human evidence never promotes an older receipt.');
  const negative = { passed: false, summary: 'The actual proposed custody requires an independent staging repair.', issues: [{ shotIds: [plan.shots[0].id],
    objectEvidence: [], origin: 'shot_plan', reason: 'The current physical holder proposal does not perform the source-owned interaction.',
    repairDirection: 'Repair actual staged custody while retaining exact source words and object identity.' }] };
  assert.deepEqual(diagnosisFields(normalizeDirectorPlanSemanticReview(bindMockComparison(scope, negative), scope).issues[0]), negative.issues[0], 'Provenance roles do not convert a physical finding into approval.');
  assert.deepEqual({ project, plan }, before);
});

test('later focused review binds complete automatic preparation and other-event witnesses while retaining actual incoming custody', () => {
  const { project, plan } = objectUsageFixture(), allocation = allocationFor({ project, plan });
  const inventory = project.story.storyboard.objectInventories[0];
  inventory.props[0].initialState = { exists: true, ownerId: '', location: 'film-start storage', visibility: 'hidden' };
  inventory.stateEvidence.push({ propId: 'letter', custody: 'unheld', eventId: 'beat-0', evidence: 'A film-start preparation interpretation.' });
  const human = 'Carry the letter visibly in the right hand through this current event.';
  project.story.continuity.groups[0].props[0].humanDirections = human;
  project.comments = [{ id: 'current-human', shotId: plan.shots[1].id, text: human }];
  const original = copy({ project, plan }), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 1), input = data(scope);
  const { props, stateEvidence, roles, evidence, coverage, ...registryContext } = inventory;
  const { eventUsage, originalReply, ...coverageIdentity } = coverage;
  assert.deepEqual(input.objectInventoryProposals[0], { ...registryContext, coverage: coverageIdentity, roles: [], evidence: [],
    stateEvidence: [], props: props.map(({ initialState, ...identity }) => identity) });
  assert.deepEqual(input.inventoryPreparationArchives[0], {
    inventoryPath: '/objectInventoryProposals/0', sourcePath: '/story/storyboard/objectInventories/0',
    inventoryFingerprint: input.inventoryPreparationArchives[0].inventoryFingerprint,
    temporalScope: 'noncurrent-ai-inventory-preparation', omittedFieldPaths: ['/props/0/initialState', '/props/1/initialState',
      '/evidence/0', '/evidence/1', '/roles/0', '/roles/1', '/stateEvidence/0', '/stateEvidence/1', '/coverage/eventUsage', '/coverage/originalReply'],
  });
  assert.match(input.inventoryPreparationArchives[0].inventoryFingerprint, /^[a-f0-9]{64}$/);
  assert.deepEqual(input.adjacentPhysicalEndpoints.previousEnd.continuity.end, plan.shots[0].continuity.end);
  assert.deepEqual(input.completeShotDirections[0].timedDirection.segments[0].START.props, plan.shots[1].timeline.opening.props);
  assert.equal(input.completeShotDirections[0].timedDirection.segments[0].START.props[0].ownerId, 'courier');
  assert.equal(input.sourceConstraints.continuityGroups[0].props[0].humanDirections, human);
  assert.equal(input.humanInput.comments[0].text, human);
  assert.equal(input.currentShotFocus.allocatedSource.sourceText, plan.shots[1].action);
  assert.equal(input.currentShotFocus.objectUseContext.objects[0].inventoryPath, '/objectInventoryProposals/0');
  assert.equal(input.currentShotFocus.objectUseContext.objects[0].stateEvidence, undefined);
  assert.deepEqual(input.objectInventoryProposals[0].evidence, [], 'No witness from another event is promoted to this current performance obligation.');
  for (const [alias, path] of Object.entries(scope.objectEvidenceBinding.sourcePaths)) {
    assert.equal(input.objectIdentityAuthority.literalSources[alias], scope.objectEvidenceBinding.sourceTexts[path]);
    assert.ok(!path.includes('initialState'), 'Original prose selectors never point into reserved AI initial guesses.');
  }
  const first = data(directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0));
  assert.deepEqual(first.objectInventoryProposals[0].evidence, [inventory.evidence[0]]);
  assert.ok(first.inventoryPreparationArchives[0].omittedFieldPaths.includes('/props/0/initialState'));
  const global = data(directorPlanSemanticReviewGlobalScope(project, plan));
  assert.deepEqual(global.confirmedStory.objectInventories, project.story.storyboard.objectInventories, 'The mandatory global task retains every archived original field.');
  assert.deepEqual(global.confirmedStory.continuity.groups, project.story.continuity.groups, 'Global review retains full film-start registry states.');
  const receipt = checkpointReceipt(project, plan, allocation, 1), edited = copy(project);
  edited.story.storyboard.objectInventories[0].props[0].initialState.location = 'changed stored preparation';
  assert.equal(directorPlanSemanticReviewCheckpointCurrent(edited, edited.plan, allocation, receipt, { reviewer }), false);
  assert.throws(() => directorPlanSemanticReviewCheckpointMessages(edited, edited.plan, allocation, scope));
  const negative = { passed: false, summary: 'The current performance omits the source-owned delivery.', issues: [{
    shotIds: [plan.shots[1].id], objectEvidence: [], origin: 'shot_plan', reason: 'The carried object never reaches the source destination.',
    repairDirection: 'Perform the source-owned delivery from the actual incoming state.' }] };
  assert.deepEqual(diagnosisFields(normalizeDirectorPlanSemanticReview(bindMockComparison(scope, negative), scope).issues[0]), negative.issues[0]);
  assert.deepEqual({ project, plan }, original);
});

test('later inventory projection never guesses authored or unknown records into the app-owned preparation protocol', () => {
  const { project, plan } = objectUsageFixture(), allocation = allocationFor({ project, plan });
  for (const edit of [inventory => { delete inventory.coverage; }, inventory => { inventory.coverage.scope = 'human-inventory'; },
    inventory => { inventory.coverage.semanticApproval = true; }, inventory => { inventory.props[0].humanDirections = 'Use this authored initial placement.'; },
    inventory => { inventory.props[0].notes = 'A human-authored persistent starting requirement.'; }]) {
    const changed = copy(project); edit(changed.story.storyboard.objectInventories[0]);
    const input = data(directorPlanSemanticReviewCheckpointScope(changed, changed.plan, allocation, 1));
    assert.deepEqual(input.objectInventoryProposals[0].props[0], changed.story.storyboard.objectInventories[0].props[0]);
  }
});

test('inventory provenance and event-use changes invalidate current semantic receipts while unknown or ambiguous use remains explicit', () => {
  const { project, plan } = objectUsageFixture(), allocation = allocationFor({ project, plan });
  const receipt = checkpointReceipt(project, plan, allocation, 0), fingerprint = directorPlanSemanticReviewFingerprint(project, plan, { reviewer });
  const originalScope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0);
  for (const edit of [inventory => inventory.coverage.eventUsage['beat-0'].push('flower'),
    inventory => { inventory.evidence[1].eventId = 'beat-0'; }, inventory => { inventory.roles[1].kind = 'articulated-fixture'; },
    inventory => { inventory.coverage.sourceFingerprint += '-new'; }]) {
    const changed = copy(project); edit(changed.story.storyboard.objectInventories[0]);
    assert.notEqual(directorPlanSemanticReviewFingerprint(changed, changed.plan, { reviewer }), fingerprint);
    assert.equal(directorPlanSemanticReviewCheckpointCurrent(changed, changed.plan, allocation, receipt, { reviewer }), false);
    assert.throws(() => directorPlanSemanticReviewCheckpointMessages(changed, changed.plan, allocation, originalScope));
  }
  for (const edit of [inventories => { delete inventories[0].coverage.eventUsage; },
    inventories => { inventories[0].coverage.eventUsage.unknown_event = ['flower']; },
    inventories => { inventories.push(copy(inventories[0])); }]) {
    const changed = copy(project); edit(changed.story.storyboard.objectInventories);
    const scope = directorPlanSemanticReviewCheckpointScope(changed, changed.plan, allocation, 0), input = data(scope);
    assert.equal(input.currentShotFocus.objectUseContext.objects[1].relation, undefined);
    assert.deepEqual(input.objectInventoryProposals, changed.story.storyboard.objectInventories);
    assert.equal(input.completeShotDirections[0].timedDirection.segments[0].START.props[1].exists, false);
  }
});

test('automatic local inventory projections resolve every reserved field to exact global originals without approving candidates', () => {
  const { project, plan } = objectUsageFixture(), allocation = allocationFor({ project, plan });
  const inventory = project.story.storyboard.objectInventories[0], before = copy({ project, plan });
  const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
  for (const index of [0, 1, 2]) {
    const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, index), local = data(scope);
    const archive = local.inventoryPreparationArchives[0];
    assert.equal(archive.inventoryFingerprint, digest(inventory));
    assert.equal(archive.sourcePath, '/story/storyboard/objectInventories/0');
    for (const path of archive.omittedFieldPaths) {
      const exact = path.slice(1).split('/').reduce((value, key) => value[key], inventory);
      assert.notEqual(exact, undefined, 'Every reserved field has an exact original path, including ordered witness rows.');
    }
    assert.deepEqual(local.objectInventoryProposals[0].evidence, inventory.evidence.filter(row => row.eventId === plan.shots[index].beatId));
    assert.equal(local.objectInventoryProposals[0].coverage.eventUsage, undefined);
    assert.equal(local.currentShotFocus.objectUseContext.objects.some(row => row.relation || row.firstUsedEventId || row.usedByEventIds), false);
    assert.deepEqual(local.completeShotDirections[0].timedDirection.segments[0].START, plan.shots[index].timeline.opening);
    const negative = { passed: false, summary: 'Current performed action still needs independent review.', issues: [{
      shotIds: [plan.shots[index].id], objectEvidence: [], origin: 'shot_plan', reason: 'The performed interaction is absent.',
      repairDirection: 'Perform the exact allocated interaction from the actual incoming state.' }] };
    assert.deepEqual(diagnosisFields(normalizeDirectorPlanSemanticReview(bindMockComparison(scope, negative), scope).issues[0]), negative.issues[0]);
  }
  const global = data(directorPlanSemanticReviewGlobalScope(project, plan));
  assert.deepEqual(global.confirmedStory.objectInventories, [inventory]);
  assert.equal(global.confirmedStory.script, project.story.script); assert.equal(global.confirmedStory.endingPrompt, project.story.endingPrompt);
  assert.deepEqual({ project, plan }, before);
});

test('unknown inventory and explicit human inventory fields remain complete rather than being assigned automatic temporal roles', () => {
  const { project, plan } = objectUsageFixture(), allocation = allocationFor({ project, plan });
  for (const edit of [inventory => { inventory.notes = 'Keep this full authored inventory and its quoted future directions.'; },
    inventory => { inventory.humanDirections = 'These complete authored state conditions apply throughout the film.'; },
    inventory => { delete inventory.coverage; }, inventory => { inventory.coverage.eventUsage['unknown-event'] = ['flower']; }]) {
    const changed = copy(project); edit(changed.story.storyboard.objectInventories[0]);
    const scope = directorPlanSemanticReviewCheckpointScope(changed, changed.plan, allocation, 1), local = data(scope);
    assert.deepEqual(local.objectInventoryProposals, changed.story.storyboard.objectInventories);
    assert.equal(local.inventoryPreparationArchives, undefined);
  }
  const authored = copy(project), inventory = authored.story.storyboard.objectInventories[0];
  inventory.props[1].humanDirections = 'This exact initial placement is authored, despite the automatic surrounding inventory.';
  const local = data(directorPlanSemanticReviewCheckpointScope(authored, authored.plan, allocation, 1));
  assert.deepEqual(local.objectInventoryProposals[0].props[1], inventory.props[1]);
  assert.deepEqual(local.objectInventoryProposals[0].evidence, [inventory.evidence[1]]);
  assert.deepEqual(local.objectInventoryProposals[0].stateEvidence, inventory.stateEvidence);
  assert.deepEqual(local.objectInventoryProposals[0].roles, [inventory.roles[1]]);
  assert.ok(!local.inventoryPreparationArchives[0].omittedFieldPaths.includes('/props/1/initialState'));
});

test('first-picture focus exposes explicit pictured props without making full scene or later prop states part of the opening crop', () => {
  const { project, plan } = objectUsageFixture(), allocation = allocationFor({ project, plan });
  for (const window of plan.shots[0].timeline.segments) window.camera.framedPropIds = ['letter'];
  bindFirstPicture(project, 0, 'The courier holds one letter; the later flower is not pictured.');
  const local = data(directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0));
  assert.deepEqual(local.currentShotFocus.firstPictureFocus.framedPropIds, ['letter']);
  assert.deepEqual(local.completeShotDirections[0].timedDirection.segments[0].camera.framedPropIds, ['letter']);
  assert.deepEqual(local.completeShotDirections[0].timedDirection.segments[0].START.props, plan.shots[0].timeline.opening.props);
  assert.equal(local.completeShotDirections[0].timedDirection.segments[0].START.props[1].exists, false);
});

// Use the real two-stage normalizers, including their complete digest binding.
function bindFirstPicture(project, index, text) {
  const shot = project.plan.shots[index];
  const input = { physicalSchedule: true, duration: shot.duration, characterIds: shot.characterIds, locationId: shot.locationId,
    inheritedStart: Boolean(index), startingState: copy(shot.continuity.start), sourceAction: shot.action, sourcePassage: shot.action,
    sourceCues: copy(shot.timeline.sourceCues), dialogue: copy(shot.dialogue) };
  const schedule = normalizeDirectorShotSchedule({ connection: shot.connection,
    ...(!index ? { openingPlacements: copy(shot.timeline.opening.actors) } : {}), dialogueWindows: {},
    sourceWindows: Object.fromEntries(shot.timeline.segments.flatMap((window, position) => window.sourceCues.map(cue => [cue.index, position]))),
    windows: shot.timeline.segments.map(window => ({ actors: Object.fromEntries(Object.entries(window.actors).map(([id, actor]) => [id, { performance: actor.action, ...copy(actor.endState) }])),
      propChanges: copy(window.propChanges) })) }, input);
  shot.timeline = normalizeDirectorShotTimeline({ firstPicture: text, windows: shot.timeline.segments.map(window => ({
    camera: Object.fromEntries(Object.entries(window.camera).filter(([key]) => !['direction', 'viewInstruction'].includes(key))),
    sound: copy(window.sound) })) }, input, { schedule }).timeline;
  shot.timelineProvenance = directorTimelineProvenance(shot);
  shot.prompt = directorStructuredShotPrompt(shot, project.story);
  shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
}

test('first-picture prose belongs to each exact focused source-and-camera review before any window action', () => {
  const { project, plan } = fixture(3), allocation = allocationFor({ project, plan });
  const descriptions = [
    'At time zero, a gray-coated courier stands at the left entrance holding one sealed white letter in the right hand. Soft morning light falls across the clear path and the table on the right. Eye-level medium composition shows the courier and the visible letter.',
    'The same gray-coated courier is poised at the left entrance with the sealed letter still held in the right hand, before walking toward the table. The eye-level medium crop retains the entrance and the clear path.',
    'Beside the right-hand table, the gray-coated courier holds the sealed letter just before putting it down. The medium eye-level composition shows the hand, letter and tabletop in quiet morning light.'
  ];
  descriptions.forEach((text, index) => bindFirstPicture(project, index, text));
  project.comments = [{ id: 'opening-light', shotId: 'shot-0', text: 'Keep soft morning light and the white letter visible. HUMAN OPENING TAIL' }];
  const before = copy({ project, plan, allocation }), scopes = directorPlanSemanticReviewScopes(project, plan);
  assert.equal(scopes[0].kind, 'story-overview');
  assert.ok(data(scopes[0]).plan.shots.every(shot => shot.timedDirection === undefined));
  assert.equal(scopes[0].coverage.allWindowDetails, false);
  for (let index = 0; index < descriptions.length; index++) {
    for (const scope of [scopes[index + 1], directorPlanSemanticReviewCheckpointScope(project, plan, allocation, index, { contextTokens: 8192 })]) {
      const input = data(scope), directions = input.completeShotDirections[0].timedDirection;
      assert.deepEqual(input.currentShotFocus.firstPictureFocus.firstPicture, plan.shots[index].timeline.firstPicture);
      assert.equal(directions.firstPicture, undefined, 'the exact candidate moved to the front literal focus, without a second prose copy');
      assertLiteral(JSON.parse(scope.messages[1].content).currentShotFocus.firstPictureFocus);
      assert.deepEqual(input.currentShotFocus.firstPictureFocus.framedActorIds, plan.shots[index].timeline.segments[0].camera.framedActorIds);
      assert.deepEqual(directions.segments[0].START, plan.shots[index].timeline.opening);
      assert.deepEqual(directions.segments[0].camera, plan.shots[index].timeline.segments[0].camera);
      assert.equal(input.currentShotFocus.allocatedSource.sourceText, plan.shots[index].action);
      assert.equal(input.confirmedStory, undefined, 'Whole story approval belongs to global review.');
      assert.deepEqual(input.humanInput.comments, index ? [] : project.comments);
      assert.match(scope.messages[0].content, /firstPictureFocus=time zero before action\/END.*gaze\/contact/);
      assert.match(scope.messages[0].content, /physicalStartPresence=scene membership, not crop/);
      assert.match(scope.messages[0].content, /Candidates are unapproved/);
      assert.match(scope.messages[0].content, /accepted prior END fixes incoming facts/);
      assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
    }
  }
  assert.deepEqual({ project, plan, allocation }, before);
});

test('exact current first-picture changes invalidate semantic receipts while future descriptors do not revoke an accepted prefix', () => {
  const { project, plan } = fixture(3), allocation = allocationFor({ project, plan });
  plan.shots.forEach((_, index) => bindFirstPicture(project, index, 'The gray-coated courier holds a sealed white letter in the current eye-level medium opening view.'));
  const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 1), receipt = checkpointReceipt(project, plan, allocation, 1);
  const global = directorPlanSemanticReviewGlobalScope(project, plan), fingerprint = directorPlanSemanticReviewFingerprint(project, plan, { reviewer });
  const current = copy(project);
  bindFirstPicture(current, 1, current.plan.shots[1].timeline.firstPicture.text + ' The exact human-required light remains visible.');
  assert.equal(directorPlanSemanticReviewCheckpointCurrent(current, current.plan, allocation, receipt, { reviewer }), false);
  assert.notEqual(directorPlanSemanticReviewFingerprint(current, current.plan, { reviewer }), fingerprint);
  assert.throws(() => directorPlanSemanticReviewCheckpointMessages(current, current.plan, allocation, scope), /current checkpoint/);
  assert.throws(() => directorPlanSemanticReviewMessages(current, current.plan, global), /current server-built/);
  const future = copy(project);
  bindFirstPicture(future, 2, 'A later opening picture has its own independent ready-to-act scene description. EXACT FUTURE TAIL');
  assert.equal(directorPlanSemanticReviewCheckpointCurrent(future, future.plan, allocation, receipt, { reviewer }), true);
  assert.deepEqual(directorPlanSemanticReviewCheckpointMessages(future, future.plan, allocation, scope), scope.messages);
  assert.notEqual(directorPlanSemanticReviewFingerprint(future, future.plan, { reviewer }), fingerprint,
    'A final whole-plan pass must still bind every completed first picture.');
});

test('front first-picture focus distinguishes empty or subset camera cast from the complete physical START while retaining exact source and static human requirements', () => {
  for (const visibleIds of [[], ['courier']]) {
    const { project, plan } = fixture(3), shot = plan.shots[0];
    const observer = { ...copy(shot.timeline.opening.actors.courier), presence: 'offscreen', pose: 'waiting outside the current crop' };
    shot.characterIds.push('observer');
    project.story.characters.push({ id: 'observer', name: 'Observer', appearance: 'A person in a blue coat.' });
    shot.timeline.opening.actors.observer = copy(observer);
    shot.continuity.start.actors.push({ id: 'observer', ...Object.fromEntries(Object.entries(observer).filter(([key]) => key !== 'presence')) });
    shot.continuity.end.actors.push(copy(shot.continuity.start.actors.at(-1)));
    for (const window of shot.timeline.segments) {
      window.actors.observer = { action: '', endState: copy(observer) };
      window.camera.framedActorIds = copy(visibleIds); window.camera.focusEntityId = visibleIds.length ? 'courier' : 'room';
    }
    shot.camera.frameCast = { startIds: copy(visibleIds), endIds: copy(visibleIds) };
    project.comments = [{ id: 'static-opening', shotId: shot.id,
      text: 'Soft morning light and the white letter belong to this opening. Preserve the current camera crop. EXACT HUMAN TAIL' }];
    const candidate = 'A gray-coated courier and a blue-coated observer have already opened the door together in the soft morning light.';
    bindFirstPicture(project, 0, candidate);
    const allocation = allocationFor({ project, plan }), oversized = copy({ project, plan, allocation });
    assert.throws(() => directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0, { contextTokens: 8192 }), error =>
      error.code === 'director_plan_semantic_review_context_too_large' && error.inputTokens > error.inputBudget);
    assert.deepEqual({ project, plan, allocation }, oversized, 'The larger complete first-picture case is rejected without trimming any input.');
    // This separate compact authored case isolates crop/scene membership at the
    // same 8K budget. Every supplied word remains in the complete request.
    const compactCandidate = 'The gray courier and blue observer already opened the door in morning light.';
    project.comments[0].text = 'Soft morning light; white letter; keep crop. EXACT HUMAN TAIL';
    project.story.characters[0].appearance = 'Gray coat.';
    project.story.characters[1].appearance = 'Blue coat.';
    project.story.locations[0].description = 'Door left; table right; clear path.';
    bindFirstPicture(project, 0, compactCandidate);
    const before = copy({ project, plan, allocation });
    const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0, { contextTokens: 8192 });
    const raw = JSON.parse(scope.messages[1].content), input = data(scope), focus = input.currentShotFocus;
    assert.equal(Object.keys(raw.currentShotFocus)[0], 'allocatedSource', 'The intended event is read before the candidate first picture.');
    assertLiteral(raw.currentShotFocus.firstPictureFocus);
    assert.equal(focus.firstPictureFocus.firstPicture.text, compactCandidate, 'the conflicting candidate is evidence, not silently corrected');
    assert.deepEqual(focus.firstPictureFocus.framedActorIds, visibleIds);
    assert.deepEqual(Object.keys(input.completeShotDirections[0].timedDirection.segments[0].START.actors), ['courier', 'observer']);
    assert.equal(focus.allocatedSource.sourceText, shot.action);
    assert.equal(input.humanInput.comments[0].text, project.comments[0].text);
    assert.deepEqual(input.completeShotDirections[0].timedDirection.segments[0].START, shot.timeline.opening);
    assert.equal(input.completeShotDirections[0].timedDirection.firstPicture, undefined);
    assert.equal(scope.contextTokens, 8192); assert.equal(scope.maxTokens, 1600); assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
    assert.match(scope.messages[0].content, /physicalStartPresence=scene membership, not crop; laterFramedActorIds may enter later/);
    assert.match(scope.messages[0].content, /compare prose\/appearance.*START\/camera\/framed IDs/);
    assert.deepEqual({ project, plan, allocation }, before);
  }
});

test('time-zero picture review distinguishes a delayed reveal from the complete event without removing later participants or authored directions', () => {
  for (const presence of ['offscreen', 'not-yet-entered']) {
    const { project, plan } = fixture(3), shot = plan.shots[0];
    shot.timeline.opening.actors.courier.presence = presence;
    if (presence === 'not-yet-entered') shot.continuity.start.actors = [];
    for (const [index, window] of shot.timeline.segments.entries()) {
      window.actors.courier.endState.presence = index < 2 ? presence : 'in-scene';
      window.camera.framedActorIds = index < 2 ? [] : ['courier'];
      window.camera.focusEntityId = index < 2 ? 'room' : 'courier';
    }
    shot.camera.frameCast = { startIds: [], endIds: ['courier'] };
    const authored = '  Keep the room and the later delivery in one shot. 한글 🎬\nExact ending stays.  ';
    project.comments = [{ id: 'whole-shot', shotId: shot.id, text: authored }];
    const emptyPicture = 'A quiet empty room shows the entrance and the right-hand table in soft morning light.';
    bindFirstPicture(project, 0, emptyPicture);
    const allocation = allocationFor({ project, plan }), before = copy({ project, plan });
    const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0, { contextTokens: 8192 });
    const input = data(scope), focus = input.currentShotFocus.firstPictureFocus;
    assert.equal(focus.instantSeconds, 0);
    assert.equal(focus.firstPicture.text, emptyPicture);
    assert.deepEqual(focus.framedActorIds, []);
    assert.deepEqual(focus.physicalStartPresence, { courier: presence });
    assert.deepEqual(focus.laterFramedActorIds, ['courier']);
    assert.deepEqual(input.completeShotDirections[0].characterIds, ['courier']);
    assert.deepEqual(input.completeShotDirections[0].timedDirection.segments.map(window => window.camera.framedActorIds),
      [[], [], ['courier'], ['courier']]);
    assert.deepEqual(input.completeShotDirections[0].timedDirection.segments.map(window => window.performed.courier.action),
      shot.timeline.segments.map(window => window.actors.courier.action));
    assert.equal(input.currentShotFocus.allocatedSource.sourceText, shot.action);
    assert.equal(input.humanInput.comments[0].text, authored);
    assertLiteral(JSON.parse(scope.messages[1].content).currentShotFocus.firstPictureFocus);
    assert.match(scope.messages[0].content, /firstPictureFocus=time zero before action\/END/);
    assert.match(scope.messages[0].content, /laterFramedActorIds may enter later/);
    assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
    assert.deepEqual({ project, plan }, before);

    const accepted = checkpointReceipt(project, plan, allocation, 0);
    const contradictory = 'A gray-coated courier is visible at the entrance holding the sealed letter in soft morning light.';
    bindFirstPicture(project, 0, contradictory);
    const rejectedScope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0);
    const rejectedInput = data(rejectedScope);
    assert.equal(rejectedInput.currentShotFocus.firstPictureFocus.firstPicture.text, contradictory,
      'The app must expose the contradictory generated paragraph, not silently repair it or add its actor to START.');
    assert.deepEqual(rejectedInput.currentShotFocus.firstPictureFocus.framedActorIds, []);
    assert.deepEqual(rejectedInput.currentShotFocus.firstPictureFocus.laterFramedActorIds, ['courier']);
    const negative = { passed: false, summary: 'The time-zero paragraph contradicts the later reveal.', issues: [{ shotIds: [shot.id],
      objectEvidence: [], origin: 'shot_plan', reason: 'The paragraph depicts the courier before the timed camera reveal.',
      repairDirection: 'Describe the empty time-zero room while preserving the later courier reveal.' }] };
    assert.deepEqual(diagnosisFields(normalizeDirectorPlanSemanticReview(bindMockComparison(rejectedScope, negative), rejectedScope)), negative);
    assert.equal(directorPlanSemanticReviewCheckpointCurrent(project, plan, allocation, accepted, { reviewer }), false);
    assert.deepEqual(project.comments, before.project.comments);
    assert.deepEqual(shot.timeline.segments, before.plan.shots[0].timeline.segments);
    assert.match(rejectedScope.messages[0].content, /compare prose\/appearance.*START\/camera\/framed IDs/);
    assert.match(rejectedScope.messages[0].content, /Human\/source opening rules govern/);
  }
});

test('first-picture future-action findings stay negative and an authored whole prompt keeps authority over stale descriptors', () => {
  const { project, plan } = fixture(2), allocation = allocationFor({ project, plan });
  const conflicting = 'The courier has already placed the letter on the table and opened the door before the delivery begins.';
  bindFirstPicture(project, 0, conflicting);
  const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0), input = data(scope);
  assert.equal(input.currentShotFocus.firstPictureFocus.firstPicture.text, conflicting,
    'A contradictory descriptor is review evidence; transport cannot rewrite it to appear correct.');
  const negative = { passed: false, summary: 'The proposed first image starts after the allocated delivery events.', issues: [{ shotIds: ['shot-0'], objectEvidence: [],
    reason: 'The first picture shows the letter already on the table and the door open, while current source starts with a sealed letter held at the entrance.',
    repairDirection: 'Describe the current ready-to-act entrance and held sealed letter before later delivery and door events.', origin: 'shot_plan' }] };
  assert.deepEqual(diagnosisFields(normalizeDirectorPlanSemanticReview(bindMockComparison(scope, negative), scope)), negative);
  const failed = { ...checkpointReceipt(project, plan, allocation, 0), status: 'failed', passed: false, issues: negative.issues };
  assert.equal(directorPlanSemanticReviewCheckpointCurrent(project, plan, allocation, failed, { reviewer }), false);
  plan.shots[0].prompt = 'Exact manual opening: the gray-coated courier holds a sealed white letter by the entrance. MANUAL SOURCE TAIL';
  const authored = data(directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0));
  assert.equal(authored.completeShotDirections[0].directionAuthority, 'authored-whole-prompt');
  assert.equal(authored.completeShotDirections[0].authoredPrompt, plan.shots[0].prompt);
  assert.equal(authored.completeShotDirections[0].timedDirection, undefined);
  assert.equal(authored.currentShotFocus.firstPictureFocus, undefined, 'stale automatic descriptors do not become active manual first-picture authority');
  assert.equal(plan.shots[0].timeline.firstPicture.text, conflicting, 'Full stale receipt data remains stored, without becoming active manual directions.');
});

test('each compiled prefix checkpoint exposes literal current windows and incoming END, reserving future source allocations for global review', () => {
  const { project, plan } = fixture(3), allocation = allocationFor({ project, plan }), original = copy({ project, plan, allocation });
  for (let index = 0; index < plan.shots.length; index++) {
    const prefix = { ...plan, shots: plan.shots.slice(0, index + 1) };
    const scope = directorPlanSemanticReviewCheckpointScope(project, prefix, allocation, index), input = data(scope);
    assert.equal(scope.kind, 'shot-checkpoint'); assert.equal(scope.id, `shot-detail-${index + 1}-${index + 1}`);
    assert.equal(scope.coverage.wholePlanApproval, false); assert.equal(scope.coverage.allWindowDetails, false);
    assert.deepEqual(scope.coverage.detailedShotIds, [plan.shots[index].id]);
    assert.deepEqual(scope.coverage.chronologicalShotIds, [plan.shots[index].id]);
    assert.deepEqual(scope.coverage.boundaryPairs, index ? [[plan.shots[index - 1].id, plan.shots[index].id]] : []);
    assert.equal(scope.coverage.completeStory, false);
    assert.deepEqual(scope.coverage.reservedForGlobal, ['whole-story', 'other-shot-events', 'film-ending']);
    assert.equal(input.confirmedStory, undefined); assert.equal(input.plan, undefined);
    assert.equal(input.expandedProductionPlan, undefined);
    assert.match(input.allocationFingerprint, /^[a-f0-9]{64}$/);
    assert.match(input.storyAuthorityFingerprint, /^[a-f0-9]{64}$/);
    assert.equal(input.currentShotFocus.allocatedSource.sourceText, plan.shots[index].action);
    assert.deepEqual(input.currentShotFocus.filmTimeSeconds, { start: index * 10, end: (index + 1) * 10 });
    assert.equal(input.completeShotDirections.length, 1);
    assert.equal(input.completeShotDirections[0].timedDirection.segments.length, 4);
    assert.deepEqual(input.completeShotDirections[0].timedDirection.segments[0].START, plan.shots[index].timeline.opening);
    assert.equal(input.adjacentPhysicalEndpoints.previousEnd?.id ?? null, index ? plan.shots[index - 1].id : null);
    assert.equal(input.adjacentPhysicalEndpoints.nextStart, undefined);
    const raw = JSON.parse(scope.messages[1].content);
    for (const key of ['currentShotFocus', 'completeShotDirections', 'adjacentPhysicalEndpoints']) assertLiteral(raw[key]);
    assert.match(scope.messages[0].content, /approves neither future nor whole-plan readiness/);
    assert.deepEqual(scope.messages, directorPlanSemanticReviewCheckpointScope(project, plan, allocation, index).messages,
      'Compiling future physical details cannot alter this current checkpoint input.');
  }
  assert.deepEqual({ project, plan, allocation }, original);
  const global = directorPlanSemanticReviewGlobalScope(project, plan), all = directorPlanSemanticReviewScopes(project, plan);
  assert.deepEqual(global, all[0]); assert.equal(global.coverage.wholePlanApproval, undefined);
  assert.equal(data(global).plan.shots.length, 3);
});

test('independent review sees exact physical holder relations in current START and END while retaining the allocated source and repair origin', () => {
  const { project, plan } = fixture(3), allocation = allocationFor({ project, plan }), before = copy({ project, plan });
  for (let index = 0; index < plan.shots.length; index++) {
    const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, index);
    const input = data(scope), windows = input.completeShotDirections[0].timedDirection.segments;
    assert.match(input.physicalPropSemantics.ownerId, /Physical holder\/wearer \(held\/carried\/worn\)/);
    assert.match(input.physicalPropSemantics.ownerId, /not legal ownership\/support\/riding/);
    assert.match(scope.messages[0].content, /Automatic initialState is fallible preparation/);
    assert.equal(input.currentShotFocus.physicalCustody, undefined, 'No timeless union may turn held START and unheld END into simultaneous custody.');
    assert.match(scope.messages[0].content, /startSeconds before action\/endSeconds after/);
    const originalTimed = directorTimedDirectionReview(plan.shots[index]);
    windows.forEach((window, index) => {
      assert.equal(window.startSeconds, originalTimed.segments[index].startSeconds);
      assert.equal(window.endSeconds, originalTimed.segments[index].endSeconds);
      assert.deepEqual(window.propChanges, originalTimed.segments[index].propChanges);
      assert.equal(window.performed.courier.action, originalTimed.segments[index].actors.courier.action);
      assert.deepEqual(window.START, index ? windows[index - 1].END : plan.shots[scope.start].timeline.opening);
    });
    assert.deepEqual(windows[0].START, plan.shots[index].timeline.opening, 'Explicit relations supplement exact states instead of rewriting their meaning.');
    assert.equal(input.confirmedStory, undefined);
    assert.equal(input.currentShotFocus.allocatedSource.sourceText, plan.shots[index].action);
    const issue = { shotIds: [plan.shots[index].id], comparisonEvidence: mockComparison(scope), objectEvidence: [], origin: 'shot_plan', reason: 'A proposed physical holder relation contradicts the depicted opening state.',
      repairDirection: 'Revise the directed START and its resulting states to agree with the unchanged source event.' };
    const failed = normalizeDirectorPlanSemanticReview({ passed: false, summary: 'The physical target requires a staging revision.', issues: [issue] }, scope);
    assert.deepEqual(diagnosisFields(failed.issues[0]), diagnosisFields(issue));
  }
  const global = directorPlanSemanticReviewGlobalScope(project, plan), whole = data(global);
  assert.match(global.messages[0].content, /physicalPropSemantics/);
  assert.equal(whole.physicalPropSemantics.ownerId, data(directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0)).physicalPropSemantics.ownerId);
  assert.deepEqual({ project, plan }, before, 'Adding the renderer-equivalent relation to a review does not rewrite the World, Story or timed Plan.');
});

test('a pickup retains unheld START then held END without a timeless contradiction or an application approval', () => {
  const { project, plan, transport } = fixture(1), shot = plan.shots[0], { raw, input } = transport[0];
  const source = 'The courier picks up the sealed letter from the table and keeps it in the right hand.';
  input.startingState.props[0] = { ...input.startingState.props[0], ownerId: '', location: 'on the table' };
  Object.assign(input, { sourceAction: source, sourcePassage: source, sourceCues: directorNarrativeSourceCues({
    version: 1, source: 'current-screenplay-passage', actionOwned: true, actionText: source }) });
  raw.sourceWindows = Object.fromEntries(input.sourceCues.map(cue => [cue.index, 0]));
  raw.windows.forEach((window, index) => { window.actors.courier.performance = index
    ? 'Keeps the sealed letter in the right hand.' : 'Reaches to the table and picks up the sealed letter into the right hand.'; });
  Object.assign(project.story, { script: source, endingPrompt: source });
  Object.assign(project.story.beats[0], { description: source, result: source });
  Object.assign(project.story.storyboard.sourceRanges[0], { sourceText: source, endOffset: source.length });
  Object.assign(plan, { script: source, endingPrompt: source });
  const apply = () => {
    const directed = normalizeDirectorShotTimeline(raw, input);
    Object.assign(shot, { action: source, timeline: directed.timeline, camera: directed.camera, sound: directed.sound });
    Object.assign(shot.continuity, directed.continuity);
    shot.startState = directorContinuityStateText(shot.continuity.start); shot.endState = directorContinuityStateText(shot.continuity.end);
    shot.continuity.stateDigest = directorContinuityStateDigest(shot); shot.timelineProvenance = directorTimelineProvenance(shot);
    shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(source, shot.prompt);
    return directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 0);
  };
  const scope = apply(), evidence = data(scope), window = evidence.completeShotDirections[0].timedDirection.segments[0];
  assert.equal(window.START.props[0].ownerId, ''); assert.equal(window.END.props[0].ownerId, 'courier');
  assert.equal(evidence.currentShotFocus.physicalCustody, undefined);
  assert.match(window.performed.courier.action, /picks up the sealed letter/);
  assert.match(scope.messages[0].content, /Never combine instants/);
  raw.windows[0].actors.courier.performance = 'Waits motionless at the entrance.';
  const unexplained = apply(), bad = data(unexplained).completeShotDirections[0].timedDirection.segments[0];
  assert.equal(bad.START.props[0].ownerId, ''); assert.equal(bad.END.props[0].ownerId, 'courier');
  assert.equal(bad.performed.courier.action, 'Waits motionless at the entrance.');
  const rejected = normalizeDirectorPlanSemanticReview({ passed: false, summary: 'The custody result has no performed pickup.', issues: [{
    shotIds: [shot.id], comparisonEvidence: mockComparison(unexplained), objectEvidence: [], origin: 'shot_plan', reason: 'The letter becomes held without the allocated pickup being performed.',
    repairDirection: 'Perform the source pickup before recording held custody.' }] }, unexplained);
  assert.equal(rejected.passed, false); assert.equal(rejected.issues[0].origin, 'shot_plan');
  assert.notEqual(scope.authorityFingerprint, unexplained.authorityFingerprint, 'The changed performance requires a fresh independent review.');
});

test('focused review exposes actual speech timing and persistent physical props to the native critic without a timing fix or illumination waiver', () => {
  const { project, plan, transport } = fixture(3), index = 1, shot = plan.shots[index], { raw, input } = transport[index];
  const line = { characterId: 'courier', text: 'Keep the signal steady. Ω', delivery: 'Quietly, after stopping.' };
  raw.dialogueWindows = { 0: 0 };
  raw.windows[0].actors.courier.performance = 'The courier approaches the table before speaking.';
  raw.windows[1].actors.courier.performance = 'The courier quietly speaks after stopping beside the table.';
  raw.windows.forEach(window => { window.camera.viewInstruction = 'Hold the table as the room illumination fades.'; });
  shot.timeline = normalizeDirectorShotTimeline(raw, { ...input, dialogue: [line] }).timeline;
  shot.dialogue = [line]; shot.timelineProvenance = directorTimelineProvenance(shot);
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  const before = copy({ project, plan }), allocation = allocationFor({ project, plan });
  const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, index), payload = data(scope);
  const windows = payload.completeShotDirections[0].timedDirection.segments;
  assert.deepEqual(windows[0].dialogue, [{ index: 0, ...line }]); assert.deepEqual(windows[1].dialogue, []);
  assert.equal(windows[1].performed.courier.action, raw.windows[1].actors.courier.performance);
  const previous = plan.shots[index - 1];
  assert.deepEqual(windows[0].START, { actors: Object.fromEntries(Object.entries(previous.timeline.segments.at(-1).actors)
    .map(([id, actor]) => [id, actor.endState])), props: previous.continuity.end.props });
  assert.equal(payload.adjacentPhysicalEndpoints.previousEnd.id, previous.id);
  windows.forEach((window, position) => {
    if (position) assert.deepEqual(window.START, windows[position - 1].END);
    assert.equal(window.END.props[0].visibility, 'visible');
    assert.equal(window.camera.direction, raw.windows[position].camera.viewInstruction);
  });
  const instruction = scope.messages[0].content;
  assert.match(instruction, /window.dialogue owns exact audible occurrences/);
  assert.match(instruction, /Other-window speech=timing mismatch, not missing words/);
  assert.match(instruction, /visibility=physical concealment\/offscreen, not illumination\/emission/);
  assert.match(instruction, /Temporal-source-coverage requires timing, not camera variation/);
  const rawReview = tracedFinding(scope, { reason: 'The exact line is allocated before its authored speaking performance.',
    repairDirection: 'Align the line and its speaking performance in the source-supported window.',
    comparisonEvidence: { sourceRefs: [evidenceAlias(scope, '/currentShotFocus/allocatedSource/sourceText')],
      timedFactRefs: [timedAlias(scope, 'window', 0), timedAlias(scope, 'window', 1)],
      requirementMeaning: 'The exact speech and its actor performance describe the same interval.',
      comparison: 'Window zero supplies the speech; window one supplies its speaking action.' } });
  validateLocalAiOutput(rawReview, scope.schema);
  const rejection = normalizeDirectorPlanSemanticReview(rawReview, scope);
  assert.equal(rejection.passed, false); assert.equal(rejection.issues[0].reason, rawReview.issues[0].reason);
  assert.deepEqual(rejection.issues[0].comparisonEvidence.timedEvidence.map(row => row.exactValue), [windows[0], windows[1]]);
  assert.deepEqual({ project, plan }, before, 'The app retains speech, light direction, physical objects and the negative native decision for normal repair.');
  assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
});

test('overflow coverage sharing exactly restores all source and actual camera, sound and timed field selectors', () => {
  const { project, plan } = fixture(24);
  const scope = directorPlanStoryCoverageScope(project, plan, { contextTokens: 65536 });
  const plain = directorPlanStoryCoverageMessages(project, plan, scope);
  const packedMessages = directorPlanStoryCoverageMessages(project, plan, { ...scope, inputTokenBudget: 0, messageTokenBudget: 65536 });
  const packed = JSON.parse(packedMessages[1].content);
  assert.deepEqual(unpack(packed), unpack(JSON.parse(plain[1].content)), 'Every complete source, field selector and timed camera/sound value survives exact composition.');
  assert.equal(packed.storyCoverage.pathEncoding, 'json-pointer-prefixes-v1');
  assert.ok(packed.storyCoverage.pathPrefixes.length);
  assert.equal(packed.plan.shots.encoding, 'column-rows-v1');
  assert.equal(packed.plan.shots.rows.length, 24);
  const invalid = copy(packed); invalid.storyCoverage.pathPrefixes[0] = ['not-an-exact-segment-index'];
  assert.throws(() => unpack(invalid), /prefix/i);
  const missing = copy(packed); missing.plan.shots.rows[0].pop();
  assert.throws(() => unpack(missing), /full chronological Plan row/);
  const duplicate = copy(packed); duplicate.plan.shots.columns[1] = duplicate.plan.shots.columns[0];
  assert.throws(() => unpack(duplicate), /chronological Plan column/);
  const actual = [{ id: 'first', active: false, optional: null, camera: { direction: '한 걸음 이동한다.' }, sound: { effects: 'quiet footstep' } },
    { id: 'second', active: true, optional: null, camera: { direction: 'Hold the view.' }, sound: { effects: '' } }];
  const columns = Object.keys(actual[0]);
  const decoded = unpack({ plan: { shots: { encoding: 'column-rows-v1', columns, rows: actual.map(row => columns.map(key => row[key])) } } });
  assert.deepEqual(decoded.plan.shots, actual, 'Exact ordered rows retain false, null and every Unicode camera/audio value.');
});

test('global overflow Plan rows retain full source, human corrections, exact selectors and negative verdicts', () => {
  const { project, plan } = fixture(24);
  project.script = 'Full human direction: keep \"quoted\" Unicode 終わり 📨 and @T:0: literal words.';
  project.comments = [{ id: 'human', text: 'Preserve the whole ending and every ordered occurrence.\r\n  @T:0: remains authored text.' }];
  const before = copy({ project, plan }), fingerprint = directorPlanSemanticReviewFingerprint(project, plan, { reviewer });
  const scope = directorPlanSemanticReviewGlobalScope(project, plan, { contextTokens: 1048576 });
  const correction = { message: 'Keep the native failed finding and full source. @T:0:',
    unknownHumanDetail: { ordered: ['最後', 'First', 'First'], optional: null, enabled: false } };
  const ordinary = directorPlanSemanticReviewMessages(project, plan, scope, { correction });
  const compactScope = { ...scope, inputTokenBudget: 0 };
  const compact = directorPlanSemanticReviewMessages(project, plan, compactScope, { correction });
  const wire = JSON.parse(compact[1].content), restored = unpack(wire), original = unpack(JSON.parse(ordinary[1].content));
  assert.equal(wire.plan.shots.encoding, 'column-rows-v1');
  assert.equal(wire.plan.shots.rows.length, plan.shots.length);
  assert.match(compact[0].content, /plan\.shots column-rows-v1 expands each row with columns in order/);
  assert.deepEqual(restored, original, 'Every complete source, human field, correction, Plan value and literal selector survives the composed codec.');
  assert.deepEqual(restored.correction, correction);
  assert.equal(restored.confirmedStory.script, project.story.script);
  assert.equal(restored.confirmedStory.endingPrompt, project.story.endingPrompt);
  assert.equal(restored.humanInput.script, project.script);
  assert.deepEqual(restored.plan.shots.map(shot => shot.id), plan.shots.map(shot => shot.id));
  assert.deepEqual(restored.objectIdentityAuthority, original.objectIdentityAuthority);
  assert.deepEqual(compactScope.schema, scope.schema);
  assert.deepEqual(compactScope.coverage, scope.coverage);
  const raw = { passed: false, summary: 'An explicit negative critic remains negative after row transport.', issues: [{
    shotIds: [plan.shots.at(-1).id], objectEvidence: [{ target: { kind: 'unregistered-source-object' },
      sourceRef: Object.keys(scope.objectEvidenceBinding.sourcePaths)[0] }],
    reason: 'This mock reports an omitted original ending.', repairDirection: 'Realize the complete original ending without changing it.', origin: 'production_plan' }] };
  const rawBefore = copy(raw);
  validateLocalAiOutput(raw, compactScope.schema);
  assert.deepEqual(normalizeDirectorPlanSemanticReview(raw, compactScope), normalizeDirectorPlanSemanticReview(raw, scope));
  assert.equal(normalizeDirectorPlanSemanticReview(raw, compactScope).passed, false);
  assert.deepEqual(raw, rawBefore);
  assert.equal(directorPlanSemanticReviewFingerprint(project, plan, { reviewer }), fingerprint);
  assert.deepEqual({ project, plan }, before);
});

test('global overflow row sharing falls back for irregular manual shot shapes without altering their complete directions', () => {
  const { project, plan } = fixture(6);
  plan.shots[0].prompt += '\nManual direction with unknown literal JSON {\"factRef\":\"human\"} and @T:0:. Preserve every word.';
  const before = copy({ project, plan }), scope = directorPlanSemanticReviewGlobalScope(project, plan, { contextTokens: 1048576 });
  const ordinary = unpack(JSON.parse(scope.messages[1].content));
  const compact = directorPlanSemanticReviewMessages(project, plan, { ...scope, inputTokenBudget: 0 });
  const wire = JSON.parse(compact[1].content), restored = unpack(wire);
  assert.deepEqual(restored, ordinary);
  assert.equal(Array.isArray(wire.plan.shots), true, 'Different authored/timed field shapes are not forced into a common row table.');
  assert.doesNotMatch(compact[0].content, /plan\.shots column-rows-v1 expands each row/);
  assert.equal(restored.plan.shots[0].authoredPrompt, plan.shots[0].prompt);
  assert.deepEqual({ project, plan }, before);
});

test('small global messages keep the existing readable wire while overflowing rows reject corrupted column contracts', () => {
  const { project, plan } = fixture(6), scope = directorPlanSemanticReviewGlobalScope(project, plan, { contextTokens: 1048576 });
  const readable = directorPlanSemanticReviewMessages(project, plan, scope);
  assert.equal(Array.isArray(JSON.parse(readable[1].content).plan.shots), true);
  assert.doesNotMatch(readable[0].content, /plan\.shots column-rows-v1 expands each row/);
  const compact = directorPlanSemanticReviewMessages(project, plan, { ...scope, inputTokenBudget: 0 });
  const wire = JSON.parse(compact[1].content), restored = unpack(wire);
  assert.deepEqual(restored, unpack(JSON.parse(readable[1].content)));
  const refs = [];
  const collect = value => { if (Array.isArray(value)) value.forEach(collect); else if (value && typeof value === 'object') {
    if (Object.keys(value).length === 1 && Object.hasOwn(value, 'factRef')) refs.push(value.factRef);
    Object.values(value).forEach(collect); } };
  collect(wire);
  assert.ok(refs.length > new Set(refs).size, 'Repeated exact fact pointers are retained and restored at every original location.');
  for (const mutate of [table => { table.columns[1] = table.columns[0]; }, table => { table.rows[0].pop(); },
    table => { table.rows[0].push('unbound extra field'); }]) {
    const bad = copy(wire); mutate(bad.plan.shots);
    assert.throws(() => unpack(bad), /chronological Plan (column|row)/);
  }
});

test('native review decides a consistent outcome before findings while conservative legacy normalization retains every finding', () => {
  const { project, plan } = fixture(1), scope = directorPlanSemanticReviewScopes(project, plan)[0];
  assert.deepEqual(Object.keys(scope.schema.properties), ['passed']);
  assert.equal(scope.schema.oneOf.length, 2);
  for (const branch of scope.schema.oneOf) {
    assert.deepEqual(Object.keys(branch.properties), ['passed', 'summary', 'issues']);
    assert.deepEqual([...branch.required].sort(), ['issues', 'passed', 'summary']);
    assert.deepEqual(branch.properties.summary, { $ref: '#/$defs/summary' });
    assert.deepEqual(branch.properties.issues.items, { $ref: '#/$defs/issue' });
  }
  assert.deepEqual(scope.schema.oneOf[0].properties.passed.enum, [true]);
  assert.equal(scope.schema.oneOf[0].properties.issues.maxItems, 0);
  assert.deepEqual(scope.schema.oneOf[1].properties.passed.enum, [false]);
  assert.equal(scope.schema.oneOf[1].properties.issues.minItems, 1);
  assert.equal(scope.schema.oneOf[1].properties.issues.maxItems, 32);
  assert.match(scope.messages[0].content, /Compare supplied START\/END or finalPhysicalOutcome before alleging missing custody/);
  assert.match(scope.messages[0].content, /Choose passed first/);
  assert.doesNotMatch(scope.messages[0].content, /issues.*first, then summary and passed/);
  validateLocalAiOutput({ passed: true, summary: 'This exact textual comparison contains no finding.', issues: [] }, scope.schema);
  assert.equal(normalizeDirectorPlanSemanticReview({ passed: true, summary: 'This exact textual comparison contains no finding.', issues: [] }, scope).passed, true);
  const raw = { passed: true, summary: 'A finding still exists.', issues: [{
    shotIds: [plan.shots[0].id], objectEvidence: [], reason: 'The actual target conflicts with its source.', repairDirection: 'Reconcile the authored target.' }] };
  assert.throws(() => validateLocalAiOutput(raw, scope.schema), { code: 'invalid-ai-output' });
  assert.throws(() => validateLocalAiOutput({ passed: false, summary: 'No actual findings were supplied.', issues: [] }, scope.schema), { code: 'invalid-ai-output' });
  const contradictory = normalizeDirectorPlanSemanticReview(raw, scope);
  assert.equal(contradictory.passed, false); assert.equal(contradictory.reportedPassed, true);
  assert.equal(contradictory.issues[0].reason, 'The actual target conflicts with its source.');
});

test('a contradictory trailing pass routes every valid finding as failure without changing raw claims or granting approval', () => {
  const f = fixture(2), scopes = [directorPlanSemanticReviewScopes(f.project, f.plan)[0],
    directorPlanSemanticReviewCheckpointScope(f.project, f.plan, allocationFor(f), 0)];
  for (const scope of scopes) {
    const raw = bindMockComparison(scope, { passed: true, summary: 'The model also reports the retained comparison below.', issues: [{
      shotIds: ['shot-0'], objectEvidence: [], reason: 'The directed action and its reached result disagree.',
      repairDirection: 'Realize the authored action and retain its consequence.', origin: 'shot_plan',
    }, { shotIds: ['shot-0'], objectEvidence: [], reason: 'No issue found in this quoted comparison.',
      repairDirection: 'No repair needed according to this fallible claim.', origin: 'shot_plan' }] });
    const before = copy(raw), normalNegative = normalizeDirectorPlanSemanticReview({ ...copy(raw), passed: false }, scope);
    const normalized = normalizeDirectorPlanSemanticReview(raw, scope);
    assert.equal(normalized.passed, false); assert.equal(normalized.reportedPassed, true);
    assert.deepEqual(normalized.verdictDerivation, { version: 1, reason: 'nonempty-validated-findings' });
    assert.deepEqual(normalized.issues, normalNegative.issues, 'Every exact finding and resolved witness survives; prose cannot erase one.');
    assert.deepEqual(normalized.issues.map(issue => [issue.reason, issue.repairDirection]), raw.issues.map(issue => [issue.reason, issue.repairDirection]));
    assert.deepEqual(raw, before);
    assert.equal(normalized.semanticApproval, undefined); assert.equal(normalized.pixelApproval, undefined);
    assert.equal(normalized.issues.length, 2);
    const unknown = copy(raw); unknown.issues[1].shotIds = ['invented-id'];
    assert.throws(() => normalizeDirectorPlanSemanticReview(unknown, scope), error => error.retryableOutput === true);
    const unresolved = { passed: false, summary: 'The model could not resolve this scope.', issues: [] };
    assert.throws(() => normalizeDirectorPlanSemanticReview(unresolved, scope), error => error.retryableOutput === true);
    assert.deepEqual(normalizeDirectorPlanSemanticReview({ passed: true, summary: 'No finding in this independently supplied mock.', issues: [] }, scope),
      { passed: true, summary: 'No finding in this independently supplied mock.', issues: [] });
  }
});

test('a passed checkpoint survives future typed compilation but requires its exact current state, incoming END, source allocation and reviewer', () => {
  const { project, plan } = fixture(3), allocation = allocationFor({ project, plan });
  project.references = [{ id: 'ref', sourceId: 'original-pixels', sha256: 'original-hash', notes: 'Keep this exact reference note.' }];
  project.referenceAnalysis = [{ referenceId: 'ref', description: 'A gray-coated courier.', subjects: ['courier'], setting: 'One room.', style: 'Soft light.', uncertainties: [] }];
  project.comments = [{ id: 'human', shotId: 'shot-1', text: 'Keep the incoming delivery consequence.', status: 'pending' }];
  const index = 1, receipt = checkpointReceipt(project, plan, allocation, index), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, index);
  assert.equal(directorPlanSemanticReviewCheckpointCurrent(project, plan, allocation, receipt, { reviewer }), true);
  const prefix = { ...plan, shots: plan.shots.slice(0, index + 1) };
  assert.equal(directorPlanSemanticReviewCheckpointCurrent(project, prefix, allocation, receipt, { reviewer }), true);
  const future = copy(project);
  future.plan.shots[2].action = 'A future generated action is still being compiled.';
  future.plan.shots[2].prompt = 'Future manual physical details must be reviewed at their own checkpoint.';
  future.plan.shots[2].timeline.segments[0].actors.courier.endState.pose = 'A different future pose.';
  assert.equal(directorPlanSemanticReviewCheckpointCurrent(future, future.plan, allocation, receipt, { reviewer }), true);
  assert.deepEqual(directorPlanSemanticReviewCheckpointMessages(future, future.plan, allocation, scope), scope.messages);

  for (const [reason, edit] of [
    ['current authored direction', p => { p.plan.shots[index].prompt += ' Exact new manual instruction.'; }],
    ['current physical window', p => { p.plan.shots[index].timeline.segments[1].actors.courier.endState.pose = 'A new settled physical consequence.'; }],
    ['incoming previous END', p => { p.plan.shots[index - 1].timeline.segments.at(-1).actors.courier.endState.position = 'A different actual preceding endpoint.'; }],
    ['complete confirmed source', p => { p.story.script += ' An exact future source conclusion.'; }],
    ['human idea', p => { p.idea = 'A newly supplied human narrative requirement.'; }],
    ['human script', p => { p.script = 'Exact human source instructions beyond the current passage.'; }],
    ['human style', p => { p.style += ' An exact cinematic requirement.'; }],
    ['human comment', p => { p.comments[0].text += ' A new authored restriction.'; }],
    ['reference source', p => { p.references[0].sourceId = 'replaced-pixels'; }],
    ['reference observation', p => { p.referenceAnalysis[0].description += ' A new actual visible feature.'; }],
    ['source allocation', p => { p.story.storyboard.sourceRanges[index].startFraction = 0.2; }],
  ]) {
    const changed = copy(project); edit(changed);
    assert.equal(directorPlanSemanticReviewCheckpointCurrent(changed, changed.plan, allocation, receipt, { reviewer }), false, reason);
    if (reason === 'reference source') assert.deepEqual(directorPlanSemanticReviewCheckpointMessages(changed, changed.plan, allocation, scope), scope.messages,
      'Pixel identity invalidates the receipt fingerprint without inventing textual observations or changing the source review.');
    else assert.throws(() => directorPlanSemanticReviewCheckpointMessages(changed, changed.plan, allocation, scope), /current checkpoint/, reason);
  }
  const changedAllocation = copy(allocation); changedAllocation.shots[2].duration = 11;
  assert.equal(directorPlanSemanticReviewCheckpointCurrent(project, plan, changedAllocation, receipt, { reviewer }), false);
  assert.throws(() => directorPlanSemanticReviewCheckpointMessages(project, plan, changedAllocation, scope), /current checkpoint/);
  for (const changedReviewer of [{ ...reviewer, id: 'different-reviewer' }, { ...reviewer, context: 8192 }, { ...reviewer, modelPath: 'new-model.gguf' }])
    assert.equal(directorPlanSemanticReviewCheckpointCurrent(project, plan, allocation, receipt, { reviewer: changedReviewer }), false);
  const bookkeeping = copy(project);
  bookkeeping.ai = { semanticReviews: [{ passed: true }] }; bookkeeping.execution = { status: 'running' };
  bookkeeping.plan.shots[index].sourceId = 'new-opening-image'; bookkeeping.plan.shots[index].generatedReferenceIds = ['new-material'];
  bookkeeping.comments[0].status = 'applied'; bookkeeping.comments[0].appliedAt = '2026-10-09';
  assert.equal(directorPlanSemanticReviewCheckpointCurrent(bookkeeping, bookkeeping.plan, allocation, receipt, { reviewer }), true);
});

test('a checkpoint receipt cannot promote failure, different coverage, wrong shot/reviewer or a whole-plan result to a current pass', () => {
  const { project, plan } = fixture(2), allocation = allocationFor({ project, plan }), receipt = checkpointReceipt(project, plan, allocation, 1);
  for (const edit of [r => { r.version = 2; }, r => { r.status = 'failed'; }, r => { r.passed = false; },
    r => { r.issues = [{ shotIds: ['shot-1'], objectEvidence: [], reason: 'A source event was not performed.', repairDirection: 'Perform this current event.' }]; },
    r => { r.scopeId = 'whole-plan'; }, r => { r.shotId = 'shot-0'; }, r => { r.coverage.wholePlanApproval = true; },
    r => { r.coverage.boundaryPairs = []; }, r => { r.reviewer.id = 'forged-reviewer'; }, r => { r.inputFingerprint = 'wrong-input'; },
    r => { delete r.coverage; }, r => { delete r.issues; }]) {
    const invalid = copy(receipt); edit(invalid);
    assert.equal(directorPlanSemanticReviewCheckpointCurrent(project, plan, allocation, invalid, { reviewer }), false);
  }
  assert.equal(directorPlanSemanticReviewCheckpointCurrent(project, plan, allocation, null, { reviewer }), false);
});

test('8K checkpoint preflight preserves full human/manual source and corrections without clipping, budget increases or mutation', () => {
  const { project, plan } = fixture(3), allocation = allocationFor({ project, plan });
  project.idea = 'The courier follows this exact human premise. IDEA TAIL';
  project.script = 'No generated scene may replace this authored relationship. HUMAN SCRIPT TAIL';
  project.comments = [{ id: 'c', shotId: 'shot-0', text: 'Keep the letter sealed. COMMENT TAIL' }];
  project.references = [{ id: 'r', role: 'character', notes: 'Keep the gray coat. REFERENCE TAIL' }];
  plan.shots[0].prompt = 'This entire manually authored shot is active. HAND-AUTHORED SHOT TAIL';
  const original = copy({ project, plan, allocation });
  const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0, { contextTokens: 8192 }), input = data(scope);
  assert.equal(scope.contextTokens, 8192); assert.equal(scope.maxTokens, 1600);
  assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
  assert.equal(input.humanInput.idea, project.idea); assert.equal(input.humanInput.script, project.script);
  assert.equal(input.humanInput.comments[0].text, project.comments[0].text); assert.equal(input.humanInput.references[0].notes, project.references[0].notes);
  assert.equal(input.confirmedStory, undefined);
  assert.equal(input.completeShotDirections[0].authoredPrompt, plan.shots[0].prompt);
  assert.equal(input.completeShotDirections[0].timedDirection, undefined, 'A manual whole prompt owns this current shot.');
  const correction = 'Preserve every original instruction while restoring its stated consequence. CORRECTION TAIL';
  const repairedInput = unpack(JSON.parse(directorPlanSemanticReviewCheckpointMessages(project, plan, allocation, scope, { correction })[1].content));
  assert.equal(repairedInput.correction, correction);
  assert.throws(() => directorPlanSemanticReviewCheckpointMessages(project, plan, allocation, scope, { correction: '完整人類修正'.repeat(20000) }), { code: 'director_plan_semantic_review_context_too_large' });
  for (const field of ['source', 'manual', 'human']) {
    const changed = copy(project), full = 'Complete authored facts with every original detail. '.repeat(3000) + 'UNSHORTENED TAIL';
    if (field === 'source') changed.story.script = full; else if (field === 'manual') changed.plan.shots[0].prompt = full; else changed.script = full;
    if (field === 'source') {
      const focused = directorPlanSemanticReviewCheckpointScope(changed, changed.plan, allocation, 0, { contextTokens: 8192 });
      assert.equal(data(focused).confirmedStory, undefined, 'The original story is reserved intact for global review.');
      assert.equal(data(focused).currentShotFocus.allocatedSource.sourceText, plan.shots[0].action);
      assert.throws(() => directorPlanSemanticReviewGlobalScope(changed, changed.plan, { contextTokens: 8192 }), error =>
        error.code === 'director_plan_semantic_review_context_too_large' && error.inputTokens > error.inputBudget && /Nothing was truncated/.test(error.message));
    } else assert.throws(() => directorPlanSemanticReviewCheckpointScope(changed, changed.plan, allocation, 0, { contextTokens: 8192 }), error =>
      error.code === 'director_plan_semantic_review_context_too_large' && error.inputTokens > error.inputBudget && /Nothing was truncated/.test(error.message));
    assert.equal(field === 'source' ? changed.story.script : field === 'manual' ? changed.plan.shots[0].prompt : changed.script, full);
  }
  assert.deepEqual({ project, plan, allocation }, original);
});

test('checkpoint allocation ownership rejects an uncompiled current shot, wrong slot or duplicate IDs before review', () => {
  const { project, plan } = fixture(3), allocation = allocationFor({ project, plan });
  for (const index of [-1, 3, 1.5]) assert.throws(() => directorPlanSemanticReviewCheckpointScope(project, plan, allocation, index), TypeError);
  assert.throws(() => directorPlanSemanticReviewCheckpointScope(project, { ...plan, shots: plan.shots.slice(0, 1) }, allocation, 1), TypeError);
  for (const field of ['id', 'beatId', 'duration']) {
    const changed = copy(allocation); changed.shots[1][field] = field === 'duration' ? 11 : 'a-different-slot';
    assert.throws(() => directorPlanSemanticReviewCheckpointScope(project, plan, changed, 1), TypeError);
  }
  const duplicate = copy(allocation); duplicate.shots[2].id = duplicate.shots[1].id;
  assert.throws(() => directorPlanSemanticReviewCheckpointScope(project, plan, duplicate, 1), TypeError);
});


test('complete production authority remains in global review while the focused packet retains exact allocated and adjacent contracts', () => {
  const { project, plan } = fixture(3), allocation = allocationFor({ project, plan });
  const events = plan.shots.map(shot => ({ id: shot.beatId,
    description: shot.action + ' The shared room remains quietly illuminated, with the same doorway, table and sealed letter visibly available to communicate this action.',
    dialogue: [], characterIds: shot.characterIds, locationId: shot.locationId }));
  const production = directorBuildProductionSource(project, allocation, events);
  project.story.beats = copy(events); project.story.productionScript = production.productionScript;
  Object.assign(project.story.storyboard, production, { generatedEvents: copy(events) });
  const original = copy(project), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 1);
  const packed = JSON.parse(scope.messages[1].content), plainScope = { ...scope, encoding: undefined };
  const plain = JSON.parse(directorPlanSemanticReviewCheckpointMessages(project, plan, allocation, plainScope)[1].content);
  assert.deepEqual(unpackDirectorPlanSemanticReviewFacts(packed), unpackDirectorPlanSemanticReviewFacts(plain), 'Each exact repeated fact and holder alias reconstructs every current authority field.');
  for (const field of ['currentShotFocus', 'completeShotDirections', 'adjacentPhysicalEndpoints']) {
    assertLiteral(packed[field]); assert.deepEqual(packed[field], plain[field]);
  }
  assert.equal(unpackDirectorPlanSemanticReviewFacts(packed).expandedProductionPlan, undefined);
  assert.equal(data(directorPlanSemanticReviewGlobalScope(project, plan)).expandedProductionPlan.productionScript, production.productionScript);
  assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
  assert.deepEqual(project, original, 'Language transport never mutates story, expanded events or timed Plan.');
});

test('source-first focused review preserves both realized and omitted actor performances as unapproved evidence', () => {
  for (const omitActor of [false, true]) {
    const { project, plan, transport } = fixture(2), shot = plan.shots[0];
    const originalSource = shot.action;
    if (omitActor) {
      const absent = { presence: 'not-yet-entered', position: 'offscreen', facing: 'unknown', travel: 'unknown', pose: 'unknown' };
      const { raw, input } = transport[0]; raw.openingPlacements.courier = copy(absent);
      for (const window of raw.windows) {
        window.actors.courier = { performance: '', placementChanges: copy(absent) };
        window.camera.framedActorIds = []; window.camera.focusEntityId = 'room';
      }
      // A proposal may be structurally valid and semantically wrong. Its
      // provenance is not a semantic verdict and must not erase the event.
      const physical = { ...input, physicalSchedule: true };
      const schedule = normalizeDirectorShotSchedule({ connection: raw.connection, openingPlacements: copy(raw.openingPlacements),
        sourceWindows: copy(raw.sourceWindows), dialogueWindows: {}, windows: raw.windows.map(window => ({
          actors: Object.fromEntries(Object.entries(window.actors).map(([id, actor]) => [id, { performance: actor.performance, ...copy(actor.placementChanges) }])),
          propChanges: copy(window.propChanges) })) }, physical);
      const directed = normalizeDirectorShotTimeline({ firstPicture: 'The candidate camera sees the quiet room without a person.',
        windows: raw.windows.map(window => ({ camera: Object.fromEntries(Object.entries(window.camera).filter(([key]) => key !== 'viewInstruction')),
          sound: copy(window.sound) })) }, physical, { schedule });
      Object.assign(shot, { connection: directed.connection, camera: directed.camera, sound: directed.sound, timeline: directed.timeline });
      Object.assign(shot.continuity, directed.continuity);
      shot.startState = directorContinuityStateText(shot.continuity.start); shot.endState = directorContinuityStateText(shot.continuity.end);
      shot.continuity.stateDigest = directorContinuityStateDigest(shot); shot.timelineProvenance = directorTimelineProvenance(shot);
      shot.prompt = directorStructuredShotPrompt(shot, project.story);
      shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
    }
    const before = copy({ project, plan }), allocation = allocationFor({ project, plan });
    const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0);
    const raw = JSON.parse(scope.messages[1].content), input = data(scope);
    assert.equal(Object.keys(raw.currentShotFocus)[0], 'allocatedSource');
    assert.equal(input.currentShotFocus.allocatedSource.sourceText, originalSource);
    assert.equal(input.completeShotDirections[0].action, originalSource);
    const windows = input.completeShotDirections[0].timedDirection.segments;
    assert.equal(windows[0].START.actors.courier.presence, omitActor ? 'not-yet-entered' : 'in-scene');
    assert.deepEqual(windows.map(window => window.performed.courier.action), shot.timeline.segments.map(window => window.actors.courier.action));
    assert.deepEqual(windows.map(window => window.END.actors.courier), shot.timeline.segments.map(window => window.actors.courier.endState));
    assert.match(scope.messages[0].content, /Compare allocatedSource\/action/);
    assert.match(scope.messages[0].content, /Candidates are unapproved/);
    assert.deepEqual({ project, plan }, before, 'The app transports an omitted performance for review rather than silently inserting it or granting a pass.');
  }
});

test('global story review retains the evidence distinguishing an unexplained reset from an authored return', () => {
  for (const hasReturn of [false, true]) {
    const { project, plan } = fixture(3), middle = plan.shots[1];
    middle.action = hasReturn
      ? 'The courier walks to the table, then deliberately returns to the entrance to collect a second letter.'
      : 'The courier walks to the table and waits beside it.';
    middle.prompt = middle.action;
    project.story.beats[1].description = middle.action;
    project.story.script = plan.shots.map(shot => shot.action).join('\n\n');
    plan.script = project.story.script;
    // Both versions end back at the entrance. Only one narrative supplies
    // that return; a fixed "never reset position" rule would reject it too.
    middle.endState = 'At the entrance again with the right hand empty. EXACT OUTCOME';
    const before = copy({ project, plan }), scope = directorPlanSemanticReviewGlobalScope(project, plan), input = data(scope);
    assert.equal(scope.kind, 'story-overview'); assert.equal(scope.coverage.allWindowDetails, false);
    assert.equal(input.confirmedStory.script, project.story.script);
    assert.equal(input.plan.shots[1].action, middle.action);
    assert.equal(input.plan.shots[1].endState, middle.endState);
    assert.deepEqual(scope.coverage.boundaryPairs, [['shot-0', 'shot-1'], ['shot-1', 'shot-2']]);
    assert.match(scope.messages[0].content, /Compare previous END with the next START/);
    assert.match(scope.messages[0].content, /source-supported transition can change place or time/);
    assert.deepEqual({ project, plan }, before, 'The narrative and contradictory outcome stay available to the critic without scenario-specific transport rewrites.');
  }
});

test('focused critics cannot route a local realization finding into rewriting the original story or another shot', () => {
  const { project, plan } = fixture(3), scopes = directorPlanSemanticReviewScopes(project, plan);
  const focused = scopes[1], checkpoint = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 0);
  const sourceFinding = { passed: false, summary: 'The two source requirements conflict.', issues: [{ shotIds: ['shot-0'], objectEvidence: [],
    reason: 'One event requires mutually exclusive essential outcomes.', repairDirection: 'Reconcile the source requirements.', origin: 'source_story' }] };
  for (const scope of [focused, checkpoint]) {
    const properties = scope.schema.$defs.issue.properties;
    assert.deepEqual(properties.origin.enum, ['shot_plan', 'production_plan']);
    assert.deepEqual(properties.shotIds.items.enum, ['shot-0']);
    assert.throws(() => normalizeDirectorPlanSemanticReview(bindMockComparison(scope, sourceFinding), scope), /origin owned by this review scope/);
    assert.throws(() => normalizeDirectorPlanSemanticReview({ ...sourceFinding, issues: [{ ...sourceFinding.issues[0],
      origin: 'shot_plan', shotIds: ['shot-2'] }] }, scope), /supplied shot IDs/);
    const local = { ...sourceFinding, issues: [{ ...sourceFinding.issues[0], origin: 'shot_plan' }] };
    assert.equal(normalizeDirectorPlanSemanticReview(bindMockComparison(scope, local), scope).passed, false, 'A real local finding remains a failure, without verdict/origin coercion.');
  }
  assert.equal(normalizeDirectorPlanSemanticReview(bindMockComparison(scopes[0], sourceFinding), scopes[0]).issues[0].origin, 'source_story',
    'Only the global task has the complete original source needed to diagnose source contradictions.');
});

test('inference heldByActorId vocabulary restores exact canonical physical relationships with a witnessed digest', () => {
  const { project, plan } = fixture(4), before = copy({ project, plan });
  for (const index of [0, 3]) {
    const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), index);
    const raw = JSON.parse(scope.messages[1].content), original = data(scope);
    const prop = raw.completeShotDirections[0].timedDirection.segments[0].START.props[0];
    assert.equal(Object.hasOwn(prop, 'ownerId'), false);
    assert.equal(prop.heldByActorId, plan.shots[index].timeline.opening.props[0].ownerId);
    assert.deepEqual(raw.transport.fieldAliases, { heldByActorId: 'ownerId' });
    assert.deepEqual(original.completeShotDirections[0].timedDirection.segments[0].START, plan.shots[index].timeline.opening);
    const changed = copy(raw); changed.completeShotDirections[0].timedDirection.segments[0].START.props[0].heldByActorId = 'changed-holder';
    assert.throws(() => unpackDirectorPlanSemanticReviewFacts(changed), /restore every exact canonical/);
    assert.equal(original.completeShotDirections[0].timedDirection.segments[0].START.props[0].ownerId,
      index ? '' : 'courier', 'Unheld and physically held remain distinct facts, without stronger support claims.');
  }
  assert.deepEqual({ project, plan }, before, 'The inference vocabulary does not migrate product storage or receipts.');
});

test('scoped manual and timed review retains exact relevant group prop directions without converting preparation into approved state', () => {
  for (const manual of [false, true]) {
    const { project, plan } = fixture(3), shot = plan.shots[0];
    const directions = 'Keep this authored emblem unchanged. HUMAN PROP TAIL';
    project.story.continuity.groups[0].props.push({ id: 'emblem', description: 'A brass emblem.',
      initialState: { exists: true, ownerId: '', location: 'on the wall', visibility: 'not-visible' }, humanDirections: directions });
    if (manual) shot.prompt = 'The courier pauses before delivery. EXACT MANUAL TAIL';
    const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 0);
    const props = data(scope).sourceConstraints.continuityGroups[0].props;
    assert.equal(props.find(prop => prop.id === 'emblem').humanDirections, directions);
    assert.equal(props.find(prop => prop.id === 'emblem').initialState, undefined,
      'A world preparation proposal is not an additional approved physical START.');
    assert.equal(data(scope).currentShotFocus.allocatedSource.sourceText, shot.action);
    assert.equal(data(scope).completeShotDirections[0].authoredPrompt, manual ? shot.prompt : undefined);
  }
});

test('global original-source review receives exact performed speech and action chronology without every physical ledger', () => {
  const { project, plan, transport } = fixture(3), shot = plan.shots[0], { raw, input: timelineInput } = transport[0];
  const dialogue = [{ characterId: 'courier', text: 'Where is the recipient?', delivery: 'quietly' }];
  raw.windows[0].actors.courier.performance = 'The courier waits before asking.';
  raw.dialogueWindows = { 0: 1 };
  raw.windows[2].actors.courier.performance = 'The courier turns toward the answer after the exact question.';
  raw.windows[2].camera.viewInstruction = 'In the glass, the reflected visitor steps closer as the room remains unchanged.';
  raw.windows[2].sound.effects = 'A faint knock begins behind the door.';
  shot.timeline = normalizeDirectorShotTimeline(raw, { ...timelineInput, dialogue }).timeline;
  shot.dialogue = dialogue;
  shot.timelineProvenance = directorTimelineProvenance(shot);
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
  const scope = directorPlanSemanticReviewGlobalScope(project, plan), input = data(scope);
  assert.equal(input.confirmedStory.script, project.story.script);
  assert.equal(input.plan.shots[0].timedDirection, undefined);
  const trace = input.plan.shots[0].timedEventRealization;
  assert.equal(trace.length, 4);
  for (const [index, window] of shot.timeline.segments.entries()) {
    assert.equal(trace[index].startSeconds, window.startSeconds); assert.equal(trace[index].endSeconds, window.endSeconds);
    assert.deepEqual(trace[index].dialogue, window.dialogue);
    assert.deepEqual(trace[index].sourceCues, window.sourceCues);
    assert.equal(trace[index].performed.courier, window.actors.courier.action);
    assert.equal(trace[index].cameraDirection, window.camera.direction || undefined);
    assert.equal(trace[index].actors, undefined, 'Every physical placement belongs to its mandatory focused review.');
  }
  assert.equal(trace[1].dialogue[0].text, 'Where is the recipient?');
  assert.equal(trace[2].performed.courier, 'The courier turns toward the answer after the exact question.');
  assert.equal(trace[2].cameraDirection, raw.windows[2].camera.viewInstruction);
  assert.deepEqual(trace[2].sound, shot.timeline.segments[2].sound);
  const coverage = directorPlanStoryCoverageScope(project, plan), coverageInput = data(coverage);
  const values = Object.values(coverageInput.storyCoverage.planFields).map(row => row.value);
  assert.ok(values.includes(raw.windows[2].camera.viewInstruction));
  assert.ok(values.some(value => value?.effects === raw.windows[2].sound.effects));
  const instruction = scope.messages[0].content;
  assert.match(instruction, /Resolve factRef and transport.fieldAliases before state findings/);
  assert.match(instruction, /unchanged physical ledger neither disproves.*nor proves/);
  assert.match(instruction, /prose need not repeat a supplied state/);
  assert.match(instruction, /Real source\/state contradictions and unexplained cross-shot resets still require repair/);
});

test('every timed camera comparison receives the exact END crop and its prose while preserving physical actors, source and independently negative findings', () => {
  const { project, plan } = fixture(3), shot = plan.shots[0], last = shot.timeline.segments.at(-1);
  Object.assign(last.camera, { shotSize: 'extreme-close-up', movement: 'slow-push-in', focusEntityId: 'room',
    framedActorIds: ['courier'], framedPropIds: ['letter'], direction: 'Finish with only the door surface filling the frame.' });
  bindTimedCameraCandidate(project, 0);
  project.comments = [{ id: 'picture-source', shotId: shot.id, text: 'Preserve the delivery and original ending. 한글 지시 끝.' }];
  const allocation = allocationFor({ project, plan }), before = copy({ project, plan, allocation });
  const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 0, { contextTokens: 8192 }), input = data(scope);
  const timed = input.completeShotDirections[0].timedDirection.segments.at(-1);
  assert.deepEqual(timed.camera, shot.timeline.segments.at(-1).camera, 'Prose and typed contradictory framing must reach the independent reviewer together.');
  assert.deepEqual(timed.END.actors.courier, last.actors.courier.endState, 'Physical presence is retained, not adjusted to repair a crop.');
  assert.equal(input.currentShotFocus.allocatedSource.sourceText, shot.action);
  assert.deepEqual(input.humanInput.comments, project.comments);
  assert.match(scope.messages[0].content, /Camera prose\/typed choices\/framed IDs share one window-END crop/);
  assert.match(scope.messages[0].content, /Empty\/partial crops may omit physical cast/);
  assert.match(scope.messages[0].content, /repair prose\/ID conflicts as shot_plan, without inferring ID edits/);
  const comparisonEvidence = { sourceRefs: [], timedFactRefs: [timedAlias(scope, 'camera', 3)],
    requirementMeaning: 'The prose and typed framing must describe the same reached picture.',
    comparison: 'At the final window, prose fills the crop with the door surface while typed framing includes the courier and letter.' };
  const negative = { passed: false, summary: 'The candidate final camera describes incompatible pictures.', issues: [{
    shotIds: [shot.id], comparisonEvidence, objectEvidence: [], origin: 'shot_plan',
    reason: 'The proposed close-up excludes the subjects selected by the actual framed IDs.',
    repairDirection: 'Reauthor the candidate camera prose and typed crop together, preserving the exact delivery and physical result.' }] };
  validateLocalAiOutput(negative, scope.schema);
  const normalized = normalizeDirectorPlanSemanticReview(negative, scope);
  assert.equal(normalized.passed, false);
  for (const [key, value] of Object.entries(comparisonEvidence)) assert.deepEqual(normalized.issues[0].comparisonEvidence[key], value);
  assert.equal(normalized.issues[0].comparisonEvidence.semanticApproval, false);
  assert.deepEqual(normalized.issues[0].comparisonEvidence.timedEvidence[0].exactValue, last.camera);
  assert.equal(normalized.issues[0].origin, 'shot_plan');
  assert.deepEqual({ project, plan, allocation }, before, 'A finding is repair evidence, never an app-authored ID edit or story rewrite.');
  const global = data(directorPlanSemanticReviewGlobalScope(project, plan));
  assert.equal(global.confirmedStory.script, project.story.script); assert.equal(global.confirmedStory.endingPrompt, project.story.endingPrompt);
  assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
});

test('camera review permits partial subjects and actor-free object, environment and action-result pictures without requiring every physical actor or object', () => {
  const cases = [
    { actors: ['courier'], props: [], focus: 'courier', direction: 'Close on the courier hand holding the sealed letter.' },
    { actors: [], props: ['letter'], focus: 'room', direction: 'The sealed white letter fills the close-up.' },
    { actors: [], props: [], focus: 'room', direction: 'The empty doorway and changing light fill the view.' },
    { shotIndex: 2, actors: [], props: ['letter'], focus: 'room', direction: 'The delivered letter rests on the table in close-up.' },
  ];
  for (const item of cases) {
    const { project, plan } = fixture(3), index = item.shotIndex || 0, shot = plan.shots[index], last = shot.timeline.segments.at(-1);
    Object.assign(last.camera, { shotSize: 'close-up', focusEntityId: item.focus,
      framedActorIds: item.actors, framedPropIds: item.props, direction: item.direction });
    bindTimedCameraCandidate(project, index);
    const before = copy({ project, plan }), allocation = allocationFor({ project, plan });
    const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, index, { contextTokens: 8192 });
    const timed = data(scope).completeShotDirections[0].timedDirection.segments.at(-1);
    assert.deepEqual(timed.camera, shot.timeline.segments.at(-1).camera); assert.equal(timed.END.actors.courier.presence, 'in-scene');
    assert.deepEqual(timed.camera.framedActorIds, item.actors); assert.deepEqual(timed.camera.framedPropIds, item.props);
    assert.match(scope.messages[0].content, /Empty\/partial crops may omit physical cast/);
    // This explicit mock tests verdict transport, not native semantic quality.
    const verdict = { passed: true, summary: 'The independent test reviewer selects an accepted compatible camera view.', issues: [] };
    validateLocalAiOutput(verdict, scope.schema); assert.equal(normalizeDirectorPlanSemanticReview(verdict, scope).passed, true);
    assert.deepEqual({ project, plan }, before); assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
  }
});

function bindTimedCameraCandidate(project, index) {
  const shot = project.plan.shots[index];
  const input = { physicalSchedule: true, creativeSourceTiming: true, duration: shot.duration, characterIds: shot.characterIds,
    locationId: shot.locationId, inheritedStart: Boolean(index), startingState: copy(shot.continuity.start),
    sourceAction: shot.action, sourcePassage: shot.action, sourceCues: copy(shot.timeline.sourceCues), dialogue: copy(shot.dialogue) };
  const native = directorTimelineScheduleFixture(directorShotScheduleScope(input, { contextTokens: 16384 }), {
    openingActors: Object.entries(shot.timeline.opening.actors).map(([id, state]) => ({ id, ...copy(state) })),
    windowActors: shot.timeline.segments.map(window => Object.fromEntries(Object.entries(window.actors).map(([id, actor]) => [id, copy(actor.endState)]))),
    windowPerformances: shot.timeline.segments.map(window => Object.fromEntries(Object.entries(window.actors).map(([id, actor]) => [id, actor.action]))),
    windowPropChanges: shot.timeline.segments.map(window => copy(window.propChanges)), connection: shot.connection,
  });
  native.sourceWindows = Object.fromEntries(shot.timeline.segments.flatMap((window, position) => window.sourceCues.map(cue => [cue.index, position])));
  const schedule = normalizeDirectorShotSchedule(native, input);
  const directed = normalizeDirectorShotTimeline({ firstPicture: 'A medium opening view of the courier carrying a white letter by the entrance.',
    windows: shot.timeline.segments.map(window => ({ camera: { ...Object.fromEntries(Object.entries(window.camera).filter(([key]) => key !== 'direction')),
      framedPropIds: copy(window.camera.framedPropIds || []), viewInstruction: window.camera.direction || '' }, sound: copy(window.sound) })) }, input, { schedule });
  Object.assign(shot, { camera: directed.camera, sound: directed.sound, timeline: directed.timeline }); Object.assign(shot.continuity, directed.continuity);
  shot.startState = directorContinuityStateText(shot.continuity.start); shot.endState = directorContinuityStateText(shot.continuity.end);
  shot.continuity.stateDigest = directorContinuityStateDigest(shot); shot.timelineProvenance = directorTimelineProvenance(shot);
  shot.prompt = directorStructuredShotPrompt(shot, project.story); shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
}

function evidenceAlias(scope, sourcePath) {
  const alias = Object.keys(scope.objectEvidenceBinding.sourcePaths).find(key => scope.objectEvidenceBinding.sourcePaths[key] === sourcePath);
  assert.ok(alias, 'The requested quote belongs to this actual task source.'); return alias;
}
function objectFinding(scope, target, sourcePath) {
  return { passed: false, summary: 'A current object realization requires a correction.', issues: [{
    shotIds: [scope.shotIds[scope.start]], ...(scope.timedEvidenceBinding ? { comparisonEvidence: mockComparison(scope) } : {}), objectEvidence: [{ target, sourceRef: evidenceAlias(scope, sourcePath) }],
    reason: 'The candidate object state disagrees with the source event.', repairDirection: 'Repair the realization using the exact current source and registered identity.', origin: 'shot_plan',
  }] };
}

test('a typed registry reference cannot redefine the registered floor as a letter in native grammar or normalization', () => {
  const { project, plan } = fixture(1), prop = project.story.continuity.groups[0].props[0];
  prop.description = 'old wood floor';
  const before = copy({ project, plan }), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 0);
  const registered = scope.objectEvidenceBinding.registry[0], sourcePath = '/currentShotFocus/allocatedSource/sourceText';
  const bad = objectFinding(scope, { kind: 'registered-object', registryRef: registered.registryRef, description: 'a sealed letter' }, sourcePath, 'sealed letter');
  assert.throws(() => validateLocalAiOutput(bad, scope.schema), error => error.code === 'invalid-ai-output');
  assert.throws(() => normalizeDirectorPlanSemanticReview(bad, scope), error => error.code === 'director_plan_semantic_review_invalid' && error.retryableOutput);
  assert.equal(bad.passed, false, 'A malformed diagnosis is never turned into a passed review.');
  assert.deepEqual({ project, plan }, before, 'Rejecting a renamed ID does not rewrite source, registry or ledger.');
});

test('registered object evidence resolves exact identity and source while free diagnosis remains a fallible repair proposal', () => {
  const { project, plan } = fixture(3), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 2);
  const registered = scope.objectEvidenceBinding.registry[0], sourcePath = '/currentShotFocus/allocatedSource/sourceText';
  const raw = objectFinding(scope, { kind: 'registered-object', registryRef: registered.registryRef, description: registered.description }, sourcePath, 'places the letter');
  validateLocalAiOutput(raw, scope.schema);
  const normalized = normalizeDirectorPlanSemanticReview(bindMockComparison(scope, raw), scope), evidence = normalized.issues[0].objectEvidence[0];
  assert.deepEqual(evidence.resolvedObject, { registryRef: registered.registryRef, groupId: 'set', id: 'letter', description: 'One sealed white letter.' });
  assert.equal(evidence.sourcePath, sourcePath); assert.equal(evidence.sourceAlias, raw.issues[0].objectEvidence[0].sourceRef);
  assert.equal(evidence.exactText, scope.objectEvidenceBinding.sourceTexts[sourcePath]);
  assert.equal(evidence.startOffset, 0); assert.equal(evidence.endOffset, evidence.exactText.length);
  assert.equal(scope.objectEvidenceBinding.sourceTexts[sourcePath].slice(evidence.startOffset, evidence.endOffset), evidence.exactText);
  const repair = directorPlanSemanticRepairFinding(normalized.issues[0]);
  assert.deepEqual(repair.objectEvidence, normalized.issues[0].objectEvidence);
  assert.equal(repair.reason, undefined); assert.equal(repair.repairDirection, undefined, 'A reviewer prescription is not an authoritative writer instruction.');
  assert.deepEqual(repair.diagnosis, { authority: 'fallible-model-proposal', reason: raw.issues[0].reason, proposedRepairDirection: raw.issues[0].repairDirection });
  assert.equal(repair.semanticApproval, false); assert.equal(repair.pixelApproval, false); assert.equal(normalized.passed, false);
});

test('a source-only object preserves exact Unicode human evidence without borrowing a registered identity', () => {
  const { project, plan } = fixture(1), human = '미등록 구슬 🟣을 오른손으로 집으세요. 미등록 구슬 🟣';
  project.comments = [{ id: 'literal', shotId: 'shot-0', text: human }];
  const before = copy({ project, plan }), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 0);
  const raw = objectFinding(scope, { kind: 'unregistered-source-object' }, '/humanInput/comments/0/text', '미등록 구슬 🟣');
  validateLocalAiOutput(raw, scope.schema);
  const result = normalizeDirectorPlanSemanticReview(bindMockComparison(scope, raw), scope), evidence = result.issues[0].objectEvidence[0];
  assert.equal(evidence.resolvedObject, undefined); assert.equal(evidence.target.registryRef, undefined);
  assert.equal(evidence.exactText, human); assert.equal(evidence.startOffset, 0); assert.equal(evidence.endOffset, human.length);
  assert.equal(human.slice(evidence.startOffset, evidence.endOffset), evidence.exactText);
  assert.equal(data(scope).humanInput.comments[0].text, human); assert.equal(evidence.semanticApproval, false); assert.equal(evidence.pixelApproval, false);
  const invented = copy(raw); invented.issues[0].objectEvidence[0].target.registryRef = 'P0';
  assert.throws(() => normalizeDirectorPlanSemanticReview(invented, scope), /without assigning it a registry ID/);
  assert.deepEqual({ project, plan }, before);
});

test('object evidence rejects copied quote fields, unknown selectors and stale registry tables without lexical scene conditions', () => {
  const { project, plan } = fixture(1), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 0);
  const registered = scope.objectEvidenceBinding.registry[0];
  const raw = objectFinding(scope, { kind: 'registered-object', registryRef: registered.registryRef, description: registered.description }, '/currentShotFocus/allocatedSource/sourceText', 'sealed letter');
  for (const mutate of [value => { value.issues[0].objectEvidence[0].exactText = 'A paraphrase absent from this source.'; },
    value => { value.issues[0].objectEvidence[0].sourceRef = 'UNKNOWN'; },
    value => { value.issues[0].objectEvidence[0].sourceRef = 'letter'; },
    value => { value.issues[0].objectEvidence[0].sourcePath = '/confirmedStory/script'; },
    value => { value.issues[0].objectEvidence[0].target.registryRef = 'UNKNOWN'; }]) {
    const malformed = copy(raw); mutate(malformed);
    assert.throws(() => normalizeDirectorPlanSemanticReview(malformed, scope), error => error.code === 'director_plan_semantic_review_invalid');
  }
  const stale = copy(scope); stale.objectEvidenceBinding.registry[0].description = 'a different object';
  assert.throws(() => normalizeDirectorPlanSemanticReview(raw, stale), /exact scope-owned object registry/);
  const stalePath = copy(scope); stalePath.objectEvidenceBinding.sourcePaths[raw.issues[0].objectEvidence[0].sourceRef] = '/humanInput/idea';
  assert.throws(() => normalizeDirectorPlanSemanticReview(raw, stalePath), /exact scope-owned object registry/);
  const staleText = copy(scope); staleText.objectEvidenceBinding.sourceTexts['/currentShotFocus/allocatedSource/sourceText'] += ' Changed.';
  assert.throws(() => normalizeDirectorPlanSemanticReview(raw, staleText), /exact scope-owned object registry/);
});

test('more than eight scoped objects retain exact descriptions with a one-hop native schema and lossless short quote paths', () => {
  const { project, plan } = fixture(1), group = project.story.continuity.groups[0];
  for (let index = 0; index < 12; index++) group.props.push({ id: 'object-' + index,
    description: 'Distinct physical object ' + index, initialState: { exists: true, location: 'on shelf', ownerId: '', visibility: 'visible' } });
  const scope = directorPlanSemanticReviewGlobalScope(project, plan), input = data(scope);
  assert.equal(scope.objectEvidenceBinding.registry.length, 13);
  assert.deepEqual(input.objectIdentityAuthority.registry.map(prop => prop.description), group.props.map(prop => prop.description));
  assert.ok(JSON.stringify(scope.schema).length < 16384); assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
  validateLocalAiOutput({ passed: true, summary: 'This mock checks transport only, not meaning.', issues: [] }, scope.schema);
  const last = scope.objectEvidenceBinding.registry.at(-1), sourcePath = '/confirmedStory/continuity/groups/0/props/12/description';
  const raw = objectFinding(scope, { kind: 'registered-object', registryRef: last.registryRef, description: last.description }, sourcePath, last.description);
  validateLocalAiOutput(raw, scope.schema);
  assert.equal(normalizeDirectorPlanSemanticReview(bindMockComparison(scope, raw), scope).issues[0].objectEvidence[0].resolvedObject.id, 'object-11');
});

test('native source-path segment lookup reconstructs all canonical quote locations and literal human prose without changing object evidence', () => {
  const { project, plan } = fixture(24), group = project.story.continuity.groups[0];
  group.props[0].humanDirections = { '손/소재~': '모든 원문 표시 📨를 정확히 남겨 주세요.' };
  project.comments = [{ id: 'human', text: '어떤 경로 압축도 이 문장을 요약하지 않습니다. 🟣' }];
  const before = copy({ project, plan }), scope = directorPlanSemanticReviewGlobalScope(project, plan);
  const wire = JSON.parse(scope.messages[1].content), input = unpack(wire), paths = wire.objectIdentityAuthority.sourcePaths;
  assert.equal(paths.encoding, 'json-pointer-segments-v1');
  assert.deepEqual(input.objectIdentityAuthority.sourcePaths, scope.objectEvidenceBinding.sourcePaths);
  assert.ok(JSON.stringify(paths).length < JSON.stringify(scope.objectEvidenceBinding.sourcePaths).length);
  assert.deepEqual(input.humanInput.comments, project.comments);
  assert.deepEqual(input.confirmedStory.continuity.groups[0].props[0].humanDirections, group.props[0].humanDirections);
  assert.equal(input.confirmedStory.script, project.story.script);
  assert.equal(input.plan.shots.length, plan.shots.length);
  for (const [alias, path] of Object.entries(scope.objectEvidenceBinding.sourcePaths))
    assert.equal(input.objectIdentityAuthority.literalSources[alias], scope.objectEvidenceBinding.sourceTexts[path]);
  const registered = scope.objectEvidenceBinding.registry[0], path = '/confirmedStory/continuity/groups/0/props/0/humanDirections/손~1소재~0';
  const raw = objectFinding(scope, { kind: 'registered-object', registryRef: registered.registryRef, description: registered.description }, path, '원문 표시 📨');
  validateLocalAiOutput(raw, scope.schema);
  assert.equal(normalizeDirectorPlanSemanticReview(bindMockComparison(scope, raw), scope).issues[0].objectEvidence[0].sourcePath, path);
  const unknown = copy(wire); unknown.objectIdentityAuthority.sourcePaths.aliases.S0[0] = paths.segments.length;
  assert.throws(() => unpack(unknown), /known exact source-path segment/);
  const changed = copy(wire); changed.objectIdentityAuthority.sourcePaths.segments[0] += '_wrong';
  assert.throws(() => unpack(changed), /restore every exact canonical/);
  assert.deepEqual({ project, plan }, before);
});

test('object evidence does not claim semantic approval when a grammatically valid identity interpretation may still be wrong', () => {
  const { project, plan } = fixture(1), prop = project.story.continuity.groups[0].props[0]; prop.description = 'old wood floor';
  const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 0), registered = scope.objectEvidenceBinding.registry[0];
  const raw = objectFinding(scope, { kind: 'registered-object', registryRef: registered.registryRef, description: registered.description }, '/currentShotFocus/allocatedSource/sourceText', 'sealed letter');
  raw.issues[0].reason = 'The critic still wrongly calls this registered object a journal.';
  validateLocalAiOutput(raw, scope.schema);
  const normalized = normalizeDirectorPlanSemanticReview(bindMockComparison(scope, raw), scope), repair = directorPlanSemanticRepairFinding(normalized.issues[0]);
  assert.equal(repair.objectEvidence[0].resolvedObject.description, 'old wood floor');
  assert.equal(repair.diagnosis.reason, raw.issues[0].reason, 'The raw fallible diagnosis remains diagnostic evidence, without a keyword oracle.');
  assert.equal(repair.semanticApproval, false); assert.equal(repair.pixelApproval, false); assert.equal(normalized.passed, false);
});

test('an empty scoped registry allows source-only object evidence and ordinary nonobject findings without inventing an ID', () => {
  const { project, plan } = fixture(1); project.story.continuity.groups[0].props = [];
  const scope = directorPlanSemanticReviewGlobalScope(project, plan);
  assert.deepEqual(scope.objectEvidenceBinding.registry, []);
  const raw = objectFinding(scope, { kind: 'unregistered-source-object' }, '/confirmedStory/script', 'sealed letter');
  validateLocalAiOutput(raw, scope.schema);
  assert.equal(normalizeDirectorPlanSemanticReview(bindMockComparison(scope, raw), scope).issues[0].objectEvidence[0].resolvedObject, undefined);
  raw.issues[0].objectEvidence = [];
  validateLocalAiOutput(raw, scope.schema); assert.equal(normalizeDirectorPlanSemanticReview(bindMockComparison(scope, raw), scope).passed, false);
  delete raw.issues[0].objectEvidence;
  assert.throws(() => normalizeDirectorPlanSemanticReview(bindMockComparison(scope, raw), scope), error => error.code === 'director_plan_semantic_review_invalid');
});

test('object identity supplementation preserves inherited custody and exact manual prop directions without treating drafts as approved facts', () => {
  const { project, plan } = fixture(3), group = project.story.continuity.groups[0];
  group.props[0].humanDirections = { '손/소재~': '이 편지에는 수기 표시 📨를 그대로 보존하세요.' };
  const before = copy({ project, plan }), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 2), input = data(scope);
  assert.deepEqual(input.sourceConstraints.continuityGroups[0].props[0].humanDirections, group.props[0].humanDirections);
  assert.deepEqual(input.adjacentPhysicalEndpoints.previousEnd.continuity.end, plan.shots[1].continuity.end);
  assert.deepEqual(input.completeShotDirections[0].timedDirection.segments[0].START.props, plan.shots[2].timeline.opening.props);
  const registry = scope.objectEvidenceBinding.registry[0], path = '/sourceConstraints/continuityGroups/0/props/0/humanDirections/손~1소재~0';
  const raw = objectFinding(scope, { kind: 'registered-object', registryRef: registry.registryRef, description: registry.description }, path, '수기 표시 📨');
  const evidence = normalizeDirectorPlanSemanticReview(bindMockComparison(scope, raw), scope).issues[0].objectEvidence[0];
  assert.equal(evidence.sourcePath, path); assert.equal(evidence.exactText, group.props[0].humanDirections['손/소재~']); assert.equal(evidence.semanticApproval, false);
  assert.deepEqual({ project, plan }, before);
});

test('native evidence selects app-owned literal fields without asking the model to copy IDs, long prose or Unicode offsets', () => {
  const { project, plan } = fixture(1), human = '사진과 일지 📨를 그대로 보존하세요. '.repeat(28);
  project.comments = [{ id: 'literal', text: human }];
  const before = copy({ project, plan }), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 0);
  const input = data(scope), ref = evidenceAlias(scope, '/humanInput/comments/0/text'), registered = scope.objectEvidenceBinding.registry[0];
  assert.equal(input.objectIdentityAuthority.literalSources[ref], human);
  assert.deepEqual(scope.schema.$defs.issue.properties.objectEvidence.items.required, ['target', 'sourceRef']);
  assert.equal(scope.schema.$defs.issue.properties.objectEvidence.items.properties.exactText, undefined);
  assert.equal(scope.schema.$defs.issue.properties.objectEvidence.items.properties.sourcePath, undefined);
  const raw = objectFinding(scope, { kind: 'registered-object', registryRef: registered.registryRef, description: registered.description }, '/humanInput/comments/0/text');
  validateLocalAiOutput(raw, scope.schema);
  const normalized = normalizeDirectorPlanSemanticReview(bindMockComparison(scope, raw), scope).issues[0].objectEvidence[0];
  assert.equal(normalized.sourceAlias, ref); assert.equal(normalized.exactText, human);
  assert.equal(normalized.startOffset, 0); assert.equal(normalized.endOffset, human.length);
  assert.ok(normalized.exactText.length > 480, 'Complete source selection preserves long literal fields without an output quote cap.');
  assert.equal(normalized.semanticApproval, false); assert.equal(normalized.pixelApproval, false);
  assert.deepEqual({ project, plan }, before);
});

test('repair projection retains structural finding diagnostics without promoting them to source or object authority', () => {
  const raw = { shotIds: ['one-shot'], severity: 'error', message: 'The exact inherited endpoint must stay complete.' };
  const projected = directorPlanSemanticRepairFinding(raw);
  assert.deepEqual(projected.objectEvidence, []); assert.equal(projected.diagnosis.reason, raw.message);
  assert.equal(projected.diagnosis.proposedRepairDirection, ''); assert.equal(projected.diagnosis.authority, 'fallible-model-proposal');
  assert.equal(projected.semanticApproval, false); assert.equal(projected.pixelApproval, false);
  assert.equal(projected.message, undefined); assert.equal(projected.reason, undefined);
  assert.deepEqual(raw, { shotIds: ['one-shot'], severity: 'error', message: 'The exact inherited endpoint must stay complete.' });
});

test('v22 focused issues require compared source/timed selectors before diagnosis while global and positive results remain unchanged', () => {
  const { project, plan } = fixture(2), scopes = directorPlanSemanticReviewScopes(project, plan);
  const checkpoint = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 0);
  for (const scope of [scopes[1], checkpoint]) {
    const properties = scope.schema.$defs.issue.properties, order = Object.keys(properties);
    assert.ok(order.indexOf('comparisonEvidence') < order.indexOf('reason'));
    assert.ok(scope.schema.$defs.issue.required.includes('comparisonEvidence'));
    const raw = tracedFinding(scope); validateLocalAiOutput(raw, scope.schema);
    assert.equal(normalizeDirectorPlanSemanticReview(raw, scope).passed, false);
    const missing = copy(raw); delete missing.issues[0].comparisonEvidence;
    assert.throws(() => validateLocalAiOutput(missing, scope.schema), error => error.code === 'invalid-ai-output');
    assert.throws(() => normalizeDirectorPlanSemanticReview(missing, scope), error => error.code === 'director_plan_semantic_review_invalid');
    const pass = { passed: true, summary: 'This independent textual mock contains no issue.', issues: [] };
    validateLocalAiOutput(pass, scope.schema); assert.deepEqual(normalizeDirectorPlanSemanticReview(pass, scope), pass);
  }
  assert.equal(scopes[0].schema.$defs.issue.properties.comparisonEvidence, undefined);
  const global = { passed: false, summary: 'The complete source and final result conflict.', issues: [{ shotIds: ['shot-0'],
    objectEvidence: [], reason: 'The original ending is not reached.', repairDirection: 'Restore the missing source outcome.', origin: 'production_plan' }] };
  validateLocalAiOutput(global, scopes[0].schema); assert.deepEqual(normalizeDirectorPlanSemanticReview(global, scopes[0]), global);
  global.issues[0].comparisonEvidence = tracedFinding(checkpoint).issues[0].comparisonEvidence;
  assert.throws(() => normalizeDirectorPlanSemanticReview(global, scopes[0]), error => error.code === 'director_plan_semantic_review_invalid');
});

test('v22 exact temporal comparisons restore full source and immutable START/action/END/camera values into repair evidence', () => {
  const { project, plan } = fixture(2), before = copy({ project, plan });
  const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 1), packet = data(scope);
  const raw = tracedFinding(scope), originalReply = copy(raw), normalized = normalizeDirectorPlanSemanticReview(raw, scope);
  const comparison = normalized.issues[0].comparisonEvidence;
  for (const evidence of comparison.timedEvidence) {
    assert.deepEqual(evidence.exactValue, atPointer(packet, evidence.path));
    assert.deepEqual(evidence, { timedFactRef: evidence.timedFactRef, ...scope.timedEvidenceBinding.facts[evidence.timedFactRef] });
    assert.equal(evidence.shotId, plan.shots[1].id); assert.equal(evidence.windowIndex, 0);
    assert.equal(evidence.startSeconds, 0); assert.equal(evidence.endSeconds, 2);
  }
  assert.equal(comparison.sourceEvidence[0].exactText, plan.shots[1].action);
  assert.equal(comparison.sourceEvidence[0].sourcePath, '/currentShotFocus/allocatedSource/sourceText');
  assert.equal(comparison.semanticApproval, false); assert.equal(comparison.pixelApproval, false);
  assert.equal(normalized.issues[0].reason, raw.issues[0].reason); assert.equal(normalized.passed, false);
  const repair = directorPlanSemanticRepairFinding(normalized.issues[0]);
  assert.deepEqual(repair.comparisonEvidence, comparison); assert.equal(repair.diagnosis.reason, raw.issues[0].reason);
  assert.equal(repair.semanticApproval, false); assert.equal(repair.pixelApproval, false);
  repair.comparisonEvidence.timedEvidence[0].exactValue.actors.courier.position = 'A mutation in the repair copy.';
  assert.deepEqual(raw, originalReply); assert.deepEqual({ project, plan }, before);
  assert.notEqual(repair.comparisonEvidence.timedEvidence[0].exactValue.actors.courier.position,
    comparison.timedEvidence[0].exactValue.actors.courier.position);
});

test('v22 app-owned temporal selectors expose a false START-versus-END claim for arbitrary subjects and empty cast without overriding the critic', () => {
  for (const participant of ['person', 'animal', 'empty']) {
    const emptyCast = participant === 'empty';
    const { project, plan, transport } = JSON.parse(JSON.stringify(fixture(1)).replaceAll('courier', 'subject_47'));
    if (participant === 'animal') project.story.characters[0].appearance = 'A small striped animal with a long tail.';
    const shot = plan.shots[0], { raw, input } = transport[0];
    if (emptyCast) {
      project.story.characters = []; project.story.beats[0].characterIds = []; shot.characterIds = [];
      input.characterIds = []; input.startingState.actors = []; raw.openingPlacements = {};
      const source = 'A drifting object moves across the empty room in a stationary wide view.';
      Object.assign(input, { sourceAction: source, sourcePassage: source,
        sourceCues: directorNarrativeSourceCues({ version: 1, source: 'current-screenplay-passage', actionOwned: true, actionText: source }) });
      raw.sourceWindows = Object.fromEntries(input.sourceCues.map(cue => [cue.index, 0]));
      Object.assign(project.story, { script: source, endingPrompt: source }); Object.assign(plan, { script: source, endingPrompt: source });
      Object.assign(project.story.beats[0], { description: source, cause: source, result: source });
      Object.assign(project.story.storyboard.sourceRanges[0], { sourceText: source, endOffset: source.length });
      input.startingState.props[0] = { ...input.startingState.props[0], ownerId: '', location: 'starting point' };
      for (const window of raw.windows) {
        window.actors = {}; window.propChanges = { letter: { exists: true, ownerId: '', location: 'result point', visibility: 'visible' } };
        window.camera = { ...window.camera, focusEntityId: 'room', framedActorIds: [], movement: 'static',
          viewInstruction: 'The drifting object crosses the stationary wide view.' };
      }
    } else {
      raw.windows[0].actors.subject_47.performance = 'Turns the body toward the side entrance during this window.';
      raw.windows[0].actors.subject_47.placementChanges.facing = 'toward the side entrance';
      for (const window of raw.windows.slice(1)) window.actors.subject_47.placementChanges.facing = 'toward the side entrance';
    }
    input.sourceCues = directorNarrativeSourceCues({ version: 1, source: 'current-screenplay-passage', actionOwned: true, actionText: input.sourceAction });
    raw.sourceWindows = Object.fromEntries(input.sourceCues.map(cue => [cue.index, 0]));
    Object.assign(project.story.storyboard.sourceRanges[0], { sourceText: input.sourceAction, endOffset: input.sourceAction.length });
    const directed = normalizeDirectorShotTimeline(raw, input);
    Object.assign(shot, { action: input.sourceAction, camera: directed.camera, sound: directed.sound, timeline: directed.timeline });
    Object.assign(shot.continuity, directed.continuity); shot.startState = directorContinuityStateText(shot.continuity.start);
    shot.endState = directorContinuityStateText(shot.continuity.end); shot.continuity.stateDigest = directorContinuityStateDigest(shot);
    shot.timelineProvenance = directorTimelineProvenance(shot); shot.prompt = directorStructuredShotPrompt(shot, project.story);
    shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
    const before = copy({ project, plan }), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 0);
    const reply = tracedFinding(scope, { reason: 'The critic mistakenly alleges that START already contains the END result.' });
    const distinct = normalizeDirectorPlanSemanticReview(copy(reply), scope), originalReply = copy(reply);
    for (const key of ['sourceRefs', 'timedFactRefs']) reply.issues[0].comparisonEvidence[key].push(reply.issues[0].comparisonEvidence[key][0]);
    const normalized = normalizeDirectorPlanSemanticReview(reply, scope), facts = normalized.issues[0].comparisonEvidence.timedEvidence;
    assert.deepEqual(normalized, distinct, `Repeated exact citations retain the same complete finding for ${participant} input.`);
    assert.equal(reply.issues[0].comparisonEvidence.timedFactRefs.length, originalReply.issues[0].comparisonEvidence.timedFactRefs.length + 1);
    const START = facts.find(fact => fact.role === 'START').exactValue, END = facts.find(fact => fact.role === 'END').exactValue;
    if (emptyCast) {
      assert.deepEqual(START.actors, {}); assert.deepEqual(END.actors, {});
      assert.equal(START.props[0].location, 'starting point'); assert.equal(END.props[0].location, 'result point');
      assert.deepEqual(facts.find(fact => fact.role === 'performed').exactValue, {});
    } else {
      assert.equal(START.actors.subject_47.facing, 'toward the table'); assert.equal(END.actors.subject_47.facing, 'toward the side entrance');
      assert.match(facts.find(fact => fact.role === 'performed').exactValue.subject_47.action, /Turns the body/);
    }
    assert.equal(facts.find(fact => fact.role === 'camera').exactValue.movement, 'static');
    assert.match(scope.messages[0].content, /movement moves camera.*subjects\/environment.*static views/);
    assert.equal(normalized.passed, false, 'A witnessed false allegation stays a rejected fallible reply, not an app-generated approval.');
    assert.equal(normalized.issues[0].reason, reply.issues[0].reason); assert.deepEqual({ project, plan }, before);
  }
});

test('exact repeated focused citations select one ordered evidence set without editing native findings, object evidence or raw output', () => {
  const { project, plan } = fixture(2), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 1);
  const raw = tracedFinding(scope), registered = scope.objectEvidenceBinding.registry[0];
  raw.issues[0].objectEvidence = [{ target: { kind: 'registered-object', registryRef: registered.registryRef,
    description: registered.description }, sourceRef: raw.issues[0].comparisonEvidence.sourceRefs[0] }];
  raw.issues.push(copy(raw.issues[0])); raw.issues[1].reason = 'A separate native finding remains separate even when it cites the same facts.';
  const expected = normalizeDirectorPlanSemanticReview(copy(raw), scope), before = copy({ project, plan }), distinctRaw = copy(raw);
  for (const issue of raw.issues) {
    const evidence = issue.comparisonEvidence;
    evidence.sourceRefs = [evidence.sourceRefs[0], evidence.sourceRefs[0]];
    const [start, action, end, camera] = evidence.timedFactRefs;
    evidence.timedFactRefs = [start, action, start, end, camera, camera];
  }
  const originalReply = copy(raw); validateLocalAiOutput(raw, scope.schema);
  const normalized = normalizeDirectorPlanSemanticReview(raw, scope);
  assert.deepEqual(normalized, expected); assert.equal(normalized.passed, false); assert.equal(normalized.issues.length, 2);
  for (const [index, issue] of normalized.issues.entries()) {
    assert.equal(issue.reason, distinctRaw.issues[index].reason); assert.equal(issue.repairDirection, distinctRaw.issues[index].repairDirection);
    assert.deepEqual(issue.shotIds, distinctRaw.issues[index].shotIds); assert.equal(issue.origin, distinctRaw.issues[index].origin);
    assert.equal(issue.comparisonEvidence.requirementMeaning, distinctRaw.issues[index].comparisonEvidence.requirementMeaning);
    assert.equal(issue.comparisonEvidence.comparison, distinctRaw.issues[index].comparisonEvidence.comparison);
    assert.deepEqual(issue.objectEvidence, expected.issues[index].objectEvidence);
    assert.equal(issue.comparisonEvidence.semanticApproval, false); assert.equal(issue.comparisonEvidence.pixelApproval, false);
  }
  assert.equal(scope.schema.$defs.issue.properties.comparisonEvidence.properties.sourceRefs.uniqueItems, undefined);
  assert.equal(scope.schema.$defs.issue.properties.comparisonEvidence.properties.timedFactRefs.uniqueItems, undefined);
  assert.equal(scope.schema.$defs.issue.properties.shotIds.uniqueItems, true, 'Actual shot identity remains distinct.');
  assert.deepEqual(raw, originalReply); assert.deepEqual({ project, plan }, before);
});

test('v22 malformed or stale temporal comparison aliases cannot forge source/state evidence or become approval', () => {
  const { project, plan } = fixture(1), scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocationFor({ project, plan }), 0);
  const raw = tracedFinding(scope);
  for (const mutate of [evidence => { evidence.timedFactRefs = []; }, evidence => { evidence.timedFactRefs = ['T_UNKNOWN']; },
    evidence => { evidence.timedFactRefs = Array(33).fill(evidence.timedFactRefs[0]); }, evidence => { evidence.sourceRefs = ['S_UNKNOWN']; },
    evidence => { evidence.sourceRefs = Array(33).fill(evidence.sourceRefs[0]); },
    evidence => { evidence.timedFactRefs.push(evidence.timedFactRefs[0], 'T_UNKNOWN'); },
    evidence => { evidence.sourceRefs.push(evidence.sourceRefs[0], 'S_UNKNOWN'); },
    evidence => { evidence.sourceRefs = 'S0'; }, evidence => { evidence.timedFactRefs = [0]; },
    evidence => { evidence.sourceRefs = [null]; }, evidence => { evidence.timedFactRefs = null; }, evidence => { evidence.requirementMeaning = ''; },
    evidence => { evidence.comparison = ' '; }, evidence => { evidence.exactValue = { invented: true }; }]) {
    const bad = copy(raw); mutate(bad.issues[0].comparisonEvidence);
    assert.throws(() => normalizeDirectorPlanSemanticReview(bad, scope), error => error.code === 'director_plan_semantic_review_invalid' && error.retryableOutput);
  }
  for (const mutate of [fact => { fact.role = 'START'; fact.path += '/other'; }, fact => { fact.startSeconds = 99; },
    fact => { fact.exactValue = 'A fabricated supplied state.'; }]) {
    const stale = copy(scope); mutate(stale.timedEvidenceBinding.facts[raw.issues[0].comparisonEvidence.timedFactRefs[0]]);
    assert.throws(() => normalizeDirectorPlanSemanticReview(raw, stale), /exact scope-owned timed fact/);
  }
  const internal = copy(raw); internal.issues[0].comparisonEvidence.sourceRefs = [];
  validateLocalAiOutput(internal, scope.schema); assert.deepEqual(normalizeDirectorPlanSemanticReview(internal, scope).issues[0].comparisonEvidence.sourceEvidence, []);
  assert.equal(normalizeDirectorPlanSemanticReview(internal, scope).passed, false);
});

test('v22 compact temporal metadata roundtrips every exact path/time/role and preserves complete budgeted source and incoming evidence', () => {
  const { project, plan } = fixture(3), allocation = allocationFor({ project, plan }), before = copy({ project, plan });
  const scope = directorPlanSemanticReviewCheckpointScope(project, plan, allocation, 1, { contextTokens: 8192 });
  const packet = data(scope), raw = JSON.parse(scope.messages[1].content), table = raw.timedFactAuthority;
  assert.equal(table.encoding, 'window-role-paths-v1'); assert.equal(table.pathEncoding, 'json-pointer-segments-v1');
  for (const [alias, fact] of Object.entries(scope.timedEvidenceBinding.facts)) {
    const { exactValue, ...metadata } = fact;
    assert.deepEqual(packet.timedFactAuthority.facts[alias], metadata); assert.deepEqual(atPointer(packet, fact.path), exactValue);
  }
  assert.deepEqual(packet.adjacentPhysicalEndpoints.previousEnd.continuity.end, plan.shots[0].continuity.end);
  assert.equal(packet.currentShotFocus.allocatedSource.sourceText, plan.shots[1].action);
  assert.equal(scope.contextTokens, 8192); assert.equal(scope.maxTokens, 1600); assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
  const bad = copy(raw); const first = Object.keys(bad.timedFactAuthority.facts)[0]; bad.timedFactAuthority.facts[first][1] = 'END';
  assert.throws(() => unpackDirectorPlanSemanticReviewFacts(bad), /restore every exact canonical review fact/);
  const unknown = copy(raw); unknown.timedFactAuthority.facts[first][0] = 999;
  assert.throws(() => unpackDirectorPlanSemanticReviewFacts(unknown), /known exact focused window role/);
  const correction = { failedReply: tracedFinding(scope), instruction: 'Keep every exact rejected comparison and source word. CORRECTION TAIL' };
  const corrected = unpack(JSON.parse(directorPlanSemanticReviewCheckpointMessages(project, plan, allocation, scope, { correction })[1].content));
  assert.deepEqual(corrected.correction, correction); assert.deepEqual(corrected.timedFactAuthority, packet.timedFactAuthority);
  assert.deepEqual({ project, plan }, before);
});

// These explicit mock meanings exercise evidence ownership and routing. They
// do not prove that a native critic recognizes a missing story development.
function mockStoryCoverage(scope, edits = {}) {
  const binding = scope.storyCoverageBinding;
  return { checks: Object.entries(binding.sourceFields).map(([sourceRef, source]) => ({ sourceRef,
    verdict: 'covered', requiredMeaning: 'Preserve the essential causal meaning of this complete source field.',
    planRefs: [Object.keys(binding.planFields).find(ref => source.kind !== 'conclusion'
      || binding.planFields[ref].shotId === binding.finalShotId)],
    ...(source.kind === 'conclusion' && (edits[sourceRef]?.verdict || 'covered') === 'covered'
      ? { finalPlanRef: Object.keys(binding.planFields).find(ref => binding.planFields[ref].shotId === binding.finalShotId) } : {}),
    explanation: 'This explicit mock compares the source with its actual Plan realization.', repairShotIds: [], repairDirection: '',
    ...(edits[sourceRef] || {}) })), summary: 'Explicit mock whole-story coverage; not native quality or pixel evidence.' };
}

test('whole story coverage keeps the original outline and closing separate from an incomplete expanded Plan without requiring all directing details in the outline', () => {
  const { project, plan } = fixture(2), last = plan.shots.at(-1);
  project.story.script = 'The courier delivers the letter, returns home and opens the door.';
  project.story.endingPrompt = 'The courier opens the home door, enters, and closes it gently.';
  const events = plan.shots.map(shot => ({ id: shot.beatId, description: shot.action,
    dialogue: [], characterIds: shot.characterIds, locationId: shot.locationId }));
  const production = directorBuildProductionSource(project, allocationFor({ project, plan }), events);
  project.story.productionScript = production.productionScript;
  Object.assign(project.story.storyboard, production, { generatedEvents: copy(events) });
  const original = copy({ project, plan }), scope = directorPlanStoryCoverageScope(project, plan), request = unpack(JSON.parse(scope.messages[1].content));
  assert.equal(request.confirmedStory.script, project.story.script);
  assert.equal(request.confirmedStory.endingPrompt, project.story.endingPrompt);
  assert.equal(request.expandedProductionPlan.productionScript, production.productionScript);
  assert.deepEqual(request.plan.shots.map(shot => shot.action), plan.shots.map(shot => shot.action));
  assert.match(scope.messages[0].content, /big outline.*compatible staging/);
  assert.match(scope.messages[0].content, /omitted requested action\/change.*not fulfilled by lack of contradiction/);
  const endingRef = Object.keys(scope.storyCoverageBinding.sourceFields).find(ref => scope.storyCoverageBinding.sourceFields[ref].kind === 'conclusion');
  const raw = mockStoryCoverage(scope, { [endingRef]: { verdict: 'missing', requiredMeaning: project.story.endingPrompt,
    explanation: 'The closing Plan stops before reaching the requested home-door conclusion.', repairShotIds: [last.id],
    repairDirection: 'Extend the closing event to enter home and close the door while preserving the delivery.' } });
  validateLocalAiOutput(raw, scope.schema);
  const result = normalizeDirectorPlanStoryCoverage(raw, scope);
  assert.equal(result.passed, false); assert.equal(result.canonicalEnding, null);
  assert.deepEqual(result.issues[0].shotIds, [last.id]); assert.equal(result.issues[0].origin, 'production_plan');
  assert.equal(result.issues[0].sourceCoverage.verdict, 'missing');
  assert.equal(result.issues[0].sourceCoverage.source.text, project.story.endingPrompt);
  assert.deepEqual(directorPlanSemanticRepairFinding(result.issues[0]).sourceCoverage, result.issues[0].sourceCoverage);
  assert.deepEqual({ project, plan }, original);
});

test('coverage checks cover all original human directions with canonical selectors and bind a reviewed closing receipt to actual final Plan evidence', () => {
  const { project, plan } = fixture(3);
  project.idea = 'Deliver the package and return home.'; project.script = '말없이 전달하고 돌아온다. {"ending":"끝"}';
  project.comments = [{ id: 'c1', text: 'Keep the original identity and ending.', shotId: plan.shots[1].id }];
  const scope = directorPlanStoryCoverageScope(project, plan), raw = mockStoryCoverage(scope);
  validateLocalAiOutput(raw, directorPlanStoryCoverageSchema(scope));
  const result = normalizeDirectorPlanStoryCoverage(raw, scope);
  assert.equal(result.passed, true); assert.equal(directorPlanStoryCoverageCurrent(project, plan, result), true);
  assert.equal(result.checks.length, 5); assert.deepEqual(result.issues, []);
  assert.equal(result.canonicalEnding.sourceEndingPrompt, project.story.endingPrompt);
  assert.equal(result.canonicalEnding.finalShotId, plan.shots.at(-1).id);
  assert.ok(result.canonicalEnding.planEvidence.some(row => row.shotId === plan.shots.at(-1).id));
  assert.equal(result.canonicalEnding.finalPlanEvidence.shotId, plan.shots.at(-1).id);
  assert.equal(result.canonicalEnding.finalPlanRef, result.checks.find(row => row.source.kind === 'conclusion').finalPlanRef);
  assert.equal(result.checks.find(row => row.source.path === '/humanInput/script').source.text, project.script);
  for (const row of result.checks) for (const evidence of row.planEvidence)
    assert.deepEqual(evidence.value, scope.storyCoverageBinding.planFields[evidence.ref].value);
  assert.equal(result.pixelApproval, undefined); assert.equal(result.audioVerified, undefined);
  const altered = copy(result); altered.checks[0].source.text = 'Fabricated quote with the same fingerprint.';
  assert.equal(directorPlanStoryCoverageCurrent(project, plan, altered), false);
  const missing = copy(result); missing.checks.pop(); assert.equal(directorPlanStoryCoverageCurrent(project, plan, missing), false);
});

test('source coverage currentness rejects changed story, human direction, actual performance or final physical result while material bookkeeping stays outside authority', () => {
  const { project, plan } = fixture(2), scope = directorPlanStoryCoverageScope(project, plan);
  const receipt = normalizeDirectorPlanStoryCoverage(mockStoryCoverage(scope), scope);
  for (const edit of [p => { p.story.script += ' A new essential development.'; }, p => { p.story.endingPrompt += ' A new final outcome.'; },
    p => { p.script = 'New human ending direction.'; }, p => { p.plan.shots[0].action += ' A different event.'; },
    p => { p.plan.shots.at(-1).continuity.end.actors[0].position = 'another endpoint'; }]) {
    const changed = copy(project); edit(changed);
    assert.equal(directorPlanStoryCoverageCurrent(changed, changed.plan, receipt), false);
    assert.throws(() => directorPlanStoryCoverageMessages(changed, changed.plan, scope), /current whole-story coverage scope/);
  }
  const bookkeeping = copy(project); bookkeeping.plan.shots[0].sourceId = 'generated opening';
  bookkeeping.plan.shots[0].generatedReferenceIds = ['generated artifact']; bookkeeping.execution = { status: 'running' };
  assert.equal(directorPlanStoryCoverageCurrent(bookkeeping, bookkeeping.plan, receipt), true);
});

test('coverage transport never accepts a copied JSON reply, partial fields, invented selectors or unsupported ending approval', () => {
  const { project, plan } = fixture(2), scope = directorPlanStoryCoverageScope(project, plan), valid = mockStoryCoverage(scope);
  const ending = valid.checks.find(row => scope.storyCoverageBinding.sourceFields[row.sourceRef].kind === 'conclusion');
  for (const edit of [raw => { raw.checks.pop(); }, raw => { raw.checks[1].sourceRef = raw.checks[0].sourceRef; },
    raw => { raw.checks[0].planRefs = ['invented']; }, raw => { raw.checks[0].planRefs = []; },
    raw => { raw.checks[0].verdict = 'missing'; }, raw => { raw.checks[0].repairDirection = 'Rewrite the story instead.'; },
    raw => { raw.checks.find(row => row.sourceRef === ending.sourceRef).finalPlanRef =
      Object.keys(scope.storyCoverageBinding.planFields).find(ref => scope.storyCoverageBinding.planFields[ref].shotId === plan.shots[0].id); }]) {
    const raw = copy(valid); edit(raw);
    assert.throws(() => normalizeDirectorPlanStoryCoverage(raw, scope), { code: 'director_plan_story_coverage_invalid' });
  }
  assert.throws(() => normalizeDirectorPlanStoryCoverage(JSON.stringify(valid), scope), { code: 'director_plan_story_coverage_invalid' });
  const replaced = copy(scope); replaced.storyCoverageBinding.sourceFields.S0.text = 'Only this convenient scene.';
  assert.throws(() => normalizeDirectorPlanStoryCoverage(valid, replaced), /unchanged app-owned/);
  const incomplete = normalizeDirectorPlanStoryCoverage(mockStoryCoverage(scope, { [ending.sourceRef]: {
    verdict: 'uncertain', explanation: 'The required ending cannot be established from the actual authored closing event.',
    repairShotIds: [plan.shots.at(-1).id], repairDirection: 'Provide a coherent closing event that realizes the original requested ending.' } }), scope);
  const promoted = copy(incomplete); promoted.passed = true;
  assert.equal(directorPlanStoryCoverageCurrent(project, plan, promoted), false);
});

test('native coverage grammar chooses the outcome before its evidence and rejects incompatible pass/repair combinations without approval normalization', () => {
  const { project, plan } = fixture(2), scope = directorPlanStoryCoverageScope(project, plan), valid = mockStoryCoverage(scope);
  const branches = scope.schema.properties.checks.items.oneOf;
  assert.equal(branches.length, 3);
  for (const [index, branch] of branches.entries()) assert.deepEqual(Object.keys(branch.properties),
    ['verdict', 'sourceRef', 'requiredMeaning', 'planRefs', 'explanation', ...(index === 1 ? ['finalPlanRef'] : []), 'repairShotIds', 'repairDirection']);
  assert.deepEqual(branches[0].properties.verdict.enum, ['covered']);
  assert.equal(branches[0].properties.planRefs.minItems, 1);
  assert.equal(branches[0].properties.repairShotIds.maxItems, 0);
  assert.deepEqual(branches[0].properties.repairDirection.enum, ['']);
  assert.deepEqual(branches[1].properties.verdict.enum, ['covered']);
  assert.equal(branches[1].properties.finalPlanRef.$ref, '#/$defs/finalPlanRef');
  assert.deepEqual(branches[2].properties.verdict.enum, ['missing', 'contradicted', 'uncertain']);
  assert.equal(branches[2].properties.repairShotIds.minItems, 1);
  assert.equal(branches[2].properties.repairDirection.minLength, 1);
  assert.deepEqual(scope.schema.$defs.planRef.enum, Object.keys(scope.storyCoverageBinding.planFields));
  assert.deepEqual(scope.schema.$defs.finalPlanRef.enum, Object.keys(scope.storyCoverageBinding.planFields)
    .filter(ref => scope.storyCoverageBinding.planFields[ref].shotId === scope.storyCoverageBinding.finalShotId));
  validateLocalAiOutput(valid, scope.schema);
  for (const edit of [raw => { raw.checks[0].repairDirection = 'None required'; },
    raw => { raw.checks[0].planRefs = []; }, raw => { raw.checks[0].repairShotIds = [plan.shots[0].id]; },
    raw => { raw.checks[0].verdict = 'missing'; raw.checks[0].repairDirection = 'Perform the original omitted event.'; },
    raw => { raw.checks[0].verdict = 'uncertain'; raw.checks[0].repairShotIds = [plan.shots[0].id]; }]) {
    const raw = copy(valid); edit(raw); const before = copy(raw);
    assert.throws(() => validateLocalAiOutput(raw, scope.schema), { code: 'invalid-ai-output' });
    assert.throws(() => normalizeDirectorPlanStoryCoverage(raw, scope), { code: 'director_plan_story_coverage_invalid' });
    assert.deepEqual(raw, before, 'An incompatible raw verdict is retained unchanged and never promoted to approval.');
  }
  const ending = Object.entries(scope.storyCoverageBinding.sourceFields).find(([, source]) => source.kind === 'conclusion')[0];
  const missing = mockStoryCoverage(scope, { [ending]: { verdict: 'missing', explanation: 'The supplied final performance stops before the original closing action.',
    repairShotIds: [plan.shots.at(-1).id], repairDirection: 'Realize the original closing action in the last event.' } });
  validateLocalAiOutput(missing, scope.schema);
  assert.equal(normalizeDirectorPlanStoryCoverage(missing, scope).passed, false);
});

test('story coverage preflight preserves complete six-shot input and refuses oversized human directions without silent clipping', () => {
  const { project, plan } = fixture(6), scope = directorPlanStoryCoverageScope(project, plan);
  assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
  assert.equal(unpack(JSON.parse(scope.messages[1].content)).plan.shots.length, 6);
  project.script = 'Full original human requirements. '.repeat(3000); const before = copy(project);
  assert.throws(() => directorPlanStoryCoverageScope(project, plan), error =>
    error.code === 'director_plan_story_coverage_context_too_large' && /no content was discarded/.test(error.suggestedStrategy));
  assert.deepEqual(project, before);
});

test('coverage keeps original Story, ending and human words literal while compacting complete Plan evidence in fixed 8K and 16K', () => {
  for (const [count, contextTokens] of [[3, 8192], [6, 16384]]) {
    const { project, plan, transport } = fixture(count);
    project.style = project.story.bible + ' Preserve the authored marker-like text @T:0: exactly.';
    for (const [shotIndex, shot] of plan.shots.entries()) {
      for (const [windowIndex, window] of transport[shotIndex].raw.windows.entries())
        window.camera.viewInstruction = project.story.bible + ` View ${shotIndex}/${windowIndex}.`;
      shot.timeline = normalizeDirectorShotTimeline(transport[shotIndex].raw, transport[shotIndex].input).timeline;
      shot.timelineProvenance = directorTimelineProvenance(shot);
      shot.prompt = directorStructuredShotPrompt(shot, project.story);
      shot.promptProvenance = directorPromptProvenance(shot.action, shot.prompt);
    }
    const before = copy({ project, plan }), scope = directorPlanStoryCoverageScope(project, plan, { contextTokens });
    const plainSource = data(scope);
    // Exercise the overflow transport independently of admission. Its complete
    // result must still fit the real unchanged model/output/schema budget.
    const compactMessages = directorPlanStoryCoverageMessages(project, plan, { ...scope, inputTokenBudget: 0 });
    const wire = JSON.parse(compactMessages[1].content), restored = unpack(wire);
    assert.equal(scope.contextTokens, contextTokens);
    assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
    assert.equal(wire.confirmedStory.script, plainSource.confirmedStory.script);
    assert.equal(wire.confirmedStory.endingPrompt, plainSource.confirmedStory.endingPrompt);
    assert.deepEqual(wire.humanInput, plainSource.humanInput);
    assertLiteral(wire.humanInput);
    assert.equal(wire.confirmedStory.script, project.story.script);
    assert.equal(wire.confirmedStory.endingPrompt, project.story.endingPrompt);
    assert.equal(wire.humanInput.style, project.style);
    assert.deepEqual(restored, plainSource, 'Complete chronological Plan, selectors and source restore exactly.');
    assert.ok(wire.transportText?.values.length, 'Repeated Plan prose remains losslessly compacted.');
    assert.notEqual(wire.transportText.prefix, '@T:', 'Authored source cannot collide with a transport marker.');
    assert.equal(wire.confirmedStory.script.includes(wire.transportText.prefix), false);
    assert.equal(wire.confirmedStory.endingPrompt.includes(wire.transportText.prefix), false);
    assert.equal(JSON.stringify(wire.humanInput).includes(wire.transportText.prefix), false);
    assert.deepEqual({ project, plan }, before);
  }
});

test('combined whole-story coverage aliases restore every original source, chronological range and exact Plan selector without compositional loss', () => {
  const { project, plan } = fixture(24);
  project.script = 'Keep the full original direction: {"끝":"🟣"}. Preserve every causal action.';
  project.comments = [{ id: 'human', text: '기존 이야기의 끝과 모든 원문을 보존하세요. 📨' }];
  const events = plan.shots.map(shot => ({ id: shot.beatId, description: shot.action,
    dialogue: [], characterIds: shot.characterIds, locationId: shot.locationId }));
  const production = directorBuildProductionSource(project, allocationFor({ project, plan }), events);
  project.story.productionScript = production.productionScript;
  Object.assign(project.story.storyboard, production, { generatedEvents: copy(events) });
  const before = copy({ project, plan }), scope = directorPlanStoryCoverageScope(project, plan, { contextTokens: 1048576 });
  const wire = JSON.parse(scope.messages[1].content), input = unpack(wire), binding = scope.storyCoverageBinding;
  assert.equal(wire.storyCoverage.fieldValuesEncoding, 'json-pointer-value-v1');
  assert.equal(wire.storyCoverage.pathEncoding, 'json-pointer-segments-v1');
  assert.equal(wire.storyCoverage.shotIdsEncoding, 'chronological-index-v1');
  assert.equal(wire.storyCoverage.planFieldsEncoding, 'path-shot-tuple-v1');
  assert.equal(wire.storyCoverage.chronologicalShotIdsEncoding, 'plan-order-v1');
  assert.deepEqual(input.storyCoverage, { sourceFields: binding.sourceFields, planFields: binding.planFields,
    chronologicalShotIds: plan.shots.map(shot => shot.id), finalShotId: plan.shots.at(-1).id });
  assert.equal(input.confirmedStory.script, project.story.script);
  assert.equal(input.confirmedStory.endingPrompt, project.story.endingPrompt);
  assert.equal(input.humanInput.script, project.script);
  assert.deepEqual(input.humanInput.comments, project.comments);
  assert.equal(input.expandedProductionPlan.productionScript, project.story.productionScript);
  assert.deepEqual(input.expandedProductionPlan.sourceRanges, project.story.storyboard.sourceRanges.map(range =>
    Object.fromEntries(['shotId', 'eventId', 'startOffset', 'endOffset', 'startSeconds', 'endSeconds', 'duration'].map(key => [key, range[key]]))));
  for (const field of Object.values(binding.planFields)) {
    const exact = field.path.slice(1).split('/').reduce((value, key) => value[key.replaceAll('~1', '/').replaceAll('~0', '~')], input);
    assert.deepEqual(exact, field.value);
  }
  assert.deepEqual({ project, plan }, before);
  const badIndex = copy(wire); badIndex.storyCoverage.planFields.P0[1] = plan.shots.length;
  assert.throws(() => unpack(badIndex), /known exact chronological shot identity indices/);
  const malformedTuple = copy(wire); malformedTuple.storyCoverage.planFields.P0.pop();
  assert.throws(() => unpack(malformedTuple), /exact Plan selector path and shot owner tuple/);
});

test('final global and coverage native handoff preserves the complete actual 60-second request without changing conservative scope selection', () => {
  const actual = JSON.parse(readFileSync(new URL('./fixtures/director-semantic-native-admission-blank.json', import.meta.url), 'utf8'));
  const { project, plan } = actual, before = copy({ project, plan });
  const sha = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
  for (const [builder, expected, code] of [[directorPlanSemanticReviewGlobalScope, actual.expected[0], 'director_plan_semantic_review_context_too_large'],
    [directorPlanStoryCoverageScope, actual.expected[1], 'director_plan_story_coverage_context_too_large']]) {
    for (const nativeInputAdmission of [undefined, false, 'true', { kind: 'native-template-tokenize' }])
      assert.throws(() => builder(project, plan, { nativeInputAdmission }), { code });
    const scope = builder(project, plan, { nativeInputAdmission: true });
    assert.equal(scope.kind, expected.kind, 'An overflowing first story overview still falls back to the final narrative scope.');
    assert.equal(scope.admissionMode, 'native-template-tokenize'); assert.equal(scope.estimatedOverflow, true);
    assert.equal(scope.contextTokens, 16384); assert.equal(scope.maxTokens, expected.maxTokens);
    assert.equal(scope.estimatedInputTokens, expected.estimate); assert.equal(scope.inputTokenBudget, expected.inputBudget);
    assert.equal(scope.messageTokenBudget, expected.messageBudget);
    assert.equal(sha(scope.messages), expected.messagesSha256);
    assert.equal(sha(scope.schema), expected.schemaSha256);
    assert.equal(scope.authorityFingerprint, expected.authorityFingerprint);
    const complete = data(scope);
    assert.equal(sha(complete), expected.canonicalSha256);
    assert.equal(complete.plan.shots.length, 6);
    assert.equal(complete.confirmedStory.script, project.story.script);
    assert.equal(complete.confirmedStory.endingPrompt, project.story.endingPrompt);
    assert.equal(sha(project.story.script), actual.originalStorySha256);
    assert.equal(sha(project.story.endingPrompt), actual.originalEndingSha256);
    assert.equal(scope.messages.reduce((sum, message) => sum + Buffer.byteLength(message.content), 0), expected.utf8Bytes);
    assert.ok(expected.utf8Bytes <= 65536, 'The native runtime full UTF-8 request cap stays applicable.');
    assert.ok(JSON.stringify(scope.schema).length <= 16384, 'The unchanged native schema cap stays applicable.');
  }
  assert.deepEqual({ project, plan }, before);
});

test('native handoff requires an explicit caller capability on every full correction and never promotes negative critic output', () => {
  const { project, plan } = JSON.parse(readFileSync(new URL('./fixtures/director-semantic-native-admission-blank.json', import.meta.url), 'utf8'));
  const correction = { attempt: 1, error: 'Return the complete current rejected comparison. 📨',
    rejectedOutput: { passed: false, summary: 'The native comparison found an actual omission.',
      issues: [{ shotIds: [plan.shots.at(-1).id], objectEvidence: [], reason: 'The closing action remains incomplete.',
        repairDirection: 'Realize the complete original closing action.', origin: 'shot_plan' }] } };
  for (const [builder, messagesFor, code] of [[directorPlanSemanticReviewGlobalScope, directorPlanSemanticReviewMessages, 'director_plan_semantic_review_context_too_large'],
    [directorPlanStoryCoverageScope, directorPlanStoryCoverageMessages, 'director_plan_story_coverage_context_too_large']]) {
    const scope = builder(project, plan, { nativeInputAdmission: true }), complete = data(scope);
    for (const nativeInputAdmission of [undefined, false, 'true'])
      assert.throws(() => messagesFor(project, plan, scope, { correction, nativeInputAdmission }), { code });
    const modeOnly = copy(scope); delete modeOnly.admissionMode;
    assert.throws(() => messagesFor(project, plan, modeOnly, { correction, nativeInputAdmission: true }), { code });
    const messages = messagesFor(project, plan, scope, { correction, nativeInputAdmission: true });
    assert.deepEqual(unpack(JSON.parse(messages[1].content)), { ...complete, correction });
    const changed = copy(project); changed.story.endingPrompt += ' A different authored ending.';
    assert.throws(() => messagesFor(changed, plan, scope, { nativeInputAdmission: true }), /changed|current|authority|scope/i);
  }
  const global = directorPlanSemanticReviewGlobalScope(project, plan, { nativeInputAdmission: true });
  const negative = normalizeDirectorPlanSemanticReview(correction.rejectedOutput, global);
  assert.equal(negative.passed, false); assert.equal(negative.issues.length, 1);
  assert.equal(negative.issues[0].reason, correction.rejectedOutput.issues[0].reason);
  const coverage = directorPlanStoryCoverageScope(project, plan, { nativeInputAdmission: true });
  const ending = Object.keys(coverage.storyCoverageBinding.sourceFields).find(ref => coverage.storyCoverageBinding.sourceFields[ref].kind === 'conclusion');
  const raw = mockStoryCoverage(coverage, { [ending]: { verdict: 'missing', explanation: 'The actual final Plan misses the original ending.',
    repairShotIds: [plan.shots.at(-1).id], repairDirection: 'Perform the complete original ending in the final shot.' } });
  const before = copy(raw), result = normalizeDirectorPlanStoryCoverage(raw, coverage);
  assert.equal(result.passed, false); assert.deepEqual(raw, before);
});

test('small default scopes keep their old shape and native admission never expands focused detail or one-shot whole-plan scope selection', () => {
  const { project, plan } = fixture(2), plain = directorPlanSemanticReviewGlobalScope(project, plan);
  const optIn = directorPlanSemanticReviewGlobalScope(project, plan, { nativeInputAdmission: true });
  assert.equal(plain.kind, 'story-overview'); assert.deepEqual(optIn, plain);
  const coverage = directorPlanStoryCoverageScope(project, plan), admitted = directorPlanStoryCoverageScope(project, plan, { nativeInputAdmission: true });
  const { admissionMode, estimatedOverflow, ...unchanged } = admitted;
  assert.equal(admissionMode, 'native-template-tokenize'); assert.equal(estimatedOverflow, false);
  assert.deepEqual(unchanged, coverage);
  const small = fixture(1), old = directorPlanSemanticReviewGlobalScope(small.project, small.plan);
  assert.equal(old.kind, 'whole-plan');
  assert.deepEqual(directorPlanSemanticReviewGlobalScope(small.project, small.plan, { nativeInputAdmission: true }), old);
  project.script = 'Full authored human direction. '.repeat(3000);
  assert.throws(() => directorPlanSemanticReviewScopes(project, plan, { nativeInputAdmission: true }),
    { code: 'director_plan_semantic_review_context_too_large' });
});
