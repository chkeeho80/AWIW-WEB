import test from 'node:test';
import assert from 'node:assert/strict';
import { directorShotProgressScopes, directorShotProgressMessages, directorShotProgressSchema, normalizeDirectorShotProgress, directorExactShotProgressIssues } from '../backend/director-shot-progress.mjs';
import { directorPromptProvenance } from '../backend/director-shot-contract.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const state = position => ({ actors: [{ id: 'clara', position, facing: 'Toward dog', travel: 'none', pose: 'Standing' }], props: [{ id: 'note', exists: true, location: 'Inside sweater', ownerId: '', visibility: 'hidden' }] });
function fixture() {
  const story = { title: 'The dog and note', synopsis: 'Clara finds a dog, uncovers a note and takes the dog home.', script: 'Clara finds the dog. She removes its sweater and finds a note. She reads the note, then carries the dog home.', bible: 'One golden dog in a green sweater. The note remains folded until Clara opens it.', endingPrompt: 'Clara carries the golden dog through her home doorway.',
    characters: [{ id: 'clara', name: 'Clara', appearance: 'Woman in a red coat', imagePrompt: 'UNNEEDED rendering details' }, { id: 'max', name: 'Max', appearance: 'Golden retriever' }], locations: [{ id: 'yard', name: 'Yard', description: 'Gate left, house doorway right' }],
    continuity: { objective: 'Return the dog home', groups: [{ id: 'group', locationId: 'yard', layout: 'Gate left, doorway right', axis: 'Gate to doorway runs left to right', cameraSide: 'Near side', props: [{ id: 'note', description: 'Folded cream note', initialState: state('gate').props[0] }] }] },
    beats: ['find', 'uncover', 'read', 'home'].map((id, index) => ({ id, title: id, description: ['Find dog', 'Uncover folded note', 'Read opened note', 'Carry dog home'][index], cause: `Complete cause ${index}`, result: `Complete result ${index}`, characterIds: ['clara', 'max'], locationId: 'yard', groupId: 'group' })) };
  const actions = ['Clara approaches and stops before the dog.', 'Clara approaches and stops before the dog.', 'Clara lifts the sweater and reveals a folded note.', 'Clara pulls out and reads the opened note.', 'Clara pulls out and reads the opened note.', 'Clara carries Max through the doorway.'];
  const beats = ['find', 'find', 'uncover', 'read', 'home', 'home'];
  const shots = actions.map((action, index) => ({ id: `shot${index + 1}`, beatId: beats[index], duration: 10, connection: index ? 'continue' : 'cut', characterIds: ['clara', 'max'], locationId: 'yard', startState: index ? 'Clara stands before the dog.' : 'Clara walks from gate.', action, endState: 'Clara stands before the dog.', continuity: { groupId: 'group', start: state(index ? 'dog' : 'gate'), end: state('dog'), transitionReason: '' }, camera: { shotSize: 'medium', angle: 'eye-level', movement: 'static' }, dialogue: [], sound: { ambience: 'Wind', effects: '', music: '' }, prompt: `Only this precise generated draft ${index}`, sourceId: 'DO_NOT_SEND_SOURCE', generatedReferenceIds: ['DO_NOT_SEND_MATERIAL'] }));
  return { project: { story, targetSeconds: 60 }, plan: { storyId: 'story', shots } };
}
const checks = scope => Object.fromEntries((scope ? directorShotProgressSchema(scope).properties.progressChecks.required : ['repetition', 'causal_state', 'ending', 'transition']).map(category => [category, true]));
const progressOutput = scope => ({ progressChecks: Object.fromEntries(Object.keys(checks(scope)).map(category => [category, { verdict: 'passed', shotIds: [], correction: '' }])) });

test('every adjacent pair and final outcome are checked with complete scoped actions, causal beats, state and approved narrative', () => {
  const f = fixture(), before = structuredClone(f), scopes = directorShotProgressScopes(f.project, f.plan);
  assert.equal(scopes.length, 5);
  assert.deepEqual(scopes.map(scope => scope.shots.map(shot => shot.id)), [['shot1', 'shot2'], ['shot2', 'shot3'], ['shot3', 'shot4'], ['shot4', 'shot5'], ['shot5', 'shot6']]);
  for (const scope of scopes) {
    const data = JSON.parse(directorShotProgressMessages(f.project, f.plan, scope)[1].content);
    assert.equal(data.approvedStory.script, f.project.story.script); assert.equal(data.approvedStory.bible, f.project.story.bible); assert.equal(data.approvedStory.endingPrompt, f.project.story.endingPrompt);
    assert.deepEqual(data.shots.map(shot => shot.action), scope.shots.map(shot => shot.action));
    assert.deepEqual(data.shots[0].continuity.start, scope.shots[0].continuity.start); assert.deepEqual(data.shots.at(-1).continuity.end, scope.shots.at(-1).continuity.end);
    for (const shot of scope.shots) assert.deepEqual(data.approvedStory.beats.find(beat => beat.id === shot.beatId), f.project.story.beats.find(beat => beat.id === shot.beatId));
    assert.equal(data.scope.sameGroup, true); assert.equal(data.scope.includesFinalShot, scope === scopes.at(-1));
    assert.equal(scope.includesFinalShot, scope === scopes.at(-1));
    assert.deepEqual(data.scope.applicableChecks, Object.keys(checks(scope)));
    assert.deepEqual(data.approvedStory.beatOrder.map(beat => beat.shotPositions), [[1, 2], [3], [4], [5, 6]]);
    assert.ok(scope.inputTokens < scope.inputBudget); assert.equal(JSON.stringify(data).includes('DO_NOT_SEND_'), false); assert.equal(JSON.stringify(data).includes('UNNEEDED rendering'), false);
  }
  assert.deepEqual(f, before);
});

test('copied state ledgers yield review candidates for exact repeated actions without deciding semantic completion', () => {
  const f = fixture(), issues = directorExactShotProgressIssues(f.plan);
  assert.deepEqual(issues.map(issue => issue.shotIds), [['shot2'], ['shot5']]);
  assert.ok(issues.every(issue => issue.category === 'repetition' && issue.requiresReview === true && issue.correction.includes('advance')));
  f.plan.shots[1].continuity.end = state('doorway'); f.plan.shots[1].endState = 'Clara reaches doorway.';
  assert.deepEqual(directorExactShotProgressIssues(f.plan).map(issue => issue.shotIds), [['shot5']], 'same action with an advancing state remains eligible for semantic checking');
  f.plan.shots[4].continuity.groupId = 'different'; assert.equal(directorExactShotProgressIssues(f.plan).length, 0);
});

test('single-shot film receives an explicit physically completed ending check', () => {
  const f = fixture(); f.plan.shots = [f.plan.shots.at(-1)];
  const [scope] = directorShotProgressScopes(f.project, f.plan), data = JSON.parse(directorShotProgressMessages(f.project, f.plan, scope)[1].content);
  assert.equal(data.scope.includesFinalShot, true); assert.equal(data.scope.totalShots, 1); assert.equal(data.shots[0].id, 'shot6');
  assert.match(directorShotProgressMessages(f.project, f.plan, scope)[0].content, /physically shows the complete approved visible outcome/);
});

test('all four categories can report defects without silently dropping further checked categories', () => {
  const f = fixture(), scope = directorShotProgressScopes(f.project, f.plan).at(-1), categories = Object.keys(checks(scope));
  const output = { progressChecks: Object.fromEntries(categories.map(category => [category, { verdict: 'needs-repair', shotIds: ['shot6'], correction: `Correct the concrete ${category} defect while preserving the approved story.` }])) };
  validateLocalAiOutput(output, directorShotProgressSchema(scope));
  const result = normalizeDirectorShotProgress(output, scope);
  assert.equal(result.issues.length, 4); assert.deepEqual(result.checks, Object.fromEntries(categories.map(category => [category, false])));
  assert.deepEqual(result.issues.map(issue => issue.id), categories.map(category => `${scope.id}_${category}`));
  assert.deepEqual(result.issues.map(issue => issue.correction), categories.map(category => output.progressChecks[category].correction));
  const schema = directorShotProgressSchema(scope);
  assert.equal(schema.properties.issues, undefined); assert.equal(schema.properties.checks, undefined);
  assert.deepEqual(schema.properties.progressChecks.required, categories);
  const omitted = structuredClone(output); delete omitted.progressChecks.transition; assert.throws(() => normalizeDirectorShotProgress(omitted, scope), { retryableOutput: true });
  const wrongFlag = structuredClone(output); wrongFlag.progressChecks.ending.verdict = 'passed'; assert.throws(() => normalizeDirectorShotProgress(wrongFlag, scope), { retryableOutput: true });
});

test('scoped unknown targets, missing or unknown categories, wrong-language corrections and unsupported data are retryable output errors', () => {
  const f = fixture(), [scope] = directorShotProgressScopes(f.project, f.plan);
  const base = progressOutput(scope); base.progressChecks.repetition = { verdict: 'needs-repair', shotIds: ['shot2'], correction: 'Replace the repeated approach with a new visible discovery.' };
  for (const mutate of [value => value.progressChecks.repetition.shotIds = ['shot3'], value => value.progressChecks.repetition.shotIds.push('shot2'),
    value => value.progressChecks.polish = { verdict: 'passed', shotIds: [], correction: '' }, value => delete value.progressChecks.transition,
    value => value.progressChecks.repetition.correction = '반복을 수정하세요', value => value.approval = 'visual quality passed',
    value => value.progressChecks.transition.verdict = true, value => value.progressChecks.repetition.secret = 'extra']) {
    const value = structuredClone(base); mutate(value); assert.throws(() => normalizeDirectorShotProgress(value, scope), { retryableOutput: true });
  }
  assert.deepEqual(normalizeDirectorShotProgress(progressOutput(scope), scope), { checks: checks(scope), issues: [] });
});

test('explicit native progression assessments prevent negative-category boolean ambiguity and reject verdict-target contradictions', () => {
  const f = fixture(), [scope] = directorShotProgressScopes(f.project, f.plan), schema = directorShotProgressSchema(scope);
  const native10 = [
    { checks: { repetition: false, causal_state: true, ending: true, transition: true }, issues: [] },
    { checks: Object.fromEntries(Object.keys(checks()).map(category => [category, false])),
      issues: [{ shotIds: ['shot2'], category: 'repetition', correction: 'Show the next visible event.' }] },
  ];
  for (const malformed of native10) {
    assert.throws(() => validateLocalAiOutput(malformed, schema), error => error.code === 'invalid-ai-output');
    assert.throws(() => normalizeDirectorShotProgress(malformed, scope), { retryableOutput: true });
  }
  const output = progressOutput(scope), before = structuredClone(output);
  validateLocalAiOutput(output, schema);
  assert.equal(normalizeDirectorShotProgress(output, scope).checks.repetition, true, 'passed explicitly means its positive progression standard is met');
  assert.deepEqual(output, before);
  output.progressChecks.repetition = { verdict: 'needs-repair', shotIds: ['shot2'], correction: 'Lift the dog now instead of approaching it again.' };
  validateLocalAiOutput(output, schema);
  const result = normalizeDirectorShotProgress(output, scope);
  assert.equal(result.checks.repetition, false); assert.equal(result.issues.length, 1);
  assert.deepEqual(result.issues[0], { id: 'progress_1_repetition', category: 'repetition', shotIds: ['shot2'], correction: output.progressChecks.repetition.correction });
  for (const mutate of [
    value => value.progressChecks.repetition.shotIds = [], value => value.progressChecks.repetition.correction = '',
    value => value.progressChecks.transition.shotIds = ['shot3'], value => value.progressChecks.transition.correction = 'Something to repair.',
    value => value.progressChecks.repetition.correction = 'x'.repeat(161),
  ]) {
    const malformed = structuredClone(output); mutate(malformed);
    assert.throws(() => normalizeDirectorShotProgress(malformed, scope), { retryableOutput: true });
  }
  const instruction = directorShotProgressMessages(f.project, f.plan, scope)[0].content;
  assert.match(instruction, /Positive standards: repetition = each shot performs a new concrete part of the event/);
  assert.match(instruction, /verdict "passed".*correction "" and shotIds either \[\] or distinct supplied scoped shot IDs/);
  assert.match(instruction, /"needs-repair".*affected scoped shotIds/);
});

test('earlier pairs assess progression without demanding the absent final ending and the final scope still requires its ending verdict', () => {
  const f = fixture(), scopes = directorShotProgressScopes(f.project, f.plan);
  assert.equal(scopes.filter(scope => scope.includesFinalShot).length, 1);
  for (const scope of scopes.slice(0, -1)) {
    const schema = directorShotProgressSchema(scope), output = progressOutput(scope);
    assert.deepEqual(schema.properties.progressChecks.required, ['repetition', 'causal_state', 'transition']);
    assert.equal(schema.properties.progressChecks.properties.ending, undefined);
    validateLocalAiOutput(output, schema);
    const result = normalizeDirectorShotProgress(output, scope);
    assert.equal(result.checks.ending, undefined, 'An unassessed ending is not recorded as a pass.');
    const instruction = directorShotProgressMessages(f.project, f.plan, scope)[0].content;
    assert.match(instruction, /final ending is checked separately.*absence from this earlier pair is not a defect/);
    const extraneous = structuredClone(output);
    extraneous.progressChecks.ending = { verdict: 'needs-repair', shotIds: [], correction: 'The final ending is absent from these earlier shots.' };
    assert.throws(() => validateLocalAiOutput(extraneous, schema), error => error.code === 'invalid-ai-output');
    assert.throws(() => normalizeDirectorShotProgress(extraneous, scope), { retryableOutput: true });
  }
  const final = scopes.at(-1), missing = progressOutput(final); delete missing.progressChecks.ending;
  assert.throws(() => normalizeDirectorShotProgress(missing, final), { retryableOutput: true });
  const failed = progressOutput(final);
  failed.progressChecks.ending = { verdict: 'needs-repair', shotIds: ['shot6'], correction: 'Carry Max through the doorway instead of stopping outside it.' };
  const result = normalizeDirectorShotProgress(failed, final);
  assert.equal(result.checks.ending, false); assert.equal(result.issues[0].category, 'ending');
  failed.progressChecks.ending.shotIds = [];
  assert.throws(() => normalizeDirectorShotProgress(failed, final), { retryableOutput: true });
});

test('passed assessments may name examined scoped shots but unknown or duplicate evidence and nonempty corrections remain invalid', () => {
  const f = fixture(), [scope] = directorShotProgressScopes(f.project, f.plan), schema = directorShotProgressSchema(scope), output = progressOutput(scope);
  for (const assessment of Object.values(output.progressChecks)) assessment.shotIds = ['shot1', 'shot2'];
  const before = structuredClone(output);
  validateLocalAiOutput(output, schema);
  assert.deepEqual(normalizeDirectorShotProgress(output, scope), { checks: checks(scope), issues: [] });
  assert.deepEqual(output, before);
  for (const mutate of [value => value.progressChecks.repetition.shotIds = ['shot3'], value => value.progressChecks.repetition.shotIds = ['shot2', 'shot2'],
    value => value.progressChecks.repetition.correction = 'The completed action still needs changing.']) {
    const malformed = structuredClone(output); mutate(malformed);
    assert.throws(() => normalizeDirectorShotProgress(malformed, scope), { retryableOutput: true });
  }
});

test('current compiled prompts review executable facts without discarded drafts and editable prompts remain whole', () => {
  const f = fixture(), shot = f.plan.shots[0], raw = 'Full raw draft ending in a distinct factual detail.';
  shot.prompt = 'Derived compiler facts '.repeat(1000); shot.promptProvenance = directorPromptProvenance(raw, shot.prompt);
  let [scope] = directorShotProgressScopes(f.project, f.plan);
  let data = JSON.parse(directorShotProgressMessages(f.project, f.plan, scope)[1].content);
  assert.equal(data.shots[0].rawPrompt, undefined); assert.equal(data.shots[0].prompt, undefined);
  assert.equal(data.shots[0].action, shot.action); assert.equal(data.shots[0].endState, shot.endState);
  shot.prompt = 'Manual full replacement with its final unchanged detail.';
  [scope] = directorShotProgressScopes(f.project, f.plan); data = JSON.parse(directorShotProgressMessages(f.project, f.plan, scope)[1].content);
  assert.equal(data.shots[0].prompt, shot.prompt); assert.equal(data.shots[0].rawPrompt, undefined);
});

test('oversized authoritative story fails honestly without truncation or modifying authoring data', () => {
  const f = fixture(); f.project.story.script = 'Full approved screenplay fact. '.repeat(1400); const before = structuredClone(f);
  assert.throws(() => directorShotProgressScopes(f.project, f.plan), { code: 'director_progress_context_too_large', statusCode: 413 }); assert.deepEqual(f, before);
  assert.equal(directorShotProgressScopes(f.project, f.plan, { contextTokens: 65536 }).length, 5);
});

test('progress review distinguishes pre-action custody and attached-part contact while preserving whole source obligations', () => {
  const f = fixture();
  f.project.story.continuity.groups[0].props.push({id:'panel',description:'A fabric panel attached to the fixed rail.',initialState:{id:'panel',exists:true,location:'Attached to the fixed rail.',ownerId:'',visibility:'visible'}});
  const first=f.plan.shots[2],second=f.plan.shots[3];
  first.action='Clara lifts the folded note from its hiding place into her hand.';
  first.continuity.end.props[0]={id:'note',exists:true,location:'In Clara right hand.',ownerId:'clara',visibility:'visible'};
  second.action='Clara smooths the attached panel; it moves then settles back to its original alignment.';
  second.continuity.start=structuredClone(first.continuity.end);second.continuity.end=structuredClone(second.continuity.start);
  const before=structuredClone(f),scope=directorShotProgressScopes(f.project,f.plan)[2];
  const messages=directorShotProgressMessages(f.project,f.plan,scope),data=JSON.parse(messages[1].content),instruction=messages[0].content;
  assert.deepEqual(data.shots.map(shot=>shot.action),[first.action,second.action]);
  assert.equal(data.shots[0].continuity.start.props[0].ownerId,'');
  assert.equal(data.shots[0].continuity.end.props[0].ownerId,'clara');
  assert.equal(data.shots[1].continuity.end.props[0].ownerId,'clara');
  assert.equal(data.approvedStory.groups[0].props.at(-1).description,'A fabric panel attached to the fixed rail.');
  assert.deepEqual(data.approvedStory.beats.find(beat=>beat.id===second.beatId),f.project.story.beats.find(beat=>beat.id===second.beatId),'A physically possible action still faces its original approved beat requirement.');
  assert.match(instruction,/START is immediately before each actual shot.action and END is after it/);
  assert.match(instruction,/pickup or lift can itself transfer an unheld portable object/);
  assert.match(instruction,/attached part does not by itself transfer custody of the whole object/);
  assert.match(instruction,/omission is not a release/);
  assert.match(instruction,/do not excuse an unsupported transfer, an action reserved for a later beat or repeating a completed action/);
  assert.deepEqual(f,before);
});

test('an identical final attached-part action produces a review candidate and retains failed semantic findings', () => {
  const f=fixture(),first=f.plan.shots[4],last=f.plan.shots[5];
  first.action=last.action='Clara smooths the attached fabric panel into alignment.';
  first.continuity.start=state('doorway');first.continuity.end=state('doorway');
  last.continuity.start=structuredClone(first.continuity.end);last.continuity.end=structuredClone(first.continuity.end);
  first.endState=last.endState='The panel is aligned; Clara remains at the doorway.';
  const before=structuredClone(f),exact=directorExactShotProgressIssues(f.plan);
  assert.ok(exact.some(issue=>issue.category==='repetition'&&issue.requiresReview===true&&issue.shotIds.length===1&&issue.shotIds[0]==='shot6'));
  const scope=directorShotProgressScopes(f.project,f.plan).at(-1),output=progressOutput(scope);
  output.progressChecks.ending={verdict:'needs-repair',shotIds:['shot6'],correction:'Finish the approved dog handoff instead of repeating panel smoothing.'};
  const result=normalizeDirectorShotProgress(output,scope);
  assert.equal(result.checks.ending,false);assert.equal(result.issues[0].category,'ending');
  assert.deepEqual(f,before);
});

test('atomic progression separates every applicable question without dropping any approved source facts', () => {
  const f = fixture(), before = structuredClone(f), combined = directorShotProgressScopes(f.project, f.plan), atomic = directorShotProgressScopes(f.project, f.plan, { separateChecks: true });
  assert.equal(atomic.length, 16, 'Four earlier pairs have three checks; the final pair has four.');
  assert.equal(new Set(atomic.map(scope => scope.id)).size, atomic.length);
  for (const pair of combined) {
    const original = JSON.parse(directorShotProgressMessages(f.project, f.plan, pair)[1].content);
    const scopes = atomic.filter(scope => scope.start === pair.start);
    assert.deepEqual(scopes.map(scope => scope.reviewCategory), directorShotProgressSchema(pair).properties.progressChecks.required);
    for (const scope of scopes) {
      const data = JSON.parse(directorShotProgressMessages(f.project, f.plan, scope)[1].content);
      assert.deepEqual(data.approvedStory, original.approvedStory);
      assert.deepEqual(data.shots, original.shots);
      assert.deepEqual(data.scope.applicableChecks, [scope.reviewCategory]);
      assert.ok(scope.inputTokens < scope.inputBudget);
      assert.deepEqual(directorShotProgressSchema(scope).properties.progressChecks.required, [scope.reviewCategory]);
      const output = progressOutput(scope);
      validateLocalAiOutput(output, directorShotProgressSchema(scope));
      assert.deepEqual(normalizeDirectorShotProgress(output, scope), { checks: { [scope.reviewCategory]: true }, issues: [] });
      output.progressChecks[scope.reviewCategory] = { verdict: 'needs-repair', shotIds: [scope.shots.at(-1).id], correction: 'Clarify this particular event fact while preserving its approved timing.' };
      const result = normalizeDirectorShotProgress(output, scope);
      assert.equal(result.checks[scope.reviewCategory], false);
      assert.equal(result.issues[0].category, scope.reviewCategory);
      assert.deepEqual(result.issues[0].shotIds, [scope.shots.at(-1).id]);
    }
  }
  assert.deepEqual(f, before);
});

test('atomic review snapshots remain independent from the source and their sibling checks', () => {
  const f = fixture(), before = structuredClone(f), firstPair = directorShotProgressScopes(f.project, f.plan, { separateChecks: true }).filter(scope => scope.start === 0);
  firstPair[0].shots[0].action = 'Only this independent review snapshot changes.';
  assert.equal(firstPair[1].shots[0].action, before.plan.shots[0].action);
  assert.deepEqual(f, before);
});

test('atomic repetition distinguishes a completed non-overlapping event from quiet continuation and partial completion', () => {
  const f = fixture(), first = f.plan.shots[2], second = f.plan.shots[3];
  first.action = 'Clara completely removes the sweater and puts it on the bench.';
  first.endState = 'The sweater is fully off the dog and rests on the bench.';
  second.action = 'After the earlier shot has finished and with no redressing, Clara removes the sweater for the first time.';
  const scope = directorShotProgressScopes(f.project, f.plan, { separateChecks: true }).find(item => item.start === 2 && item.reviewCategory === 'repetition');
  const messages = directorShotProgressMessages(f.project, f.plan, scope), data = JSON.parse(messages[1].content);
  assert.deepEqual(data.shots.map(shot => shot.action), [first.action, second.action]);
  assert.match(messages[0].content, /earlier shot actually finished/);
  assert.match(messages[0].content, /non-overlapping later shot cannot happen for the first time again unless an intervening action resets it/);
  assert.match(messages[0].content, /Identical wording or static ledgers alone do not prove repetition/);
  assert.match(messages[0].content, /sustained looking, holding or waiting may legitimately continue/);
  assert.match(messages[0].content, /partly performed action can continue and finish in the next shot/);
  const passed = progressOutput(scope); assert.equal(normalizeDirectorShotProgress(passed, scope).checks.repetition, true);
  const failed = progressOutput(scope); failed.progressChecks.repetition = { verdict: 'needs-repair', shotIds: [second.id], correction: 'Advance to the next approved event instead of removing the already removed sweater.' };
  assert.equal(normalizeDirectorShotProgress(failed, scope).checks.repetition, false, 'Transport never upgrades the declared semantic failure.');
});

test('atomic review cannot return unrelated categories or inspect the final ending in an earlier pair', () => {
  const f = fixture(), [scope] = directorShotProgressScopes(f.project, f.plan, { separateChecks: true }), output = progressOutput(scope);
  output.progressChecks.transition = { verdict: 'passed', shotIds: [], correction: '' };
  assert.throws(() => normalizeDirectorShotProgress(output, scope), { retryableOutput: true });
  assert.throws(() => directorShotProgressSchema({ ...scope, reviewCategory: 'ending' }), TypeError);
  assert.throws(() => directorShotProgressSchema({ ...scope, reviewCategory: 'invented' }), TypeError);
  assert.match(directorShotProgressMessages(f.project, f.plan, scope)[0].content, /A pass in this category never approves another check/);
  assert.match(directorShotProgressMessages(f.project, f.plan, scope)[0].content, /essential fact is unresolved.*needs-repair/);
});

test('text-equality hints do not force repair of valid quiet allocations or approve a completed-event repeat', () => {
  const f = fixture(), first = f.plan.shots[0], second = f.plan.shots[1];
  first.action = second.action = 'Clara holds the folded note and looks quietly toward the doorway.';
  first.startState = second.startState = 'Clara holds the note at the gate.';
  first.endState = second.endState = first.startState;
  first.continuity.start = state('gate'); first.continuity.end = state('gate');
  second.continuity.start = state('gate'); second.continuity.end = state('gate');
  const before = structuredClone(f), hints = directorExactShotProgressIssues(f.plan);
  assert.equal(hints.find(hint => hint.shotIds.includes(second.id)).requiresReview, true);
  const scopes = directorShotProgressScopes(f.project, f.plan, { separateChecks: true });
  const scope = scopes.find(item => item.start === 0 && item.reviewCategory === 'repetition');
  const messages = directorShotProgressMessages(f.project, f.plan, scope), data = JSON.parse(messages[1].content);
  assert.deepEqual(data.reviewCandidates, hints.filter(hint => hint.shotIds.some(id => scope.shots.some(shot => shot.id === id))));
  assert.match(messages[0].content, /nonbinding text-equality observations, never proven defects or instructions to repair/);
  assert.match(messages[0].content, /do not reject or repair merely because a candidate exists/);
  assert.match(messages[0].content, /do not approve a repeated completed event merely because no candidate was found/);
  const passed = normalizeDirectorShotProgress(progressOutput(scope), scope);
  assert.equal(passed.checks.repetition, true); assert.deepEqual(passed.issues, []);
  const transition = scopes.find(item => item.start === 0 && item.reviewCategory === 'transition');
  assert.equal(JSON.parse(directorShotProgressMessages(f.project, f.plan, transition)[1].content).reviewCandidates, undefined);
  assert.deepEqual(f, before);
});
