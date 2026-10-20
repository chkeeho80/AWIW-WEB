import test from 'node:test';
import assert from 'node:assert/strict';
import { directorStoryDraftMessages, directorStoryDirectionCriteria, directorStoryDirectionSchema, directorStoryDirectionMessages,
  directorStoryDirectionScopes, normalizeDirectorStoryDirection, directorStoryDirectionCorrection, normalizeDirectorStoryDraft, directorStoryInputFingerprint,
  directorExactStoryDirectionIssues, directorStoryDraftSchema, normalizeDirectorStoryLocationPrompt } from '../backend/director-story.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

function draft() {
  const reference = { id: 'dog-photo', role: 'auto', label: 'A dog portrait', description: '' };
  const project = { idea: '', script: '', style: '', targetSeconds: 60, language: 'English', references: [reference],
    referenceAnalysis: [{ referenceId: reference.id, description: 'A golden dog inside a dark green knitted sweater.', subjects: ['dog'],
      setting: 'Unknown, dark and indistinct.', style: 'Warm portrait.', uncertainties: ['The surrounding place is not visible.'] }] };
  const story = { mode: 'references', title: 'The dog', synopsis: 'A woman finds a sweater-wrapped dog and discovers a note.',
    bible: 'One dog, one woman and a dark green sweater remain consistent.', script: 'The woman lifts the sweater and finds a note. She reads the note and smiles.',
    endingPrompt: 'The woman carries the dog into the sunset.', characters: [{ id: 'max', name: 'Max', appearance: 'A golden dog.', imagePrompt: 'A golden dog in a green sweater.', referenceIds: [reference.id] },
      { id: 'clara', name: 'Clara', appearance: 'An adult woman.', imagePrompt: 'An adult woman in a plain gray coat.', referenceIds: [] }],
    locations: [{ id: 'room', name: 'Cozy space', description: 'A warm portrait of the dog.', imagePrompt: 'Close-up portrait of the golden dog in a sweater.', referenceIds: [] }],
    beats: [{ id: 'find', description: 'Clara lifts the sweater and discovers a note inside.', cause: 'She finds the dog.', result: 'She holds the note.', characterIds: ['max', 'clara'], locationId: 'room', groupId: 'room-group' },
      { id: 'end', description: 'Clara walks into the sunset holding Max.', cause: 'She understands the note.', result: 'Clara and Max walk into the sunset.', characterIds: ['max', 'clara'], locationId: 'room', groupId: 'room-group' }],
    continuity: { objective: 'Understand the mystery of Max.', groups: [{ id: 'room-group', locationId: 'room', layout: 'Close-up portrait of the dog and sweater', axis: 'Vertical', cameraSide: 'Left',
      props: [{ id: 'dog-prop', description: 'Golden dog', initialState: { exists: true, location: 'inside the sweater', ownerId: '', visibility: 'visible' } },
        { id: 'sweater', description: 'Dark green knitted sweater', initialState: { exists: true, location: 'around Max', ownerId: '', visibility: 'visible' } }] }] } };
  return { project, story };
}
const verdict = (scope, failed = {}) => ({ checks: scope.criteria.map(criterion => ({ criterion, passed: !(criterion in failed),
  evidence: failed[criterion]?.[0] || `Checked the complete ${criterion} fields and their physical outcome.`, correction: failed[criterion]?.[1] || '' })) });

// Complete review-relevant facts from the rejected Native27 first draft. Its
// material scope overflow must change output reserve, not its source prose.
function native27Draft() {
  const referenceId = '1ea49d67-4d70-47d4-b662-2959d8169180', groupId = 'world_5d3d8dfb67b496e5';
  const setting = 'A richly decorated, classical indoor room with heavy blue drapery, gold-toned walls, a patterned rug, and antique wooden furniture.';
  const project = { idea: '', script: '', style: '', targetSeconds: 60, language: 'English',
    references: [{ id: referenceId, label: '2026-07-27-175922_civitai_paraonly.jpg', role: 'auto', description: '' }],
    referenceAnalysis: [{ referenceId, description: `A full-length, cinematic portrait of a young man in a formal suit, posing indoors. The man has light brown hair, styled with volume on top, and is looking directly at the viewer with a neutral expression. He is wearing a dark navy or black three-piece suit, consisting of a jacket, waistcoat, and trousers, paired with a light-colored, possibly cream or beige, dress shirt and a matching light-colored tie or ascot detail visible at the neck. He stands upright in a formal, confident pose.

The environment suggests a richly decorated, classical interior. To the left, there is a large, dark wooden piece of furniture, possibly a cabinet or pedestal, topped with a large, ornate gold urn. The background features heavy, draped curtains in a deep blue color, suggesting large windows or architectural features behind them. The walls in the visible right background are painted a muted yellow or gold and feature decorative molding and a framed piece of artwork, possibly a landscape, hanging on the wall. The floor is covered with a patterned rug featuring blues and golds. To the right, there is a small, dark, ornate table covered with a white cloth, upon which a small arrangement of flowers in a clear vase is visible. Text on the white cloth reads, "Harry Back Mac Sallis Today."

The lighting is dramatic and warm, highlighting the subject against the deeper tones of the interior. The color palette is dominated by deep blues, rich golds, dark wood browns, and the crisp white of the shirt and tablecloth. The visual style is highly polished, resembling professional fashion or portrait photography.`,
      subjects: ['A young man with light brown hair, wearing a dark navy or black three-piece suit, cream shirt, and light-colored tie, standing centrally and looking at the viewer.'],
      setting, style: 'Cinematic, formal portraiture, high-detail.',
      uncertainties: ['The exact material of the suit (wool, blend, etc.).', 'The exact nature of the text on the tablecloth (is it a sign, a note, part of decor?).'] }] };
  const story = { mode: 'references', title: 'The Unfolding Arrangement',
    synopsis: "A man in a formal suit meticulously rearranges a classical room's decor to deliver a floral arrangement, altering its composition without changing the text on the tablecloth.",
    bible: "The story centers on a man's deliberate act of repositioning a vase within a richly decorated space, transforming its visual balance while preserving the room's textual elements.",
    script: 'He approaches the ornate table, lifts the white cloth to reveal the flower vase. He removes the vase, walks to the dark wooden cabinet, places it on the gold urn. He steps back, adjusts the drapery with his sleeve, then walks toward the yellow wall, positioning the vase beside the framed artwork.',
    endingPrompt: "The vase stands centered between the artwork and urn, its presence altering the room's composition while the text on the tablecloth remains unchanged.",
    characters: [{ id: 'char_001', name: 'Harry Back Mac Sallis',
      appearance: 'Young man with light brown hair, wearing a dark navy or black three-piece suit, cream shirt, and light-colored tie.',
      imagePrompt: 'A young man with light brown hair, wearing a dark navy or black three-piece suit, cream shirt, and light-colored tie, standing centrally in a classical room.', referenceIds: [referenceId] }],
    locations: [{ id: 'loc_001', name: 'Classical Interior Room', description: setting,
      imagePrompt: 'A classical interior room features an ornate dark wooden cabinet in the left corner holding a gold urn, flanked by deep blue velvet drapes with heavy folds. Above the drapes on the right wall, a gold-framed landscape painting hangs. A patterned gold-and-blue rug covers the floor, and a small ornate table with a white cloth bearing floral arrangements sits near the cabinet. The camera faces the far side of the cabinet, emphasizing the axial arrangement between the cabinet and framed artwork.', referenceIds: [referenceId] }],
    beats: [
      ['beat_001', 'Revealing the Vase', 'Harry approaches the ornate table, lifts the white cloth to reveal the flower vase.', "The text on the tablecloth indicates the vase's presence.", "The vase is exposed, its position revealed as the central focus of the room's arrangement.", 2],
      ['beat_002', 'Transporting the Vase', 'Harry removes the vase and walks to the dark wooden cabinet, placing it on the gold urn.', "The vase's current position is deemed unsuitable for the room's composition.", "The vase is relocated to the cabinet's gold urn, altering the spatial balance.", 3],
      ['beat_003', 'Adjusting the Drapery', 'Harry steps back, adjusts the drapery with his sleeve, then walks toward the yellow wall.', "The room's visual harmony requires further refinement.", "The drapery is subtly altered, enhancing the room's formal aesthetics.", 2],
      ['beat_004', 'Final Positioning', 'Harry positions the vase beside the framed artwork, completing the arrangement.', "The vase's new location requires final alignment with the room's artistic elements.", "The vase stands centered between the artwork and urn, altering the room's composition while preserving the tablecloth's text.", 3],
    ].map(([id, title, description, cause, result, weight]) => ({ id, title, description, cause, result, weight, characterIds: ['char_001'], locationId: 'loc_001', referenceIds: [referenceId], groupId })),
    continuity: { version: 1, objective: "Rearrange the floral arrangement from the table to the cabinet's urn, adjusting drapery and positioning it beside the framed artwork without altering the tablecloth's text.",
      groups: [{ id: groupId, locationId: 'loc_001',
        layout: 'ornate cabinet: left wall corner, gold urn elevated on base. antique dark wood cabinet with gold urn gold framed painting: right wall above drapery. ornate gold frame with landscape canvas deep blue curtains: window opening, heavy folds. velvet drapery with deep blue sheen',
        axis: 'ornate cabinet to gold framed painting.', cameraSide: 'far side of dark_wooden_cabinet_001-to-framed_artwork_001 axis.',
        props: [
          ['vase_001', 'flower vase', 'ornate table', 'hidden'],
          ['tablecloth_001', "white cloth with text indicating the vase's presence", 'ornate table', 'visible'],
          ['gold_urn_001', 'gold urn in the dark wooden cabinet', 'dark wooden cabinet', 'hidden'],
          ['drapery_001', "drapery adjusted with Harry's sleeve", 'room', 'visible'],
          ['framed_artwork_001', 'framed artwork beside which the vase is positioned', 'room', 'visible'],
          ['dark_wooden_cabinet_001', 'dark wooden cabinet containing the gold urn', 'room', 'visible'],
        ].map(([id, description, location, visibility]) => ({ id, description, initialState: { exists: true, location, ownerId: '', visibility } })),
      }] } };
  return { project, story };
}

test('Native27 material overflow reduces only output reserve while every source fact and semantic criterion survives', () => {
  const { project, story } = native27Draft(), before = structuredClone({ project, story });
  const scopes = directorStoryDirectionScopes(project, story, { contextTokens: 8192, partition: true });
  assert.equal(scopes.length, 5);
  const reduced = scopes.filter(scope => scope.maxTokens === 900);
  assert.equal(reduced.length, 2);
  assert.ok(reduced.every(scope => scope.kind === 'material-feasibility'));
  for (const scope of scopes) {
    assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
    if (scope.maxTokens === 900) assert.ok(scope.estimatedInputTokens > scope.inputTokenBudget - 700, 'The full source actually exceeds the original 1600-token reserve.');
    else assert.equal(scope.maxTokens, 1600);
    const fixedBudget = directorStoryDirectionScopes(project, story, { contextTokens: 8192, partition: true, maxTokens: scope.maxTokens }).find(item => item.id === scope.id);
    assert.deepEqual(directorStoryDirectionMessages(project, story, undefined, scope), directorStoryDirectionMessages(project, story, undefined, fixedBudget));
    validateLocalAiOutput(verdict(scope), directorStoryDirectionSchema(scope));
  }
  const narrative = scopes.find(scope => scope.kind === 'story-narrative').payload.story;
  for (const field of ['script', 'bible', 'endingPrompt']) assert.equal(narrative[field], story[field]);
  assert.deepEqual(scopes.find(scope => scope.kind === 'world-geometry').payload.story.group, story.continuity.groups[0]);
  assert.deepEqual(scopes.find(scope => scope.kind === 'reference-grounding').payload.authority.references[0].observed, project.referenceAnalysis[0] && Object.fromEntries(['description', 'subjects', 'setting', 'style', 'uncertainties'].map(key => [key, project.referenceAnalysis[0][key]])));
  for (const scope of reduced) {
    assert.deepEqual(scope.payload.story.entity, [...story.characters, ...story.locations].find(entity => entity.id === scope.payload.story.entity.id));
    assert.deepEqual(scope.payload.story.groups, story.continuity.groups);
    assert.deepEqual(scope.payload.story.beats.map(beat => [beat.id, beat.description, beat.cause, beat.result]), story.beats.map(beat => [beat.id, beat.description, beat.cause, beat.result]));
  }
  assert.deepEqual(new Set(scopes.flatMap(scope => scope.criteria)), new Set(directorStoryDirectionCriteria));
  const suppliedBudget = directorStoryDirectionScopes(project, story, { partition: true, maxTokens: 700 });
  assert.ok(suppliedBudget.every(scope => scope.maxTokens === 700));
  const oversized = structuredClone(project); oversized.referenceAnalysis[0].description += ' Complete actual observed appearance and physical set facts. '.repeat(180);
  assert.throws(() => directorStoryDirectionScopes(oversized, story, { partition: true }), error => error.code === 'director_story_direction_input_too_large' && /Nothing was truncated/.test(error.message));
  assert.deepEqual({ project, story }, before);
});

test('Native27 quoted tablecloth lettering is an inanimate depiction, while real cast and unmarked quoted names retain precise failures', () => {
  const { story } = native27Draft();
  const prompts = [
    'An ornate table sits near the cabinet, draped in white cloth marked "Harry Back Mac Sallis Today."',
    "An ornate table has a white cloth; text on the cloth reads 'Harry Back Mac Sallis Today.'",
    'An empty room has a fixed sign reading “Harry Back Mac Sallis Today.”',
    'A cloth has printed words: “Harry Back Mac Sallis Today.”',
  ];
  for (const imagePrompt of prompts) {
    const before = structuredClone(story);
    assert.equal(normalizeDirectorStoryLocationPrompt({ imagePrompt }, story, 'loc_001').imagePrompt, imagePrompt);
    const candidate = structuredClone(story); candidate.locations[0].imagePrompt = imagePrompt;
    assert.deepEqual(directorExactStoryDirectionIssues({}, candidate), []);
    assert.deepEqual(story, before);
  }
  for (const imagePrompt of [
    'A cloth is marked "Harry Back Mac Sallis Today." Harry Back Mac Sallis stands at the cabinet.',
    'A cloth marked "Harry Back Mac Sallis Today" sits beside Harry Back Mac Sallis standing at the cabinet.',
    'An empty room with "Harry Back Mac Sallis" standing beside a cabinet.',
    'A room where someone says "Harry Back Mac Sallis" beside the cabinet.',
  ]) {
    assert.throws(() => normalizeDirectorStoryLocationPrompt({ imagePrompt }, story, 'loc_001'), error => {
      assert.equal(error.retryableOutput, true); assert.match(error.message, /EMPTY physical set/);
      assert.ok(error.message.includes('Cast "char_001" matches "Harry Back Mac Sallis"'));
      assert.ok(error.message.includes(JSON.stringify(imagePrompt)), 'The actual matched source context is available for repair.');
      return true;
    });
  }
  // This lexical classification never declares lettering-dependent narrative
  // filmable: an independently failed semantic verdict is retained unchanged.
  const scope = { id: 'narrative', criteria: ['visible_causality'] };
  const failure = verdict(scope, { visible_causality: ['The discovery depends on reading tiny tablecloth lettering.', 'Use a visible physical cue to discover the vase.'] });
  assert.equal(normalizeDirectorStoryDirection(failure, scope).passed, false);
  assert.match(normalizeDirectorStoryDirection(failure, scope).issues[0].correction, /physical cue/);
});

test('native dog failure facts and observed uncertainty reach a bounded independent direction check without metadata or authored input', () => {
  const { project, story } = draft(), before = structuredClone(story);
  story.fingerprint = 'receipt'; story.createdAt = 'receipt';
  const scopes = directorStoryDirectionScopes(project, story, { contextTokens: 8192 });
  assert.equal(scopes.length, 1); assert.deepEqual(scopes[0].criteria, directorStoryDirectionCriteria);
  assert.ok(scopes[0].estimatedInputTokens <= scopes[0].inputTokenBudget); assert.equal(scopes[0].maxTokens, 1600);
  const messages = directorStoryDirectionMessages(project, story, undefined, scopes[0]), data = JSON.parse(messages[1].content);
  assert.equal(data.authority.idea, ''); assert.equal(data.authority.suppliedScript, '');
  assert.equal(data.story.script, before.script); assert.equal(data.story.endingPrompt, before.endingPrompt);
  assert.equal(data.story.continuity.groups[0].axis, 'Vertical'); assert.equal(data.story.continuity.groups[0].props[0].id, 'dog-prop');
  assert.deepEqual(data.authority.references[0].observed.uncertainties, project.referenceAnalysis[0].uncertainties);
  assert.doesNotMatch(messages[1].content, /fingerprint|createdAt/);
  assert.match(messages[0].content, /BEFORE discovery/); assert.match(messages[0].content, /Close-up\/portrait/);
  assert.match(messages[0].content, /SAME completed actor position/); assert.match(messages[0].content, /not duplicated/);
  assert.match(messages[0].content, /empty physical set/); assert.match(messages[0].content, /never evidence that a rendered film is visually correct/);
});

test('Native25 furnished-set material review preserves complete fixed details and explicit visible-unheld versus hidden or worn prop states', () => {
  const { project, story } = draft();
  story.characters = [{ id: 'man', name: 'The Man', appearance: 'Young man in a dark suit jacket and tan waistcoat.',
    imagePrompt: 'A young man wearing a dark suit jacket and tan waistcoat.', referenceIds: [] }];
  story.locations = [{ id: 'opulent_interior', name: 'Opulent Interior',
    description: 'Richly decorated space with blue drapery, gold/blue patterned wallpaper, dark wooden side table with golden object, and white-covered table with silver pitcher.',
    imagePrompt: 'A grand interior space features a left wall draped in rich blue fabric extending to the floor, contrasting with an upper right wall adorned in ornate gold and blue wallpaper. A dark wooden side table sits in the left corner near the floor, beside a white-covered table centered in the room.', referenceIds: [] }];
  story.script = 'The man draws the pocket watch from his right pocket. He places it on the white-covered table.';
  story.endingPrompt = 'The golden pocket watch rests on the white-covered table.';
  story.beats = [{ id: 'draw', description: 'The man draws the pocket watch from his right pocket.', cause: 'The watch is hidden in his right pocket.',
    result: 'He holds the visible pocket watch in his right hand.', characterIds: ['man'], locationId: 'opulent_interior', groupId: 'room-group' },
  { id: 'place', description: 'He places the pocket watch on the white-covered table.', cause: 'He holds the watch in his right hand.',
    result: 'The pocket watch rests on the white-covered table.', characterIds: ['man'], locationId: 'opulent_interior', groupId: 'room-group' }];
  const state = (location, ownerId, visibility, exists = true) => ({ exists, location, ownerId, visibility });
  story.continuity.groups = [{ id: 'room-group', locationId: 'opulent_interior',
    layout: 'Blue drapery covers the left wall; gold-blue wallpaper covers the right wall. A dark wooden table stands at left and a white-covered table stands at center.',
    axis: 'Left drapery to right patterned wall.', cameraSide: 'Near side of the drapery-to-wall axis.', props: [
      { id: 'watch', description: 'Golden pocket watch.', initialState: state('inside his right pocket', 'man', 'hidden') },
      { id: 'jacket', description: 'Dark suit jacket.', initialState: state('worn by the man', 'man', 'visible') },
      { id: 'table', description: 'White-covered table.', initialState: state('center of the room', '', 'visible') },
      { id: 'pitcher', description: 'Silver pitcher.', initialState: state('on the white-covered table', '', 'visible') },
      { id: 'future-object', description: 'Paper object created in a later event.', initialState: state('not yet created', '', 'offscreen', false) },
    ] }];
  const before = structuredClone({ project, story });
  const full = directorStoryDirectionScopes(project, story, { contextTokens: 8192 })[0];
  assert.equal(full.kind, 'complete-story');
  const materials = directorStoryDirectionScopes(project, story, { contextTokens: 8192, partition: true }).filter(scope => scope.kind === 'material-feasibility');
  assert.equal(materials.length, 2);
  for (const scope of [full, ...materials]) {
    const [system, user] = directorStoryDirectionMessages(project, story, undefined, scope), request = JSON.parse(user.content);
    assert.match(system.content, /empty physical set means NO living cast is depicted; it can be furnished/);
    assert.match(system.content, /Furniture, curtains and fixtures are inanimate set contents/);
    assert.match(system.content, /Keep required furniture, fixed landmarks, spatial arrangement and visible unheld film-start props/);
    assert.match(system.content, /their presence alone is not a material defect/);
    assert.match(system.content, /Worn\/carried items belong to character materials/);
    assert.match(system.content, /hidden\/offscreen\/not-yet-existing props stay absent from set images/);
    assert.match(system.content, /actual film-start visibility and physical custody/);
    assert.match(system.content, /Preserve excluded objects in the ledger and their later actions/);
    const group = request.story.continuity?.groups[0] || request.story.groups[0];
    assert.deepEqual(group, story.continuity.groups[0]);
    if (scope.kind === 'complete-story') assert.deepEqual(request.story.locations[0], story.locations[0]);
    else {
      assert.deepEqual(request.story.entity, request.story.role === 'location' ? story.locations[0] : story.characters[0]);
      assert.match(request.storyDirectionReviewPolicy.instruction, /empty physical set means NO living cast is depicted; it can be furnished/);
      assert.match(request.storyDirectionReviewPolicy.instruction, /visible unheld film-start props/);
      assert.deepEqual(request.story.beats, story.beats);
    }
    assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
  }
  const locationScope = materials.find(scope => scope.payload.story.role === 'location');
  const actualFailure = verdict(locationScope, { material_feasibility: [
    'The set image depicts the man wearing the jacket and the hidden watch before its reveal.',
    'Remove the living man, his worn jacket and the hidden watch from the set image; retain the visible table and silver pitcher.',
  ] });
  validateLocalAiOutput(actualFailure, directorStoryDirectionSchema(locationScope));
  const result = normalizeDirectorStoryDirection(actualFailure, locationScope);
  assert.equal(result.passed, false); assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].correction, actualFailure.checks[0].correction);
  assert.deepEqual({ project, story }, before);
});

test('every independent criterion is mandatory; semantic findings have application-owned identity and actionable correction', () => {
  const { project, story } = draft(), scope = directorStoryDirectionScopes(project, story)[0];
  const value = verdict(scope, {
    ending_agreement: ['script ends reading a note; endingPrompt leaves for sunset.', 'Resolve at the same room table in the script, final beat and endingPrompt.'],
    prop_coverage: ['beats.find discovers note, but room-group.props contains no note.', 'Register note hidden inside sweater before discovery with no owner.'],
    cast_prop_separation: ['characters.max and room-group.props.dog-prop describe the same living dog.', 'Keep Max only as a cast identity; remove dog-prop.'],
    spatial_geometry: ['room-group.layout is a portrait and axis is Vertical.', 'Use a room bench on the left, doorway on the right and their physical path.'],
  });
  validateLocalAiOutput(value, directorStoryDirectionSchema(scope));
  const result = normalizeDirectorStoryDirection(value, scope);
  assert.equal(result.passed, false); assert.equal(result.issues.length, 4); assert.equal(new Set(result.issues.map(issue => issue.id)).size, 4);
  const correction = directorStoryDirectionCorrection([result]); assert.match(correction, /Register note hidden inside sweater/); assert.match(correction, /Keep Max only/);
  const missing = structuredClone(value); missing.checks.pop(); assert.throws(() => normalizeDirectorStoryDirection(missing, scope), error => error.retryableOutput);
  const duplicate = structuredClone(value); duplicate.checks[1].criterion = duplicate.checks[0].criterion; assert.throws(() => normalizeDirectorStoryDirection(duplicate, scope), /exactly once/);
  const unknown = structuredClone(value); unknown.checks[0].criterion = 'polish'; assert.throws(() => normalizeDirectorStoryDirection(unknown, scope), /known/);
  const hollow = structuredClone(value); hollow.checks[0].correction = ''; assert.throws(() => normalizeDirectorStoryDirection(hollow, scope), error => error.retryableOutput);
  const malformed = verdict(scope); malformed.checks[0].passed = 'true'; assert.throws(() => normalizeDirectorStoryDirection(malformed, scope), /boolean/);
  const passed = normalizeDirectorStoryDirection(verdict(scope), scope); assert.equal(passed.passed, true); assert.deepEqual(passed.issues, []); assert.equal(directorStoryDirectionCorrection(passed), '');
});

test('native dog-08 ending contract compares the reached state rather than a compatible preceding lick or omitted detail', () => {
  const { project, story } = draft();
  story.script = 'The dog sniffs the knitted cowl, then nudges it with its nose. The cowl shifts slightly, revealing a small pocket. The dog paws at the pocket, uncovering a hidden treat. The dog licks the treat, then curls up inside the cowl.';
  story.endingPrompt = 'The dog curls up inside the cowl, content and warm, with the treat nestled beside its paw.';
  story.beats = [{ id: 'beat3', description: 'The dog licks the treat, then curls up inside the cowl.',
    cause: 'The dog uncovers the hidden treat.', result: 'The dog licks the treat, then curls up inside the cowl, with the treat nestled beside its paw.',
    characterIds: ['max'], locationId: 'room', groupId: 'room-group' }];
  const before = structuredClone({ project, story });
  const complete = directorStoryDirectionScopes(project, story, { contextTokens: 8192 })[0];
  assert.equal(complete.kind, 'complete-story'); assert.ok(complete.estimatedInputTokens <= complete.inputTokenBudget);
  const scoped = directorStoryDirectionScopes(project, story, { contextTokens: 8192, partition: true, maxTokens: 900 })
    .find(scope => scope.kind === 'story-narrative');
  for (const scope of [complete, scoped]) {
    const [system, user] = directorStoryDirectionMessages(project, story, undefined, scope), payload = JSON.parse(user.content);
    assert.equal(payload.story.script, story.script); assert.equal(payload.story.endingPrompt, story.endingPrompt);
    assert.equal(payload.story.beats[0].result, story.beats[0].result);
    assert.match(system.content, /FINAL state reached after the screenplay and last beat/);
    assert.match(system.content, /AFTER the final sequence finishes/);
    assert.match(system.content, /Compatible preceding actions and nonconflicting omitted details are NOT ending contradictions/);
    assert.match(system.content, /licking a treat THEN curling up.*compatible with an ending/);
    assert.match(system.content, /Licking does not imply consuming.*holding it in the mouth/);
    assert.match(system.content, /shorter screenplay need not repeat every compatible position detail/);
    assert.match(system.content, /Do not fail solely.*preceding action.*emotional adjective/);
    assert.match(system.content, /Do not demand verbatim wording/i);
    assert.match(system.content, /Cite BOTH actual incompatible reached-final-state facts: one from endingPrompt and one from the screenplay endpoint or last beat result/);
    assert.match(system.content, /An earlier verb cannot serve as contrary final-state evidence; absence alone is not such evidence/);
    assert.doesNotMatch(system.content, /an ending absent from the script is a defect/);
  }
  assert.deepEqual({ project, story }, before);
});

test('ending-equivalence guidance retains real final pose, location and possession contradictions without overriding reviewer findings', () => {
  const { project, story } = draft(), scope = { id: 'narrative', criteria: ['ending_agreement'] };
  const instruction = directorStoryDirectionMessages(project, story, undefined, scope)[0].content;
  assert.match(instruction, /still standing versus seated/);
  assert.match(instruction, /indoors versus outdoors without a planned move/);
  assert.match(instruction, /still held by one actor versus already possessed by another/);
  assert.match(instruction, /genuinely absent physical resolution or impossible ending remains a defect/);
  for (const [evidence, correction] of [
    ['script ends with Mara still standing, but endingPrompt says Mara is seated.', 'Finish the screenplay and last beat with Mara seated in the same chair.'],
    ['last beat leaves Mara indoors, but endingPrompt puts Mara outdoors with no travel event.', 'Keep the final state indoors or explicitly plan the move before the ending.'],
    ['last beat leaves the cup held by Mara, but endingPrompt says Ivo possesses that cup.', 'Show the actual transfer or retain Mara as the final holder.'],
  ]) {
    const value = verdict(scope, { ending_agreement: [evidence, correction] });
    validateLocalAiOutput(value, directorStoryDirectionSchema(scope));
    const result = normalizeDirectorStoryDirection(value, scope);
    assert.equal(result.passed, false); assert.equal(result.issues.length, 1);
    assert.equal(result.issues[0].evidence, evidence); assert.equal(result.issues[0].correction, correction);
    assert.match(directorStoryDirectionCorrection(result), new RegExp(correction.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

test('automatic draft repair preserves observations and human direction while allowing incidental invented story to change', () => {
  const { project, story } = draft(), correctedProject = { ...project, idea: 'The dog stays indoors.', style: 'Warm realism.' };
  const messages = directorStoryDraftMessages(correctedProject, 'references', 'Register the missing hidden note and align the ending.', { previous: story, directionRepair: true });
  const request = JSON.parse(messages[1].content);
  assert.equal(request.idea, correctedProject.idea); assert.equal(request.style, correctedProject.style);
  assert.equal(request.references[0].observed.description, project.referenceAnalysis[0].description);
  assert.match(request.instruction, /invented draft facts and IDs are not locked/); assert.match(request.instruction, /observed appearance/);
  assert.match(request.directionContract, /empty physical set/); assert.match(request.directionContract, /every actual interaction object from its first state/);
  assert.match(request.directionContract, /canonical character imagePrompt as its recurring cast identity/);
  assert.match(request.directionContract, /final screenplay, final beat result and endingPrompt reach the same event and state/);
  assert.doesNotMatch(request.directionContract, /hidden note|unplanned sunset|carrying a large animal/);
  const manualComments = JSON.parse(directorStoryDraftMessages(correctedProject, 'references', undefined, { previous: story, comments: ['Keep the same people.'] })[1].content);
  assert.match(manualComments.instruction, /Keep all character, location and causal beat IDs/);
  assert.deepEqual(manualComments.comments, ['Keep the same people.']);
});

test('writer and independent reviewer require original observed-entity references on material identities rather than only on beats', () => {
  const { project, story } = draft(); story.characters[0].referenceIds = [];
  const writer = JSON.parse(directorStoryDraftMessages(project, 'references')[1].content);
  const scope = directorStoryDirectionScopes(project, story)[0], messages = directorStoryDirectionMessages(project, story, undefined, scope);
  for (const instruction of [writer.groundingInstruction, messages[0].content]) {
    assert.match(instruction, /observed cast entity MUST.*matching original image IDs.*characters\[\].referenceIds/);
    assert.match(instruction, /IDs on beats alone do not condition canonical character portraits/);
    assert.match(instruction, /actually observed place in locations\[\].referenceIds/);
    assert.match(instruction, /invented cast and places keep empty referenceIds/);
    assert.match(instruction, /Never invent IDs or claim an unobserved environment/);
  }
  const request = JSON.parse(messages[1].content);
  assert.equal(request.authority.references[0].id, 'dog-photo'); assert.deepEqual(request.story.characters[0].referenceIds, []);
  assert.equal(project.idea, ''); assert.equal(project.script, '');
});

test('oversized complete-graph grounding partitions every full source/entity pair losslessly at 8k', () => {
  const { project, story } = draft();
  for (let index = 0; index < 3; index++) {
    const referenceId = 'ref-' + index, actorId = 'actor-' + index, locationId = 'place-' + index, groupId = 'group-' + index;
    project.references.push({ id: referenceId, role: 'auto', label: referenceId, description: '' });
    project.referenceAnalysis.push({ referenceId, description: ('Observed unique visual detail ' + index + '. ').repeat(35), subjects: ['adult'], setting: 'An observed physical studio.', style: 'Realism.', uncertainties: ['Identity unknown.'] });
    story.characters.push({ id: actorId, name: actorId, appearance: ('Distinct cast appearance ' + index + '. ').repeat(35), imagePrompt: ('Specific cast material ' + index + '. ').repeat(35), referenceIds: [referenceId] });
    story.locations.push({ id: locationId, name: locationId, description: ('Physical studio arrangement ' + index + '. ').repeat(35), imagePrompt: ('Empty studio landmarks ' + index + '. ').repeat(35), referenceIds: [referenceId] });
    story.beats.push({ id: 'beat-' + index, description: 'The adult opens a red box.', cause: 'A red box lies on the studio desk.', result: 'The box is open on that desk.', characterIds: [actorId], locationId, groupId });
    story.continuity.groups.push({ id: groupId, locationId, layout: 'Desk at left, doorway at right; a clear path joins them.', axis: 'Desk to doorway, left to right.', cameraSide: 'Near side of the path.', props: [{ id: 'box-' + index, description: 'A red wooden box.', initialState: { exists: true, location: 'on the desk', ownerId: '', visibility: 'visible' } }] });
  }
  const before = structuredClone({ project, story });
  const scopes = directorStoryDirectionScopes(project, story), all = scopes.map(scope => JSON.parse(directorStoryDirectionMessages(project, story, undefined, scope)[1].content));
  assert.ok(scopes.length > 1); assert.deepEqual(new Set(scopes.flatMap(scope => scope.criteria)), new Set(directorStoryDirectionCriteria));
  assert.ok(scopes.every(scope => scope.estimatedInputTokens <= scope.inputTokenBudget));
  const narrative = all.find(data => data.storyDirectionReviewPolicy.focus === 'story-narrative');
  assert.equal(narrative.story.script, story.script); assert.equal(narrative.story.bible, story.bible); assert.equal(narrative.story.beats.length, story.beats.length);
  for (const group of story.continuity.groups) assert.deepEqual(all.find(data => data.story.group?.id === group.id).story.group, group);
  for (const actor of story.characters) assert.deepEqual(all.find(data => data.story.role === 'character' && data.story.entity.id === actor.id).story.entity, actor);
  for (const reference of project.references) assert.deepEqual(all.find(data => data.storyDirectionReviewPolicy.focus === 'reference-grounding' && data.authority.references[0].id === reference.id).authority.references[0].observed.description,
    project.referenceAnalysis.find(row => row.referenceId === reference.id).description);
  const cast = story.characters, places = story.locations;
  let pairScopes = 0;
  for (const reference of project.references) {
    const sourceScopes = all.filter(item => item.storyDirectionReviewPolicy.focus === 'reference-grounding' && item.authority.references[0].id === reference.id);
    assert.ok(sourceScopes.length > 0);
    assert.deepEqual(sourceScopes.flatMap(item => item.story.characters), cast);
    assert.deepEqual(sourceScopes.flatMap(item => item.story.locations), places);
    for (const data of sourceScopes) {
      const { referenceId, ...observed } = project.referenceAnalysis.find(item => item.referenceId === reference.id);
      assert.deepEqual(data.authority.references[0], { ...reference, observed });
      assert.equal(data.authority.idea, project.idea); assert.equal(data.authority.style, project.style);
      if (sourceScopes.length > 1) {
        pairScopes++;
        assert.equal(data.story.characters.length + data.story.locations.length, 1);
        assert.match(data.storyDirectionReviewPolicy.instruction, /Every other candidate entity is independently examined/);
        assert.match(data.storyDirectionReviewPolicy.instruction, /do not report omitted entity appearances/);
        if (data.candidateEntityRegistry) assert.deepEqual(data.candidateEntityRegistry, {
          characters: cast.map(({ id, name }) => ({ id, name })), locations: places.map(({ id, name }) => ({ id, name })),
        });
      }
    }
  }
  assert.ok(pairScopes > 0, 'The original verbose source must actually exercise the full-graph overflow fallback.');
  assert.equal(new Set(scopes.map(scope => scope.id)).size, scopes.length);
  for (const scope of scopes) validateLocalAiOutput(verdict(scope), directorStoryDirectionSchema(scope));
  assert.deepEqual({ project, story }, before);
});

test('every source grounding pass includes wrongly linked and unlinked entities with their complete observations and human authorities', () => {
  const { project, story } = draft();
  project.idea = 'Keep the actual observed dog and its full surroundings.'; project.style = 'Natural realism with no change to the dog coat.';
  const reference = { id: 'second-source', role: 'auto', label: 'Another dog portrait', description: 'Preserve the blue collar shown here.' };
  const observed = { description: 'A black dog with a blue collar beside an indoor white door.', subjects: ['one black dog with a blue collar'],
    setting: 'An indoor white door with a handle at the dog shoulder.', style: 'Natural realism.', uncertainties: ['The room behind the door is unseen.'] };
  project.references.push(reference); project.referenceAnalysis.push({ referenceId: reference.id, ...observed });
  story.characters[0].appearance = 'A black dog with a blue collar.';
  story.characters[0].referenceIds = ['dog-photo']; // Incorrect assignment must not hide this actor from the second source.
  story.locations[0].referenceIds = ['dog-photo'];
  const before = structuredClone({ project, story });
  const scopes = directorStoryDirectionScopes(project, story, { partition: true, maxTokens: 900 }).filter(scope => scope.kind === 'reference-grounding');
  assert.deepEqual(scopes.map(scope => scope.payload.authority.references[0].id), project.references.map(source => source.id));
  for (const scope of scopes) {
    const data = JSON.parse(directorStoryDirectionMessages(project, story, undefined, scope)[1].content);
    assert.equal(data.authority.idea, project.idea); assert.equal(data.authority.style, project.style);
    assert.deepEqual(data.story.characters, story.characters);
    assert.deepEqual(data.story.locations, story.locations);
    const source = project.references.find(item => item.id === data.authority.references[0].id), analysis = project.referenceAnalysis.find(item => item.referenceId === source.id);
    assert.deepEqual(data.authority.references[0], { ...source, observed: Object.fromEntries(['description', 'subjects', 'setting', 'style', 'uncertainties'].map(field => [field, analysis[field]])) });
    assert.match(data.storyDirectionReviewPolicy.instruction, /COMPLETE candidate cast and location graph/);
    assert.match(data.storyDirectionReviewPolicy.instruction, /entity linked only to another reference ID/);
    assert.match(data.storyDirectionReviewPolicy.instruction, /Unused inspiration is allowed only/);
  }
  const second = scopes.find(scope => scope.payload.authority.references[0].id === reference.id);
  const failed = normalizeDirectorStoryDirection(verdict(second, { reference_grounding: ['The black dog appearance comes from second-source but its material is assigned only dog-photo.', 'Assign the actual second-source reference to the black dog material and preserve its full blue-collar appearance.'] }), second);
  assert.equal(failed.passed, false); assert.equal(failed.issues[0].criterion, 'reference_grounding');
  assert.deepEqual({ project, story }, before);
});

test('atomic pair grounding fits the original full source and imagePrompt where broad review honestly rejects the 8k boundary', () => {
  const { project, story } = draft();
  project.referenceAnalysis[0].description = 'The exact dog, blue collar, white room and open door remain observed. '.repeat(80);
  for (let index = 0; index < 8; index++) {
    story.characters.push({ id: 'actor-' + index, name: ('Complete candidate actor name ' + index + ' ').repeat(6).trim(),
      appearance: 'An adult in a plain coat with distinct visible facial features. '.repeat(6), imagePrompt: 'A neutral adult in a coat.', referenceIds: [] });
    story.locations.push({ id: 'place-' + index, name: ('Complete candidate location name ' + index + ' ').repeat(6).trim(),
      description: 'A physical room with a doorway, fixed table and visible window. '.repeat(6), imagePrompt: 'An empty physical room.', referenceIds: [] });
  }
  const before = structuredClone({ project, story });
  assert.throws(() => directorStoryDirectionScopes(project, story, { partition: true, maxTokens: 900, contextTokens: 8192 }),
    error => error.code === 'director_story_direction_input_too_large' && /Nothing was truncated/.test(error.message));
  const scopes = directorStoryDirectionScopes(project, story, { atomic: true, partition: true, maxTokens: 900, contextTokens: 8192 }).filter(scope => scope.kind === 'reference-grounding');
  assert.equal(scopes.length, story.characters.length + story.locations.length);
  assert.deepEqual(scopes.flatMap(scope => scope.payload.story.characters), story.characters);
  assert.deepEqual(scopes.flatMap(scope => scope.payload.story.locations), story.locations);
  for (const scope of scopes) {
    assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
    assert.equal(scope.atomic, true); assert.equal(scope.maxTokens, 900);
    assert.ok(scope.inputTokenBudget <= 8192 - scope.maxTokens);
    assert.equal(scope.payload.authority.idea, project.idea);
    assert.equal(scope.payload.authority.style, project.style);
    assert.equal(scope.payload.authority.references[0].observed.description, project.referenceAnalysis[0].description);
    if (scope.payload.candidateEntityRegistry) assert.deepEqual(scope.payload.candidateEntityRegistry, {
      characters: story.characters.map(({ id, name }) => ({ id, name })), locations: story.locations.map(({ id, name }) => ({ id, name })),
    });
    assert.equal(scope.payload.story.characters.length + scope.payload.story.locations.length, 1);
    assert.deepEqual(scope.criteria, ['reference_grounding']);
    assert.match(scope.instruction, /Judge only this source\/target pair/);
    validateLocalAiOutput(verdict(scope), directorStoryDirectionSchema(scope));
  }
  const oversized = structuredClone(project);
  oversized.referenceAnalysis[0].description = 'The exact dog, blue collar, white room and open door remain observed. '.repeat(105);
  const sourceBefore = oversized.referenceAnalysis[0].description;
  assert.throws(() => directorStoryDirectionScopes(oversized, story, { partition: true, maxTokens: 900 }),
    error => error.code === 'director_story_direction_input_too_large' && /Nothing was truncated/.test(error.message));
  assert.equal(oversized.referenceAnalysis[0].description, sourceBefore);
  assert.deepEqual({ project, story }, before);
});

test('an individually oversized authority is retained and requests a bounded app rewrite rather than silent clipping or false approval', () => {
  const { project, story } = draft(); project.idea = 'The dog must stay in the authored exact room. '.repeat(650);
  const before = project.idea;
  assert.throws(() => directorStoryDirectionScopes(project, story), error => error.code === 'director_story_direction_input_too_large' && error.retryableOutput && /Rewrite the unapproved draft/.test(error.message));
  assert.equal(project.idea, before);
  assert.throws(() => directorStoryDirectionScopes(project, story, { contextTokens: 1024 }), /budgets/);
});

test('server direction receipts require unchanged story and exact current input authorities, never a client receipt', () => {
  const { project, story } = draft();
  story.beats = story.beats.map(beat => ({ ...beat, title: beat.id, weight: 1 }));
  const previous = normalizeDirectorStoryDraft(story, project);
  previous.directionReview = { status: 'passed', modelId: 'server-writer', storyFingerprint: previous.fingerprint,
    inputFingerprint: previous.inputFingerprint, scope: 'preproduction-text' };
  const forged = { ...previous, directionReview: { ...previous.directionReview, modelId: 'client-forged' } };
  const unchanged = normalizeDirectorStoryDraft(forged, project, { previous });
  assert.deepEqual(unchanged.directionReview, previous.directionReview);
  assert.notEqual(unchanged.directionReview, previous.directionReview);
  assert.equal(normalizeDirectorStoryDraft(forged, project).directionReview, undefined);
  for (const change of [
    { idea: 'Keep the dog indoors.' }, { script: 'The dog rests on the room floor.' }, { style: 'A watercolor film.' },
    { targetSeconds: 30 }, { language: 'Korean' },
    { references: project.references.map(reference => ({ ...reference, sourceId: 'replacement-source' })) },
    { referenceAnalysis: project.referenceAnalysis.map(observation => ({ ...observation, sha256: 'replacement-observation-hash' })) },
  ]) {
    const changed = { ...project, ...change };
    assert.notEqual(directorStoryInputFingerprint(changed), previous.inputFingerprint);
    const normalized = normalizeDirectorStoryDraft(forged, changed, { previous });
    assert.equal(normalized.fingerprint, previous.fingerprint);
    assert.equal(normalized.directionReview, undefined);
    assert.equal(normalized.inputFingerprint, directorStoryInputFingerprint(changed));
  }
  const legacy = structuredClone(previous); delete legacy.directionReview.inputFingerprint;
  assert.equal(normalizeDirectorStoryDraft(forged, project, { previous: legacy }).directionReview, undefined);
});

test('exact generated-story guards catch native dog-02 defects even when the AI checks all pass', () => {
  // Extracted semantic fields from the actual reference-only native draft:
  // one room is incorrectly split into three successive actor/prop snapshots.
  const story = { mode: 'references',
    characters: [{ id: 'woman', name: 'Woman' }, { id: 'dog', name: 'Dog' }],
    locations: [{ id: 'location1', imagePrompt: 'A warm, cozy room with soft lighting and a large green knitted garment on the floor, with a golden dog inside it.' }],
    continuity: { groups: [
      { id: 'group1', locationId: 'location1', layout: 'The dog is inside the green knitted garment, which is on the floor. The woman is standing nearby, looking at the dog.',
        props: [{ id: 'prop1', description: 'A large green knitted garment' }, { id: 'prop2', description: 'A golden dog' }] },
      { id: 'group2', locationId: 'location1', layout: 'The woman is now holding the green knitted garment, with the dog inside. She is standing near a carrier.',
        props: [{ id: 'prop1', description: 'A large green knitted garment' }, { id: 'prop2', description: 'A golden dog' }, { id: 'prop3', description: 'A carrier' }] },
      { id: 'group3', locationId: 'location1', layout: 'The woman places the green knitted garment in the carrier, with the dog inside. She steps back, looking at the dog.',
        props: [{ id: 'prop1', description: 'A large green knitted garment' }, { id: 'prop2', description: 'A golden dog' }, { id: 'prop3', description: 'A carrier' }] },
    ] } };
  const before = structuredClone(story), issues = directorExactStoryDirectionIssues({}, story);
  const scope = { id: 'story', criteria: directorStoryDirectionCriteria };
  assert.equal(normalizeDirectorStoryDirection(verdict(scope), scope).passed, true);
  assert.deepEqual(issues.map(issue => issue.criterion), ['cast_prop_separation', 'spatial_geometry', 'material_feasibility']);
  assert.match(issues[0].evidence, /Cast dog.*prop2/); assert.match(issues[1].evidence, /location1.*3 separate groups/);
  assert.match(issues[2].evidence, /location1.imagePrompt.*dog/);
  for (const issue of issues) assert.ok(issue.correction.length > 30);
  const correction = directorStoryDirectionCorrection({ issues });
  assert.match(correction, /ONE physical continuity group/); assert.match(correction, /true first initial state/); assert.match(correction, /EMPTY physical set/);
  assert.deepEqual(story, before);
  const repaired = structuredClone(story);
  repaired.locations[0].imagePrompt = 'An empty cozy room with a bench at screen left, doorway at screen right and a clear path between them.';
  repaired.continuity.groups = [{ id: 'shared-room', locationId: 'location1', layout: 'Bench at left, doorway at right, clear path between them.',
    props: [{ id: 'prop1', description: 'A large green knitted garment' }, { id: 'prop3', description: 'A carrier' }] }];
  assert.deepEqual(directorExactStoryDirectionIssues({}, repaired), []);
});

test('exact cast matching distinguishes living cast from owned props, exclusions, names inside other words and inanimate depictions', () => {
  const story = { mode: 'random', characters: [{ id: 'dog', name: 'Max', appearance: 'A golden brown dog' }],
    locations: [{ id: 'room', imagePrompt: "Max's empty room, with a dog bed and a dog-shaped toy. No dog or Max is visible." }],
    continuity: { groups: [{ id: 'room-group', locationId: 'room', props: [
      { id: 'blanket', description: 'A golden brown blanket' }, { id: 'sweater', description: "Max's green sweater" },
      { id: 'garment', description: 'A green knitted garment for Max' }, { id: 'toy', description: 'A dog-shaped toy' },
      { id: 'bed', description: 'A dog bed' }, { id: 'picture', description: 'A photograph of Max' }, { id: 'wood', description: 'A dogwood branch' },
    ] }] } };
  assert.deepEqual(directorExactStoryDirectionIssues({}, story), []);
  story.continuity.groups[0].props.push({ id: 'cast-copy', description: 'Max wearing a green sweater' });
  assert.equal(directorExactStoryDirectionIssues({}, story).filter(issue => issue.criterion === 'cast_prop_separation').length, 1);
});

test('primary living cast kind catches renamed native dog-03 duplicates without matching shared colors or secondary costume subjects', () => {
  const story = { mode: 'references', characters: [{ id: 'max', name: 'Max', appearance: 'A golden-brown dog with floppy ears and a gentle expression.' }],
    locations: [{ id: 'room', imagePrompt: 'An empty cozy room with a green blanket and a dog bed on the floor.' }],
    continuity: { groups: [{ id: 'room-group', locationId: 'room', props: [
      { id: 'blanket', description: 'A golden-brown blanket' },
      { id: 'dog', description: 'A golden-brown dog nestled inside the green blanket' },
    ] }] } };
  const issues = directorExactStoryDirectionIssues({}, story);
  assert.equal(issues.length, 1); assert.equal(issues[0].criterion, 'cast_prop_separation'); assert.match(issues[0].evidence, /Cast max.*prop dog/);
  story.locations[0].imagePrompt = 'A cozy room with a golden-brown dog nestled inside the green blanket.';
  assert.ok(directorExactStoryDirectionIssues({}, story).some(issue => issue.criterion === 'material_feasibility'));
  story.characters = [{ id: 'clara', name: 'Clara', appearance: 'An adult woman wearing a cat-patterned sweater and carrying a dog-shaped toy.' }];
  story.locations[0].imagePrompt = 'An empty room with a cat figurine and dog-shaped toy on a bench.';
  story.continuity.groups[0].props = [{ id: 'cat-statue', description: 'A small cat figurine' }, { id: 'dog-toy', description: 'A dog-shaped toy' }, { id: 'brown-blanket', description: 'A golden-brown blanket' }];
  assert.deepEqual(directorExactStoryDirectionIssues({}, story), []);
});

test('native dog-06 fur-only appearance cannot hide named or image-prompt cast from prop and empty-set guards', () => {
  const story = { mode: 'references', characters: [
    { id: 'dog1', name: 'The Dog', appearance: 'Golden-brown fur, dark eyes',
      imagePrompt: "A golden-brown dog is nestled in a thick, dark green knitted cowl. The dog's eyes are alert, watching the entrance." },
    { id: 'owner1', name: 'The Owner', appearance: 'Unknown, but holding a bag',
      imagePrompt: 'A person stands at the entrance of a dark, indistinct space, holding a bag.' },
  ], locations: [{ id: 'loc1', imagePrompt: 'A dark, indistinct space with a thick knitted cowl, featuring a golden-brown dog nestled inside and an entrance on the left.' }],
  continuity: { groups: [{ id: 'world', locationId: 'loc1', props: [
    { id: 'prop1', description: 'Thick, dark green knitted cowl with visible cable texture' },
    { id: 'prop2', description: 'Golden-brown dog with dark eyes' },
    { id: 'prop3', description: 'Owner holding a bag' },
  ] }] } };
  const before = structuredClone(story), issues = directorExactStoryDirectionIssues({}, story);
  assert.deepEqual(issues.map(issue => issue.criterion), ['cast_prop_separation', 'cast_prop_separation', 'material_feasibility']);
  assert.match(issues[0].evidence, /Cast dog1.*prop2/); assert.match(issues[1].evidence, /Cast owner1.*prop3/);
  assert.match(issues[2].evidence, /loc1.imagePrompt.*dog1/);
  assert.deepEqual(story, before);
  assert.deepEqual(directorExactStoryDirectionIssues({}, story, { generated: false }), []);
  assert.deepEqual(directorExactStoryDirectionIssues({}, { ...story, mode: 'script' }), []);

  // Each semantic field independently identifies a primary living subject.
  for (const actor of [
    { id: 'cast', name: 'The Dog', appearance: 'Golden-brown fur, dark eyes', imagePrompt: 'A full-body neutral portrait.' },
    { id: 'cast', name: 'Max', appearance: 'A golden-brown dog.', imagePrompt: 'A full-body neutral portrait.' },
    { id: 'cast', name: 'Max', appearance: 'Golden-brown fur, dark eyes', imagePrompt: 'A golden-brown dog in a neutral full-body portrait.' },
  ]) {
    const single = { ...story, characters: [actor], locations: [], continuity: { groups: [{ id: 'world', props: [{ id: 'copy', description: 'A golden-brown dog' }] }] } };
    assert.equal(directorExactStoryDirectionIssues({}, single)[0]?.criterion, 'cast_prop_separation');
  }
});

test('independent image-prompt identity does not turn worn, carried or printed secondary animals into cast', () => {
  const story = { mode: 'idea', characters: [{ id: 'clara', name: 'Clara',
    appearance: 'An adult woman in a cat-patterned sweater carries a dog-shaped toy.',
    imagePrompt: 'A woman holding a dog toy and wearing a cat-patterned sweater.' }],
    locations: [{ id: 'room', imagePrompt: "Clara's empty room contains a dog-shaped toy and a cat figurine. No person is visible." }],
    continuity: { groups: [{ id: 'world', locationId: 'room', props: [
      { id: 'toy', description: 'A dog-shaped toy carried by Clara' },
      { id: 'sweater', description: 'A cat-patterned sweater worn by Clara' },
      { id: 'figurine', description: 'A small cat figurine' },
    ] }] } };
  assert.deepEqual(directorExactStoryDirectionIssues({}, story), []);
  story.continuity.groups[0].props.push({ id: 'cast-copy', description: 'A woman holding a dog toy' });
  assert.equal(directorExactStoryDirectionIssues({}, story).filter(issue => issue.criterion === 'cast_prop_separation').length, 1);
});

test('generated exact guards permit genuinely distinct location identities and never impose this draft policy on an authored script', () => {
  const story = { mode: 'idea', characters: [{ id: 'mara', name: 'Mara' }], locations: [
    { id: 'station', imagePrompt: 'An empty station platform.' }, { id: 'house', imagePrompt: 'An empty house doorway.' },
  ], continuity: { groups: [{ id: 'departure', locationId: 'station', props: [] }, { id: 'arrival', locationId: 'house', props: [] }] } };
  assert.deepEqual(directorExactStoryDirectionIssues({}, story), []);
  story.mode = 'script'; story.locations[0].imagePrompt = 'Mara standing at the station.';
  story.continuity.groups[1].locationId = 'station'; story.continuity.groups[0].props.push({ id: 'mara', description: 'Mara' });
  assert.deepEqual(directorExactStoryDirectionIssues({ script: 'Requested separate shots and Mara in the set.' }, story), []);
});

test('identical adjacent results reject the native waiting loop without imposing generated progression on authored stories', () => {
  const story = { mode: 'references', characters: [{ id: 'max', name: 'Max', appearance: 'A golden-brown dog.' }], locations: [],
    beats: [
      { id: 'beat_1', groupId: 'living_room', locationId: 'living_room', characterIds: ['max'], result: 'Max curls slightly beneath the blanket.' },
      { id: 'beat_2', groupId: 'living_room', locationId: 'living_room', characterIds: ['max'], result: 'Max is still nestled inside the green knitted blanket, his head peeking out with an attentive expression.' },
      { id: 'beat_3', groupId: 'living_room', locationId: 'living_room', characterIds: ['max'], result: 'Max is still nestled inside the green knitted blanket, his head peeking out with an attentive expression.' },
    ] };
  const before = structuredClone(story), issues = directorExactStoryDirectionIssues({}, story);
  assert.equal(issues.length, 1); assert.equal(issues[0].criterion, 'visible_causality');
  assert.match(issues[0].evidence, /beat_2 and beat_3/); assert.match(issues[0].correction, /new concrete visible result/);
  assert.deepEqual(story, before);
  assert.deepEqual(directorExactStoryDirectionIssues({}, story, { generated: false }), []);
  assert.deepEqual(directorExactStoryDirectionIssues({}, { ...story, mode: 'script' }), []);
  const progressed = structuredClone(story); progressed.beats[2].result = 'Max has pulled the blanket over his front paws and lies comfortably.';
  assert.deepEqual(directorExactStoryDirectionIssues({}, progressed), []);
  const transition = structuredClone(story); transition.beats[2].groupId = 'later_place'; transition.beats[2].locationId = 'later_place';
  assert.deepEqual(directorExactStoryDirectionIssues({}, transition), []);
});

test('forced measured-context fallback keeps full narrative, world, entity and unlinked observed-reference facts in bounded 900-token passes', () => {
  const { project, story } = draft(), before = structuredClone({ project, story }); story.characters[0].referenceIds = [];
  assert.equal(directorStoryDirectionScopes(project, story).length, 1);
  const scopes = directorStoryDirectionScopes(project, story, { partition: true, maxTokens: 900, contextTokens: 8192 });
  assert.ok(scopes.length > 1); assert.ok(scopes.every(scope => scope.kind !== 'complete-story' && scope.maxTokens === 900 && scope.estimatedInputTokens <= scope.inputTokenBudget));
  assert.deepEqual(new Set(scopes.flatMap(scope => scope.criteria)), new Set(directorStoryDirectionCriteria));
  const data = scopes.map(scope => JSON.parse(directorStoryDirectionMessages(project, story, undefined, scope)[1].content));
  const narrative = data.find(item => item.storyDirectionReviewPolicy.focus === 'story-narrative');
  assert.equal(narrative.story.script, story.script); assert.equal(narrative.story.bible, story.bible); assert.equal(narrative.story.endingPrompt, story.endingPrompt);
  assert.deepEqual(narrative.story.beats.map(beat => [beat.id, beat.description, beat.cause, beat.result]), story.beats.map(beat => [beat.id, beat.description, beat.cause, beat.result]));
  for (const group of story.continuity.groups) assert.deepEqual(data.find(item => item.story.group?.id === group.id).story.group, group);
  for (const entity of [...story.characters, ...story.locations]) assert.deepEqual(data.find(item => item.story.entity?.id === entity.id).story.entity, entity);
  const reference = data.find(item => item.storyDirectionReviewPolicy.focus === 'reference-grounding');
  assert.equal(reference.authority.references[0].observed.description, project.referenceAnalysis[0].description);
  assert.deepEqual(reference.story.characters.find(actor => actor.id === 'max'), { id: 'max', name: 'Max', appearance: story.characters[0].appearance, imagePrompt: story.characters[0].imagePrompt, referenceIds: [] });
  assert.match(reference.storyDirectionReviewPolicy.instruction, /unlinked cast\/place/);
  assert.match(reference.storyDirectionReviewPolicy.instruction, /Empty entity referenceIds alone do not prove invention/);
  for (const scope of scopes) validateLocalAiOutput(verdict(scope), directorStoryDirectionSchema(scope));
  before.story.characters[0].referenceIds = [];
  assert.deepEqual({ project, story }, before);
  assert.throws(() => directorStoryDirectionScopes(project, story, { partition: 'yes' }), /budgets/);
  const oversized = { ...project, idea: 'The complete exact authored physical goal must survive every scope. '.repeat(650) };
  assert.throws(() => directorStoryDirectionScopes(oversized, story, { partition: true, maxTokens: 900 }), error => error.code === 'director_story_direction_input_too_large');
});

test('short generated story output has concise field caps while manual saves and supplied scripts retain complete broader prose', () => {
  const { project, story } = draft(), schema = directorStoryDraftSchema(project.references, 60, 'references');
  assert.equal(schema.properties.synopsis.maxLength, 450); assert.equal(schema.properties.bible.maxLength, 900); assert.equal(schema.properties.endingPrompt.maxLength, 300);
  const actor = schema.properties.characters.items.properties, location = schema.properties.locations.items.properties, beat = schema.properties.beats.items.properties;
  assert.equal(actor.appearance.maxLength, 450); assert.equal(actor.imagePrompt.maxLength, 600);
  assert.equal(location.description.maxLength, 450); assert.equal(location.imagePrompt.maxLength, 600);
  assert.equal(beat.description.maxLength, 280); assert.equal(beat.cause.maxLength, 160); assert.equal(beat.result.maxLength, 160);
  const scripted = directorStoryDraftSchema(project.references, 60, 'script');
  assert.equal(scripted.properties.synopsis.maxLength, 2000); assert.equal(scripted.properties.bible.maxLength, 5000);
  assert.equal(scripted.properties.characters.items.properties.appearance.maxLength, 1800); assert.equal(scripted.properties.beats.items.properties.result.maxLength, 1000);
  const { mode, ...value } = story; value.beats = value.beats.map(item => ({ ...item, title: item.id, weight: 1, referenceIds: [] }));
  validateLocalAiOutput(value, schema);
  const longAuthored = { ...value, synopsis: 'My full authored detail. '.repeat(24).trim() }, original = longAuthored.synopsis;
  assert.throws(() => validateLocalAiOutput(longAuthored, schema), error => error.code === 'invalid-ai-output' && error.message.includes('.synopsis'));
  const saved = normalizeDirectorStoryDraft(longAuthored, project);
  assert.equal(saved.synopsis, original); assert.equal(longAuthored.synopsis, original);
  const request = JSON.parse(directorStoryDraftMessages(project, 'references')[1].content);
  assert.match(request.proseInstruction, /one or two short, complete sentences/); assert.match(request.proseInstruction, /Retain every actual appearance/);
});

test('story writer sees complete reference semantics without storage, cache hashes or analyst receipts', () => {
  const { project } = draft(); project.references[0].sourceId = 'private-source';
  Object.assign(project.referenceAnalysis[0], { sourceId: 'private-source', sha256: 'private-cache-hash', model: { id: 'analyst-receipt' }, analyzedAt: 'private-time', name: 'private-file.png' });
  const before = structuredClone(project), request = JSON.parse(directorStoryDraftMessages(project, 'references')[1].content);
  assert.deepEqual(request.references[0], { id: 'dog-photo', role: 'auto', label: 'A dog portrait', description: '', token: '<Reference dog-photo>', observed: {
    description: project.referenceAnalysis[0].description, subjects: project.referenceAnalysis[0].subjects, setting: project.referenceAnalysis[0].setting,
    style: project.referenceAnalysis[0].style, uncertainties: project.referenceAnalysis[0].uncertainties,
  } });
  assert.doesNotMatch(JSON.stringify(request), /private-source|private-cache-hash|analyst-receipt|private-time|private-file/);
  assert.deepEqual(project, before);
});
