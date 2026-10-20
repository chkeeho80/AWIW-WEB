import test from 'node:test';
import assert from 'node:assert/strict';
import { simplePlanSchema, simplePlanMessages, simplePlanOutputBudget, normalizeSimplePlan,
  simplePlanCurrent, normalizeSimplePlanMetadata, renderSimpleNativeScene, combineSimplePlans } from '../backend/director-simple-plan.mjs';

function fixture({ landscape = false, speech = true } = {}) {
  const project = { id: 'project_test', idea: '', script: '', style: 'Bright illustrated adventure.', targetSeconds: 12,
    language: 'English', spokenLanguage: 'Korean', references: [{ id: 'ref_1', sourceId: 'image_1', role: 'auto', label: 'Traveler', description: '' }],
    referenceAnalysis: [{ referenceId: 'ref_1', sourceId: 'image_1', sha256: 'a'.repeat(64) }], videoSettings: { generateAudio: true }, comments: [],
    story: { id: 'story_test', fingerprint: 'b'.repeat(64), title: 'Across the Bridge', synopsis: 'A traveler crosses and greets a friend.',
      bible: 'A traveler in blue crosses a red bridge.', script: 'A traveler crosses the red bridge. She reaches her friend and greets him.',
      endingPrompt: 'The traveler reaches her friend.',
      characters: landscape ? [] : [{ id: 'traveler', name: 'Mina', appearance: 'A traveler in blue.', referenceIds: ['ref_1'] }],
      locations: [{ id: 'bridge', name: 'Bridge', description: 'A red bridge over water.', referenceIds: [] }],
      beats: [{ id: 'narrative_whole', description: 'The complete unpartitioned story.' }] } };
  const allocation = { targetSeconds: 12, shots: [0, 1].map(index => ({ id: 'shot_' + index, beatId: 'event_' + index,
    duration: 6, startSeconds: index * 6, endSeconds: (index + 1) * 6 })) };
  const raw = { shots: Object.fromEntries(allocation.shots.map((slot, index) => [slot.id, {
    title: index ? 'Arrival' : 'Crossing', connection: index ? 'continue' : 'cut',
    startState: index ? 'Mina is halfway across the bridge.' : 'Mina stands at the near end of the bridge.',
    action: index ? 'Mina reaches her friend, opens her arms and greets him.' : 'Mina walks onto the bridge and reaches its midpoint.',
    endState: index ? 'Mina and her friend stand together.' : 'Mina is halfway across the bridge.',
    characterIds: landscape ? [] : ['traveler'], locationId: 'bridge', segments: [
      { start: 0, end: 3, visual: index ? 'Mina continues from the midpoint toward her friend.' : 'Mina steps onto the red bridge.',
        camera: 'A side tracking view follows her.', sound: 'Footsteps on wood.', dialogue: [] },
      { start: 3, end: 6, visual: index ? 'Mina reaches her friend and opens her arms.' : 'Mina reaches the midpoint without turning back.',
        camera: 'A medium view holds the reached position.', sound: 'Water flows below.',
        dialogue: index && speech && !landscape ? [{ characterId: 'traveler', text: '안녕! “드디어 만났네.”', delivery: 'Warmly.' }] : [] },
    ],
  }])) };
  return { project, allocation, raw };
}

test('one pure authoring contract carries the complete story and exact allocated identities without a review or rewriting stage', () => {
  const { project, allocation } = fixture(), before = structuredClone(project);
  const schema = simplePlanSchema(project, allocation), messages = simplePlanMessages(project, allocation);
  assert.deepEqual(Object.keys(schema.properties.shots.properties), ['shot_0', 'shot_1']);
  assert.deepEqual(Object.keys(schema.$defs.scene.properties).slice(0, 5), ['startState', 'segments', 'endState', 'action', 'title'],
    'native structured writing performs the scene before committing its result and summary');
  assert.equal(messages.length, 2); assert.deepEqual(JSON.parse(messages[1].content).story.script, project.story.script);
  assert.deepEqual(JSON.parse(messages[1].content).allocation, allocation.shots);
  assert.match(messages[0].content, /single scene author/); assert.match(messages[0].content, /English/);
  assert.match(messages[0].content, /Korean/); assert.deepEqual(project, before);
  assert.equal(simplePlanOutputBudget(allocation), 2312);
});

test('scene author receives actual screen time and sound ownership without source-specific branches or another writing contract', () => {
  const { project, allocation } = fixture(), original = structuredClone(project);
  project.videoSettings = { generateAudio: false };
  const silent = simplePlanMessages(project, allocation), source = JSON.parse(silent[1].content);
  assert.match(silent[0].content, /supplied seconds as performed screen time/);
  assert.match(silent[0].content, /one understandable step/);
  assert.match(silent[0].content, /endState is what its final picture has actually reached/);
  assert.match(silent[0].content, /movement or handling that makes it possible, then its visible result/);
  assert.match(silent[0].content, /show the approach, contact and movement that produce that change/);
  assert.match(silent[0].content, /Spend screen time on the physical step itself/);
  assert.match(silent[0].content, /Carry needed objects with their established holder or show their transfer/);
  assert.match(silent[0].content, /first segment begins from startState; the final segment visibly reaches endState/);
  assert.match(silent[0].content, /After writing the timed segments, derive endState, action and title from the actual performance/);
  assert.match(silent[0].content, /continue begins in the previous shot's reached situation/);
  assert.match(silent[0].content, /camera follows one continuous viewpoint or camera path through that shot/);
  assert.match(silent[0].content, /Each later segment inherits the positions, motion and view reached by the preceding segment/);
  assert.match(silent[0].content, /including its viewpoint, subject positions and movement, and develops onward from there/);
  assert.match(silent[0].content, /establish the new situation and how it follows the preceding result/);
  assert.match(silent[0].content, /understandable through visible actions and responses/);
  assert.equal(source.authority.audioEnabled, false); assert.equal(source.story.script, project.story.script);
  assert.deepEqual(source.allocation, allocation.shots);
  assert.deepEqual(Object.keys(simplePlanSchema(project, allocation).properties), ['shots']);
  project.videoSettings.generateAudio = true;
  const audible = simplePlanMessages(project, allocation);
  assert.match(audible[0].content, /actual speech in dialogue, sound in sound, and the camera viewpoint in camera/);
  assert.equal(JSON.parse(audible[1].content).authority.audioEnabled, true);
  const blank = structuredClone(project); blank.references = []; blank.referenceAnalysis = [];
  const landscape = fixture({ landscape: true }).project;
  const changedReference = structuredClone(project); changedReference.references[0].label = 'A completely different kind of source';
  for (const variant of [blank, landscape, changedReference]) {
    const messages = simplePlanMessages(variant, allocation);
    assert.equal(messages.length, 2);
    assert.equal(messages[0].content, audible[0].content, 'causal staging uses the same authoring flow for different source kinds');
    assert.deepEqual(JSON.parse(messages[1].content).authority.references, variant.references);
    assert.deepEqual(JSON.parse(messages[1].content).story.script, variant.story.script);
  }
  assert.equal(project.story.script, original.story.script);
});

test('authored scene text and ordered timed segments survive exact source projection, including the final outcome and spoken Unicode', () => {
  const { project, allocation, raw } = fixture(), before = structuredClone({ project, raw });
  const { plan, story } = normalizeSimplePlan(raw, project, allocation);
  assert.deepEqual(story, project.story); assert.deepEqual({ project, raw }, before);
  assert.deepEqual(plan.simplePlan.authored.map(scene => scene.action), Object.values(raw.shots).map(scene => scene.action));
  assert.deepEqual(plan.simplePlan.authored.map(({ id, ...scene }) => [id, scene]), Object.entries(raw.shots));
  assert.deepEqual(plan.shots.map(shot => shot.id), ['shot_0', 'shot_1']);
  assert.equal(plan.shots[0].action, raw.shots.shot_0.action);
  assert.equal(plan.shots[1].endState, raw.shots.shot_1.endState);
  assert.equal(plan.shots[1].dialogue[0].text, '안녕! “드디어 만났네.”');
  assert.ok(plan.shots[1].prompt.includes(JSON.stringify('안녕! “드디어 만났네.”')));
  assert.match(plan.shots[0].prompt, /^\[0-3s\] Mina steps onto the red bridge\./);
  assert.ok(plan.shots[1].prompt.includes('[3-6s] Mina reaches her friend and opens her arms.'));
  assert.equal(plan.simplePlan.semanticApproval, undefined); assert.equal(plan.review, undefined);
  assert.ok(simplePlanCurrent(plan, project));
});

test('timing, exact shot coverage and known identities are structural checks, with no semantic body, action or genre gate', () => {
  for (const mutate of [raw => { delete raw.shots.shot_1; }, raw => { raw.shots.shot_0.segments[1].start = 2; },
    raw => { raw.shots.shot_1.segments[1].end = 5; }, raw => { raw.shots.shot_0.characterIds = ['unknown']; },
    raw => { raw.shots.shot_0.connection = 'continue'; }]) {
    const { project, allocation, raw } = fixture(); mutate(raw);
    assert.throws(() => normalizeSimplePlan(raw, project, allocation));
  }
  const { project, allocation, raw } = fixture({ landscape: true });
  for (const scene of Object.values(raw.shots)) {
    scene.startState = 'Mist covers the lake.'; scene.action = 'The wind moves the mist.'; scene.endState = 'The shore is visible.';
    for (const segment of scene.segments) segment.visual = 'Mist moves over the surface of the water.';
  }
  assert.ok(simplePlanCurrent(normalizeSimplePlan(raw, project, allocation).plan, project));
});

test('native history shifts only structural scene times while preserving authored prose, speech and source receipts', () => {
  const { project, allocation, raw } = fixture();
  raw.shots.shot_1.segments[1].dialogue[0].text = '안녕! [3-6s] means three to six, exactly.';
  raw.shots.shot_1.segments[0].visual += '\nA sign reads [0-3s].';
  project.plan = normalizeSimplePlan(raw, project, allocation).plan;
  const before = structuredClone(project), shot = project.plan.shots[1];
  assert.equal(renderSimpleNativeScene(shot, project), shot.prompt);
  const native = renderSimpleNativeScene(shot, project, 18 / 24);
  assert.match(native, /^\[0-0\.75s\] The supplied picture and sound are previously displayed history\./);
  assert.ok(native.includes('[0.75-3.75s] Mina continues from the midpoint toward her friend.'));
  assert.ok(native.includes('[3.75-6.75s] Mina reaches her friend and opens her arms.'));
  assert.ok(native.includes('A sign reads [0-3s].'));
  assert.ok(native.includes(JSON.stringify(raw.shots.shot_1.segments[1].dialogue[0].text)));
  assert.deepEqual(project, before);
  assert.ok(simplePlanCurrent(project.plan, project));
  assert.throws(() => renderSimpleNativeScene({ ...shot, prompt: shot.prompt + '\nChanged direction.' }, project, .75), /exact saved/);
  assert.throws(() => renderSimpleNativeScene(shot, project, -1), /history duration/);
});

test('source receipts cannot be issued or replaced by a client, and edits retain stale history without refreshing its digest', () => {
  const { project, allocation, raw } = fixture(), { plan } = normalizeSimplePlan(raw, project, allocation);
  assert.throws(() => normalizeSimplePlanMetadata(plan.simplePlan, plan, project), /client cannot issue/);
  assert.deepEqual(normalizeSimplePlanMetadata(plan.simplePlan, plan, project, { previousPlan: plan }), plan.simplePlan);
  assert.deepEqual(normalizeSimplePlanMetadata(plan.simplePlan, plan, project, { serverIssued: true }), plan.simplePlan);
  const edited = structuredClone(plan); edited.shots[0].action = 'An authored different action.';
  edited.simplePlan = normalizeSimplePlanMetadata(edited.simplePlan, edited, project, { previousPlan: plan });
  assert.equal(simplePlanCurrent(edited, project), false);
  assert.throws(() => normalizeSimplePlanMetadata(edited.simplePlan, edited, project, { serverIssued: true }), /exact server-authored/);
  const forged = structuredClone(plan.simplePlan); forged.authored[0].action = 'Forged source.';
  assert.throws(() => normalizeSimplePlanMetadata(forged, plan, project, { previousPlan: plan }), /client cannot issue/);
});

test('the source binding detects direction, prompt, order, source-story and authority edits while allowing execution image links', () => {
  const { project, allocation, raw } = fixture(), { plan } = normalizeSimplePlan(raw, project, allocation);
  for (const mutate of [value => { value.shots[0].prompt += '\nAnother action.'; }, value => { value.shots.reverse(); },
    value => { value.simplePlan.authored[0].segments[0].visual = 'A different scene.'; }, value => { value.script += ' Another ending.'; },
    value => { value.simplePlan.semanticApproval = true; }]) {
    const edited = structuredClone(plan); mutate(edited); assert.equal(simplePlanCurrent(edited, project), false);
  }
  for (const mutate of [value => { value.story.script += ' A different outcome.'; }, value => { value.style = 'Another style.'; },
    value => { value.references[0].sourceId = 'replacement'; }, value => { value.referenceAnalysis[0].sha256 = 'c'.repeat(64); }]) {
    const edited = structuredClone(project); mutate(edited); assert.equal(simplePlanCurrent(plan, edited), false);
  }
  const running = structuredClone(plan);
  Object.assign(running.shots[0], { sourceId: 'generated_opening', lastSourceId: 'generated_end', generatedReferenceIds: ['film_material'] });
  assert.ok(simplePlanCurrent(running, project));
  const prepared = structuredClone(project);
  prepared.story.characters[0].imagePrompt = 'A prepared image prompt.'; prepared.story.characters[0].sourceId = 'generated_portrait';
  assert.ok(simplePlanCurrent(plan, prepared));
});

test('saved-shot whitespace normalization changes no authored content and long bounded allocations keep a small shared schema', () => {
  const { project, allocation, raw } = fixture(); raw.shots.shot_0.action = ' ' + raw.shots.shot_0.action + ' ';
  const { plan } = normalizeSimplePlan(raw, project, allocation); plan.shots[0].action = plan.shots[0].action.trim();
  assert.equal(plan.simplePlan.authored[0].action, raw.shots.shot_0.action); assert.ok(simplePlanCurrent(plan, project));
  project.targetSeconds = 120;
  allocation.shots = Array.from({ length: 12 }, (_, index) => ({ id: 'shot_' + index, beatId: 'event_' + index, duration: 10 }));
  assert.ok(JSON.stringify(simplePlanSchema(project, allocation)).length < 16384);
  assert.equal(simplePlanOutputBudget(allocation), 8192);
  allocation.shots.push({ id: 'extra', beatId: 'extra', duration: 10 });
  assert.throws(() => simplePlanSchema(project, allocation), /one to twelve/);
});

function eventFixture() {
  const { project, allocation, raw } = fixture(); project.targetSeconds = 24;
  allocation.targetSeconds = 24;
  allocation.shots = Array.from({ length: 4 }, (_, index) => ({ id: `shot_${index}`, beatId: `event_${index}`,
    duration: 6, startSeconds: index * 6, endSeconds: index * 6 + 6 }));
  const scenes = [
    { id: 'event_scene_1', title: 'Crossing', startState: 'Mina stands at the bridge.', action: 'Mina crosses the bridge.',
      endState: 'Mina reaches the far side.', characterIds: ['traveler'], locationId: 'bridge', shotIds: ['shot_0', 'shot_1'] },
    { id: 'event_scene_2', title: 'Meeting', startState: 'Later, Mina approaches her friend on the far bank.', action: 'Mina greets her friend.',
      endState: 'They stand together.', characterIds: ['traveler'], locationId: 'bridge', shotIds: ['shot_2', 'shot_3'] },
  ];
  const parts = scenes.map((scene, index) => {
    const subset = { ...allocation, shots: allocation.shots.filter(slot => scene.shotIds.includes(slot.id)) };
    const source = { shots: Object.fromEntries(scene.shotIds.map((id, ordinal) => [id, { ...structuredClone(raw.shots[`shot_${ordinal}`]),
      title: index ? 'A new event' : raw.shots[`shot_${ordinal}`].title,
      ...(ordinal === 0 ? { startState: scene.startState } : {}),
      ...(ordinal === scene.shotIds.length - 1 ? { endState: scene.endState } : {}) }])) };
    return { subset, source, context: { scene, scenes } };
  });
  return { project, allocation, scenes, parts };
}

test('each event writer has only its slots, known event context and fixed cut/continue transport', () => {
  const { project, scenes, parts } = eventFixture();
  const previousShot = { id: 'shot_1', action: 'Reaches the far bank.', endState: 'On the far bank.', prompt: 'Do not repeat a full prompt.' };
  const { subset, context, source } = parts[1]; context.previousShot = previousShot;
  const schema = simplePlanSchema(project, subset, context), messages = simplePlanMessages(project, subset, context);
  assert.deepEqual(Object.keys(schema.properties.shots.properties), ['shot_2', 'shot_3']);
  assert.deepEqual(schema.$defs.sceneCut.properties.connection.enum, ['cut']);
  assert.deepEqual(schema.$defs.sceneContinue.properties.connection.enum, ['continue']);
  assert.deepEqual(schema.$defs.sceneCut.properties.startState.enum, [scenes[1].startState]);
  assert.deepEqual(schema.$defs.sceneContinue.properties.endState.enum, [scenes[1].endState]);
  assert.deepEqual(schema.$defs.sceneCut.properties.locationId.enum, [scenes[1].locationId]);
  assert.deepEqual(schema.$defs.sceneContinue.properties.characterIds.items.enum, scenes[1].characterIds);
  const received = JSON.parse(messages[1].content);
  assert.deepEqual(received.eventScenes, scenes); assert.deepEqual(received.assignedScene, scenes[1]);
  assert.equal(received.precedingShot.endState, previousShot.endState); assert.equal(received.precedingShot.prompt, undefined);
  assert.equal(received.story.script, project.story.script);
  assert.match(messages[0].content, /Every later assigned shot continues/);
  assert.match(messages[0].content, /time or place/);
  assert.ok(messages[0].content.length < simplePlanMessages(fixture().project, fixture().allocation)[0].content.length);
  assert.doesNotThrow(() => normalizeSimplePlan(source, project, subset, context));
  const wrong = structuredClone(source); wrong.shots.shot_3.connection = 'cut';
  assert.throws(() => normalizeSimplePlan(wrong, project, subset, context));
  assert.throws(() => simplePlanSchema(project, subset), /whole film/);
  assert.throws(() => simplePlanSchema(project, subset, { scene: scenes[0] }), /assigned/);
  for (const mutate of [value => { value.shots.shot_2.startState = 'A different opening.'; },
    value => { value.shots.shot_3.endState = 'A different final state.'; },
    value => { value.shots.shot_2.locationId = 'somewhere_else'; }]) {
    const edited = structuredClone(source); mutate(edited);
    assert.throws(() => normalizeSimplePlan(edited, project, subset, context));
  }
});

test('one and three-shot event schemas bind their exact outer states and allow only the assigned cast and location', () => {
  const { project, allocation, scenes, parts } = eventFixture();
  project.story.characters.push({ id: 'other_actor', name: 'Other', appearance: 'Another person.', referenceIds: [] });
  project.story.locations.push({ id: 'other_place', name: 'Other place', description: 'Another location.', referenceIds: [] });
  for (const count of [1, 3]) {
    const subset = { ...allocation, shots: allocation.shots.slice(0, count) }, scene = { ...scenes[0], shotIds: subset.shots.map(slot => slot.id) };
    const context = { scene, scenes: [scene] }, schema = simplePlanSchema(project, subset, context);
    const first = schema.$defs.sceneCut, last = count === 1 ? first : schema.$defs.sceneEnd;
    assert.deepEqual(first.properties.startState.enum, [scene.startState]);
    assert.deepEqual(last.properties.endState.enum, [scene.endState]);
    if (count === 3) assert.equal(schema.$defs.sceneContinue.properties.endState.enum, undefined);
    const raw = { shots: Object.fromEntries(subset.shots.map((slot, index) => [slot.id, { ...structuredClone(parts[0].source.shots.shot_0),
      connection: index ? 'continue' : 'cut',
      ...(index === count - 1 ? { endState: scene.endState } : {}) }])) };
    assert.doesNotThrow(() => normalizeSimplePlan(raw, project, subset, context));
    for (const mutate of [value => { value.shots.shot_0.characterIds = ['other_actor']; },
      value => { value.shots.shot_0.locationId = 'other_place'; }]) {
      const edited = structuredClone(raw); mutate(edited);
      assert.throws(() => normalizeSimplePlan(edited, project, subset, context));
    }
    raw.shots.shot_0.characterIds = [];
    assert.doesNotThrow(() => normalizeSimplePlan(raw, project, subset, context), 'a shot may frame no characters within an event');
  }
});

test('event writer receives shot-local durations without competing absolute film timestamps', () => {
  const { project, parts } = eventFixture(), { subset, context } = parts[1];
  assert.equal(subset.shots[0].startSeconds, 12);
  const messages = simplePlanMessages(project, subset, context), received = JSON.parse(messages[1].content);
  assert.deepEqual(received.allocation, subset.shots.map(({ id, beatId, duration }) => ({ id, beatId, duration })));
  assert.ok(received.allocation.every(slot => slot.startSeconds === undefined && slot.endSeconds === undefined));
  assert.match(messages[0].content, /Each shot has its own independent clock/);
  assert.match(messages[0].content, /reset segment times to zero for every shot/);
  assert.match(messages[0].content, /never whole-film or whole-event times/);
  assert.deepEqual(subset.shots.map(slot => slot.startSeconds), [12, 18], 'only the model projection omits absolute positions');
});

test('event writer uses the confirmed story body without competing summaries while the saved source and flat writer stay intact', () => {
  const { project, allocation, parts } = eventFixture();
  project.story.synopsis = 'A compressed alternative account.'; project.story.bible = 'A different explanatory outline.';
  const before = structuredClone(project), { subset, context } = parts[0];
  const eventInput = JSON.parse(simplePlanMessages(project, subset, context)[1].content).story;
  assert.deepEqual(Object.keys(eventInput), ['id', 'title', 'script', 'endingPrompt', 'characters', 'locations']);
  assert.equal(eventInput.script, project.story.script); assert.equal(eventInput.endingPrompt, project.story.endingPrompt);
  const flatInput = JSON.parse(simplePlanMessages(project, allocation)[1].content).story;
  assert.equal(flatInput.synopsis, project.story.synopsis); assert.equal(flatInput.bible, project.story.bible);
  const part = normalizeSimplePlan(parts[0].source, project, subset, context);
  assert.equal(part.plan.synopsis, project.story.synopsis); assert.equal(part.plan.bible, project.story.bible);
  assert.ok(simplePlanCurrent(part.plan, project));
  assert.deepEqual(project, before);
});

test('combining scene writers preserves every performed word and binds event order and membership to the source receipt', () => {
  const { project, allocation, scenes, parts } = eventFixture();
  const authored = parts.map(part => normalizeSimplePlan(part.source, project, part.subset, part.context));
  const before = structuredClone(authored), result = combineSimplePlans(authored, project, allocation, scenes), plan = result.plan;
  assert.deepEqual(authored, before); assert.deepEqual(result.story, project.story);
  assert.deepEqual(plan.shots.map(shot => shot.scene), [1, 2, 3, 4]);
  assert.deepEqual(plan.shots.map(shot => shot.prompt), authored.flatMap(part => part.plan.shots.map(shot => shot.prompt)));
  assert.deepEqual(plan.simplePlan.authored, authored.flatMap(part => part.plan.simplePlan.authored));
  assert.deepEqual(plan.simplePlan.scenes, scenes); assert.equal(Object.keys(plan.simplePlan).length, 7);
  assert.ok(simplePlanCurrent(plan, project));
  assert.deepEqual(normalizeSimplePlanMetadata(plan.simplePlan, plan, project, { serverIssued: true }), plan.simplePlan);
  const boundProject = { ...project, plan };
  assert.match(renderSimpleNativeScene(plan.shots[3], boundProject, .75), /\[0\.75-3\.75s\]/);
  for (const mutate of [value => { value.simplePlan.scenes.reverse(); },
    value => { value.simplePlan.scenes[0].endState = 'Changed result.'; },
    value => { value.simplePlan.scenes[0].shotIds = ['shot_0', 'shot_2']; },
    value => { value.simplePlan.scenes[1].shotIds = ['shot_2']; },
    value => { value.simplePlan.scenes[0].characterIds = ['unknown']; }]) {
    const edited = structuredClone(plan); mutate(edited); assert.equal(simplePlanCurrent(edited, project), false);
  }
  assert.throws(() => combineSimplePlans([...authored].reverse(), project, allocation, scenes), /assigned/);
  const modified = structuredClone(authored); modified[0].plan.shots[1].action += ' A changed action.';
  assert.throws(() => combineSimplePlans(modified, project, allocation, scenes), /assigned/);
  assert.throws(() => normalizeSimplePlanMetadata(plan.simplePlan, plan, project), /client cannot issue/);
});
