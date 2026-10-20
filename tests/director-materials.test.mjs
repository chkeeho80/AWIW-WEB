import test from 'node:test';
import assert from 'node:assert/strict';
import { directorFilmStyle, directorMaterialTasks, directorMaterialArtifact, attachDirectorMaterials, directorCurrentMaterials,
  directorShotMaterialReferences, directorMaterialState, directorOpeningDimensions, directorMaterialImageSettings, directorOpeningActionAuthority, DIRECTOR_OPENING_INSPECTION_VERSION } from '../backend/director-materials.mjs';
import { directorContinuityStateDigest, directorPromptProvenance, directorContinuityStateText } from '../backend/director-shot-contract.mjs';
import { directorNarrativeWorldTasks } from '../backend/director-narrative-plan.mjs';
import { directorWithReviewedProductionSnapshot } from '../backend/director-production-source.mjs';
import { directorExecutionVerificationContext } from '../backend/director-execution.mjs';

const settings = { recipeId: 'krea2', width: 1024, height: 1024, generation: { seed: 0, steps: 8, cfg: 1 } };
function project() {
  return { id: 'film', name: 'A safe cup', environmentId: 'owner', style: '', videoSettings: { width: 512, height: 768 },
    references: [{ id: 'comic-man', role: 'character', sourceId: 'raw-comic', label: 'Comic man', description: 'Comic artwork.' },
      { id: 'painted-room', role: 'location', sourceId: 'raw-painting', label: 'Painted room', description: 'Oil painting.' }],
    story: { id: 'story', status: 'confirmed', bible: 'The man keeps his red shirt. The room has a wooden table and gray walls.',
      characters: [{ id: 'man', name: 'Man', appearance: 'A man with short black hair and a red shirt.', imagePrompt: 'COMIC RENDERING TO IGNORE', referenceIds: ['comic-man'] }],
      locations: [{ id: 'room', name: 'Room', description: 'A gray room with a wooden table.', imagePrompt: 'OIL PAINTING TO IGNORE', referenceIds: ['painted-room'] }] },
    plan: { shots: [{ id: 'catch', title: 'Catch the cup', characterIds: ['man'], locationId: 'room', connection: 'cut',
      startState: 'The man stands with empty hands beside a cup approaching the table edge.', action: 'FUTURE ACTION: THE MAN CATCHES THE CUP.', endState: 'FUTURE OUTCOME: THE CUP IS SAFE.',
      prompt: 'VIDEO PROMPT NEVER COPIED: the man catches the cup. <Reference comic-man>', sourceId: 'raw-comic', referenceIds: ['comic-man'] },
    { id: 'rest', title: 'Rest', characterIds: ['man'], locationId: 'room', connection: 'continue', startState: 'The man holds the stopped cup above the table.', action: 'He sets it in the center.', endState: 'He sits.', prompt: 'The man sits. <Reference painted-room>', sourceId: 'raw-painting', referenceIds: ['painted-room'] }] } };
}
function complete(initial) {
  let next = structuredClone(initial), number = 0;
  for (const id of directorMaterialTasks(next, { imageSettings: settings }).map(task => task.id)) {
    const task = directorMaterialTasks(next, { imageSettings: settings, includeComplete: true }).find(item => item.id === id);
    const actual = directorMaterialImageSettings(next, task, settings), artifact = directorMaterialArtifact(next, task,
      { id: 'generated-' + ++number, url: '/generated/' + number, width: actual.width, height: actual.height },
      { promptId: 'native-' + number, fileIndex: 0, generationEnvironmentId: 'gpu', settings: actual,
        ...(next.story.continuity || next.materials?.verificationRequired ? { inspection: { passed: true, issues: [], sourceHash: 'test-pixels', ...(task.kind === 'opening' ? { inspectionVersion: DIRECTOR_OPENING_INSPECTION_VERSION } : {}) } } : {}) });
    next = { ...next, ...attachDirectorMaterials(next, [artifact], settings) };
  }
  return next;
}

test('automatic same-scene storyboard openings inherit the preceding scene canvas and changing it invalidates later frames', () => {
  const input = project();
  for (const [index, shot] of input.plan.shots.entries()) {
    shot.continuity = { groupId: 'same-room', start: { actors: [], props: [] }, end: { actors: [], props: [] } };
    shot.promptProvenance = directorPromptProvenance('', shot.prompt);
  }
  const ready = complete(input), tasks = directorMaterialTasks(ready, { includeComplete: true }), first = tasks[2], second = tasks[3];
  assert.equal(second.sceneCanvasTaskId, first.id);
  assert.ok(second.dependencyIds.includes(first.artifact.id));
  assert.match(second.prompt, /SEQUENTIAL SCENE CANVAS/);
  assert.ok(second.prompt.includes(input.plan.shots[1].startState));
  assert.equal(second.prompt.includes(input.plan.shots[0].endState), false, 'The canvas is not misrepresented as an actual generated endpoint.');
  const changed = structuredClone(ready); changed.plan.shots[0].startState += ' Visible door now open.';
  assert.deepEqual(directorMaterialState(changed).missingShotIds, ['catch', 'rest']);
  const manual = structuredClone(ready); manual.plan.shots[1].prompt += ' An authored different opening.';
  assert.equal(directorMaterialTasks(manual, { includeComplete: true })[3].sceneCanvasTaskId, undefined);
  const locationChange = structuredClone(input); locationChange.plan.shots[1].continuity.groupId = 'later-time';
  assert.equal(directorMaterialTasks(locationChange)[3].sceneCanvasTaskId, undefined);
});

test('mixed inspiration art always produces a common canonical cast, place and every shot opening', () => {
  const p = project(), before = structuredClone(p), tasks = directorMaterialTasks(p);
  assert.deepEqual(tasks.map(task => task.kind), ['character', 'location', 'opening', 'opening']);
  for (const task of tasks) {
    assert.match(task.prompt, /FILM ART DIRECTION: Cinematic naturalistic/);
    assert.doesNotMatch(task.prompt, /COMIC RENDERING TO IGNORE|OIL PAINTING TO IGNORE|VIDEO PROMPT NEVER COPIED|FUTURE ACTION|FUTURE OUTCOME/);
    assert.equal(task.prompt.includes(p.story.bible), false);
  }
  assert.ok(tasks.filter(task => task.kind !== 'location').every(task => task.prompt.includes('red shirt')));
  assert.match(tasks[2].prompt, /EXACT OPENING STATE: The man stands with empty hands/);
  assert.match(tasks[3].prompt, /EXACT OPENING STATE: The man holds the stopped cup/);
  assert.equal(tasks[2].prompt.includes(p.plan.shots[0].prompt), false); assert.deepEqual(p, before);
  p.style = 'A coherent hand-painted watercolor film'; assert.equal(directorFilmStyle(p).source, 'project');
  assert.ok(directorMaterialTasks(p).every(task => task.prompt.includes(p.style)));
});

test('an animal identity portrait preserves its observed face and upper wardrobe without assigning a whole-body pose', () => {
  const p = project(); p.story.characters[0] = { id: 'man', name: 'Max', appearance: 'A reddish-gold dog face with floppy ears and a dark green sweater.', referenceIds: ['comic-man'] };
  const task = directorMaterialTasks(p).find(item => item.kind === 'character');
  assert.match(task.prompt, /Preserve the observed species, visible face, muzzle, ears/);
  assert.match(task.prompt, /^One face-and-upper-body identity portrait of Max/);
  assert.match(task.prompt, /species-appropriate head and upper body/);
  assert.match(task.prompt, /Do not turn an animal into a person/);
  assert.ok(task.prompt.includes(p.story.characters[0].appearance));
  assert.match(task.prompt, /complete source appearance and each shot's opening state supply whole-body wardrobe, proportions and physical pose/);
  assert.match(task.prompt, /Do not assert a specific breed or age/);
  assert.doesNotMatch(task.prompt, /full-body|neutral natural pose|canonical body|Body parts hidden|golden retriever|puppy/);
});

test('automatic identity portraits preserve complete appearance, originals and manual shot directions while leaving pose to the opening', () => {
  const p = project();
  p.story.characters[0].appearance = 'An older man with a scar beside his left eye, a navy waistcoat and pale tie, charcoal trousers and polished brown shoes.';
  p.plan.shots[0].prompt = 'My whole video prompt: keep both hands at his sides. <Picture 1> must remain the complete original.';
  const before = structuredClone(p), tasks = directorMaterialTasks(p), character = tasks.find(task => task.kind === 'character'), opening = tasks.find(task => task.kind === 'opening');
  assert.ok(character.prompt.includes(p.story.characters[0].appearance), 'lower-body wardrobe remains complete source data even though this generated image has an upper-body purpose');
  assert.match(character.prompt, /readable face and distinctive visible upper wardrobe/);
  assert.match(character.prompt, /simple empty background/);
  assert.doesNotMatch(character.prompt, /full-body|neutral natural pose|hands at his sides/);
  assert.ok(opening.prompt.includes(p.plan.shots[0].startState));
  assert.deepEqual(p, before, 'the task compiler does not crop or replace originals, assign a manual camera or alter the whole prompt');
  assert.deepEqual(character.inspirationReferenceIds, ['comic-man']);
});

function preparedLocationProject() {
  const p = project(), location = p.story.locations[0];
  location.description = 'OLD ACTOR FILLED DESCRIPTION: The man catches a cup and celebrates in a close-up.';
  location.imagePrompt = 'An empty gray room with the wooden table at right and doorway at left, leaving a clear path between them.';
  const state = (exists, visibility, ownerId, place) => ({ exists, visibility, ownerId, location: place });
  const world = directorNarrativeWorldTasks({ ...p.story, beats: [{ locationId: location.id }] })[0];
  p.story.continuity = { version: 1, groups: [{ id: world.id,
    locationId: location.id, layout: 'Doorway left, wooden table right, clear path between them.', axis: 'Doorway to table.', cameraSide: 'Near side of doorway-to-table axis.', props: [
      { id: 'cup', description: 'One plain red ceramic cup', initialState: state(true, 'visible', '', 'table edge') },
      { id: 'hidden-note', description: 'SECRET NOTE NOT FOR SET', initialState: state(true, 'hidden', '', 'under the cup') },
      { id: 'later-box', description: 'FUTURE BOX NOT FOR SET', initialState: state(false, 'offscreen', '', 'not yet made') },
      { id: 'offscreen-book', description: 'OFFSCREEN BOOK NOT FOR SET', initialState: state(true, 'offscreen', '', 'outside the room') },
      { id: 'red-shirt', description: 'ACTOR GARMENT NOT FOR SET', initialState: state(true, 'visible', 'man', 'worn by the man') },
    ] }] };
  return p;
}
test('prepared canonical sets use the scoped empty-set prompt, shared landmarks and only initially visible unowned props', () => {
  const p = preparedLocationProject(), before = structuredClone(p), task = directorMaterialTasks(p).find(item => item.kind === 'location');
  assert.match(task.prompt, /^One EMPTY, unoccupied establishing view/); assert.ok(task.prompt.includes(p.story.locations[0].imagePrompt));
  assert.match(task.prompt, /Prepared empty physical set: Doorway left, wooden table right/); assert.match(task.prompt, /Physical action axis: Doorway to table/);
  assert.match(task.prompt, /cup: One plain red ceramic cup; at table edge/);
  assert.doesNotMatch(task.prompt, /OLD ACTOR FILLED DESCRIPTION|SECRET NOTE NOT FOR SET|FUTURE BOX NOT FOR SET|OFFSCREEN BOOK NOT FOR SET|ACTOR GARMENT NOT FOR SET/);
  assert.equal(task.prompt.includes(p.story.bible), false); assert.deepEqual(p, before);
});
test('a prepared background states generated geometry once and preserves distinct authored visual directions', () => {
  const p = preparedLocationProject(), geometry = p.story.continuity.groups[0].layout;
  p.story.locations[0].imagePrompt = geometry;
  const before = structuredClone(p), generated = directorMaterialTasks(p).find(item => item.kind === 'location');
  assert.equal(generated.prompt.split(geometry).length - 1, 1);
  assert.deepEqual(p, before);
  const authored = structuredClone(p);
  authored.story.locations[0].imagePrompt = 'Exact authored lighting: a dim amber lamp casts a long shadow across the left wall.';
  const task = directorMaterialTasks(authored).find(item => item.kind === 'location');
  assert.ok(task.prompt.includes(geometry));
  assert.ok(task.prompt.includes(authored.story.locations[0].imagePrompt));
  assert.notEqual(task.semanticFingerprint, generated.semanticFingerprint);
});
test('prepared set prompt and complete world changes invalidate the canonical location receipt while legacy authoring keeps its fallback', () => {
  const p = preparedLocationProject(), current = directorMaterialTasks(p).find(item => item.kind === 'location');
  for (const change of [next => { next.story.locations[0].imagePrompt += ' A fixed shelf is on the back wall.'; },
    next => { next.story.continuity.groups[0].layout = 'Doorway right, wooden table left.'; },
    next => { next.story.continuity.groups[0].props[1].initialState.location = 'inside the fixed shelf'; }]) {
    const next = structuredClone(p); change(next);
    const updated = directorMaterialTasks(next).find(item => item.kind === 'location'); assert.notEqual(updated.semanticFingerprint, current.semanticFingerprint);
    assert.notEqual(updated.fingerprint, current.fingerprint);
  }
  const legacy = project(); legacy.story.continuity = { version: 1, groups: [{ id: 'authored-room', locationId: 'room', layout: 'Manual layout.', props: [] }] };
  const manual = directorMaterialTasks(legacy).find(item => item.kind === 'location');
  assert.ok(manual.prompt.includes(legacy.story.locations[0].description)); assert.doesNotMatch(manual.prompt, /OIL PAINTING TO IGNORE|Prepared empty physical set/);
});

test('only generated opening stills become shot sources and original inspiration relationships remain untouched', () => {
  const p = project(), ready = complete(p), current = directorCurrentMaterials(ready), state = directorMaterialState(ready);
  assert.equal(current.length, 4); assert.deepEqual(ready.references, p.references); assert.deepEqual(ready.story, p.story);
  assert.deepEqual(state, { readyShotIds: ['catch', 'rest'], missingShotIds: [], readyEntityIds: ['man', 'room'], conditioning: 'text' });
  for (const shot of ready.plan.shots) {
    const opening = current.find(item => item.kind === 'opening' && item.shotId === shot.id), refs = directorShotMaterialReferences(ready, shot, { currentMaterials: current });
    assert.equal(shot.sourceId, opening.sourceId); assert.deepEqual(refs.map(ref => ref.id), shot.generatedReferenceIds);
    assert.deepEqual(refs.map(ref => ref.role), ['character', 'location', 'prop']); assert.ok(refs.every(ref => ref.sourceId.startsWith('generated-')));
    assert.equal(shot.prompt, p.plan.shots.find(original => original.id === shot.id).prompt); assert.deepEqual(shot.referenceIds, p.plan.shots.find(original => original.id === shot.id).referenceIds);
    assert.deepEqual(Object.keys(refs[0]), ['id', 'sourceId', 'label', 'role', 'description']);
  }
  assert.equal(directorMaterialTasks(ready).length, 0); assert.equal(p.plan.shots[0].sourceId, 'raw-comic');
});

test('readiness follows exact opening, style, actual image settings and aspect fingerprints while future motion changes reuse stills', () => {
  const ready = complete(project());
  const motion = structuredClone(ready); motion.plan.shots[0].action += ' New motion.'; motion.plan.shots[0].endState += ' New outcome.'; motion.plan.shots[0].prompt += ' New camera move.';
  assert.deepEqual(directorMaterialState(motion).readyShotIds, ['catch', 'rest']);
  const opening = structuredClone(ready); opening.plan.shots[0].startState += ' The cup handle points left.';
  assert.deepEqual(directorMaterialState(opening).readyShotIds, ['rest']); assert.deepEqual(directorMaterialTasks(opening).map(task => task.shotId), ['catch']);
  const style = structuredClone(ready); style.style = 'Consistent stop-motion clay animation.';
  assert.equal(directorCurrentMaterials(style).length, 0); assert.deepEqual(directorMaterialState(style).missingShotIds, ['catch', 'rest']);
  const dimensions = structuredClone(ready); dimensions.videoSettings = { width: 768, height: 512 };
  assert.deepEqual(directorMaterialTasks(dimensions).map(task => task.kind), ['opening', 'opening']);
  const profile = structuredClone(ready); profile.materials.imageSettings.generation.seed = 42;
  assert.equal(directorCurrentMaterials(profile).length, 0);
  const videoModel = structuredClone(ready); videoModel.recipeId = 'another-video-model';
  assert.deepEqual(directorMaterialState(videoModel).readyShotIds, ['catch', 'rest']);
});

test('native dependency identity changes invalidate its composed openings and completed versions retain their provenance', () => {
  const ready = complete(project()), character = directorCurrentMaterials(ready).find(item => item.kind === 'character');
  const replaced = { ...character, id: 'film_replacement', sourceId: 'generated-replacement', promptId: 'native-replacement' };
  const next = { ...ready, ...attachDirectorMaterials(ready, [replaced]) };
  assert.equal(next.materials.artifacts.length, 5); assert.deepEqual(directorMaterialState(next).missingShotIds, ['catch', 'rest']);
  assert.ok(next.materials.artifacts.some(item => item.id === character.id));
  assert.deepEqual(character.provenance.inspirationReferenceIds, ['comic-man', 'painted-room']);
  assert.equal(character.provenance.settings.recipeId, 'krea2'); assert.equal(character.environmentId, 'owner'); assert.equal(character.generationEnvironmentId, 'gpu');
});

test('opening dimensions use active video framing within the actual Image grid and missing old fields remain visibly unready', () => {
  const p = project(); assert.deepEqual(directorOpeningDimensions(p), { targetWidth: 512, targetHeight: 768, width: 512, height: 768 });
  p.videoSettings = { width: 640, height: 384 }; assert.deepEqual(directorOpeningDimensions(p), { targetWidth: 640, targetHeight: 384, width: 960, height: 576 });
  const legacy = project(); delete legacy.plan.shots[0].startState;
  assert.deepEqual(directorMaterialState(legacy).missingShotIds, ['catch', 'rest']);
  assert.throws(() => directorMaterialTasks(legacy), { code: 'director_material_plan_required' });
  delete p.videoSettings.width; assert.throws(() => directorOpeningDimensions(p), /active video width and height/);
});

test('canonical references and opening prompts explicitly prevent copying extra cast from location images', () => {
  const p = project(); p.story.bible = 'NARRATIVE NOT FOR IMAGES: The man visits the room, finds a letter, feels joy and runs outside.';
  p.story.locations[0].description += ' The man usually stands at the table.';
  const tasks = directorMaterialTasks(p), character = tasks.find(task => task.kind === 'character'), location = tasks.find(task => task.kind === 'location');
  assert.match(character.prompt, /EXACTLY ONE subject: Man/);
  assert.match(character.prompt, /^One face-and-upper-body identity portrait of Man/);
  assert.match(character.prompt, /No other people or animals, duplicate subjects/);
  assert.match(location.prompt, /EMPTY, unoccupied/);
  assert.match(location.prompt, /^One EMPTY, unoccupied establishing view of Room/);
  assert.match(location.prompt, /ZERO people, animals or cast subjects/);
  assert.match(location.prompt, /Exclude all people and animals even if the location description mentions them/);
  assert.ok(tasks.every(task => !task.prompt.includes('NARRATIVE NOT FOR IMAGES') && !task.prompt.includes(p.story.bible)));
  for (const opening of tasks.filter(task => task.kind === 'opening')) {
    assert.match(opening.prompt, /EXACT VISIBLE CAST COUNT: 1\. Planned START identities: Man/);
    assert.match(opening.prompt, /Stage planned cast without unrelated figures/);
    assert.match(opening.prompt, /Remove any people or animals appearing in the location reference/);
    assert.match(opening.prompt, /same identity, not multiple people/);
  }
  p.story.characters.push({ id: 'woman', name: 'Woman', appearance: 'A blue coat.', referenceIds: [] });
  p.plan.shots[0].characterIds = ['man', 'woman']; p.plan.shots[1].characterIds = [];
  const openings = directorMaterialTasks(p).filter(task => task.kind === 'opening');
  assert.match(openings[0].prompt, /EXACT VISIBLE CAST COUNT: 2\. Planned START identities: Man; Woman/);
  assert.match(openings[1].prompt, /EXACT VISIBLE CAST COUNT: 0\. Show NO people, animals or cast subjects/);
});

test('opening materials preserve explicitly authored reflection appearances instead of universally banning them', () => {
  const p = project(), shot = p.plan.shots[0];
  p.story.characters.push({ id: 'mirror-man', name: 'Reflected Man', appearance: p.story.characters[0].appearance, referenceIds: ['comic-man'] });
  shot.characterIds = ['man', 'mirror-man'];
  shot.startState = 'The man stands beside the mirror while his same red-shirted reflection appears in its glass.';
  const tasks = directorMaterialTasks(p), opening = tasks.find(task => task.kind === 'opening' && task.shotId === shot.id);
  assert.ok(opening.prompt.includes(shot.startState));
  assert.match(opening.prompt, /Planned START identities: Man; Reflected Man/);
  assert.match(opening.prompt, /including explicitly authored reflections or repeated appearances/);
  assert.doesNotMatch(opening.prompt, /exactly ONCE|No .*reflected copies|No .*doubles/);
  assert.match(opening.prompt, /same identity, not multiple people/);
  assert.match(tasks.find(task => task.kind === 'character').prompt, /EXACTLY ONE subject: Man/);
});

test('automatic native opening prose leads with its camera and readable physical state while exact IDs remain complete metadata', () => {
  const p = project(), shot = p.plan.shots[0], actorId = 'd983c874-2dbd-49b8-ad8b-943c1886a910', propId = '71045ec8-3200-4228-befe-8f3cf319e95e';
  p.plan.shots = [shot];
  p.story.characters[0].id = actorId; p.story.characters[0].name = 'James'; shot.characterIds = [actorId];
  p.story.continuity = { version: 1, groups: [{ id: 'current-set', locationId: 'room', layout: 'White-clothed table at screen right, doorway at screen left.', axis: 'Doorway toward table.', cameraSide: 'Near side',
    props: [{ id: propId, description: 'Small gold pocket watch with a round white face.' }] }] };
  shot.continuity = { groupId: 'current-set', start: { actors: [{ id: actorId, position: 'Center beside the table', facing: 'screen right', travel: 'none', pose: 'Right hand at the neckcloth, left hand resting at the side' }],
    props: [{ id: propId, exists: true, location: 'In James left hand', ownerId: actorId, visibility: 'visible' }] }, end: { actors: [], props: [] } };
  shot.startState = directorContinuityStateText(shot.continuity.start);
  shot.camera = { shotSize: 'medium', angle: 'low-angle', focusEntityId: actorId, movement: 'slow-push-in' };
  shot.prompt = 'FUTURE VIDEO ACTION: James lifts the watch.'; shot.promptProvenance = directorPromptProvenance(shot.prompt, shot.prompt); shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  const before = structuredClone(p), opening = directorMaterialTasks(p).find(task => task.shotId === shot.id);
  assert.match(opening.prompt, /^A waist-up medium opening shot from low angle view focused on James\. Show James in Room\./);
  assert.match(opening.prompt, /Actor James: position Center beside the table; facing screen right; travel none; pose Right hand at the neckcloth, left hand resting at the side/);
  assert.match(opening.prompt, /Object Small gold pocket watch with a round white face\.: exists; location In James left hand; physically held\/carried\/worn by James; visible/);
  assert.match(opening.prompt, /Canonical identity portraits supply appearance and identity only\. Compose this opening with its own camera crop and current pose/);
  for (const id of [actorId, propId]) assert.equal(opening.prompt.includes(id), false);
  assert.doesNotMatch(opening.prompt, /FUTURE VIDEO ACTION|slow-push-in/);
  assert.deepEqual(opening.openingAuthority.start, shot.continuity.start); assert.equal(opening.openingAuthority.startState, shot.startState);
  assert.deepEqual(opening.openingAuthority.camera, { shotSize: 'medium', angle: 'low-angle', focusEntityId: actorId });
  assert.deepEqual(opening.openingAuthority.group, p.story.continuity.groups[0]); assert.deepEqual(p, before);
  const artifact = directorMaterialArtifact(p, opening, { id: 'owned-pixels' }, { promptId: 'native-job', settings: directorMaterialImageSettings(p, opening, settings) });
  assert.deepEqual(artifact.provenance.openingAuthority, opening.openingAuthority);
  const changed = structuredClone(p); changed.plan.shots[0].continuity.start.actors[0].pose = 'Both hands empty at sides'; changed.plan.shots[0].startState = directorContinuityStateText(changed.plan.shots[0].continuity.start); changed.plan.shots[0].continuity.stateDigest = directorContinuityStateDigest(changed.plan.shots[0]);
  assert.notEqual(directorMaterialTasks(changed).find(task => task.shotId === shot.id).semanticFingerprint, opening.semanticFingerprint);
  const human = structuredClone(p); human.plan.shots[0].startState += '\n  HUMAN exact text: show label "'+propId+'" on the table. 한글 원문.  ';
  const authored = directorMaterialTasks(human).find(task => task.shotId === shot.id);
  assert.ok(authored.prompt.includes(human.plan.shots[0].startState), 'manual state prose is never replaced by readable generated prose');
});

test('opening stills use current spatial prop state and static camera framing without copying end state or camera motion', () => {
  const p = project(), shot = p.plan.shots[0];
  p.story.continuity = { version: 1, groups: [{ id: 'table', locationId: 'room', layout: 'Table at screen right, doorway at screen left.', axis: 'Left to right toward the table.', cameraSide: 'South side',
    props: [{ id: 'cup', description: 'One red ceramic cup with a white handle.' }] }] };
  shot.camera = { shotSize: 'close-up', angle: 'high-angle', focusEntityId: 'man', movement: 'orbit' };
  shot.continuity = { groupId: 'table', cameraSide: 'South side',
    start: { actors: [{ id: 'man', position: 'Left of table', facing: 'screen right', travel: 'left to right', pose: 'Empty hands' }], props: [{ id: 'cup', exists: true, location: 'table edge', ownerId: '', visibility: 'visible' }] },
    end: { actors: [], props: [{ id: 'cup', exists: true, location: 'FUTURE HAND LOCATION', ownerId: 'man', visibility: 'visible' }] } };
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  const ready = complete(p), task = directorMaterialTasks(ready, { includeComplete: true }).find(item => item.shotId === shot.id);
  assert.match(task.prompt, /Shared scene layout: Table at screen right/); assert.match(task.prompt, /facing screen right; travel left to right/);
  assert.match(task.prompt, /Prop cup: exists; location table edge; not held or worn by any actor; visible/);
  assert.match(task.prompt, /^A close-up opening shot from high angle view focused on Man/);
  assert.doesNotMatch(task.prompt, /FUTURE HAND LOCATION|orbit/);
  const framing = structuredClone(ready); framing.plan.shots[0].camera.shotSize = 'wide';
  assert.deepEqual(directorMaterialState(framing).missingShotIds, [shot.id]);
  const motion = structuredClone(ready); motion.plan.shots[0].camera.movement = 'pan-left';
  assert.deepEqual(directorMaterialState(motion).missingShotIds, []);
  const authored = structuredClone(ready); authored.plan.shots[0].startState = 'The man stands at a different doorway.';
  const updated = directorMaterialTasks(authored).find(item => item.shotId === shot.id);
  assert.match(updated.prompt, /EXACT OPENING STATE: The man stands at a different doorway/);
  assert.doesNotMatch(updated.prompt, /Shared scene layout|Prop cup: exists; location table edge/);
});

test('automatic opening uses START cast while later END identities remain canonical video references and manual authority stays intact', () => {
  const p = project(), shot = p.plan.shots[0];
  p.story.characters.push({ id: 'woman', name: 'Woman', appearance: 'A woman in a blue coat.', referenceIds: [] });
  shot.characterIds.push('woman');
  shot.camera = { shotSize: 'medium', angle: 'eye-level', movement: 'static', focusEntityId: 'woman' };
  const man = { id: 'man', position: 'Left of the table', facing: 'Toward doorway', travel: 'none', pose: 'Standing with empty hands' };
  shot.continuity = { groupId: 'table', start: { actors: [man], props: [] },
    end: { actors: [structuredClone(man), { id: 'woman', position: 'Inside the doorway', facing: 'Toward man', travel: 'Into the room', pose: 'Standing with empty hands' }], props: [] },
    transitionReason: 'The woman enters the visible doorway during the shot.' };
  shot.prompt = 'The woman enters through the doorway while the man waits.';
  shot.action = shot.prompt;
  shot.promptProvenance = directorPromptProvenance(shot.prompt, shot.prompt);
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  const before = structuredClone(p), tasks = directorMaterialTasks(p), opening = tasks.find(task => task.shotId === shot.id);
  const portraits = tasks.filter(task => task.kind === 'character');
  assert.deepEqual(portraits.map(task => task.entityId), ['man', 'woman']);
  assert.match(opening.prompt, /EXACT VISIBLE CAST COUNT: 1\. Planned START identities: Man/);
  assert.doesNotMatch(opening.prompt, /Woman: A woman|focus on woman|EXACT VISIBLE CAST COUNT: 2/);
  assert.equal(opening.prompt.includes(shot.action), false, 'the future entrance must not become the image model\'s frame-zero depiction');
  assert.equal(opening.openingAuthority.currentAction, shot.action, 'the full entrance remains available to the independent source/state inspection');
  assert.ok(opening.dependencyTaskIds.includes(portraits[0].id)); assert.equal(opening.dependencyTaskIds.includes(portraits[1].id), false);
  const ready = complete(p), refs = directorShotMaterialReferences(ready, ready.plan.shots[0]);
  assert.deepEqual(refs.filter(ref => ref.role === 'character').map(ref => ref.label), ['Man', 'Woman']);
  assert.deepEqual(ready.plan.shots[0].characterIds, ['man', 'woman']); assert.equal(ready.plan.shots[0].camera.focusEntityId, 'woman');
  assert.deepEqual(p, before);
  const manual = structuredClone(p); manual.plan.shots[0].prompt += ' Human override: show both people in the opening.';
  const authored = directorMaterialTasks(manual).find(task => task.shotId === shot.id);
  assert.match(authored.prompt, /EXACT VISIBLE CAST COUNT: 2/); assert.match(authored.prompt, /focused on Woman/);
  const unknown = structuredClone(p); unknown.plan.shots[0].continuity.start.actors[0].id = 'unknown';
  assert.throws(() => directorMaterialTasks(unknown), /known distinct member of the shot cast/);
});

test('opening inspection version refresh retires only its approval while preserving candidate pixels and generation fingerprints', () => {
  const input = project(); input.materials = { verificationRequired: true, artifacts: [] };
  const ready = complete(input), before = structuredClone(ready), currentTasks = directorMaterialTasks(ready, { includeComplete: true });
  assert.equal(currentTasks.every(task => task.status === 'complete'), true);
  const old = structuredClone(ready);
  for (const artifact of old.materials.artifacts) if (artifact.kind === 'opening') delete artifact.inspection.inspectionVersion;
  const tasks = directorMaterialTasks(old, { includeComplete: true }), pending = tasks.filter(task => task.status !== 'complete');
  assert.deepEqual(pending.map(task => task.kind), ['opening', 'opening']); assert.deepEqual(directorCurrentMaterials(old).map(artifact => artifact.kind), ['character', 'location']);
  for (const task of pending) {
    const original = currentTasks.find(item => item.id === task.id);
    assert.equal(task.fingerprint, original.fingerprint); assert.equal(task.semanticFingerprint, original.semanticFingerprint); assert.equal(task.settingsFingerprint, original.settingsFingerprint);
    assert.equal(task.prompt, original.prompt); assert.equal(task.candidateArtifact.id, original.artifact.id); assert.equal(task.sourceId, original.sourceId); assert.equal(task.promptId, original.promptId); assert.deepEqual(task.candidateArtifact.provenance, original.artifact.provenance);
  }
  assert.ok(tasks.filter(task => task.kind !== 'opening').every(task => task.status === 'complete' && task.artifact.inspection.inspectionVersion === undefined));
  const rechecked = pending.map(task => ({ ...structuredClone(task.candidateArtifact), inspection: { ...task.candidateArtifact.inspection, inspectionVersion: DIRECTOR_OPENING_INSPECTION_VERSION } }));
  const next = { ...old, ...attachDirectorMaterials(old, rechecked) };
  assert.equal(next.materials.artifacts.length, old.materials.artifacts.length); assert.equal(directorMaterialTasks(next).length, 0);
  assert.deepEqual(next.materials.artifacts.map(({ id, sourceId, promptId, fingerprint, provenance }) => ({ id, sourceId, promptId, fingerprint, provenance })), before.materials.artifacts.map(({ id, sourceId, promptId, fingerprint, provenance }) => ({ id, sourceId, promptId, fingerprint, provenance })));
  assert.deepEqual(directorMaterialState(next).readyShotIds, ['catch', 'rest']); assert.deepEqual(ready, before);
});

test('a cached completed opening cannot reuse an accepted observation for a different current requirement fingerprint', () => {
  const input = project(); input.materials = { verificationRequired: true, artifacts: [] };
  const ready = complete(input), before = structuredClone(ready), original = directorMaterialTasks(ready, { includeComplete: true });
  for (const artifact of ready.materials.artifacts) if (artifact.kind === 'opening')
    artifact.inspection.openingStateGate = { expectedMatch: true, acceptedOpeningEvidence: { version: 2, requirementFingerprint: 'stale-requirement-proof' } };
  const tasks = directorMaterialTasks(ready, { includeComplete: true });
  assert.deepEqual(tasks.filter(task => task.status === 'pending').map(task => task.kind), ['opening', 'opening']);
  assert.ok(tasks.filter(task => task.kind !== 'opening').every(task => task.status === 'complete'));
  for (const task of tasks.filter(task => task.kind === 'opening')) {
    const current = original.find(row => row.id === task.id);
    assert.equal(task.fingerprint, current.fingerprint); assert.equal(task.candidateArtifact.sourceId, current.artifact.sourceId);
    assert.deepEqual(task.candidateArtifact.provenance, current.artifact.provenance);
  }
  assert.deepEqual(ready.materials.artifacts.map(row => row.sourceId), before.materials.artifacts.map(row => row.sourceId), 'Stale approval retirement does not remove saved candidate images.');
});

test('explicit camera-visible cast composes a close-up without deleting the other physical scene actor or inferring from focus', () => {
  const p = project(), shot = p.plan.shots[0];
  p.story.characters.push({ id: 'woman', name: 'Erik', appearance: 'An older man in a black coat.', referenceIds: [] });
  p.story.characters[0].name = 'James'; shot.characterIds = ['man', 'woman'];
  const actors = [{ id: 'man', position: 'left of table', facing: 'toward Erik', travel: 'static', pose: 'standing with hands at sides' },
    { id: 'woman', position: 'right of table', facing: 'toward James', travel: 'static', pose: 'standing still' }];
  p.story.continuity = { version: 1, groups: [{ id: 'dialogue-room', locationId: 'room', layout: 'Table between two chairs.', axis: 'Left to right', cameraSide: 'Near side', props: [] }] };
  shot.continuity = { groupId: 'dialogue-room', start: { actors, props: [] }, end: { actors: structuredClone(actors), props: [] }, transitionReason: '' };
  shot.startState = directorContinuityStateText(shot.continuity.start); shot.endState = directorContinuityStateText(shot.continuity.end);
  shot.camera = { shotSize: 'close-up', angle: 'eye-level', movement: 'static', focusEntityId: 'man', frameCast: { startIds: ['man'], endIds: ['man'] } };
  shot.prompt = 'James waits while Erik remains opposite him.'; shot.promptProvenance = directorPromptProvenance(shot.prompt, shot.prompt); shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  const before = structuredClone(p), opening = directorMaterialTasks(p).find(task => task.shotId === shot.id);
  assert.match(opening.prompt, /^A close-up opening shot.*focused on James\. Show James in Room/);
  assert.match(opening.prompt, /EXACT VISIBLE CAST COUNT: 1/); assert.doesNotMatch(opening.prompt, /Actor Erik:|Show James; Erik/);
  assert.deepEqual(opening.openingAuthority.start, shot.continuity.start); assert.deepEqual(opening.openingAuthority.camera.frameCast, shot.camera.frameCast);
  assert.equal(opening.openingAuthority.startState, shot.startState); assert.deepEqual(p, before);
  const overShoulder = structuredClone(p); overShoulder.plan.shots[0].camera.frameCast = { startIds: ['man', 'woman'], endIds: ['man', 'woman'] };
  const shared = directorMaterialTasks(overShoulder).find(task => task.shotId === shot.id);
  assert.match(shared.prompt, /EXACT VISIBLE CAST COUNT: 2/); assert.match(shared.prompt, /Actor Erik:/);
  assert.notEqual(shared.semanticFingerprint, opening.semanticFingerprint);
  const manual = structuredClone(p); manual.plan.shots[0].prompt += '\nHuman override: show James and Erik together.';
  const authored = directorMaterialTasks(manual).find(task => task.shotId === shot.id);
  assert.match(authored.prompt, /EXACT VISIBLE CAST COUNT: 2/); assert.equal(manual.plan.shots[0].prompt, p.plan.shots[0].prompt + '\nHuman override: show James and Erik together.');
});

function sourcePoseProject(action) {
  const p = project(), shot = p.plan.shots[0]; p.plan.shots = [shot]; p.language = 'English';
  p.story.pipeline = 'narrative-first-v1'; p.story.script = action + '\n';
  shot.beatId = 'opening-event'; shot.action = action;
  p.story.storyboard = { sourceRanges: [{ eventId: shot.beatId, startOffset: 0, endOffset: p.story.script.length, sourceText: p.story.script, mode: 'temporal-source-coverage' }] };
  p.story.continuity = { version: 1, groups: [{ id: 'room-state', locationId: 'room', layout: 'A table beside the doorway.', axis: 'Doorway to table.', cameraSide: 'Near side', props: [] }] };
  const start = { actors: [{ id: 'man', position: 'Center', facing: 'Doorway', travel: 'still', pose: 'neutral' }], props: [] };
  shot.continuity = { groupId: 'room-state', start, end: structuredClone(start), transitionReason: '' };
  shot.startState = directorContinuityStateText(start); shot.endState = directorContinuityStateText(start);
  shot.prompt = 'App-owned video prompt.'; shot.promptProvenance = directorPromptProvenance(shot.prompt, shot.prompt); shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  return p;
}

test('opening retains exact source posture for inspection without asking a still model to illustrate the whole event', () => {
  const action = 'A man stands at the doorway with his hands at his sides. The sign reads "Welcome".';
  const p = sourcePoseProject(action), before = structuredClone(p), task = directorMaterialTasks(p).find(item => item.kind === 'opening');
  assert.equal(task.openingAuthority.currentAction, action); assert.deepEqual(task.openingAuthority.sourcePassage, p.story.storyboard.sourceRanges[0]);
  assert.equal(task.openingAuthority.start.actors[0].pose, 'neutral');
  assert.equal(task.prompt.includes(action), false, 'the entire source event belongs in the inspection authority, not the still-image instruction');
  assert.match(task.prompt, /Portraits supply identity; the stated START supplies the current pose and visible cast/);
  const artifact = directorMaterialArtifact(p, task, { id: 'candidate-pixels' }, { promptId: 'native', settings });
  assert.deepEqual(artifact.provenance.openingAuthority, task.openingAuthority); assert.deepEqual(p, before);
  const noSource = structuredClone(p); noSource.story.storyboard.sourceRanges[0].sourceText += ' A forged extra pose.';
  assert.deepEqual(directorOpeningActionAuthority(noSource, noSource.plan.shots[0]), { currentAction: action }, 'nonexact source metadata cannot masquerade as original screenplay authority');
});

test('opening preserves the complete hand transition in authority while rendering only its resolved START', () => {
  const action = 'A man stands with both hands at his sides, then raises his right hand to wave and finally lowers it onto the table.';
  const p = sourcePoseProject(action), shot = p.plan.shots[0];
  shot.continuity.end.actors[0].pose = 'Right hand on the table'; shot.endState = directorContinuityStateText(shot.continuity.end); shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  const task = directorMaterialTasks(p).find(item => item.kind === 'opening');
  assert.equal(task.openingAuthority.currentAction, action); assert.deepEqual(task.openingAuthority.start, shot.continuity.start);
  assert.match(task.prompt, /ready-to-act START instant/); assert.equal(task.prompt.includes(action), false);
  assert.equal(task.prompt.includes('raises his right hand'), false); assert.equal(task.prompt.includes('lowers it onto the table'), false);
  assert.equal(task.prompt.includes(shot.endState), false, 'the complete END ledger is not an opening depiction instruction');
  const manual = structuredClone(p); manual.plan.shots[0].prompt = 'Human opening override: both hands held behind the back. 정확한 인간 지시.';
  assert.equal(directorOpeningActionAuthority(manual, manual.plan.shots[0]), undefined);
  assert.equal(directorMaterialTasks(manual).find(item => item.kind === 'opening').openingAuthority, undefined);
  assert.equal(manual.plan.shots[0].prompt, 'Human opening override: both hands held behind the back. 정확한 인간 지시.');
});

test('opening depiction includes current visible props but keeps future, hidden and off-camera wardrobe in its full archive', () => {
  const p = sourcePoseProject('The man waits at the table, then another person arrives carrying a parcel.'), shot = p.plan.shots[0];
  p.story.characters.push({ id: 'later-actor', name: 'Later guest', appearance: 'A plain coat.', referenceIds: [] });
  shot.characterIds.push('later-actor');
  const props = [
    { id: 'current-cup', description: 'CURRENT VISIBLE CUP', exists: true, visibility: 'visible', ownerId: '', location: 'on the table' },
    { id: 'current-sleeve', description: 'CURRENT VISIBLE SLEEVE', exists: true, visibility: 'visible', ownerId: 'man', location: 'worn by the man' },
    { id: 'future-parcel', description: 'FUTURE ARRIVING PARCEL', exists: false, visibility: 'offscreen', ownerId: 'later-actor', location: 'outside' },
    { id: 'hidden-object', description: 'HIDDEN OBJECT', exists: true, visibility: 'hidden', ownerId: '', location: 'inside a drawer' },
    { id: 'outside-object', description: 'OFFSCREEN OBJECT', exists: true, visibility: 'offscreen', ownerId: '', location: 'outside the room' },
    { id: 'later-coat', description: 'LATER GUEST WARDROBE', exists: true, visibility: 'visible', ownerId: 'later-actor', location: 'worn outside the frame' },
  ];
  p.story.continuity.groups[0].props = props.map(({ id, description }) => ({ id, description }));
  shot.continuity.start.props = props.map(({ description, ...state }) => state);
  shot.startState = directorContinuityStateText(shot.continuity.start);
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  const before = structuredClone(p), task = directorMaterialTasks(p).find(item => item.kind === 'opening');
  assert.match(task.prompt, /CURRENT VISIBLE CUP|CURRENT VISIBLE SLEEVE/);
  assert.doesNotMatch(task.prompt, /FUTURE ARRIVING PARCEL|HIDDEN OBJECT|OFFSCREEN OBJECT|LATER GUEST WARDROBE/);
  assert.deepEqual(task.openingAuthority.start.props, shot.continuity.start.props);
  assert.deepEqual(task.openingAuthority.group.props, p.story.continuity.groups[0].props);
  assert.equal(task.openingAuthority.currentAction, shot.action);
  assert.deepEqual(p, before, 'current-image projection must not remove continuity or source data');
});

test('opening action changes and current inspection revision retire old admission without deleting canonical materials or guide pixels', () => {
  const ready = complete(sourcePoseProject('The man stands with hands at his sides.')), before = structuredClone(ready);
  const original = directorMaterialTasks(ready, { includeComplete: true }).find(task => task.kind === 'opening');
  const prior = structuredClone(ready); prior.materials.artifacts.find(item => item.kind === 'opening').inspection.inspectionVersion = DIRECTOR_OPENING_INSPECTION_VERSION - 1;
  const unchecked = directorMaterialTasks(prior).find(task => task.kind === 'opening');
  assert.equal(unchecked.status, 'pending'); assert.equal(unchecked.candidateArtifact.sourceId, original.sourceId); assert.equal(unchecked.fingerprint, original.fingerprint);
  assert.deepEqual(directorMaterialState(prior).readyShotIds, []);
  const edited = structuredClone(ready); edited.plan.shots[0].action = 'The man initially holds both hands together in front of his waist.';
  const updated = directorMaterialTasks(edited).find(task => task.kind === 'opening');
  assert.notEqual(updated.semanticFingerprint, original.semanticFingerprint); assert.notEqual(updated.fingerprint, original.fingerprint);
  assert.equal(updated.openingAuthority.currentAction, edited.plan.shots[0].action); assert.equal(updated.openingAuthority.sourcePassage, undefined);
  assert.equal(directorCurrentMaterials(edited).filter(item => item.kind !== 'opening').length, 2);
  assert.deepEqual(edited.materials.artifacts, before.materials.artifacts); assert.deepEqual(ready, before);
});

test('material and verification read projections isolate returned pixels and preserve exact nondefault preparation scopes', () => {
  const ready = complete(project()), before = structuredClone(ready);
  const expected = { current: directorCurrentMaterials(ready), state: directorMaterialState(ready), context: directorExecutionVerificationContext(ready) };
  directorWithReviewedProductionSnapshot(ready, snapshot => {
    const current = directorCurrentMaterials(snapshot); current[0].sourceId = 'caller-poison';
    const context = directorExecutionVerificationContext(snapshot); context.story.characters[0].appearance = 'caller-poison';
    context.materials.artifacts[0].sourceId = 'caller-poison';
    const state = directorMaterialState(snapshot); state.readyShotIds.length = 0;
    assert.deepEqual(directorCurrentMaterials(snapshot), expected.current);
    assert.deepEqual(directorExecutionVerificationContext(snapshot), expected.context);
    assert.deepEqual(directorMaterialState(snapshot), expected.state);
    const scoped = directorCurrentMaterials(snapshot, { shotIds: ['catch'] });
    assert.deepEqual(scoped, directorCurrentMaterials(ready, { shotIds: ['catch'] }));
    assert.equal(scoped.some(item => item.shotId === 'rest'), false);
    assert.deepEqual(directorCurrentMaterials(snapshot, { imageSettings: { ...settings, generation: { ...settings.generation, seed: 17 } } }), []);
    assert.deepEqual(directorCurrentMaterials(snapshot), expected.current);
  });
  assert.deepEqual(ready, before);
});

test('large execution history leaves exact material tasks, scoped fingerprints and verification context unchanged', () => {
  const ready = complete(project()), archive = 'immutable past video and QA trace '.repeat(16_000);
  ready.ai = { reviewModelId: 'selected-reviewer', priorRequests: [archive] };
  ready.productionHistory = [{ pastActionId: 'old-action', originalSource: archive }];
  ready.execution = { sourceExecutionProjections: {}, shots: [
    { id: 'catch', promptId: 'prior-take', status: 'complete', takes: [{ qualityReview: { originalEvidence: archive } }] }],
    videoProject: { history: archive }, runShotPlans: { past: archive }, takePlans: { past: archive } };
  const before = structuredClone(ready);
  const full = directorWithReviewedProductionSnapshot(ready, snapshot => ({ current: directorCurrentMaterials(snapshot),
    state: directorMaterialState(snapshot), scoped: directorCurrentMaterials(snapshot, { shotIds: ['rest'] }),
    context: directorExecutionVerificationContext(snapshot) }));
  assert.deepEqual({ current: directorCurrentMaterials(ready), state: directorMaterialState(ready),
    scoped: directorCurrentMaterials(ready, { shotIds: ['rest'] }), context: directorExecutionVerificationContext(ready) }, full);
  assert.deepEqual(ready, before, 'Current source, raw execution history and all inspection artifacts remain untouched.');
});

test('successive material and verification scopes observe revised native sources, pixel reviews, human input and selected reviewers', () => {
  const ready = complete(project()); ready.ai = { reviewModelId: 'reviewer-1' }; ready.comments = [];
  const first = directorExecutionVerificationContext(ready), originalSources = first.materials.artifacts.map(item => item.sourceId);
  const artifact = ready.materials.artifacts.find(item => item.kind === 'opening');
  artifact.sourceId = 'changed-native-source'; artifact.inspection = { passed: false, status: 'pending', sourceHash: 'new-pixels' };
  ready.materials.verificationRequired = true; ready.ai.reviewModelId = 'reviewer-2';
  ready.comments.push({ id: 'human', text: 'Preserve this complete new human direction.' });
  const revised = directorExecutionVerificationContext(ready), state = directorMaterialState(ready);
  assert.deepEqual(first.materials.artifacts.map(item => item.sourceId), originalSources);
  assert.notDeepEqual(revised.materials.artifacts, first.materials.artifacts);
  assert.equal(revised.materials.artifacts.some(item => item.sourceId === 'changed-native-source'), false);
  assert.equal(revised.ai.reviewModelId, 'reviewer-2'); assert.deepEqual(revised.comments, ready.comments);
  assert.ok(state.missingShotIds.includes(artifact.shotId));
  assert.deepEqual(ready.materials.artifacts.find(item => item.id === artifact.id).inspection,
    { passed: false, status: 'pending', sourceHash: 'new-pixels' }, 'A read never replaces pending pixels with an earlier pass.');
});
