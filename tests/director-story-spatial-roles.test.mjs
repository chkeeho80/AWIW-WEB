import test from 'node:test';
import assert from 'node:assert/strict';
import { directorStoryDraftSchema, directorStoryDraftMessages, normalizeDirectorStoryDraft,
  directorStoryDirectionCorrection, directorStorySpatialRoleScope, directorStorySpatialRoleSchema,
  directorStorySpatialRoleMessages, normalizeDirectorStorySpatialRoles, directorStoryDirectionScopes,
  directorStoryDirectionMessages } from '../backend/director-story.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const copy = value => structuredClone(value);
const retryable = error => error.statusCode === 422 && error.retryableOutput === true;
function fixture() {
  // Durable Native20 narrative facts. Classifications below are explicit
  // critic fixtures, not evidence that a native model reached this verdict.
  const project = { idea: 'Keep the complete decanter arrangement.', script: '', style: 'Natural realism.', targetSeconds: 60, language: 'English',
    references: [{ id: 'man-reference', role: 'auto', label: 'Man', description: '' }],
    referenceAnalysis: [{ referenceId: 'man-reference', description: 'A young man in a suit stands in one room with a small table and drapery.',
      subjects: ['young man'], setting: 'A richly decorated room.', style: 'Natural.', uncertainties: ['The exact identity of the thin table object is uncertain.'] }] };
  const story = { mode: 'references', title: "The Curator's Reflection", synopsis: 'PRIVATE DUPLICATE SYNOPSIS', bible: 'PRIVATE DUPLICATE BIBLE',
    script: 'The young man walks toward the table, his gaze settling on the tall, thin object—a hand-blown glass decanter. He reaches across the table, carefully lifting the decanter. He carries it a few steps to a designated, empty gilded stand near the drapery. He sets the decanter precisely onto the stand, aligning it with the molding. He pauses, surveying the newly arranged tableau with a satisfied expression.',
    endingPrompt: 'The young man stands back in the opulent room, the decanter perfectly placed on the stand as he turns to face the viewer, his expression calm and resolved.',
    characters: [{ id: 'man', name: 'The Young Man', appearance: 'A young man in a navy suit.', imagePrompt: 'PRIVATE CHARACTER MATERIAL PROMPT', referenceIds: ['man-reference'] }],
    locations: [
      { id: 'opulent_room', name: 'Opulent Room', description: 'An opulent interior room with blue drapery, carpeting and gilded architectural details.', imagePrompt: 'PRIVATE ROOM MATERIAL PROMPT', referenceIds: [] },
      { id: 'gilded_stand', name: 'Gilded Stand', description: 'A designated, empty gilded stand near the drapery.', imagePrompt: 'PRIVATE STAND MATERIAL PROMPT', referenceIds: [] },
      { id: 'small_table', name: 'Small Table', description: 'A small white-clothed table with a gold base holding a tall thin object.', imagePrompt: 'PRIVATE TABLE MATERIAL PROMPT', referenceIds: [] },
    ],
    beats: [
      ['beat_1', 'The young man walks toward the table and notices the decanter.', 'The young man is in the opulent room and notices the decanter on the table.', 'He is focused on the decanter.', 'small_table'],
      ['beat_2', 'He reaches across the table, carefully lifting the decanter.', 'He decides to move the decanter to the gilded stand.', 'The decanter is now in his hands.', 'small_table'],
      ['beat_3', 'He carries it a few steps to a designated, empty gilded stand near the drapery.', 'He is moving the decanter toward the stand.', 'The decanter is in proximity to the stand.', 'opulent_room'],
      ['beat_4', 'He sets the decanter precisely onto the stand, aligning it with the molding.', 'He wants to complete the arrangement.', 'The decanter is perfectly placed on the stand.', 'gilded_stand'],
      ['beat_5', 'He pauses, surveying the newly arranged tableau.', 'He has completed the arrangement.', 'He is satisfied with the arrangement.', 'gilded_stand'],
      ['beat_6', 'The young man stands back in the opulent room and faces the viewer.', 'He stands back to admire his work.', 'The decanter is placed on the stand and the man faces the viewer.', 'opulent_room'],
    ].map(([id, description, cause, result, locationId]) => ({ id, title: id, description, cause, result, locationId, characterIds: ['man'], weight: 2, referenceIds: [], groupId: 'group_' + locationId })),
    continuity: { objective: 'Move the ornate decanter from the table to the gilded stand.', groups: ['opulent_room', 'gilded_stand', 'small_table'].map(locationId => ({ id: 'group_' + locationId, locationId,
      layout: 'PRIVATE UNPREPARED WORLD STUB', axis: 'PRIVATE UNPREPARED AXIS', cameraSide: 'PRIVATE UNPREPARED SIDE', props: [] })) } };
  const roles = { locationRoles: [
    { locationId: 'opulent_room', role: 'physical-set', physicalSetId: 'opulent_room', evidence: 'The enclosing room contains the table, stand and drapery; the complete sequence remains inside it.', correction: '' },
    { locationId: 'gilded_stand', role: 'fixed-landmark', physicalSetId: 'opulent_room', evidence: 'Its description is a stand near the room drapery, and beat_4 places the decanter onto it.', correction: 'Keep gilded_stand as a fixed object within opulent_room and stage beats 4 and 5 in opulent_room, preserving placement and survey actions.' },
    { locationId: 'small_table', role: 'fixed-landmark', physicalSetId: 'opulent_room', evidence: 'Its description is a table holding an object, and beats 1 and 2 approach and lift within the same room.', correction: 'Keep small_table inside opulent_room and stage beats 1 and 2 in opulent_room, preserving approach and pickup.' },
  ] };
  return { project, story, roles };
}

function fiveReferenceStory() {
  const { project, story } = fixture();
  const sized = (label, length) => (label + ' ' + 'The red coat, tied blue ribbon, brass key and quiet room stay visible. '.repeat(Math.ceil(length / 60))).slice(0, length - 9) + ' FULL END';
  const ids = Array.from({ length: 5 }, (_, index) => 'reference_' + String(index + 1).padStart(32, '0'));
  project.references = ids.map((id, index) => ({ id, role: index < 3 ? 'character' : 'location', label: 'Image ' + index,
    description: 'Keep all human reference details for Image ' + index + ', even before choosing its actual use.' }));
  project.referenceAnalysis = ids.map((referenceId, index) => ({ referenceId,
    description: sized('Distinct complete grounding observation ' + index, 1900), subjects: [sized('Full distinguishing subject ' + index, 200)],
    setting: sized('Full observed environment ' + index, 250), style: 'Natural daylight.', uncertainties: ['Hidden areas cannot be verified.'] }));
  story.script = sized('Approved screenplay with exact dialogue: "Keep the ribbon tied."', 770);
  story.characters = [{ id: 'man', name: 'Man', appearance: sized('Man in red coat', 220), referenceIds: [] },
    { id: 'visitor', name: 'Visitor', appearance: sized('Visitor in blue coat', 190), referenceIds: [] }];
  story.locations = [{ id: 'room', name: 'First room', description: sized('Gray room and table', 260), referenceIds: [ids[3]] },
    { id: 'hall', name: 'Hall', description: sized('Hall with brass latch', 250), referenceIds: [ids[4]] }];
  story.beats = story.beats.map((beat, index) => ({ ...beat, description: sized('Full causal event ' + index, 200), cause: sized('Cause ' + index, 100),
    result: sized('Result ' + index, 120), characterIds: ['man', 'visitor'], locationId: index < 3 ? 'room' : 'hall' }));
  return { project, story, ids };
}

test('automatic narrative schema defines enclosing set IDs separately from furniture and object destinations without changing the stored story contract', () => {
  const { project } = fixture(), schema = directorStoryDraftSchema(project.references, 60, 'references', { narrativeOnly: true });
  assert.match(schema.properties.locations.description, /Independent enclosing physical film sets only/);
  assert.match(schema.properties.locations.items.properties.id.description, /never an object destination/);
  assert.match(schema.properties.beats.items.properties.locationId.description, /same set retains this ID/);
  assert.deepEqual(schema.properties.locations.items.required, ['id', 'name', 'description', 'imagePrompt', 'referenceIds']);
  const messages = directorStoryDraftMessages(project, 'references', undefined, { narrativeOnly: true });
  assert.match(messages[0].content, /not a separate location merely because an actor approaches, touches or frames it/);
  assert.match(messages[0].content, /without deleting pickup, carrying, placement or other event facts/);
  const scriptSchema = directorStoryDraftSchema(project.references, 60, 'script', { narrativeOnly: true });
  assert.deepEqual(scriptSchema, directorStoryDraftSchema(project.references, 60, 'script'));
  assert.equal(scriptSchema.properties.locations.description, undefined);
});

test('spatial review carries the complete Native20 physical-place facts and authorities within 8k while omitting unprepared ledgers and duplicate prose', () => {
  const { project, story } = fixture(), before = copy({ project, story });
  const scope = directorStorySpatialRoleScope(project, story), request = JSON.parse(directorStorySpatialRoleMessages(project, story, scope)[1].content);
  assert.equal(request.story.script, story.script); assert.equal(request.story.endingPrompt, story.endingPrompt);
  assert.equal(request.story.objective, story.continuity.objective);
  assert.deepEqual(request.story.locations, story.locations.map(({ imagePrompt, ...location }) => location));
  assert.deepEqual(request.story.characters, story.characters.map(({ imagePrompt, ...actor }) => actor));
  assert.deepEqual(request.story.beats, story.beats.map(({ title, weight, referenceIds, groupId, ...beat }) => beat));
  const { referenceId, ...observed } = project.referenceAnalysis[0];
  assert.equal(request.authority.references[0].id, referenceId);
  assert.deepEqual(request.authority.references[0].observed, observed);
  assert.equal(request.authority.idea, project.idea); assert.equal(request.authority.style, project.style);
  assert.doesNotMatch(JSON.stringify(request), /PRIVATE|group_opulent|group_small|group_gilded/);
  assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget); assert.equal(scope.maxTokens, 900);
  assert.deepEqual({ project, story }, before);
});

test('one-room transport schema preserves known identities while semantic validation requires self-mapping and empty physical-set correction', () => {
  const { project, story } = fixture();
  story.locations = [{ id: 'loc_001', name: 'The Room', description: 'One enclosing room contains the table and stand.', referenceIds: [] }];
  story.beats = story.beats.map(beat => ({ ...beat, locationId: 'loc_001' }));
  const scope = directorStorySpatialRoleScope(project, story), schema = directorStorySpatialRoleSchema(scope);
  const item = schema.properties.locationRoles.items;
  assert.deepEqual(item.properties.locationId.enum, ['loc_001']);
  assert.deepEqual(item.properties.role.enum, ['physical-set', 'within-set-zone', 'fixed-landmark', 'interaction-object']);
  assert.deepEqual(item.properties.physicalSetId.enum, ['', 'loc_001']);
  assert.equal(item.properties.correction.minLength, 0);
  assert.equal(item.properties.correction.maxLength, 400);
  assert.match(schema.properties.locationRoles.description, /concise complete English sentence/);
  assert.match(schema.properties.locationRoles.description, /do not fill the limit or cut a word or thought/);
  const valid = { locationRoles: [{ locationId: 'loc_001', role: 'physical-set', physicalSetId: 'loc_001',
    evidence: 'This enclosing room contains the actor, table and stand throughout the sequence.', correction: '' }] };
  validateLocalAiOutput(valid, schema);
  assert.equal(normalizeDirectorStorySpatialRoles(valid, scope).passed, true);
  for (const correction of ['N/A', 'physical-set', 'No correction required; the location is already a physical set.']) {
    const bad = copy(valid); bad.locationRoles[0].correction = correction;
    validateLocalAiOutput(bad, schema);
    assert.throws(() => normalizeDirectorStorySpatialRoles(bad, scope), retryable);
  }
  const wrongTarget = copy(valid); wrongTarget.locationRoles[0].physicalSetId = '';
  validateLocalAiOutput(wrongTarget, schema);
  assert.throws(() => normalizeDirectorStorySpatialRoles(wrongTarget, scope), retryable);
  assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
});

test('single transport shape rejects unknown identities and semantic validation independently enforces every physical and contained mapping', () => {
  const { project, story, roles } = fixture(), scope = directorStorySpatialRoleScope(project, story);
  const schema = directorStorySpatialRoleSchema(scope), item = schema.properties.locationRoles.items;
  assert.equal(item.additionalProperties, false);
  assert.deepEqual(item.required, ['locationId', 'role', 'physicalSetId', 'evidence', 'correction']);
  assert.deepEqual(item.properties.locationId.enum, scope.locationIds);
  assert.deepEqual(item.properties.physicalSetId.enum, ['', ...scope.locationIds]);
  for (const [index, id] of scope.locationIds.entries()) {
    const sample = { locationId: id, role: 'fixed-landmark', physicalSetId: '', evidence: 'Its source facts identify a contained fixture requiring an enclosing set.',
      correction: 'Declare its enclosing physical set and preserve its complete original event actions within that set.' };
    validateLocalAiOutput(sample, item);
    for (const bad of [{ ...sample, physicalSetId: id }, { ...sample, correction: '' }, { ...sample, role: 'physical-set' }]) {
      validateLocalAiOutput(bad, item);
      const output = copy(roles); output.locationRoles[index] = bad;
      assert.throws(() => normalizeDirectorStorySpatialRoles(output, scope), retryable);
    }
    assert.throws(() => validateLocalAiOutput({ ...sample, locationId: 'unknown' }, item), error => error.statusCode === 422);
    assert.throws(() => validateLocalAiOutput({ ...sample, physicalSetId: 'unknown' }, item), error => error.statusCode === 422);
  }
  // A different known ID is grammar-valid, but it still must be classified
  // physical-set by the independent review of that other row.
  roles.locationRoles[1].physicalSetId = 'small_table';
  validateLocalAiOutput(roles, schema);
  assert.throws(() => normalizeDirectorStorySpatialRoles(roles, scope), /independently classified physical set/);
});

test('explicit furniture classifications create actionable set-mapping issues for whole-story repair without remapping or deleting any source facts', () => {
  const { project, story, roles } = fixture(), before = copy({ project, story, roles });
  const scope = directorStorySpatialRoleScope(project, story);
  validateLocalAiOutput(roles, directorStorySpatialRoleSchema(scope));
  const result = normalizeDirectorStorySpatialRoles(roles, scope);
  assert.equal(result.passed, false); assert.deepEqual(result.roles, roles.locationRoles);
  assert.deepEqual(result.issues.map(issue => issue.criterion), ['spatial_geometry', 'spatial_geometry']);
  for (const [index, id] of ['gilded_stand', 'small_table'].entries()) {
    assert.match(result.issues[index].evidence, new RegExp(id));
    assert.match(result.issues[index].correction, /affected beats in opulent_room/);
    assert.match(result.issues[index].correction, /Preserve all event and explicit human facts/);
  }
  const correction = directorStoryDirectionCorrection(result);
  const repair = JSON.parse(directorStoryDraftMessages(project, 'references', correction, { previous: story, directionRepair: true, narrativeOnly: true })[1].content);
  assert.equal(repair.correction, correction); assert.equal(repair.currentStory.script, story.script);
  assert.equal(repair.currentStory.endingPrompt, story.endingPrompt);
  assert.deepEqual(repair.currentStory.beats, story.beats.map(({ groupId, ...beat }) => beat));
  assert.deepEqual(repair.currentStory.locations, story.locations);
  assert.deepEqual({ project, story, roles }, before);
});

test('known independent physical sets can retain any ID spelling and genuine authored spatial transitions without lexical location collapsing', () => {
  const { project, story, roles } = fixture();
  story.locations[1].description = 'A separate adjoining gallery reached through the room doorway.';
  story.locations[2].description = 'An exterior courtyard beyond the gallery entrance.';
  story.script = 'The man walks through the doorway into the adjoining gallery, then exits into the courtyard.';
  project.idea = 'Preserve the room, separate gallery and courtyard.';
  for (const role of roles.locationRoles) { role.role = 'physical-set'; role.physicalSetId = role.locationId; role.correction = ''; role.evidence = 'Explicit mocked independent enclosing space with a real doorway or exterior entrance.'; }
  const scope = directorStorySpatialRoleScope(project, story), result = normalizeDirectorStorySpatialRoles(roles, scope);
  assert.equal(result.passed, true); assert.deepEqual(result.issues, []);
  assert.deepEqual(result.roles.map(role => role.locationId), ['opulent_room', 'gilded_stand', 'small_table']);
  assert.equal(scope.payload.authority.idea, project.idea);
});

test('spatial role normalization rejects unknown or duplicate IDs, incomplete coverage, bad targets and verdict protocol contradictions', () => {
  const { project, story, roles } = fixture(), scope = directorStorySpatialRoleScope(project, story);
  const edits = [
    value => value.locationRoles.pop(), value => value.locationRoles[1].locationId = 'unknown', value => value.locationRoles[1].locationId = 'opulent_room',
    value => value.locationRoles[1].role = 'room-like', value => value.locationRoles[1].physicalSetId = 'invented-room',
    value => value.locationRoles[1].physicalSetId = 'small_table', value => value.locationRoles[1].physicalSetId = 'gilded_stand',
    value => value.locationRoles[0].physicalSetId = '', value => value.locationRoles[0].correction = 'Change a passed set.',
    value => value.locationRoles[1].correction = '', value => value.locationRoles[1].evidence = '',
    value => value.locationRoles[1].evidence = 'This phrase is too long. '.repeat(20), value => value.locationRoles[1].correction = 'Keep every action complete. '.repeat(20),
    value => value.locationRoles[1].correction = '가구를 같은 공간에 둔다.', value => value.locationRoles[1].confidence = 1, value => value.passed = true,
  ];
  for (const edit of edits) { const invalid = copy(roles); edit(invalid); const before = copy(invalid); assert.throws(() => normalizeDirectorStorySpatialRoles(invalid, scope), retryable); assert.deepEqual(invalid, before); }
});

test('a missing enclosing set remains an explicit repair without fabricated physical-set IDs', () => {
  const { project, story, roles } = fixture();
  story.locations.shift(); roles.locationRoles.shift();
  for (const role of roles.locationRoles) { role.physicalSetId = ''; role.correction = 'Declare the actual enclosing room and keep this furniture item and its actions within that room.'; }
  const result = normalizeDirectorStorySpatialRoles(roles, directorStorySpatialRoleScope(project, story));
  assert.equal(result.passed, false); assert.equal(result.roles.some(role => role.physicalSetId), false);
  assert.ok(result.issues.every(issue => /correctly declared enclosing physical set/.test(issue.correction)));
});

test('full spatial-role inputs fail their context budget honestly while authored-script mode bypasses this automatic admission pass', () => {
  const { project, story } = fixture(), scope = directorStorySpatialRoleScope(project, story);
  const huge = copy(story); huge.beats[0].description = 'Keep this complete physical movement. '.repeat(2000);
  assert.throws(() => directorStorySpatialRoleScope(project, huge), error => retryable(error) && error.code === 'director_story_direction_input_too_large' && /Nothing was truncated/.test(error.message));
  const complete = copy(scope); complete.payload.story.beats[0].description = huge.beats[0].description;
  assert.equal(JSON.parse(directorStorySpatialRoleMessages(project, huge, complete)[1].content).story.beats[0].description, huge.beats[0].description);
  assert.equal(directorStorySpatialRoleScope(project, { ...story, mode: 'script' }), null);
  const before = copy(story), authored = normalizeDirectorStoryDraft(story, project, { mode: 'references', output: false });
  assert.deepEqual(authored.locations, story.locations); assert.deepEqual(authored.beats.map(beat => beat.locationId), story.beats.map(beat => beat.locationId));
  assert.deepEqual(story, before);
});

test('optional spatial fallback keeps the full graph and human metadata while deferring only unlinked observations to complete-source reviews', () => {
  const { project, story, ids } = fiveReferenceStory(), before = copy({ project, story });
  const tooLarge = error => retryable(error) && error.code === 'director_story_direction_input_too_large' && /Nothing was truncated/.test(error.message);
  assert.throws(() => directorStorySpatialRoleScope(project, story), tooLarge);
  assert.throws(() => directorStorySpatialRoleScope(project, story, { deferUnlinkedReferenceGrounding: false }), tooLarge);
  const scope = directorStorySpatialRoleScope(project, story, { deferUnlinkedReferenceGrounding: true });
  const request = JSON.parse(directorStorySpatialRoleMessages(project, story, scope)[1].content);
  assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
  assert.deepEqual(scope.deferredReferenceIds, ids.slice(0, 3));
  assert.deepEqual(request.storySpatialRolePolicy.deferredReferenceIds, scope.deferredReferenceIds);
  assert.match(request.storySpatialRolePolicy.instruction, /COMPLETE candidate cast and location graph/);
  assert.match(request.storySpatialRolePolicy.instruction, /linked only to other references/);
  assert.match(request.storySpatialRolePolicy.instruction, /spatial re-review/);
  for (const field of ['idea', 'style', 'targetSeconds', 'language']) assert.equal(request.authority[field], project[field]);
  assert.equal(request.story.script, story.script); assert.equal(request.story.endingPrompt, story.endingPrompt);
  assert.equal(request.story.objective, story.continuity.objective);
  assert.deepEqual(request.story.characters, story.characters); assert.deepEqual(request.story.locations, story.locations);
  assert.deepEqual(request.story.beats, story.beats.map(({ title, weight, referenceIds, groupId, ...beat }) => beat));
  for (const reference of project.references) {
    const sent = request.authority.references.find(item => item.id === reference.id);
    for (const field of ['id', 'role', 'label', 'description']) assert.equal(sent[field], reference[field]);
    if (scope.deferredReferenceIds.includes(reference.id)) assert.equal(Object.hasOwn(sent, 'observed'), false);
    else {
      const { referenceId, ...observed } = project.referenceAnalysis.find(item => item.referenceId === reference.id);
      assert.deepEqual(sent.observed, observed);
    }
  }
  // The opt-in service boundary is safe only with all-source grounding before
  // publication: every original observation is intact in its own graph pass.
  const grounding = directorStoryDirectionScopes(project, story, { partition: true, maxTokens: 900 }).filter(item => item.kind === 'reference-grounding');
  assert.deepEqual(grounding.map(item => item.payload.authority.references[0].id), ids);
  for (const sourceScope of grounding) {
    const source = JSON.parse(directorStoryDirectionMessages(project, story, undefined, sourceScope)[1].content);
    const { referenceId, ...observed } = project.referenceAnalysis.find(item => item.referenceId === source.authority.references[0].id);
    assert.deepEqual(source.authority.references[0].observed, observed);
    assert.deepEqual(source.story.characters, story.characters); assert.deepEqual(source.story.locations, story.locations);
  }
  assert.deepEqual({ project, story }, before);
});

test('spatial fallback first preserves a fitting complete scope and takes dependencies from any cast or location, not the current beat', () => {
  const { project, story } = fixture();
  assert.deepEqual(directorStorySpatialRoleScope(project, story, { deferUnlinkedReferenceGrounding: true }), directorStorySpatialRoleScope(project, story));
  const pressure = fiveReferenceStory();
  pressure.story.characters[0].referenceIds = [pressure.ids[0]];
  const scope = directorStorySpatialRoleScope(pressure.project, pressure.story, { contextTokens: 9000, deferUnlinkedReferenceGrounding: true });
  assert.deepEqual(scope.deferredReferenceIds, pressure.ids.slice(1, 3));
  assert.deepEqual(scope.payload.authority.references.filter(item => Object.hasOwn(item, 'observed')).map(item => item.id), [pressure.ids[0], ...pressure.ids.slice(3)]);
  assert.deepEqual(scope.payload.story.characters, pressure.story.characters);
  assert.throws(() => directorStorySpatialRoleScope(project, story, { deferUnlinkedReferenceGrounding: 'yes' }), TypeError);
});

test('spatial fallback never shortens linked observations, human metadata or the complete story to fit context', () => {
  const { project, story } = fixture(), before = copy({ project, story });
  const cases = [
    () => { const value = copy(project); value.referenceAnalysis[0].description = 'Keep the complete actual observed source. '.repeat(2000); return [value, story]; },
    () => { const value = copy(project); value.references.push({ id: 'unlinked', role: 'auto', label: 'Unlinked source', description: 'Keep all explicit human instructions. '.repeat(2000) }); return [value, story]; },
    () => { const value = copy(story); value.script = 'Keep every complete causal authored movement. '.repeat(2000); return [project, value]; },
  ];
  for (const make of cases) {
    const [sourceProject, sourceStory] = make(), original = copy({ sourceProject, sourceStory });
    assert.throws(() => directorStorySpatialRoleScope(sourceProject, sourceStory, { deferUnlinkedReferenceGrounding: true }),
      error => retryable(error) && error.code === 'director_story_direction_input_too_large' && /Nothing was truncated/.test(error.message));
    assert.deepEqual({ sourceProject, sourceStory }, original);
  }
  assert.deepEqual({ project, story }, before);
});
