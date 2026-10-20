import test from 'node:test';
import assert from 'node:assert/strict';
import { directorStoryDraftSchema, directorStoryDraftMessages, normalizeDirectorStoryNarrativeDraft,
  normalizeDirectorStoryDraft, directorStoryWorldTasks, normalizeDirectorStoryWorld, directorApplyStoryWorlds,
  directorStoryFingerprint, directorStoryInputFingerprint, directorStoryDirectionScopes,
  directorStoryDirectionMessages, normalizeDirectorStoryDirection, directorStoryDirectionCorrection } from '../backend/director-story.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorContinuityFixture } from './helpers/director-continuity-fixture.mjs';

function fixture() {
  const referenceId = 'ref_46205ac0-a4ce-46b6-a8bf-2c3a4a873b02';
  const project = { idea: '', script: '', style: 'Natural realism.', targetSeconds: 20, language: 'English',
    references: [{ id: referenceId, role: 'auto', label: 'Dog portrait', description: '' }],
    referenceAnalysis: [{ referenceId, description: 'A golden-brown dog with floppy ears.', subjects: ['dog'],
      setting: 'Not visible.', style: 'Natural.', uncertainties: ['The surrounding place is unknown.'] }],
    creativeOutline: { objective: 'An older unapproved outline objective.', script: 'Old guidance only.', ending: 'Old guidance only.' } };
  const narrative = { title: 'The ball', synopsis: 'The dog moves a ball onto its mat.', bible: 'One dog, one ball and one shared room.',
    script: 'The dog nudges the ball toward the mat. The dog pushes the ball onto the mat and lies beside it.',
    endingPrompt: 'The dog lies beside the ball on the mat.', objective: 'Move the ball onto its mat.',
    characters: [{ id: 'dog', name: 'The Dog', appearance: 'Golden-brown fur and floppy ears.', imagePrompt: 'One golden-brown dog with floppy ears.', referenceIds: [referenceId] }],
    locations: [{ id: 'room', name: 'Room', description: 'A small empty room with a mat and shelf.', imagePrompt: 'An empty room with a mat beside a fixed shelf.', referenceIds: [] }],
    beats: [
      { id: 'approach', title: 'Nudge', description: 'The dog nudges the ball toward the mat.', cause: 'The ball lies off the mat.', result: 'The ball reaches the edge of the mat.', weight: 2, characterIds: ['dog'], locationId: 'room', referenceIds: [] },
      { id: 'resolve', title: 'Rest', description: 'The dog pushes the ball onto the mat and lies beside it.', cause: 'The ball reached the edge of the mat.', result: 'The dog lies beside the ball on the mat.', weight: 2, characterIds: ['dog'], locationId: 'room', referenceIds: [] },
    ] };
  return { project, narrative, referenceId };
}

function fullStory(narrative) {
  const { objective, ...story } = structuredClone(narrative);
  story.continuity = { objective, groups: [{ id: 'room-group', locationId: 'room', layout: 'Shelf on the left and doorway on the right.',
    axis: 'Shelf to doorway.', cameraSide: 'Near side of the shelf to doorway axis.', props: [] }] };
  for (const beat of story.beats) beat.groupId = 'room-group';
  return story;
}

function envelopeFixture() {
  const project = { idea: '', script: '', style: 'Natural realism.', targetSeconds: 60, language: 'English', references: [] };
  const story = { mode: 'references', title: 'The Brief Exchange', synopsis: 'A young man receives a sealed envelope from an unseen person.',
    bible: 'One young man in an ornate interior receives an envelope and steps forward.',
    script: 'The young man stands in the ornate interior, adjusting his stance. A momentary pause suggests the arrival of a guest. He takes a small, sealed cream-colored envelope extended by an unseen hand. He tucks the envelope into his suit jacket pocket. He then takes one deliberate step forward toward the center of the room.',
    endingPrompt: 'The young man stands one step further into the room, his suit jacket worn, the envelope secured in his pocket, and the ornate setting unchanged.',
    characters: [{ id: 'young-man', name: 'The Young Man', appearance: 'A young man in a navy suit.', imagePrompt: 'A full-body young man in a navy suit.', referenceIds: [] }],
    locations: [{ id: 'ornate-interior', name: 'Ornate Interior', description: 'Cabinet on the left and white table on the right.', imagePrompt: 'An empty interior with a fixed cabinet left and table right.', referenceIds: [] }],
    beats: [
      { id: 'beat-1', description: 'The young man stands in the ornate interior, adjusting his stance.', cause: 'He is waiting for a delivery.', result: 'He stands composed, his hands in his pockets.' },
      { id: 'beat-2', description: 'A momentary pause suggests the arrival of a guest.', cause: 'The young man senses someone is about to arrive.', result: 'He pauses at the arrival of an unseen person.' },
      { id: 'beat-3', description: 'He takes a small, sealed cream-colored envelope extended by an unseen hand.', cause: 'An unseen person extends a small, sealed cream-colored envelope toward him.', result: 'He has received the envelope and is holding it in his hand.' },
      { id: 'beat-4', description: 'He tucks the envelope into his suit jacket pocket.', cause: 'He needs to secure the envelope.', result: 'The envelope is inside his suit jacket pocket.' },
      { id: 'beat-5', description: 'He takes one deliberate step forward toward the center of the room.', cause: 'He is ready to process the envelope.', result: 'He has moved one step forward into the center of the room.' },
    ].map(beat => ({ ...beat, title: beat.id, weight: 2, characterIds: ['young-man'], locationId: 'ornate-interior', groupId: 'room-group', referenceIds: [] })),
    continuity: { objective: 'Receive a sealed envelope and step forward.', groups: [{ id: 'room-group', locationId: 'ornate-interior',
      layout: 'Cabinet on the left and table on the right.', axis: 'Cabinet to table.', cameraSide: 'Near side of the cabinet-to-table axis.', props: [
        { id: 'envelope', description: 'A small sealed cream-colored envelope.', initialState: { exists: true, location: 'offscreen', ownerId: 'young-man', visibility: 'hidden' } },
      ] }] } };
  return { project, story };
}

test('narrative writers register hand-only and offscreen causal participants without replacing explicit human actions', () => {
  const { project, story } = envelopeFixture();
  project.script = story.script;
  project.idea = 'Keep the unseen giver and the envelope exchange.';
  const before = structuredClone({ project, story });
  for (const [mode, options] of [['references', { narrativeOnly: true }], ['script', {}]]) {
    const messages = directorStoryDraftMessages(project, mode, undefined, options), request = JSON.parse(messages[1].content);
    assert.match(messages[0].content, /offscreen giver or a person shown only by a hand/);
    assert.match(messages[0].content, /included in that beat.characterIds/);
    assert.match(messages[0].content, /later shots can frame an actor offscreen/);
    assert.match(messages[0].content, /do not replace a human-authored giver or action/);
    assert.match(messages[0].content, /before the FIRST film action/);
    assert.match(messages[0].content, /receipt from another participant or pickup from an unheld source/);
    assert.match(messages[0].content, /recipient cannot already physically hold the same object/);
    assert.match(messages[0].content, /own already carried object from pocket to hand or between hands may retain ownerId/);
    assert.match(messages[0].content, /Hidden\/offscreen visibility alone establishes neither held nor unheld custody/);
    assert.equal(request.idea, project.idea);
    if (mode === 'script') assert.equal(request.suppliedScript, story.script);
    const schema = directorStoryDraftSchema([], 60, mode, options);
    assert.match(schema.properties.characters.description, /offscreen or hand-only giver/);
    assert.match(schema.properties.beats.items.properties.characterIds.description, /not a shot visibility list/);
  }
  assert.deepEqual({ project, story }, before);
});

test('scoped direction QA retains the complete cast registry and earliest receipt facts independently of beat membership or visibility', () => {
  const { project, story } = envelopeFixture();
  story.characters.push({ id: 'giver', name: 'The Unseen Giver', appearance: 'An adult courier.', imagePrompt: 'One adult courier.', referenceIds: [] });
  const before = structuredClone({ project, story });
  const scopes = directorStoryDirectionScopes(project, story, { contextTokens: 8192, partition: true });
  const narrative = scopes.find(scope => scope.kind === 'story-narrative'), world = scopes.find(scope => scope.kind === 'world-geometry');
  const expectedCast = story.characters.map(({ id, name }) => ({ id, name }));
  assert.deepEqual(narrative.payload.story.characters, expectedCast, 'Even a known actor missing from beat membership stays available for the semantic coverage comparison.');
  assert.deepEqual(world.payload.story.castRegistry, expectedCast);
  assert.deepEqual(world.payload.story.characters.map(actor => actor.id), ['young-man']);
  assert.deepEqual(narrative.criteria, ['ending_agreement', 'visible_causality']);
  assert.deepEqual(narrative.payload.story.beats, story.beats.map(({ referenceIds, title, weight, ...beat }) => beat));
  assert.equal(narrative.payload.story.script, story.script);
  assert.equal(narrative.payload.story.endingPrompt, story.endingPrompt);
  assert.deepEqual(world.payload.story.group.props[0].initialState, story.continuity.groups[0].props[0].initialState);
  assert.deepEqual(world.payload.story.beats[2], narrative.payload.story.beats[2]);
  const messages = directorStoryDirectionMessages(project, story, undefined, world);
  assert.match(messages[0].content, /visible_causality also checks causal-participant coverage/);
  assert.match(messages[0].content, /absent from the complete cast registry or its beat.characterIds/);
  assert.match(messages[0].content, /prop_coverage also checks initial physical custody/);
  assert.match(messages[0].content, /Cite both the prop initialState and the event source\/recipient/);
  assert.ok(scopes.every(scope => scope.estimatedInputTokens <= scope.inputTokenBudget));
  assert.deepEqual({ project, story }, before);
  const missing = structuredClone(story); missing.characters.pop();
  const missingScope = directorStoryDirectionScopes(project, missing, { partition: true }).find(scope => scope.kind === 'story-narrative');
  assert.deepEqual(missingScope.payload.story.characters, [{ id: 'young-man', name: 'The Young Man' }]);
  assert.equal(missing.characters.some(actor => actor.id === 'giver'), false, 'The scope never fabricates a living participant ID from prose.');
});

test('explicit participant and custody rejections flow into one complete narrative repair without mutating source facts or inventing IDs', () => {
  const { project, story } = envelopeFixture();
  project.idea = 'Keep the delivery from an unseen person.';
  const before = structuredClone({ project, story });
  const scopes = directorStoryDirectionScopes(project, story, { partition: true });
  const results = scopes.filter(scope => ['story-narrative', 'world-geometry'].includes(scope.kind)).map(scope => normalizeDirectorStoryDirection({ checks: scope.criteria.map(criterion => {
    const missingActor = criterion === 'visible_causality', wrongHolder = criterion === 'prop_coverage';
    return { criterion, passed: !missingActor && !wrongHolder,
      evidence: missingActor ? 'beat-3 has an unseen living giver, but the complete cast and beat characterIds contain only young-man.'
        : wrongHolder ? 'envelope initialState physically held by young-man conflicts with beat-3 first receiving it from an unseen giver.' : 'Explicit mocked unaffected check.',
      correction: missingActor ? 'Represent the requested living giver in the complete cast and beat membership, preserving the exchange.'
        : wrongHolder ? 'Keep the envelope at its source or with its known giver before beat-3; change custody only through the receipt.' : '' };
  }) }, scope));
  assert.ok(results.every(result => !result.passed));
  const correction = directorStoryDirectionCorrection(results);
  assert.match(correction, /visible_causality/); assert.match(correction, /prop_coverage/);
  const messages = directorStoryDraftMessages(project, 'references', correction, { previous: story, directionRepair: true, narrativeOnly: true });
  const request = JSON.parse(messages[1].content);
  assert.equal(request.correction, correction); assert.equal(request.idea, project.idea);
  assert.equal(request.currentStory.script, story.script); assert.equal(request.currentStory.endingPrompt, story.endingPrompt);
  assert.deepEqual(request.currentStory.characters, story.characters);
  assert.deepEqual(request.currentStory.beats, story.beats.map(({ groupId, ...beat }) => beat));
  assert.equal(request.currentStory.continuity, undefined);
  assert.match(request.instruction, /Repair the complete automatically generated narrative before approval/);
  assert.match(request.instruction, /Preserve observations and explicit human idea\/style/);
  assert.deepEqual({ project, story }, before);
});

test('automatic narrative wire requires the objective and a physical location without redundant model-owned world groups', () => {
  const { project, narrative } = fixture();
  for (const mode of ['random', 'references', 'idea']) {
    const schema = directorStoryDraftSchema(project.references, project.targetSeconds, mode, { narrativeOnly: true });
    validateLocalAiOutput(narrative, schema);
    assert.ok(schema.required.includes('objective')); assert.equal(schema.properties.objective.maxLength, 240);
    assert.equal(schema.properties.continuity, undefined); assert.equal(schema.properties.locations.minItems, 1);
    assert.equal(schema.properties.beats.items.properties.groupId, undefined);
    assert.equal(schema.properties.beats.items.properties.locationId.minLength, 1);
    const noLocation = structuredClone(narrative); noLocation.locations = [];
    assert.throws(() => validateLocalAiOutput(noLocation, schema));
    const redundant = fullStory(narrative);
    redundant.continuity.groups[0].locationId = project.references[0].id;
    assert.throws(() => validateLocalAiOutput(redundant, schema));
  }
  const full = directorStoryDraftSchema(project.references, project.targetSeconds, 'idea');
  assert.ok(full.required.includes('continuity')); assert.equal(full.properties.objective, undefined);
});

test('new narrative objective owns private stub worlds until focused layouts replace them without changing narrative facts', () => {
  const { project, narrative } = fixture(), before = structuredClone({ project, narrative });
  const first = normalizeDirectorStoryNarrativeDraft(narrative, project, { mode: 'references', output: true });
  assert.equal(first.status, 'draft'); assert.equal(first.worldPrepared, false);
  assert.equal(first.continuity.objective, narrative.objective);
  assert.notEqual(first.continuity.objective, project.creativeOutline.objective);
  const [task] = directorStoryWorldTasks(first);
  assert.match(task.id, /^world_[a-f0-9]{16}$/); assert.equal(task.locationId, 'room');
  assert.ok(first.beats.every(beat => beat.groupId === task.groupId));
  assert.match(first.continuity.groups[0].layout, /Unprepared/);
  const previous = { ...first, status: 'confirmed', confirmedAt: 'old-time', directionReview: { status: 'passed', inputFingerprint: directorStoryInputFingerprint(project) } };
  previous.fingerprint = directorStoryFingerprint(previous);
  const repeated = normalizeDirectorStoryNarrativeDraft(narrative, project, { mode: 'references', output: true, previous });
  assert.equal(repeated.id, first.id); assert.equal(repeated.status, 'draft');
  assert.equal(repeated.directionReview, undefined); assert.equal(repeated.confirmedAt, undefined); assert.equal(repeated.worldPrepared, false);
  const world = normalizeDirectorStoryWorld({ landmarks: [
    { id: 'shelf', label: 'Shelf', kind: 'fixed-fixture', attachedTo: 'environment', propId: '', position: 'On the left wall.', description: 'A fixed wooden shelf.' },
    { id: 'doorway', label: 'Doorway', kind: 'structure', attachedTo: 'environment', propId: '', position: 'On the right wall.', description: 'A fixed open doorway.' },
  ], axisFromId: 'shelf', axisToId: 'doorway', cameraSide: 'near-side', props: [
    { id: 'ball', description: 'A small yellow ball.', initialState: { exists: true, location: 'Off the mat beside the shelf.', heldBy: '', visibility: 'visible' } },
    { id: 'mat', description: 'A small blue mat.', initialState: { exists: true, location: 'Beside the shelf.', heldBy: '', visibility: 'visible' } },
  ] }, repeated, task);
  const prepared = directorApplyStoryWorlds(repeated, [world]);
  assert.equal(prepared.worldPrepared, true); assert.equal(prepared.continuity.objective, narrative.objective);
  assert.equal(prepared.continuity.groups[0].layout, world.layout); assert.doesNotMatch(prepared.continuity.groups[0].layout, /Unprepared/);
  for (const key of ['title', 'synopsis', 'script', 'bible', 'endingPrompt', 'characters', 'locations']) assert.deepEqual(prepared[key], narrative[key]);
  for (const [index, beat] of prepared.beats.entries()) assert.deepEqual(beat, { ...narrative.beats[index], groupId: task.groupId });
  assert.deepEqual({ project, narrative }, before);
});

test('narrative separation never remaps bad cast, location or reference identities and never silently shortens authored facts', () => {
  const { project, narrative, referenceId } = fixture();
  const invalid = edit => { const value = structuredClone(narrative); edit(value); return value; };
  for (const value of [
    invalid(value => value.beats[0].characterIds = ['absent-cast']),
    invalid(value => value.beats[0].locationId = referenceId),
    invalid(value => value.beats[0].locationId = ''),
    invalid(value => value.locations = []),
    invalid(value => value.locations[0].id = 'bad location ID'),
    invalid(value => value.characters.push(structuredClone(value.characters[0]))),
    invalid(value => value.characters[0].referenceIds = ['unknown-image']),
    invalid(value => value.beats[0].groupId = referenceId),
    invalid(value => value.continuity = { objective: value.objective, groups: [] }),
    invalid(value => value.objective = '한글 목적'),
    invalid(value => value.objective = 'A'.repeat(241)),
  ]) {
    const before = structuredClone(value);
    assert.throws(() => normalizeDirectorStoryNarrativeDraft(value, project, { mode: 'references', output: true }), error => error.retryableOutput === true);
    assert.deepEqual(value, before);
  }
  const value = invalid(value => value.objective = 'Move the ball onto its mat, then rest beside it.');
  assert.equal(normalizeDirectorStoryNarrativeDraft(value, project).continuity.objective, value.objective);
});

test('initial and whole narrative repairs omit prepared world ledgers while preserving all narrative and observed authority', () => {
  const { project, narrative } = fixture(), previous = normalizeDirectorStoryDraft(fullStory(narrative), project, { output: true, mode: 'references' });
  previous.continuity.groups[0].layout = 'A previous physical layout must not be copied into the narrative wire.';
  const before = structuredClone({ project, previous });
  const initial = directorStoryDraftMessages(project, 'references', undefined, { narrativeOnly: true });
  const repair = directorStoryDraftMessages(project, 'references', 'Make the ending visible.', { previous, directionRepair: true, narrativeOnly: true });
  for (const messages of [initial, repair]) {
    const request = JSON.parse(messages[1].content);
    assert.equal(request.continuityContract, undefined); assert.match(request.narrativeContract, /exact ID from locations, never an image reference ID/);
    assert.match(messages[0].content, /narrative ONLY/);
    assert.equal(request.references[0].observed.description, project.referenceAnalysis[0].description);
    assert.deepEqual(request.references[0].observed.uncertainties, project.referenceAnalysis[0].uncertainties);
    assert.doesNotMatch(messages[1].content, /previous physical layout/);
  }
  const current = JSON.parse(repair[1].content).currentStory;
  assert.equal(current.continuity, undefined); assert.equal(current.objective, narrative.objective);
  assert.ok(current.beats.every(beat => !('groupId' in beat)));
  for (const key of ['title', 'synopsis', 'bible', 'script', 'endingPrompt', 'characters', 'locations']) assert.deepEqual(current[key], previous[key]);
  assert.deepEqual({ project, previous }, before);
});

test('script and manually authored complete contracts retain their own world facts and validation', () => {
  const { project, narrative } = fixture(), full = fullStory(narrative), before = structuredClone(full);
  assert.deepEqual(directorStoryDraftSchema(project.references, 20, 'script', { narrativeOnly: true }), directorStoryDraftSchema(project.references, 20, 'script'));
  assert.deepEqual(directorStoryDraftMessages(project, 'script', undefined, { narrativeOnly: true }), directorStoryDraftMessages(project, 'script'));
  validateLocalAiOutput(full, directorStoryDraftSchema(project.references, 20, 'script'));
  const authored = normalizeDirectorStoryDraft(full, project, { mode: 'script', output: true });
  assert.equal(authored.worldPrepared, undefined); assert.equal(authored.continuity.groups[0].id, 'room-group');
  assert.equal(authored.continuity.groups[0].layout, full.continuity.groups[0].layout);
  assert.ok(authored.beats.every(beat => beat.groupId === 'room-group'));
  assert.throws(() => normalizeDirectorStoryNarrativeDraft(narrative, project, { mode: 'script' }), /authored-script/);
  const manual = normalizeDirectorStoryDraft(full, project, { mode: 'references', output: false });
  assert.equal(manual.continuity.groups[0].id, 'room-group'); assert.deepEqual(full, before);
});

test('narrative writing, whole-draft repair and existing causal QA retain the same purposeful progression standard', () => {
  const {project,narrative}=fixture();project.idea='Keep the dog quiet and preserve its floppy ears.';
  const story=normalizeDirectorStoryDraft(fullStory(narrative),project,{output:true,mode:'references'}),before=structuredClone({project,story});
  const scope=directorStoryDirectionScopes(project,story,{partition:true}).find(scope=>scope.kind==='story-narrative');
  const reviewMessages=directorStoryDirectionMessages(project,story,undefined,scope);
  assert.match(reviewMessages[0].content,/visible_causality: Build a clear beginning, connected development and completed visible or audible ending/);
  assert.match(reviewMessages[0].content,/Fail for missing goal-reaching progress or result, not written adjustments or background light/);
  const rejected=normalizeDirectorStoryDirection({checks:scope.criteria.map(criterion=>({criterion,passed:criterion!=='visible_causality',
    evidence:criterion==='visible_causality'?'The revised gestures do not advance the goal or cause a necessary consequence.':'The declared endpoint is consistent.',
    correction:criterion==='visible_causality'?'Restore the necessary actions leading to the completed changed result.':''}))},scope);
  assert.equal(rejected.passed,false);assert.equal(rejected.issues[0].criterion,'visible_causality');
  const correction=directorStoryDirectionCorrection(rejected),initial=directorStoryDraftMessages(project,'references',undefined,{narrativeOnly:true});
  const repair=directorStoryDraftMessages(project,'references',correction,{previous:story,directionRepair:true,narrativeOnly:true});
  for(const messages of [initial,repair]){
    assert.match(messages[0].content,/clear beginning, connected development and (?:a )?completed visible or audible ending/);
    assert.match(messages[0].content,/Preserve explicit human story direction, including quiet or unusual events/);
    const request=JSON.parse(messages[1].content);
    assert.match(request.directionContract,/Each action begins from the prior result and advances the intended sequence/);
    assert.equal(request.idea,project.idea);assert.equal(request.style,project.style);
    assert.equal(request.references[0].observed.description,project.referenceAnalysis[0].description);
    assert.deepEqual(request.references[0].observed.uncertainties,project.referenceAnalysis[0].uncertainties);
  }
  const repairData=JSON.parse(repair[1].content);
  assert.match(repairData.instruction,/keep each action necessary to that progress instead of replacing it with inventory or unmotivated gestures/);
  assert.match(repairData.instruction,/Preserve explicit human actions and their requested purpose/);
  assert.equal(repairData.correction,correction);assert.equal(repairData.currentStory.script,story.script);
  assert.deepEqual(repairData.currentStory.beats,story.beats.map(({groupId,...beat})=>beat));
  assert.deepEqual({project,story},before);
});

test('ordinary short-film writing and review require visible progress without demanding an obstacle or dramatic photo genre', () => {
  const { project, narrative } = fixture(), story = normalizeDirectorStoryDraft(fullStory(narrative), project, { output: true, mode: 'references' });
  const before = structuredClone({ project, story });
  const scope = directorStoryDirectionScopes(project, story, { partition: true }).find(scope => scope.kind === 'story-narrative');
  const review = directorStoryDirectionMessages(project, story, undefined, scope);
  assert.match(review[0].content, /[Aa]n obstacle or practical task is optional/);
  assert.match(review[0].content, /purpose may be an action, encounter, discovery, environmental change or deliberate visual presentation/);
  assert.match(review[0].content, /not written adjustments or background light/);
  assert.match(review[0].content, /Name the required transition; remove unrelated automatic filler without invented remote effects/);
  assert.match(review[0].content, /Judge essential goal\/result cues; optional unclear decor may be removed/);
  assert.match(review[0].content, /Still-image pose inspires identity, not a fixed opening pose/);
  for (const narrativeOnly of [false, true]) {
    const initial = directorStoryDraftMessages(project, 'references', undefined, { narrativeOnly });
    const repair = directorStoryDraftMessages(project, 'references', 'Remove the unrelated invented prop action.', { narrativeOnly, previous: story, directionRepair: true });
    for (const messages of [initial, repair]) {
      assert.match(messages[0].content, /clear beginning, connected development and (?:a )?completed visible or audible ending/);
      assert.match(messages[0].content, /An obstacle or practical task is optional/);
      assert.match(messages[0].content, /Choose (?:one shared art|ONE consistent film art) direction from the (?:requested|supplied) style/);
      assert.match(messages[0].content, /Their pose does not fix the film starting pose unless the human requests it/);
      assert.doesNotMatch(messages[0].content, /goal → visible obstacle|a simple obstacle|relative dramatic time/);
      assert.deepEqual(JSON.parse(messages[1].content).references[0].observed.uncertainties, project.referenceAnalysis[0].uncertainties);
    }
    assert.match(JSON.parse(repair[1].content).instruction, /Remove unrelated invented actions rather than inventing remote effects or hidden mechanisms/);
    if (narrativeOnly) assert.match(JSON.parse(initial[1].content).directionContract, /An obstacle or practical task is optional/);
  }
  const authored = { ...project, idea: 'The dog magically moves the toy without touching it.',
    script: 'Keep the magical movement and finish with the dog resting beside the toy.', style: 'Dramatic fantasy.' };
  const authoredRequest = JSON.parse(directorStoryDraftMessages(authored, 'script')[1].content);
  assert.equal(authoredRequest.idea, authored.idea); assert.equal(authoredRequest.suppliedScript, authored.script); assert.equal(authoredRequest.style, authored.style);
  assert.deepEqual({ project, story }, before);
});

test('service fixtures adapt only the new narrative wire without hiding invalid entity assignments', () => {
  const { project, narrative, referenceId } = fixture(), full = fullStory(narrative);
  const schema = directorStoryDraftSchema(project.references, 20, 'references', { narrativeOnly: true });
  full.continuity.groups[0].locationId = referenceId;
  const before = structuredClone(full), adapted = directorContinuityFixture(full, { schema });
  validateLocalAiOutput(adapted, schema); assert.deepEqual(adapted, narrative); assert.deepEqual(full, before);
  assert.doesNotThrow(() => normalizeDirectorStoryNarrativeDraft(adapted, project, { mode: 'references' }));
  full.beats[0].locationId = referenceId;
  const invalid = directorContinuityFixture(full, { schema });
  assert.equal(invalid.beats[0].locationId, referenceId);
  assert.throws(() => normalizeDirectorStoryNarrativeDraft(invalid, project, { mode: 'references' }), /exact known story location ID/);
  assert.deepEqual(directorContinuityFixture(full, { schema: directorStoryDraftSchema(project.references, 20, 'script') }), full);
});
