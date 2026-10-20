import test from 'node:test';
import assert from 'node:assert/strict';
import { directorShotStateReviewScopes, directorShotStateReviewSchema, directorShotStateReviewMessages,
  normalizeDirectorShotStateReview } from '../backend/director-shot-state-review.mjs';
import { directorPromptProvenance, directorContinuityStateText, directorContinuityStateDigest } from '../backend/director-shot-contract.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

// Durable mini fixture from director-click-only-man-14: IDs are shortened, but
// these actions, actor states and conflicting prop facts retain the saved case.
// Mock verdicts below test the review transport, not native semantic acceptance.
const actions = [
  'The man steps forward, reaching toward the dark furniture.',
  'The man lifts the golden object with care.',
  'The man turns his body slightly to face the viewer, holding the golden object out in front of him.',
  'The man extends his arm to place the golden object on the small table.',
  'The man steps back, surveying the new arrangement of the golden object on the small table.',
];
const descriptions = [actions[0], 'He lifts the golden object with care.', 'He turns, holding it toward the viewer.',
  'He places it on the small table with precision.', 'He steps back, surveying the new arrangement.'];
const results = [
  'The man is now closer to the dark furniture, reaching out to grab the golden object.',
  'The man is now holding the golden object, carefully lifting it from the dark furniture.',
  'The man is now facing the viewer, holding the golden object out in front of him.',
  'The golden object is now resting on the small table, completing the man\'s task.',
  'The man is now standing centered in the room, surveying the new arrangement of the golden object on the small table.',
];
const actorStates = [
  { position: 'centered in the frame, facing forward', facing: 'forward', travel: 'stationary', pose: 'hands by sides' },
  { position: 'closer to the dark furniture, reaching out', facing: 'forward', travel: 'moving forward', pose: 'one hand reaching toward golden object' },
  { position: 'holding the golden object above the dark furniture', facing: 'forward', travel: 'stationary', pose: 'one hand lifted' },
  { position: 'facing the viewer, holding the golden object out in front', facing: 'viewer', travel: 'stationary', pose: 'both arm' },
  { position: 'standing centered in the room, surveying the new arrangement', facing: 'viewer', travel: 'stationary', pose: 'arms' },
];
function state(index) {
  return { actors: [{ id: 'man', ...actorStates[Math.min(index, 4)] }], props: [
    { id: 'golden_object', exists: true, location: index < 4 ? 'dark_furniture' : 'small_table', ownerId: '', visibility: 'visible' },
    { id: 'lamp', exists: true, location: 'small_table', ownerId: '', visibility: 'visible' },
  ] };
}
const stateText = value => directorContinuityStateText(value);
function fixture() {
  const story = { title: 'The Unseen Light', script: 'GLOBAL_SCREENPLAY_DO_NOT_SEND', bible: 'GLOBAL_BIBLE_DO_NOT_SEND',
    endingPrompt: 'GLOBAL_ENDING_DO_NOT_SEND',
    characters: [{ id: 'man', name: 'The Man', appearance: 'CHARACTER_APPEARANCE_DO_NOT_SEND', imagePrompt: 'CHARACTER_MATERIAL_DO_NOT_SEND' }],
    locations: [{ id: 'room', name: 'Decorated Room', description: 'LOCATION_DESCRIPTION_DO_NOT_SEND', imagePrompt: 'LOCATION_MATERIAL_DO_NOT_SEND' }],
    beats: descriptions.map((description, index) => ({ id: String(index + 1), description, result: results[index],
      characterIds: ['man'], locationId: 'room', groupId: 'room-world' })),
    continuity: { objective: 'GLOBAL_OBJECTIVE_DO_NOT_SEND', groups: [{ id: 'room-world', locationId: 'room',
      layout: 'WORLD_LAYOUT_DO_NOT_SEND', axis: 'WORLD_AXIS_DO_NOT_SEND', cameraSide: 'WORLD_CAMERA_SIDE_DO_NOT_SEND',
      props: [{ id: 'golden_object', description: 'Golden object on dark furniture', initialState: state(0).props[0] },
        { id: 'lamp', description: 'Small lamp or candle holder on small table', initialState: state(0).props[1] }] }] } };
  const shots = actions.map((action, index) => {
    const prompt = 'COMPILED_PROMPT_DO_NOT_SEND ' + index, start = state(index), end = state(index + 1);
    const shot = { id: 'shot' + (index + 1), beatId: String(index + 1), duration: [12.89, 10.67, 11.77, 12.89, 11.78][index],
      connection: index ? 'continue' : 'cut', characterIds: ['man'], locationId: 'room', startState: stateText(start), action, endState: stateText(end),
      camera: { shotSize: 'medium', angle: 'low-angle', movement: 'slow-pull-out', focusEntityId: 'man' },
      continuity: { groupId: 'room-world', start, end, cameraSide: 'WORLD_CAMERA_SIDE_DO_NOT_SEND', transitionReason: 'TRANSITION_RECEIPT_DO_NOT_SEND' },
      prompt, promptProvenance: directorPromptProvenance('DISCARDED_RAW_PROMPT_DO_NOT_SEND', prompt),
      sourceId: 'SOURCE_RECEIPT_DO_NOT_SEND', dialogue: [], sound: { ambience: 'AUDIO_DO_NOT_SEND' } };
    shot.continuity.stateDigest = directorContinuityStateDigest(shot);
    return shot;
  });
  return { project: { story, style: 'GLOBAL_STYLE_DO_NOT_SEND', targetSeconds: 60 }, plan: { shots } };
}
const wireState = value => ({ actors: structuredClone(value.actors), props: value.props.map(({ ownerId, ...prop }) => ({ ...prop, heldBy: ownerId })) });
const requestData = (f, scope) => JSON.parse(directorShotStateReviewMessages(f.project, f.plan, scope)[1].content);

test('physical review separates viewpoint refinement from lasting actor displacement and retains every requested state', () => {
  const f = fixture(), before = structuredClone(f), scopes = directorShotStateReviewScopes(f.project, f.plan, { separateChecks: true });
  for (const scope of scopes) {
    const messages = directorShotStateReviewMessages(f.project, f.plan, scope);
    assert.match(messages[0].content, /camera size, angle, movement and framing do not by themselves alter actor positions/);
    assert.match(messages[0].content, /Exact camera fidelity is reviewed separately/);
    const data = JSON.parse(messages[1].content), actual = f.plan.shots[scope.start];
    assert.equal(data.shot.action, actual.action); assert.deepEqual(data.shot.camera, actual.camera);
    assert.deepEqual(data.shot.continuity, { start: wireState(actual.continuity.start), end: wireState(actual.continuity.end) });
  }
  assert.deepEqual(f, before);
});

test('every shot has its complete app-owned scope and a bounded local action/state review projection', () => {
  const f = fixture(), before = structuredClone(f), scopes = directorShotStateReviewScopes(f.project, f.plan);
  assert.equal(scopes.length, 5);
  for (const [index, scope] of scopes.entries()) {
    const original = f.plan.shots[index], data = requestData(f, scope);
    assert.equal(scope.id, 'state_' + (index + 1));
    assert.equal(scope.start, index); assert.equal(scope.end, index + 1);
    assert.deepEqual(scope.shot, original); assert.notEqual(scope.shot, original);
    assert.equal(scope.maxTokens, 700); assert.ok(scope.maxTokens <= 800);
    assert.ok(scope.inputTokens < scope.inputBudget);
    for (const key of ['id', 'beatId', 'duration', 'connection', 'action', 'camera']) assert.deepEqual(data.shot[key], original[key]);
    assert.equal(data.shot.startState, undefined); assert.equal(data.shot.endState, undefined);
    assert.deepEqual(data.shot.continuity, { start: wireState(original.continuity.start), end: wireState(original.continuity.end) });
    assert.deepEqual(data.characters, [{ id: 'man', name: 'The Man' }]);
    assert.deepEqual(data.props, [{ id: 'golden_object', description: 'Golden object on dark furniture' },
      { id: 'lamp', description: 'Small lamp or candle holder on small table' }]);
    assert.deepEqual(data.beatAllocation, { beatId: original.beatId, positionInBeat: 1, shotsInBeat: 1, lastInBeat: true,
      action: descriptions[index], requiredResult: results[index] });
    if (index < 4) assert.deepEqual(data.reservedNextBeat, { id: String(index + 2), action: descriptions[index + 1], result: results[index + 1] });
    assert.equal(data.shot.authoredPrompt, undefined);
    assert.equal(JSON.stringify(data).includes('DO_NOT_SEND'), false);
    assert.equal(JSON.stringify(data.shot.continuity).includes('ownerId'), false);
  }
  assert.deepEqual(f, before);
  scopes[0].shot.continuity.end.props[0].location = 'Changed only in clone';
  assert.deepEqual(f, before);
});

test('the saved lift/display, unchanged step-back and early next-beat endpoint facts remain visible without rewriting them', () => {
  const f = fixture(), scopes = directorShotStateReviewScopes(f.project, f.plan);
  for (const index of [1, 2]) {
    const data = requestData(f, scopes[index]);
    assert.equal(data.shot.action, actions[index]);
    assert.equal(data.shot.continuity.end.actors[0].position, actorStates[index + 1].position);
    assert.deepEqual(data.shot.continuity.end.props[0], { id: 'golden_object', exists: true,
      location: 'dark_furniture', visibility: 'visible', heldBy: '' });
  }
  const place = requestData(f, scopes[3]), back = requestData(f, scopes[4]);
  assert.equal(place.shot.continuity.end.actors[0].position, actorStates[4].position);
  assert.deepEqual(place.reservedNextBeat, { id: '5', action: descriptions[4], result: results[4] });
  assert.equal(back.shot.action, actions[4]);
  assert.deepEqual(back.shot.continuity.start, back.shot.continuity.end);
});

test('allocated positions are local to the whole beat and holder IDs explicitly mean physical holding or wearing', () => {
  const f = fixture(); f.plan.shots[2].beatId = '2';
  const endProp = f.plan.shots[1].continuity.end.props[0];
  endProp.ownerId = 'man'; endProp.location = 'In the man right hand.';
  const scopes = directorShotStateReviewScopes(f.project, f.plan), first = requestData(f, scopes[1]), last = requestData(f, scopes[2]);
  assert.equal(first.beatAllocation.positionInBeat, 1); assert.equal(first.beatAllocation.shotsInBeat, 2); assert.equal(first.beatAllocation.lastInBeat, false);
  assert.equal(last.beatAllocation.positionInBeat, 2); assert.equal(last.beatAllocation.shotsInBeat, 2); assert.equal(last.beatAllocation.lastInBeat, true);
  assert.equal(first.shot.continuity.end.props[0].heldBy, 'man');
  assert.equal(first.shot.continuity.end.props[0].ownerId, undefined);
  const instruction = directorShotStateReviewMessages(f.project, f.plan, scopes[1])[0].content;
  assert.match(instruction, /heldBy/);
  assert.match(instruction, /physically|physical/);
});

test('an active authored whole-prompt override is retained intact while compiled and discarded prompts stay absent', () => {
  const f = fixture(), shot = f.plan.shots[1];
  const authored = 'Authored start: keep every physical detail. ' + 'Preserve the held object and unchanged lamp. '.repeat(80) + 'Distinct final authored detail.';
  shot.prompt = authored;
  const before = structuredClone(f), scope = directorShotStateReviewScopes(f.project, f.plan)[1];
  const data = requestData(f, scope);
  assert.equal(data.shot.authoredPrompt, authored);
  assert.equal(data.shot.startState, shot.startState); assert.equal(data.shot.endState, shot.endState);
  assert.equal(JSON.stringify(data).includes('DISCARDED_RAW_PROMPT_DO_NOT_SEND'), false);
  const repaired = JSON.parse(directorShotStateReviewMessages(f.project, f.plan, scope, 'Return a complete English correction.')[1].content);
  assert.equal(repaired.shot.authoredPrompt, authored);
  assert.equal(repaired.shot.startState, shot.startState); assert.equal(repaired.shot.endState, shot.endState);
  assert.equal(repaired.correction, 'Return a complete English correction.');
  assert.deepEqual(f, before);
});

test('manual state summaries and inactive receipts retain their complete authored text beside the full ledger', () => {
  for (const edit of ['manual-state', 'stale-state-receipt', 'noncanonical-state']) {
    const f = fixture(), shot = f.plan.shots[1];
    if (edit === 'manual-state') shot.startState = 'The man deliberately starts with the object in his open right hand. Keep this authored final detail.';
    if (edit === 'stale-state-receipt') shot.continuity.stateDigest = '0'.repeat(64);
    if (edit === 'noncanonical-state') {
      shot.startState += '\nThis additional authored fact must remain visible.';
      shot.continuity.stateDigest = directorContinuityStateDigest(shot);
    }
    const before = structuredClone(f), scope = directorShotStateReviewScopes(f.project, f.plan)[1], data = requestData(f, scope);
    assert.equal(data.shot.startState, shot.startState);
    if (edit !== 'noncanonical-state') assert.equal(data.shot.endState, shot.endState);
    else assert.equal(data.shot.endState, undefined, 'Only the independently matching duplicate state is omitted.');
    assert.deepEqual(data.shot.continuity, { start: wireState(shot.continuity.start), end: wireState(shot.continuity.end) });
    assert.deepEqual(f, before);
  }
});

test('oversized complete authoritative inputs fail their context budget honestly and remain unchanged', () => {
  const f = fixture(); f.plan.shots[1].action = 'Complete authored physical action. '.repeat(1500);
  const before = structuredClone(f);
  assert.throws(() => directorShotStateReviewScopes(f.project, f.plan), error => error.statusCode === 413 && /context|fit|token|budget/i.test(error.message));
  assert.deepEqual(f, before);
  const scopes = directorShotStateReviewScopes(f.project, f.plan, { contextTokens: 65536 });
  assert.equal(requestData(f, scopes[1]).shot.action, f.plan.shots[1].action);
  assert.deepEqual(f, before);
});

test('scope admission rejects duplicate shot identities and unsupported context or output budgets', () => {
  const f = fixture(), before = structuredClone(f);
  for (const options of [{ contextTokens: 2047 }, { maxTokens: 511 }, { maxTokens: 801 }]) {
    assert.throws(() => directorShotStateReviewScopes(f.project, f.plan, options), TypeError);
  }
  assert.deepEqual(f, before);
  const duplicate = structuredClone(f.plan); duplicate.shots[1].id = duplicate.shots[0].id;
  assert.throws(() => directorShotStateReviewScopes(f.project, duplicate), TypeError);
});

test('the flat review schema bounds English evidence and correction and never asks AI to return shot targets', () => {
  const f = fixture(), [scope] = directorShotStateReviewScopes(f.project, f.plan), schema = directorShotStateReviewSchema(scope);
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.required, ['verdict', 'evidence', 'correction']);
  assert.deepEqual(Object.keys(schema.properties), ['verdict', 'evidence', 'correction']);
  assert.deepEqual(schema.properties.verdict.enum, ['passed', 'needs-repair']);
  assert.equal(schema.properties.evidence.minLength, 1); assert.equal(schema.properties.evidence.maxLength, 240);
  assert.equal(schema.properties.correction.maxLength, 240);
  const output = { verdict: 'passed', evidence: 'The held object and unchanged lamp agree with the local action.', correction: '' };
  validateLocalAiOutput(output, schema);
  assert.deepEqual(normalizeDirectorShotStateReview(output, scope), { ...output, issues: [] });
});

test('explicit mocked failures for the saved cases map to exactly their app-owned shot IDs without semantic inference', () => {
  const f = fixture(), scopes = directorShotStateReviewScopes(f.project, f.plan);
  const cases = [
    [1, 'The action lifts the object, but its end ledger leaves it on dark_furniture with nobody holding it.', 'Move the golden object into the man hand in the ending prop ledger.'],
    [2, 'The actor displays the object, while the prop ledger still locates it unheld on dark_furniture.', 'Keep the displayed golden object physically held by the man in both prop states.'],
    [3, 'The ending actor already occupies the centered survey state reserved for the next beat.', 'Finish placing the object beside the small table and reserve the step back for the next beat.'],
    [4, 'The action says step back, but both complete actor ledgers contain the identical position and pose.', 'End the step back at a visibly changed position while keeping the object on the small table.'],
  ];
  for (const [index, evidence, correction] of cases) {
    const scope = scopes[index], output = { verdict: 'needs-repair', evidence, correction };
    validateLocalAiOutput(output, directorShotStateReviewSchema(scope));
    const result = normalizeDirectorShotStateReview(output, scope);
    assert.equal(result.verdict, 'needs-repair'); assert.equal(result.evidence, evidence); assert.equal(result.correction, correction);
    assert.equal(result.issues.length, 1);
    assert.deepEqual(result.issues[0].shotIds, [scope.shot.id]);
    assert.equal(result.issues[0].category, 'causal_state');
    assert.equal(result.issues[0].evidence, evidence); assert.equal(result.issues[0].correction, correction);
    assert.match(result.issues[0].id, new RegExp('^' + scope.id));
  }
});

test('normalization rejects missing/extra fields, AI-owned IDs, invalid verdicts, empty/non-English evidence and mismatched corrections', () => {
  const f = fixture(), scope = directorShotStateReviewScopes(f.project, f.plan)[1];
  const base = { verdict: 'needs-repair', evidence: 'The object remains unheld despite the lifting action.', correction: 'Move the object into the man hand in the end ledger.' };
  const mutations = [
    value => delete value.evidence, value => value.shotIds = ['shot5'], value => value.id = 'AI-owned-target',
    value => value.issues = [], value => value.verdict = true, value => value.verdict = 'uncertain',
    value => value.evidence = '', value => value.evidence = '   ', value => value.evidence = '확인 필요',
    value => value.evidence = 'x'.repeat(241), value => value.correction = '', value => value.correction = '   ',
    value => value.correction = '소품 상태를 수정하세요', value => value.correction = 'x'.repeat(241),
    value => { value.verdict = 'passed'; }, value => value.evidence = 'Invalid\u0000control',
  ];
  for (const mutate of mutations) {
    const output = structuredClone(base); mutate(output);
    assert.throws(() => normalizeDirectorShotStateReview(output, scope), { retryableOutput: true });
  }
  for (const output of [null, undefined, [], {}, 'passed']) assert.throws(() => normalizeDirectorShotStateReview(output, scope), { retryableOutput: true });
});

test('review guidance permits legitimate hold/look actions and sends uncertain contradictions to repair without lexical verdict code', () => {
  const f = fixture(), [scope] = directorShotStateReviewScopes(f.project, f.plan);
  const instruction = directorShotStateReviewMessages(f.project, f.plan, scope)[0].content;
  assert.match(instruction, /hold|holding/); assert.match(instruction, /look|looking/);
  assert.match(instruction, /uncertain|unclear|ambigu/);
  assert.match(instruction, /needs-repair/);
  const stationary = structuredClone(scope);
  stationary.shot.action = 'The man holds the object and looks at it without moving.';
  stationary.shot.continuity.start.actors[0].pose = 'Holding the golden object in his right hand.';
  stationary.shot.continuity.start.props[0].ownerId = 'man';
  stationary.shot.continuity.start.props[0].location = 'In the man right hand.';
  stationary.shot.continuity.end = structuredClone(stationary.shot.continuity.start);
  const output = { verdict: 'passed', evidence: 'This declared reviewer verdict allows a sustained hold and look.', correction: '' };
  assert.deepEqual(normalizeDirectorShotStateReview(output, stationary), { ...output, issues: [] });
});

test('pre-action lift review retains the unheld opening, actual transfer and distinct approved event obligation', () => {
  const f = fixture(), shot = f.plan.shots[1];
  shot.continuity.start.props[0].visibility = 'hidden';
  shot.continuity.end.props[0].ownerId = 'man';
  shot.continuity.end.props[0].location = 'In the man right hand.';
  shot.startState = stateText(shot.continuity.start); shot.endState = stateText(shot.continuity.end);
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  const before = structuredClone(f), scope = directorShotStateReviewScopes(f.project, f.plan)[1];
  const messages = directorShotStateReviewMessages(f.project, f.plan, scope), data = JSON.parse(messages[1].content);
  assert.equal(data.shot.action, actions[1]);
  assert.equal(data.shot.continuity.start.props[0].heldBy, '');
  assert.equal(data.shot.continuity.start.props[0].visibility, 'hidden');
  assert.equal(data.shot.continuity.end.props[0].heldBy, 'man');
  assert.equal(data.shot.continuity.end.props[0].location, 'In the man right hand.');
  assert.equal(data.beatAllocation.action, descriptions[1]);
  assert.deepEqual(data.reservedNextBeat, { id: '3', action: descriptions[2], result: results[2] });
  assert.match(messages[0].content, /START is immediately BEFORE that action; END is AFTER it/);
  assert.match(messages[0].content, /START is a state, not an action log/);
  assert.match(messages[0].content, /lift or pickup can itself transfer a previously unheld object/);
  assert.match(messages[0].content, /not a replacement for the actual shot.action/);
  assert.match(messages[0].content, /still fails if it performs the wrong beat early/);
  assert.deepEqual(f, before);
});

test('attached-part contact and persistent custody remain complete physical facts without automatic review approval', () => {
  const f = fixture(), shot = f.plan.shots[0];
  shot.action = 'The man smooths the hanging fabric panel, which moves then settles back to its original alignment.';
  f.project.story.beats[0].description = shot.action;
  f.project.story.beats[0].result = 'The attached panel has returned to its original alignment.';
  f.project.story.continuity.groups[0].props[0].description = 'A hanging fabric panel attached to a fixed rail.';
  shot.continuity.start.props[0].location = 'Attached to the fixed rail.';
  shot.continuity.start.props[1].ownerId = 'man'; shot.continuity.start.props[1].location = 'In the man left hand.';
  shot.continuity.end = structuredClone(shot.continuity.start);
  shot.startState = stateText(shot.continuity.start); shot.endState = stateText(shot.continuity.end);
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  const before = structuredClone(f), [scope] = directorShotStateReviewScopes(f.project, f.plan);
  const messages = directorShotStateReviewMessages(f.project, f.plan, scope), data = JSON.parse(messages[1].content);
  assert.equal(data.props[0].description, 'A hanging fabric panel attached to a fixed rail.');
  assert.equal(data.shot.action, shot.action);assert.deepEqual(data.shot.continuity.start, data.shot.continuity.end);
  assert.equal(data.shot.continuity.end.props[0].heldBy, '');
  assert.equal(data.shot.continuity.end.props[1].heldBy, 'man');
  assert.match(messages[0].content, /attached part does not by itself establish custody of the whole object/);
  assert.match(messages[0].content, /omission from that action’s focus is not a release/);
  assert.match(messages[0].content, /transient movement that explicitly returns to its starting state may have identical endpoint fields/);
  assert.match(messages[0].content, /essential physical fact is unknown or too ambiguous.*needs-repair/);
  const rejected = { verdict: 'needs-repair', evidence: 'The allocated final alignment remains ambiguous in this supplied endpoint.', correction: 'Clarify the actual panel alignment while keeping its support and prior held object consistent.' };
  assert.equal(normalizeDirectorShotStateReview(rejected, scope).issues.length, 1, 'Prompt clarification never overrides an actual reviewer rejection.');
  assert.deepEqual(f, before);
});

test('separate physical checks retain the same complete facts and independent app-owned shot targets', () => {
  const f = fixture(), before = structuredClone(f);
  f.plan.shots[1].prompt = 'Authored full direction overrides the compiler. Keep this distinct final physical detail.';
  const untouched = structuredClone(f), scopes = directorShotStateReviewScopes(f.project, f.plan, { separateChecks: true });
  assert.equal(scopes.length, f.plan.shots.length * 3);
  assert.equal(new Set(scopes.map(scope => scope.id)).size, scopes.length);
  for (const [index, shot] of f.plan.shots.entries()) {
    const checks = scopes.filter(scope => scope.shot.id === shot.id);
    assert.deepEqual(checks.map(scope => scope.reviewCheck), ['custody', 'endpoint', 'event']);
    const complete = requestData(f, directorShotStateReviewScopes(f.project, f.plan)[index]);
    for (const scope of checks) {
      const data = requestData(f, scope);
      const { reviewCheck, ...baseScope } = data.scope;
      assert.equal(reviewCheck, scope.reviewCheck);
      assert.deepEqual({ ...data, scope: baseScope }, complete, 'Atomicity changes the question, never the complete authority.');
      assert.ok(scope.inputTokens < scope.inputBudget);
      assert.deepEqual(directorShotStateReviewSchema(scope), directorShotStateReviewSchema());
      const output = { verdict: 'needs-repair', evidence: 'This particular check has an unresolved physical fact.', correction: 'Clarify that physical fact while preserving the approved action.' };
      const result = normalizeDirectorShotStateReview(output, scope);
      assert.deepEqual(result.issues[0].shotIds, [shot.id]);
      assert.equal(result.issues[0].reviewCheck, scope.reviewCheck);
      assert.match(result.issues[0].id, new RegExp(scope.reviewCheck));
    }
  }
  assert.deepEqual(f, untouched);
  assert.deepEqual(before.plan.shots[1].action, untouched.plan.shots[1].action);
});

test('custody, endpoint and event verdicts answer distinct questions and do not approve the other checks', () => {
  const f = fixture(), scopes = directorShotStateReviewScopes(f.project, f.plan, { separateChecks: true });
  const [custody, endpoint, event] = scopes.filter(scope => scope.shot.id === 'shot2');
  assert.match(directorShotStateReviewMessages(f.project, f.plan, custody)[0].content, /Check ONLY physical custody/);
  assert.match(directorShotStateReviewMessages(f.project, f.plan, endpoint)[0].content, /Check ONLY whether the complete action can transform the actor positions/);
  assert.match(directorShotStateReviewMessages(f.project, f.plan, event)[0].content, /Check ONLY whether the actual action and endpoint perform the approved allocated event/);
  for (const scope of [custody, endpoint, event]) {
    assert.match(directorShotStateReviewMessages(f.project, f.plan, scope)[0].content, /pass in it never approves the other checks/);
    assert.match(directorShotStateReviewMessages(f.project, f.plan, scope)[0].content, /essential to this check is unresolved.*needs-repair/);
  }
  assert.throws(() => directorShotStateReviewMessages(f.project, f.plan, { ...custody, reviewCheck: 'invented' }), TypeError);
});

test('spatial review distinguishes an exact displacement contradiction from coarse positions and a deliberate return', () => {
  const f = fixture(), shot = f.plan.shots[4];
  shot.action = 'The man takes a one metre backward step without returning.';
  shot.continuity.start.actors[0].position = 'At world coordinates (0, 0) metres.';
  shot.continuity.end.actors[0].position = 'At world coordinates (0, 0) metres.';
  const scopes = directorShotStateReviewScopes(f.project, f.plan, { separateChecks: true }), scope = scopes.find(item => item.shot.id === shot.id && item.reviewCheck === 'endpoint');
  const messages = directorShotStateReviewMessages(f.project, f.plan, scope), data = JSON.parse(messages[1].content);
  assert.equal(data.shot.action, shot.action);
  assert.equal(data.shot.continuity.start.actors[0].position, data.shot.continuity.end.actors[0].position);
  assert.match(messages[0].content, /Exact unchanged coordinates contradict a required lasting displacement/);
  assert.match(messages[0].content, /identical coarse area label.*does not prove zero displacement/);
  assert.match(messages[0].content, /Stationary endpoint travel describes the state after the action/);
  assert.match(messages[0].content, /transient movement that explicitly returns to its starting state may have identical endpoint fields/);
  shot.action = 'The man steps one metre backward, then returns to world coordinates (0, 0).';
  const returning = directorShotStateReviewScopes(f.project, f.plan, { separateChecks: true }).find(item => item.shot.id === shot.id && item.reviewCheck === 'endpoint');
  assert.equal(requestData(f, returning).shot.action, shot.action, 'No lexical classifier rewrites or rejects the explicit return.');
});
