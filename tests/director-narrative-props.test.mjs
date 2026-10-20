import test from 'node:test';
import assert from 'node:assert/strict';
import { directorNarrativeWorldTasks, directorNarrativeHumanAuthority, directorNarrativeSourceConfirmationInput } from '../backend/director-narrative-plan.mjs';
import { directorNarrativePropExtractionScope, normalizeDirectorNarrativePropExtraction,
  directorNarrativePropCoverageScope, normalizeDirectorNarrativePropCoverage,
  directorNarrativePropOutputCorrectionScope,
  directorNarrativePropStartScope, normalizeDirectorNarrativePropStartStates } from '../backend/director-narrative-props.mjs';
import { directorStoryCausalPropSchema, normalizeDirectorStoryCausalProps } from '../backend/director-world.mjs';
import { directorStoryWorldTasks } from '../backend/director-story.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorPlanFingerprint } from '../backend/director-review.mjs';
import { directorPromptProvenance } from '../backend/director-shot-contract.mjs';
import { directorNativePropFixture, directorNativePropBranches, directorNativePropRecord, directorNativePropSlot } from './helpers/director-native-prop-fixture.mjs';
import { readFileSync } from 'node:fs';

const copy = value => structuredClone(value);
const causal = (id, description, eventId, field = 'description', origin = 'already-present-at-film-start', kind = 'movable-object') =>
  ({ id, description, kind, origin, sourceEvidence: { eventId, field } });
const coverageReply = (raw, eventUsage, scope) => directorNativePropFixture(scope.schema, raw.causalProps.map(prop => ({ ...copy(prop),
  usedByEventIds: Object.entries(eventUsage).filter(([, ids]) => ids.includes(prop.id)).map(([eventId]) => eventId) })));

function fixture() {
  // Explicit contract outputs below are authored test transport, never native
  // inference or evidence that the registry is semantically complete.
  const event = (id, locationId, description, cause, result) => ({ id, locationId, description, cause, result, characterIds: ['traveler'] });
  const project = { idea: '이미지에서 시작하는 이야기', script: '수정하지 말아야 하는 인간의 완전한 지시.',
    style: 'Gentle watercolor', spokenLanguage: 'Korean', references: [{ assetId: 'asset_12', details: '상자와 편지가 보이는 그림' }],
    referenceAnalysis: { materials: ['a sealed letter'] }, comments: [{ id: 'comment_1', text: '편지는 이미 상자 속에 있다.' }],
    story: { pipeline: 'narrative-first-v1', mode: 'script', title: 'The return', synopsis: 'A traveler finds a letter and takes it home.',
      script: 'A traveler opens a cedar box in the shed, finds a sealed letter inside, and carries it into the house.',
      bible: 'The same traveler and objects remain identifiable.', endingPrompt: 'The letter rests beside the window.',
      characters: [{ id: 'traveler', name: 'Traveler', appearance: 'A traveler wearing a plain blue jacket.' }],
      locations: [{ id: 'shed', name: 'Shed', description: 'A quiet wooden shed.' }, { id: 'house', name: 'House', description: 'A small house with a window.' }],
      beats: [event('open', 'shed', '여행자는 삼나무 상자를 열고 봉인된 편지를 꺼낸다.', '편지가 상자 안에 보관되어 있다.', '여행자가 편지를 들고 있다.'),
        { ...event('carry', 'house', 'The traveler carries the same letter into the house and places it by the window.', 'The letter was found in the shed.', 'The letter rests beside the window.'),
          dialogue: [{ speakerId: 'traveler', text: '돌아왔구나.' }] }],
      productionScript: 'The traveler opens the cedar box, lifts the letter, walks home, and rests the letter beside the window.' } };
  const task = directorNarrativeWorldTasks(project.story)[0];
  const newIdentityIds = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 }).newIdentityIds;
  const [boxId, letterId] = newIdentityIds;
  return { project, task, newIdentityIds, raw: { causalProps: [
    causal(boxId, 'A small cedar box with a hinged lid.', 'open'),
    causal(letterId, 'A sealed pale paper letter.', 'open', 'cause'),
  ] } };
}

const [boxId, letterId] = fixture().newIdentityIds;
const extractionReply = (raw, scope) => directorNativePropFixture(scope.schema, raw.causalProps);
const extract = (raw, scope) => normalizeDirectorNarrativePropExtraction(extractionReply(raw, scope), scope);

function covered(project, task, raw, eventUsage) {
  const extraction = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 });
  const proposed = extract(raw, extraction);
  const scope = directorNarrativePropCoverageScope(project, task, proposed, { contextTokens: 16384 });
  return { scope, ...normalizeDirectorNarrativePropCoverage(coverageReply(raw, eventUsage, scope), scope) };
}

test('active narrative script extraction retains actual world IDs and full human/source authority through independent coverage and state authoring', () => {
  const { project, task, raw } = fixture(), before = copy({ project, task, raw });
  const extraction = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 });
  assert.equal(extraction.task.id, task.id); assert.equal(extraction.task.groupId, task.id);
  assert.equal(extraction.story.mode, 'script'); assert.equal(extraction.story.pipeline, 'narrative-first-v1');
  const proposed = extract(raw, extraction);
  const coverageScope = directorNarrativePropCoverageScope(project, task, proposed, { contextTokens: 16384 });
  const corrected = normalizeDirectorNarrativePropCoverage(coverageReply(raw, { open: [boxId, letterId] }, coverageScope), coverageScope);
  const stateScope = directorNarrativePropStartScope(project, task, corrected.registry, { contextTokens: 16384 });
  const stateOutput = { propStates: [
    { propId: boxId, custody: 'unheld', holderId: '', location: 'Resting on the shed bench', visibility: 'visible', eventId: 'open', evidence: 'The traveler opens the existing box before lifting its contents.' },
    { propId: letterId, custody: 'unheld', holderId: '', location: 'Inside the closed cedar box', visibility: 'hidden', eventId: 'open', evidence: 'The later retrieval establishes a preexisting letter stored inside the box.' },
  ] };
  const result = normalizeDirectorNarrativePropStartStates(stateOutput, stateScope);
  for (const scope of [extraction, coverageScope, stateScope]) {
    assert.deepEqual(scope.payload.originalStory.script, project.story.script);
    assert.deepEqual(scope.payload.productionScript, project.story.productionScript);
    assert.deepEqual(scope.payload.humanAuthority, { idea: project.idea, script: project.script, style: project.style,
      references: project.references, referenceAnalysis: project.referenceAnalysis, comments: project.comments, spokenLanguage: 'Korean',
      humanEventDirections: { events: project.story.beats, removedEventIds: [] },
      authoredContext: { reasons: ['human-script', 'human-event-directions'] } });
    assert.deepEqual(scope.payload.completeCurrentEvents, [project.story.beats[0]]);
    assert.equal(scope.sourceFingerprint, extraction.sourceFingerprint);
    assert.ok(scope.inputTokens <= scope.inputBudget);
  }
  assert.equal(proposed.evidence[1].quote, project.story.beats[0].cause);
  assert.equal(corrected.registry.evidence[1].quote, project.story.beats[0].cause);
  assert.deepEqual(result.props[1].initialState, { exists: true, location: 'Inside the closed cedar box', ownerId: '', visibility: 'hidden' });
  assert.equal(stateScope.schema.properties.registryChecks, undefined);
  assert.equal(stateScope.payload.props.some(prop => 'initialState' in prop), false);
  assert.equal(stateScope.messages[1].content.includes('Pending independent'), false);
  assert.equal(corrected.coverage.semanticApproval, false); assert.equal(corrected.coverage.pixelApproval, false);
  assert.equal(result.passed, undefined); assert.equal(result.registryReview, undefined);
  assert.deepEqual({ project, task, raw }, before);
});

test('independent coverage can add an omitted object from exact immutable source without changing retained identity', () => {
  const { project, task, raw } = fixture(), extraction = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 });
  const proposal = extract({ causalProps: [raw.causalProps[0]] }, extraction);
  const scope = directorNarrativePropCoverageScope(project, task, proposal, { contextTokens: 16384 });
  assert.deepEqual(scope.payload.proposedRegistry.map(prop => prop.id), [boxId]);
  const { registry, coverage } = normalizeDirectorNarrativePropCoverage(coverageReply(raw, { open: [boxId, letterId] }, scope), scope);
  assert.deepEqual(registry.props.map(prop => prop.id), [boxId, letterId]);
  assert.deepEqual(registry.evidence[1], { propId: letterId, eventId: 'open', quote: project.story.beats[0].cause });
  assert.deepEqual(coverage.eventUsage, { open: [boxId, letterId] });
  assert.equal(coverage.passed, undefined);
});

test('coverage binds every event to actual corrected IDs and forbids changing the physical object behind a retained ID', () => {
  const { project, task, raw } = fixture(), { scope } = covered(project, task, raw, { open: [boxId, letterId] });
  const valid = coverageReply(raw, { open: [boxId, letterId] }, scope);
  const edits = [
    value => { directorNativePropRecord(value, boxId).description = 'A pale paper letter.'; },
    value => { value.causalProps['unknown-object'] = copy(directorNativePropRecord(value, boxId)); },
    value => { directorNativePropRecord(value, boxId).identity = { newId: boxId, description: 'A pale paper letter.' }; },
    value => { directorNativePropRecord(value, boxId).usedByEventIds.push('unknown-event'); },
    value => { directorNativePropRecord(value, letterId).usedByEventIds = []; },
    value => { delete directorNativePropRecord(value, boxId).usedByEventIds; },
    value => { directorNativePropRecord(value, boxId).usedByEventIds = ['carry']; },
    value => { directorNativePropRecord(value, boxId).usedByEventIds = ['none']; },
    value => { directorNativePropRecord(value, boxId).usedByEventIds = ['open', 'open']; },
    value => { value.eventUsage = { open: [boxId, letterId] }; },
    value => { directorNativePropRecord(value, letterId).sourceEvidence.field = 'script'; },
    value => { directorNativePropRecord(value, letterId).sourceEvidence.quote = 'Fabricated evidence'; },
  ];
  for (const edit of edits) {
    const value = copy(valid); edit(value); const before = copy(value);
    assert.throws(() => normalizeDirectorNarrativePropCoverage(value, scope), error => error.statusCode === 422);
    assert.deepEqual(value, before);
  }
  const replacementId = scope.newIdentityIds[0];
  const replaced = coverageReply({ causalProps: [causal(replacementId, 'A different red paper card.', 'open'), raw.causalProps[1]] }, { open: [replacementId, letterId] }, scope);
  assert.deepEqual(normalizeDirectorNarrativePropCoverage(replaced, scope).registry.props.map(prop => prop.id), [replacementId, letterId]);
});

test('a shared object in a later set preserves exact prior film-start appearance/state instead of backdating later carrying', () => {
  const { project, raw } = fixture(), task = directorNarrativeWorldTasks(project.story)[1];
  const earlierState = { exists: true, location: 'Inside the closed cedar box', ownerId: '', visibility: 'hidden' };
  const worlds = [{ id: directorNarrativeWorldTasks(project.story)[0].id, locationId: 'shed', props: [{ id: letterId, description: raw.causalProps[1].description, initialState: earlierState }] }];
  const extraction = directorNarrativePropExtractionScope(project, task, { worlds, contextTokens: 16384 });
  const local = { causalProps: [causal(letterId, raw.causalProps[1].description, 'carry')] };
  const proposed = extract(local, extraction);
  const coverage = directorNarrativePropCoverageScope(project, task, proposed, { worlds, contextTokens: 16384 });
  const registry = normalizeDirectorNarrativePropCoverage(coverageReply(local, { carry: [letterId] }, coverage), coverage).registry;
  const scope = directorNarrativePropStartScope(project, task, registry, { worlds, contextTokens: 16384 });
  assert.deepEqual(scope.payload.completeCurrentEvents[0].dialogue, project.story.beats[1].dialogue);
  assert.deepEqual(scope.payload.acceptedFilmStartStates, [{ propId: letterId, exists: true, holderId: '', location: earlierState.location, visibility: 'hidden' }]);
  const output = { propStates: [{ propId: letterId, custody: 'unheld', holderId: '', location: earlierState.location, visibility: 'hidden', eventId: 'open', evidence: 'The letter originally rests inside the closed box before the traveler retrieves it.' }] };
  assert.deepEqual(normalizeDirectorNarrativePropStartStates(output, scope).props[0].initialState, earlierState);
  const wrong = copy(output); wrong.propStates[0].custody = 'held'; wrong.propStates[0].holderId = 'traveler';
  assert.throws(() => normalizeDirectorNarrativePropStartStates(wrong, scope), /preserve its complete exact accepted film-start state/);
});

test('native reuse identity selects immutable appearance while physical role, origin, source and usage remain independent choices', () => {
  const { project, task, raw } = fixture();
  const initial = copy(raw); initial.causalProps[0].origin = 'physically-created-later-on-camera';
  const extracted = extract(initial, directorNarrativePropExtractionScope(project, task));
  const scope = directorNarrativePropCoverageScope(project, task, extracted);
  const value = coverageReply(raw, { open: [boxId, letterId] }, scope);
  directorNativePropRecord(value, boxId).kind = 'articulated-fixture'; directorNativePropRecord(value, boxId).sourceEvidence.field = 'cause';
  const before = copy(value), source = copy(project), result = normalizeDirectorNarrativePropCoverage(value, scope);
  assert.ok(directorNativePropRecord(value, boxId));
  assert.equal(directorNativePropRecord(value, boxId).description, undefined);
  assert.equal(result.registry.props[0].description, raw.causalProps[0].description);
  assert.deepEqual(result.registry.roles[0], { propId: boxId, kind: 'articulated-fixture', origin: 'already-present-at-film-start' });
  assert.equal(result.registry.evidence[0].quote, project.story.beats[0].cause);
  assert.deepEqual(result.coverage.eventUsage.open, [boxId, letterId]);
  assert.deepEqual(result.coverage.originalReply, before);
  assert.deepEqual(value, before); assert.deepEqual(project, source);
  assert.equal(result.coverage.semanticApproval, false); assert.equal(result.coverage.pixelApproval, false);
  for (const branch of directorNativePropBranches(scope.schema).filter(branch => !branch.properties.description)) {
    assert.deepEqual(branch.properties.id.enum, [boxId, letterId]); assert.equal(branch.properties.description, undefined);
    assert.equal(branch.properties.identity, undefined);
  }
  assert.deepEqual(scope.schema.properties.causalProps.required.slice(0, 2), ['slot_1', 'slot_2']);
});

test('coverage can select an omitted previously built object without reauthoring or resetting its identity', () => {
  const { project, raw } = fixture(), task = directorNarrativeWorldTasks(project.story)[1];
  const initialState = { exists: true, location: 'Inside the closed cedar box', ownerId: '', visibility: 'hidden' };
  const worlds = [{ props: [{ id: letterId, description: raw.causalProps[1].description, initialState }] }];
  const extractionScope = directorNarrativePropExtractionScope(project, task, { worlds, contextTokens: 16384 });
  const extracted = extract({ causalProps: [] }, extractionScope);
  const scope = directorNarrativePropCoverageScope(project, task, extracted, { worlds, contextTokens: 16384 });
  const value = directorNativePropFixture(scope.schema, [{ id: letterId, kind: 'movable-object',
    origin: 'already-present-at-film-start', sourceEvidence: { eventId: 'carry', field: 'description' }, usedByEventIds: ['carry'] }]);
  const result = normalizeDirectorNarrativePropCoverage(value, scope);
  assert.deepEqual(scope.payload.proposedRegistry, []);
  assert.deepEqual(result.registry.props[0], worlds[0].props[0]);
  assert.deepEqual(result.coverage.originalReply, value);
  const forged = copy(value); directorNativePropRecord(forged, letterId).identity = { newId: letterId, description: 'A different red paper card.' };
  assert.throws(() => normalizeDirectorNarrativePropCoverage(forged, scope), { code: 'invalid-ai-output' });
  const reset = copy(value); directorNativePropRecord(reset, letterId).origin = 'physically-created-later-on-camera';
  assert.throws(() => normalizeDirectorNarrativePropCoverage(reset, scope), /origin must preserve/);
});

test('animal objects and a genuinely object-free landscape use the same coverage protocol without forced object counts', () => {
  for (const animal of [true, false]) {
    const { project } = fixture();
    project.story.characters = animal ? [{ id: 'fox', name: 'Fox' }] : [];
    project.story.locations = [{ id: 'grove', name: 'Grove', description: 'A grove beside a stream.' }];
    project.story.script = animal ? 'A fox lifts a loose leaf to reveal a berry, then eats the berry.' : 'Mist thins over the stream as morning sunlight fills the grove.';
    delete project.story.productionScript;
    project.story.beats = [{ id: 'grove_event', locationId: 'grove', description: project.story.script, cause: 'Morning begins.', result: 'The grove is quiet.', characterIds: animal ? ['fox'] : [] }];
    const task = directorNarrativeWorldTasks(project.story)[0];
    const [leafId, berryId] = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 }).newIdentityIds;
    const raw = { causalProps: animal ? [causal(leafId, 'A loose brown leaf.', 'grove_event'), causal(berryId, 'A small red berry.', 'grove_event')] : [] };
    const { registry, coverage } = covered(project, task, raw, { grove_event: raw.causalProps.map(prop => prop.id) });
    assert.deepEqual(registry.props.map(prop => prop.id), raw.causalProps.map(prop => prop.id));
    assert.deepEqual(coverage.eventUsage.grove_event, raw.causalProps.map(prop => prop.id));
    assert.equal(coverage.semanticApproval, false);
    if (!animal) {
      const scope = directorNarrativePropStartScope(project, task, registry, { contextTokens: 16384 });
      assert.deepEqual(normalizeDirectorNarrativePropStartStates({ propStates: [] }, scope).props, []);
    }
  }
});

test('coverage preserves later on-camera creation while state authoring remains explicit and hidden before creation', () => {
  const { project, task } = fixture();
  project.story.script = 'The traveler folds a loose paper sheet into a paper crane.';
  project.story.beats = [{ id: 'fold', locationId: 'shed', description: project.story.script, cause: 'A flat sheet rests on the bench.', result: 'A newly folded crane rests on the bench.', characterIds: ['traveler'] }];
  const [sheetId, craneId] = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 }).newIdentityIds;
  const raw = { causalProps: [causal(sheetId, 'A loose paper sheet.', 'fold', 'cause'), causal(craneId, 'A folded paper crane.', 'fold', 'result', 'physically-created-later-on-camera')] };
  const { registry } = covered(project, task, raw, { fold: [sheetId, craneId] });
  const scope = directorNarrativePropStartScope(project, task, registry, { contextTokens: 16384 });
  const output = { propStates: [
    { propId: sheetId, custody: 'unheld', holderId: '', location: 'On the bench', visibility: 'visible', eventId: 'fold', evidence: 'The flat sheet rests on the bench before folding begins.' },
    { propId: craneId, custody: 'unheld', holderId: '', location: 'Not yet formed on the bench', visibility: 'offscreen', eventId: 'fold', evidence: 'The folding action physically forms the crane later in the film.' },
  ] };
  assert.equal(normalizeDirectorNarrativePropStartStates(output, scope).props[1].initialState.exists, false);
  const wrong = copy(output); wrong.propStates[1].visibility = 'visible';
  assert.throws(() => normalizeDirectorNarrativePropStartStates(wrong, scope), /physical creation occurs later/);
});

test('independent inventory correction preserves complete visual directing while app transport never filters an effect proposal by name', () => {
  for (const person of [false, true]) {
    const { project } = fixture();
    project.idea = ''; project.script = ''; project.references = []; project.comments = [];
    project.story.characters = person ? [{ id: 'mira', name: 'Mira' }] : [];
    project.story.locations = [{ id: 'shore', name: 'Shore', description: 'A still shore under evening light.' }];
    project.story.script = person
      ? 'Mira watches reflections ripple; a luminous aura expresses her renewed hope.'
      : 'Reflections ripple and twilight colors brighten the still shore.';
    project.story.synopsis = project.story.script; project.story.endingPrompt = project.story.script;
    project.story.productionScript = project.story.script;
    project.story.beats = [{ id: 'observe', locationId: 'shore', description: project.story.script,
      cause: 'Evening light reaches the shore.', result: 'The scene brightens without a handled object.', characterIds: person ? ['mira'] : [] }];
    const before = copy(project), task = directorNarrativeWorldTasks(project.story)[0];
    const extraction = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 });
    const conditionId = extraction.newIdentityIds[0];
    const raw = { causalProps: [causal(conditionId, 'A luminous reflected aura.', 'observe', 'description',
      'physically-created-later-on-camera', 'articulated-fixture')] };
    // A mocked mistaken AI proposal remains inspectable; transport does not
    // classify/delete objects. The independent mocked correction is not proof
    // of native semantic inference or approval of a shot.
    const proposed = extract(raw, extraction);
    assert.deepEqual(proposed.props.map(prop => prop.id), [conditionId]);
    const scope = directorNarrativePropCoverageScope(project, task, proposed, { contextTokens: 16384 });
    assert.deepEqual(scope.payload.completeCurrentEvents, project.story.beats);
    assert.equal(scope.payload.originalStory.script, project.story.script);
    assert.deepEqual(scope.payload.proposedRegistry, raw.causalProps);
  const output = directorNativePropFixture(scope.schema, []), result = normalizeDirectorNarrativePropCoverage(output, scope);
    assert.deepEqual(result.registry.props, []);
    assert.deepEqual(result.coverage.eventUsage, { observe: [] });
    assert.deepEqual(result.coverage.originalReply, output);
    assert.equal(result.coverage.semanticApproval, false); assert.equal(result.coverage.pixelApproval, false);
    assert.deepEqual(project, before);
  }
});

test('a physically handled unit keeps its exact source and identity regardless of a visual-sounding name', () => {
  const { project } = fixture();
  project.idea = ''; project.script = ''; project.references = []; project.comments = [];
  project.story.script = 'Mira lifts the portable lantern named Shimmer and carries it to the door; its light reflects on the wall.';
  project.story.productionScript = project.story.script;
  project.story.characters = [{ id: 'mira', name: 'Mira' }];
  project.story.locations = [{ id: 'room', name: 'Room' }];
  project.story.beats = [{ id: 'carry_light', locationId: 'room', description: project.story.script,
    cause: 'The lantern rests on the table.', result: 'Mira holds Shimmer by the door as reflections move.', characterIds: ['mira'] }];
  const before = copy(project), task = directorNarrativeWorldTasks(project.story)[0];
  const objectId = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 }).newIdentityIds[0];
  const raw = { causalProps: [causal(objectId, 'A portable brass lantern named Shimmer.', 'carry_light')] };
  const { scope, registry, coverage } = covered(project, task, raw, { carry_light: [objectId] });
  assert.deepEqual(scope.payload.completeCurrentEvents, project.story.beats);
  assert.equal(registry.props[0].id, objectId); assert.equal(registry.props[0].description, raw.causalProps[0].description);
  assert.deepEqual(registry.evidence, [{ propId: objectId, eventId: 'carry_light', quote: project.story.script }]);
  assert.deepEqual(coverage.eventUsage, { carry_light: [objectId] });
  assert.equal(coverage.semanticApproval, false); assert.equal(coverage.pixelApproval, false);
  assert.deepEqual(project, before);
});

test('every native scope is bounded without source truncation, auto context increase, forced states or fabricated approvals', () => {
  const { project, task, raw } = fixture();
  const extraction = directorNarrativePropExtractionScope(project, task), registry = extract(raw, extraction);
  const coverage = directorNarrativePropCoverageScope(project, task, registry);
  const state = directorNarrativePropStartScope(project, task, registry);
  for (const scope of [extraction, coverage, state]) {
    assert.equal(scope.contextTokens, 8192); assert.ok(scope.inputTokens <= scope.inputBudget);
    assert.equal(scope.samplingProfile, 'grounded'); assert.equal(scope.reasoningTokens, 1024);
    assert.equal(scope.maxTokens >= 900 && scope.maxTokens <= 2400, true);
  }
  assert.equal(coverage.maxCalls, 2); assert.equal(coverage.structuralOutputRetries, 1);
  assert.equal(coverage.schema.properties.eventUsage, undefined);
  for (const branch of directorNativePropBranches(coverage.schema)) {
    assert.deepEqual(branch.properties.usedByEventIds.items.enum, ['open']);
    assert.equal(branch.properties.usedByEventIds.minItems, 1);
    assert.equal(branch.properties.usedByEventIds.uniqueItems, true);
    assert.ok(branch.required.includes('usedByEventIds'));
  }
  validateLocalAiOutput(extractionReply(raw, extraction), extraction.schema);
  const originalBranches = directorStoryCausalPropSchema(project.story, extraction.task).properties.causalProps.items.oneOf;
  for (const branch of directorNativePropBranches(extraction.schema)) {
    const expanded = copy(branch), original = copy(originalBranches[0]);
    delete expanded.properties.origin; delete original.properties.origin;
    original.properties.id = { type: 'string', enum: extraction.newIdentityIds };
    assert.deepEqual(expanded, original, 'the new-key contract preserves every descriptive and exact source field');
    assert.deepEqual(branch.properties.origin.enum, originalBranches.flatMap(item => item.properties.origin.enum));
  }
  const oversized = copy(project); oversized.comments[0].text = 'Complete human direction '.repeat(5000); const before = copy(oversized);
  for (const run of [() => directorNarrativePropExtractionScope(oversized, task),
    () => directorNarrativePropCoverageScope(oversized, task, registry), () => directorNarrativePropStartScope(oversized, task, registry)]) {
    assert.throws(run, error => error.statusCode === 413 && /Nothing was truncated/.test(error.message));
  }
  assert.deepEqual(oversized, before);
});

test('coverage derives all local event entries from object-owned usage while preserving the original reply and exact source', () => {
  const { project, raw } = fixture();
  project.story.beats.splice(1, 0,
    { id: 'pause', locationId: 'shed', description: 'The traveler watches sunlight enter the shed.', cause: 'The door remains open.', result: 'The traveler pauses.', characterIds: ['traveler'] },
    { id: 'read', locationId: 'shed', description: 'The traveler reads the same sealed letter.', cause: 'The letter has been retrieved.', result: 'The traveler understands the message.', characterIds: ['traveler'] });
  const task = directorNarrativeWorldTasks(project.story)[0], before = copy(project);
  const extraction = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 });
  const registry = extract(raw, extraction);
  const scope = directorNarrativePropCoverageScope(project, task, registry, { contextTokens: 16384 });
  const output = coverageReply(raw, { open: [boxId, letterId], pause: [], read: [letterId] }, scope);
  const original = copy(output), result = normalizeDirectorNarrativePropCoverage(output, scope);
  assert.deepEqual(result.coverage.eventUsage, { open: [boxId, letterId], pause: [], read: [letterId] });
  assert.deepEqual(result.coverage.originalReply, original);
  assert.equal(result.registry.props.some(prop => 'usedByEventIds' in prop), false);
  assert.deepEqual(result.registry.evidence[1], { propId: letterId, eventId: 'open', quote: project.story.beats[0].cause });
  for (const branch of directorNativePropBranches(scope.schema)) assert.deepEqual(branch.properties.usedByEventIds.items.enum, ['open', 'pause', 'read']);
  assert.equal(result.coverage.semanticApproval, false); assert.equal(result.coverage.pixelApproval, false);
  assert.equal(result.coverage.passed, undefined);
  directorNativePropRecord(output, letterId).usedByEventIds.pop();
  assert.deepEqual(result.coverage.originalReply, original);
  assert.deepEqual(project, before);
});

test('shared source-selector grammar preserves both origin branches and every exact local event field', () => {
  const { project, task, raw } = fixture();
  for (let index = 0; index < 5; index++) project.story.beats.push({ id: 'pause_' + index, locationId: 'shed',
    description: 'The traveler pauses beside the box.', cause: 'Sunlight crosses the shed.', result: 'The box remains on the bench.', characterIds: ['traveler'] });
  const scope = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 });
  const originalSchema = directorStoryCausalPropSchema(project.story, scope.task);
  assert.ok(JSON.stringify(scope.schema).length < 12000, 'source grammar remains shared across identity keys');
  const originalSource = originalSchema.properties.causalProps.items.oneOf[0].properties.sourceEvidence;
  const actualSource = directorNativePropBranches(scope.schema)[0].properties.sourceEvidence;
  assert.deepEqual(actualSource, originalSource);
  for (const branch of directorNativePropBranches(scope.schema))
    assert.deepEqual(branch.properties.sourceEvidence, originalSource);
  const candidates = [raw, { causalProps: [{ ...copy(raw.causalProps[1]), origin: 'physically-created-later-on-camera' }] },
    { causalProps: [{ ...copy(raw.causalProps[0]), sourceEvidence: { eventId: 'pause_4', field: 'result' } }] }];
  for (const value of candidates) {
    validateLocalAiOutput(value, originalSchema); validateLocalAiOutput(extractionReply(value, scope), scope.schema);
    assert.deepEqual(extract(value, scope), normalizeDirectorStoryCausalProps(value, scope.story, scope.task));
  }
  for (const selector of [{ eventId: 'carry', field: 'description' }, { eventId: 'pause_4', field: 'script' },
    { eventId: 'pause_4', field: 'result', quote: 'Not a selector field.' }]) {
    const value = { causalProps: [{ ...copy(raw.causalProps[0]), sourceEvidence: selector }] };
    assert.throws(() => validateLocalAiOutput(value, originalSchema), { code: 'invalid-ai-output' });
    assert.throws(() => validateLocalAiOutput(extractionReply(value, scope), scope.schema), { code: 'invalid-ai-output' });
  }
  const registry = extract(raw, scope);
  const coverage = directorNarrativePropCoverageScope(project, task, registry, { contextTokens: 16384 });
  for (const branch of directorNativePropBranches(coverage.schema)) assert.deepEqual(branch.properties.sourceEvidence, actualSource);
  validateLocalAiOutput(coverageReply(raw, { open: [boxId, letterId] }, coverage), coverage.schema);
});

test('duplicate object-owned event references fail even when they fit the array length bound', () => {
  const { project, raw } = fixture();
  project.story.beats.push({ id: 'wait', locationId: 'shed', description: 'The traveler waits.', cause: 'Wind rises.', result: 'Rain begins.', characterIds: ['traveler'] });
  const task = directorNarrativeWorldTasks(project.story)[0], { scope } = covered(project, task, raw, { open: [boxId, letterId], wait: [] });
  const output = coverageReply(raw, { open: [boxId, letterId], wait: [] }, scope);
  directorNativePropRecord(output, boxId).usedByEventIds.push('open');
  assert.throws(() => normalizeDirectorNarrativePropCoverage(output, scope), /select each supplied local event once/);
});

test('active narrative adapter requires genuine assigned location IDs and does not broaden other script-mode extractors', () => {
  const { project, task } = fixture();
  const wrong = { ...task, id: 'world_invented' };
  assert.throws(() => directorNarrativePropExtractionScope(project, wrong), /application-assigned/);
  const oldStory = { ...project.story }; delete oldStory.pipeline;
  const legacyTask = directorStoryWorldTasks(oldStory)[0];
  assert.throws(() => directorStoryCausalPropSchema(oldStory, legacyTask), /application-assigned/);
});

test('inventory retains baseline human and unverified current-set shot directions by event identity with unassigned records and no approval promotion', () => {
  const { project, task, raw } = fixture();
  const authorityProject = copy(project);
  authorityProject.story.storyboard = { generatedEvents: copy(authorityProject.story.beats) };
  authorityProject.story.beats[0].description += ' Exact manual event direction Ω.';
  const manual = { id: 'old-opening-id', beatId: 'open', prompt: '원문 그대로 Ω: show a brass compass beside the cedar box.',
    description: 'An exact authored opening.', duration: 10, characterIds: ['traveler'], locationId: 'shed',
    timeline: { opening: '정확한 수동 시작 Ω', segments: [{ startSeconds: 0, endSeconds: 10, action: 'Keep the exact compass direction.' }] },
    continuity: { groupId: task.id, start: { props: [{ id: 'compass', location: 'Beside the cedar box.', ownerId: '' }] },
      end: { props: [{ id: 'compass', location: 'Beside the cedar box.', ownerId: '' }] }, cameraSide: 'near', transitionReason: 'Exact authored transition Ω.', stateDigest: 'not-human-text' },
    promptProvenance: { source: 'structured-ai', version: 1, rawPrompt: 'Rejected AI source.', promptDigest: 'outdated' },
    timelineProvenance: { passed: true }, cameraAuthority: { passed: true }, generatedTake: { path: 'not-human-text' } };
  const other = { id: 'old-house-id', beatId: 'carry', prompt: 'HOUSE-ONLY authored direction Ω.' };
  const unassigned = { id: 'manual-unassigned', beatId: 'old-removed-event', prompt: 'Unassigned exact direction Ω.', camera: { movement: 'static' } };
  authorityProject.plan = { title: 'Exact human plan title Ω.', storyId: 'source-story', shots: [manual, other, unassigned],
    review: { status: 'failed', instructions: 'server review is not human' }, progressReview: { status: 'passed' },
    providerMetadata: { rawOutput: 'not-human-text' } };
  const allocation = { shots: [{ id: 'new-opening-uuid', beatId: 'open', duration: 10 }, { id: 'new-house-uuid', beatId: 'carry', duration: 10 }] };
  // The working draft may already contain new generated directions. Only the
  // original operation-start source supplies saved human/unverified records.
  project.plan = { shots: [{ id: allocation.shots[0].id, beatId: 'open', prompt: 'NEW AUTOMATIC DRAFT' }] };
  const before = copy({ project, authorityProject, allocation });
  const options = { contextTokens: 16384, authorityProject, allocation };
  const extraction = directorNarrativePropExtractionScope(project, task, options);
  const registry = extract(raw, extraction);
  const coverage = directorNarrativePropCoverageScope(project, task, registry, options);
  const start = directorNarrativePropStartScope(project, task, registry, options);
  for (const scope of [extraction, coverage, start]) {
    const authority = scope.payload.humanAuthority, directions = authority.authoredContext.authoredPlanDirections;
    assert.deepEqual(directions.shots.map(shot => shot.id), [manual.id, unassigned.id]);
    assert.equal(directions.shots[0].prompt, manual.prompt); assert.deepEqual(directions.shots[0].timeline, manual.timeline);
    assert.deepEqual(directions.shots[0].continuity, { groupId: manual.continuity.groupId, start: manual.continuity.start,
      end: manual.continuity.end, cameraSide: 'near', transitionReason: manual.continuity.transitionReason });
    assert.deepEqual(directions.shots[1], unassigned);
    for (const key of ['review', 'progressReview', 'providerMetadata']) assert.equal(directions[key], undefined);
    for (const key of ['promptProvenance', 'timelineProvenance', 'cameraAuthority', 'generatedTake']) assert.equal(directions.shots[0][key], undefined);
    assert.deepEqual(authority.humanEventDirections.events, [authorityProject.story.beats[0]]);
    assert.deepEqual(authority.authoredContext.authoredPlanProjection.retainedShotIds, [manual.id, unassigned.id]);
    assert.deepEqual(authority.authoredContext.authoredPlanProjection.unassignedShotIds, [unassigned.id]);
    assert.deepEqual(authority.authoredContext.authoredPlanProjection.otherSlotShotIds, [other.id]);
    assert.equal(authority.authoredContext.authoredPlanProjection.scope, 'current-set-and-unassigned-records');
    assert.equal(authority.authoredContext.authoredPlanProjection.savedSourceChanged, false);
    assert.equal(authority.authoredContext.authoredPlanProjection.globalAuthoredShotCoverage, false);
    assert.equal(scope.payload.originalStory.script, project.story.script);
    assert.deepEqual(scope.payload.completeCurrentEvents, [project.story.beats[0]]);
    assert.equal(scope.sourceFingerprint, extraction.sourceFingerprint);
    assert.ok(scope.messages[0].content.includes('authoredPlanProjection describes source routing, not approval.'));
  }
  const sourceProject = copy(project);
  for (const event of sourceProject.story.beats) { event.dialogue ||= []; event.title ||= event.id; }
  const confirmed = directorNarrativeSourceConfirmationInput(sourceProject, allocation, 0, { authorityProject }).humanAuthority;
  const inventoryAuthority = copy(extraction.payload.humanAuthority);
  inventoryAuthority.authoredContext.authoredPlanProjection.scope = 'current-slot-and-unassigned-records';
  assert.deepEqual(JSON.parse(JSON.stringify(confirmed)), inventoryAuthority, 'source confirmation and inventory send the exact same domain projection');
  const changedAuthority = copy(authorityProject); changedAuthority.plan.shots[0].prompt += ' Human amendment.';
  assert.notEqual(directorNarrativePropExtractionScope(project, task, { ...options, authorityProject: changedAuthority }).sourceFingerprint, extraction.sourceFingerprint);
  assert.deepEqual({ project, authorityProject, allocation }, before);
});

test('current automatic receipts stay classified as app output while ambiguous saved assignment remains exact unassigned source', () => {
  const { project, task } = fixture();
  project.script = ''; project.story.storyboard = { generatedEvents: copy(project.story.beats) };
  const allocation = { shots: [{ id: 'fresh-opening', beatId: 'open' }, { id: 'fresh-house', beatId: 'carry' }] };
  const automatic = { id: 'old-opening', beatId: 'open', prompt: 'A generated opening proposal.', timeline: { marker: 'generated-only' } };
  automatic.promptProvenance = directorPromptProvenance('Writer transport fixture.', automatic.prompt);
  project.plan = { shots: [automatic], review: { scope: 'preproduction-contract', status: 'passed', semanticApproval: false } };
  // This is a matching classification receipt fixture, not a model/pixel
  // quality claim. Neither the receipt nor this proposal becomes human text.
  project.plan.review.planFingerprint = directorPlanFingerprint(project.plan);
  const before = copy(project), scope = directorNarrativePropExtractionScope(project, task, { allocation, contextTokens: 16384 });
  assert.equal(scope.payload.humanAuthority.authoredContext, undefined);
  assert.equal(scope.payload.humanAuthority.humanEventDirections, undefined);
  assert.equal(scope.messages[1].content.includes('generated-only'), false);
  assert.deepEqual(project, before);

  const ambiguous = copy(project);
  ambiguous.plan = { shots: [{ id: 'fresh-house', beatId: 'open', prompt: 'Exact ambiguously assigned direction Ω.' }] };
  const authority = directorNarrativeHumanAuthority(ambiguous, allocation, { eventIds: ['open'], scope: 'current-set-and-unassigned-records' });
  assert.deepEqual(authority.authoredContext.authoredPlanDirections.shots, ambiguous.plan.shots);
  assert.deepEqual(authority.authoredContext.authoredPlanProjection.unassignedShotIds, ['fresh-house']);
  assert.deepEqual(authority.authoredContext.authoredPlanProjection.otherSlotShotIds, []);
});

test('a human-only object remains literal source context without fabricated event evidence and binds exactly when the event supplies it', () => {
  const { project, task } = fixture();
  const manual = { id: 'human-opening', beatId: 'open', prompt: 'Show an independently manipulated brass compass Ω.' };
  project.plan = { shots: [manual] };
  const allocation = { shots: [{ id: 'fresh-opening', beatId: 'open' }, { id: 'fresh-house', beatId: 'carry' }] };
  const before = copy(project), scope = directorNarrativePropExtractionScope(project, task, { allocation, contextTokens: 16384 });
  assert.equal(scope.payload.humanAuthority.authoredContext.authoredPlanDirections.shots[0].prompt, manual.prompt);
  assert.equal(scope.payload.events.some(event => event.description.includes('brass compass')), false);
  assert.deepEqual(scope.payload.completeCurrentEvents, [before.story.beats[0]]);
  const objectId = scope.newIdentityIds[0];
  const unavailable = { causalProps: [causal(objectId, 'A brass navigation compass.', manual.id, 'prompt')] };
  assert.throws(() => extract(unavailable, scope), error => error.statusCode === 422);
  assert.deepEqual(project, before, 'the adapter does not invent a source event or rewrite original event fields to mint evidence');

  // An explicit event edit is a separate authored source, not an adapter
  // paraphrase of the human shot. Its complete field is selected unchanged.
  const edited = copy(project); edited.story.beats[0].description += '\n여행자는 황동 나침반을 펼쳐 확인한다. Ω';
  const editedScope = directorNarrativePropExtractionScope(edited, task, { allocation, contextTokens: 16384 });
  const result = extract({ causalProps: [causal(objectId, 'A brass navigation compass.', 'open')] }, editedScope);
  assert.deepEqual(result.evidence, [{ propId: objectId, eventId: 'open', quote: edited.story.beats[0].description }]);
  assert.equal(editedScope.payload.originalStory.script, before.story.script);
});

test('inventory without an allocation preserves every saved unverified shot as unassigned exact domain source', () => {
  const { project, task, raw } = fixture();
  project.plan = { shots: [{ id: 'old-opening', beatId: 'open', prompt: 'Exact opening Ω.' },
    { id: 'old-house', beatId: 'carry', prompt: 'Exact house Ω.', timeline: { note: 'Literal timeline Ω.' } }],
    review: { status: 'failed', revisionInstructions: 'Not human prose.' } };
  const before = copy(project), options = { contextTokens: 16384 };
  const extraction = directorNarrativePropExtractionScope(project, task, options);
  const registry = extract(raw, extraction);
  for (const scope of [extraction, directorNarrativePropCoverageScope(project, task, registry, options),
    directorNarrativePropStartScope(project, task, registry, options)]) {
    const context = scope.payload.humanAuthority.authoredContext;
    assert.deepEqual(context.authoredPlanDirections.shots, project.plan.shots);
    assert.deepEqual(context.authoredPlanProjection.unassignedShotIds, ['old-opening', 'old-house']);
    assert.deepEqual(context.authoredPlanProjection.otherSlotShotIds, []);
    assert.equal(context.authoredPlanDirections.review, undefined);
    assert.equal(context.authoredPlanProjection.savedSourceChanged, false);
  }
  assert.deepEqual(project, before);
});

test('one set inventory retains all of its assigned events while other-set saved directions stay routed to their own set', () => {
  const { project, task } = fixture();
  project.story.beats.splice(1, 0, { id: 'read_here', locationId: 'shed', description: 'The traveler reads the retrieved letter in the shed.',
    cause: 'The letter has been retrieved.', result: 'The traveler understands the message.', characterIds: ['traveler'] });
  const allocation = { shots: [{ id: 'new-open', beatId: 'open' }, { id: 'new-read', beatId: 'read_here' }, { id: 'new-carry', beatId: 'carry' }] };
  project.plan = { shots: [{ id: 'old-open', beatId: 'open', prompt: 'Exact opening direction.' },
    { id: 'old-read', beatId: 'read_here', prompt: 'Exact letter-reading direction Ω.' },
    { id: 'old-carry', beatId: 'carry', prompt: 'Exact separate house direction.' }] };
  const scope = directorNarrativePropExtractionScope(project, task, { allocation, contextTokens: 16384 });
  const context = scope.payload.humanAuthority.authoredContext;
  assert.deepEqual(context.authoredPlanDirections.shots, project.plan.shots.slice(0, 2));
  assert.deepEqual(context.authoredPlanProjection.retainedShotIds, ['old-open', 'old-read']);
  assert.deepEqual(context.authoredPlanProjection.otherSlotShotIds, ['old-carry']);
  assert.deepEqual(scope.payload.completeCurrentEvents, project.story.beats.slice(0, 2));
});

test('native new identity slots exclude every cast, location and registered object across current, saved and prior worlds', () => {
  const { project, task } = fixture();
  const initial = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 });
  const candidates = initial.newIdentityIds;
  project.story.characters.push({ id: candidates[0], name: 'Another actor' });
  project.story.locations.push({ id: candidates[1], name: 'Another place' });
  project.story.continuity = { groups: [{ props: [{ id: candidates[2], description: 'One registered blue object.' }] }] };
  project.plan = { shots: [{ id: 'prior-shot', continuity: { start: { props: [{ id: candidates[3] }] }, end: { props: [{ id: candidates[4] }] } } }] };
  const authorityProject = copy(project);
  authorityProject.story.continuity.groups.push({ props: [{ id: candidates[5], description: 'One saved separate object.' }] });
  const worlds = [{ id: 'another-world', props: [{ id: candidates[6], description: 'One brass dial.',
    initialState: { exists: true, location: 'Inside another set.', ownerId: '', visibility: 'hidden' } }] }];
  const before = copy({ project, authorityProject, worlds });
  const scope = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384, authorityProject, worlds });
  assert.equal(scope.newIdentityIds.length, scope.maxActiveProps);
  assert.equal(new Set(scope.newIdentityIds).size, 8);
  for (const id of candidates.slice(0, 7)) assert.equal(scope.newIdentityIds.includes(id), false);
  assert.deepEqual(scope.payload.newIdentityIds, scope.newIdentityIds);
  assert.deepEqual(scope.retainedIdentities.map(prop => prop.id), [candidates[6]]);
  const native = extractionReply({ causalProps: [causal(scope.newIdentityIds[0], 'One green physical handle.', 'open')] }, scope);
  for (const wrongId of ['traveler', 'shed', ...candidates.slice(0, 7)]) {
    const wrong = copy(native); directorNativePropRecord(wrong, scope.newIdentityIds[0]).id = wrongId;
    if (wrongId === candidates[6]) directorNativePropRecord(wrong, wrongId).description = 'A different proposed unit.';
    assert.throws(() => normalizeDirectorNarrativePropExtraction(wrong, scope), { code: 'invalid-ai-output' });
  }
  assert.deepEqual({ project, authorityProject, worlds }, before);
});

test('native coverage reserves a distinct namespace after extraction and keeps duplicate rows rejected without renaming', () => {
  const { project, task, raw } = fixture();
  const extraction = directorNarrativePropExtractionScope(project, task);
  const registry = extract(raw, extraction), coverage = directorNarrativePropCoverageScope(project, task, registry);
  for (const id of registry.props.map(prop => prop.id)) assert.equal(coverage.newIdentityIds.includes(id), false);
  const native = coverageReply(raw, { open: [boxId, letterId] }, coverage);
  const forged = copy(native); directorNativePropRecord(forged, boxId).description = raw.causalProps[0].description;
  const before = copy(forged);
  assert.throws(() => normalizeDirectorNarrativePropCoverage(forged, coverage), { code: 'invalid-ai-output' });
  assert.deepEqual(forged, before, 'a malformed native identity is not renamed into an allowed slot');
  const repeated = { causalProps: [copy(directorNativePropRecord(native, boxId)), copy(directorNativePropRecord(native, boxId))] };
  assert.throws(() => normalizeDirectorNarrativePropCoverage(repeated, coverage), { code: 'invalid-ai-output' });
  assert.deepEqual(native, coverageReply(raw, { open: [boxId, letterId] }, coverage));
});

test('native extraction reuses prior immutable description while independently selecting kind, origin and exact source', () => {
  const { project, raw } = fixture(), task = directorNarrativeWorldTasks(project.story)[1];
  const existing = { id: 'old_physical_unit', description: raw.causalProps[1].description,
    initialState: { exists: true, location: 'Inside the original box.', ownerId: '', visibility: 'hidden' } };
  const scope = directorNarrativePropExtractionScope(project, task, { worlds: [{ props: [existing] }], contextTokens: 16384 });
  const native = directorNativePropFixture(scope.schema, [{ id: existing.id, kind: 'movable-object',
    origin: 'already-present-at-film-start', sourceEvidence: { eventId: 'carry', field: 'result' } }]);
  const before = copy(native), result = normalizeDirectorNarrativePropExtraction(native, scope);
  assert.deepEqual(result.props, [existing]);
  assert.deepEqual(result.roles, [{ propId: existing.id, kind: directorNativePropRecord(native, existing.id).kind, origin: directorNativePropRecord(native, existing.id).origin }]);
  assert.equal(result.evidence[0].quote, project.story.beats[1].result);
  assert.deepEqual(native, before);
  const rewritten = copy(native); directorNativePropRecord(rewritten, existing.id).description = 'An unrelated different unit.';
  assert.throws(() => normalizeDirectorNarrativePropExtraction(rewritten, scope), { code: 'invalid-ai-output' });
  const invented = copy(native); directorNativePropRecord(invented, existing.id).origin = 'physically-created-later-on-camera';
  assert.throws(() => normalizeDirectorNarrativePropExtraction(invented, scope), /origin must preserve/);
});

test('native identity keys require one explicit active or null choice and reject old repeated-array replies without loss', () => {
  const { project, task, raw } = fixture();
  const extraction = directorNarrativePropExtractionScope(project, task);
  const registry = extract(raw, extraction), coverage = directorNarrativePropCoverageScope(project, task, registry);
  for (const [scope, normalize, valid] of [
    [extraction, normalizeDirectorNarrativePropExtraction, extractionReply(raw, extraction)],
    [coverage, normalizeDirectorNarrativePropCoverage, coverageReply(raw, { open: [boxId, letterId] }, coverage)],
  ]) {
    const properties = scope.schema.properties.causalProps;
    assert.equal(properties.type, 'object'); assert.equal(properties.additionalProperties, false);
    assert.deepEqual(properties.required, Object.keys(properties.properties));
    assert.equal(new Set(properties.required).size, properties.required.length);
    assert.equal(properties.properties.slot_1.$ref, '#/$defs/physicalRecord');
    assert.equal(properties.required.length, 8);
    const unusedId = properties.required.at(-1);
    assert.equal(valid.causalProps[unusedId], null, 'the provider explicitly selects unused slots');
    for (const mutate of [
      value => { delete value.causalProps[unusedId]; },
      value => { value.causalProps.unknown = copy(directorNativePropRecord(value, boxId)); },
      value => { value.causalProps = [copy(directorNativePropRecord(value, boxId)), copy(directorNativePropRecord(value, boxId))]; },
    ]) {
      const invalid = copy(valid); mutate(invalid); const before = copy(invalid);
      assert.throws(() => normalize(invalid, scope), { code: 'invalid-ai-output' });
      assert.deepEqual(invalid, before, 'invalid identities are never renamed, merged or pruned');
    }
    const empty = directorNativePropFixture(scope.schema, []);
    const normalized = normalize(empty, scope);
    assert.deepEqual((normalized.registry || normalized).props, []);
    if (normalized.coverage) assert.deepEqual(normalized.coverage.originalReply, empty);
  }
});

test('physical-record transport natively enforces eight active object limit and every independent native role and exact source', () => {
  const { project, task } = fixture(), extraction = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 });
  const raw = { causalProps: extraction.newIdentityIds.map((id, index) => causal(id, 'Independent physical unit ' + index + '.', 'open', 'description',
    index % 2 ? 'physically-created-later-on-camera' : 'already-present-at-film-start', index % 2 ? 'articulated-fixture' : 'movable-object')) };
  const registry = extract(raw, extraction), scope = directorNarrativePropCoverageScope(project, task, registry, { contextTokens: 16384 });
  const eight = coverageReply(raw, { open: raw.causalProps.map(prop => prop.id) }, scope);
  const before = copy(eight), normalized = normalizeDirectorNarrativePropCoverage(eight, scope);
  assert.equal(normalized.registry.props.length, 8);
  assert.deepEqual(normalized.registry.roles, raw.causalProps.map(({ id, kind, origin }) => ({ propId: id, kind, origin })));
  assert.deepEqual(normalized.coverage.originalReply, before); assert.equal(normalized.coverage.semanticApproval, false);
  assert.equal(extraction.maxTokens, 1800); assert.equal(scope.maxTokens, 2400); assert.equal(scope.contextTokens, 16384);
  const ninth = copy(eight), addedId = scope.newIdentityIds[0];
  ninth.causalProps[addedId] = { description: 'An additional independent physical unit.', kind: 'movable-object',
    origin: 'already-present-at-film-start', sourceEvidence: { eventId: 'open', field: 'cause' }, usedByEventIds: ['open'] };
  assert.throws(() => validateLocalAiOutput(ninth, scope.schema), { code: 'invalid-ai-output' });
  const invalidBefore = copy(ninth);
  assert.throws(() => normalizeDirectorNarrativePropCoverage(ninth, scope), { code: 'invalid-ai-output' });
  assert.deepEqual(ninth, invalidBefore, 'strict active limit never silently loses the ninth authored object');
});

test('one inventory correction receives exact rejected identities and complete unchanged source within the original budget', () => {
  const { project, task } = fixture(), extraction = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 });
  const raw = { causalProps: extraction.newIdentityIds.map((id, index) => causal(id, 'Independent physical unit ' + index + '.', 'open')) };
  const registry = extract(raw, extraction), scope = directorNarrativePropCoverageScope(project, task, registry, { contextTokens: 16384 });
  const rejected = coverageReply(raw, { open: raw.causalProps.map(prop => prop.id) }, scope);
  for (const [index, id] of scope.newIdentityIds.entries()) rejected.causalProps[id] = {
    description: 'Proposed additional source detail ' + index + '.', kind: 'articulated-fixture', origin: 'physically-created-later-on-camera',
    sourceEvidence: { eventId: 'open', field: 'result' }, usedByEventIds: ['open'],
  };
  const originalProject = copy(project), originalScope = copy(scope), originalReply = copy(rejected);
  assert.throws(() => normalizeDirectorNarrativePropCoverage(rejected, scope), { code: 'invalid-ai-output' });
  const correction = directorNarrativePropOutputCorrectionScope(scope, rejected, 'Return at most eight distinct objects supported by this location’s events.');
  assert.deepEqual(correction.payload.outputCorrection.rejectedReply, originalReply);
  assert.equal(Object.values(correction.payload.outputCorrection.rejectedReply.causalProps).filter(Boolean).length, 16);
  for (const field of ['originalStory', 'productionScript', 'humanAuthority', 'completeCurrentEvents', 'events', 'proposedRegistry', 'previouslyBuiltProps'])
    assert.deepEqual(correction.payload[field], scope.payload[field], 'complete original scope field ' + field);
  assert.deepEqual(correction.schema, scope.schema); assert.equal(correction.sourceFingerprint, scope.sourceFingerprint);
  assert.equal(correction.maxTokens, 2400); assert.equal(correction.reasoningTokens, 1024); assert.equal(correction.contextTokens, 16384);
  assert.equal(correction.maxCalls, 1); assert.equal(correction.structuralOutputRetries, 0);
  assert.ok(correction.inputTokens <= correction.inputBudget);
  assert.throws(() => normalizeDirectorNarrativePropCoverage(rejected, correction), { code: 'invalid-ai-output' },
    'presenting a rejected inventory never prunes it or grants approval');
  // This explicit authored fixture represents a second native choice, not an
  // application semantic inventory inference or proof of model performance.
  const nativeChoice = coverageReply(raw, { open: raw.causalProps.map(prop => prop.id) }, correction);
  directorNativePropRecord(nativeChoice, raw.causalProps[1].id).sourceEvidence.field = 'cause';
  directorNativePropRecord(nativeChoice, raw.causalProps[1].id).origin = 'already-present-at-film-start';
  const result = normalizeDirectorNarrativePropCoverage(nativeChoice, correction);
  assert.equal(result.registry.props.length, 8);
  assert.deepEqual(result.coverage.originalReply, nativeChoice);
  assert.equal(result.coverage.semanticApproval, false); assert.equal(result.coverage.pixelApproval, false);
  assert.equal(result.registry.evidence[1].quote, project.story.beats[0].cause);
  assert.deepEqual(project, originalProject); assert.deepEqual(scope, originalScope); assert.deepEqual(rejected, originalReply);
});

test('inventory correction preserves malformed native fields for the writer and never manufactures a missing runtime reply', () => {
  const { project, task, raw } = fixture(), extraction = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 });
  const value = extractionReply(raw, extraction); value.causalProps.unknown_native_identity = { forged: 'original rejected raw' };
  const before = copy(value), correction = directorNarrativePropOutputCorrectionScope(extraction, value, 'An unknown native identity is not expected.');
  assert.deepEqual(correction.payload.outputCorrection.rejectedReply, before);
  assert.throws(() => normalizeDirectorNarrativePropExtraction(value, correction), { code: 'invalid-ai-output' });
  assert.deepEqual(value, before);
  const runtimeFailure = directorNarrativePropOutputCorrectionScope(extraction, undefined, 'The previous answer did not finish.');
  assert.equal(Object.hasOwn(runtimeFailure.payload.outputCorrection, 'rejectedReply'), false);
  assert.equal(runtimeFailure.maxTokens, extraction.maxTokens); assert.equal(runtimeFailure.contextTokens, extraction.contextTokens);
  assert.throws(() => directorNarrativePropOutputCorrectionScope({ ...extraction, stage: 'film-start-state' }, value, 'Rejected'), TypeError);
});

test('physical slots reject schema-valid duplicate selectors without deduplication or role and evidence rewriting', () => {
  const { project, task, raw } = fixture(), extraction = directorNarrativePropExtractionScope(project, task, { contextTokens: 16384 });
  const registry = extract(raw, extraction), coverage = directorNarrativePropCoverageScope(project, task, registry, { contextTokens: 16384 });
  for (const [scope, normalize, value] of [
    [extraction, normalizeDirectorNarrativePropExtraction, extractionReply(raw, extraction)],
    [coverage, normalizeDirectorNarrativePropCoverage, coverageReply(raw, { open: [boxId, letterId] }, coverage)],
  ]) {
    value.causalProps.slot_2 = copy(value.causalProps.slot_1);
    value.causalProps.slot_2.kind = 'articulated-fixture'; value.causalProps.slot_2.sourceEvidence.field = 'cause';
    value.causalProps.slot_2.origin = 'physically-created-later-on-camera';
    validateLocalAiOutput(value, scope.schema);
    const before = copy(value);
    assert.throws(() => normalize(value, scope), /Select each application-assigned object identity once/);
    assert.deepEqual(value, before);
    const correction = directorNarrativePropOutputCorrectionScope(scope, value, 'Select distinct known identities.');
    assert.deepEqual(correction.payload.outputCorrection.rejectedReply, before);
    assert.deepEqual(correction.payload.originalStory, scope.payload.originalStory);
    assert.throws(() => normalize(value, correction), /Select each application-assigned object identity once/);
  }
});

test('more than eight retained identity candidates remain selectable within eight actual records', () => {
  const { project } = fixture(), task = directorNarrativeWorldTasks(project.story)[1];
  const props = Array.from({ length: 12 }, (_, index) => ({ id: 'prior_' + index, description: 'Prior independent physical unit ' + index + '.',
    initialState: { exists: true, location: 'On its original support ' + index + '.', ownerId: '', visibility: 'hidden' } }));
  const worlds = [{ id: 'prior-set', locationId: 'shed', props }], before = copy({ project, worlds });
  const extraction = directorNarrativePropExtractionScope(project, task, { worlds, contextTokens: 16384 });
  assert.equal(extraction.retainedIdentities.length, 12);
  assert.equal(Object.keys(extraction.schema.properties.causalProps.properties).length, 8);
  const selected = [props[11], props[0]].map(prop => ({ id: prop.id, kind: 'movable-object', origin: 'already-present-at-film-start',
    sourceEvidence: { eventId: 'carry', field: 'description' } }));
  const reply = directorNativePropFixture(extraction.schema, selected), registry = normalizeDirectorNarrativePropExtraction(reply, extraction);
  assert.deepEqual(registry.props, [props[11], props[0]]);
  const coverage = directorNarrativePropCoverageScope(project, task, registry, { worlds, contextTokens: 16384 });
  assert.equal(coverage.retainedIdentities.length, 12);
  const result = normalizeDirectorNarrativePropCoverage(directorNativePropFixture(coverage.schema, selected.map(row => ({ ...row, usedByEventIds: ['carry'] }))), coverage);
  assert.deepEqual(result.registry.props, registry.props);
  assert.deepEqual(result.coverage.eventUsage, { carry: ['prior_11', 'prior_0'] });
  assert.equal(result.coverage.semanticApproval, false); assert.equal(result.coverage.pixelApproval, false);
  assert.deepEqual({ project, worlds }, before);
});

test('actual rejected sixteen-key inventory remains whole correction evidence while native physical records are bounded to eight', () => {
  const actual = JSON.parse(readFileSync(new URL('./fixtures/director-narrative-props-fixed-records.json', import.meta.url), 'utf8'));
  const before = copy(actual), extraction = directorNarrativePropExtractionScope(actual.project, actual.task, actual.options);
  const rows = Object.entries(actual.extraction.rawOutput.causalProps).filter(([, value]) => value !== null).map(([id, prop]) => ({ id, ...prop }));
  const extractionReply = directorNativePropFixture(extraction.schema, rows);
  const registry = normalizeDirectorNarrativePropExtraction(extractionReply, extraction);
  assert.deepEqual(registry, actual.extraction.result);
  assert.equal(extraction.sourceFingerprint, actual.extraction.sourceFingerprint);
  const scope = directorNarrativePropCoverageScope(actual.project, actual.task, registry, actual.options);
  assert.equal(scope.retainedIdentities.length + scope.newIdentityIds.length, 16);
  assert.equal(scope.schema.properties.causalProps.required.length, 8);
  assert.ok(JSON.stringify(scope.schema).length <= 16384);
  for (const rejected of actual.rejectedReplies) {
    const original = copy(rejected), correction = directorNarrativePropOutputCorrectionScope(scope, rejected.output, rejected.reason);
    assert.equal(Object.values(rejected.output.causalProps).filter(Boolean).length, 16);
    assert.throws(() => normalizeDirectorNarrativePropCoverage(rejected.output, correction), { code: 'invalid-ai-output' });
    assert.deepEqual(correction.payload.outputCorrection.rejectedReply, rejected.output);
    for (const field of ['originalStory', 'productionScript', 'humanAuthority', 'completeCurrentEvents', 'events', 'proposedRegistry', 'previouslyBuiltProps'])
      assert.deepEqual(correction.payload[field], scope.payload[field], field + ' remains complete');
    assert.deepEqual(correction.schema, scope.schema);
    assert.equal(correction.sourceFingerprint, scope.sourceFingerprint);
    assert.equal(correction.contextTokens, 16384); assert.equal(correction.maxTokens, 2400); assert.equal(correction.reasoningTokens, 1024);
    assert.equal(correction.maxCalls, 1); assert.equal(correction.structuralOutputRetries, 0);
    assert.ok(correction.inputTokens <= correction.inputBudget);
    assert.deepEqual(rejected, original);
  }
  assert.deepEqual(actual, before);
});
