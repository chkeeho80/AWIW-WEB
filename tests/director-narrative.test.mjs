import test from 'node:test';
import assert from 'node:assert/strict';
import { directorNarrativeSchema, directorNarrativeMessages, directorNarrativeScope, normalizeDirectorNarrative,
  DIRECTOR_NARRATIVE_PIPELINE } from '../backend/director-narrative.mjs';
import { normalizeDirectorStoryDraft, directorStoryFingerprint, directorStoryInputFingerprint, directorStoryDraftMessages } from '../backend/director-story.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const copy = value => structuredClone(value);
function fixture() {
  const project = { idea: '', script: '', style: '', targetSeconds: 60, language: 'English',
    references: [{ id: 'portrait_1', sourceId: 'image_1', role: 'auto', label: 'Portrait', description: '' }],
    referenceAnalysis: [{ referenceId: 'portrait_1', sourceId: 'image_1', sha256: 'original-image-digest',
      description: 'A young man wearing a dark navy suit stands in an ornate interior.', subjects: ['young man'],
      setting: 'Ornate interior with blue curtains.', style: 'Realistic portrait.', uncertainties: ['The surrounding room outside the frame is unknown.'] }] };
  const narrative = { title: 'The Delivery', synopsis: 'A visitor delivers a parcel to his friend and they open it together.',
    bible: 'The visitor wears a navy suit. His friend wears a red coat. One consistent cinematic look and the same parcel throughout.',
    script: 'The visitor collects a parcel in the hallway and carries it to his friend in the adjoining room. His friend clears a place on the table. The visitor places the parcel there. They open it together and lift out a small carved boat. The friend displays the boat on the cleared table and thanks the visitor.',
    endingPrompt: 'The two friends stand beside the opened parcel and the carved boat displayed on the table.',
    characters: [{ id: 'visitor', name: 'Visitor', appearance: 'A young man in a navy suit.', referenceIds: ['portrait_1'] },
      { id: 'friend', name: 'Friend', appearance: 'An adult in a red coat.', referenceIds: [] }],
    locations: [{ id: 'hall', name: 'Hallway', description: 'A hallway leading to the adjoining room.', referenceIds: [] },
      { id: 'room', name: 'Room', description: 'A room with a table and blue curtains.', referenceIds: [] }] };
  return { project, narrative };
}

test('narrative writer requests one complete story with coarse identities rather than production state or critique contracts', () => {
  const { project, narrative } = fixture(), schema = directorNarrativeSchema(project.references, 60);
  assert.deepEqual(schema.required, ['title', 'synopsis', 'bible', 'script', 'endingPrompt', 'characters', 'locations']);
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.properties.characters.items.required, ['id', 'name', 'appearance', 'referenceIds']);
  assert.deepEqual(schema.properties.locations.items.required, ['id', 'name', 'description', 'referenceIds']);
  assert.equal(schema.properties.beats, undefined); assert.equal(schema.properties.continuity, undefined);
  assert.equal(schema.properties.objective, undefined);
  validateLocalAiOutput(narrative, schema);
  const messages = directorNarrativeMessages(project), request = JSON.parse(messages[1].content);
  assert.match(messages[0].content, /150–250 English words/);
  assert.match(messages[0].content, /beginning, development and resolution/);
  assert.match(messages[0].content, /photographed pose is not a required film opening/);
  assert.match(messages[0].content, /quiet, comic, dramatic, observational/);
  assert.match(messages[0].content, /list every identity and setting actually shown on screen/);
  assert.match(messages[0].content, /Include a participant or place shown only once, briefly or in a flashback/);
  assert.match(messages[0].content, /memories merely mentioned or heard offscreen/);
  assert.match(messages[0].content, /an on-screen memory includes its own visible participants and setting/);
  assert.equal(request.authority.targetSeconds, 60); assert.equal(request.mode, 'references');
  assert.equal(request.creativeOutline, undefined); assert.equal(request.continuityContract, undefined);
});

test('generated stories request prose plot development while supplied screenplay actions and exact speech retain their original authority', () => {
  const { project } = fixture();
  for (const mode of ['random', 'references', 'idea']) {
    const messages = directorNarrativeMessages(project, { mode });
    assert.match(messages[0].content, /narrative prose treatment/);
    assert.match(messages[0].content, /who wants what, the opening situation, connected developments and their consequences/);
    assert.match(messages[0].content, /camera choreography, screenplay scene headings, numbered scenes and second-by-second directing belong to the later Plan writer/);
  }
  project.script = `VISITOR\nI'm ready.\n\nThe visitor opens the door.`;
  const supplied = directorNarrativeMessages(project, { mode: 'script' });
  assert.match(supplied[0].content, /preserve its exact human actions, speech and chronology/);
  assert.equal(JSON.parse(supplied[1].content).authority.suppliedScript, project.script);
});

test('automatic story scale follows performed duration through the same contract for blank, animal and place references', () => {
  const { project } = fixture(); project.targetSeconds = 12;
  const referenceVariants = [[], [{ id: 'animal', sourceId: 'animal_image', role: 'auto', label: 'An animal', description: 'A small animal by a doorway.' }],
    [{ id: 'place', sourceId: 'place_image', role: 'auto', label: 'A place', description: 'A landscape beside water.' }]];
  const messages = referenceVariants.map(references => directorNarrativeMessages({ ...project, references, referenceAnalysis: [] }));
  assert.ok(messages.every(value => value[0].content === messages[0][0].content), 'Reference subject changes the creative data, not a subject-specific writing algorithm.');
  for (const [index, value] of messages.entries()) {
    assert.match(value[0].content, /30–60 English words/);
    assert.match(value[0].content, /one small present-tense incident/);
    assert.match(value[0].content, /time its events need on screen/);
    assert.match(value[0].content, /develops into a changed situation/);
    assert.equal(value.length, 2); assert.deepEqual(JSON.parse(value[1].content).authority.references, referenceVariants[index]);
  }
  for (const [seconds, scale] of [[25, /60–100 English words/], [60, /150–250 English words/], [180, /longer target duration/]]) {
    const value = directorNarrativeMessages({ ...project, targetSeconds: seconds });
    assert.match(value[0].content, scale); assert.equal(JSON.parse(value[1].content).authority.targetSeconds, seconds);
  }
});

test('silent story direction and short automatic aims preserve a complete human screenplay and unchanged narrative schema', () => {
  const { project, narrative } = fixture();
  project.targetSeconds = 12; project.videoSettings = { generateAudio: false };
  project.script = 'VISITOR\n기다려 줘. “곧 돌아올게.”\n\n' + 'The visitor crosses the room and leaves. '.repeat(100);
  project.idea = 'Preserve the departure and the original spoken line.';
  const before = copy(project), request = directorNarrativeMessages(project, { mode: 'script' });
  assert.match(request[0].content, /film will be silent/);
  assert.match(request[0].content, /understand its development and payoff from the pictures/);
  assert.match(request[0].content, /length aims guide newly invented material/);
  assert.equal(JSON.parse(request[1].content).authority.suppliedScript, project.script);
  assert.equal(JSON.parse(request[1].content).authority.idea, project.idea);
  assert.deepEqual(directorNarrativeSchema(project.references, 12), directorNarrativeSchema(project.references, 180));
  narrative.script = project.script;
  assert.equal(normalizeDirectorNarrative(narrative, project, { mode: 'script' }).script, project.script,
    'The duration advice is not a new truncation or semantic-rejection gate.');
  assert.deepEqual(project, before);
});

test('native story identity schema agrees with storage while multilingual display names stay free', () => {
  const { project, narrative } = fixture(), schema = directorNarrativeSchema(project.references, project.targetSeconds);
  narrative.locations[0].name = '별이 보이는 Grand Room';
  narrative.locations[0].id = 'Grand_Room-1';
  validateLocalAiOutput(narrative, schema);
  assert.equal(normalizeDirectorNarrative(narrative, project).locations[0].name, narrative.locations[0].name);
  for (const id of ['Grand Room', '별빛_방', '_room', 'room/one', 'room.one']) {
    const invalid = copy(narrative); invalid.locations[0].id = id;
    assert.throws(() => validateLocalAiOutput(invalid, schema), { code: 'invalid-ai-output' });
    assert.throws(() => normalizeDirectorNarrative(invalid, project), /known-format ID/);
  }
});

test('all authored direction and reference observations reach the writer exactly without converting source pose into an opening command', () => {
  const { project } = fixture();
  project.idea = 'A quiet scene. Preserve the visitor sitting down.';
  project.script = 'He says, "내일 다시 와요."\nHe sits on the floor, remembers his father in a brief on-screen riverside scene, then leaves through the door. Preserve the memory and departure.';
  project.style = 'Watercolor. Keep the red coat and the quiet ending.';
  project.references[0].description = 'This source inspires the visitor, but the film begins seated.';
  project.language = 'Korean';
  project.referenceAnalysis[0].unknownFacts = { hiddenObject: 'Unknown, not absent.' };
  const before = copy(project), messages = directorNarrativeMessages(project, { mode: 'random' });
  const request = JSON.parse(messages[1].content);
  for (const [key, value] of Object.entries({ idea: project.idea, suppliedScript: project.script, style: project.style,
    targetSeconds: project.targetSeconds, language: project.language })) assert.equal(request.authority[key], value);
  const { referenceId, ...observed } = project.referenceAnalysis[0];
  assert.deepEqual(request.authority.references, [{ ...project.references[0], observed }]);
  assert.equal(request.authority.references[0].id, referenceId);
  assert.match(messages[0].content, /Preserve every supplied action, participant, exact dialogue, constraint and requested ending/);
  assert.match(messages[0].content, /script in Korean/);
  assert.deepEqual(project, before);
});

test('new spoken language is independent from writing language and never translates supplied speech', () => {
  const { project, narrative } = fixture();
  project.spokenLanguage = 'Korean'; project.script = 'VISITOR\nPlease wait here.\n\nThe visitor opens the door.';
  const original = copy(project), messages = directorNarrativeMessages(project), request = JSON.parse(messages[1].content);
  assert.equal(request.authority.language, 'English'); assert.equal(request.authority.spokenLanguage, 'Korean');
  assert.equal(request.authority.suppliedScript, project.script);
  assert.match(messages[0].content, /Spoken-language preference is Korean/);
  assert.match(messages[0].content, /newly invented dialogue and narration only/);
  assert.match(messages[0].content, /original language, even when it differs/);
  assert.match(messages[0].content, /Speech is optional/);
  assert.match(messages[0].content, /explicit screenplay blocks/);
  narrative.script = 'Visitor collects a parcel.\n\nVISITOR\nPlease wait here.\n\nFRIEND\n알겠어요.\n\nThey open the parcel together.';
  assert.equal(normalizeDirectorNarrative(narrative, project).script, narrative.script);
  const draftMessages = directorStoryDraftMessages(project, 'script');
  assert.equal(JSON.parse(draftMessages[1].content).spokenLanguage, 'Korean');
  assert.match(draftMessages[0].content, /Spoken-language preference is Korean/);
  assert.notEqual(directorStoryInputFingerprint(project), directorStoryInputFingerprint({ ...project, spokenLanguage: 'English' }));
  assert.equal(directorStoryInputFingerprint({ ...project, spokenLanguage: undefined }), directorStoryInputFingerprint({ ...project, spokenLanguage: 'English' }));
  project.language = 'Korean'; project.spokenLanguage = 'English';
  const opposite = directorNarrativeMessages(project);
  assert.match(opposite[0].content, /Spoken-language preference is English/);
  assert.match(opposite[0].content, /display prose remain in Korean/);
  assert.deepEqual({ ...project, language: original.language, spokenLanguage: original.spokenLanguage }, original);
});

test('visually derived fictional identities share their inspiration links without claiming the source depicted them', () => {
  const { project, narrative } = fixture();
  narrative.characters.push({ id: 'reflection', name: 'The visitor reflection',
    appearance: 'A fictional reflection with the visitor face and navy suit.', referenceIds: ['portrait_1'] });
  narrative.script += ' In the room, the visitor sees his reflection move independently before the friends leave together.';
  const before = copy({ project, narrative }), messages = directorNarrativeMessages(project), request = JSON.parse(messages[1].content);
  assert.match(messages[0].content, /every story identity visually derived from those images, including an invented reflection or copy/);
  assert.match(messages[0].content, /Related identities sharing a source appearance must reuse its referenceIds/);
  assert.match(messages[0].content, /empty referenceIds are for genuinely new unrelated identities/);
  assert.match(messages[0].content, /not a claim that the fictional identity or event was observed/);
  validateLocalAiOutput(narrative, directorNarrativeSchema(project.references, project.targetSeconds));
  const story = normalizeDirectorNarrative(narrative, project);
  assert.deepEqual(story.characters.map(character => character.referenceIds), [['portrait_1'], [], ['portrait_1']]);
  assert.equal(story.script, narrative.script);
  assert.deepEqual(request.authority.references[0].observed.uncertainties, project.referenceAnalysis[0].uncertainties);
  const unknown = copy(narrative); unknown.characters[2].referenceIds = ['unregistered-source'];
  assert.throws(() => normalizeDirectorNarrative(unknown, project), error => error.retryableOutput === true);
  assert.deepEqual({ project, narrative }, before);
});

test('normalization retains the whole screenplay and ending while app-owned placeholders remain explicitly unprepared', () => {
  const { project, narrative } = fixture(), before = copy({ project, narrative });
  const result = normalizeDirectorNarrative(narrative, project);
  for (const key of ['title', 'synopsis', 'bible', 'script', 'endingPrompt']) assert.equal(result[key], narrative[key]);
  assert.equal(result.pipeline, DIRECTOR_NARRATIVE_PIPELINE); assert.equal(result.worldPrepared, false);
  assert.equal(result.status, 'draft'); assert.equal(result.directionReview, undefined); assert.equal(result.confirmedAt, undefined);
  assert.equal(result.beats.length, 1); assert.equal(result.beats[0].id, 'narrative_whole');
  assert.equal(result.beats[0].description, narrative.synopsis); assert.equal(result.beats[0].result, narrative.endingPrompt);
  assert.match(result.beats[0].cause, /unpartitioned in story.script/);
  assert.deepEqual(result.beats[0].characterIds, ['visitor', 'friend']);
  assert.deepEqual(result.continuity.groups.map(group => group.locationId), ['hall', 'room']);
  assert.ok(result.continuity.groups.every(group => /Unprepared/.test(group.layout) && group.props.length === 0));
  assert.equal(result.continuity.objective, narrative.title);
  assert.equal(result.fingerprint, directorStoryFingerprint(result));
  // Existing persisted story types can carry these coarse fields. Passing this
  // shape is not semantic story approval or permission to render the stubs.
  const persisted = normalizeDirectorStoryDraft(result, project, { output: false, previous: result });
  assert.equal(persisted.script, narrative.script); assert.equal(persisted.endingPrompt, narrative.endingPrompt);
  assert.deepEqual(persisted.continuity, result.continuity);
  assert.deepEqual({ project, narrative }, before);
});

test('story normalization preserves a long human-language screenplay without forcing shot-sized summaries or physical-task classifications', () => {
  const { project, narrative } = fixture();
  // Actual Final Tie failure text: narrative creation does not declare this
  // presentation good filmmaking; downstream composition can still be edited.
  narrative.script = 'The young man reaches for his tie, loosening the knot with one hand. He adjusts the knot with careful precision, ensuring it is neat and centered. He steps back to inspect his reflection in the mirror, satisfied with the result.';
  narrative.endingPrompt = 'The tie is perfectly tied, and the man turns to face the camera with a composed expression.';
  const presentation = normalizeDirectorNarrative(narrative, project);
  assert.equal(presentation.script, narrative.script); assert.equal(presentation.status, 'draft');
  project.language = 'Korean'; project.script = '사람은 조용히 앉아 있다. '.repeat(140) + '그는 내일 다시 오겠다고 말한 뒤 문을 나선다.';
  narrative.title = '조용한 방문'; narrative.synopsis = '친구가 방문하고 조용히 대화한 뒤 돌아간다.';
  narrative.script = project.script;
  const korean = normalizeDirectorNarrative(narrative, project, { mode: 'script', previous: presentation });
  assert.ok(korean.script.length > 1800); assert.equal(korean.script, project.script);
  assert.equal(korean.id, presentation.id); assert.equal(korean.createdAt, presentation.createdAt);
  assert.equal(korean.mode, 'script'); assert.equal(korean.worldPrepared, false);
  const persisted = normalizeDirectorStoryDraft(korean, project, { output: false, previous: korean });
  assert.equal(persisted.script, project.script);
});

test('structural output validation still rejects malformed identities and source links without asserting semantic or physical approval', () => {
  const { project, narrative } = fixture(), schema = directorNarrativeSchema(project.references, 60);
  const malformed = [
    value => delete value.script, value => value.continuity = { groups: [] }, value => value.locations = [],
    value => value.characters[1].id = 'visitor', value => value.locations[1].id = 'hall',
    value => value.characters[0].referenceIds = ['unknown-ref'], value => value.characters[0].referenceIds = ['portrait_1', 'portrait_1'],
    value => value.locations[0].description = '', value => value.characters[0].id = '../visitor',
    value => value.characters[0].initialState = 'standing', value => value.endingPrompt = '남자가 문을 나선다.',
  ];
  for (const edit of malformed) {
    const bad = copy(narrative); edit(bad);
    assert.throws(() => normalizeDirectorNarrative(bad, project), error => error.statusCode === 422 && error.retryableOutput === true);
  }
  const bad = copy(narrative); bad.characters[0].initialState = 'standing';
  assert.throws(() => validateLocalAiOutput(bad, schema), error => error.statusCode === 422);
  const oversized = copy(narrative); oversized.script = 'a'.repeat(12001);
  assert.throws(() => normalizeDirectorNarrative(oversized, project), error => error.retryableOutput === true);
});

test('scope preflight carries identical complete messages/schema within 8k and refuses overflow rather than truncating authority', () => {
  const { project, narrative } = fixture(), options = { previous: narrative, correction: 'Keep the requested departure.' };
  const scope = directorNarrativeScope(project, options);
  assert.equal(scope.contextTokens, 8192); assert.equal(scope.maxTokens, 4096);
  assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.deepEqual(scope.messages, directorNarrativeMessages(project, options));
  assert.deepEqual(scope.schema, directorNarrativeSchema(project.references, project.targetSeconds));
  assert.equal(JSON.parse(scope.messages[1].content).previousNarrative.script, narrative.script);
  project.script = 'Preserve this exact complete authored direction. '.repeat(300) + ' FINAL SOURCE END';
  const before = copy(project);
  assert.throws(() => directorNarrativeScope(project), error => error.statusCode === 413
    && error.code === 'director_narrative_context_too_large' && /Nothing was truncated/.test(error.message));
  assert.equal(JSON.parse(directorNarrativeMessages(project)[1].content).authority.suppliedScript, project.script);
  assert.deepEqual(project, before);
});

test('fresh normalization cannot inherit an old approval receipt or confirmed status and keeps coarse input ordering stable', () => {
  const { project, narrative } = fixture();
  const old = normalizeDirectorNarrative(narrative, project);
  old.directionReview = { passed: true }; old.status = 'confirmed'; old.confirmedAt = 'old confirmation'; old.worldPrepared = true;
  const result = normalizeDirectorNarrative(narrative, project, { previous: old });
  assert.equal(result.id, old.id); assert.equal(result.status, 'draft'); assert.equal(result.worldPrepared, false);
  assert.equal(result.directionReview, undefined); assert.equal(result.confirmedAt, undefined);
  assert.deepEqual(result.characters.map(character => character.referenceIds), [['portrait_1'], []]);
});
