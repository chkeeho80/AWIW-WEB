import test from 'node:test';
import assert from 'node:assert/strict';
import { directorShotProgressScopes, directorShotProgressMessages, directorShotProgressSchema, normalizeDirectorShotProgress } from '../backend/director-shot-progress.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const script = 'Mara walks from the doorway toward the desk. She reaches the desk, lifts the red token and stands holding it in her right hand.';
const actions = [
  'Mara walks halfway from the doorway toward the desk, leaving the red token on it.',
  'Mara walks the remaining distance and stops beside the desk with empty hands.',
  'Mara lifts the red token from the desk into her right hand.',
];
const unfinishedAction = 'Mara extends her empty right hand toward the red token without lifting it.';
const endingCorrection = 'Lift the red token from the desk into Mara right hand and finish standing beside the desk holding it.';
const progressCategories = ['repetition', 'causal_state', 'transition'];
const finalCategories = ['repetition', 'causal_state', 'ending', 'transition'];
const token = { id: 'token', exists: true, location: 'On the desk at screen right.', ownerId: '', visibility: 'visible' };
const positions = ['At the doorway on screen left.', 'Halfway from doorway to desk.', 'Beside the desk on screen right.'];

function world(position, holding = false) {
  return { actors: [{ id: 'mara', position, facing: 'Toward the desk at screen right.', travel: 'none',
    pose: holding ? 'Standing with the token in her right hand.' : 'Standing with both hands empty.' }],
  props: [holding ? { ...token, location: 'In Mara right hand.', ownerId: 'mara' } : { ...token }] };
}

function story() {
  return { title: 'Retrieve the token', synopsis: 'Mara crosses a room to pick up a red token.', script,
    bible: 'Mara wears a red coat. One red token remains on the desk until Mara reaches and lifts it.',
    endingPrompt: 'Mara stands beside the desk holding the red token in her right hand.',
    characters: [{ id: 'mara', name: 'Mara', appearance: 'A woman in a red coat.', imagePrompt: 'One woman in a red coat.', referenceIds: [] }],
    locations: [{ id: 'room', name: 'Room', description: 'A clear path connects the doorway on the left to the desk on the right.',
      imagePrompt: 'An empty room with a doorway on the left, a desk on the right and a clear path.', referenceIds: [] }],
    beats: [{ id: 'retrieve', title: 'Retrieve the token', description: 'Mara crosses the room, reaches the desk and lifts the red token.',
      cause: 'Mara sees the red token on the desk across the room.', result: 'Mara stands beside the desk holding the token in her right hand.',
      weight: 1, characterIds: ['mara'], locationId: 'room', groupId: 'room-group', referenceIds: [] }],
    continuity: { objective: 'Retrieve the red token from the desk.', groups: [{ id: 'room-group', locationId: 'room',
      layout: 'The doorway is on the left, the desk is on the right and one clear path connects them.',
      axis: 'Doorway to desk runs left to right.', cameraSide: 'Near side of the path.',
      props: [{ id: 'token', description: 'One small red token.', initialState: Object.fromEntries(Object.entries(token).filter(([key]) => key !== 'id')) }] }] } };
}

function fixture({ endingMissing = false } = {}) {
  const project = { story: story() };
  const plan = { shots: actions.map((action, index) => {
    const holding = index === 2 && !endingMissing;
    return { id: 'shot_' + (index + 1), duration: 10, title: 'Progress ' + (index + 1), description: action,
      prompt: action + ' A medium camera follows from the near side.', connection: index ? 'continue' : 'cut',
      beatId: 'retrieve', characterIds: ['mara'], locationId: 'room', startState: 'Mara begins with empty hands.',
      action: index === 2 && !holding ? unfinishedAction : action,
      endState: holding ? project.story.beats[0].result : 'Mara has advanced; the red token remains on the desk.',
      dialogue: [], sound: { ambience: 'Quiet room tone.', effects: 'Footsteps.', music: '' },
      continuity: { groupId: 'room-group', start: world(positions[Math.min(index, 2)]),
        end: world(positions[Math.min(index + 1, 2)], holding), transitionReason: '' } };
  }) };
  return { project, plan };
}
const request = (project, plan, scope) => JSON.parse(directorShotProgressMessages(project, plan, scope).at(-1).content);
const raw = (category, verdict = 'passed', shotIds = [], correction = '') => ({ progressChecks: { [category]: { verdict, shotIds, correction } } });

test('independent 8K three-shot scopes assess ending only in the final pair and retain full approved authorities', () => {
  const { project, plan } = fixture(), before = structuredClone({ project, plan });
  const scopes = directorShotProgressScopes(project, plan, { contextTokens: 8192, separateChecks: true });
  assert.deepEqual(scopes.map(scope => scope.includesFinalShot), [false, false, false, true, true, true, true]);
  assert.deepEqual(scopes.filter(scope => !scope.includesFinalShot).map(scope => scope.reviewCategory), progressCategories);
  assert.deepEqual(scopes.filter(scope => scope.includesFinalShot).map(scope => scope.reviewCategory), finalCategories);
  assert.equal(scopes.filter(scope => scope.reviewCategory === 'ending').length, 1);
  for (const scope of scopes) {
    const data = request(project, plan, scope), schema = directorShotProgressSchema(scope);
    assert.equal(data.approvedStory.script, script); assert.equal(data.approvedStory.bible, project.story.bible);
    assert.equal(data.approvedStory.endingPrompt, project.story.endingPrompt);
    assert.deepEqual(data.approvedStory.groups, project.story.continuity.groups);
    assert.equal(data.shots.length, 2); assert.equal(data.scope.totalShots, 3);
    assert.deepEqual(data.scope.applicableChecks, [scope.reviewCategory]);
    assert.deepEqual(schema.properties.progressChecks.required, [scope.reviewCategory]);
    assert.equal(data.scope.first, scope.start + 1); assert.equal(data.scope.last, scope.end);
    assert.ok(scope.inputTokens <= scope.inputBudget);
    const output = validateLocalAiOutput(raw(scope.reviewCategory), schema);
    assert.deepEqual(normalizeDirectorShotProgress(output, scope), { checks: { [scope.reviewCategory]: true }, issues: [] });
    assert.throws(() => normalizeDirectorShotProgress(raw(scope.reviewCategory, 'passed', ['outside_shot']), scope), /only distinct shot IDs/);
    if (!scope.includesFinalShot) assert.throws(() => normalizeDirectorShotProgress(raw('ending'), scope), /exactly/);
  }
  assert.deepEqual({ project, plan }, before, 'optional textual scopes must not edit approved story or plan');
});

test('independent final ending failure targets only the actual final shot and preserves the concrete rejected endpoint for reassessment', () => {
  const { project, plan } = fixture({ endingMissing: true }), before = structuredClone(plan);
  const scopes = directorShotProgressScopes(project, plan, { contextTokens: 8192, separateChecks: true });
  const ending = scopes.find(scope => scope.reviewCategory === 'ending'), input = request(project, plan, ending);
  assert.equal(input.shots.at(-1).continuity.end.props[0].ownerId, '');
  const output = validateLocalAiOutput(raw('ending', 'needs-repair', ['shot_3'], endingCorrection), directorShotProgressSchema(ending));
  const rejected = normalizeDirectorShotProgress(output, ending);
  assert.deepEqual(rejected.checks, { ending: false });
  assert.deepEqual(rejected.issues.map(issue => ({ shotIds: issue.shotIds, category: issue.category, correction: issue.correction })),
    [{ shotIds: ['shot_3'], category: 'ending', correction: endingCorrection }]);
  assert.throws(() => normalizeDirectorShotProgress(raw('ending', 'needs-repair', [], endingCorrection), ending), /must name affected/);
  const revised = structuredClone(plan); revised.shots[2].action = actions[2]; revised.shots[2].endState = project.story.endingPrompt;
  revised.shots[2].continuity.end = world(positions[2], true);
  const revisedScopes = directorShotProgressScopes(project, revised, { contextTokens: 8192, separateChecks: true });
  const final = revisedScopes.find(scope => scope.reviewCategory === 'ending'), revisedInput = request(project, revised, final);
  assert.equal(revisedInput.shots.at(-1).id, 'shot_3'); assert.equal(revisedInput.shots.at(-1).continuity.end.props[0].ownerId, 'mara');
  assert.deepEqual(revised.shots.slice(0, 2), plan.shots.slice(0, 2));
  assert.equal(revisedScopes.filter(scope => scope.reviewCategory === 'ending').length, 1);
  assert.deepEqual(normalizeDirectorShotProgress(raw('ending'), final), { checks: { ending: true }, issues: [] });
  assert.deepEqual(plan, before, 'rejected original data remains unchanged rather than being normalized into a pass');
  assert.equal(project.story.script, script);
});
