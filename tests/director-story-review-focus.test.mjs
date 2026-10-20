import test from 'node:test';
import assert from 'node:assert/strict';
import { directorStoryDirectionCriteria, directorStoryDirectionScopes, directorStoryDirectionMessages,
  directorStoryDirectionSchema, normalizeDirectorStoryDirection, directorExactStoryDirectionIssues,
  directorStoryFingerprint, directorStoryInputFingerprint } from '../backend/director-story.mjs';
import { directorDeferredReferenceGroundingCoverage } from '../backend/director.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

// The native failure confused these actual furnished-set descriptions with a
// person while reviewing the CHARACTER material. Keep its mixed source and
// complete action/custody context; a smaller prompt must not erase those facts.
function fixture() {
  const ref = 'portrait';
  const project = { idea: '', script: '', style: '', targetSeconds: 60, language: 'English',
    references: [{ id: ref, role: 'auto', label: 'Formal portrait', description: '' }],
    referenceAnalysis: [{ referenceId: ref,
      description: 'A young man with styled brown hair is standing centrally in the frame, wearing a dark navy three-piece suit consisting of a jacket, vest, and trousers. He has a light-colored, possibly cream or beige, dress shirt underneath. He is posing with both hands in his suit pockets. Behind him, there are draped blue curtains. To the right of the man, there is a small round table covered with a white cloth, upon which a small bouquet of flowers sits.',
      subjects: ['A young man with brown hair, dressed in a dark navy three-piece suit.'],
      setting: 'An ornate, richly decorated interior room with blue and yellow/gold accents. Features include draped blue curtains, dark wooden furniture, and patterned floor tiling.',
      style: 'Fashion photography or portraiture.', uncertainties: ['The exact material of the suit or the nature of the gold object on the side table are not clearly discernible.'] }] };
  const characters = [{ id: 'char-0', name: 'Young Man',
    appearance: 'A young man with styled brown hair, dressed in a dark navy three-piece suit with a light-colored dress shirt, standing centrally.',
    imagePrompt: 'A young man with styled brown hair, wearing a dark navy three-piece suit and a light cream dress shirt, standing centrally in an ornate, richly decorated interior with blue and gold accents.', referenceIds: [ref] }];
  const locations = [{ id: 'loc-0', name: 'Ornate Interior',
    description: 'A richly decorated interior room featuring blue and yellow/gold accents, draped blue curtains, dark wooden furniture, and patterned floor tiling.',
    imagePrompt: 'An ornate interior features a wall accented with yellow molding and blue tones, centered behind a large draped blue curtain. A round white-clothed table with a small bouquet of flowers sits in the midground near a dark wooden side table with a gold accent.', referenceIds: [ref] }];
  const beats = [
    ['beat-0', 'The Young Man stands in the Ornate Interior, his hands in his suit pockets.', 'The story begins with a poised stance.', 'The Young Man stands still with both hands in his suit pockets.'],
    ['beat-1', 'The Young Man pulls his right hand from his suit pocket and smooths the front of his jacket with his fingertips.', 'He decides to adjust his attire.', 'The Young Man stands with his right hand smoothing his jacket.'],
    ['beat-2', 'The Young Man reaches for the small bouquet of flowers on the round white-clothed table to his right.', 'He shifts focus to adjust the nearby decoration.', 'His hand reaches toward the bouquet on the table.'],
    ['beat-3', 'The Young Man gently adjusts the position of the bouquet, tilting it slightly toward the ornate background.', 'He adjusts the table decoration.', 'The Young Man has tilted the bouquet toward the background.'],
    ['beat-4', 'The Young Man returns his hand to his suit pocket and maintains his serious gaze toward the viewer.', 'The adjustments are complete.', 'The Young Man stands still with the suit smoothed and flowers repositioned.'],
  ].map(([id, description, cause, result]) => ({ id, description, cause, result, characterIds: ['char-0'], locationId: 'loc-0', groupId: 'world-0' }));
  const props = [
    { id: 'suit-0', description: 'Dark navy three-piece suit worn by the Young Man', initialState: { exists: true, location: 'on Young Man', ownerId: 'char-0', visibility: 'visible' } },
    { id: 'flowers-0', description: 'Small bouquet of flowers.', initialState: { exists: true, location: 'on the round white-clothed table', ownerId: '', visibility: 'visible' } },
    { id: 'table-0', description: 'Round white-clothed table.', initialState: { exists: true, location: 'in the Ornate Interior', ownerId: '', visibility: 'visible' } },
  ];
  const story = { mode: 'references', title: 'The Suit Adjustment', synopsis: 'A young man smooths his jacket and repositions the bouquet.',
    bible: 'One actor and one furnished room.', script: beats.map(beat => beat.description).join(' '),
    endingPrompt: 'The Young Man stands still with the suit smoothed and flowers repositioned.', characters, locations, beats,
    continuity: { objective: 'Smooth the jacket and reposition the bouquet.', groups: [{ id: 'world-0', locationId: 'loc-0',
      layout: 'Ornate wall with yellow molding and blue accents: center background. Dark wooden side table with gold accent: left midground. Large draped blue curtain backdrop on wall: center background.',
      axis: 'Ornate wall to dark wooden side table.', cameraSide: 'Far side of the wall-to-table axis.', props }] } };
  return { project, story };
}
const answer = (criterion, passed = true, evidence = 'The supplied target facts were checked.', correction = '') => ({ checks: [{ criterion, passed, evidence, correction }] });
const input = (project, story, scope) => JSON.parse(directorStoryDirectionMessages(project, story, undefined, scope)[1].content);

test('atomic production review preserves legacy defaults and covers all criteria with uniquely identified single-question scopes', () => {
  const { project, story } = fixture(), before = structuredClone({ project, story });
  const legacy = directorStoryDirectionScopes(project, story, { partition: true });
  assert.deepEqual(legacy, directorStoryDirectionScopes(project, story, { partition: true, atomic: false }));
  assert.equal(legacy.length, 5); assert.ok(legacy.some(scope => scope.criteria.length > 1));
  assert.match(directorStoryDirectionMessages(project, story, undefined, legacy[0])[0].content, /material_feasibility:/);
  const scopes = directorStoryDirectionScopes(project, story, { atomic: true });
  assert.equal(scopes.length, 11);
  assert.equal(new Set(scopes.map(scope => scope.id)).size, scopes.length);
  assert.deepEqual(new Set(scopes.flatMap(scope => scope.criteria)), new Set(directorStoryDirectionCriteria));
  for (const scope of scopes) {
    assert.equal(scope.atomic, true); assert.equal(scope.criteria.length, 1);
    assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
    validateLocalAiOutput(answer(scope.criteria[0]), directorStoryDirectionSchema(scope));
    assert.equal(normalizeDirectorStoryDirection(answer(scope.criteria[0]), scope).passed, true);
    const system = directorStoryDirectionMessages(project, story, undefined, scope)[0].content;
    assert.match(system, new RegExp('ONLY ' + scope.criteria[0]));
    for (const criterion of directorStoryDirectionCriteria.filter(value => value !== scope.criteria[0])) assert.ok(!system.includes(criterion));
    assert.ok(system.length < directorStoryDirectionMessages(project, story)[0].content.length / 2);
  }
  assert.throws(() => directorStoryDirectionScopes(project, story, { atomic: 'yes' }), TypeError);
  assert.deepEqual({ project, story }, before);
});

test('character material cannot receive the empty-location rule; furnished location retains it without erasing people from source or action context', () => {
  const { project, story } = fixture(), scopes = directorStoryDirectionScopes(project, story, { atomic: true });
  const materials = scopes.filter(scope => scope.kind === 'material-feasibility');
  assert.equal(materials.length, 2);
  for (const scope of materials) {
    const request = input(project, story, scope), role = request.target.role;
    assert.deepEqual(request.target.entity, role === 'character' ? story.characters[0] : story.locations[0]);
    assert.deepEqual(request.supportingContext.beats, story.beats);
    assert.deepEqual(request.supportingContext.groups, story.continuity.groups);
    assert.deepEqual(request.supportingContext.castRegistry, story.characters.map(({ id, name, appearance }) => ({ id, name, appearance })));
    assert.deepEqual(request.authority.references[0].observed.uncertainties, project.referenceAnalysis[0].uncertainties);
    assert.equal(request.authority.references[0].observed.description, project.referenceAnalysis[0].description);
    const system = directorStoryDirectionMessages(project, story, undefined, scope)[0].content;
    if (role === 'character') {
      assert.match(system, /ONE intended living character/);
      assert.doesNotMatch(system, /empty physical set|NO living cast|hidden\/offscreen\/not-yet-existing/);
      assert.match(system, /not evidence that another person appears in this portrait/);
      assert.doesNotMatch(request.storyDirectionReviewPolicy.instruction, /empty physical set/);
    } else {
      assert.match(system, /empty physical set means NO living cast is depicted; it can be furnished/);
      assert.match(system, /Furniture, curtains and fixtures are inanimate set contents/);
      assert.match(system, /People in source observations, supportingContext.beats, castRegistry or prop ownerId\/location do not depict people/);
      assert.match(system, /actual film-start visibility and physical custody/);
    }
  }
});

test('material grounding keeps the entire imagePrompt and full linked observations independently of portrait and place-content checks', () => {
  const { project, story } = fixture(), before = structuredClone({ project, story });
  project.references[0].description = 'Retain every visible feature; do not invent a function for the gold object.';
  const scopes = directorStoryDirectionScopes(project, story, { atomic: true });
  const sources = scopes.filter(scope => scope.kind === 'material-reference-grounding');
  assert.equal(sources.length, story.characters.length + story.locations.length);
  for (const scope of sources) {
    const request = input(project, story, scope), entity = [...story.characters, ...story.locations].find(item => item.id === request.story.entity.id);
    assert.deepEqual(scope.criteria, ['reference_grounding']); assert.deepEqual(request.story.entity, entity);
    assert.equal(request.story.entity.imagePrompt, entity.imagePrompt);
    assert.equal(request.authority.references[0].description, project.references[0].description);
    assert.deepEqual(request.authority.references[0].observed, Object.fromEntries(['description', 'subjects', 'setting', 'style', 'uncertainties'].map(key => [key, project.referenceAnalysis[0][key]])));
    assert.equal(request.story.beats, undefined);
    assert.doesNotMatch(directorStoryDirectionMessages(project, story, undefined, scope)[0].content, /empty physical set|NO living cast/);
  }
  assert.deepEqual(story, before.story);
});

test('atomic source grounding covers the full candidate graph even for unlinked sources and incorrectly assigned identities', () => {
  const { project, story } = fixture();
  project.references.push({ id: 'other-photo', role: 'auto', label: 'Second observed image', description: 'Retain this source too.' });
  project.referenceAnalysis.push({ referenceId: 'other-photo', description: 'An adult woman wearing a red coat stands inside a plain gray kitchen.',
    subjects: ['An adult woman in a red coat.'], setting: 'A plain gray kitchen.', style: 'Natural photograph.', uncertainties: ['Her exact age is not observable.'] });
  story.characters.push({ id: 'woman', name: 'Woman', appearance: 'An adult woman in a red coat.', imagePrompt: 'An adult woman in a red coat.', referenceIds: ['portrait'] });
  const before = structuredClone({ project, story }), scopes = directorStoryDirectionScopes(project, story, { atomic: true });
  const sources = scopes.filter(scope => scope.kind === 'reference-grounding');
  assert.equal(sources.length, project.references.length);
  for (const reference of project.references) {
    const source = sources.find(scope => scope.payload.authority.references[0].id === reference.id);
    assert.ok(source);
    assert.deepEqual(source.payload.story.characters.map(entity => entity.id), story.characters.map(entity => entity.id));
    assert.deepEqual(source.payload.story.locations.map(entity => entity.id), story.locations.map(entity => entity.id));
    assert.deepEqual(source.payload.story.characters, story.characters);
    assert.deepEqual(source.payload.story.locations, story.locations);
    const observed = project.referenceAnalysis.find(item => item.referenceId === reference.id);
    assert.deepEqual(source.payload.authority.references[0].observed, Object.fromEntries(['description', 'subjects', 'setting', 'style', 'uncertainties'].map(key => [key, observed[key]])));
    assert.match(directorStoryDirectionMessages(project, story, undefined, source)[0].content, /wrong existing reference links/);
  }
  assert.deepEqual({ project, story }, before);
});

test('source grounding compares the whole material prompt even when generic descriptions hide borrowing and reference links are empty or wrong', () => {
  for (const role of ['character', 'location']) for (const referenceIds of [[], ['portrait']]) {
    const { project, story } = fixture();
    const reference = { id: 'other-photo', role: 'auto', label: 'Second observed image', description: 'Keep the complete source appearance and setting.' };
    const observed = { description: 'An adult woman in a coral raincoat with three silver clasps stands beside a hexagonal green kitchen island.',
      subjects: ['An adult woman wearing a coral raincoat with three silver clasps.'], setting: 'A green kitchen with a hexagonal island.',
      style: 'Natural photograph.', uncertainties: ['The unseen rear of the coat and kitchen are unknown.'] };
    project.references.push(reference); project.referenceAnalysis.push({ referenceId: reference.id, ...observed });
    project.idea = 'Use the photographed person and setting without losing visible source details.';
    const entity = role === 'character'
      ? { id: 'woman', name: 'Woman', appearance: 'An adult woman wearing a plain coat.',
        imagePrompt: 'An adult woman wears a coral raincoat with three silver clasps beside a hexagonal green kitchen island.', referenceIds }
      : { id: 'kitchen', name: 'Kitchen', description: 'An ordinary kitchen without any person.',
        imagePrompt: 'An empty green kitchen with a hexagonal island.', referenceIds };
    (role === 'character' ? story.characters : story.locations).push(entity);
    const before = structuredClone({ project, story });
    const scopes = directorStoryDirectionScopes(project, story, { atomic: true });
    const scope = scopes.find(item => item.kind === 'reference-grounding' && item.payload.authority.references[0].id === reference.id);
    const request = input(project, story, scope);
    assert.deepEqual(request.authority.references[0], { ...reference, observed });
    assert.equal(request.authority.idea, project.idea);
    assert.deepEqual((role === 'character' ? request.story.characters : request.story.locations).find(item => item.id === entity.id), entity);
    assert.match(request.storyDirectionReviewPolicy.instruction, /whole imagePrompt/);
    assert.match(request.storyDirectionReviewPolicy.instruction, /generic description does not excuse source-specific borrowing/);
    const failed = normalizeDirectorStoryDirection(answer('reference_grounding', false,
      'The material prompt borrows the second observed image while its declaration omits the original source link.',
      'Assign the actual other-photo reference to this material and retain its complete observed features.'), scope);
    assert.equal(failed.passed, false);
    assert.equal(failed.issues[0].criterion, 'reference_grounding');
    // The linked-material check cannot cover this case; the exhaustive source
    // pass must retain it instead of trusting these incomplete or wrong IDs.
    const linked = scopes.filter(item => item.kind === 'material-reference-grounding' && item.payload.story.entity.id === entity.id);
    assert.ok(linked.every(item => item.payload.authority.references.every(source => source.id !== reference.id)));
    assert.deepEqual({ project, story }, before);
  }
});

test('deferred source receipts require whole current imagePrompts and cannot approve a truncated or stale target even with refreshed receipt fingerprints', () => {
  const { project, story } = fixture();
  project.referenceAnalysis[0].sourceId = 'original-portrait-image';
  project.referenceAnalysis[0].sha256 = 'a'.repeat(64);
  const ids = ['portrait'], modelId = 'local-reviewer';
  const receipts = draft => directorStoryDirectionScopes(project, draft, { atomic: true })
    .filter(scope => scope.kind === 'reference-grounding').map(scope => ({ scope, modelId,
      storyFingerprint: directorStoryFingerprint(draft), inputFingerprint: directorStoryInputFingerprint(project),
      result: normalizeDirectorStoryDirection(answer('reference_grounding'), scope) }));
  const reviews = receipts(story), coverage = (draft = story, records = reviews) => directorDeferredReferenceGroundingCoverage(project, draft, ids, records, { reviewerModelId: modelId });
  const accepted = coverage();
  assert.equal(accepted.passed, true);
  assert.equal(accepted.references[0].sourceId, project.referenceAnalysis[0].sourceId);
  assert.equal(accepted.references[0].sha256, project.referenceAnalysis[0].sha256);
  for (const collection of ['characters', 'locations']) {
    const truncated = structuredClone(reviews); delete truncated[0].scope.payload.story[collection][0].imagePrompt;
    assert.equal(coverage(story, truncated).passed, false, 'Omitting a whole material prompt cannot be approved by an old successful verdict.');
    const changed = structuredClone(story); changed[collection][0].imagePrompt += ' A newly authored source-specific detail.';
    const stale = structuredClone(reviews); stale.forEach(review => review.storyFingerprint = directorStoryFingerprint(changed));
    assert.equal(coverage(changed, stale).passed, false, 'The exact target payload must match even if its surrounding receipt fingerprint is refreshed.');
    const fresh = coverage(changed, receipts(changed)); assert.equal(fresh.passed, true);
    const role = collection === 'characters' ? 'character' : 'location';
    assert.notEqual(fresh.references[0].checkedEntities.find(item => item.role === role).inputFingerprint,
      accepted.references[0].checkedEntities.find(item => item.role === role).inputFingerprint);
  }
});

test('action stageability is mandatory and preserves the complete sequence, materials, geometry and film-start custody as a separate question', () => {
  const { project, story } = fixture(); project.idea = 'Preserve a quiet clothing adjustment without an obstacle.';
  const scopes = directorStoryDirectionScopes(project, story, { atomic: true });
  const stage = scopes.find(scope => scope.kind === 'action-stageability'), request = input(project, story, stage);
  assert.deepEqual(stage.criteria, ['material_feasibility']);
  assert.equal(request.authority.idea, project.idea); assert.equal(request.story.script, story.script);
  assert.equal(request.story.endingPrompt, story.endingPrompt);
  assert.deepEqual(request.story.group, story.continuity.groups[0]);
  assert.deepEqual(request.story.beats, story.beats);
  assert.deepEqual(request.story.characters, story.characters); assert.deepEqual(request.story.location, story.locations[0]);
  assert.match(directorStoryDirectionMessages(project, story, undefined, stage)[0].content, /physically achievable actions/);
  assert.doesNotMatch(directorStoryDirectionMessages(project, story, undefined, stage)[0].content, /NO living cast|empty physical set/);
  const impossible = answer('material_feasibility', false, 'The gold object is used as a transmitter despite no observed controls or declared mechanism.', 'Remove the invented transmitter function and preserve the human clothing action.');
  assert.equal(normalizeDirectorStoryDirection(impossible, stage).passed, false);
});

test('actual mixed-role reviewer output is malformed for the single target while genuine living-content rejection remains a rejection', () => {
  const { project, story } = fixture(), scopes = directorStoryDirectionScopes(project, story, { atomic: true });
  const character = scopes.find(scope => scope.id === 'material_char-0_material_feasibility');
  const nativeWrong = { checks: [
    { criterion: 'material_feasibility', passed: false, evidence: 'The location description and imagePrompt contain the living cast (Young Man).', correction: 'Remove the Young Man from the location description.' },
    { criterion: 'reference_grounding', passed: true, evidence: 'N/A', correction: '' },
  ] };
  assert.throws(() => normalizeDirectorStoryDirection(nativeWrong, character), /exactly once/);
  // One syntactically valid wrong verdict is never silently converted to a
  // pass. The focused model, not a keyword whitelist, must resolve meaning.
  assert.equal(normalizeDirectorStoryDirection(answer('material_feasibility', false,
    'The location describes visible cast elements such as draped blue curtains.', 'Remove the living cast from the location.'), character).passed, false);
  const candidate = structuredClone(story); candidate.locations[0].imagePrompt += ' The Young Man stands next to the curtain.';
  assert.ok(directorExactStoryDirectionIssues(project, candidate).some(issue => issue.criterion === 'material_feasibility'));
  assert.deepEqual(directorExactStoryDirectionIssues(project, story), []);
  for (const value of [answer('reference_grounding'), { checks: [] }, { checks: [answer('material_feasibility').checks[0], answer('material_feasibility').checks[0]] }]) {
    assert.throws(() => normalizeDirectorStoryDirection(value, character));
  }
});

test('atomic scoping keeps human authority and full source facts; an oversized individual dependency fails without mutation or truncation', () => {
  const { project, story } = fixture(); project.idea = 'Keep the stated suit, furniture and flower action.'; project.style = 'Natural daylight.';
  const before = structuredClone({ project, story }), scopes = directorStoryDirectionScopes(project, story, { atomic: true });
  for (const scope of scopes) {
    assert.equal(scope.payload.authority.idea, project.idea); assert.equal(scope.payload.authority.style, project.style);
  }
  const large = structuredClone(project); large.referenceAnalysis[0].description += ' Complete observed detail without loss. '.repeat(2000);
  const largeBefore = structuredClone(large);
  assert.throws(() => directorStoryDirectionScopes(large, story, { atomic: true }), error => error.code === 'director_story_direction_input_too_large' && /Nothing was truncated/.test(error.message));
  assert.deepEqual(large, largeBefore); assert.deepEqual({ project, story }, before);
});
