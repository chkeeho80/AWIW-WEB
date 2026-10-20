import test from 'node:test';
import assert from 'node:assert/strict';
import { directorShotMaterialCharacterIds, directorMaterialTasks, directorShotMaterialReferences } from '../backend/director-materials.mjs';
import { normalizeDirectorShotSchedule, normalizeDirectorShotTimeline } from '../backend/director-shot-timeline.mjs';
import { directorContinuityStateDigest, directorContinuityStateText, directorPromptProvenance,
  directorStructuredShotPrompt, directorTimelineProvenance } from '../backend/director-shot-contract.mjs';

function project(windowFrames = [[], [], [], []]) {
  const established = { presence: 'in-scene', position: 'Beside the table', facing: 'Toward the doorway', travel: 'stationary', pose: 'Standing with hands down' };
  const absent = { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' };
  const entrant = { ...established, position: 'Inside the doorway' };
  const input = { duration: 10, characterIds: ['established', 'entrant'], locationId: 'room', newSet: true, physicalSchedule: true,
    startingState: { actors: [{ id: 'established', ...Object.fromEntries(Object.entries(established).filter(([key]) => key !== 'presence')) }], props: [] },
    initialActorPlacements: { established, entrant: absent }, sourceAction: 'The camera explores the room. The entrant steps inside the doorway.',
    sourcePassage: 'The camera explores the room. The entrant steps inside the doorway.', dialogue: [] };
  const schedule = normalizeDirectorShotSchedule({ dialogueWindows: {}, connection: 'cut', openingPlacements: structuredClone(input.initialActorPlacements),
    windows: [0, 1, 2, 3].map(index => ({ actors: { established: { performance: '', ...structuredClone(established) },
      entrant: { performance: '', ...structuredClone(index ? entrant : absent) } }, propChanges: {} })) }, input);
  const direction = normalizeDirectorShotTimeline({ firstPicture: 'An eye-level wide room view shows the table and doorway in soft interior light, with only the supplied opening camera cast visible.', windows: windowFrames.map(ids => ({
    camera: { shotSize: 'wide', angle: 'eye-level', movement: 'static', focusEntityId: 'room', framedActorIds: ids, endPicture: 'scene' },
    sound: { ambience: '', effects: '', music: '' } })) }, input, { schedule });
  const p = { id: 'film', environmentId: 'owner', recipeId: 'minimax-h3-ref2va', videoSettings: { width: 1344, height: 768 }, references: [],
    story: { id: 'story', status: 'confirmed', characters: [{ id: 'established', name: 'Established', appearance: 'A person in a dark jacket.', referenceIds: [] },
      { id: 'entrant', name: 'Entrant', appearance: 'A person in a light coat.', referenceIds: [] }],
      locations: [{ id: 'room', name: 'Room', description: 'A table beside the doorway.', referenceIds: [] }],
      continuity: { version: 1, groups: [{ id: 'room-set', locationId: 'room', layout: 'A table beside the doorway.', axis: 'Door to table', cameraSide: 'Near side', props: [] }] } },
    plan: { shots: [] } };
  const shot = { id: 'shot', title: 'Room', duration: 10, characterIds: [...input.characterIds], locationId: input.locationId,
    connection: direction.connection, action: input.sourceAction, dialogue: [], camera: direction.camera, sound: direction.sound, timeline: direction.timeline,
    continuity: { groupId: 'room-set', cameraSide: 'Near side', start: direction.continuity.start, end: direction.continuity.end, transitionReason: '' },
    startState: directorContinuityStateText(direction.continuity.start), endState: directorContinuityStateText(direction.continuity.end), prompt: '' };
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  shot.timelineProvenance = directorTimelineProvenance(shot);
  shot.prompt = directorStructuredShotPrompt(shot, p.story); shot.promptProvenance = directorPromptProvenance('', shot.prompt);
  p.plan.shots.push(shot);
  return p;
}

test('a zero-visible-cast current shot excludes canonical portraits while retaining its complete physical cast ledger', () => {
  const p = project(), shot = p.plan.shots[0], before = structuredClone(p);
  assert.deepEqual(shot.characterIds, ['established', 'entrant']); assert.equal(shot.continuity.start.actors.length, 1);
  assert.deepEqual(directorShotMaterialCharacterIds(p, shot), []);
  const tasks = directorMaterialTasks(p, { shotIds: [shot.id], includeComplete: true });
  assert.deepEqual(tasks.map(task => task.kind), ['location', 'opening']);
  const opening = tasks.find(task => task.kind === 'opening'), location = tasks.find(task => task.kind === 'location');
  assert.deepEqual(opening.dependencyTaskIds, [location.id]);
  const known = directorMaterialTasks(p, { includeComplete: true }).map(task => ({ ...task, sourceId: 'source-' + task.id }));
  assert.deepEqual(directorShotMaterialReferences(p, shot, { currentMaterials: known }).map(item => item.role), ['location', 'prop']);
  assert.deepEqual(p, before, 'canonical selection never deletes off-camera world actors, authored source or saved film materials');
});

test('an intermediate entrant retains its identity material even when both opening and ending frame casts are empty', () => {
  const p = project([[], ['entrant'], [], []]), shot = p.plan.shots[0];
  assert.deepEqual(shot.camera.frameCast, { startIds: [], endIds: [] });
  assert.deepEqual(directorShotMaterialCharacterIds(p, shot), ['entrant']);
  const tasks = directorMaterialTasks(p, { shotIds: [shot.id], includeComplete: true });
  assert.deepEqual(tasks.filter(task => task.kind === 'character').map(task => task.entityId), ['entrant']);
  const known = directorMaterialTasks(p, { includeComplete: true }).map(task => ({ ...task, sourceId: 'source-' + task.id }));
  assert.deepEqual(directorShotMaterialReferences(p, shot, { currentMaterials: known }).map(item => item.id), [
    known.find(item => item.kind === 'character' && item.entityId === 'entrant').id,
    known.find(item => item.kind === 'location').id, known.find(item => item.kind === 'opening').id]);
});

test('visible actors in any timed window retain their normal canonical order and opening dependencies', () => {
  const p = project([['established'], ['entrant'], ['entrant', 'established'], ['established']]), shot = p.plan.shots[0];
  assert.deepEqual(directorShotMaterialCharacterIds(p, shot), ['established', 'entrant']);
  const tasks = directorMaterialTasks(p, { shotIds: [shot.id], includeComplete: true }), opening = tasks.find(task => task.kind === 'opening');
  assert.deepEqual(tasks.filter(task => task.kind === 'character').map(task => task.entityId), ['established', 'entrant']);
  assert.ok(opening.dependencyTaskIds.includes(tasks.find(task => task.entityId === 'established').id));
  assert.ok(!opening.dependencyTaskIds.includes(tasks.find(task => task.entityId === 'entrant').id), 'a later entrant is an identity input to its video, not a person added to frame zero');
});

test('manual story, whole prompt, missing timeline and stale timed authority keep the full authored canonical selection', () => {
  for (const kind of ['manual-story', 'whole-prompt', 'missing-timeline', 'stale-timeline', 'stale-state']) {
    const p = project(), shot = p.plan.shots[0];
    if (kind === 'manual-story') p.story.manualStoryEdit = true;
    if (kind === 'whole-prompt') shot.prompt += '\nKeep my manually authored selection.';
    if (kind === 'missing-timeline') { delete shot.timeline; delete shot.timelineProvenance; }
    if (kind === 'stale-timeline') shot.timeline.segments[0].camera.framedActorIds = ['established'];
    if (kind === 'stale-state') shot.startState += '\nMy specific starting state.';
    assert.deepEqual(directorShotMaterialCharacterIds(p, shot), ['established', 'entrant'], kind);
    assert.equal(directorMaterialTasks(p, { shotIds: [shot.id], includeComplete: true }).filter(task => task.kind === 'character').length, 2, kind);
  }
});

test('unknown or duplicate current timed frame identities are rejected rather than stripped from a canonical selection', () => {
  for (const ids of [['unknown'], ['entrant', 'entrant']]) {
    const p = project(), shot = p.plan.shots[0];
    shot.timeline.segments[1].camera.framedActorIds = ids; shot.timelineProvenance = directorTimelineProvenance(shot);
    assert.throws(() => directorShotMaterialCharacterIds(p, shot), { code: 'director_material_plan_required' });
  }
});
