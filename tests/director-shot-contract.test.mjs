import test from 'node:test';
import assert from 'node:assert/strict';
import { directorShotsSchema, normalizeDirectorShots, normalizeDirectorPlan, directorShotMessages } from '../backend/director-plan.mjs';
import { directorShotPrompt } from '../backend/director-execution.mjs';
import { directorNoSpeech, directorStructuredPromptCurrent, directorStructuredShotPrompt, normalizeDirectorShotContinuity, directorCameraVisibleActorIds,
  directorContinuityStateText, directorContinuityOpeningText, directorContinuityMotionText, directorNativeShotPrompt } from '../backend/director-shot-contract.mjs';
import { directorReviewMessages, directorReviewScopes } from '../backend/director-review.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

function fixture() {
  const story = { id: 'approved-story', title: 'The letter', synopsis: 'A man notices a letter, then picks it up.', script: 'He notices a letter on the ground. Later he picks it up.',
    bible: 'Keep the same person, coat, gate and letter.', endingPrompt: 'The man holds the letter and smiles.',
    characters: [{ id: 'man', name: '건우', appearance: '검은 코트를 입은 남자.', imagePrompt: 'A neutral full-body man.', referenceIds: [] },
      { id: 'visitor', name: 'Other person', appearance: 'A person in a blue coat.', referenceIds: [] }],
    locations: [{ id: 'garden', name: '정원', description: '조용한 정원과 낮은 나무 문.', imagePrompt: 'An empty garden.', referenceIds: [] }],
    beats: [{ id: 'notice', title: 'Notice', description: 'The man notices the letter.', cause: 'A letter lies beside the gate.', result: 'The man sees the letter on the ground.', characterIds: ['man'], locationId: 'garden', referenceIds: [] }] };
  const item = { id: 'shot-one', title: 'Notice the letter', description: 'He reaches down and picks up the letter.',
    prompt: 'A man in a charcoal coat stops at the garden gate. He kneels, picks up the letter, lifts it and smiles. The camera zooms toward his raised hand.',
    beatId: 'notice', characterIds: ['man'], locationId: 'garden', referenceIds: [],
    startState: 'The man approaches the garden gate. A letter lies on the ground.', action: 'The man stops and notices the letter on the ground.',
    endState: 'The man looks down. The letter remains on the ground.', duration: 4, connection: 'cut',
    dialogue: [], sound: { ambience: 'Soft leaf rustling.', effects: 'Quiet footsteps.', music: 'A gentle instrumental phrase.' },
    camera: { shotSize: 'close-up', angle: 'eye-level', movement: 'slow-push-in', focusEntityId: 'man' } };
  const project = { language: 'English', idea: 'One man notices a letter, then picks it up. No talking.', script: '', style: '따뜻하고 사실적인 영화 스타일.',
    story, targetSeconds: 4, references: [], referenceAnalysis: [], videoSettings: { generateAudio: true } };
  const limits = { story, noSpeech: directorNoSpeech(project), directorStyle: project.style, audioEnabled: true, minSeconds: 4, maxSeconds: 15 };
  const expected = [{ id: item.id, scene: 1, duration: 4 }];
  const normalize = (input = item) => normalizeDirectorShots({ shots: [structuredClone(input)] }, expected, { language: 'English', story, limits, fixedDurations: true, first: true });
  return { story, item, project, limits, expected, normalize };
}

function stillFixture() {
  const f = fixture();
  const state = { actors: [{ id: 'man', position: 'Beside the garden gate', facing: 'Toward the bench', travel: 'still', pose: 'Standing with both hands at his sides' }],
    props: [{ id: 'letter', exists: true, location: 'On the ground beside the gate', ownerId: '', visibility: 'visible' },
      { id: 'mirror', exists: true, location: 'Mounted on the gate wall', ownerId: '', visibility: 'visible' }] };
  f.story.continuity = { groups: [{ id: 'garden-world', locationId: 'garden', layout: 'The gate is beside a wall-mounted mirror, with a cream letter on the ground.',
    axis: 'Gate to bench runs left to right.', cameraSide: 'Near side of the path.',
    props: [{ id: 'letter', description: 'A folded cream letter.', initialState: { ...state.props[0] } },
      { id: 'mirror', description: 'A gold-framed mirror mounted on the gate wall.', initialState: { ...state.props[1] } }] }] };
  for (const prop of f.story.continuity.groups[0].props) delete prop.initialState.id;
  f.story.beats[0].groupId = 'garden-world';
  f.limits.noSpeech = false;
  f.item = { ...f.item, action: 'The camera pans left across the garden. The man remains beside the gate with both hands at his sides.',
    dialogue: [{ characterId: 'man', text: '여기서 기다릴게.', delivery: 'Softly, while remaining in place.' }],
    camera: { shotSize: 'wide', angle: 'eye-level', movement: 'pan-left', focusEntityId: 'man', frameCast: { startIds: ['man'], endIds: ['man'] } },
    continuity: { groupId: 'garden-world', start: structuredClone(state), end: structuredClone(state), transitionReason: 'The view pans across the same garden.' } };
  return f;
}

test('execution-only native projection preserves exact action, speech and complete boundary facts while saved planning stays detailed', () => {
  const f = stillFixture(), before = structuredClone({ story: f.story, item: f.item }), shot = f.normalize(f.item).shots[0];
  const prompt = directorShotPrompt(shot, f.story, true);
  assert.ok(prompt.startsWith('Action:\n' + f.item.action));
  const action = prompt.indexOf(f.item.action), camera = prompt.indexOf('Camera: wide, eye-level, pan-left'), identities = prompt.indexOf('In frame at opening and ending: man'), layout = prompt.indexOf('Setting garden:');
  assert.ok(action < camera && camera < identities && identities < layout);
  assert.equal(prompt.split(f.item.action).length - 1, 1);
  assert.ok(prompt.includes(JSON.stringify(f.item.dialogue[0].text))); assert.ok(prompt.includes(f.item.dialogue[0].delivery));
  assert.ok(prompt.includes(f.story.continuity.groups[0].layout)); assert.ok(prompt.includes(f.story.continuity.groups[0].axis));
  for (const prop of f.story.continuity.groups[0].props) assert.ok(prompt.includes(prop.description));
  for (const actor of shot.continuity.start.actors) for (const key of ['position', 'facing', 'travel', 'pose']) assert.ok(prompt.includes(actor[key]));
  for (const prop of shot.continuity.start.props) assert.ok(prompt.includes(`present at ${prop.location}; ${prop.visibility}`));
  assert.doesNotMatch(prompt, /not held or worn|exact state below|Use their shared|current action once|World state maintained|Participants outside/);
  assert.match(shot.prompt, /World state maintained throughout/); assert.match(shot.prompt, /not held or worn by any actor/);
  assert.ok(prompt.length < shot.prompt.length);
  assert.equal(shot.promptProvenance.rawPrompt, f.item.prompt); assert.ok(directorStructuredPromptCurrent(shot));
  assert.deepEqual({ story: f.story, item: f.item }, before);
});

test('a source-grounded first image describes composition once while the native body hold and real result use physical state', () => {
  const f = stillFixture(), shot = f.normalize(f.item).shots[0], saved = structuredClone(shot);
  const openingEvidence = { version: 3, policy: { mode: 'source-grounded-new-set' },
    actorStates: [{ id: 'man', verdict: 'observed', evidence: 'Centered near the lower edge of the image, toward the image viewer, standing beside the gate with one hand occluded by the coat.' }],
    propStates: [{ id: 'letter', verdict: 'observed', evidence: 'A cream letter is visible near the bottom-left image corner.' }] };
  const compiledOpeningStill = { version: 1, text: 'The man stands beside the garden gate under cool morning light, looking along the path, both hands relaxed at his sides.' };
  const prompt = directorShotPrompt(shot, f.story, true, { openingEvidence, compiledOpeningStill });
  assert.ok(prompt.startsWith('Action:\n' + f.item.action));
  assert.equal(prompt.includes(compiledOpeningStill.text), false);
  const firstFrame = prompt.slice(prompt.indexOf('Actor man in the first frame:'), prompt.indexOf('Actor man keeps'));
  assert.ok(firstFrame.includes(openingEvidence.actorStates[0].evidence));
  assert.equal(prompt.split(openingEvidence.actorStates[0].evidence).length - 1, 1);
  const hold = prompt.slice(prompt.indexOf('Actor man keeps'), prompt.indexOf('Object letter in the first frame:'));
  assert.match(hold, /physical placement and support\/contact relationship as the camera view changes/);
  assert.doesNotMatch(hold, /movement still|pose Standing with both hands/);
  assert.doesNotMatch(hold, /Centered|image viewer|occluded|Toward the bench/);
  assert.equal(prompt.split(openingEvidence.propStates[0].evidence).length - 1, 1);
  assert.match(prompt, /Object letter[^\n]*keeps its opening physical placement and support\/contact relationship as the camera view changes/);
  assert.ok(prompt.includes(JSON.stringify(f.item.dialogue[0].text))); assert.deepEqual(shot, saved);

  const changing = structuredClone(f.item);
  Object.assign(changing.continuity.end.actors[0], { position: 'Beside the bench', facing: 'Toward the wall mirror', travel: 'stopped', pose: 'Right hand holding the letter' });
  Object.assign(changing.continuity.end.props[0], { location: 'In the right hand', ownerId: 'man' });
  const changed = directorShotPrompt(f.normalize(changing).shots[0], f.story, true, { openingEvidence, compiledOpeningStill });
  assert.match(changed, /Actor man changes by ending: position=Beside the bench; facing=Toward the wall mirror; travel=stopped; pose=Right hand holding the letter/);
  assert.match(changed, /Object letter[^\n]*changes by ending: location=In the right hand; ownerId=man/);
  assert.doesNotMatch(changed, /Actor man retains its opening body posture/);
  for (const mode of ['continuity-locked', 'planned-contract-required']) {
    const strict = directorShotPrompt(shot, f.story, true, { openingEvidence: { ...openingEvidence, policy: { mode } }, compiledOpeningStill });
    assert.ok(strict.includes('Actor man at opening and ending: position Beside the garden gate; facing Toward the bench'));
    assert.doesNotMatch(strict, /Source first instant:|Centered near|image viewer|Standing beside the gate/);
  }
  shot.prompt = 'A human-authored whole prompt keeps facing the garden bench throughout this camera pan.';
  assert.equal(directorShotPrompt(shot, f.story, true, { openingEvidence, compiledOpeningStill }), shot.prompt);
});

test('identical START and END render once throughout generation while display state, saved ledger and opening inspection text stay complete', () => {
  const f = stillFixture(), shot = f.normalize(f.item).shots[0], before = structuredClone(shot);
  const state = directorContinuityStateText(shot.continuity.start, { characterIds: shot.characterIds });
  assert.equal(shot.startState, state); assert.equal(shot.endState, state);
  const opening = directorContinuityOpeningText(shot, f.story), motion = directorContinuityMotionText(shot, f.story);
  assert.ok(opening.includes('Exact world state at this opening:\n' + state));
  assert.ok(motion.includes('World state maintained throughout this shot:\n' + state));
  assert.equal(motion.split(state).length - 1, 1); assert.doesNotMatch(motion, /Required resulting world state/);
  for (const row of state.split('\n')) assert.equal(motion.split(row).length - 1, 1, row);
  assert.deepEqual(shot, before);
});

test('changed physical results retain both full boundary states including unchanged objects instead of treating a camera move as stillness', () => {
  const f = stillFixture();
  f.item.action = 'The man picks up the letter with his right hand as the camera pans left.';
  f.item.continuity.end.actors[0].pose = 'Holding the cream letter in his right hand';
  Object.assign(f.item.continuity.end.props[0], { location: 'In the man right hand beside the gate', ownerId: 'man' });
  const shot = f.normalize(f.item).shots[0], before = structuredClone(shot), motion = directorContinuityMotionText(shot, f.story);
  assert.ok(motion.includes('Exact world state at this opening:\n' + shot.startState));
  assert.ok(motion.includes('Required resulting world state:\n' + shot.endState));
  assert.doesNotMatch(motion, /World state maintained throughout/);
  assert.ok(motion.includes('not held or worn by any actor')); assert.ok(motion.includes('physically held/carried/worn by man'));
  const unchangedMirror = directorContinuityStateText({ actors: [], props: [shot.continuity.start.props[1]] });
  assert.equal(motion.split(unchangedMirror).length - 1, 2);
  assert.deepEqual(shot, before);
});

test('a source-owned scripted fade remains the closing action rather than preceding an extra summary event', () => {
  const f = fixture(), action = 'The camera moves slowly toward the man. The room fades to black. A distant clock chimes.';
  const story = { ...f.story, pipeline: 'narrative-first-v1', script: action,
    storyboard: { sourceRanges: [{ eventId: 'notice', mode: 'temporal-source-coverage', startOffset: 0, endOffset: action.length, sourceText: action }] } };
  const summary = 'The man stands alone with the truth revealed.';
  const prompt = directorStructuredShotPrompt({ ...f.item, action }, story, { finalOutcome: summary });
  assert.ok(prompt.indexOf(summary) < prompt.indexOf('Only main action: ' + action));
  assert.ok(prompt.indexOf('Only main action: ' + action) < prompt.indexOf('Camera:'));
  assert.ok(prompt.indexOf('Camera:') < prompt.indexOf('Visible character identities:'));
  assert.doesNotMatch(prompt, /Final outcome:/);
  assert.match(prompt, /room fades to black\. A distant clock chimes\./);
  const authored = directorStructuredShotPrompt({ ...f.item, action: 'An authored alternative closing.' }, story, { finalOutcome: summary });
  assert.match(authored, /Final outcome: The man stands alone/);
  const native = directorNativeShotPrompt({ ...f.item, action }, story, { finalOutcome: summary });
  assert.ok(native.startsWith('Action:\n' + action));
  assert.doesNotMatch(native, /The man stands alone|Final result:/, 'The outcome summary cannot append a post-fade event.');
});

test('native state projection distinguishes boundary snapshots from within-shot actions and preserves entrants, exits and custody changes', () => {
  const f = stillFixture();
  f.item.action = 'The visitor enters. The man lifts the letter, reads it and returns it to the ground.';
  f.item.continuity.end.actors.push({ id: 'visitor', position: 'Beside the gate', facing: 'Toward the man', travel: 'still', pose: 'Standing with empty hands' });
  f.item.characterIds.push('visitor'); f.item.camera.frameCast.endIds.push('visitor');
  const shot = f.normalize(f.item).shots[0], before = structuredClone({ shot, story: f.story });
  const native = directorShotPrompt(shot, f.story, false);
  assert.ok(native.startsWith('Action:\n' + f.item.action));
  assert.match(native, /In frame: opening man; ending man, visitor/);
  assert.match(native, /Actor visitor: before outside this physical scene; after position Beside the gate/);
  assert.match(native, /Object letter \(A folded cream letter\.\) at opening and ending: present at On the ground beside the gate; visible/);
  assert.doesNotMatch(native, /throughout|not held or worn/, 'Equal endpoints do not prohibit a temporary pickup or imply fixed visibility at every frame.');
  const exited = structuredClone(shot); exited.continuity.start.actors.push(exited.continuity.end.actors.pop());
  exited.action = 'The visitor walks away through the garden gate.';
  exited.camera.frameCast.startIds.push('visitor'); exited.camera.frameCast.endIds.pop();
  delete exited.continuity.stateDigest;
  assert.match(directorNativeShotPrompt(exited, f.story), /Actor visitor: before position Beside the gate.*after outside this physical scene/);
  assert.deepEqual({ shot, story: f.story }, before);
});

test('native projection never truncates source action or hand edits and keeps full manual prompts byte-exact with audio enabled', () => {
  const f = fixture(), action = '  Exact action: ' + 'The man walks past the gate without touching the letter. '.repeat(110) + '\nOriginal closing.  ';
  const shot = f.normalize().shots[0];
  const native = directorNativeShotPrompt({ ...shot, action }, f.story, { audioEnabled: false });
  assert.ok(native.startsWith('Action:\n' + action + '\nCamera:'));
  assert.equal(native.split(action).length - 1, 1); assert.ok(action.length > 4000);
  const manual = '  Human whole prompt <Picture 1> / 한글 원문\nSpeak differently and end in silence.  ';
  const edited = { ...shot, prompt: manual, dialogue: [{ characterId: 'man', text: 'Stale AI dialogue', delivery: 'Loudly.' }] };
  assert.equal(directorShotPrompt(edited, f.story, true, { noSpeech: true, finalOutcome: 'Obsolete final outcome.' }), manual);
  assert.equal(edited.promptProvenance.rawPrompt, shot.promptProvenance.rawPrompt);
});

test('a speech-free automatic shot keeps its background audio while later scripted speech follows the independent spoken language', () => {
  const f = fixture(), shot = f.normalize().shots[0], before = structuredClone(shot);
  const quiet = directorShotPrompt(shot, f.story, true, { spokenLanguage: 'Korean' });
  assert.match(quiet, /This shot has no dialogue or narration/);
  assert.match(quiet, /instrumental music only; no spoken words or vocals/);
  assert.match(quiet, /Soft leaf rustling|Quiet footsteps/);
  assert.doesNotMatch(quiet, /Spoken-language preference/);
  assert.doesNotMatch(directorShotPrompt(shot, f.story, false), /This shot has no dialogue|Spoken-language preference|Ambient sound:/);
  assert.deepEqual(shot, before);

  const spoken = stillFixture(), speakingShot = spoken.normalize(spoken.item).shots[0];
  const korean = directorShotPrompt(speakingShot, spoken.story, true, { spokenLanguage: 'Korean' });
  assert.match(korean, /Spoken-language preference: Korean/);
  assert.ok(korean.includes(JSON.stringify(spoken.item.dialogue[0].text)));
  assert.doesNotMatch(korean, /This shot has no dialogue/);
  assert.match(directorShotPrompt(speakingShot, spoken.story, true), /Spoken-language preference: English/);
  const prohibited = directorShotPrompt(speakingShot, spoken.story, true, { spokenLanguage: 'Korean', noSpeech: true });
  assert.match(prohibited, /No dialogue, spoken words/);
  assert.doesNotMatch(prohibited, /Spoken-language preference|여기서 기다릴게/);
});

test('Korean speech preference survives structured authoring and saved-plan rebuild without translating the exact line', () => {
  const f = stillFixture(); f.limits.spokenLanguage = 'Korean'; f.project.spokenLanguage = 'Korean'; f.project.idea = 'The man speaks beside the garden gate.';
  const plan = f.normalize(f.item), shot = plan.shots[0];
  assert.match(shot.prompt, /Spoken-language preference: Korean/);
  const rebuilt = normalizeDirectorPlan({ ...plan, storyId:f.story.id }, [], {}, f.project).shots[0];
  assert.match(rebuilt.prompt, /Spoken-language preference: Korean/);
  assert.ok(rebuilt.prompt.includes(JSON.stringify(f.item.dialogue[0].text)));
  assert.equal(directorStructuredPromptCurrent(rebuilt), true);
});

test('screenplay voiceover and offscreen abbreviations remain valid exact delivery directions', () => {
  for (const delivery of ['V.O.', 'O.S.', 'O.C.', 'VO']) {
    const f=stillFixture(); f.item.dialogue=[{characterId:'',text:'The final pose.',delivery}];
    const shot=f.normalize(f.item).shots[0];
    assert.equal(shot.dialogue[0].delivery,delivery);
    assert.match(directorShotPrompt(shot,f.story,true),/The final pose/);
  }
});

test('complete known actor rows may enter at END or exit after START with an explicit visible transition, and the next shot inherits the exact endpoint', () => {
  const f = fixture(), story = { ...f.story, continuity: { groups: [{ id: 'garden-world', locationId: 'garden', layout: 'Gate and bench.', axis: 'Gate to bench.', cameraSide: 'Near side', props: [] }] } };
  story.beats[0].groupId = 'garden-world';
  const actor = id => ({ id, position: id === 'man' ? 'Beside the gate' : 'At the gate opening', facing: 'Toward the bench', travel: 'none', pose: 'Standing' });
  const shot = { ...f.item, characterIds: ['man', 'visitor'] };
  for (const mode of ['entrance', 'exit']) {
    const start = { actors: mode === 'entrance' ? [actor('man')] : [actor('man'), actor('visitor')], props: [] };
    const end = { actors: mode === 'entrance' ? [actor('man'), actor('visitor')] : [actor('man')], props: [] };
    const value = { groupId: 'garden-world', start, end, transitionReason: mode === 'entrance' ? 'The visitor becomes visible as the gate opens.' : 'The visitor walks out through the gate.' };
    const before = structuredClone(value), normalized = normalizeDirectorShotContinuity(value, shot, story, { output: true });
    assert.deepEqual(normalized.start.actors, start.actors); assert.deepEqual(normalized.end.actors, end.actors); assert.deepEqual(value, before);
    const previousShot = { ...shot, continuity: normalized }, following = { ...shot, characterIds: end.actors.map(row => row.id) };
    const reset = structuredClone(end); reset.actors[0].position = 'An obsolete original portrait position';
    const next = normalizeDirectorShotContinuity({ groupId: 'garden-world', start: reset, end: structuredClone(end), transitionReason: '' }, following, story, { output: true, previousShot });
    assert.deepEqual(next.start, normalized.end, 'The app retains the actual planned endpoint rather than a writer reset.');
    const actionOwnsTransition = normalizeDirectorShotContinuity({ ...value, transitionReason: '' }, { ...shot,
      action: mode === 'entrance' ? 'The visitor enters through the opening gate.' : 'The visitor walks out through the gate.' }, story, { output: true });
    assert.deepEqual(actionOwnsTransition.end, normalized.end, 'The complete within-shot action owns its entrance/exit without a redundant reason echo.');
  }
  const missing = { groupId: 'garden-world', start: { actors: [actor('man')], props: [] }, end: { actors: [actor('man')], props: [] }, transitionReason: 'No visitor is shown.' };
  assert.throws(() => normalizeDirectorShotContinuity(missing, shot, story, { output: true }), /every visible actor in at least one boundary/);
  assert.throws(() => normalizeDirectorShotContinuity({ ...missing, end: { actors: [actor('unknown')], props: [] } }, shot, story, { output: true }), /known story actor/);
  assert.throws(() => normalizeDirectorShotContinuity({ ...missing, end: { actors: [{ id: 'visitor', position: 'At the gate' }], props: [] } }, shot, story, { output: true }), /actor facing/);
});

test('only a source-owned first or new-set START derives absent-holder visibility without rewriting global or manual physical states', () => {
  const f = stillFixture(), group = f.story.continuity.groups[0];
  const pending = { id: 'blue-coat', exists: true, location: 'On the visitor body', ownerId: 'visitor', visibility: 'visible' };
  const hidden = { id: 'hidden-pocket', exists: true, location: 'Inside the visitor pocket', ownerId: 'visitor', visibility: 'hidden' };
  for (const prop of [pending, hidden]) {
    const { id, ...initialState } = prop;
    group.props.push({ id, description: id, initialState });
    f.item.continuity.start.props.push(structuredClone(prop));
    f.item.continuity.end.props.push({ ...prop, visibility: prop.visibility === 'visible' ? 'offscreen' : prop.visibility });
  }
  const before = structuredClone({ story: f.story, item: f.item });
  const normalize = options => normalizeDirectorShotContinuity(f.item.continuity, f.item, f.story, { output: true, ...options });
  const source = normalize({ sourceOwnedPropPresence: true });
  assert.deepEqual(source.start.props.find(prop => prop.id === pending.id), { ...pending, visibility: 'offscreen' });
  assert.deepEqual(source.start.props.find(prop => prop.id === hidden.id), hidden);
  assert.deepEqual(source.start.props.slice(0, 2), f.item.continuity.start.props.slice(0, 2), 'Unheld set objects keep their exact state.');
  assert.deepEqual(normalize({}).start.props.find(prop => prop.id === pending.id), pending, 'Manual/global initial states are not reclassified.');
  const prior = { ...f.item, continuity: { ...structuredClone(source), end: structuredClone(f.item.continuity.start) } };
  assert.deepEqual(normalize({ sourceOwnedPropPresence: true, previousShot: prior }).start, prior.continuity.end,
    'An inherited physical END keeps its exact visibility/custody even when its owner is outside the actor crop.');
  const otherSetPrior = { continuity: { groupId: 'other-world', start: { actors: [], props: [] }, end: { actors: [], props: [] } } };
  const newSet = normalize({ sourceOwnedPropPresence: true, previousShot: otherSetPrior });
  assert.deepEqual(newSet.start.props.find(prop => prop.id === pending.id), { ...pending, visibility: 'offscreen' });
  assert.deepEqual({ story: f.story, item: f.item }, before);
});

test('new managed AI prompts execute only their authoritative action and retain contradictory drafts solely as source provenance', () => {
  const f = fixture(), original = structuredClone(f.item), shot = f.normalize().shots[0];
  assert.equal(shot.promptProvenance.rawPrompt, f.item.prompt); assert.ok(directorStructuredPromptCurrent(shot));
  assert.equal(shot.description, shot.action); assert.match(shot.prompt, /Only main action: The man stops and notices/);
  assert.match(shot.prompt, /letter remains on the ground/); assert.match(shot.prompt, /Camera: close-up, eye-level, slow-push-in/);
  assert.doesNotMatch(shot.prompt, /kneels|picks up|lifts it|raised hand|[가-힣]/u);
  const runtime = directorShotPrompt(shot, f.story, true, { noSpeech: true });
  assert.doesNotMatch(runtime, /kneels|picks up|lifts it|raised hand|[가-힣]/u); assert.match(runtime, /Soft leaf rustling/); assert.match(runtime, /Quiet footsteps/);
  assert.deepEqual(f.item, original);
});

test('a full bounded AI source receipt leaves final-outcome room in the separately compiled prompt without clipping either value', () => {
  const f = fixture(), raw = 'The man approaches the gate. '.repeat(150).slice(0, 4000);
  const shot = normalizeDirectorShots({ shots: [{ ...f.item, prompt: raw }] }, f.expected, { language: 'English', story: f.story, limits: f.limits,
    fixedDurations: true, first: true, finalShotId: f.item.id, endingPrompt: f.story.endingPrompt }).shots[0];
  assert.equal(shot.promptProvenance.rawPrompt, raw); assert.equal(raw.length, 4000);
  assert.match(shot.prompt, /Final outcome: The man holds the letter and smiles/); assert.ok(shot.prompt.length <= 4000);
});

test('compiled pickup, carry and put-down prompts preserve ownerId storage while exact states govern placement and physical custody', () => {
  const f = fixture(), appearance = 'A folded cream letter lying beside the garden gate';
  const physical = (position, location, ownerId) => ({ actors: [{ id: 'man', position, facing: 'Toward the bench', travel: 'none',
    pose: ownerId ? 'Holding the cream letter in his right hand' : 'Standing with empty hands' }],
  props: [{ id: 'letter', exists: true, location, ownerId, visibility: 'visible' }] });
  const states = [physical('Beside the garden gate', 'On the ground beside the gate', ''),
    physical('Beside the garden gate', 'In the man right hand beside the gate', 'man'),
    physical('Beside the bench', 'In the man right hand beside the bench', 'man'),
    physical('Beside the bench', 'On the bench', '')];
  const events = [
    { id: 'pickup', action: 'The man lifts the letter from the ground into his right hand.', result: 'The man holds the letter beside the gate.' },
    { id: 'carry', action: 'The man carries the letter in his right hand from the gate to the bench.', result: 'The man stands beside the bench holding the letter.' },
    { id: 'put-down', action: 'The man places the letter from his right hand onto the bench and withdraws his empty hand.', result: 'The letter rests on the bench, unheld.' },
  ];
  const story = { ...f.story, script: events.map(event => event.action).join(' '), endingPrompt: 'The letter rests on the bench beside the man.',
    beats: events.map(event => ({ ...event, description: event.action, characterIds: ['man'], locationId: 'garden', groupId: 'garden-world' })),
    continuity: { objective: 'Move the letter from the ground to the bench.', groups: [{ id: 'garden-world', locationId: 'garden',
      layout: 'The gate is on the left and the bench is on the right, joined by a clear path.',
      axis: 'Gate to bench runs left to right.', cameraSide: 'Near side of the path.',
      props: [{ id: 'letter', description: appearance, initialState: { exists: true, location: 'On the ground beside the gate', ownerId: '', visibility: 'visible' } }] }] } };
  const inputs = events.map((event, index) => ({ ...structuredClone(f.item), id: event.id, beatId: event.id, title: event.id,
    description: event.action, prompt: event.action, action: event.action, startState: 'The man starts this physical action.', endState: event.result,
    connection: index ? 'continue' : 'cut', continuity: { groupId: 'garden-world', start: states[index], end: states[index + 1], transitionReason: '' } }));
  const before = structuredClone({ story, inputs });
  const shots = normalizeDirectorShots({ shots: inputs }, events.map(event => ({ id: event.id, duration: 4 })), {
    language: 'English', story, limits: { ...f.limits, story }, fixedDurations: true, first: true,
  }).shots;
  const unheldGround = 'Prop letter: exists; location On the ground beside the gate; not held or worn by any actor; visible.';
  const heldAtGate = 'Prop letter: exists; location In the man right hand beside the gate; physically held/carried/worn by man; visible.';
  const heldAtBench = 'Prop letter: exists; location In the man right hand beside the bench; physically held/carried/worn by man; visible.';
  const unheldBench = 'Prop letter: exists; location On the bench; not held or worn by any actor; visible.';
  assert.ok(shots[0].startState.includes(unheldGround)); assert.ok(shots[0].endState.includes(heldAtGate));
  assert.ok(shots[1].startState.includes(heldAtGate)); assert.ok(shots[1].endState.includes(heldAtBench));
  assert.ok(shots[2].startState.includes(heldAtBench)); assert.ok(shots[2].endState.includes(unheldBench));
  assert.deepEqual(shots.map(shot => [shot.continuity.start.props[0].ownerId, shot.continuity.end.props[0].ownerId]), [['', 'man'], ['man', 'man'], ['man', '']]);
  assert.notEqual(shots[1].continuity.start.props[0].location, shots[1].continuity.end.props[0].location);
  for (const [index, shot] of shots.entries()) {
    assert.ok(directorStructuredPromptCurrent(shot));
    assert.ok(shot.prompt.includes('Prop letter identity/appearance: ' + appearance));
    assert.ok(shot.prompt.includes('Its actual location and physical holding are specified by the exact state below.'));
    assert.ok(shot.prompt.includes('Exact world state at this opening:\n' + shot.startState));
    assert.ok(shot.prompt.includes('Required resulting world state:\n' + shot.endState));
    assert.ok(shot.prompt.includes('Only main action: ' + events[index].action));
    assert.doesNotMatch(shot.prompt, /\bowner (?:none|man)\b/);
    assert.equal(shot.continuity.start.props[0].heldBy, undefined);
    assert.equal(shot.continuity.end.props[0].heldBy, undefined);
    const runtime = directorShotPrompt(shot, story, false);
    assert.ok(runtime.startsWith('Action:\n' + events[index].action));
    for (const state of [shot.continuity.start, shot.continuity.end]) {
      for (const actor of state.actors) for (const key of ['position', 'facing', 'travel', 'pose']) assert.ok(runtime.includes(actor[key]));
      for (const prop of state.props) {
        assert.ok(runtime.includes(prop.location)); assert.ok(runtime.includes(prop.visibility));
        assert.ok(runtime.includes(prop.ownerId ? 'held/carried/worn by ' + prop.ownerId : 'resting freely'));
      }
    }
    assert.ok(runtime.includes(appearance));
  }
  assert.deepEqual({ story, inputs }, before);
});

test('optional camera enums cannot carry a future action or focus an absent entity', () => {
  const f = fixture(), schema = directorShotsSchema(f.expected, null, f.limits);
  assert.equal(schema.properties.shots.items.required.includes('camera'), false);
  const transport = structuredClone(f.item); delete transport.referenceIds;
  const missing = structuredClone(transport); delete missing.camera;
  validateLocalAiOutput({ shots: [missing] }, schema); assert.equal(f.normalize(missing).shots[0].camera.movement, 'static');
  for (const camera of [{ ...f.item.camera, movement: 'pick up the letter' }, { ...f.item.camera, nextAction: 'Lift the letter.' }]) {
    assert.throws(() => validateLocalAiOutput({ shots: [{ ...transport, camera }] }, schema), { code: 'invalid-ai-output' });
    assert.throws(() => f.normalize({ ...f.item, camera }), error => error.retryableOutput === true);
  }
  assert.throws(() => f.normalize({ ...f.item, camera: { ...f.item.camera, focusEntityId: 'visitor' } }), error => error.retryableOutput === true && /visible character/.test(error.message));
});

test('explicit camera boundaries are optional for existing plans and do not override a manual whole prompt', () => {
  const f = fixture(), schema = directorShotsSchema(f.expected, null, f.limits), cameraSchema = schema.properties.shots.items.properties.camera;
  assert.equal(cameraSchema.required.includes('frameCast'), false);
  const legacy = f.normalize().shots[0];
  assert.equal(legacy.camera.frameCast, undefined); assert.deepEqual(directorCameraVisibleActorIds(legacy, 'start'), ['man']);
  const shot = f.normalize({ ...f.item, camera: { ...f.item.camera, frameCast: { startIds: ['man'], endIds: ['man'] } } }).shots[0];
  assert.deepEqual(shot.camera.frameCast, { startIds: ['man'], endIds: ['man'] });
  assert.match(shot.prompt, /Scene character identities: man/); assert.match(shot.prompt, /Camera-visible identities at opening: man/);
  const wholePrompt = 'Human authored whole prompt: show only the empty garden, while the man speaks offscreen. 한글 지시도 그대로.';
  const value = { ...f.story, shots: [{ ...shot, prompt: wholePrompt }] };
  const saved = normalizeDirectorPlan(value, [], {}, { ...f.project, plan: { ...f.story, shots: [shot] } }).shots[0];
  assert.equal(saved.prompt, wholePrompt); assert.equal(directorStructuredPromptCurrent(saved), false);
  assert.equal(directorShotPrompt(saved, f.story, false), wholePrompt, 'A manual whole prompt is returned byte-for-byte without the automatic compiler.');
  assert.deepEqual(saved.camera.frameCast, shot.camera.frameCast, 'retained camera metadata does not rewrite the authored whole prompt');
  const unknown = { ...f.item, camera: { ...f.item.camera, frameCast: { startIds: ['unknown'], endIds: ['man'] } } };
  assert.throws(() => f.normalize(unknown), error => error.retryableOutput === true && /known story actor/.test(error.message));
  const duplicate = { ...f.item, camera: { ...f.item.camera, frameCast: { startIds: ['man', 'man'], endIds: ['man'] } } };
  assert.throws(() => f.normalize(duplicate), error => error.retryableOutput === true);
});

test('explicit English and Korean no-speech briefs constrain dialogue without disabling generated ambience', () => {
  for (const text of ['No talking.', 'No dialogue.', 'Without narration.', 'Do not include spoken words.', 'A silent film.', '대사 없이 정원을 걷는다.', '아무도 말하지 않는다.', '무대사 영상.',
    'In the opening he walks, but the entire film has no dialogue.', '첫 장면에서 걷고 영화 전체는 대사 없음.']) assert.equal(directorNoSpeech({ idea: text }), true, text);
  for (const text of ['He pauses silently, then says hello.', 'No talking while the cup moves, then he speaks.', 'No speech during this shot.', 'No dialogue in the opening.', 'The first shot has no dialogue while he walks.',
    'In the opening, no dialogue. In the last shot he says hello.', 'During this shot, do not include speech; later he speaks.', 'Opening shot: no dialogue. Finale: she speaks.', '첫 장면에서는 대사 없이 걷고 마지막 장면에서 인사한다.', '이번 샷은 무대사, 다음 샷에서 인사한다.']) assert.equal(directorNoSpeech({ idea: text }), false, text);
  assert.equal(directorNoSpeech({ idea: 'He greets a friend.', story: { bible: 'No dialogue in the opening.', script: 'No dialogue.' } }), false);
  const f = fixture(), schema = directorShotsSchema(f.expected, null, f.limits), spoken = { ...f.item, dialogue: [{ characterId: 'man', text: "It's for me...", delivery: 'Warmly.' }] };
  assert.equal(schema.properties.shots.items.properties.dialogue.maxItems, 0);
  assert.throws(() => validateLocalAiOutput({ shots: [spoken] }, schema), { code: 'invalid-ai-output' });
  assert.throws(() => f.normalize(spoken), error => error.retryableOutput === true && /forbids speech/.test(error.message));
  const shot = f.normalize().shots[0], runtime = directorShotPrompt(shot, f.story, true, { noSpeech: true });
  assert.match(runtime, /No dialogue, spoken words/); assert.match(runtime, /Ambient sound: Soft leaf rustling/); assert.match(runtime, /Music direction: A gentle instrumental phrase/);
  assert.doesNotMatch(directorShotPrompt(shot, f.story, false, { noSpeech: true }), /Ambient sound:|Sound effects:|Music direction:/);
});

test('manual prompt edits retain exact prose and clear only the compiler digest while state edits rebuild the visible canonical prompt', () => {
  const f = fixture(), shot = f.normalize().shots[0], plan = { ...f.story, storyId: f.story.id, shots: [shot] };
  const manual = structuredClone(plan); manual.shots[0].prompt = 'The man circles the gate and does not touch the letter. Use a locked-off wide shot.';
  manual.shots[0].description = 'My deliberate manual description.';
  const saved = normalizeDirectorPlan(manual, [], {}, f.project), source = saved.shots[0].promptProvenance;
  assert.equal(saved.shots[0].prompt, manual.shots[0].prompt); assert.equal(saved.shots[0].description, manual.shots[0].description);
  assert.equal(source.rawPrompt, shot.promptProvenance.rawPrompt); assert.equal('promptDigest' in source, false);
  assert.equal(directorShotPrompt(saved.shots[0], f.story, false), manual.shots[0].prompt);
  const changed = structuredClone(plan); changed.shots[0].action = 'The man takes a step backward without touching the letter.';
  changed.shots[0].camera.movement = 'tracking';
  const rebuilt = normalizeDirectorPlan(changed, [], {}, f.project).shots[0];
  assert.match(rebuilt.prompt, /Only main action: The man takes a step backward/); assert.match(rebuilt.prompt, /Camera: close-up, eye-level, tracking/);
  assert.doesNotMatch(rebuilt.prompt, /Only main action: The man stops and notices/); assert.ok(directorStructuredPromptCurrent(rebuilt));
  assert.equal(rebuilt.promptProvenance.rawPrompt, shot.promptProvenance.rawPrompt);
  const oldPlan = { ...f.story, shots: [{ ...f.item, camera: undefined }] }, before = structuredClone(oldPlan);
  assert.equal(normalizeDirectorPlan(oldPlan, [], {}, f.project).shots[0].prompt, f.item.prompt); assert.deepEqual(oldPlan, before);
});

test('manual cast and location edits clear only the same stored camera focus while newly submitted invalid focus remains rejected', () => {
  const f = fixture(), original = { ...f.story, shots: [f.normalize().shots[0]] }, project = { ...f.project, plan: original };
  const withoutCast = structuredClone(original); withoutCast.shots[0].characterIds = [];
  const saved = normalizeDirectorPlan(withoutCast, [], {}, project).shots[0];
  assert.deepEqual(saved.camera, { ...original.shots[0].camera, focusEntityId: '' });
  assert.ok(directorStructuredPromptCurrent(saved)); assert.doesNotMatch(saved.prompt, /framed on identity man/);
  assert.equal(original.shots[0].camera.focusEntityId, 'man'); assert.equal(withoutCast.shots[0].camera.focusEntityId, 'man');
  const placePlan = { ...f.story, shots: [f.normalize({ ...f.item, camera: { ...f.item.camera, focusEntityId: 'garden' } }).shots[0]] };
  const withoutLocation = structuredClone(placePlan); withoutLocation.shots[0].locationId = '';
  assert.equal(normalizeDirectorPlan(withoutLocation, [], {}, { ...f.project, plan: placePlan }).shots[0].camera.focusEntityId, '');
  const invalid = structuredClone(withoutCast); invalid.shots[0].camera.focusEntityId = 'visitor';
  assert.throws(() => normalizeDirectorPlan(invalid, [], {}, project), error => error.statusCode === 400 && /visible character/.test(error.message));
  const newInvalid = structuredClone(original); newInvalid.shots[0].camera.focusEntityId = 'visitor';
  assert.throws(() => normalizeDirectorPlan(newInvalid, [], {}, project), error => error.statusCode === 400 && /visible character/.test(error.message));
});

test('8k writing repairs and reviews inspect the effective full prompt without duplicating its raw source receipt', () => {
  const f = fixture(), shot = f.normalize({ ...f.item, prompt: 'RAW SOURCE ONLY: ' + 'camera and draft narrative '.repeat(120) }).shots[0];
  const plan = { ...f.story, shots: [shot] }, scene = { id: 'scene-one', scene: 1, title: 'Notice', description: 'Notice the letter.', beat: f.story.beats[0], shots: f.expected };
  const comments = [{ id: 'comment-one', text: 'Use a slower camera.' }];
  const messages = directorShotMessages(f.project, f.story, scene, null, { currentShots: [shot], comments, limits: f.limits });
  const data = JSON.parse(messages[1].content);
  assert.equal(data.currentShots[0].prompt, undefined); assert.deepEqual(data.currentShots[0].camera, shot.camera);
  for (const key of ['startState', 'action', 'endState', 'characterIds', 'locationId', 'dialogue', 'sound']) assert.deepEqual(data.currentShots[0][key], shot[key]);
  assert.equal('promptProvenance' in data.currentShots[0], false); assert.doesNotMatch(messages[1].content, /RAW SOURCE ONLY/);
  const edited = structuredClone(shot); edited.prompt = 'My full authored prompt puts the subject beside the gate and keeps the letter sealed.';
  const manual = normalizeDirectorPlan({ ...plan, shots: [edited] }, [], {}, { ...f.project, plan }).shots[0];
  const manualRequest = JSON.parse(directorShotMessages(f.project, f.story, scene, null, { currentShots: [manual], comments, limits: f.limits })[1].content);
  assert.equal(manualRequest.currentShots[0].prompt, edited.prompt); assert.equal('promptProvenance' in manualRequest.currentShots[0], false);
  assert.match(manualRequest.instruction, /authored whole-prompt direction.*preserve its facts/); assert.match(manualRequest.instruction, /never discarded AI source prose/);
  const scopes = directorReviewScopes(f.project, plan, { contextTokens: 8192, maxTokens: 2400, paged: true });
  for (const scope of scopes) { assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget); assert.doesNotMatch(directorReviewMessages(f.project, plan, undefined, scope)[1].content, /RAW SOURCE ONLY/); }
});
