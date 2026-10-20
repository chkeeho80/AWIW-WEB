import test from 'node:test';
import assert from 'node:assert/strict';
import { directorShotProgressScopes, directorShotProgressMessages, directorShotProgressSchema,
  normalizeDirectorShotProgress } from '../backend/director-shot-progress.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

// Original native failure: the first pair demanded hand removal during the
// weight shift; the third pair claimed its neighboring beats were skipped.
// These mocked transport assertions do not claim a native semantic pass.
function fixture() {
  const descriptions = [
    'The young man stands centrally, hands in his suit pockets, looking at the viewer.',
    'The young man shifts his weight slightly, moving away from the perfect center.',
    'The young man slowly removes both hands from his suit pockets and lets them hang at his sides.',
    'The young man reaches out and gently adjusts the bouquet on the white-clothed table.',
    'The young man turns his gaze away from the viewer toward the blue curtains.',
  ];
  const results = ['Centered, hands in pockets.', 'Slightly off-center, weight shifted naturally.',
    'Both hands hanging naturally at his sides.', 'The bouquet is slightly repositioned on the table.', 'Facing the blue curtains.'];
  const beats = descriptions.map((description, index) => ({ id: 'beat_' + index, title: 'Beat ' + index,
    description, cause: 'Complete original cause ' + index, result: results[index],
    characterIds: ['man'], locationId: 'room', groupId: 'world' }));
  const story = { title: 'The Adjustment', synopsis: 'Break a posed formality.', bible: 'One navy suit and one furnished room.',
    script: descriptions.join(' '), endingPrompt: results[4], beats, characters: [{ id: 'man', name: 'Young Man', appearance: 'A man wearing a navy three-piece suit.' }],
    locations: [{ id: 'room', name: 'Ornate Room', description: 'Blue curtains and a white-clothed round table.' }],
    continuity: { objective: 'Relax the pose and adjust the bouquet.', groups: [{ id: 'world', locationId: 'room',
      layout: 'Curtains behind the actor and table to the right.', props: [] }] } };
  const shots = beats.map((beat, index) => ({ id: 'shot_' + index, beatId: beat.id, duration: 12,
    action: index === 1 ? 'The young man shifts his weight slightly away from center while keeping both hands in his suit pockets.' : beat.description,
    startState: index ? results[index - 1] : 'The man stands centered.', endState: results[index],
    characterIds: ['man'], locationId: 'room', connection: index ? 'continue' : 'cut', prompt: beat.description,
    continuity: { groupId: 'world', start: { actors: [], props: [] }, end: { actors: [], props: [] } } }));
  return { project: { story }, plan: { shots } };
}
const input = (f, scope) => JSON.parse(directorShotProgressMessages(f.project, f.plan, scope)[1].content);
const causalScopes = f => directorShotProgressScopes(f.project, f.plan, { separateChecks: true }).filter(scope => scope.reviewCategory === 'causal_state');

test('native first pair assigns the shift to beat one and preserves pockets until the reserved hand-removal beat', () => {
  const f = fixture(), before = structuredClone(f), [scope] = causalScopes(f), data = input(f, scope);
  assert.deepEqual(data.scope.assignedBeatIds, ['beat_0', 'beat_1']);
  assert.deepEqual(data.scope.contextualBeatIds, ['beat_2']);
  assert.deepEqual(data.scopedShotObligations.map(item => [item.shotId, item.beatId, item.lastAllocated, item.isEndObligation]),
    [['shot_0', 'beat_0', true, true], ['shot_1', 'beat_1', true, true]]);
  assert.match(data.shots[1].action, /keeping both hands in his suit pockets/);
  assert.equal(data.approvedStory.beats.find(beat => beat.id === 'beat_2').description, f.project.story.beats[2].description);
  assert.equal(data.approvedStory.script, f.project.story.script);
  assert.match(directorShotProgressMessages(f.project, f.plan, scope)[0].content, /do not substitute a neighboring beat/);
  assert.match(directorShotProgressMessages(f.project, f.plan, scope)[0].content, /future event changing that state is not a reason to require it now/);
  assert.deepEqual(f, before);
});

test('native third pair keeps both outside beats as complete context without turning them into execution obligations', () => {
  const f = fixture(), scope = causalScopes(f)[2], data = input(f, scope);
  assert.deepEqual(data.scope.assignedBeatIds, ['beat_2', 'beat_3']);
  assert.deepEqual(data.scope.contextualBeatIds, ['beat_1', 'beat_4']);
  assert.deepEqual(data.scopedShotObligations.map(item => item.beatId), ['beat_2', 'beat_3']);
  for (const id of data.scope.contextualBeatIds) assert.deepEqual(data.approvedStory.beats.find(beat => beat.id === id), f.project.story.beats.find(beat => beat.id === id));
  assert.deepEqual(data.approvedStory.beatOrder.map(beat => beat.shotPositions), [[1], [2], [3], [4], [5]]);
  assert.equal(data.approvedStory.script, f.project.story.script);
  assert.equal(data.approvedStory.endingPrompt, f.project.story.endingPrompt);
  assert.match(directorShotProgressMessages(f.project, f.plan, scope)[0].content, /Do not report an outside-pair beat as skipped/);
  assert.ok(scope.inputTokens <= scope.inputBudget);
});

test('multi-shot beat exposes its entire allocation and marks only the last shot as requiring completion', () => {
  const f = fixture(), extra = { ...structuredClone(f.plan.shots[1]), id: 'shift-second-half' };
  f.plan.shots.splice(2, 0, extra);
  const scope = causalScopes(f)[1], data = input(f, scope);
  assert.deepEqual(data.beatAllocations, [{ beatId: 'beat_1', shots: [
    { shotId: 'shot_1', shotPosition: 2, duration: 12 }, { shotId: 'shift-second-half', shotPosition: 3, duration: 12 },
  ] }]);
  assert.deepEqual(data.scopedShotObligations.map(item => [item.positionInBeat, item.shotsInBeat, item.lastAllocated, item.isEndObligation, item.completionDueAtShotPosition]),
    [[1, 2, false, false, 3], [2, 2, true, true, 3]]);
});

test('mocked API cannot omit the mandatory causal check or turn actual early hand removal into an approved scope', async () => {
  const f = fixture(); f.plan.shots[1].action = 'The young man shifts his weight and removes both hands from his pockets.';
  const scope = causalScopes(f)[0], schema = directorShotProgressSchema(scope);
  const runtime = { async generate({ messages, schema: suppliedSchema }) {
    const data = JSON.parse(messages[1].content);
    assert.equal(data.scopedShotObligations[1].beatId, 'beat_1');
    assert.ok(data.scope.contextualBeatIds.includes('beat_2'));
    assert.match(data.shots[1].action, /removes both hands/);
    assert.deepEqual(suppliedSchema.properties.progressChecks.required, ['causal_state']);
    return { progressChecks: { causal_state: { verdict: 'needs-repair', shotIds: ['shot_1'],
      correction: 'Keep the hands in pockets during the weight shift and reserve their removal for the next allocated beat.' } } };
  } };
  const output = await runtime.generate({ messages: directorShotProgressMessages(f.project, f.plan, scope), schema });
  validateLocalAiOutput(output, schema);
  const result = normalizeDirectorShotProgress(output, scope);
  assert.equal(result.checks.causal_state, false); assert.deepEqual(result.issues[0].shotIds, ['shot_1']);
  assert.throws(() => validateLocalAiOutput({ progressChecks: {} }, schema));
  assert.throws(() => normalizeDirectorShotProgress({ progressChecks: {} }, scope));
});
