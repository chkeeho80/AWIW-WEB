import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorH3NativeShotPrompt, DIRECTOR_H3_NATIVE_PROMPT_VERSION } from '../backend/director-h3-native-prompt.mjs';
import { directorPromptProvenance, directorTimelineProvenance, directorTimelineCurrent, directorTimedDirectionReview } from '../backend/director-shot-contract.mjs';
import { directorShotTimelineBoundaries } from '../backend/director-shot-timeline.mjs';
import { normalizeDirectorSourceRoles } from '../backend/director-source-roles.mjs';
import { directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';
import { DIRECTOR_OPENING_INSPECTION_VERSION } from '../backend/director-materials.mjs';
import { directorOpeningRequirementFingerprint, directorOpeningRequirementPolicy, directorApprovedOpeningEvidence, directorOpeningRequirementContext } from '../backend/director-opening-requirements.mjs';
import { directorGeneratedStoryScriptDigest, directorGeneratedStoryInputAuthorityDigest, directorGeneratedStorySourceCurrent } from '../backend/director-story.mjs';
import { bindDirectorOpeningProofFixture } from './helpers/director-opening-criteria-fixture.mjs';
import { createDirectorShotExecutionProjection, directorShotExecutionProjectionInput, directorShotExecutionProjectionScope, directorShotExecutionProjectionCurrent, directorShotExecutionProjectionLanguageInput } from '../backend/director-shot-execution-projection.mjs';
import { directorSourceRoleCueReply } from './helpers/director-source-roles-fixture.mjs';
import { bindReviewedProductionFixture } from './helpers/director-reviewed-production-fixture.mjs';

const copy = value => structuredClone(value);
function fixture({ animal = false, empty = false, action = 'Mara waits beside the bench.', dialogue = [] } = {}) {
  const id = animal ? 'actor_biscuit_raw_id' : 'actor_mara_raw_id', name = animal ? 'Biscuit' : 'Mara';
  const actor = { presence: 'in-scene', position: animal ? 'on the sled' : 'beside the bench', facing: 'toward the path', travel: 'none', pose: animal ? 'sitting' : 'standing' };
  const prop = { id: 'prop_raw_id', exists: true, location: animal ? 'under Biscuit' : 'on the bench', ownerId: animal ? id : '', visibility: 'visible' };
  const actors = empty ? {} : { [id]: actor }, props = empty ? [] : [prop];
  const shot = { id: 'current-shot', beatId: 'current-event', duration: 10, action, dialogue, connection: 'cut',
    characterIds: empty ? [] : [id], locationId: 'location_raw_id', prompt: 'Saved exact automatic contract',
    camera: { shotSize: 'wide', angle: 'eye-level', movement: 'pan-left', focusEntityId: 'location_raw_id' },
    continuity: { groupId: 'physical-set', cameraSide: 'near side', start: { actors: Object.entries(actors).map(([id, actor]) => ({ id, ...actor })), props: copy(props) },
      end: { actors: Object.entries(actors).map(([id, actor]) => ({ id, ...actor })), props: copy(props) }, transitionReason: '' } };
  shot.timeline = { version: 1, duration: 10, opening: { actors: copy(actors), props: copy(props) },
    sourceCues: [{ index: 0, startOffset: 0, endOffset: action.length, text: action }],
    segments: Array.from({ length: 4 }, (_, index) => ({ index, startSeconds: index * 2.5, endSeconds: (index + 1) * 2.5,
      sourceCues: index === 3 ? [{ index: 0, startOffset: 0, endOffset: action.length, text: action }] : [],
      sourceSequence: index === 3 ? [{ kind: 'cue', index: 0 }] : [],
      actors: Object.fromEntries(Object.entries(actors).map(([id, actor]) => [id, { action: '', endState: copy(actor) }])), propChanges: {}, dialogue: [],
      camera: { shotSize: 'wide', angle: 'eye-level', movement: 'pan-left', focusEntityId: 'location_raw_id', framedActorIds: Object.keys(actors), direction: 'Reveal the path at a measured pace.', endPicture: 'scene' },
      sound: { ambience: 'Soft wind crosses the snow.', effects: '', music: 'Sparse piano notes continue.' } })) };
  const project = { recipeId: 'minimax-h3-ref2va', spokenLanguage: 'English', idea: '', script: '',
    story: { id: 'story', characters: empty ? [] : [{ id, name }], locations: [{ id: 'location_raw_id', name: 'Snowfield' }],
      continuity: { version: 1, groups: [{ id: 'physical-set', locationId: 'location_raw_id', layout: 'The bench and path occupy the same snowfield.', axis: 'bench to path', cameraSide: 'near side',
        props: empty ? [] : [{ id: prop.id, description: animal ? 'The wooden sled' : 'The white envelope' }] }] } }, plan: { shots: [shot] } };
  const settings = { recipeId: project.recipeId, generateAudio: true, guideSourceId: 'actual-first-image', referenceSourceIds: empty ? ['snow-canon'] : ['cast-canon', 'snow-canon'] };
  const referenceBindings = empty ? [{ sourceId: 'snow-canon', role: 'location', entityId: 'location_raw_id' }]
    : [{ sourceId: 'cast-canon', role: 'character', entityId: id }, { sourceId: 'snow-canon', role: 'location', entityId: 'location_raw_id' }];
  const bind = () => {
    delete shot.timeline.timelineDigest;
    shot.timeline.timelineDigest = createHash('sha256').update(JSON.stringify(shot.timeline)).digest('hex');
    // Author the transport fixture's duplicate boundary fields exactly as the
    // real compiler does. This changes no timed action, presence or custody
    // meaning and supplies no independent semantic or pixel approval.
    Object.assign(shot.continuity, directorShotTimelineBoundaries(shot.timeline));
    shot.timelineProvenance = directorTimelineProvenance(shot);
    shot.promptProvenance = directorPromptProvenance('Raw automatic answer', shot.prompt);
  };
  bind(); return { project, shot, settings, referenceBindings, id, bind };
}

for (const kind of ['person', 'animal', 'landscape']) test(`reviewed ${kind} Plan renders approved timed staging without a second story writer`, () => {
  const f = fixture({ animal: kind === 'animal', empty: kind === 'landscape' });
  const window = f.shot.timeline.segments[1];
  window.camera = { ...window.camera, movement: 'slow-push-in', direction: 'Approach the same path in one continuous view.' };
  if (kind !== 'landscape') window.actors[f.id].action = 'The participant follows the path and stops at the gate.';
  else window.sound.effects = 'A branch creaks in the wind.';
  if (kind !== 'landscape') window.propChanges = { prop_raw_id: { location: 'beside the gate', visibility: 'visible' } };
  f.bind();
  assert.deepEqual(f.shot.continuity.start, directorShotTimelineBoundaries(f.shot.timeline).start);
  assert.deepEqual(f.shot.continuity.end, directorShotTimelineBoundaries(f.shot.timeline).end);
  if (kind !== 'landscape') {
    assert.equal(Object.hasOwn(f.shot.continuity.start.actors[0], 'presence'), false, 'The transport actor uses the actual physical-boundary shape.');
    assert.equal(f.shot.continuity.end.props[0].location, 'beside the gate', 'Every timed prop delta reaches the final boundary.');
    if (kind === 'animal') assert.equal(f.shot.continuity.start.props[0].ownerId, f.id,
      'The deliberate semantic holder mistake remains intact; boundary consistency is not semantic approval.');
  }
  bindReviewedProductionFixture(f.project, { originalStory: 'A quiet journey reaches a distant place.' });
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.equal(directorShotExecutionProjectionScope({ ...f, openingEvidence: null }), null);
  assert.match(prompt, /Approach the same path in one continuous view/);
  if (kind !== 'landscape') {
    assert.match(prompt, /follows the path and stops at the gate/);
    assert.match(prompt, /is now at beside the gate/);
  } else assert.match(prompt, /A branch creaks in the wind/);
  assert.equal(f.project.story.script, 'A quiet journey reaches a distant place.');
  assert.deepEqual(f.project, before);
});

test('an empty background uses one continuous shot, complete source once and exact camera and shared sound timing', () => {
  const f = fixture({ empty: true, action: 'The camera reveals a quiet snowfield. The path lies beneath soft morning light.' }), before = copy(f.project);
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.equal(prompt.split(f.shot.action).length - 1, 1); assert.equal(prompt.match(/\[Shot 1\]/g).length, 1);
  assert.match(prompt, /without an on-screen participant/); assert.match(prompt, /From 0 to 10 seconds, the camera pans left/);
  for (const window of f.shot.timeline.segments) assert.ok(prompt.includes(`From ${window.startSeconds} to ${window.endSeconds} seconds`));
  assert.equal(prompt.split('Soft wind crosses the snow.').length - 1, 1); assert.equal(prompt.split('Sparse piano notes continue.').length - 1, 1);
  assert.match(prompt, /<Picture 1> defines the physical setting Snowfield/); assert.doesNotMatch(prompt, /<Picture 2>|Source cue:|presence=|ownerId=|location_raw_id/);
  assert.deepEqual(f.project, before);
});

test('native directing preserves cue and speech order inside exact windows instead of losing action timing', () => {
  const firstText = 'Mara opens the envelope. ', secondText = 'Mara turns toward the gate.';
  const f = fixture({ action: firstText + secondText });
  const cues = [
    { index: 0, startOffset: 0, endOffset: firstText.length, text: firstText },
    { index: 1, startOffset: firstText.length, endOffset: firstText.length + secondText.length, text: secondText },
  ];
  const line = { characterId: f.id, text: 'We can leave now.', delivery: 'quietly' };
  f.shot.dialogue = [line]; f.shot.timeline.sourceCues = copy(cues);
  for (const segment of f.shot.timeline.segments) { segment.sourceCues = []; segment.sourceSequence = []; }
  const [first, second] = f.shot.timeline.segments;
  first.sourceCues = [copy(cues[0])]; first.dialogue = [{ index: 0, ...copy(line) }];
  first.sourceSequence = [{ kind: 'cue', index: 0 }, { kind: 'dialogue', index: 0 }];
  second.sourceCues = [copy(cues[1])]; second.sourceSequence = [{ kind: 'cue', index: 1 }];
  f.bind(); const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.match(prompt, /From 0 to 2\.5 seconds, Mara opens the envelope\. Mara \(S1\) says, quietly: <d>\[English\] We can leave now\.<\/d>/);
  assert.match(prompt, /From 2\.5 to 5 seconds, Mara turns toward the gate\./);
  assert.equal(prompt.split(firstText.trim()).length - 1, 1); assert.equal(prompt.split(secondText).length - 1, 1);
  assert.ok(prompt.indexOf(firstText.trim()) < prompt.indexOf(line.text)); assert.ok(prompt.indexOf(line.text) < prompt.indexOf(secondText));
  assert.doesNotMatch(prompt, /complete narrative:|Source cue:|startOffset|endOffset/);
  assert.deepEqual(f.project, before);
});

test('a timed narrative cue with missing or rewritten canonical source cannot silently disappear', () => {
  for (const change of [f => f.shot.timeline.segments.at(-1).sourceSequence[0].index = 99,
    f => f.shot.timeline.segments.at(-1).sourceCues[0].text = 'A rewritten event.']) {
    const f = fixture(); change(f); f.bind();
    assert.throws(() => directorH3NativeShotPrompt(f.project, f.shot, f.settings, f), /exact source sequence/);
  }
});

test('each changed-camera window directs the view and exact action together without inventing cuts or resetting the opening', () => {
  const texts = ['Mara picks up the envelope. ', 'She carries it along the path. ',
    'She stops at the gate. ', 'She raises the envelope toward the light.'];
  const f = fixture({ action: texts.join('') }), beforeAction = f.shot.action;
  let offset = 0;
  f.shot.timeline.sourceCues = texts.map((text, index) => {
    const cue = { index, startOffset: offset, endOffset: offset + text.length, text };
    offset += text.length; return cue;
  });
  const cameras = [
    { shotSize: 'wide', movement: 'slow-push-in', direction: 'Move toward the bench at slow speed.' },
    { shotSize: 'medium', movement: 'tracking', direction: 'Follow her progress along the path.' },
    { shotSize: 'medium', movement: 'static', direction: 'Hold the gate and her arriving position in view.' },
    { shotSize: 'close', movement: 'tilt-up', direction: 'Follow the raised envelope toward the light.' },
  ];
  for (const [index, segment] of f.shot.timeline.segments.entries()) {
    Object.assign(segment.camera, cameras[index]);
    segment.sourceCues = [copy(f.shot.timeline.sourceCues[index])];
    segment.sourceSequence = [{ kind: 'cue', index }];
  }
  const second = f.shot.timeline.segments[1];
  second.propChanges = { prop_raw_id: { ownerId: f.id, location: 'in her right hand' } };
  f.bind(); const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  const description = prompt.split('detailed_description:\n')[1].split('\n\noverall_soundscape:')[0];
  for (const [index, segment] of f.shot.timeline.segments.entries()) {
    const marker = `From ${segment.startSeconds} to ${segment.endSeconds} seconds, `;
    assert.equal(description.split(marker).length - 1, 1, 'one paragraph owns each exact time window');
    const paragraph = description.split('\n').find(line => line.startsWith(marker));
    assert.ok(paragraph.includes('the camera')); assert.ok(paragraph.includes(texts[index]));
    if (index === 1) assert.match(paragraph, /physically carried, held or worn by Mara/);
  }
  assert.doesNotMatch(description, /\[Shot 2\]|camera cuts|shot cuts|starts again|returns to the opening/);
  assert.equal(description.split('supplied first-frame image establishes').length - 1, 1);
  assert.equal(prompt.split(texts[0]).length - 1, 1);
  assert.equal(f.shot.action, beforeAction); assert.deepEqual(f.project, before);
});

test('empty supplemental sound and direction markers disappear while literal source and dialogue containing none remain exact', () => {
  const action = 'A sign on the bench reads "none". Mara points to it.', f = fixture({ action });
  const line = { characterId: f.id, text: 'none', delivery: 'quietly' };
  f.shot.dialogue = [line];
  for (const [index, segment] of f.shot.timeline.segments.entries()) {
    segment.actors[f.id].action = index % 2 ? 'N/A' : ' None. ';
    segment.camera.direction = index % 2 ? 'none' : 'N/A';
    segment.sound = { ambience: index % 2 ? 'None' : '', effects: index % 2 ? 'N/A' : ' none ', music: 'none' };
  }
  const last = f.shot.timeline.segments.at(-1);
  last.dialogue = [{ index: 0, ...line }];
  last.sourceSequence.push({ kind: 'dialogue', index: 0 });
  f.bind(); const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.ok(prompt.includes(action)); assert.ok(prompt.includes('<d>[English] none</d>'));
  assert.doesNotMatch(prompt, /Mara: (?:none|None|N\/A)|seconds,\s*(?:none|None|N\/A)|\.\s*(?:None|none|N\/A)\./);
  assert.equal(prompt.split('none').length - 1, 2, 'only the literal visible word and literal spoken word remain');
  assert.match(prompt, /overall_soundscape:\nNo additional ambient layer is specified\./);
  assert.match(prompt, /non_diegetic_music:\nN\/A$/);
  assert.deepEqual(f.project, before);
  last.sound.effects = 'None of the bells ring until the final chime.'; f.bind();
  assert.ok(directorH3NativeShotPrompt(f.project, f.shot, f.settings, f).includes(last.sound.effects),
    'a complete audible description beginning with None is not an empty marker');
});

test('an absent resulting prop is not serialized as physically located or held and empty actor placement is not an action', () => {
  const f = fixture({ action: 'Mara leaves the envelope on the bench and exits.' });
  const last = f.shot.timeline.segments.at(-1), absent = { exists: false, location: 'none', ownerId: '', visibility: 'hidden' };
  last.propChanges = { prop_raw_id: copy(absent) };
  Object.assign(last.actors[f.id].endState, { presence: 'exited', position: 'none', facing: '', pose: 'N/A', travel: 'none' });
  f.shot.continuity.end.actors[0] = { id: f.id, ...copy(last.actors[f.id].endState) };
  f.shot.continuity.end.props[0] = { id: 'prop_raw_id', ...copy(absent) };
  f.bind(); const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.match(prompt, /The white envelope is now absent\./);
  assert.match(prompt, /Mara is no longer present in the scene by 10 seconds\./);
  assert.doesNotMatch(prompt, /is now absent and|is now at none|reaches none|faces\s+and|posture N\/A/);
  assert.ok(prompt.includes(f.shot.action)); assert.deepEqual(f.project, before);
});

test('releasing physical custody preserves support, inside and contact placement instead of inventing independent support', async t => {
  for (const location of ['beneath Mara while she stands on it', 'around Mara while she sits inside it', 'against Mara while she leans on it'])
    await t.test(location, () => {
      const action = `Mara puts down the object. The object remains ${location}.`;
      const f = fixture({ action }), prop = f.shot.timeline.opening.props[0];
      prop.location = 'in Mara hands'; prop.ownerId = f.id;
      f.shot.continuity.start.props[0] = copy(prop);
      f.shot.timeline.segments[1].propChanges = { [prop.id]: { ownerId: '', location } };
      f.shot.continuity.end.props[0] = { ...copy(prop), ownerId: '', location };
      f.bind(); bindReviewedProductionFixture(f.project);
      const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
      assert.ok(prompt.includes(action));
      assert.ok(prompt.includes(`is now at ${location}`));
      assert.match(prompt, /is now unheld/);
      assert.doesNotMatch(prompt, /supported independently of a participant|supported at that location/);
      assert.deepEqual(f.project, before);
    });
});

test('a reviewed automatic clip keeps unchanged invisible future objects in receipts while retaining later reveals and authored inventory', () => {
  const f = fixture({ action: 'Mara reveals a compass on the bench.' });
  const future = [
    { id: 'future_absent', exists: false, location: '', ownerId: '', visibility: 'hidden', description: 'The future bronze bell' },
    { id: 'future_hidden', exists: true, location: 'inside a cupboard', ownerId: '', visibility: 'hidden', description: 'The future amber lantern' },
    { id: 'future_offscreen', exists: true, location: 'beyond the gate', ownerId: '', visibility: 'offscreen', description: 'The future green parcel' },
    { id: 'current_reveal', exists: true, location: 'inside a closed box', ownerId: '', visibility: 'hidden', description: 'The revealed cyan compass' },
  ];
  for (const { description, ...prop } of future) {
    f.project.story.continuity.groups[0].props.push({ id: prop.id, description });
    f.shot.timeline.opening.props.push(copy(prop));
    f.shot.continuity.start.props.push(copy(prop));
    f.shot.continuity.end.props.push(copy(prop));
  }
  f.shot.timeline.segments[2].propChanges.current_reveal = { location: 'on the bench', visibility: 'visible' };
  Object.assign(f.shot.continuity.end.props.at(-1), { location: 'on the bench', visibility: 'visible' });
  f.bind(); bindReviewedProductionFixture(f.project);
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.doesNotMatch(prompt, /future bronze bell|future amber lantern|future green parcel/);
  assert.match(prompt, /revealed cyan compass is at inside a closed box.*concealed from view/);
  assert.match(prompt, /revealed cyan compass is now at on the bench and is now visible/);
  assert.ok(prompt.includes(f.shot.action)); assert.deepEqual(f.project, before);
  f.project.idea = 'Retain every physical inventory item in my supplied direction.';
  bindReviewedProductionFixture(f.project);
  const authored = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  for (const item of future) assert.ok(authored.includes(item.description));
});

test('an animal starts from approved observed contact without turning unchanged inferred sled ownership into carrying', () => {
  const f = fixture({ animal: true, action: 'Biscuit is seated on a wooden sled, wearing a red hat and a blue jacket while the camera pans across the snow.' });
  for (const segment of f.shot.timeline.segments) segment.actors[f.id].action = 'in-scene, on the sled, facing toward the path, none, sitting';
  f.shot.timeline.segments.at(-1).actors[f.id].action = f.shot.action;
  f.bind();
  const inventory = { items: [
    { category: 'scene-setting', kind: 'snowy slope', region: 'behind the sled', visibility: 'visible', facts: 'A snow-covered hillside surrounds the wooden sled.' },
    { category: 'image-appearance', kind: 'soft daylight', region: 'across the scene', visibility: 'visible', facts: 'Soft daylight has a cool blue cast with clear natural texture.' },
    { category: 'living-figure', kind: 'seated dog', region: 'near the center', visibility: 'visible', facts: 'One dog is seated on the sled.' },
    { category: 'head-or-body-clothing', kind: 'red knit hat', region: 'above the ears', visibility: 'visible', facts: 'The red knit hat sits above the dog ears.' },
    { category: 'head-or-body-clothing', kind: 'blue jacket', region: 'around the dog body', visibility: 'visible', facts: 'The jacket covers the shoulders and torso.' },
    { category: 'support-or-contact-object', kind: 'wooden sled', region: 'under the dog', visibility: 'visible', facts: 'The wooden sled supports the seated dog on the snow.' },
    { category: 'other-object', kind: 'distant ball', region: 'behind the sled', visibility: 'uncertain', facts: 'The distant round shape cannot be identified.' }
  ], limitations: 'The distant background is indistinct.' };
  const binding = indices => ({ inventoryItemIndices: indices, observedFacts: indices.map(index => copy(inventory.items[index])) });
  const openingEvidence = { version: 3, policy: { mode: 'source-grounded-new-set' }, actorStates: [{ id: f.id, verdict: 'observed',
    evidence: 'One dog is seated near the center of the actual frame, facing toward the viewer. Front paws rest on the sled. The red knit hat sits above the dog ears. The jacket covers the shoulders and torso.' }],
    observation: { facts: 'The initial blind caption mistakenly calls the hat a bandana.', independentVisibleInventory: { items: [
      { category: 'clothing', kind: 'obsolete scarf', region: 'around the neck', visibility: 'visible', facts: 'An obsolete clarification claimed a striped scarf.' }], limitations: '' } },
    independentCandidateInventory: inventory,
    sceneStates: [{ aspect: 'setting', verdict: 'observed', evidence: inventory.items[0].facts },
      { aspect: 'appearance', verdict: 'observed', evidence: inventory.items[1].facts }],
    evidenceBindings: { 'scene:setting': binding([0]), 'scene:appearance': binding([1]), [f.id]: binding([0, 1, 2, 3, 4, 6]), prop_raw_id: binding([0, 5]) },
    propStates: [{ id: 'prop_raw_id', verdict: 'observed', evidence: 'The wooden sled supports the seated dog on the snow.' }] };
  const before = copy({ project: f.project, openingEvidence }), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, { ...f, openingEvidence });
  assert.match(prompt, /facing toward the viewer/); assert.match(prompt, /Front paws rest on the sled/); assert.match(prompt, /The wooden sled supports the seated dog/);
  assert.equal(prompt.split(openingEvidence.actorStates[0].evidence).length - 1, 1);
  assert.doesNotMatch(prompt, /The opening image shows seated dog/);
  assert.doesNotMatch(prompt, /physically carried, held or worn by Biscuit|facing toward the path|presence=|ownerId=|actor_biscuit_raw_id/);
  assert.match(prompt, /The red knit hat sits above the dog ears/); assert.match(prompt, /The jacket covers the shoulders and torso/);
  assert.doesNotMatch(prompt, /A snow-covered hillside surrounds|Soft daylight has a cool blue cast/,
    'Even shared actor/scene inventory indices retain their scene category and cannot become production environment instructions.');
  assert.doesNotMatch(prompt, /distant ball|distant round shape|indistinct|obsolete scarf|striped scarf/);
  assert.doesNotMatch(prompt, /bandana|initial blind caption/); assert.match(openingEvidence.observation.facts, /bandana/);
  assert.equal(prompt.split(f.shot.action).length - 1, 1); assert.match(prompt, /<Picture 1> defines the canonical identity and wardrobe of Biscuit/);
  assert.match(prompt, /<Picture 2> defines the physical setting Snowfield/); assert.doesNotMatch(prompt, /<Picture 3>/);
  assert.deepEqual({ project: f.project, openingEvidence }, before);
});

test('meaningful human deltas and every unique supplemental gesture survive exact chronological formatting', () => {
  const f = fixture({ action: 'Mara reaches for the envelope and carries it toward the gate.' });
  const [first, second, third, last] = f.shot.timeline.segments;
  first.actors[f.id].action = f.shot.action + ' Mara checks the seal with one fingertip.';
  second.actors[f.id].action = 'Mara raises her chin and glances toward the gate.';
  for (const segment of [second, third, last]) { segment.actors[f.id].endState.position = 'at the gate'; segment.actors[f.id].endState.pose = 'holding the envelope'; }
  second.propChanges = { prop_raw_id: { location: 'in Mara right hand', ownerId: f.id } };
  third.actors[f.id].action = 'Mara briefly presses the envelope against her coat.';
  last.actors[f.id].action = 'Mara relaxes her shoulders.';
  f.shot.continuity.end.actors[0] = { id: f.id, ...last.actors[f.id].endState }; f.shot.continuity.end.props[0] = { ...f.shot.continuity.end.props[0], ...second.propChanges.prop_raw_id }; f.bind();
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  for (const segment of f.shot.timeline.segments) assert.ok(prompt.includes(segment.actors[f.id].action));
  assert.match(prompt, /From 2\.5 to 5 seconds,.*reaches at the gate.*takes the posture holding the envelope.*by 5 seconds/s);
  assert.match(prompt, /The white envelope is now at in Mara right hand and is now physically carried, held or worn by Mara/);
  assert.doesNotMatch(prompt, /actor_mara_raw_id|prop_raw_id|position=|ownerId=/);
});

test('an entirely unframed and unperformed fixed-set participant remains receipt-only for this clip', () => {
  const f = fixture({ action: 'The snowfield and bench fill the opening picture.' });
  for (const segment of f.shot.timeline.segments) segment.camera.framedActorIds = [];
  const futureId = 'future_actor_raw_id', future = { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' };
  f.project.story.characters.push({ id: futureId, name: 'Lila' }); f.shot.timeline.opening.actors[futureId] = future;
  for (const segment of f.shot.timeline.segments) segment.actors[futureId] = { action: '', endState: copy(future) };
  f.settings.referenceSourceIds = ['snow-canon'];
  f.bind(); const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.match(prompt, /without an on-screen participant/); assert.ok(prompt.includes(f.shot.action));
  assert.doesNotMatch(prompt, /Mara|Lila|Physical state outside|posture standing|future_actor_raw_id/);
  assert.equal(f.shot.timeline.opening.actors[f.id].presence, 'in-scene');
  assert.deepEqual(f.project, before);
});

test('exact structural static ledger echoes do not create an off-camera performance but unique action does', () => {
  const f = fixture({ action: 'The snowfield and bench fill this whole setting-only shot.' });
  for (const segment of f.shot.timeline.segments) {
    segment.camera.framedActorIds = [];
    segment.actors[f.id].action = 'in-scene, beside the bench, toward the path, none, standing';
  }
  f.settings.referenceSourceIds = ['snow-canon']; f.bind();
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.doesNotMatch(prompt, /Mara|posture standing|Physical state outside/); assert.deepEqual(f.project, before);
  const action = 'in-scene, beside the bench, toward the path, none, standing; Mara taps the wooden bench twice.';
  f.shot.timeline.segments[2].actors[f.id].action = action; f.bind();
  const performed = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.ok(performed.includes(action));
  assert.match(performed, /From 5 to 7\.5 seconds, Outside the camera frame, Mara:/);
});

test('a participant revealed later in the same clip retains its reference and exact timed performance', () => {
  const f = fixture({ action: 'The camera first surveys the snowfield, then reveals Mara waiting beside the bench.' });
  for (const segment of f.shot.timeline.segments.slice(0, 2)) segment.camera.framedActorIds = [];
  const action = 'Mara raises one hand in a quiet greeting.';
  f.shot.timeline.segments[2].actors[f.id].action = action; f.bind();
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.match(prompt, /<Picture 1> defines the canonical identity and wardrobe of Mara/);
  assert.match(prompt, /without an on-screen participant/);
  assert.match(prompt, /Physical state outside the opening camera view:\nMara is outside the camera frame/);
  assert.match(prompt, /From 5 to 10 seconds, the camera .*framing Mara/);
  assert.match(prompt, /From 5 to 7\.5 seconds, Mara: Mara raises one hand in a quiet greeting/);
  assert.ok(prompt.includes(f.shot.action)); assert.ok(prompt.includes(action)); assert.deepEqual(f.project, before);
});

test('never-visible participants retain explicit off-camera source action and exact allocated speech', () => {
  const line = { characterId: 'actor_mara_raw_id', text: '여기 있어요.  문을 열어 주세요!', delivery: 'from outside the picture' };
  const f = fixture({ action: 'Outside the camera frame, Mara knocks softly on the bench to signal her presence.', dialogue: [line] });
  f.project.spokenLanguage = 'Korean'; f.settings.referenceSourceIds = ['snow-canon'];
  for (const segment of f.shot.timeline.segments) segment.camera.framedActorIds = [];
  const first = f.shot.timeline.segments[0]; first.dialogue = [{ index: 0, ...copy(line) }]; first.sourceSequence.push({ kind: 'dialogue', index: 0 });
  f.shot.timeline.segments[1].actors[f.id].action = 'Mara knocks softly on the wooden bench twice.'; f.bind();
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.ok(prompt.includes(f.shot.action)); assert.ok(prompt.includes('<d>[Korean] ' + line.text + '</d>'));
  assert.match(prompt, /From 2\.5 to 5 seconds, Outside the camera frame, Mara: Mara knocks softly/);
  assert.match(prompt, /Physical state outside the opening camera view:\nMara is outside the camera frame/);
  assert.doesNotMatch(prompt, /Mara begins|framing Mara/); assert.deepEqual(f.project, before);
});

test('a verified empty camera opening uses exact source and actual image conditioning without replaying scene captions or an older compiled still figure', () => {
  const f = fixture({ empty: true, action: 'A quiet snowfield and one empty bench fill this opening shot.' });
  const compiledOpeningStill = { version: 1, text: 'Lila, a woman in a red coat, sits on the wooden bench and waits.' };
  const items = [{ category: 'scene-setting', kind: 'empty bench in a snowfield', region: 'at the snowfield edge', visibility: 'visible',
    facts: 'The wooden bench is empty in the actual first frame, surrounded by an open snowfield.' },
  { category: 'image-appearance', kind: 'soft blue daylight', region: 'throughout the picture', visibility: 'visible',
    facts: 'The actual first frame is a photographic scene in soft blue daylight.' }];
  const openingEvidence = { version: 3, policy: { mode: 'source-grounded-new-set' }, actorStates: [], propStates: [],
    observation: { facts: 'The old free caption claims a woman in a red coat.' }, independentCandidateInventory: { items, limitations: '' },
    sceneStates: ['setting', 'appearance'].map((aspect, index) => ({ aspect, verdict: 'matches', reason: 'Matched from independent visible evidence.', evidence: items[index].facts })),
    evidenceBindings: { 'scene:setting': { inventoryItemIndices: [0], observedFacts: [copy(items[0])] },
      'scene:appearance': { inventoryItemIndices: [1], observedFacts: [copy(items[1])] } } };
  const before = copy({ project: f.project, compiledOpeningStill, openingEvidence });
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, { ...f, openingEvidence, compiledOpeningStill });
  assert.ok(prompt.includes(f.shot.action));
  assert.match(prompt, /supplied first-frame image establishes the opening composition/);
  assert.doesNotMatch(prompt, /The wooden bench is empty in the actual first frame|photographic scene in soft blue daylight/);
  assert.match(prompt, /without an on-screen participant/); assert.match(prompt, /framing the setting without visible participants/);
  assert.doesNotMatch(prompt, /Lila|woman in a red coat|sits on the wooden bench/);
  assert.deepEqual({ project: f.project, compiledOpeningStill, openingEvidence }, before);
});

test('exact Korean dialogue and repeated independent lines keep their original words, punctuation, speaker and assigned timing', () => {
  const f = fixture({ dialogue: [{ characterId: 'actor_mara_raw_id', text: '여기 있어요!  정말이에요?', delivery: 'in a quiet voice' },
    { characterId: 'actor_mara_raw_id', text: '여기 있어요!  정말이에요?', delivery: 'with relief' }] });
  f.project.spokenLanguage = 'Korean';
  for (const [window, index] of [[f.shot.timeline.segments[0], 0], [f.shot.timeline.segments[2], 1]]) {
    window.dialogue = [{ index, ...copy(f.shot.dialogue[index]) }]; window.sourceSequence.push({ kind: 'dialogue', index });
  }
  f.bind(); const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.equal(prompt.split('<d>[Korean] 여기 있어요!  정말이에요?</d>').length - 1, 2);
  assert.match(prompt, /From 0 to 2\.5 seconds, Mara \(S1\) says, in a quiet voice/);
  assert.match(prompt, /From 5 to 7\.5 seconds, Mara \(S1\) says, with relief/); assert.doesNotMatch(prompt, /\(S2\)/);
});

test('timed native direction carries descriptive scene conditions while retaining exact source cues and action timing', () => {
  const f = fixture(), before = copy(f.shot);
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.match(prompt, /develops forward from the opening image through each action and its resulting state/);
  assert.match(prompt, /From 7\.5 to 10 seconds, Mara waits beside the bench\./);
  assert.doesNotMatch(prompt, /Continuing place, light, weather and appearance remain/,
    'The renderer does not declare all source-described conditions static across the clip.');
  for (const cue of f.shot.timeline.sourceCues) assert.ok(prompt.includes(cue.text.trim()));
  assert.deepEqual(f.shot, before);
});

function sourceRoleFixture(f, parts) {
  const cue = { index: 0, startOffset: 0, endOffset: f.shot.action.length, text: f.shot.action };
  f.shot.timeline.sourceCues = [copy(cue)];
  f.shot.timeline.sourceSequence = [{ kind: 'cue', index: 0 }];
  for (const segment of f.shot.timeline.segments) { segment.sourceCues = []; segment.sourceSequence = []; }
  f.shot.timeline.segments.at(-1).sourceCues = [copy(cue)];
  f.shot.timeline.segments.at(-1).sourceSequence = [{ kind: 'cue', index: 0 }];
  const rawParts = parts.map(part => ({ ...part, evidence: 'The exact source establishes this role.' }));
  const rawCue = directorSourceRoleCueReply(f.shot.action, cue, rawParts);
  const roles = normalizeDirectorSourceRoles({ cues: { 0: rawCue } },
  { sourceAction: f.shot.action, sourceCues: [cue], sourceSequence: f.shot.timeline.sourceSequence,
    sourcePassage: f.shot.action, humanAuthority: {}, dialogue: f.shot.dialogue });
  f.shot.timeline.sourceRolePartition = { version: 1, sourceDigest: roles.sourceDigest,
    cues: roles.cues.map(({ index, startOffset, endOffset, parts }) => ({ index, startOffset, endOffset,
      parts: parts.map(({ startOffset, endOffset, role }) => ({ startOffset, endOffset, role })) })) };
  f.bind();
}

test('fallible condition labels cannot move written lighting or weather changes out of their allocated windows', () => {
  const passages = ['The empty workshop is dim beneath steady blue lamps. ',
    'The lamps brighten as a shutter rises. ', 'Rain begins to strike the open courtyard. ',
    'The far wall remains violet, and the nearer floor is amber.'];
  const f = fixture({ empty: true, action: passages.join('') });
  let offset = 0;
  const cues = passages.map((text, index) => {
    const cue = { index, startOffset: offset, endOffset: offset + text.length, text };
    offset = cue.endOffset; return cue;
  });
  f.shot.timeline.sourceCues = copy(cues);
  f.shot.timeline.sourceRolePartition = { version: 1, sourceDigest: createHash('sha256').update(f.shot.action).digest('hex'),
    cues: cues.map(cue => ({ index: cue.index, startOffset: cue.startOffset, endOffset: cue.endOffset,
      parts: [{ startOffset: cue.startOffset, endOffset: cue.endOffset, role: 'established-condition' }] })) };
  for (const [index, segment] of f.shot.timeline.segments.entries()) {
    segment.sourceCues = [copy(cues[index])]; segment.sourceSequence = [{ kind: 'cue', index }];
  }
  f.bind();
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  for (const [index, passage] of passages.entries()) {
    const segment = f.shot.timeline.segments[index];
    assert.ok(prompt.includes(`From ${segment.startSeconds} to ${segment.endSeconds} seconds, ${passage}`));
    assert.equal(prompt.split(passage).length - 1, 1, 'Each literal clause is emitted exactly once at its written allocation.');
  }
  assert.doesNotMatch(prompt, /complete narrative:|complete source conditions establish the continuing scene throughout/);
  assert.deepEqual(f.project, before, 'The complete source, timings and fallible generated annotations remain archived unchanged.');
  delete f.shot.timeline.sourceRolePartition; f.bind();
  assert.equal(directorH3NativeShotPrompt(f.project, f.shot, f.settings, f), prompt,
    'Generated role classification does not change the native source timing or depiction instructions.');
});

test('role labels retain separated source ranges and interleaved speech without inventing source adjacency', () => {
  const firstText = 'The hall is quiet.', sourceGap = '\n“Ready?”\n', lastText = 'A shutter opens.';
  const f = fixture({ action: firstText + sourceGap + lastText });
  const cues = [{ index: 0, startOffset: 0, endOffset: firstText.length, text: firstText },
    { index: 1, startOffset: firstText.length + sourceGap.length, endOffset: f.shot.action.length, text: lastText }];
  const line = { characterId: f.id, text: 'Ready?', delivery: 'quietly' };
  f.shot.dialogue = [line]; f.shot.timeline.sourceCues = copy(cues);
  f.shot.timeline.sourceRolePartition = { version: 1, sourceDigest: createHash('sha256').update(f.shot.action).digest('hex'),
    cues: cues.map(cue => ({ index: cue.index, startOffset: cue.startOffset, endOffset: cue.endOffset,
      parts: [{ startOffset: cue.startOffset, endOffset: cue.endOffset, role: 'established-condition' }] })) };
  for (const segment of f.shot.timeline.segments) { segment.sourceCues = []; segment.sourceSequence = []; }
  const first = f.shot.timeline.segments[0];
  first.sourceCues = copy(cues); first.dialogue = [{ index: 0, ...line }];
  first.sourceSequence = [{ kind: 'cue', index: 0 }, { kind: 'dialogue', index: 0 }, { kind: 'cue', index: 1 }];
  f.bind(); const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.ok(prompt.includes('From 0 to 2.5 seconds, ' + firstText + ' Mara (S1) says, quietly: <d>[English] Ready?</d> ' + lastText));
  assert.ok(prompt.includes('complete narrative:\n' + f.shot.action), 'Supplemental full author source still preserves the uncued speech gap exactly.');
  assert.ok(!prompt.includes(firstText + lastText), 'Neither a source gap nor an intervening utterance becomes fabricated adjacency.');
  assert.deepEqual(f.project, before);
});

test('bound visible environment interpretations remain complete QA receipts while exact background conditions and actual pixels own native depiction', () => {
  const action = 'The empty hall is dim, lit by steady violet lamps. Its wet floor reflects those same lamps.';
  const f = fixture({ empty: true, action });
  sourceRoleFixture(f, [{ startOffset: 0, endOffset: action.length, role: 'established-condition' }]);
  f.settings.referenceSourceIds = [f.settings.guideSourceId];
  f.referenceBindings = [{ sourceId: f.settings.guideSourceId, role: 'location', entityId: f.shot.locationId }];
  const items = [
    { category: 'scene-setting', kind: 'concert venue awaiting a future audience', region: 'across a speculative performance stage', visibility: 'visible',
      facts: 'The stage suggests that a crowd is about to arrive and a concert will begin.' },
    { category: 'image-appearance', kind: 'early daylight interpretation', region: 'behind the imagined event', visibility: 'visible',
      facts: 'The lamps suggest that warm daylight is beginning and the violet glow will fade.' },
  ];
  const openingEvidence = { version: 3, policy: { mode: 'source-grounded-new-set' }, actorStates: [], propStates: [],
    independentCandidateInventory: { items, limitations: 'The scene function and time of day are interpretations, not directly observed events.' },
    sceneStates: ['setting', 'appearance'].map((aspect, index) => ({ aspect, verdict: 'matches', evidence: items[index].facts,
      reason: 'The bounded observation was accepted as evidence for this row.' })),
    evidenceBindings: Object.fromEntries(['scene:setting', 'scene:appearance'].map((key, index) => [key,
      { inventoryItemIndices: [index], observedFacts: [copy(items[index])] }])) };
  const before = copy({ project: f.project, settings: f.settings, referenceBindings: f.referenceBindings, openingEvidence });
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, { ...f, openingEvidence });
  assert.equal(DIRECTOR_H3_NATIVE_PROMPT_VERSION, 16);
  assert.equal(prompt.split(action).length - 1, 1);
  assert.ok(prompt.includes('From 7.5 to 10 seconds, ' + action));
  assert.doesNotMatch(prompt, /complete source conditions establish the continuing scene throughout/);
  assert.match(prompt, /supplied first-frame image establishes the opening composition/);
  assert.match(prompt, /<Picture 1> defines the physical setting Snowfield/);
  assert.match(prompt, /without an on-screen participant/);
  for (const item of items) for (const value of [item.kind, item.region, item.facts]) assert.ok(!prompt.includes(value),
    'Accepted raw scene prose does not become an invented environment event or appearance requirement.');
  assert.doesNotMatch(prompt, /The opening image shows/);
  assert.deepEqual({ project: f.project, settings: f.settings, referenceBindings: f.referenceBindings, openingEvidence }, before,
    'Full original observations, proof bindings, source and both actual-pixel input roles remain unchanged.');
});

test('a spatial source description retains its literal allocated window without becoming a generated change', () => {
  const action = 'The distant ridge grades from violet to amber.', f = fixture({ empty: true, action });
  sourceRoleFixture(f, [{ startOffset: 0, endOffset: action.length, role: 'established-condition' }]);
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.equal(prompt.split(action).length - 1, 1);
  assert.ok(prompt.includes('From 7.5 to 10 seconds, ' + action));
  assert.match(prompt, /develops forward from the opening image/);
  assert.doesNotMatch(prompt, /complete source conditions establish the continuing scene throughout/);
  assert.deepEqual(f.project, before);
});

test('source parts preserve Unicode, midword boundaries, punctuation and authored whitespace irrespective of roles', () => {
  const action = ' \tEXT. 海岸 - MIDNIGHT🌌\r\n\r\n青いcafe\u0301の水面。\t ';
  const offsets = [0, action.indexOf('MIDNIGHT') + 3, action.indexOf('🌌'),
    action.indexOf('cafe') + 4, action.indexOf('。'), action.length];
  for (const role of ['established-condition', 'performed-event', 'camera-direction', 'mixed']) {
    const f = fixture({ empty: true, action });
    sourceRoleFixture(f, offsets.slice(0, -1).map((startOffset, index) => ({ startOffset, endOffset: offsets[index + 1],
      role: role === 'mixed' ? ['established-condition', 'performed-event', 'camera-direction'][index % 3] : role })));
    const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
    assert.equal(prompt.split(action).length - 1, 1, `${role} keeps every original source character once`);
    assert.doesNotMatch(prompt, /MID\nNIGHT|cafe\n\u0301|水面\n。/u);
    assert.ok(prompt.includes('From 7.5 to 10 seconds, ' + action));
    assert.deepEqual(f.project, before);
  }
});

test('contiguous source cues share one literal source run despite different roles without inventing separators', () => {
  const action = '静かなMIDNIGHT🌌。\n水面は青い。', split = action.indexOf('MIDNIGHT') + 3;
  for (const role of ['established-condition', 'performed-event', 'mixed']) {
    const f = fixture({ empty: true, action });
    const cues = [
      { index: 0, startOffset: 0, endOffset: split, text: action.slice(0, split) },
      { index: 1, startOffset: split, endOffset: action.length, text: action.slice(split) },
    ];
    f.shot.timeline.sourceCues = copy(cues);
    f.shot.timeline.sourceSequence = cues.map(cue => ({ kind: 'cue', index: cue.index }));
    for (const segment of f.shot.timeline.segments) { segment.sourceCues = []; segment.sourceSequence = []; }
    const last = f.shot.timeline.segments.at(-1);
    last.sourceCues = copy(cues); last.sourceSequence = copy(f.shot.timeline.sourceSequence);
    const roles = normalizeDirectorSourceRoles({ cues: Object.fromEntries(cues.map(cue => [cue.index,
      directorSourceRoleCueReply(action, cue, [{ startOffset: cue.startOffset, endOffset: cue.endOffset,
        role: role === 'mixed' ? ['established-condition', 'performed-event'][cue.index] : role,
        evidence: 'The complete exact cue has this semantic role.' }])])) },
    { sourceAction: action, sourceCues: cues, sourceSequence: f.shot.timeline.sourceSequence, sourcePassage: action, humanAuthority: {}, dialogue: [] });
    f.shot.timeline.sourceRolePartition = { version: 1, sourceDigest: roles.sourceDigest,
      cues: roles.cues.map(({ index, startOffset, endOffset, parts }) => ({ index, startOffset, endOffset,
        parts: parts.map(({ startOffset, endOffset, role }) => ({ startOffset, endOffset, role })) })) };
    f.bind(); const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
    assert.equal(prompt.split(action).length - 1, 1);
    assert.doesNotMatch(prompt, /MID[\n ]NIGHT/u);
    assert.deepEqual(f.project, before);
  }
});

test('mixed static and changing source clauses retain their exact text together in the assigned window', () => {
  const first = 'The walls are violet.\t ', event = 'The door opens!\n', last = '\nThe floor stays blue.';
  const action = first + event + last, f = fixture({ empty: true, action });
  sourceRoleFixture(f, [
    { startOffset: 0, endOffset: first.length, role: 'established-condition' },
    { startOffset: first.length, endOffset: first.length + event.length, role: 'performed-event' },
    { startOffset: first.length + event.length, endOffset: action.length, role: 'established-condition' },
  ]);
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.equal(prompt.split(action).length - 1, 1);
  assert.ok(prompt.includes('From 7.5 to 10 seconds, ' + action));
  assert.doesNotMatch(prompt, /complete source conditions establish the continuing scene throughout/);
  assert.deepEqual(f.project, before);
});

function approvedOpeningAliasFixture({ empty = false } = {}) {
  const f = fixture({ empty, action: empty ? 'The quiet snowfield lies beneath steady violet light.' : 'Mara stands beside the bench beneath steady violet light.' });
  f.project.modelId = 'fixture-reviewer';
  f.project.analysisModelId = 'fixture-analyst';
  f.project.language = 'English'; f.project.story.pipeline = 'narrative-first-v1'; f.project.story.script = f.shot.action;
  f.project.story.storyboard = { sourceRanges: [{ eventId: f.shot.beatId, mode: 'temporal-source-coverage', startOffset: 0,
    endOffset: f.shot.action.length, sourceText: f.shot.action }] };
  // This synthetic opening observes the envelope as well as Mara. Bind that
  // intended camera crop explicitly; an omitted prop list means no prop proof.
  for (const segment of f.shot.timeline.segments) segment.camera.framedPropIds = empty ? [] : ['prop_raw_id'];
  f.shot.timeline.firstPicture = { version: 1, text: empty ? 'A wide empty snowfield beneath steady violet light.' : 'Mara stands beside a bench beneath steady violet light.' };
  f.bind(); f.shot.timelineProvenance = directorTimelineProvenance(f.shot, { authorityDigest: directorTimelineAuthorityDigest(f.project, f.shot) });
  f.settings.referenceSourceIds = empty ? [f.settings.guideSourceId] : ['cast-canon', f.settings.guideSourceId];
  f.referenceBindings = empty ? [{ sourceId: f.settings.guideSourceId, role: 'location', entityId: f.shot.locationId }]
    : [{ sourceId: 'cast-canon', role: 'character', entityId: f.id }, { sourceId: f.settings.guideSourceId, role: 'location', entityId: f.shot.locationId }];
  const items = [
    { category: 'scene-setting', kind: 'snowfield', region: 'whole image', visibility: 'visible', facts: 'The bench and path occupy the snowfield.' },
    { category: 'image-appearance', kind: 'violet light', region: 'whole image', visibility: 'visible', facts: 'Steady violet light illuminates the snowfield.' },
    ...(!empty ? [{ category: 'living-figure', kind: 'standing woman', region: 'beside the bench', visibility: 'visible', facts: 'Mara stands beside the bench.' },
      { category: 'other-object', kind: 'white envelope', region: 'bench seat', visibility: 'visible', facts: 'The envelope rests on the bench seat.' }] : []),
  ];
  const binding = index => ({ inventoryItemIndices: [index], observedFacts: [copy(items[index])] });
  const evidence = { version: 2, requirementFingerprint: directorOpeningRequirementFingerprint(f.project, f.shot),
    policy: directorOpeningRequirementPolicy(f.project, f.shot), sourceId: f.settings.guideSourceId,
    sourceHash: createHash('sha256').update('exact approved first image bytes').digest('hex'),
    observation: { facts: 'The actual first-frame composition is directly observed.' }, independentCandidateInventory: { items, limitations: '' },
    actorStates: empty ? [] : [{ id: f.id, verdict: 'matches', position: 'beside the bench', facing: 'toward the path', pose: 'standing', hands: 'Empty hands are visible.' }],
    propStates: empty ? [] : [{ id: 'prop_raw_id', verdict: 'matches', evidence: items[3].facts }],
    sceneStates: ['setting', 'appearance'].map((aspect, index) => ({ aspect, verdict: 'matches', reason: 'The observed source condition matches.', evidence: items[index].facts })),
    evidenceBindings: { 'scene:setting': binding(0), 'scene:appearance': binding(1), ...(!empty ? { [f.id]: binding(2), prop_raw_id: binding(3) } : {}) } };
  bindDirectorOpeningProofFixture(f.project, f.shot, evidence);
  const artifact = { id: 'current-opening', kind: 'opening', shotId: f.shot.id, sourceId: evidence.sourceId, fingerprint: 'd'.repeat(64),
    inspection: { passed: true, inspectionVersion: DIRECTOR_OPENING_INSPECTION_VERSION, taskFingerprint: 'd'.repeat(64), sourceId: evidence.sourceId, sourceHash: evidence.sourceHash,
      model: copy(evidence.actualComparison.model),
      openingStateGate: { expectedMatch: true, sourceBinding: copy(evidence.sourceBinding), intentReview: copy(evidence.intentReview),
        authority: { projectId: f.project.id || '', shotId: f.shot.id, ...directorOpeningRequirementContext(f.project, f.shot) }, actualComparison: copy(evidence.actualComparison),
        model: { ...copy(evidence.actualComparison.model), role: evidence.actualComparison.role }, sourceId: evidence.sourceId, sourceHash: evidence.sourceHash, actorStates: copy(evidence.actorStates),
        propStates: copy(evidence.propStates), sceneStates: copy(evidence.sceneStates), evidenceBindings: copy(evidence.evidenceBindings),
        independentCandidateInventory: copy(evidence.independentCandidateInventory), observation: { frames: [copy(evidence.observation)] }, acceptedOpeningEvidence: copy(evidence) } } };
  f.project.materials = { artifacts: [artifact] };
  assert.deepEqual(directorApprovedOpeningEvidence(f.project, f.shot, artifact), evidence);
  return { ...f, openingEvidence: evidence, artifact };
}

function bindGeneratedOpening(f) {
  f.project.story.generatedSource = { version: 1, scriptDigest: directorGeneratedStoryScriptDigest(f.project.story.script),
    inputAuthorityDigest: directorGeneratedStoryInputAuthorityDigest(f.project) };
  f.bind();
  f.shot.timelineProvenance = directorTimelineProvenance(f.shot, { authorityDigest: directorTimelineAuthorityDigest(f.project, f.shot) });
  f.openingEvidence.requirementFingerprint = directorOpeningRequirementFingerprint(f.project, f.shot);
  bindDirectorOpeningProofFixture(f.project, f.shot, f.openingEvidence);
  f.artifact.inspection.openingStateGate.sourceBinding = copy(f.openingEvidence.sourceBinding);
  f.artifact.inspection.openingStateGate.intentReview = copy(f.openingEvidence.intentReview);
  f.artifact.inspection.openingStateGate.authority = { projectId: f.project.id || '', shotId: f.shot.id, ...directorOpeningRequirementContext(f.project, f.shot) };
  f.artifact.inspection.openingStateGate.actualComparison = copy(f.openingEvidence.actualComparison);
  f.artifact.inspection.openingStateGate.actorStates = copy(f.openingEvidence.actorStates);
  f.artifact.inspection.openingStateGate.independentCandidateInventory = copy(f.openingEvidence.independentCandidateInventory);
  f.artifact.inspection.openingStateGate.evidenceBindings = copy(f.openingEvidence.evidenceBindings);
  f.artifact.inspection.openingStateGate.acceptedOpeningEvidence = copy(f.openingEvidence);
  assert.equal(directorGeneratedStorySourceCurrent(f.project), true);
  assert.deepEqual(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), f.openingEvidence);
}

test('proved automatic source-grounded opening emits exact source and physical consequences while optional AI performance remains diagnostic only', () => {
  const f = approvedOpeningAliasFixture(), supplemental = 'Mara waves toward an unseen visitor and the picture becomes abstract.';
  for (const segment of f.shot.timeline.segments) segment.actors[f.id].action = supplemental;
  for (const segment of f.shot.timeline.segments.slice(2)) segment.actors[f.id].endState.pose = 'kneeling beside the bench';
  f.shot.continuity.end.actors[0].pose = 'kneeling beside the bench';
  bindGeneratedOpening(f);
  const before = copy({ project: f.project, openingEvidence: f.openingEvidence }), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.ok(prompt.includes(f.shot.action));
  assert.doesNotMatch(prompt, /unseen visitor|picture becomes abstract/);
  assert.match(prompt, /takes the posture kneeling beside the bench by 7\.5 seconds/);
  assert.match(prompt, /framing Mara|canonical identity and wardrobe of Mara/);
  assert.equal(f.shot.timeline.segments[0].actors[f.id].action, supplemental);
  assert.deepEqual({ project: f.project, openingEvidence: f.openingEvidence }, before);
});

test('proved source-owned camera execution uses typed choices and exact source while retaining optional captions only in receipts', () => {
  const f = approvedOpeningAliasFixture(), captions = [
    'An automatic proposal adds a second person by the ben',
    'A repeated automatic proposal changes the same setting aga',
    'An unrelated automatic proposal makes the scene a different loc',
    'The final automatic proposal repeats the already performed act',
  ];
  for (const [index, segment] of f.shot.timeline.segments.entries()) {
    segment.camera.direction = captions[index];
    if (index >= 2) segment.camera.movement = 'slow-push-in';
  }
  bindGeneratedOpening(f); const before = copy({ project: f.project, openingEvidence: f.openingEvidence });
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  for (const caption of captions) assert.ok(!prompt.includes(caption));
  assert.match(prompt, /From 0 to 5 seconds, the camera pans left in a wide shot at eye level, focused on Snowfield, framing Mara\./);
  assert.match(prompt, /From 5 to 10 seconds, the camera pushes in at slow speed in a wide shot at eye level, focused on Snowfield, framing Mara\./);
  assert.ok(prompt.includes(f.shot.action));
  assert.deepEqual({ project: f.project, openingEvidence: f.openingEvidence }, before,
    'Every optional caption and full approval receipt remain available without becoming a second native action.');
});

test('human camera instructions and unknown or edited source ownership retain their full camera prose', () => {
  const changes = [
    { label: 'human idea', beforeBind: f => { f.project.idea = 'Keep this exact camera movement.'; } },
    { label: 'human reference note', beforeBind: f => { f.project.references = [{ id: 'human', notes: 'Keep this exact camera movement.' }]; } },
    { label: 'human shot comment', beforeBind: f => { f.project.comments = [{ id: 'note', shotId: f.shot.id, text: 'Keep this exact camera movement.' }]; } },
    { label: 'unknown source', afterBind: f => { delete f.project.story.generatedSource; } },
    { label: 'edited source', afterBind: f => { f.project.story.generatedSource.scriptDigest = 'a'.repeat(64); } },
    { label: 'unapproved opening', afterBind: f => { f.artifact.inspection.passed = false; } },
  ];
  for (const change of changes) {
    const f = approvedOpeningAliasFixture(), caption = 'The camera cuts to the reflective window while retaining the person at its edge.';
    f.shot.timeline.segments[1].camera.direction = caption;
    change.beforeBind?.(f); bindGeneratedOpening(f); change.afterBind?.(f);
    const before = copy({ project: f.project, openingEvidence: f.openingEvidence });
    const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
    assert.ok(prompt.includes(caption), change.label); assert.ok(prompt.includes(f.shot.action));
    assert.deepEqual({ project: f.project, openingEvidence: f.openingEvidence }, before);
  }
});

test('a current v3 approved opening renders its complete actor observation once and only later typed changes replace that baseline', () => {
  const f = approvedOpeningAliasFixture(), evidence = 'Mara stands beside the bench, facing the viewer, with both hands hidden by her coat.';
  Object.assign(f.openingEvidence.actorStates[0], { evidence, reason: 'Explicit synthetic full-source comparison.',
    position: 'DISCARDED PLANNED SCREEN POSITION', facing: 'DISCARDED PLANNED FACING', pose: 'DISCARDED PLANNED POSE', hands: 'DISCARDED PLANNED HANDS' });
  f.openingEvidence.independentCandidateInventory.items[2].facts = evidence;
  f.openingEvidence.evidenceBindings[f.id].observedFacts[0].facts = evidence;
  f.shot.timeline.segments[2].actors[f.id].endState.facing = 'toward the pine trees';
  f.shot.timeline.segments[2].actors[f.id].endState.pose = 'kneeling beside the bench';
  bindGeneratedOpening(f);
  const before = copy({ project: f.project, openingEvidence: f.openingEvidence });
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.equal(f.openingEvidence.version, 3); assert.equal(prompt.split(evidence).length - 1, 1);
  assert.doesNotMatch(prompt, /DISCARDED PLANNED/);
  const opening = prompt.slice(0, prompt.indexOf('From 0 to 10 seconds, the camera'));
  assert.doesNotMatch(opening, /facing toward the path|with the posture standing|physical travel stationary/);
  assert.match(prompt, /faces toward the pine trees and takes the posture kneeling beside the bench by 7\.5 seconds/);
  assert.match(prompt, /faces toward the path and takes the posture standing by 10 seconds/,
    'An explicit later typed return remains a real change, even when it equals the earlier proposed baseline.');
  assert.ok(prompt.includes(f.shot.action)); assert.deepEqual({ project: f.project, openingEvidence: f.openingEvidence }, before);
  assert.equal(f.shot.timeline.opening.actors[f.id].facing, 'toward the path');
});

test('optional automatic performance cannot promote an otherwise unframed and unchanged physical participant into native cast', () => {
  const f = approvedOpeningAliasFixture({ empty: true }), id = 'reserved_actor', name = 'Aster';
  const actor = { presence: 'offscreen', position: 'behind the ridge', facing: 'toward the path', travel: 'stationary', pose: 'standing' };
  f.project.story.characters.push({ id, name }); f.shot.characterIds.push(id);
  f.shot.camera.frameCast = { startIds: [], endIds: [] };
  f.shot.continuity.start.actors.push({ id, ...actor }); f.shot.continuity.end.actors.push({ id, ...actor });
  f.shot.timeline.opening.actors[id] = copy(actor);
  for (const segment of f.shot.timeline.segments) segment.actors[id] = { action: 'Aster waves at the viewer.', endState: copy(actor) };
  bindGeneratedOpening(f);
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.doesNotMatch(prompt, /Aster|waves at the viewer|reserved_actor/);
  assert.ok(prompt.includes(f.shot.action)); assert.match(prompt, /without an on-screen participant/);
  assert.deepEqual(f.project, before);
});

test('approved automatic first-image projection keeps latent future props and custodians diagnostic while preserving current visible props', () => {
  const f = approvedOpeningAliasFixture(), future = { id: 'future_costume', exists: true, location: 'not-yet-entered', ownerId: 'future_actor', visibility: 'hidden' };
  f.project.story.characters.push({ id: 'future_actor', name: 'Future visitor' });
  f.project.story.continuity.groups[0].props.push({ id: future.id, description: 'A luminous silver costume' });
  f.shot.continuity.start.props.push(copy(future)); f.shot.continuity.end.props.push(copy(future));
  f.shot.timeline.opening.props.push(copy(future));
  bindGeneratedOpening(f);
  const before = copy({ project: f.project, openingEvidence: f.openingEvidence });
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.doesNotMatch(prompt, /Future visitor|luminous silver costume|not-yet-entered|future_costume/);
  assert.match(prompt, /envelope rests on the bench seat/);
  assert.ok(prompt.includes(f.shot.action));
  assert.deepEqual({ project: f.project, openingEvidence: f.openingEvidence }, before);
  f.project.idea = 'Keep the complete hidden physical state that I supplied.';
  bindGeneratedOpening(f);
  const authored = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.match(authored, /luminous silver costume.*Future visitor.*concealed from view/);
});

test('an actual current-shot timed prop change remains native direction despite a hidden opening object', () => {
  const f = approvedOpeningAliasFixture(), prop = { id: 'concealed_object', exists: true, location: 'inside the box', ownerId: '', visibility: 'hidden' };
  f.project.story.continuity.groups[0].props.push({ id: prop.id, description: 'The cyan compass' });
  f.shot.continuity.start.props.push(copy(prop));
  f.shot.continuity.end.props.push({ ...copy(prop), location: 'on the bench', visibility: 'visible' });
  f.shot.timeline.opening.props.push(copy(prop));
  f.shot.timeline.segments[2].propChanges[prop.id] = { location: 'on the bench', visibility: 'visible' };
  bindGeneratedOpening(f);
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.doesNotMatch(prompt, /cyan compass is at inside the box/);
  assert.match(prompt, /cyan compass is now at on the bench and is now visible/);
  assert.deepEqual(f.project, before);
});

test('source-authored action and speech remain exact even when optional performance repeats their words', () => {
  const f = approvedOpeningAliasFixture(), line = { characterId: f.id, text: 'Keep the light here.', delivery: 'quietly' };
  f.shot.action = 'Mara raises one hand.'; f.project.story.script = f.shot.action;
  f.project.story.storyboard.sourceRanges[0] = { eventId: f.shot.beatId, mode: 'temporal-source-coverage',
    startOffset: 0, endOffset: f.shot.action.length, sourceText: f.shot.action };
  f.shot.dialogue = [line];
  f.shot.timeline.sourceCues = [{ index: 0, startOffset: 0, endOffset: f.shot.action.length, text: f.shot.action }];
  f.shot.timeline.sourceSequence = [{ kind: 'cue', index: 0 }, { kind: 'dialogue', index: 0 }];
  const last = f.shot.timeline.segments.at(-1);
  last.sourceCues = copy(f.shot.timeline.sourceCues); last.dialogue = [{ index: 0, ...line }]; last.sourceSequence = copy(f.shot.timeline.sourceSequence);
  for (const segment of f.shot.timeline.segments) segment.actors[f.id].action = f.shot.action + 'Mara briefly smiles.';
  bindGeneratedOpening(f);
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.equal(prompt.split(f.shot.action).length - 1, 1);
  assert.equal(prompt.split(line.text).length - 1, 1);
  assert.ok(prompt.indexOf(f.shot.action) < prompt.indexOf(line.text));
  assert.doesNotMatch(prompt, /briefly smiles/);
  assert.deepEqual(f.project, before);
});

test('explicit human directions retain supplemental performance even with current generated-source and approved-opening receipts', () => {
  const changes = [
    f => f.project.idea = 'Hold this deliberate gesture for eight seconds.',
    f => f.project.script = 'At eight seconds, add the deliberate gesture.',
    f => f.project.style = 'Use the deliberately authored gesture.',
    f => f.project.references = [{ id: 'human-reference', description: 'Keep the deliberate gesture.' }],
    f => f.project.references = [{ id: 'human-reference', notes: 'Perform the deliberate gesture.' }],
    f => f.project.comments = [{ id: 'human-comment', shotId: f.shot.id, text: 'Add the deliberate gesture.' }],
  ];
  for (const change of changes) {
    const f = approvedOpeningAliasFixture(), performance = 'Mara performs the deliberately authored gesture.';
    f.shot.timeline.segments[1].actors[f.id].action = performance;
    change(f); bindGeneratedOpening(f);
    const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
    assert.ok(prompt.includes(performance)); assert.ok(prompt.includes(f.shot.action));
    assert.deepEqual(f.project, before);
  }
});

test('unknown or stale generated source and unapproved opening paths retain their existing supplemental directions', () => {
  const changes = [
    f => delete f.project.story.generatedSource,
    f => f.project.story.generatedSource.scriptDigest = 'a'.repeat(64),
    f => f.project.story.generatedSource.inputAuthorityDigest = 'b'.repeat(64),
    f => f.project.story.manualStoryEdit = true,
    f => f.artifact.inspection.passed = false,
    f => f.openingEvidence.sourceHash = 'c'.repeat(64),
    f => f.project.materials.artifacts = [],
    f => f.settings.guideSourceId = 'another-opening',
  ];
  for (const change of changes) {
    const f = approvedOpeningAliasFixture(), performance = 'Mara checks the envelope seam with a fingertip.';
    f.shot.timeline.segments[1].actors[f.id].action = performance;
    bindGeneratedOpening(f); change(f);
    const before = copy({ project: f.project, openingEvidence: f.openingEvidence }), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
    assert.ok(prompt.includes(performance)); assert.ok(prompt.includes(f.shot.action));
    assert.deepEqual({ project: f.project, openingEvidence: f.openingEvidence }, before);
  }
});

test('an inherited same-set start retains its existing supplemental direction rather than claiming first-opening source authority', () => {
  const f = approvedOpeningAliasFixture(), performance = 'Mara checks the path before the next step.';
  f.shot.timeline.segments[1].actors[f.id].action = performance;
  bindGeneratedOpening(f);
  f.project.plan.shots.unshift({ id: 'preceding-shot', dialogue: [], continuity: { groupId: f.shot.continuity.groupId } });
  assert.equal(directorOpeningRequirementPolicy(f.project, f.shot).mode, 'continuity-locked');
  assert.equal(directorApprovedOpeningEvidence(f.project, f.shot, f.artifact), null);
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.ok(prompt.includes(performance)); assert.ok(prompt.includes(f.shot.action));
  assert.deepEqual(f.project, before);
});

test('a terminal picture instruction authored in exact source remains native authority under the automatic guard', () => {
  const f = approvedOpeningAliasFixture(), action = 'Mara waves. The picture fades to black.';
  f.shot.action = action; f.project.story.script = action;
  f.project.story.storyboard.sourceRanges[0] = { eventId: f.shot.beatId, mode: 'temporal-source-coverage',
    startOffset: 0, endOffset: action.length, sourceText: action };
  f.shot.timeline.sourceCues = [{ index: 0, startOffset: 0, endOffset: action.length, text: action }];
  const last = f.shot.timeline.segments.at(-1);
  last.sourceCues = copy(f.shot.timeline.sourceCues); last.camera.endPicture = 'black';
  last.actors[f.id].action = action + ' Unrequested smoke fills the picture.';
  bindGeneratedOpening(f);
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.equal(prompt.split(action).length - 1, 1);
  assert.match(prompt, /At 10 seconds, the picture ends on black/);
  assert.doesNotMatch(prompt, /Unrequested smoke/);
  assert.equal(last.actors[f.id].action, action + ' Unrequested smoke fills the picture.');
  assert.deepEqual(f.project, before);
});

test('an exact approved opening and current-location alias shares its native picture label at frame zero while retaining complete source and identity roles', async t => {
  for (const empty of [true, false]) await t.test(empty ? 'one picture and no actor' : 'canonical actor plus actual opening picture', () => {
    const f = approvedOpeningAliasFixture({ empty }), before = copy({ project: f.project, shot: f.shot, settings: f.settings,
      referenceBindings: f.referenceBindings, openingEvidence: f.openingEvidence, artifact: f.artifact }), picture = empty ? '<Picture 1>' : '<Picture 2>';
    const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
    assert.ok(prompt.includes(`${picture} defines the physical setting Snowfield`));
    assert.ok(prompt.includes(`this same picture is the exact approved first frame of [Shot 1] at 0.00 seconds`));
    assert.ok(prompt.startsWith(`For the target video, at 0.00 seconds into the target video, ${picture} (from [Shot 1]) is fully referenced.\n\nsubject_definitions:`));
    assert.ok(prompt.includes(`The scene begins in the exact approved opening composition and physical starting instant shown in ${picture}, including its current lighting and weather.`));
    assert.ok(prompt.includes(`this same ${picture} is anchored as the opening composition at 0.00 seconds`));
    assert.ok(prompt.includes(`${picture}: fully_preserved - its defined physical setting and exact opening composition at 0.00 seconds role is retained.`));
    assert.doesNotMatch(prompt, /separately supplied first-frame composition/);
    if (!empty) assert.match(prompt, /<Picture 1> defines the canonical identity and wardrobe of Mara/);
    assert.equal(prompt.split(f.shot.action).length - 1, 1);
    for (const cue of f.shot.timeline.sourceCues) assert.ok(prompt.includes(cue.text));
    assert.deepEqual({ project: f.project, shot: f.shot, settings: f.settings, referenceBindings: f.referenceBindings,
      openingEvidence: f.openingEvidence, artifact: f.artifact },
    { project: before.project, shot: before.shot, settings: before.settings, referenceBindings: before.referenceBindings,
      openingEvidence: before.openingEvidence, artifact: before.artifact });
  });
});

test('separate guides, other reference roles and nonmatching source-grounded receipts never become exact first-picture aliases', () => {
  const changes = [
    f => f.settings.guideSourceId = 'different-guide',
    f => { f.settings.referenceSourceIds = ['different-location']; f.referenceBindings = [{ sourceId: 'different-location', role: 'location', entityId: f.shot.locationId }]; },
    f => f.referenceBindings[0].role = 'character',
    f => f.referenceBindings[0].entityId = 'another-location',
    f => f.openingEvidence.sourceId = 'different-receipt-source',
    f => f.openingEvidence.sourceHash = 'a'.repeat(64),
    f => f.openingEvidence.requirementFingerprint = 'b'.repeat(64),
    f => f.openingEvidence.observation.facts = 'A forged opening caption.',
    f => f.artifact.inspection.passed = false,
    f => f.artifact.inspection.openingStateGate.sceneStates[0].verdict = 'uncertain',
    f => f.project.story.manualStoryEdit = true,
    f => f.shot.connection = 'continue',
    f => f.project.materials.artifacts = [],
  ];
  for (const change of changes) {
    const f = approvedOpeningAliasFixture({ empty: true }); change(f);
    // A connection edit deliberately refreshes only this test's timed contract;
    // it cannot turn a continuation into an approved automatic composition cut.
    if (f.shot.connection === 'continue') f.bind();
    const before = copy({ project: f.project, settings: f.settings, openingEvidence: f.openingEvidence });
    const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
    assert.doesNotMatch(prompt, /exact approved first frame|exact approved opening composition|anchored as the opening composition/);
    assert.ok(prompt.includes(f.shot.action));
    assert.deepEqual({ project: f.project, settings: f.settings, openingEvidence: f.openingEvidence }, before);
  }
});

test('a mixed exact source sentence retains both continuous appearance and the timed performed action', () => {
  const condition = 'The distant ridge grades from violet to amber. ', event = 'Mara lifts the lantern.';
  const f = fixture({ action: condition + event });
  sourceRoleFixture(f, [{ startOffset: 0, endOffset: condition.length, role: 'established-condition' },
    { startOffset: condition.length, endOffset: f.shot.action.length, role: 'performed-event' }]);
  const before = copy(f.project), prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.equal(prompt.split(condition.trim()).length - 1, 1); assert.equal(prompt.split(event).length - 1, 1);
  assert.ok(prompt.includes('From 7.5 to 10 seconds, ' + condition + event));
  assert.deepEqual(f.project, before);
});

test('a malformed source role projection cannot silently omit part of the written action', () => {
  const f = fixture();
  sourceRoleFixture(f, [{ startOffset: 0, endOffset: f.shot.action.length, role: 'performed-event' }]);
  f.shot.timeline.sourceRolePartition.cues[0].parts[0].endOffset--;
  f.bind();
  assert.throws(() => directorH3NativeShotPrompt(f.project, f.shot, f.settings, f), /complete final H3 source role part/);
});

test('whole manual edits and other model profiles never receive an H3 rewrite and selected pictures exclude the separate guide', () => {
  const f = fixture(), manual = 'Human direction: preserve <Picture 1> exactly, and say 안녕!';
  f.shot.prompt = manual; assert.equal(directorH3NativeShotPrompt(f.project, f.shot, f.settings, f), null); assert.equal(f.shot.prompt, manual);
  f.bind(); assert.equal(directorH3NativeShotPrompt(f.project, f.shot, { ...f.settings, recipeId: 'ltx23' }, f), null);
  assert.throws(() => directorH3NativeShotPrompt(f.project, f.shot, { ...f.settings, referenceSourceIds: ['not-selected-canon'] }, f), /Bind every actual H3 reference/);
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, { ...f.settings, referenceSourceIds: ['snow-canon', 'cast-canon'] }, f);
  assert.match(prompt, /<Picture 1> defines the physical setting Snowfield/); assert.match(prompt, /<Picture 2> defines the canonical identity and wardrobe of Mara/);
  assert.match(prompt, /supplied first-frame image/); assert.doesNotMatch(prompt, /<Picture 3>|actual-first-image/);
});

test('literal source, performance, final outcome and deliberate no-speech policy remain intact beyond the short authoring summaries', () => {
  const action = 'A complete authored source passage. '.repeat(20) + 'Keep the distinctive final seal visible.';
  const f = fixture({ action }); f.project.idea = 'A silent film without dialogue.';
  const gesture = 'Mara turns the envelope to show its distinctive red seal and taps its upper edge with one finger.';
  f.shot.timeline.segments[1].actors[f.id].action = gesture; f.bind();
  const outcome = 'Mara has returned the envelope to its intended recipient.';
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, { ...f, finalOutcome: outcome });
  assert.ok(prompt.includes(action)); assert.ok(prompt.includes(gesture)); assert.ok(prompt.includes(outcome));
  assert.match(prompt, /no dialogue, narration or other spoken words/); assert.equal(f.shot.action, action);
});

function executionWriterFixture(f, output) {
  const calls = [], model = { id: f.project.modelId, name: 'Local writer', installed: true, available: true, context: 8192,
    sha256: 'b'.repeat(64), modelPath: 'owned-writer.gguf' };
  const runtime = { async generate(request) { calls.push(copy({ ...request, signal: undefined })); return copy(typeof output === 'function' ? await output(request) : output); } };
  const service = createDirectorShotExecutionProjection({ runtime, modelState: async () => ({ ready: true, models: [model] }) });
  return { calls, model, service };
}
function proposedExecution(f) {
  return { windows: f.shot.timeline.segments.map((segment, index) => ({ index, sourceCueIndices: [0],
    visualDirection: index === 0 ? 'The actual opening holds its directly observed violet-lit snowfield composition while Mara remains visibly beside the bench.'
      : index === 1 ? 'A measured pan develops the established view, keeping Mara and the bench in the same continuous physical space.'
      : index === 2 ? 'The frame settles across the path as the visible bench and standing figure remain present under the established light.'
      : 'The final view completes the shot with the same standing figure, bench, path and sustained violet illumination visible together.' })),
    terminalResult: 'Mara remains beside the bench in the established violet-lit snowfield.' };
}
const projectionArgs = f => ({ project: f.project, shot: f.shot, settings: f.settings, referenceBindings: f.referenceBindings, openingEvidence: f.openingEvidence });

test('approved actorless scene activity reaches the timed reviewer and native H3 paragraph while stale edits cannot reuse the receipt', () => {
  const f = fixture({ empty: true, action: 'Cloud shadows cross the snowfield before clear light returns.' });
  const activity = 'A band of cloud shadow moves across the snowfield and clears the path. Ω';
  f.shot.timeline.segments[1].sceneActivity = activity;
  f.bind(); bindReviewedProductionFixture(f.project, { originalStory: 'Passing clouds change the light across an empty field.' });
  const before = copy(f.project), review = directorTimedDirectionReview(f.shot);
  assert.equal(review.segments[1].sceneActivity, activity);
  assert.equal(Object.hasOwn(review.segments[0], 'sceneActivity'), false);
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.ok(prompt.includes('From 2.5 to 5 seconds, ' + activity));
  assert.equal(prompt.split(activity).length - 1, 1);
  assert.deepEqual(f.project, before);
  f.shot.timeline.segments[1].sceneActivity = 'A different unreviewed scene change.';
  assert.equal(directorTimelineCurrent(f.shot), false);
  assert.equal(directorTimedDirectionReview(f.shot), undefined);
});
test('source-owned scene activity remains an exact fallible execution hint and never competes with the native visual direction', async () => {
  const f = approvedOpeningAliasFixture({ empty: true });
  const activity = 'A fallible proposed flash lights the far snowfield without changing the current source.';
  f.shot.timeline.segments[2].sceneActivity = activity;
  bindGeneratedOpening(f);
  const before = copy(f.project), args = projectionArgs(f);
  const input = directorShotExecutionProjectionInput(args), language = directorShotExecutionProjectionLanguageInput(input);
  assert.equal(input.stagingProposal.windows[2].sceneActivity, activity);
  assert.equal(language.stagingProposal.cameras[2].sceneActivity, activity);
  assert.equal(Object.hasOwn(language.stagingProposal.cameras[0], 'sceneActivity'), false);
  assert.deepEqual(language.source.passage, input.source.passage);
  const nativeWithoutProjection = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.equal(nativeWithoutProjection.includes(activity), false, 'An unapproved hint is not an added source requirement.');
  const output = { windows: f.shot.timeline.segments.map((segment, index) => ({ index, sourceCueIndices: [0],
    visualDirection: 'The empty snowfield remains under the steady source-established violet light while the camera develops its continuous view.' })),
    terminalResult: 'The unchanged snowfield and steady violet illumination remain visible.' };
  const writer = executionWriterFixture(f, output), receipt = await writer.service.compose(args);
  const request = JSON.parse(writer.calls[0].messages.at(-1).content);
  assert.equal(request.CURRENT.stagingProposal.cameras[2].sceneActivity, activity);
  assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
  const native = directorH3NativeShotPrompt(f.project, f.shot, f.settings, { ...f, executionProjection: receipt });
  assert.ok(native.includes(output.windows[2].visualDirection));
  assert.equal(native.includes(activity), false);
  assert.deepEqual(f.project, before);
  f.shot.timeline.segments[2].sceneActivity = 'A changed execution proposal.';
  bindGeneratedOpening(f);
  assert.equal(directorShotExecutionProjectionCurrent(args, receipt), false);
  assert.throws(() => directorH3NativeShotPrompt(f.project, f.shot, f.settings, { ...f, executionProjection: receipt }), /current source-bound/);
});

test('source-bound execution rewrites a visual performance without altering original source or using its receipt as QA approval', async () => {
  const f = approvedOpeningAliasFixture(); bindGeneratedOpening(f);
  const before = copy(f.project), writer = executionWriterFixture(f, proposedExecution(f)), args = projectionArgs(f);
  const receipt = await writer.service.compose(args);
  assert.equal(writer.calls.length, 1); assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
  assert.equal(receipt.input.source.action, f.shot.action); assert.equal(receipt.input.source.passage.sourceText, f.project.story.script);
  assert.equal(directorShotExecutionProjectionCurrent(args, receipt), true);
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, { ...f, executionProjection: receipt });
  assert.ok(prompt.includes(receipt.projection.windows[0].visualDirection)); assert.ok(prompt.includes(receipt.projection.terminalResult));
  assert.ok(!prompt.includes(f.shot.action)); assert.deepEqual(f.project, before);
  assert.ok(writer.calls[0].messages[0].content.includes('not fixed action timestamps'));
  assert.equal(writer.calls[0].maxTokens, 2048); assert.ok(receipt.attempts[0].inputTokens + 2048 <= 8192);
});

test('a current execution receipt is reused without calling AI and rechecked against the selected writer file', async () => {
  const f = approvedOpeningAliasFixture(); bindGeneratedOpening(f); const args = projectionArgs(f), writer = executionWriterFixture(f, proposedExecution(f));
  const receipt = await writer.service.compose(args);
  assert.deepEqual(await writer.service.compose({ ...args, previous: receipt }), receipt); assert.equal(writer.calls.length, 1);
  assert.equal(directorShotExecutionProjectionCurrent(args, receipt), true); assert.equal(writer.calls.length, 1);
  writer.model.sha256 = 'c'.repeat(64);
  const refreshed = await writer.service.compose({ ...args, previous: receipt });
  assert.equal(writer.calls.length, 2); assert.notEqual(refreshed.receiptDigest, receipt.receiptDigest); assert.equal(refreshed.model.sha256, writer.model.sha256);
});

test('writer transport preserves all exact observed facts and screenplay but excludes duplicate approval archives and automatic clipped captions', async () => {
  const f = approvedOpeningAliasFixture();
  f.shot.timeline.segments[1].camera.direction = 'An automatically repeated caption ends in the middle of a w';
  f.shot.timeline.segments[1].actors[f.id].action = 'An optional and conflicting proposed gesture.';
  bindGeneratedOpening(f);
  const input = directorShotExecutionProjectionInput(projectionArgs(f)), packet = directorShotExecutionProjectionLanguageInput(input);
  assert.equal(packet.source.passage.sourceText, input.source.passage.sourceText);
  assert.deepEqual(packet.source.sourceCues, input.source.sourceCues);
  for (const key of ['observation', 'actorStates', 'propStates', 'sceneStates', 'independentCandidateInventory', 'evidenceBindings'])
    assert.deepEqual(packet.actualOpening[key], input.actualOpening[key]);
  assert.equal(Object.hasOwn(packet.actualOpening, 'intentReview'), false);
  assert.equal(Object.hasOwn(packet.actualOpening, 'actualComparison'), false);
  assert.ok(!JSON.stringify(packet).includes(f.shot.timeline.segments[1].camera.direction));
  assert.ok(!JSON.stringify(packet).includes(f.shot.timeline.segments[1].actors[f.id].action));
  const writer = executionWriterFixture(f, proposedExecution(f)), receipt = await writer.service.compose(projectionArgs(f));
  assert.equal(receipt.input.stagingProposal.windows[1].camera.direction, f.shot.timeline.segments[1].camera.direction);
  assert.deepEqual(receipt.input.actualOpening.intentReview, input.actualOpening.intentReview);
});

test('current source-bound execution excludes fallible automatic geometry from video prose while retaining actual opening observations', async () => {
  const f = approvedOpeningAliasFixture(), group = f.project.story.continuity.groups[0];
  group.layout = 'An optional proposed balcony floats above the unseen far wall.';
  group.axis = 'optional invented geometry axis';
  f.shot.timeline.segments[0].camera.framedActorIds = [];
  bindGeneratedOpening(f); const before = copy(f.project), writer = executionWriterFixture(f, proposedExecution(f));
  const withoutProjection = directorH3NativeShotPrompt(f.project, f.shot, f.settings, f);
  assert.ok(withoutProjection.includes(group.layout)); assert.ok(withoutProjection.includes(group.axis));
  const receipt = await writer.service.compose(projectionArgs(f));
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, { ...f, executionProjection: receipt });
  assert.ok(!prompt.includes(group.layout)); assert.ok(!prompt.includes(group.axis));
  assert.ok(!prompt.includes('Physical state outside the opening camera view'));
  assert.ok(prompt.includes(f.openingEvidence.actorStates[0].evidence));
  assert.deepEqual(f.project, before);
});

test('source, real opening, settings, timing, writer and projection changes invalidate the complete execution receipt', async t => {
  const mutations = [
    ['source', f => { f.project.story.script += ' Another source event.'; }],
    ['opening', f => { f.openingEvidence.sourceHash = 'e'.repeat(64); }],
    ['settings', f => { f.settings.steps = 8; }],
    ['timing', f => { f.shot.timeline.segments[0].endSeconds += .1; }],
    ['writer', f => { f.project.modelId = 'other-writer'; }],
  ];
  for (const [name, mutate] of mutations) await t.test(name, async () => {
    const f = approvedOpeningAliasFixture(); bindGeneratedOpening(f); const args = projectionArgs(f), writer = executionWriterFixture(f, proposedExecution(f));
    const receipt = await writer.service.compose(args); mutate(f); assert.equal(directorShotExecutionProjectionCurrent(args, receipt), false);
  });
  const f = approvedOpeningAliasFixture(); bindGeneratedOpening(f); const args = projectionArgs(f), writer = executionWriterFixture(f, proposedExecution(f));
  const receipt = await writer.service.compose(args); receipt.projection.terminalResult = 'A forged new ending.';
  assert.equal(directorShotExecutionProjectionCurrent(args, receipt), false);
  assert.throws(() => directorH3NativeShotPrompt(f.project, f.shot, f.settings, { ...f, executionProjection: receipt }), /current source-bound/);
});

test('an execution projection keeps exact spoken text in its original spoken window while visual cues may span windows', async () => {
  const f = approvedOpeningAliasFixture(), line = { characterId: f.id, text: '여기 있어요.', delivery: 'quietly' };
  f.shot.dialogue = [line]; f.shot.timeline.segments[2].dialogue = [{ index: 0, ...line }];
  f.shot.timeline.segments[2].sourceSequence = [{ kind: 'dialogue', index: 0 }]; bindGeneratedOpening(f);
  const writer = executionWriterFixture(f, proposedExecution(f)), receipt = await writer.service.compose(projectionArgs(f));
  const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, { ...f, executionProjection: receipt });
  assert.ok(prompt.includes(line.text)); assert.equal(prompt.split(line.text).length - 1, 1);
  assert.ok(prompt.slice(prompt.indexOf('From 5 to 7.5 seconds'), prompt.indexOf('From 7.5 to 10 seconds')).includes(line.text));
  assert.deepEqual(receipt.input.source.dialogue, [line]);
});

test('projection scope leaves human, unknown, edited and inherited authoring paths unchanged', async t => {
  for (const [name, change] of [
    ['human idea', f => { f.project.idea = 'A deliberately authored idea.'; }],
    ['human reference', f => { f.project.references = [{ description: 'Keep my specified camera view.' }]; }],
    ['unknown source', f => { delete f.project.story.generatedSource; }],
    ['manual prompt', f => { f.shot.prompt = 'My authored complete prompt.'; }],
    ['inherited continuation', f => { f.shot.connection = 'continue'; f.bind(); }],
  ]) await t.test(name, async () => {
    const f = approvedOpeningAliasFixture(); bindGeneratedOpening(f); change(f); const writer = executionWriterFixture(f, proposedExecution(f));
    assert.equal(directorShotExecutionProjectionScope(projectionArgs(f)), null);
    assert.equal(directorShotExecutionProjectionInput(projectionArgs(f)), null);
    assert.equal(await writer.service.compose(projectionArgs(f)), null); assert.equal(writer.calls.length, 0);
  });
});

test('an incomplete source link is retried and never saved as a valid execution or a semantic pass', async () => {
  const f = approvedOpeningAliasFixture(); bindGeneratedOpening(f); const invalid = proposedExecution(f);
  invalid.windows.forEach(window => { window.sourceCueIndices = []; });
  const writer = executionWriterFixture(f, invalid);
  await assert.rejects(() => writer.service.compose(projectionArgs(f)), error => {
    assert.equal(error.code, 'director_execution_projection_output_invalid'); assert.equal(error.executionProjection.status, 'failed');
    assert.equal(error.executionProjection.semanticApproval, false); assert.equal(error.executionProjection.attempts.length, 2); return true;
  });
  assert.equal(writer.calls.length, 2);
});

test('a generated direction ending mid-sentence is repaired before any video generation prompt can use it', async () => {
  const f = approvedOpeningAliasFixture(); bindGeneratedOpening(f); const invalid = proposedExecution(f);
  invalid.windows[1].visualDirection = 'Mara starts a step toward the';
  const writer = executionWriterFixture(f, request => request.messages[1].content.includes('correction') ? proposedExecution(f) : invalid);
  const receipt = await writer.service.compose(projectionArgs(f));
  assert.equal(writer.calls.length, 2); assert.equal(receipt.attempts[0].status, 'rejected'); assert.equal(receipt.attempts[1].status, 'accepted');
  assert.equal(receipt.projection.windows[1].visualDirection.endsWith('.'), true);
});

test('source quotations remain complete source data and do not become a regex-derived visible-lettering admission requirement', async t => {
  for (const suffix of [' Mara says, “Welcome.”', ' The path is called "the silver ribbon".', ' A sign displays "HOME".']) await t.test(suffix, async () => {
    const f = approvedOpeningAliasFixture(); f.shot.action += suffix; f.project.story.script = f.shot.action;
    Object.assign(f.project.story.storyboard.sourceRanges[0], { endOffset: f.shot.action.length, sourceText: f.shot.action });
    Object.assign(f.shot.timeline.sourceCues[0], { endOffset: f.shot.action.length, text: f.shot.action });
    Object.assign(f.shot.timeline.segments[3].sourceCues[0], f.shot.timeline.sourceCues[0]);
    if (suffix.includes('Welcome')) {
      const line = { characterId: f.id, text: 'Welcome.', delivery: 'quietly' };
      f.shot.dialogue = [line]; f.shot.timeline.segments[2].dialogue = [{ index: 0, ...line }];
      f.shot.timeline.segments[2].sourceSequence = [{ kind: 'dialogue', index: 0 }];
    }
    bindGeneratedOpening(f); const before = copy(f.project), writer = executionWriterFixture(f, proposedExecution(f));
    const receipt = await writer.service.compose(projectionArgs(f));
    assert.equal(writer.calls.length, 1); assert.equal(receipt.input.source.action, f.shot.action);
    assert.equal(directorShotExecutionProjectionLanguageInput(receipt.input).source.passage.sourceText, f.project.story.script);
    assert.equal(Object.hasOwn(receipt.input.source, 'literalText'), false);
    assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
    const prompt = directorH3NativeShotPrompt(f.project, f.shot, f.settings, { ...f, executionProjection: receipt });
    if (suffix.includes('Welcome')) { assert.equal(prompt.split('Welcome.').length - 1, 1); assert.ok(prompt.includes('<d>[English] Welcome.</d>')); }
    assert.deepEqual(f.project, before);
  });
});
