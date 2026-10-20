import test from 'node:test';
import assert from 'node:assert/strict';
import { directorStoryWorldTasks, directorStoryWorldSchema, directorStoryWorldMessages, normalizeDirectorStoryWorld,
  directorApplyStoryWorlds, directorStoryLocationPromptSchema, directorStoryLocationPromptMessages, normalizeDirectorStoryLocationPrompt,
  directorStoryDirectionMessages, directorStoryDirectionScopes, directorExactStoryDirectionIssues, directorStoryDraftSchema, normalizeDirectorStoryDraft } from '../backend/director-story.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorContinuityFixture } from './helpers/director-continuity-fixture.mjs';

function fixture() {
  const project = { idea:'', script:'', style:'Natural realism.', targetSeconds:60, language:'English',
    references:[{id:'dog-photo',role:'auto',label:'Dog',description:''}],
    referenceAnalysis:[{referenceId:'dog-photo',description:'A golden dog inside green knit.',subjects:['dog'],setting:'Unknown.',style:'Natural.',
      uncertainties:['It is unclear whether the knit is worn or wrapped.'],sha256:'private-hash',sourceId:'private-source'}] };
  const story = { mode:'references', title:'The opening', synopsis:'Max nudges a lid open.', bible:'The hidden ball is inside the box from the beginning.',
    script:'Max nudges the box lid open. A ball becomes visible inside the box. Max pushes the ball onto the floor.',
    endingPrompt:'Max stands beside the ball on the floor.',
    characters:[{id:'max',name:'Max',appearance:'A golden-brown dog with floppy ears.',imagePrompt:'A golden-brown dog.',referenceIds:['dog-photo']}],
    locations:[{id:'room',name:'Room',description:'A close-up portrait of Max inside green knit.',imagePrompt:'A golden dog in a cozy room.',referenceIds:[]}],
    beats:[
      {id:'open',description:'Max opens the box lid.',cause:'The box is shut.',result:'The ball becomes visible in the box.',characterIds:['max'],locationId:'room',groupId:'group1'},
      {id:'push',description:'Max pushes the ball onto the floor.',cause:'The lid is open.',result:'Max stands beside the ball on the floor.',characterIds:['max'],locationId:'room',groupId:'group2'},
    ], continuity:{objective:'Bring the ball out of its box.',groups:[
      {id:'group1',locationId:'room',layout:'Close-up portrait',axis:'Vertical',cameraSide:'Left',props:[
        {id:'dog',description:'A golden-brown dog inside green knit',initialState:{exists:true,location:'on the floor',ownerId:'',visibility:'visible'}},
        {id:'box',description:'A plain red wooden box',initialState:{exists:true,location:'on the floor near the shelf',ownerId:'',visibility:'visible'}},
      ]},
      {id:'group2',locationId:'room',layout:'Max stands beside the open box.',axis:'Vertical',cameraSide:'Left',props:[]},
    ]}, directionReview:{status:'passed',modelId:'old-model'}, fingerprint:'old-fingerprint' };
  return { project, story };
}
function world() {
  return { landmarks:[
    {id:'shelf',label:'Shelf',kind:'fixed-fixture',attachedTo:'environment',propId:'',position:'On the left wall',description:'A fixed low wooden shelf.'},
    {id:'doorway',label:'Doorway',kind:'structure',attachedTo:'environment',propId:'',position:'At the right wall',description:'An open doorway with a fixed frame.'},
  ],axisFromId:'shelf',axisToId:'doorway',cameraSide:'near-side',props:[
    {id:'box',description:'A plain red wooden box',initialState:{exists:true,location:'on the floor beside the shelf',heldBy:'',visibility:'visible'}},
    {id:'ball',description:'A small yellow rubber ball',initialState:{exists:true,location:'inside the closed box',heldBy:'',visibility:'hidden'}},
  ] };
}

test('a garment worn by a compound cast name remains an object through world preparation', () => {
  const { story } = fixture();
  story.characters[0] = { ...story.characters[0], name: 'Young Man', appearance: 'A young man with brown hair.', imagePrompt: 'A young man in a navy suit.' };
  story.characters.push({ id: 'john', name: 'John', appearance: 'An adult man with gray hair.', imagePrompt: 'An adult man in a gray coat.', referenceIds: [] });
  story.locations[0].imagePrompt = 'An empty room with a fixed shelf and doorway.';
  const [task] = directorStoryWorldTasks(story), geometry = world(); delete geometry.props;
  const before = structuredClone(story);
  for (const description of ['Dark navy three-piece suit worn by the Young Man', 'A navy suit belonging to the Young Man']) {
    const registry = [{ id: 'suit', description, initialState: { exists: true, location: 'Worn by the Young Man', ownerId: 'max', visibility: 'visible' } }];
    const roles = [{ propId: 'suit', kind: 'worn-object', origin: 'already-present-at-film-start' }];
    const prepared = normalizeDirectorStoryWorld(geometry, story, task, { causalProps: registry, causalRoles: roles });
    assert.deepEqual(prepared.props, registry);
    const issues = directorExactStoryDirectionIssues({}, { ...story, continuity: { ...story.continuity, groups: [prepared] } });
    assert.ok(!issues.some(issue => issue.criterion === 'cast_prop_separation'), description);
  }
  assert.deepEqual(story, before);
});

for (const description of ['The Young Man standing on the floor', 'A man standing on the floor', 'A suit worn by the Young Man; the man stands next to it.']) {
  test('compound-name ownership exemption cannot hide actual living cast: ' + description, () => {
    const { story } = fixture();
    story.characters[0] = { ...story.characters[0], name: 'Young Man', appearance: 'A young man with brown hair.', imagePrompt: 'A young man in a navy suit.' };
    const [task] = directorStoryWorldTasks(story), geometry = world(); delete geometry.props;
    const registry = [{ id: 'duplicate', description, initialState: { exists: true, location: 'On the floor', ownerId: '', visibility: 'visible' } }];
    assert.throws(() => normalizeDirectorStoryWorld(geometry, story, task, { causalProps: registry,
      causalRoles: [{ propId: 'duplicate', kind: 'movable-object', origin: 'already-present-at-film-start' }] }), /Keep living cast out/);
    const issues = directorExactStoryDirectionIssues({}, { ...story, continuity: { ...story.continuity, groups: [{ ...story.continuity.groups[0], props: registry }] } });
    assert.ok(issues.some(issue => issue.criterion === 'cast_prop_separation'));
  });
}

test('geometry-only writing preserves the complete independently extracted hidden prop registry and cannot replace it with background', () => {
  const { project, story } = fixture(), [task] = directorStoryWorldTasks(story);
  const registry = world().props.map(({ initialState: { heldBy, ...state }, ...prop }) => ({ ...prop, initialState: { ...state, ownerId: heldBy } }));
  const roles = registry.map(prop => ({ propId: prop.id, kind: 'movable-object', origin: 'already-present-at-film-start' }));
  const options = { causalProps: registry, causalRoles: roles }, before = structuredClone({ story, registry, roles });
  const schema = directorStoryWorldSchema(story, task, options), geometry = world(); delete geometry.props;
  assert.equal(schema.properties.props, undefined); assert.deepEqual(schema.required, ['landmarks', 'axisFromId', 'axisToId', 'cameraSide']);
  assert.deepEqual(schema.properties.landmarks.items.properties.propId.enum, ['']);
  validateLocalAiOutput(geometry, schema);
  const messages = directorStoryWorldMessages(project, story, task, undefined, options), request = JSON.parse(messages[1].content);
  assert.equal(request.story.propCandidates, undefined);
  assert.deepEqual(request.story.causalPropRegistry, registry.map(({ id, description }) => ({ id, description, kind: 'movable-object' })));
  assert.equal(request.initialPropStateInstruction, undefined);
  assert.ok(request.story.causalPropRegistry.every(prop => !Object.hasOwn(prop, 'initialState')));
  assert.equal(request.story.script, undefined); assert.equal(request.story.bible, undefined);
  assert.deepEqual(request.story.events, story.beats.map(({ groupId, ...event }) => event));
  assert.match(messages[0].content, /no props/);
  assert.match(messages[0].content, /permanent landmark label, description or position must not freeze a movable or worn prop snapshot/);
  assert.match(request.story.causalPropInstruction, /preserved physical states are managed separately/);
  const prepared = normalizeDirectorStoryWorld(geometry, story, task, options);
  assert.deepEqual(prepared.props, registry);
  assert.match(prepared.layout, /Shelf|Doorway/);
  const overwritten = { ...geometry, props: [{ id: 'wall', description: 'Background wall.' }] };
  assert.throws(() => normalizeDirectorStoryWorld(overwritten, story, task, options), /only the complete location world fields/);
  const wrongLink = structuredClone(geometry); wrongLink.landmarks[0].propId = 'ball';
  assert.throws(() => normalizeDirectorStoryWorld(wrongLink, story, task, options), /movable and worn objects out of fixed landmarks/);
  assert.deepEqual({ story, registry, roles }, before);
});

for (const [id, kind, description, action] of [
  ['vase', 'movable-object', 'A small gold vase.', 'Max nudges the vase from the shelf onto the floor.'],
  ['scarf', 'worn-object', 'A plain green scarf.', 'The scarf is placed around Max after it is lifted from the shelf.'],
]) test('an initially unheld ' + kind + ' cannot become a fixed landmark by reusing its ID with an empty propId', () => {
  const { story } = fixture(), [task] = directorStoryWorldTasks(story);
  story.script = action;
  const registry = [{ id, description, initialState: { exists: true, location: 'On the fixed shelf', ownerId: '', visibility: 'visible' } }];
  const roles = [{ propId: id, kind, origin: 'already-present-at-film-start' }];
  const options = { causalProps: registry, causalRoles: roles }, geometry = world(); delete geometry.props;
  // Deceptively fixed prose cannot override the application's typed object identity.
  geometry.landmarks[0] = { ...geometry.landmarks[0], id, label: 'Fixed anchor', description: 'An immovable environmental structure.' };
  geometry.axisFromId = id;
  validateLocalAiOutput(geometry, directorStoryWorldSchema(story, task, options));
  const before = structuredClone({ story, registry, roles, geometry });
  assert.throws(() => normalizeDirectorStoryWorld(geometry, story, task, options), error =>
    error.message.includes('Landmark "' + id + '" reuses registered ' + kind + ' prop identity')
      && error.message.includes('empty propId does not make it fixed'));
  assert.deepEqual({ story, registry, roles, geometry }, before);
});

test('a distinct fixed support remains a valid landmark while its movable object and complete authored action stay in the causal ledger', () => {
  const { story } = fixture(), [task] = directorStoryWorldTasks(story);
  story.script = 'Max nudges the vase from the shelf onto the floor.';
  const registry = [{ id: 'vase', description: 'A small gold vase.', initialState: { exists: true, location: 'On the fixed shelf', ownerId: '', visibility: 'visible' } }];
  const roles = [{ propId: 'vase', kind: 'movable-object', origin: 'already-present-at-film-start' }];
  const geometry = world(); delete geometry.props;
  const before = structuredClone({ story, registry, roles, geometry });
  const prepared = normalizeDirectorStoryWorld(geometry, story, task, { causalProps: registry, causalRoles: roles });
  assert.match(prepared.layout, /^Shelf: On the left wall/);
  assert.deepEqual(prepared.props, registry);
  assert.deepEqual({ story, registry, roles, geometry }, before);
});

test('a fixed landmark may reuse an articulated fixture ID only with its exact explicit prop link', () => {
  const { story } = fixture(), [task] = directorStoryWorldTasks(story);
  const registry = [{ id: 'hatch', description: 'A fixed wooden hatch.', initialState: { exists: true, location: 'In the left wall', ownerId: '', visibility: 'visible' } }];
  const roles = [{ propId: 'hatch', kind: 'articulated-fixture', origin: 'already-present-at-film-start' }];
  const options = { causalProps: registry, causalRoles: roles }, geometry = world(); delete geometry.props;
  geometry.landmarks[0] = { id: 'hatch', label: 'Wall hatch', kind: 'fixed-fixture', attachedTo: 'environment', propId: 'hatch', position: 'In the left wall', description: 'A fixed wooden hatch frame.' };
  geometry.axisFromId = 'hatch';
  const before = structuredClone({ story, registry, roles, geometry });
  validateLocalAiOutput(geometry, directorStoryWorldSchema(story, task, options));
  const prepared = normalizeDirectorStoryWorld(geometry, story, task, options);
  assert.deepEqual(prepared.props, registry); assert.match(prepared.axis, /Wall hatch to Doorway/);
  const unlinked = structuredClone(geometry); unlinked.landmarks[0].propId = '';
  assert.throws(() => normalizeDirectorStoryWorld(unlinked, story, task, options), /articulated fixture identity without linking the SAME fixture propId/);
  assert.deepEqual({ story, registry, roles, geometry }, before);
});

test('geometry projection keeps every approved prop identity, appearance and role plus complete event facts while state authority stays outside the geometry writer', () => {
  const { project, story } = fixture(), [task] = directorStoryWorldTasks(story);
  story.locations[0].description = 'An empty room with a fixed shelf, doorway and storage hatch.';
  const registry = world().props.map(({ initialState: { heldBy, ...state }, ...prop }) => ({ ...prop, initialState: { ...state, ownerId: heldBy } }));
  registry.push({ id: 'cowl', description: 'A green knitted cowl.',
    initialState: { exists: true, location: 'Worn around the dog neck', ownerId: 'max', visibility: 'visible' } },
  { id: 'hatch', description: 'A wooden storage hatch.',
    initialState: { exists: true, location: 'Built into the right wall, closed', ownerId: '', visibility: 'visible' } });
  const roles = registry.map(prop => ({ propId: prop.id, kind: prop.id === 'cowl' ? 'worn-object' : prop.id === 'hatch' ? 'articulated-fixture' : 'movable-object',
    origin: 'already-present-at-film-start' }));
  const options = { causalProps: registry, causalRoles: roles }, before = structuredClone({ project, story, registry, roles });
  const messages = directorStoryWorldMessages(project, story, task, undefined, options), request = JSON.parse(messages[1].content);
  assert.deepEqual(request.story.causalPropRegistry, registry.map(({ id, description }) => ({ id, description, kind: roles.find(role => role.propId === id).kind })));
  assert.deepEqual(request.story.events, story.beats.map(({ groupId, ...event }) => event));
  assert.equal(request.story.endingPrompt, story.endingPrompt);
  assert.equal(request.story.objective, story.continuity.objective);
  assert.deepEqual(request.story.location, (({ id, name, description }) => ({ id, name, description }))(story.locations[0]));
  assert.equal(request.authority.references[0].observed.description, project.referenceAnalysis[0].description);
  assert.equal(JSON.stringify(request).includes('initialState'), false);
  assert.equal(JSON.stringify(request).includes('Worn around the dog neck'), false);
  assert.equal(JSON.stringify(request).includes('Built into the right wall, closed'), false);
  assert.equal(request.initialPropStateInstruction, undefined);
  const geometry = world(); delete geometry.props;
  const normalized = normalizeDirectorStoryWorld(geometry, story, task, options);
  assert.deepEqual(normalized.props, registry, 'The original complete mutable film-start ledger is preserved exactly by the application.');
  assert.deepEqual(directorStoryWorldSchema(story, task, options).properties.landmarks.items.properties.propId.enum, ['', 'hatch']);
  assert.deepEqual({ project, story, registry, roles }, before);
});

test('Native23 complete lamp action and contradictory supported-base result remain visible to focused narrative QA while world QA sees the permanent placement snapshot', () => {
  // Durable final-draft Native23 facts. This verifies lossless projection and
  // reviewer instructions, not a lexical or mocked semantic passing verdict.
  const project = { idea: 'Preserve the young man moving the lamp.', script: '', style: '', references: [], referenceAnalysis: [] };
  const actor = { id: 'man', name: 'The Young Man', appearance: 'A young man in a dark blue suit.', imagePrompt: 'One young man.', referenceIds: [] };
  const facts = [
    ['beat_1', 'He steps toward the draped table, focusing his attention on the heavy gold lamp.', 'The lamp presence demands action.', 'He is positioned beside the table, ready to lift the lamp.'],
    ['beat_2', 'He lifts the lamp with both hands, straining slightly under its weight.', 'The lamp heaviness requires physical effort.', 'The lamp is raised above his head, its base still resting on the table.'],
    ['beat_3', 'He carries the lamp toward the mantel, navigating the room with deliberate steps.', 'The lamp placement requires movement across the space.', 'He is halfway to the mantel, the lamp steady in his arms.'],
    ['beat_4', 'He sets the lamp down on the mantel with careful precision, avoiding contact with the vase.', 'The mantel uneven surface requires careful placement.', 'The lamp is on the mantel, and the vase remains upright and undisturbed.'],
    ['beat_5', 'He gently turns the lamp shade, ensuring it is secure.', 'The lamp position requires final adjustments.', 'The lamp stands upright on the mantel, its shade slightly turned.'],
  ];
  const story = { mode: 'references', title: 'The Lamp Journey', synopsis: 'Move the lamp carefully.', bible: 'Keep one young man and one room.',
    script: 'He steps toward the table, lifts the lamp with both hands, and carries it across the room. He places it on the mantel with steady hands, avoiding contact with the vase. He adjusts the lamp shade, ensuring stability.',
    endingPrompt: 'The lamp stands upright on the mantel, its shade slightly turned, while the vase rests nearby, stable and unbroken.',
    characters: [actor], locations: [{ id: 'room', name: 'Opulent Room', description: 'One room with a draped table and mantel.', imagePrompt: 'One empty room.', referenceIds: [] }],
    beats: facts.map(([id, description, cause, result]) => ({ id, description, cause, result, characterIds: ['man'], locationId: 'room', groupId: 'world' })),
    continuity: { objective: 'Move the lamp from the table to the mantel.', groups: [{ id: 'world', locationId: 'room',
      layout: 'Draped table with gold lamp: center-left. Gold lamp resting on its surface. Mantel: center-right.',
      axis: 'Table to mantel.', cameraSide: 'Far side of table-to-mantel axis.', props: [
        { id: 'gold_lamp', description: 'A heavy gold lamp.', initialState: { exists: true, location: 'On the draped table', ownerId: '', visibility: 'visible' } },
        { id: 'vase', description: 'A ceramic vase.', initialState: { exists: true, location: 'On the mantel', ownerId: '', visibility: 'visible' } },
      ] }] } };
  const before = structuredClone({ project, story }), scopes = directorStoryDirectionScopes(project, story, { contextTokens: 8192, partition: true });
  const narrative = scopes.find(scope => scope.kind === 'story-narrative'), world = scopes.find(scope => scope.kind === 'world-geometry');
  assert.deepEqual(narrative.payload.story.beats, story.beats);
  assert.equal(narrative.payload.story.beats[1].result, facts[1][3]);
  assert.equal(narrative.payload.story.script, story.script);
  assert.deepEqual(world.payload.story.beats, story.beats);
  assert.deepEqual(world.payload.story.group, story.continuity.groups[0]);
  const narrativeMessages = directorStoryDirectionMessages(project, story, undefined, narrative);
  assert.match(narrativeMessages[0].content, /Compare EVERY beat.description with its beat.result as one physically achievable state AFTER that action/);
  assert.match(narrativeMessages[0].content, /cannot simultaneously have its base still resting on that original support/);
  assert.match(narrativeMessages[0].content, /genuine tilt or shade adjustment may leave the base supported/);
  assert.match(narrativeMessages[0].content, /next beat action and cause must start from the actual previous result/);
  assert.match(narrativeMessages[0].content, /never omit an inconvenient result or invent an unseen transfer/);
  assert.match(narrative.instruction, /every beat.description and beat.result as one achievable physical endpoint/);
  assert.match(narrative.instruction, /never skip an incompatible result/);
  assert.match(world.instruction, /Compare permanent landmark prose in group.layout/);
  assert.match(world.instruction, /reject a portable\/worn object snapshot fixed into a landmark label, description or position/);
  assert.match(directorStoryDirectionMessages(project, story, undefined, world)[0].content, /Initial object placement belongs in the prop ledger/);
  assert.ok(scopes.every(scope => scope.estimatedInputTokens <= scope.inputTokenBudget));
  assert.deepEqual({ project, story }, before);
});

test('five distinct causal objects survive world application and final short-story normalization without merging or truncation', () => {
  const actor = { id: 'adult', name: 'Adult', appearance: 'An adult in a plain gray shirt.', imagePrompt: 'One adult.', referenceIds: [] };
  const description = 'The adult puts the cup, ball, book and coin into the bag.';
  const story = { mode: 'idea', title: 'Packing', synopsis: description, bible: 'Keep the same five objects.', script: description,
    endingPrompt: 'The adult stands holding the bag containing the cup, ball, book and coin.',
    characters: [actor], locations: [{ id: 'room', name: 'Room', description: 'An empty room with a shelf and doorway.', imagePrompt: 'An empty room.', referenceIds: [] }],
    beats: [{ id: 'pack', title: 'Pack', description, cause: 'The four objects rest beside an open bag.', result: 'The bag contains all four objects.',
      weight: 1, characterIds: ['adult'], locationId: 'room', referenceIds: [] }], continuity: { objective: 'Pack all four objects into the bag.', groups: [] } };
  const project = { targetSeconds: 60, language: 'English', references: [] }, [task] = directorStoryWorldTasks(story);
  const registry = ['cup', 'ball', 'book', 'coin', 'bag'].map(id => ({ id, description: 'One plain ' + id,
    initialState: { exists: true, location: 'Beside the shelf on the floor', ownerId: '', visibility: 'visible' } }));
  const roles = registry.map(prop => ({ propId: prop.id, kind: 'movable-object', origin: 'already-present-at-film-start' }));
  const geometry = world(); delete geometry.props;
  const normalizedWorld = normalizeDirectorStoryWorld(geometry, story, task, { causalProps: registry, causalRoles: roles });
  const prepared = directorApplyStoryWorlds(story, [normalizedWorld]);
  const result = normalizeDirectorStoryDraft(prepared, project, { output: true, mode: 'idea' });
  assert.equal(directorStoryDraftSchema([], 60, 'idea').properties.continuity.properties.groups.items.properties.props.maxItems, 4,
    'The initial general writer remains compact; focused extraction owns the complete registry.');
  assert.deepEqual(result.continuity.groups[0].props, registry);
  assert.equal(result.continuity.groups[0].props.length, 5);
  assert.equal(result.script, description); assert.equal(result.endingPrompt, story.endingPrompt);
  assert.deepEqual(story.continuity.groups, []);
});

test('focused worlds replace native-style portrait axes and per-event groups without rewriting the story or losing hidden causal props', () => {
  const { project, story } = fixture(), before = structuredClone(story);
  const [task] = directorStoryWorldTasks(story);
  assert.deepEqual(directorStoryWorldTasks(story), [task]); assert.equal(task.locationId,'room'); assert.match(task.groupId,/^world_[a-f0-9]{16}$/);
  const schema = directorStoryWorldSchema(story,task), value = world();
  validateLocalAiOutput(value,schema);
  assert.equal(schema.properties.landmarks.minItems,2); assert.equal(schema.properties.landmarks.maxItems,3);
  assert.equal(schema.properties.layout,undefined); assert.equal(schema.properties.axis,undefined); assert.equal(schema.properties.actors,undefined);
  const messages = directorStoryWorldMessages(project,story,task,'Register ball initially hidden.');
  const request = JSON.parse(messages[1].content);
  assert.equal(request.story.script,story.script); assert.equal(request.story.bible,story.bible);
  assert.deepEqual(request.story.events.map(beat=>beat.id),['open','push']); assert.deepEqual(request.story.propCandidates.map(prop=>prop.id),['box']);
  assert.deepEqual(request.authority.references[0].observed.uncertainties,project.referenceAnalysis[0].uncertainties);
  assert.doesNotMatch(messages[1].content,/private-hash|private-source/); assert.equal(request.correction,'Register ball initially hidden.');
  const normalized = normalizeDirectorStoryWorld(value,story,task);
  assert.equal(normalized.id,task.groupId); assert.match(normalized.axis,/Shelf to Doorway/); assert.match(normalized.cameraSide,/near side of shelf-to-doorway axis/);
  assert.deepEqual(normalized.props[1],{id:'ball',description:'A small yellow rubber ball',initialState:{exists:true,location:'inside the closed box',ownerId:'',visibility:'hidden'}});
  const prepared = directorApplyStoryWorlds(story,[normalized]);
  assert.equal(prepared.continuity.groups.length,1); assert.ok(prepared.beats.every(beat=>beat.groupId===task.groupId));
  for (const key of ['title','synopsis','script','bible','endingPrompt','characters','locations']) assert.deepEqual(prepared[key],story[key]);
  assert.equal(prepared.directionReview,undefined); assert.notEqual(prepared.fingerprint,story.fingerprint); assert.deepEqual(story,before);
  assert.deepEqual(directorExactStoryDirectionIssues(project,{...prepared,locations:[{...prepared.locations[0],imagePrompt:'An empty room with a shelf and doorway.'}]}),[]);
});

test('typed world validation rejects fake axes, actor snapshots, duplicated living props and invalid initial states', () => {
  const { story } = fixture(), [task] = directorStoryWorldTasks(story), schema = directorStoryWorldSchema(story,task);
  const changed = apply => { const value = world(); apply(value); return value; };
  for (const value of [
    changed(value=>value.axisFromId='Vertical'), changed(value=>value.axisToId=value.axisFromId),
    changed(value=>value.landmarks[0].id=value.landmarks[1].id), changed(value=>value.landmarks[0].label='Close-up portrait'),
    changed(value=>value.landmarks[0].description='The dog stands beside a shelf.'),
    changed(value=>value.landmarks[0].position='Behind Max'),
    changed(value=>value.props.push({id:'dog',description:'A golden-brown dog',initialState:{exists:true,location:'on floor',heldBy:'',visibility:'visible'}})),
    changed(value=>value.props[0].initialState.heldBy='unknown'),
    changed(value=>value.props[1].initialState={exists:false,location:'not yet created',heldBy:'max',visibility:'visible'}),
  ]) assert.throws(()=>normalizeDirectorStoryWorld(value,story,task),error=>error.retryableOutput===true);
  const noGeometry = changed(value=>{value.landmarks=[];value.axisFromId='Vertical';});
  assert.throws(()=>validateLocalAiOutput(noGeometry,schema));
  assert.throws(()=>normalizeDirectorStoryWorld(world(),story,{...task,groupId:'ai-owned'}),/application-assigned/);
});

test('world retry errors identify the exact landmark, offending field, matched framing or living cast and complete phrase', () => {
  const { story } = fixture(), [task] = directorStoryWorldTasks(story);
  for (const [field, phrase, trigger, actor] of [
    ['label', 'Close-up portrait', 'Close-up', false],
    ['position', 'Above the camera', 'camera', false],
    ['description', 'A fixed shelf composed as a close-up shot.', 'close-up', false],
    ['label', "Max's Position", 'Max', true],
    ['position', 'Behind Max', 'Max', true],
    ['description', 'The dog stands beside a fixed wooden shelf.', 'dog', true],
  ]) {
    const value = world(); value.landmarks[0][field] = phrase;
    const before = structuredClone(value), landmark = value.landmarks[0];
    assert.throws(() => normalizeDirectorStoryWorld(value, story, task), error => {
      assert.equal(error.retryableOutput, true); assert.equal(error.statusCode, 422);
      assert.ok(error.message.includes('Landmark ' + JSON.stringify(landmark.id) + ' (' + JSON.stringify(landmark.label) + ') ' + field));
      assert.ok(error.message.includes(JSON.stringify(phrase))); assert.ok(error.message.includes(JSON.stringify(trigger)));
      if (actor) assert.match(error.message, /living cast "max" \("Max"\)/);
      else assert.match(error.message, /contains framing text/);
      assert.match(error.message, /fixed inanimate landmarks/);
      return true;
    });
    assert.deepEqual(value, before);
  }
});

test('world exclusion scope carries only cast IDs, names and living kinds while preserving full observed authorities', () => {
  const { project, story } = fixture(), [task] = directorStoryWorldTasks(story);
  story.characters[0].appearance = 'Golden-brown fur, dark eyes';
  story.characters[0].imagePrompt = 'A close-up portrait of a golden dog peeking from a knitted cowl under an intimate spotlight.';
  story.characters.push({ id: 'owner', name: 'The Owner', appearance: 'Unknown, but holding a bag',
    imagePrompt: 'A person posing for a portrait while holding a bag.', referenceIds: [] });
  const before = structuredClone({ project, story });
  const messages = directorStoryWorldMessages(project, story, task), request = JSON.parse(messages[1].content);
  assert.deepEqual(request.story.castExclusions, [
    { id: 'max', name: 'Max', subjectKinds: ['dog'] },
    { id: 'owner', name: 'The Owner', subjectKinds: ['owner', 'person', 'human'] },
  ]);
  assert.ok(request.story.castExclusions.every(actor => !('imagePrompt' in actor)));
  assert.equal(request.authority.references[0].observed.description, project.referenceAnalysis[0].description);
  assert.deepEqual(request.authority.references[0].observed.subjects, project.referenceAnalysis[0].subjects);
  assert.deepEqual(request.authority.references[0].observed.uncertainties, project.referenceAnalysis[0].uncertainties);
  assert.equal(request.story.script, story.script); assert.equal(request.story.bible, story.bible);
  assert.match(request.castExclusionInstruction, /negative constraints, not a portrait, pose or actor staging request/);
  assert.match(request.castExclusionInstruction, /unknown surroundings allows a simple invented EMPTY set/);
  assert.ok(!messages[1].content.includes(story.characters[0].imagePrompt));
  assert.ok(!messages[1].content.includes(story.characters[1].imagePrompt));
  assert.deepEqual({ project, story }, before);
});

test('native dog-06 primary cast metadata rejects possessive actor landmarks and living prop copies', () => {
  const { story } = fixture();
  story.characters = [
    { id: 'dog1', name: 'The Dog', appearance: 'Golden-brown fur, dark eyes', imagePrompt: 'A golden-brown dog nestled in a knitted cowl.', referenceIds: [] },
    { id: 'owner1', name: 'The Owner', appearance: 'Unknown, but holding a bag', imagePrompt: 'A person holding a bag.', referenceIds: [] },
  ];
  story.beats = story.beats.map(beat => ({ ...beat, characterIds: ['dog1', 'owner1'] }));
  const [task] = directorStoryWorldTasks(story), before = structuredClone(story);
  for (const landmark of [
    { id: 'dog-position', label: "Dog's Position", kind: 'fixed-fixture', attachedTo:'environment',propId:'',position: 'Inside cowl', description: 'Golden-brown dog nestled inside the cowl.' },
    { id: 'owner-position', label: "Owner's Position", kind: 'structure', attachedTo:'environment',propId:'',position: 'At the entrance', description: 'A fixed space at the doorway.' },
    { id: 'dog-position', label: "Dog's Position", kind: 'fixed-fixture', attachedTo:'environment',propId:'',position: 'Inside cowl', description: 'A fixed part of the physical set.' },
  ]) {
    const value = world(); value.landmarks[0] = landmark;
    value.axisFromId = landmark.id;
    assert.throws(() => normalizeDirectorStoryWorld(value, story, task), error => error.retryableOutput === true && /inanimate landmarks/.test(error.message));
  }
  for (const description of ['Golden-brown dog with dark eyes', 'Owner holding a bag']) {
    const value = world(); value.props.push({ id: 'cast-copy', description,
      initialState: { exists: true, location: 'inside the room', heldBy: '', visibility: 'visible' } });
    assert.throws(() => normalizeDirectorStoryWorld(value, story, task), error => error.retryableOutput === true && /living cast/.test(error.message));
  }
  assert.throws(() => normalizeDirectorStoryLocationPrompt({ imagePrompt: 'An entrance behind a golden-brown dog inside a knitted cowl.' }, story, 'room'), error => error.retryableOutput === true);
  const value = world(); value.landmarks[0].description = "The dog's empty bed beside the fixed shelf.";
  assert.doesNotThrow(() => normalizeDirectorStoryWorld(value, story, task));
  assert.deepEqual(story, before);
});

test('world writers retain complete phrases beyond old tiny decoder caps and reject raw oversized fields without truncation', () => {
  const { project, story } = fixture(), [task] = directorStoryWorldTasks(story), schema = directorStoryWorldSchema(story, task);
  const fields = schema.properties.landmarks.items.properties;
  assert.equal(fields.id.maxLength, 24); assert.equal(fields.label.maxLength, 120);
  assert.equal(fields.position.maxLength, 180); assert.equal(fields.description.maxLength, 240);
  const value = world();
  Object.assign(value.landmarks[0], {
    label: 'Fixed shelf at the entrance wall',
    position: 'Along the left wall beside the open entrance doorway',
    description: 'A low wooden shelf with a knitted covering and a clear floor beneath.',
  });
  const before = structuredClone(value);
  validateLocalAiOutput(value, schema);
  const normalized = normalizeDirectorStoryWorld(value, story, task);
  assert.ok(normalized.layout.includes(value.landmarks[0].label));
  assert.ok(normalized.layout.includes(value.landmarks[0].position));
  assert.ok(normalized.layout.includes(value.landmarks[0].description));
  assert.deepEqual(value, before);
  const request = JSON.parse(directorStoryWorldMessages(project, story, task)[1].content);
  assert.match(request.landmarkProseInstruction, /eight words/); assert.match(request.landmarkProseInstruction, /complete English phrase/);
  assert.match(request.landmarkProseInstruction, /never pad.*stop inside a word/);
  assert.equal(request.story.castExclusions[0].imagePrompt, undefined);
  assert.equal(request.story.castExclusions[0].appearance, undefined);
  assert.deepEqual(request.story.castExclusions[0].subjectKinds, ['dog']);
  for (const [field, limit] of [['label', 120], ['position', 180], ['description', 240]]) {
    const oversized = world(); oversized.landmarks[0][field] = 'x'.repeat(limit + 1);
    const raw = structuredClone(oversized);
    assert.throws(() => normalizeDirectorStoryWorld(oversized, story, task), error => error.retryableOutput === true && error.message.includes('complete English phrase'));
    assert.deepEqual(oversized, raw);
  }
  const oversizedPrompt = { imagePrompt: 'A fixed empty physical set. '.repeat(30) }, rawPrompt = structuredClone(oversizedPrompt);
  assert.throws(() => normalizeDirectorStoryLocationPrompt(oversizedPrompt, story, 'room'), error => error.retryableOutput === true && /complete English phrase/.test(error.message));
  assert.deepEqual(oversizedPrompt, rawPrompt);
});

test('per-location worlds reuse a shared prop appearance, preserve authored scripts, and reject missing or wrong app-owned worlds', () => {
  const { project, story } = fixture();
  story.locations.push({id:'porch',name:'Porch',description:'An empty porch.',imagePrompt:'An empty porch.',referenceIds:[]});
  story.beats.push({id:'arrive',description:'Max reaches the porch carrying the ball.',cause:'The ball is out of the box.',result:'The ball rests on the porch.',characterIds:['max'],locationId:'porch',groupId:'old-porch'});
  const tasks = directorStoryWorldTasks(story), room = normalizeDirectorStoryWorld(world(),story,tasks[0]), other = world();
  other.props = [{...world().props[1],initialState:{exists:true,location:'carried from the room',heldBy:'max',visibility:'offscreen'}}];
  const request = JSON.parse(directorStoryWorldMessages(project,story,tasks[1],undefined,{worlds:[room]})[1].content);
  assert.equal(request.story.previouslyBuiltProps.find(prop=>prop.id==='ball').description,room.props[1].description);
  const porch = normalizeDirectorStoryWorld(other,story,tasks[1]);
  const prepared = directorApplyStoryWorlds(story,[porch,room]);
  assert.equal(prepared.beats[2].groupId,tasks[1].groupId); assert.equal(prepared.continuity.groups.length,2);
  assert.throws(()=>directorApplyStoryWorlds(story,[room]),/exactly one/);
  assert.throws(()=>directorApplyStoryWorlds(story,[room,{...porch,locationId:'room'}]),/exactly one/);
  assert.throws(()=>directorApplyStoryWorlds(story,[room,{...porch,props:[{...porch.props[0],description:'A blue metal ball'}]}]),/appearance/);
  const authored = {...story,mode:'script'};
  assert.deepEqual(directorStoryWorldTasks(authored),[]); assert.deepEqual(directorApplyStoryWorlds(authored,[]),authored);
});

test('empty-location field repair uses only the prepared set and excludes actor-filled source, hidden objects and full narrative', () => {
  const { project, story } = fixture(), [task] = directorStoryWorldTasks(story);
  const prepared = directorApplyStoryWorlds(story,[normalizeDirectorStoryWorld(world(),story,task)]);
  const messages = directorStoryLocationPromptMessages(project,prepared,'room','Remove the living dog.');
  const request = JSON.parse(messages[1].content);
  assert.equal(request.location.id,'room'); assert.equal(request.location.imagePrompt,undefined);
  assert.equal(request.script,undefined); assert.equal(request.story,undefined); assert.equal(request.endingPrompt,undefined);
  assert.deepEqual(request.world.visibleProps.map(prop=>prop.id),['box']);
  assert.deepEqual(request.castExclusions,[{id:'max',name:'Max'}]); assert.equal(request.correction,'Remove the living dog.');
  assert.doesNotMatch(messages[1].content,/golden-brown dog|ball|old-fingerprint|old-model/);
  const valid = {imagePrompt:"An empty room with a low shelf at the left wall, an open doorway at the right wall and a red wooden box on the floor beside the shelf. A dog bed sits nearby; no dog or Max is visible."};
  validateLocalAiOutput(valid,directorStoryLocationPromptSchema());
  assert.deepEqual(normalizeDirectorStoryLocationPrompt(valid,prepared,'room'),{locationId:'room',...valid});
  for (const imagePrompt of ['A golden-brown dog beside a shelf.','A doorway behind Max.','The room includes Max standing on the floor.','비어 있는 방입니다.','An empty room. '.repeat(50)]) {
    assert.throws(()=>normalizeDirectorStoryLocationPrompt({imagePrompt},prepared,'room'),error=>error.retryableOutput===true);
  }
  assert.throws(()=>normalizeDirectorStoryLocationPrompt({...valid,script:'unexpected'},prepared,'room'),/only the complete/);
});

function ownedWardrobeFixture() {
  const { project, story } = fixture();
  story.characters = [{ id: 'char1', name: 'The young man', appearance: 'A young man wearing a dark navy three-piece suit.',
    imagePrompt: 'One young man wearing a dark navy jacket, tan waistcoat and white shirt.', referenceIds: [] }];
  story.continuity = { objective: 'Fasten the loose top button of his jacket.', groups: [{ id: 'room-group', locationId: 'room',
    layout: 'Table at the right wall; curtain rail at the left wall.', axis: 'Table to fixed curtain rail.', cameraSide: 'Near side of table-to-rail axis.', props: [
      { id: 'prop1', description: 'Loose top button of dark navy jacket', initialState: { exists: true, location: 'on jacket', ownerId: 'char1', visibility: 'visible' } },
      { id: 'table', description: 'White cloth table with flower arrangement', initialState: { exists: true, location: 'at the right wall', ownerId: '', visibility: 'visible' } },
    ] }] };
  const value = world();
  value.landmarks[0] = { id: 'table', label: 'White cloth table with flower arrangement', kind: 'fixed-fixture', attachedTo: 'environment', propId: 'table',
    position: 'At the right wall', description: 'A stationary round table with white cloth.' };
  value.props = story.continuity.groups[0].props.map(prop=>({...prop,initialState:{exists:prop.initialState.exists,location:prop.initialState.location,heldBy:prop.initialState.ownerId,visibility:prop.initialState.visibility}}));
  value.axisFromId = 'table';
  return { project, story, value, task: directorStoryWorldTasks(story)[0] };
}

test('native man-12 actor-owned jacket cannot become a geometry anchor through mislabeled furniture, a new ID or omitted prop link', () => {
  const { project, story, value, task } = ownedWardrobeFixture(), schema = directorStoryWorldSchema(story, task);
  const before = structuredClone({ project, story, value });
  assert.deepEqual(schema.properties.landmarks.items.properties.kind.enum, ['structure', 'fixed-fixture', 'terrain']);
  assert.deepEqual(schema.properties.landmarks.items.properties.attachedTo.enum, ['environment']);
  const bad = { id: 'landmark1', label: 'Dark navy jacket with loose top button', kind: 'fixed-fixture', attachedTo: 'environment', propId: '',
    position: 'Center-left', description: 'Jacket with top button loose, fabric brushed by fingers' };
  for (const edits of [
    { attachedTo: 'char1', propId: 'prop1' }, { propId: 'prop1' }, {}, { id: 'prop1', label: 'Unspecified object', description: 'An unspecified feature.' },
  ]) {
    const candidate = structuredClone(value); candidate.landmarks[0] = { ...bad, ...edits }; candidate.axisFromId = candidate.landmarks[0].id;
    if (candidate.landmarks[0].attachedTo === 'environment') validateLocalAiOutput(candidate, schema);
    else assert.throws(() => validateLocalAiOutput(candidate, schema));
    assert.throws(() => normalizeDirectorStoryWorld(candidate, story, task), error => {
      assert.equal(error.retryableOutput, true); assert.equal(error.statusCode, 422);
      assert.match(error.message, /actor|owned/); assert.match(error.message, /char1/);
      return true;
    });
  }
  const oldKind = structuredClone(value); oldKind.landmarks[0].kind = 'furniture';
  assert.throws(() => validateLocalAiOutput(oldKind, schema));
  assert.throws(() => normalizeDirectorStoryWorld(oldKind, story, task), /structure, fixed-fixture or terrain/);
  const unknown = structuredClone(value); unknown.landmarks[0].propId = 'unregistered-prop';
  assert.throws(() => normalizeDirectorStoryWorld(unknown, story, task), /exact known propId/);
  const valid = normalizeDirectorStoryWorld(value, story, task);
  assert.match(valid.layout, /White cloth table/); assert.match(valid.axis, /White cloth table.*Doorway/);
  assert.deepEqual(valid.props, story.continuity.groups[0].props, 'Physical heldBy maps to the unchanged internal ownerId ledger; cloth-covered furniture remains valid geometry.');
  assert.deepEqual({ project, story, value }, before);
});

test('typed actor attachment and prop ownership reject portable objects independently of clothing keywords while fixed walls and tables remain valid', () => {
  const { story, value, task } = ownedWardrobeFixture();
  value.props.push({ id: 'device', description: 'An unusual rounded torque device.', initialState: { exists: true, location: 'in right hand', heldBy: 'char1', visibility: 'visible' } });
  const candidate = structuredClone(value);
  candidate.landmarks[1] = { id: 'device-anchor', label: 'Rounded torque device', kind: 'fixed-fixture', attachedTo: 'environment', propId: 'device',
    position: 'On the right', description: 'A rounded object held at chest height.' };
  candidate.axisToId = 'device-anchor';
  assert.throws(() => normalizeDirectorStoryWorld(candidate, story, task), /owned prop "device".*char1/);
  candidate.landmarks[1].propId = ''; candidate.landmarks[1].attachedTo = 'char1';
  assert.throws(() => normalizeDirectorStoryWorld(candidate, story, task), /attaches to actor "char1"/);
  value.landmarks[1] = { id: 'wall', label: 'Paneled wall with a coat hook', kind: 'structure', attachedTo: 'environment', propId: '',
    position: 'At the left of the table', description: 'A fixed cream paneled wall with an empty hook.' }; value.axisToId = 'wall';
  assert.doesNotThrow(() => normalizeDirectorStoryWorld(value, story, task));
});

test('empty-set writer receives actor-owned props only as complete exclusions and rejects native wardrobe duplication without banning tablecloth or coat hooks', () => {
  const { project, story } = ownedWardrobeFixture(), before = structuredClone(story);
  const messages = directorStoryLocationPromptMessages(project, story, 'room'), request = JSON.parse(messages[1].content);
  assert.deepEqual(request.world.visibleProps.map(prop => prop.id), ['table']);
  assert.deepEqual(request.world.ownedProps, [story.continuity.groups[0].props[0]]);
  assert.match(request.world.ownedPropInstruction, /exclusions, never positive empty-set scenery/);
  assert.match(request.world.ownedPropInstruction, /unowned visibleProps.*positive set objects/);
  const native = 'A grand, opulent interior with dark blue draped curtains on the left wall, yellow and cream paneled walls with molding, and a small, round table draped in white cloth on the right. A dark navy jacket with a loose top button is centered on the far left, while flickering light glows behind the curtains.';
  assert.throws(() => normalizeDirectorStoryLocationPrompt({ imagePrompt: native }, story, 'room'), error => {
    assert.equal(error.retryableOutput, true); assert.match(error.message, /"jacket".*"prop1".*"char1"/); return true;
  });
  for (const imagePrompt of [
    'An empty grand room with a stationary white-clothed table on the right and a fixed blue curtain rail on the left.',
    'An empty room with a white cloth table, a fixed coat hook and doorway. No man or jacket is visible.',
    'An empty room with a fixed framed painting of a jacket and a stationary white cloth table.',
  ]) assert.equal(normalizeDirectorStoryLocationPrompt({ imagePrompt }, story, 'room').imagePrompt, imagePrompt);
  assert.deepEqual(story, before);
});

test('native man-13 world wire separates fixed fixtures from their contents and film-start physical holding from legal ownership', () => {
  const { project, story, value, task } = ownedWardrobeFixture();
  story.script = 'The man approaches the side table. He picks up the gold object, carries it to the flower table, and sets it down.';
  story.beats = [{ id: 'retrieve', description: 'He approaches the table and picks up the gold object.', cause: 'The object rests on the side table.',
    result: 'He holds the gold object.', characterIds: ['char1'], locationId: 'room', groupId: 'room-group' }];
  const gold = { id: 'gold-object', description: 'A gold object of unknown function.', initialState: { exists: true, location: 'on the side table', heldBy: '', visibility: 'visible' } };
  value.props.push(gold);
  value.landmarks[0] = { id: 'side-table', label: 'Dark wooden side table with gold object', kind: 'fixed-fixture', attachedTo: 'environment', propId: '',
    position: 'Along the left wall', description: 'A stationary dark wooden table with a gold object.' };
  value.axisFromId = 'side-table';
  const schema = directorStoryWorldSchema(story, task), stateSchema = schema.properties.props.items.properties.initialState;
  assert.deepEqual(stateSchema.required, ['exists', 'location', 'heldBy', 'visibility']);
  assert.equal(stateSchema.properties.ownerId, undefined); assert.deepEqual(stateSchema.properties.heldBy.enum, ['', 'char1']);
  assert.deepEqual(schema.properties.landmarks.items.properties.attachedTo.enum, ['environment']);
  assert.match(schema.properties.landmarks.items.properties.propId.description, /SAME object.*Never link the table.*object on it/);
  const messages = directorStoryWorldMessages(project, story, task), request = JSON.parse(messages[1].content);
  assert.match(request.initialPropStateInstruction, /actual FILM START before the first action/);
  assert.match(request.initialPropStateInstruction, /currently holding or wearing.*never its legal owner or intended recipient/);
  assert.match(request.initialPropStateInstruction, /resting on tables, shelves, walls or the floor have heldBy empty/);
  assert.match(request.landmarkOwnershipInstruction, /table containing a gold object does not link to the gold object ID/);
  assert.ok(request.story.propCandidates.every(prop => 'heldBy' in prop.initialState && !('ownerId' in prop.initialState)));
  assert.deepEqual(request.story.propCandidates[0].initialState, { exists: true, location: 'on jacket', heldBy: 'char1', visibility: 'visible' });
  assert.ok(request.story.castExclusions.every(actor => Object.keys(actor).every(key => ['id', 'name', 'subjectKinds'].includes(key))));
  assert.equal(request.authority.references[0].observed.description, project.referenceAnalysis[0].description);
  validateLocalAiOutput(value, schema);
  const group = normalizeDirectorStoryWorld(value, story, task);
  assert.deepEqual(group.props.find(prop => prop.id === 'gold-object').initialState,
    { exists: true, location: 'on the side table', ownerId: '', visibility: 'visible' });
  assert.equal(group.props[0].initialState.ownerId, 'char1', 'A actually worn button stays physically attached to its cast actor.');
  assert.ok(group.props.every(prop => !('heldBy' in prop.initialState)), 'Published internal story contracts remain ownerId-based.');
  const wronglyLinked = structuredClone(value);
  wronglyLinked.landmarks[0].propId = 'gold-object'; wronglyLinked.props.at(-1).initialState.heldBy = 'char1';
  assert.throws(() => normalizeDirectorStoryWorld(wronglyLinked, story, task), error => {
    assert.equal(error.retryableOutput, true); assert.match(error.message, /propId links the SAME fixture itself, never an object on it/);
    assert.match(error.message, /rests on the table at film start, its heldBy is empty/); return true;
  });
  const incompatibleWire = structuredClone(value);
  incompatibleWire.props.at(-1).initialState.ownerId = 'char1'; delete incompatibleWire.props.at(-1).initialState.heldBy;
  assert.throws(() => validateLocalAiOutput(incompatibleWire, schema));
  assert.throws(() => normalizeDirectorStoryWorld(incompatibleWire, story, task), /complete physical film-start prop state fields/);
});

test('critic distinguishes visible ending equivalence and uncertain wrapping from a different physical outcome', () => {
  const { project, story } = fixture();
  const instruction = directorStoryDirectionMessages(project,story)[0].content;
  assert.match(instruction,/Equivalent paraphrases or an added emotion adjective do not contradict the same physical outcome/);
  assert.match(instruction,/visible completed action, position, possession and place/);
  assert.match(instruction,/does not establish a trap, restraint/);
});

test('shared lifecycle fixture routes focused writers before legacy responders and preserves explicit invalid outputs for repair tests', () => {
  const { project, story } = fixture(), [task] = directorStoryWorldTasks(story);
  const args = {schema:directorStoryWorldSchema(story,task),messages:directorStoryWorldMessages(project,story,task)};
  const value = directorContinuityFixture(undefined,args);
  validateLocalAiOutput(value,args.schema); assert.equal(normalizeDirectorStoryWorld(value,story,task).props[0].id,'box');
  const explicit = {landmarks:[]}; assert.equal(directorContinuityFixture(explicit,args),explicit);
  const locationArgs = {schema:directorStoryLocationPromptSchema(),messages:directorStoryLocationPromptMessages(project,story,'room')};
  const image = directorContinuityFixture(undefined,locationArgs);
  assert.equal(normalizeDirectorStoryLocationPrompt(image,story,'room').locationId,'room');
  assert.equal(directorContinuityFixture({imagePrompt:'A dog.'},locationArgs).imagePrompt,'A dog.');
});
