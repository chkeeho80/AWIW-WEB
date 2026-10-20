import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import sharp from 'sharp';
import { directorReviewMessages, directorReviewScopes, directorReviewScope, directorReviewSchema, directorReviewCategories, normalizeDirectorReview, directorDeterministicReview, directorPlanFingerprint } from '../backend/director-review.mjs';
import { createDirectorService } from '../backend/director.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorContinuityFixture } from './helpers/director-continuity-fixture.mjs';

const prose = (label, count) => `${label}: ` + 'The subject retains the same clothing, position, light and visible objective. '.repeat(count);
function reviewInput(content) {
  const data = JSON.parse(content), shared = data.sharedFacts || {};
  const resolve = value => Array.isArray(value) ? value.map(resolve) : value && typeof value === 'object' ? Object.keys(value).length === 1 && 'factRef' in value ?
    (assert.equal(typeof shared[value.factRef], 'string'), shared[value.factRef]) : Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'sharedFacts').map(([key, item]) => [key, resolve(item)])) : value;
  return resolve(data);
}
function fixture() {
  const references = ['hero', 'room', 'cup'].map((id, index) => ({ id, role: ['character', 'location', 'prop'][index], label: id,
    description: ['A man wearing a red shirt.', 'A plain gray room with a wooden table.', 'A ceramic cup with a blue ribbon attached.'][index], sourceId: 'private-image-' + id, storagePath: 'C:\\private\\' + id + '.png' }));
  const story = { title: 'Save the cup', synopsis: 'A man saves a cup approaching a table edge and sets it safely in the center.',
    script: prose('Approved screenplay', 8) + ' He whispers exactly "Do not let the cup fall." after the cup stops moving.',
    bible: prose('Approved continuity rules', 3) + ' The blue ribbon never leaves the cup handle. No one speaks while the cup is moving.',
    endingPrompt: 'The cup rests safely at the center of the table, and the man sits with both hands resting beside it.',
    characters: [{ id: 'man', name: 'Man', appearance: prose('Red shirt and dark hair', 2), referenceIds: ['hero'], imagePrompt: prose('Unused image generation directions', 100) }],
    locations: [{ id: 'room', name: 'Room', description: prose('A plain gray room with a wooden table', 2), referenceIds: ['room'], imagePrompt: prose('Unused location image prompt', 100) }],
    beats: Array.from({ length: 6 }, (_, index) => ({ id: 'beat-' + index, title: 'Event ' + index, cause: prose('Previous visible consequence ' + index, 1),
      result: prose('New visible consequence ' + index, 1), description: prose('Complete event ' + index, 2), characterIds: ['man'], locationId: 'room', referenceIds: ['hero', 'room', 'cup'] })) };
  const shots = story.beats.map((beat, index) => ({ id: 'shot-' + index, scene: index + 1, beatId: beat.id, title: 'Shot ' + index,
    description: prose('Visible action', 4), prompt: prose('Complete independent generation directions ' + index, 25) + `\nUNIQUE PROMPT END ${index}`,
    duration: 10, connection: 'cut', sourceId: '', lastSourceId: '', characterIds: ['man'], locationId: 'room', referenceIds: ['hero', 'room', 'cup'],
    startState: prose('The complete initial state ' + index, 1), action: prose('The complete action ' + index, 1), endState: prose('The complete resulting state ' + index, 1),
    dialogue: [{ characterId: 'man', text: 'Hold still.', delivery: 'Soft, clear speech.' }], sound: { ambience: 'A quiet room.', effects: 'Ceramic touches wood.', music: 'A gentle resolved phrase.' } }));
  shots.at(-1).endState = story.endingPrompt;
  shots.at(-1).prompt += '\nFinal outcome: ' + story.endingPrompt;
  const project = { language: 'English', targetSeconds: 60, videoSettings: { generateAudio: true }, story, references,
    referenceAnalysis: references.map(reference => ({ referenceId: reference.id, description: prose('Full observed ' + reference.id, 7), subjects: ['One visible ' + reference.id],
      setting: 'A quiet room with a table.', style: 'Natural light and consistent muted colors.', uncertainties: ['The far side of the room is not visible.'],
      sourceId: reference.sourceId, sha256: 'f'.repeat(64), width: 1024, height: 1024, analyzedAt: '2026-10-07T00:00:00Z',
      model: { id: 'vision-model', storagePath: 'C:\\models\\vision.gguf', detail: prose('Unused runtime data', 80) } })) };
  return { project, plan: { ...story, shots } };
}

const sized = (label, length) => (label + ' ' + 'The red coat, tied blue ribbon, brass key and quiet room stay visible. '.repeat(Math.ceil(length / 60))).slice(0, length - 9) + ' FULL END';
function narrativeOutput(story) {
  return { ...Object.fromEntries(['title', 'synopsis', 'bible', 'script', 'endingPrompt'].map(key => [key, story[key]])),
    characters: story.characters.map(({ id, name, appearance, referenceIds }) => ({ id, name, appearance, referenceIds })),
    locations: story.locations.map(({ id, name, description, referenceIds }) => ({ id, name, description, referenceIds: [] })) };
}
function manualStory(story, id) {
  // These are explicit saved author directions for optional review, rather
  // than an automatic story/plan or evidence of native cinematic quality.
  return { ...structuredClone(story), id,
    beats: story.beats.map(beat => ({ ...structuredClone(beat), groupId: 'manual_' + beat.locationId })),
    continuity: { objective: story.title, groups: story.locations.map(location => ({ id: 'manual_' + location.id, locationId: location.id,
      layout: 'A wooden table stands beside the wall with a clear path to the doorway.', axis: 'The table-to-doorway path.',
      cameraSide: 'Facing the wall from the doorway.', props: [] })) } };
}
function fiveReferenceFixture({ pressure = false } = {}) {
  const { project, plan } = fixture();
  const ids = Array.from({ length: 5 }, (_, index) => 'reference_' + String(index + 1).padStart(32, '0'));
  const originalObservations = [683, 898, 448].map((length, index) => sized('Complete observation ' + index, length));
  project.references = ids.map((id, index) => ({ id, sourceId: 'saved-image-' + index, label: 'Image ' + index,
    role: index < 3 ? 'character' : 'location', description: index < 3 ? '' : originalObservations[index - 2] }));
  project.referenceAnalysis = ids.slice(0, 3).map((referenceId, index) => ({ referenceId, description: originalObservations[index],
    subjects: ['Visible person ' + index], setting: sized('Observed setting ' + index, 100), style: 'Soft daylight.', uncertainties: ['The far side is unseen.'] }));
  project.story.script = sized('Approved screenplay with exact dialogue: "Keep the ribbon tied."', 770);
  project.story.bible = sized('The blue ribbon never leaves the handle. Nobody speaks during the slide.', 339);
  project.story.characters = [{ id: 'man', name: 'Man', appearance: sized('Man in red coat', 220), referenceIds: [], imagePrompt: 'A neutral red-coated man.' },
    { id: 'visitor', name: 'Visitor', appearance: sized('Visitor in blue coat', 190), referenceIds: [], imagePrompt: 'A neutral blue-coated visitor.' }];
  project.story.locations = [{ id: 'room', name: 'First room', description: sized('Gray room and table', 260), referenceIds: [ids[3]], imagePrompt: 'The empty room.' },
    { id: 'hall', name: 'Hall', description: sized('Hall with brass latch', 250), referenceIds: [ids[4]], imagePrompt: 'The empty hall.' }];
  project.story.beats = project.story.beats.map((beat, index) => ({ ...beat, description: sized('Full causal event ' + index, 200), cause: sized('Cause ' + index, 100),
    result: index === 5 ? project.story.endingPrompt : sized('Result ' + index, 120), characterIds: ['man', 'visitor'], locationId: index < 3 ? 'room' : 'hall',
    referenceIds: pressure ? ids : index === 0 ? [ids[0], ids[3]] : index === 1 ? [ids[1], ids[3]] : [ids[2], ids[index < 3 ? 3 : 4], ids[1]], weight: 1 }));
  const mapping = [0, 1, 1, 2, 3, 3, 4, 5], promptLengths = [409, 513, 369, 438, 528, 593, 683, 578];
  plan.shots = mapping.map((beatIndex, index) => ({ ...structuredClone(plan.shots[beatIndex]), id: 'shot_' + String(index + 1).padStart(32, '0'), scene: index + 1,
    beatId: project.story.beats[beatIndex].id, duration: 7.5, description: sized('Complete authored shot ' + index, 118),
    prompt: sized('Complete independent clip prompt ' + index, pressure ? 2100 : promptLengths[index]),
    characterIds: ['man', 'visitor'], locationId: index < 4 ? 'room' : 'hall', referenceIds: project.story.beats[beatIndex].referenceIds,
    startState: sized('Opening state ' + index, 118), action: sized('Visible action ' + index, 100), endState: sized('Resulting state ' + index, 118) }));
  for (let index = 1; index < plan.shots.length; index++) plan.shots[index].startState = plan.shots[index - 1].endState;
  plan.shots.at(-1).endState = project.story.endingPrompt;
  plan.shots.at(-1).description = project.story.endingPrompt;
  project.story.id = 'approved-story'; plan.storyId = project.story.id;
  Object.assign(plan, Object.fromEntries(['title', 'synopsis', 'script', 'bible', 'endingPrompt'].map(key => [key, project.story[key]])));
  if (pressure) {
    project.referenceAnalysis = ids.map((referenceId, index) => ({ referenceId, description: sized('Distinct complete grounding observation ' + index, 1900),
      subjects: [sized('Full distinguishing subject ' + index, 200)], setting: sized('Full observed environment ' + index, 250), style: 'Natural daylight.', uncertainties: ['Hidden areas cannot be verified.'] }));
  }
  return { project, plan };
}

test('five references and eight saved shots fit an 8k review through exact shared facts with every authored value recoverable', () => {
  const { project, plan } = fiveReferenceFixture(), before = structuredClone({ project, plan });
  const scopes = directorReviewScopes(project, plan, { contextTokens: 8192, maxTokens: 2400, paged: true, pageSize: 2 });
  assert.ok(scopes.some(scope => scope.encoding === 'shared-facts'));
  assert.ok(scopes.every(scope => !scope.focus), 'The duplicated generated-location descriptions should fit combined review scopes.');
  assert.deepEqual(scopes.flatMap(scope => scope.shots), plan.shots);
  for (const scope of scopes) {
    const messages = directorReviewMessages(project, plan, undefined, scope), raw = JSON.parse(messages[1].content), data = reviewInput(messages[1].content);
    assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
    assert.equal(data.confirmedStory.script, project.story.script); assert.equal(data.confirmedStory.bible, project.story.bible);
    assert.deepEqual(data.shots, scope.shots);
    const related = new Set([...scope.shots.flatMap(shot => shot.referenceIds), ...data.confirmedStory.locations.flatMap(item => item.referenceIds)]);
    assert.deepEqual(data.referenceAnalysis, project.referenceAnalysis.filter(item => related.has(item.referenceId)));
    assert.deepEqual(data.references, project.references.map(({ sourceId, ...reference }) => related.has(reference.id) ? reference : { id: reference.id, label: reference.label, role: reference.role }));
    assert.equal(data.finalEndState, project.story.endingPrompt);
    if (scope.encoding) {
      assert.match(messages[0].content, /Resolve each.*factRef.*complete original text/);
      assert.ok(Object.values(raw.sharedFacts).some(value => project.referenceAnalysis.some(item => item.description === value) || value === project.story.endingPrompt));
      assert.ok(messages[1].content.length < JSON.stringify(data).length);
    }
  }
  assert.deepEqual({ project, plan }, before);
});

test('focused 8k passes jointly review the full story, prompts, references and every adjacent state without inferring omitted facts', () => {
  const { project, plan } = fiveReferenceFixture({ pressure: true }), before = structuredClone({ project, plan });
  const scopes = directorReviewScopes(project, plan, { paged: true, pageSize: 2 });
  assert.ok(scopes.every(scope => scope.focus));
  assert.deepEqual(new Set(scopes.flatMap(scope => scope.outputPolicy.categories)), new Set(directorReviewCategories));
  const data = scope => reviewInput(directorReviewMessages(project, plan, undefined, scope)[1].content);
  const global = scopes.filter(scope => scope.focus.kind === 'story-global');
  assert.equal(global.length, 1); assert.deepEqual(global[0].shots, plan.shots);
  assert.equal(data(global[0]).confirmedStory.script, project.story.script); assert.equal(data(global[0]).confirmedStory.bible, project.story.bible);
  assert.deepEqual(data(global[0]).confirmedStory.beats, project.story.beats.map(({ weight, ...beat }) => beat));
  assert.equal(data(global[0]).finalEndState, plan.shots.at(-1).endState);
  const shots = scopes.filter(scope => scope.focus.kind === 'shot-story');
  assert.deepEqual(shots.flatMap(scope => data(scope).shots), plan.shots);
  for (const scope of shots) { assert.equal(data(scope).confirmedStory.script, project.story.script); assert.equal(data(scope).confirmedStory.bible, project.story.bible); }
  const grounding = scopes.filter(scope => scope.focus.kind === 'reference-grounding');
  assert.equal(grounding.length, 5 * 8);
  for (const scope of grounding) {
    const input = data(scope), id = scope.focus.referenceId;
    assert.deepEqual(input.referenceAnalysis, project.referenceAnalysis.filter(item => item.referenceId === id));
    assert.deepEqual(input.references, project.references.filter(item => item.id === id).map(({ sourceId, ...reference }) => reference));
    assert.equal(input.shots[0].prompt, scope.shots[0].prompt);
  }
  const boundaries = scopes.filter(scope => scope.focus.kind === 'boundary');
  assert.equal(boundaries.length, 7);
  for (let index = 0; index < boundaries.length; index++) {
    const input = data(boundaries[index]);
    assert.equal(input.shots[0].endState, plan.shots[index].endState); assert.equal(input.shots[1].startState, plan.shots[index + 1].startState);
    assert.equal(input.shots[1].action, plan.shots[index + 1].action); assert.equal(input.shots[1].endState, plan.shots[index + 1].endState);
  }
  for (const scope of scopes) {
    assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
    const rebuilt = directorReviewScope(project, plan, { ...scope, reportedIssues: [finding({ shotIds: [scope.shots[0].id], category: scope.outputPolicy.categories[0] })] });
    assert.deepEqual(rebuilt.focus, scope.focus); assert.deepEqual(data(rebuilt).alreadyReportedIssues, rebuilt.reportedIssues);
    assert.deepEqual(directorReviewSchema(scope, scope.outputPolicy).properties.issues.items.properties.category.enum, scope.outputPolicy.categories);
    assert.match(directorReviewMessages(project, plan, undefined, scope)[0].content, /reviewed.*separate/);
  }
  assert.deepEqual({ project, plan }, before);
});

test('review instructions respect approved late reveals, scene cuts and a fulfilled ending; changed edit length is advisory', () => {
  const { project, plan } = fiveReferenceFixture(); project.targetSeconds = 75;
  const messages = directorReviewMessages(project, plan);
  assert.match(messages[0].content, /mystery, late reveal\/cast introduction, scene cuts and time changes are valid/);
  assert.match(messages[0].content, /Do not force early introductions/);
  assert.match(messages[0].content, /finalEndState fulfilling endingPrompt is the intended outcome, not repeated action/);
  const issues = directorDeterministicReview(project, plan);
  assert.deepEqual(issues.map(issue => [issue.category, issue.severity]), [['timing', 'warning']]);
});

test('creative review fingerprints ignore material receipt links while preserving authored prompt and reference changes', () => {
  const { plan } = fiveReferenceFixture(), before = structuredClone(plan), original = directorPlanFingerprint(plan), materials = structuredClone(plan);
  materials.shots[0].sourceId = 'saved-generated-first'; materials.shots[0].lastSourceId = 'saved-generated-last'; materials.shots[0].generatedReferenceIds = ['artifact-one'];
  materials.shots[0].promptProvenance = { version: 1, source: 'structured-ai', rawPrompt: 'An unused contradictory draft.', promptDigest: 'b'.repeat(64) };
  materials.review = { status: 'passed', issues: [] };
  assert.equal(directorPlanFingerprint(materials), original);
  materials.shots[0].referenceIds = materials.shots[0].referenceIds.slice(1); assert.notEqual(directorPlanFingerprint(materials), original);
  materials.shots[0].referenceIds = before.shots[0].referenceIds; materials.shots[0].prompt += ' Change the red coat to blue.';
  assert.notEqual(directorPlanFingerprint(materials), original);
  materials.shots[0].prompt = before.shots[0].prompt; materials.shots[0].camera = { shotSize: 'wide', angle: 'eye-level', movement: 'tracking', focusEntityId: '' };
  assert.notEqual(directorPlanFingerprint(materials), original); assert.deepEqual(plan, before);
});

test('an 8k model reviews six detailed shots and three long observed references without clipping any full prompt', () => {
  const { project, plan } = fixture(), before = structuredClone({ project, plan });
  const scopes = directorReviewScopes(project, plan, { contextTokens: 8192, maxTokens: 2400 });
  assert.ok(scopes.length > 1);
  assert.deepEqual(scopes.flatMap(scope => scope.shots.map(shot => shot.id)), plan.shots.map(shot => shot.id));
  for (const scope of scopes) {
    assert.equal(scope.maxTokens, 2400); assert.equal(scope.contextTokens, 8192);
    assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
    assert.ok(scope.messageTokenBudget + scope.maxTokens < scope.contextTokens);
    const data = reviewInput(directorReviewMessages(project, plan, undefined, scope)[1].content);
    assert.deepEqual(data.shots, scope.shots);
    assert.equal(data.narrativeOverview.length, 6);
    assert.equal(data.confirmedStory.endingPrompt, project.story.endingPrompt);
    assert.equal(data.confirmedStory.script, project.story.script);
    assert.equal(data.confirmedStory.bible, project.story.bible);
    assert.match(data.confirmedStory.script, /"Do not let the cup fall\."/);
    assert.match(data.confirmedStory.bible, /blue ribbon never leaves.*No one speaks while the cup is moving/);
    assert.equal(data.finalEndState, plan.shots.at(-1).endState);
    assert.deepEqual(data.confirmedStory.beats.map(beat => [beat.id, beat.cause, beat.result]), project.story.beats.map(beat => [beat.id, beat.cause, beat.result]));
    if (scope.start) assert.equal(data.previousShot.endState, plan.shots[scope.start - 1].endState);
    if (scope.end < plan.shots.length) assert.equal(data.nextShot.startState, plan.shots[scope.end].startState);
    assert.deepEqual(data.referenceAnalysis.map(item => item.description), project.referenceAnalysis.map(item => item.description));
    assert.ok(data.confirmedStory.characters.every(item => !('imagePrompt' in item)));
    assert.ok(data.referenceAnalysis.every(item => !('model' in item) && !('sourceId' in item) && !('sha256' in item)));
    assert.ok(data.references.every(item => !('storagePath' in item)));
  }
  assert.deepEqual({ project, plan }, before);
});

test('review scopes honor both the selected model context and its reserved output budget', () => {
  const { project, plan } = fixture();
  const small = directorReviewScopes(project, plan, { contextTokens: 8192, maxTokens: 2400 });
  const large = directorReviewScopes(project, plan, { contextTokens: 16384, maxTokens: 2400 });
  assert.ok(large.length < small.length);
  const moreOutput = directorReviewScopes(project, plan, { contextTokens: 16384, maxTokens: 5000 });
  assert.ok(moreOutput.length >= large.length);
  assert.ok(moreOutput.every(scope => scope.maxTokens === 5000 && scope.estimatedInputTokens <= scope.inputTokenBudget));
});

test('Unicode explanations consume more review headroom and a bounded correction fits the reserved retry space', () => {
  const { project, plan } = fixture();
  plan.shots = plan.shots.slice(0, 1); plan.shots[0].prompt = prose('Complete prompt', 8);
  project.story.synopsis = 'a'.repeat(120);
  const ascii = directorReviewScopes(project, plan)[0];
  project.story.synopsis = '동일한옷과컵을유지한다'.repeat(10);
  project.language = 'Korean';
  const unicode = directorReviewScopes(project, plan)[0];
  assert.ok(unicode.estimatedInputTokens > ascii.estimatedInputTokens);
  const correction = 'Return valid issue IDs and preserve the complete visible consequence. '.repeat(15);
  const data = reviewInput(directorReviewMessages(project, plan, correction, unicode)[1].content);
  assert.equal(data.correction, correction); assert.equal(data.shots[0].prompt, plan.shots[0].prompt);
  assert.throws(() => directorReviewMessages(project, plan, '수정'.repeat(10000), unicode), { code: 'director_review_input_too_large' });
});

test('a genuinely oversized single shot fails explicitly without deleting essential details', () => {
  const { project, plan } = fixture();
  plan.shots = plan.shots.slice(0, 1);
  plan.shots[0].prompt = prose('Full allowed generation prompt', 50);
  plan.shots[0].dialogue = Array.from({ length: 12 }, (_, index) => ({ characterId: 'man', text: prose('Exact dialogue ' + index, 10), delivery: prose('Complete delivery', 4) }));
  const before = structuredClone(plan);
  assert.throws(() => directorReviewScopes(project, plan, { contextTokens: 8192, maxTokens: 2400 }), error => error.statusCode === 413 && error.code === 'director_review_input_too_large' && /Nothing was truncated/.test(error.message));
  const scopes = directorReviewScopes(project, plan, { contextTokens: 32768, maxTokens: 2400 });
  assert.deepEqual(reviewInput(directorReviewMessages(project, plan, undefined, scopes[0])[1].content).shots, plan.shots);
  assert.deepEqual(plan, before);
});

test('an oversized authoritative screenplay and bible fail honestly and remain complete with a sufficient model context', () => {
  const { project, plan } = fixture();
  project.story.script = prose('Exact authored screenplay', 140) + '\nFINAL EXACT DIALOGUE: "Leave the blue ribbon attached."';
  project.story.bible = prose('Exact authored continuity', 60) + '\nFINAL RULE: The blue ribbon stays attached in every shot.';
  const before = structuredClone({ project, plan });
  assert.throws(() => directorReviewScopes(project, plan, { contextTokens: 8192, maxTokens: 2400 }), error => error.statusCode === 413 && error.code === 'director_review_input_too_large' && /Nothing was truncated/.test(error.message));
  const scopes = directorReviewScopes(project, plan, { contextTokens: 16384, maxTokens: 2400 });
  assert.deepEqual(scopes.flatMap(scope => scope.shots), plan.shots);
  for (const scope of scopes) {
    const data = reviewInput(directorReviewMessages(project, plan, undefined, scope)[1].content);
    assert.equal(data.confirmedStory.script, project.story.script);
    assert.equal(data.confirmedStory.bible, project.story.bible);
    assert.deepEqual(data.shots, scope.shots);
  }
  assert.deepEqual({ project, plan }, before);
});

const reviewPlan = { shots: [{ id: 'shot-a' }, { id: 'shot-b' }] };
const finding = changes => ({ id: 'issue_1', severity: 'error', shotIds: ['shot-a'], category: 'causality',
  message: 'The cup is already on the table before the catch.', suggestion: 'Start with the cup approaching the edge.', ...changes });
const review = issues => ({ summary: 'One visible state transition needs a correction.', issues });

test('the transport schema constrains issue labels while application-owned IDs preserve localized findings', () => {
  const schema = directorReviewSchema(reviewPlan), idSchema = schema.properties.issues.items.properties.id;
  const pattern = new RegExp(idSchema.pattern);
  for (const id of ['issue_1', 'ending-2', '3', 'REFERENCE_warning']) {
    assert.ok(pattern.test(id)); assert.equal(normalizeDirectorReview(review([finding({ id })]), reviewPlan).issues[0].id, 'issue_1');
  }
  for (const id of ['missing causal event', '인과관계_1', '结束问题', 'issue.1', 'issue/1', '', 'a'.repeat(81)]) {
    assert.equal(pattern.test(id), false);
    assert.equal(normalizeDirectorReview(review([finding({ id })]), reviewPlan).issues[0].id, 'issue_1');
  }
  assert.equal(normalizeDirectorReview(review([finding({ id: 'issue_1\n' })]), reviewPlan).issues[0].id, 'issue_1');
  const localized = review([finding({ message: '컵이 이미 탁자 위에 놓여 있어 동작이 반복됩니다.', suggestion: '컵이 가장자리로 움직이는 상태에서 시작하세요.' })]);
  assert.deepEqual(normalizeDirectorReview(localized, reviewPlan), localized);
});

test('duplicate model IDs keep every distinct finding with deterministic application IDs while duplicate shot references remain invalid', () => {
  const duplicated = review([finding(), finding({ shotIds: ['shot-b'], message: 'The ribbon disappears before the cup is caught.', suggestion: 'Keep the ribbon attached to the same handle.' })]), before = structuredClone(duplicated);
  const normalized = normalizeDirectorReview(duplicated, reviewPlan);
  assert.deepEqual(normalized.issues.map(issue => issue.id), ['issue_1', 'issue_2']);
  assert.deepEqual(normalized.issues.map(({ id, ...issue }) => issue), duplicated.issues.map(({ id, ...issue }) => issue));
  assert.deepEqual(normalizeDirectorReview(duplicated, reviewPlan), normalized);
  assert.deepEqual(duplicated, before);
  assert.throws(() => normalizeDirectorReview(review([finding({ shotIds: ['shot-a', 'shot-a'] })]), reviewPlan), error => error.retryableOutput === true && /issue 1\.shotIds contains a duplicate/.test(error.message));
  const valid = review([finding(), finding({ id: 'issue_2', shotIds: ['shot-b'] })]);
  assert.deepEqual(normalizeDirectorReview(valid, reviewPlan), valid);
});

test('review scope ownership, severity and explanation validation remain strict with precise corrections', () => {
  const scopedPlan = { shots: [reviewPlan.shots[0]] };
  for (const shotId of ['shot-b', 'unknown-shot', 'SHOT-A', 1]) {
    assert.throws(() => normalizeDirectorReview(review([finding({ shotIds: [shotId] })]), scopedPlan), error => error.retryableOutput === true && /unknown or out-of-scope.*shot-a/.test(error.message));
  }
  for (const [changes, expected] of [[{ severity: 'critical' }, /\.severity must be warning or error/], [{ category: 'plot' }, /\.category must be one of/],
    [{ message: '   ' }, /\.message must contain a non-empty/], [{ suggestion: '' }, /\.suggestion must contain a non-empty/], [{ extra: 'ignored?' }, /must contain only/]]) {
    assert.throws(() => normalizeDirectorReview(review([finding(changes)]), reviewPlan), error => error.retryableOutput === true && expected.test(error.message));
  }
  assert.deepEqual(normalizeDirectorReview(review([finding({ shotIds: [] })]), scopedPlan).issues[0].shotIds, []);
  const { project, plan } = fixture();
  assert.match(directorReviewMessages(project, plan)[0].content, /unique ASCII issue IDs.*no duplicates/);
});

test('bounded review pages require an explicit completion flag and cap concise findings without changing the legacy contract', () => {
  const policy = { paged: true, pageSize: 2 }, schema = directorReviewSchema(reviewPlan, policy);
  assert.deepEqual(schema.required, ['summary', 'issues', 'hasMore']);
  assert.equal(schema.properties.summary.maxLength, 120); assert.equal(schema.properties.issues.maxItems, 2);
  assert.equal(schema.properties.issues.items.properties.message.maxLength, 120); assert.equal(schema.properties.issues.items.properties.suggestion.maxLength, 160);
  assert.deepEqual(schema.properties.issues.items.properties.id.enum, ['issue_1', 'issue_2']);
  const page = { summary: '첫 장면과 결말을 확인했으며 추가 검토 결과가 남아 있습니다.', issues: [finding({ message: '한'.repeat(120), suggestion: '한'.repeat(160) }), finding({ shotIds: ['shot-b'] })], hasMore: true };
  validateLocalAiOutput(page, schema); const normalized = normalizeDirectorReview(page, reviewPlan, policy);
  assert.equal(normalized.hasMore, true); assert.equal(normalized.issues.length, 2); assert.deepEqual(normalized.issues.map(issue => issue.id), ['issue_1', 'issue_2']);
  assert.deepEqual(normalized.issues.map(({ id, ...issue }) => issue), page.issues.map(({ id, ...issue }) => issue));
  for (const invalid of [{ ...page, hasMore: undefined }, { ...page, hasMore: 'false' }, { ...page, summary: '한'.repeat(121) }, { ...page, issues: [...page.issues, finding()] },
    { ...page, issues: [finding({ message: '한'.repeat(121) })] }, { ...page, issues: [finding({ suggestion: '한'.repeat(161) })] }]) {
    assert.throws(() => normalizeDirectorReview(invalid, reviewPlan, policy), error => error.retryableOutput === true);
    assert.throws(() => validateLocalAiOutput(invalid, schema), { code: 'invalid-ai-output' });
  }
  assert.throws(() => validateLocalAiOutput({ ...page, issues: [finding({ id: 'localized-label' })] }, schema), { code: 'invalid-ai-output' });
  assert.equal(normalizeDirectorReview({ ...page, issues: [finding({ id: 'native localized label' })] }, reviewPlan, policy).issues[0].id, 'issue_1');
  assert.equal('hasMore' in directorReviewSchema(reviewPlan).properties, false); assert.equal(directorReviewSchema(reviewPlan).properties.issues.maxItems, 32);
  assert.deepEqual(normalizeDirectorReview(review([finding()]), reviewPlan), review([finding()]));
  assert.throws(() => normalizeDirectorReview(page, reviewPlan), /Return only the review summary and issues array/);
});

test('continuation pages carry every exact earlier finding with complete story, shot and boundary continuity', () => {
  const { project, plan } = fixture(), before = structuredClone({ project, plan }), policy = { paged: true, pageSize: 2 };
  const scopedPlan = { shots: [plan.shots[2]] }, first = normalizeDirectorReview({ summary: 'Two distinct defects; one more remains.', issues: [finding({ shotIds: ['shot-2'] }), finding({ shotIds: ['shot-2'], category: 'identity', message: 'The blue ribbon disappears.', suggestion: 'Keep the blue ribbon attached.' })], hasMore: true }, scopedPlan, policy);
  const reported = first.issues.map((issue, index) => ({ ...issue, id: 'scope3_page1_' + index })), snapshot = structuredClone(reported);
  const scope = directorReviewScope(project, plan, { start: 2, end: 3, contextTokens: 16384, outputPolicy: policy, reportedIssues: reported });
  const messages = directorReviewMessages(project, plan, undefined, scope), data = reviewInput(messages[1].content);
  assert.deepEqual(data.alreadyReportedIssues, snapshot); assert.deepEqual(scope.reportedIssues, snapshot); assert.notEqual(scope.reportedIssues, reported);
  assert.deepEqual(data.outputPolicy, policy); assert.match(messages[0].content, /all seven review categories/); assert.match(messages[0].content, /Do not repeat any finding.*alreadyReportedIssues/); assert.match(messages[0].content, /hasMore=false only after examining every requested category/);
  assert.equal(data.confirmedStory.script, project.story.script); assert.equal(data.confirmedStory.bible, project.story.bible);
  assert.deepEqual(data.confirmedStory.beats.map(beat => [beat.id, beat.cause, beat.result]), project.story.beats.map(beat => [beat.id, beat.cause, beat.result]));
  assert.deepEqual(data.shots, scopedPlan.shots); assert.equal(data.previousShot.endState, plan.shots[1].endState); assert.equal(data.nextShot.startState, plan.shots[3].startState); assert.equal(data.finalEndState, plan.shots.at(-1).endState);
  const last = normalizeDirectorReview({ summary: 'All requested categories are now checked.', issues: [finding({ shotIds: ['shot-2'], category: 'dialogue', message: 'Speech starts before the cup stops.', suggestion: 'Begin speech only after the cup stops.' })], hasMore: false }, scopedPlan, policy);
  assert.equal(last.hasMore, false); assert.equal([...first.issues, ...last.issues].length, 3); assert.deepEqual(reported, snapshot); assert.deepEqual({ project, plan }, before);
});

test('category fallback keeps the same complete input and rejects findings outside the requested category or shot range', () => {
  const { project, plan } = fixture();
  for (const category of directorReviewCategories) {
    const policy = { paged: true, pageSize: 1, categories: [category] }, scope = directorReviewScope(project, plan, { start: 1, end: 2, outputPolicy: policy });
    const schema = directorReviewSchema(scope, policy), messages = directorReviewMessages(project, plan, undefined, scope), data = reviewInput(messages[1].content);
    assert.equal(schema.properties.issues.maxItems, 1); assert.deepEqual(schema.properties.issues.items.properties.id.enum, ['issue_1']); assert.deepEqual(schema.properties.issues.items.properties.category.enum, [category]);
    assert.match(messages[0].content, new RegExp('only these requested categories: ' + category)); assert.deepEqual(data.shots, [plan.shots[1]]);
    assert.equal(data.confirmedStory.script, project.story.script); assert.equal(data.confirmedStory.bible, project.story.bible); assert.equal(data.confirmedStory.endingPrompt, project.story.endingPrompt);
    assert.equal(data.previousShot.endState, plan.shots[0].endState); assert.equal(data.nextShot.startState, plan.shots[2].startState); assert.equal(data.finalEndState, plan.shots.at(-1).endState);
    const valid = { summary: 'This category has been checked.', issues: [finding({ category, shotIds: ['shot-1'] })], hasMore: false };
    validateLocalAiOutput(valid, schema); assert.equal(normalizeDirectorReview(valid, scope, policy).hasMore, false);
    assert.throws(() => normalizeDirectorReview({ ...valid, issues: [finding({ category, shotIds: ['shot-0'] })] }, scope, policy), /unknown or out-of-scope/);
    const outside = directorReviewCategories.find(item => item !== category);
    assert.throws(() => normalizeDirectorReview({ ...valid, issues: [finding({ category: outside, shotIds: ['shot-1'] })] }, scope, policy), /\.category must be one of/);
  }
});

test('paged scopes reserve their actual bounded schema and explicitly reject overflowing continuation facts', () => {
  const { project, plan } = fixture(), scopes = directorReviewScopes(project, plan, { paged: true, pageSize: 2 });
  assert.deepEqual(scopes.flatMap(scope => scope.shots), plan.shots);
  for (const scope of scopes) {
    assert.deepEqual(scope.outputPolicy, { paged: true, pageSize: 2 }); assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget); assert.ok(scope.messageTokenBudget + scope.maxTokens < scope.contextTokens);
    const rebuilt = directorReviewScope(project, plan, scope); assert.equal(rebuilt.estimatedInputTokens, scope.estimatedInputTokens); assert.equal(rebuilt.messageTokenBudget, scope.messageTokenBudget);
  }
  const reportedIssues = [finding({ shotIds: ['shot-0'], message: '정확한 기존 검토 결과'.repeat(4000) })], before = structuredClone({ project, plan, reportedIssues });
  assert.throws(() => directorReviewScope(project, plan, { start: 0, end: 1, outputPolicy: { paged: true, pageSize: 2 }, reportedIssues }), error => error.code === 'director_review_input_too_large' && error.statusCode === 413 && /Nothing was truncated/.test(error.message));
  assert.deepEqual({ project, plan, reportedIssues }, before);
  assert.throws(() => directorReviewScope(project, plan, { start: 0, end: 1, reportedIssues: [finding()] }), /require a paged review policy|require a paged review/);
  for (const policy of [{ paged: true, pageSize: 0 }, { paged: true, pageSize: 3 }, { paged: true, categories: [] }, { paged: true, categories: ['ending', 'ending'] }, { paged: true, categories: ['invented'] }]) {
    assert.throws(() => directorReviewScope(project, plan, { start: 0, end: 1, outputPolicy: policy }), TypeError);
  }
  for (const range of [{ start: -1, end: 1 }, { start: 1, end: 1 }, { start: 0, end: 7 }, { start: 0.5, end: 1 }]) assert.throws(() => directorReviewScope(project, plan, range), TypeError);
});

test('duplicate native finding labels produce two unique targeted repair comments and a completed review', async t => {
  const temporaryRoot = path.resolve(tmpdir()), dataDir = await mkdtemp(path.join(temporaryRoot, 'awiw-review-service-'));
  const story = { title: 'A safe cup', synopsis: 'A man catches a sliding cup and sets it safely in the center.', bible: 'Keep the red shirt and the same cup throughout.',
    script: 'The man catches the sliding cup. He sets it safely in the center and rests his hands beside it.', endingPrompt: 'The cup rests safely in the center of the table.',
    characters: [{ id: 'man', name: 'Man', appearance: 'A man in a red shirt.', imagePrompt: 'A man in a red shirt, standing neutrally.', referenceIds: [] }],
    locations: [{ id: 'room', name: 'Room', description: 'A gray room with a wooden table.', imagePrompt: 'A gray room with a wooden table.', referenceIds: [] }],
    beats: [{ id: 'catch', title: 'Catch', description: 'The man catches the cup.', cause: 'The cup is sliding toward the edge.', result: 'The man holds the stopped cup.', weight: 1, characterIds: ['man'], locationId: 'room', referenceIds: [] },
      { id: 'rest', title: 'Rest', description: 'The man sets the cup in the center.', cause: 'The man holds the stopped cup.', result: 'The cup rests safely in the center of the table.', weight: 1, characterIds: ['man'], locationId: 'room', referenceIds: [] }] };
  const comments = [], findings = [{ message: 'The opening state skips the approaching cup.', suggestion: 'Show the cup approaching before the catch.' },
    { message: 'The man changes shirt color during the catch.', suggestion: 'Keep his red shirt through the action.' }];
  let reviews = 0;
  const runtime = { async status() { return { ready: true, runtime: { installed: true }, selectedModelIds: ['writer'], models: [{ id: 'writer', name: 'Writer', installed: true, context: 8192 }] }; },
    async generate(args) {
      if (args.schema.properties.replacementPremise || args.schema.properties.ending && args.schema.properties.objective || args.schema.properties.landmarks || args.schema.properties.imagePrompt && !args.schema.properties.characters) return validateLocalAiOutput(directorContinuityFixture(undefined, args), args.schema);
      if (args.schema.properties.verdict || args.schema.properties.locationRoles || args.schema.properties.causalProps || args.schema.properties.propStates || args.schema.properties.checks || args.schema.properties.progressChecks) return validateLocalAiOutput(directorContinuityFixture(null, args), args.schema);
      const data = reviewInput(args.messages.at(-1).content); let output;
      if (args.schema.properties.characters) output = narrativeOutput(story);
      else if (args.schema.properties.issues) {
        output = { summary: 'The approved state transitions have been independently checked.', issues: reviews++ ? [] : findings.map(item => finding({ ...item, id: 'issue_1', shotIds: [data.shots[0].id] })), ...(args.schema.properties.hasMore ? { hasMore: false } : {}) };
      } else {
        const beat = data.currentScene.beat;
        output = { shots: data.requestedShots.map(slot => ({ id: slot.id, title: beat.title, description: beat.description,
          prompt: `A man in a red shirt in a gray room. ${beat.cause} ${beat.description} ${beat.result}`, duration: slot.duration, connection: 'cut', beatId: beat.id,
          startState: beat.cause, action: beat.description, endState: beat.result, characterIds: ['man'], locationId: 'room', dialogue: [], sound: { ambience: 'A quiet room.', effects: 'Ceramic touches wood.', music: '' } })) };
        if (args.schema.properties.appliedCommentIds) { comments.push(structuredClone(data.comments)); output.appliedCommentIds = data.comments.map(comment => comment.id); }
      }
      return validateLocalAiOutput(directorContinuityFixture(output, args), args.schema);
    } };
  const service = await createDirectorService({ dataDir, runtime, pollMs: 0 });
  t.after(async () => {
    await service.close();
    assert.equal(path.dirname(dataDir), temporaryRoot); assert.match(path.basename(dataDir), /^awiw-review-service-/);
    await rm(dataDir, { recursive: true, force: true });
  });
  async function settled(id) {
    for (let count = 0; count < 1000; count++) { const value = await service.read(id); if (!['queued', 'running'].includes(value.ai?.status)) return value; await tick(); }
    throw Error('The fixture review did not complete.');
  }
  let project = await service.create({ idea: 'A man saves a cup and places it safely on a table.', targetSeconds: 8, language: 'English', modelId: 'writer', environmentId: 'author-env', recipeId: 'ltx23', videoSettings: { generateAudio: true } });
  await service.story(project.id, { revision: project.revision, mode: 'idea' }); project = await settled(project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error);
  project = await service.confirmStory(project.id, { revision: project.revision, storyId: project.story.id });
  project = await service.save(project.id, { revision: project.revision, story: manualStory(story, project.story.id) });
  project = await service.confirmStory(project.id, { revision: project.revision, storyId: project.story.id });
  const manualShots = project.story.beats.map((beat, index) => ({ id: 'manual_' + beat.id, title: beat.title, description: beat.description,
    prompt: `A man in a red shirt in a gray room. ${beat.cause} ${beat.description} ${beat.result}`, duration: 4, scene: index + 1,
    connection: 'cut', beatId: beat.id, startState: beat.cause, action: beat.description, endState: beat.result,
    characterIds: ['man'], locationId: 'room', dialogue: [], sound: { ambience: 'A quiet room.', effects: 'Ceramic touches wood.', music: '' } }));
  project = await service.save(project.id, { revision: project.revision, plan: { ...story, shots: manualShots,
    storyId: project.story.id, storyFingerprint: project.story.fingerprint } });
  assert.equal(project.plan.review, undefined);
  await service.review(project.id, { revision: project.revision }); project = await settled(project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.plan.review.status, 'passed'); assert.equal(project.plan.review.repairAttempts, 1);
  assert.equal(reviews, 2); assert.equal(comments.length, 1);
  assert.deepEqual(comments[0].map(comment => comment.id), ['repair_0', 'repair_1']);
  assert.deepEqual(comments[0].map(comment => comment.text), findings.map(item => item.message + ' ' + item.suggestion));
});

test('the 8k service completes a five-reference eight-shot focused review and retains all saved creative artifacts', async t => {
  const temporaryRoot = path.resolve(tmpdir()), dataDir = await mkdtemp(path.join(temporaryRoot, 'awiw-review-partitions-'));
  const { project: fixtureProject, plan: fixturePlan } = fiveReferenceFixture({ pressure: true }), calls = [];
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#cc4422' } }).png().toBuffer();
  const runtime = {
    async status() { return { ready: true, runtime: { installed: true }, selectedModelIds: ['writer'], models: [
      { id: 'writer', name: 'Writer', installed: true, context: 8192 }, { id: 'vision', name: 'Vision', installed: true, context: 8192, vision: { installed: true } }
    ] }; },
    async generate(args) {
      if (args.schema.properties.replacementPremise || args.schema.properties.ending && args.schema.properties.objective || args.schema.properties.landmarks || args.schema.properties.imagePrompt && !args.schema.properties.characters) return validateLocalAiOutput(directorContinuityFixture(undefined, args), args.schema);
      if (args.schema.properties.verdict || args.schema.properties.locationRoles || args.schema.properties.causalProps || args.schema.properties.propStates || args.schema.properties.checks || args.schema.properties.progressChecks) return validateLocalAiOutput(directorContinuityFixture(null, args), args.schema);
      if (args.schema.properties.subjects) {
        const data = JSON.parse(args.messages.at(-1).content[0].text), analysis = fixtureProject.referenceAnalysis.find(item => item.referenceId === data.referenceId);
        return validateLocalAiOutput(Object.fromEntries(['description', 'subjects', 'setting', 'style', 'uncertainties'].map(key => [key, analysis[key]])), args.schema);
      }
      if (args.schema.properties.characters) return validateLocalAiOutput(narrativeOutput(fixtureProject.story), args.schema);
      assert.ok(args.schema.properties.issues, 'This test must not submit shot generation or targeted rewrites.');
      const data = reviewInput(args.messages.at(-1).content); calls.push({ data, schema: args.schema, maxTokens: args.maxTokens });
      assert.equal(args.maxTokens, 2400); assert.ok(data.reviewFocus);
      assert.deepEqual(args.schema.properties.issues.items.properties.category.enum, data.outputPolicy.categories);
      return validateLocalAiOutput({ summary: 'The requested complete contract has been checked.', issues: [], hasMore: false }, args.schema);
    }
  };
  const service = await createDirectorService({ dataDir, runtime, pollMs: 0, readSourceImage: async (env, id) => {
    assert.equal(env, 'author-env'); assert.ok(fixtureProject.references.some(reference => reference.sourceId === id)); return { buffer: image, name: id + '.png' };
  } });
  t.after(async () => {
    await service.close(); assert.equal(path.dirname(dataDir), temporaryRoot); assert.match(path.basename(dataDir), /^awiw-review-partitions-/);
    await rm(dataDir, { recursive: true, force: true });
  });
  async function settled(id) {
    for (let count = 0; count < 1000; count++) { const value = await service.read(id); if (!['queued', 'running'].includes(value.ai?.status)) return value; await tick(); }
    throw Error('The isolated focused review did not finish.');
  }
  // This regression reviews a deliberately detailed SAVED authored film. Its
  // complete screenplay is supplied, so setup must not ask the automatic
  // narrative/world writer to recreate that separate large pressure fixture.
  let project = await service.create({ idea: fixtureProject.story.synopsis, script: fixtureProject.story.script, targetSeconds: 60, language: 'English', modelId: 'writer',
    environmentId: 'author-env', recipeId: 'minimax-h3-ref2va', videoSettings: { generateAudio: true } });
  await service.story(project.id, { revision: project.revision, mode: 'script' }); project = await settled(project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error);
  const narrativeId = project.story.id;
  project = await service.save(project.id, { revision: project.revision, references: fixtureProject.references });
  // Record the complete actual source observations through the public story
  // action. Its subsequent 8K narrative budget failure must remain honest;
  // this review-only fixture then supplies its saved manual story and plan.
  await service.story(project.id, { revision: project.revision, mode: 'script', analysisModelId: 'vision' }); project = await settled(project.id);
  assert.equal(project.ai.status, 'failed'); assert.match(project.ai.error, /complete narrative sources.*8192-token.*Nothing was truncated/);
  assert.equal(project.story.id, narrativeId); assert.equal(project.referenceAnalysis.length, 5);
  project = await service.save(project.id, { revision: project.revision, story: manualStory(fixtureProject.story, narrativeId) });
  project = await service.confirmStory(project.id, { revision: project.revision, storyId: project.story.id });
  project = await service.save(project.id, { revision: project.revision, plan: { ...fixturePlan, storyId: project.story.id, storyFingerprint: project.story.fingerprint } });
  const before = structuredClone(project), expectedScopes = directorReviewScopes(project, project.plan, { paged: true, pageSize: 2 });
  await service.review(project.id, { revision: project.revision }); project = await settled(project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.plan.review.status, 'passed'); assert.equal(project.plan.review.repairAttempts, 0);
  assert.equal(calls.length, expectedScopes.length); assert.ok(calls.length > 8);
  const kinds = new Set(calls.map(call => call.data.reviewFocus.kind)); assert.deepEqual(kinds, new Set(['story-global', 'shot-story', 'reference-grounding', 'boundary']));
  assert.deepEqual(calls.filter(call => call.data.reviewFocus.kind === 'shot-story').flatMap(call => call.data.shots), before.plan.shots);
  const global = calls.find(call => call.data.reviewFocus.kind === 'story-global').data;
  assert.equal(global.confirmedStory.script, before.story.script); assert.equal(global.confirmedStory.bible, before.story.bible); assert.equal(global.finalEndState, before.plan.shots.at(-1).endState);
  assert.deepEqual(project.story, before.story); assert.deepEqual(project.referenceAnalysis, before.referenceAnalysis);
  assert.deepEqual(project.references, before.references); assert.deepEqual(project.plan.shots, before.plan.shots);
});
