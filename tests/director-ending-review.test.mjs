import test from 'node:test';
import assert from 'node:assert/strict';
import { directorEndingReviewScope, directorEndingFactsSchema, directorEndingFactsMessages, normalizeDirectorEndingFacts,
  directorEndingPairsSchema, directorEndingPairsMessages, normalizeDirectorEndingPairs,
  directorStoryPlanCoverageBinding, directorStoryPlanCoverageSchema, directorStoryPlanCoverageInstruction,
  normalizeDirectorStoryPlanCoverage } from '../backend/director-ending-review.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

// Native23's ending and screenplay are retained below with short, stable IDs.
// These explicit mock assessments exercise contracts and preservation, not the
// actual model's semantic accuracy or the quality of any generated footage.
function fixture() {
  const project = { idea: 'Keep the physical ending; do not move the vase.', script: '원래 작성한 지시와 마지막 문장을 모두 보존하세요.',
    style: 'Warm cinematic naturalism', language: 'English', targetSeconds: 60,
    comments: [{ id: 'note_1', text: 'Never break the vase.' }], references: [{ id: 'ref_1', label: 'Man in the room', role: 'auto', description: 'Retain the depicted clothes.' }] };
  const story = {
    title: 'The Lamp', synopsis: 'A man carefully moves the lamp beside an undisturbed vase.', bible: 'One man in one decorated room. The vase starts upright on the mantel.',
    endingPrompt: 'The lamp stands upright on the mantel, its shade slightly turned, while the vase rests nearby, stable and unbroken.',
    script: 'He steps toward the table, lifts the lamp with both hands, and carries it across the room. He places it on the mantel with steady hands, avoiding contact with the vase. He adjusts the lamp\'s shade, ensuring stability.',
    characters: [{ id: 'man', name: 'The Young Man', appearance: 'Dark blue jacket and short hair.' }],
    locations: [{ id: 'room', name: 'Decorated Room', description: 'The table faces the mantel.' }],
    beats: [
      { id: 'beat_1', description: 'He steps toward the table.', cause: 'The lamp needs moving.', result: 'He stands beside the table.', characterIds: ['man'], locationId: 'room', groupId: 'world' },
      { id: 'beat_2', description: 'He lifts the whole lamp above his head.', cause: 'He will carry the lamp.', result: 'The whole lamp is above his head while its base remains on the table.', characterIds: ['man'], locationId: 'room', groupId: 'world' },
      { id: 'beat_3', description: 'He carries the lamp across the room.', cause: 'He has picked up the lamp.', result: 'He reaches the mantel with the lamp.', characterIds: ['man'], locationId: 'room', groupId: 'world' },
      { id: 'beat_4', description: 'He places the lamp on the mantel, avoiding the vase.', cause: 'The lamp needs a new place.', result: 'The lamp is on the mantel; the vase remains upright and undisturbed.', characterIds: ['man'], locationId: 'room', groupId: 'world' },
      { id: 'beat_5', description: 'He gently turns the lamp\'s shade, ensuring it is secure.', cause: 'The lamp\'s position requires final adjustments.', result: 'The lamp stands upright on the mantel, its shade slightly turned.', characterIds: ['man'], locationId: 'room', groupId: 'world' },
    ],
    continuity: { objective: 'Move the lamp to the mantel without damaging the vase.', groups: [{ id: 'world', locationId: 'room',
      layout: 'The table is across from the mantel; the upright vase rests on the mantel.', axis: 'table to mantel', cameraSide: 'near side', props: [
        { id: 'lamp', description: 'A gold lamp with a shade.', initialState: { exists: true, location: 'table', ownerId: '', visibility: 'visible' } },
        { id: 'vase', description: 'An intact upright vase.', initialState: { exists: true, location: 'mantel', ownerId: '', visibility: 'visible' } },
      ] }] },
  };
  return { project, story };
}
const lampFacts = () => ({ coverage: 'complete', correction: '', facts: [
  { subjectId: 'lamp', dimension: 'pose', quote: 'The lamp stands upright', requiredFact: 'The lamp is upright.' },
  { subjectId: 'lamp', dimension: 'place', quote: 'on the mantel', requiredFact: 'The lamp rests on the mantel.' },
  { subjectId: 'lamp', dimension: 'pose', quote: 'its shade slightly turned', requiredFact: 'The lamp shade is slightly turned.' },
  { subjectId: 'vase', dimension: 'place', quote: 'the vase rests nearby', requiredFact: 'The vase rests near the lamp.' },
  { subjectId: 'vase', dimension: 'pose', quote: 'stable and unbroken', requiredFact: 'The vase is stable.' },
  { subjectId: 'vase', dimension: 'existence', quote: 'stable and unbroken', requiredFact: 'The vase is intact.' },
] });
const compatible = (factId, changes = {}) => ({ factId, relation: 'compatible', phase: 'unstated', sourceField: '', quote: '', reachedFact: '',
  explanation: 'The complete sequence preserves this physical requirement without a contrary endpoint.', correction: '', ...changes });
const pairOutput = pairs => ({ coverage: { verdict: 'complete', quote: '', missingFact: '', correction: '' }, pairs });
function normalizedFixture() {
  const { project, story } = fixture(), scope = directorEndingReviewScope(project, story);
  const raw = lampFacts(), facts = normalizeDirectorEndingFacts(validateLocalAiOutput(raw, directorEndingFactsSchema(scope)), scope);
  return { project, story, scope, facts };
}

test('the ending scope retains all authored instructions, complete screenplay, causal beats and world facts without mutating originals', () => {
  const { project, story } = fixture(), before = structuredClone({ project, story }), scope = directorEndingReviewScope(project, story);
  assert.deepEqual(scope.sourceTexts, { ending: story.endingPrompt, screenplay: story.script, last_action: story.beats.at(-1).description, last_result: story.beats.at(-1).result });
  const data = JSON.parse(directorEndingFactsMessages(project, story, scope)[1].content);
  for (const key of ['idea', 'script', 'style', 'language', 'targetSeconds', 'comments', 'references']) assert.deepEqual(data.authority[key], project[key]);
  assert.deepEqual(data.story.beats, story.beats); assert.deepEqual(data.story.continuity, story.continuity);
  assert.ok(data.subjects.some(subject => subject.id === 'lamp' && subject.kind === 'prop'));
  assert.ok(data.story.beats[1].result.includes('above his head while its base remains on the table'));
  scope.payload.story.beats[1].result = 'changed snapshot only';
  assert.deepEqual({ project, story }, before);
});

test('complete extraction uses exact ending quotes and application-owned fact IDs for all six Native23 physical requirements', () => {
  const { scope, facts } = normalizedFixture();
  assert.equal(facts.complete, true); assert.deepEqual(facts.facts.map(fact => fact.id), ['ending_1', 'ending_2', 'ending_3', 'ending_4', 'ending_5', 'ending_6']);
  assert.deepEqual(facts.facts.map(({ id, ...fact }) => fact), lampFacts().facts);
  assert.equal(facts.correction, ''); assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
});

test('Native23 compatible omission can pass ending-only comparison while an unrelated impossible beat is preserved for its own review', () => {
  const { project, story, scope, facts } = normalizedFixture();
  const pairs = facts.facts.map(fact => compatible(fact.id));
  pairs[0] = compatible('ending_1', { phase: 'final', sourceField: 'last_result', quote: 'The lamp stands upright', reachedFact: 'The lamp is upright.', explanation: 'The final beat explicitly reaches the required upright position.' });
  pairs[1] = compatible('ending_2', { phase: 'final', sourceField: 'screenplay', quote: 'He places it on the mantel with steady hands', reachedFact: 'The lamp is placed on the mantel.', explanation: 'No later action removes the lamp from the mantel.' });
  pairs[2] = compatible('ending_3', { phase: 'final', sourceField: 'last_result', quote: 'its shade slightly turned', reachedFact: 'The shade is slightly turned.', explanation: 'The required final shade orientation is explicitly reached.' });
  for (const index of [3, 4, 5]) pairs[index] = compatible(facts.facts[index].id, { phase: 'preceding', sourceField: 'screenplay', quote: 'avoiding contact with the vase', reachedFact: 'The man avoids disturbing the vase.', explanation: 'The vase remains at its known mantel position; compatible final details need not be repeated.' });
  const result = normalizeDirectorEndingPairs(validateLocalAiOutput(pairOutput(pairs), directorEndingPairsSchema(scope, facts)), scope, facts);
  assert.equal(result.passed, true); assert.deepEqual(result.issues, []); assert.equal(result.checks.length, 1); assert.equal(result.checks[0].criterion, 'ending_agreement');
  assert.equal(result.checks[0].correction, ''); assert.equal(result.filmPassed, undefined);
  const data = JSON.parse(directorEndingPairsMessages(project, story, scope, facts)[1].content);
  assert.equal(data.story.beats[1].result, 'The whole lamp is above his head while its base remains on the table.');
  assert.equal(data.endingFacts.length, 6); assert.deepEqual(data.sources, scope.sourceTexts);
  assert.match(directorEndingPairsMessages(project, story, scope, facts)[0].content, /not literal word matching/);
});

test('Native21 paraphrases and a non-repeated standing pose are represented by semantic compatible judgments, not a literal string rule', () => {
  const { project, story } = fixture();
  story.endingPrompt = 'The man stands still with the element securely held within his pocket and the picture back in place.';
  story.script = 'The man stands before the table. He takes the element, places it safely into his inner pocket, then returns the picture to its original position.';
  story.beats = [{ id: 'last', description: 'He puts the element in his pocket and returns the picture.', result: 'The picture is back in place; the element is safely within his pocket.', characterIds: ['man'], locationId: 'room' }];
  const scope = directorEndingReviewScope(project, story);
  const facts = normalizeDirectorEndingFacts({ coverage: 'complete', correction: '', facts: [
    { subjectId: 'man', dimension: 'pose', quote: 'stands still', requiredFact: 'The man is standing still.' },
    { subjectId: 'man', dimension: 'custody', quote: 'element securely held within his pocket', requiredFact: 'The man retains the element in his pocket.' },
    { subjectId: 'whole_scene', dimension: 'place', quote: 'picture back in place', requiredFact: 'The picture is back at its original position.' },
  ] }, scope);
  const result = normalizeDirectorEndingPairs(pairOutput([
    compatible('ending_1', { phase: 'preceding', sourceField: 'screenplay', quote: 'The man stands before the table.', reachedFact: 'The man stands beside the table.', explanation: 'No later action changes his stance; not restating it is compatible.' }),
    compatible('ending_2', { phase: 'final', sourceField: 'last_result', quote: 'the element is safely within his pocket', reachedFact: 'The element ends in his pocket.', explanation: 'The different words describe the same physical custody.' }),
    compatible('ending_3', { phase: 'final', sourceField: 'screenplay', quote: 'returns the picture to its original position', reachedFact: 'The picture returns to its original position.', explanation: 'The final action reaches the required original placement.' }),
  ]), scope, facts);
  assert.equal(result.passed, true); assert.deepEqual(result.pairs[1].requiredSource, { sourceField: 'ending', quote: 'element securely held within his pocket' });
  assert.notEqual(result.pairs[1].quote, result.pairs[1].requiredSource.quote);
});

test('grounded pose, place, custody and existence contradictions remain failed even when explanations contain the word consistent', () => {
  const cases = [
    { dimension: 'pose', expected: 'The man ends standing.', actual: 'The man ends seated.', subjectId: 'man' },
    { dimension: 'place', expected: 'The man ends indoors.', actual: 'The man ends outdoors.', subjectId: 'man' },
    { dimension: 'custody', expected: 'The man holds the lamp.', actual: 'The lamp is unheld on the table.', subjectId: 'lamp' },
    { dimension: 'existence', expected: 'The vase is intact.', actual: 'The vase is broken.', subjectId: 'vase' },
  ];
  for (const item of cases) {
    const { project, story } = fixture(); story.endingPrompt = item.expected; story.script = item.actual; story.beats.at(-1).result = item.actual;
    const scope = directorEndingReviewScope(project, story), facts = normalizeDirectorEndingFacts({ coverage: 'complete', correction: '', facts: [{
      subjectId: item.subjectId, dimension: item.dimension, quote: item.expected, requiredFact: item.expected,
    }] }, scope);
    const raw = pairOutput([{ factId: 'ending_1', relation: 'incompatible-final-facts', phase: 'final', sourceField: 'last_result', quote: item.actual,
      reachedFact: item.actual, explanation: 'The lighting is consistent, but these physical final states conflict.', correction: 'Restore the required physical ending without changing unrelated events.' }]);
    const result = normalizeDirectorEndingPairs(validateLocalAiOutput(raw, directorEndingPairsSchema(scope, facts)), scope, facts);
    assert.equal(result.passed, false, item.dimension); assert.equal(result.issues[0].dimension, item.dimension);
    assert.deepEqual(result.issues[0].requiredSource, { sourceField: 'ending', quote: item.expected }); assert.equal(result.issues[0].reachedSource.quote, item.actual);
  }
});

test('unknown sources, fabricated or translated quotes, preceding alleged contradictions and duplicate or omitted fact IDs are rejected', () => {
  const { scope, facts } = normalizedFixture(), valid = pairOutput(facts.facts.map(fact => compatible(fact.id)));
  const variants = [
    raw => { raw.pairs[0].sourceField = 'ending'; },
    raw => { raw.pairs[0].factId = 'invented'; },
    raw => { raw.pairs[1].factId = raw.pairs[0].factId; },
    raw => { raw.pairs.pop(); },
    raw => { raw.pairs[0].sourceField = 'screenplay'; raw.pairs[0].quote = 'The lamp suddenly disappears.'; raw.pairs[0].reachedFact = 'The lamp disappears.'; raw.pairs[0].phase = 'final'; },
    raw => { Object.assign(raw.pairs[0], { relation: 'incompatible-final-facts', phase: 'preceding', sourceField: 'screenplay', quote: 'He steps toward the table', reachedFact: 'He stands by the table.', correction: 'Move him to the final position.' }); },
    raw => { Object.assign(raw.pairs[0], { relation: 'incompatible-final-facts', correction: 'Repeat the omitted detail.' }); },
    raw => { raw.pairs[0].correction = 'No correction needed.'; },
    raw => { raw.pairs[0].passed = true; },
    raw => { raw.pairs[0].quote = 'Unattributed invented evidence'; },
  ];
  for (const mutate of variants) {
    const raw = structuredClone(valid); mutate(raw); assert.throws(() => normalizeDirectorEndingPairs(raw, scope, facts), { code: 'director_ending_review_invalid', retryableOutput: true });
  }
  const passCorrection = structuredClone(valid); passCorrection.pairs[0].correction = 'N/A';
  // The native decoder and runtime validate the same oneOf branch contract;
  // normalization additionally enforces grounded facts and source identities.
  const branches = directorEndingPairsSchema(scope, facts).properties.pairs.items.oneOf;
  const compatibleBranch = branches.find(branch => branch.properties.relation.enum[0] === 'compatible');
  assert.throws(() => validateLocalAiOutput(passCorrection.pairs[0], compatibleBranch), { code: 'invalid-ai-output' });
  assert.throws(() => validateLocalAiOutput(passCorrection, directorEndingPairsSchema(scope, facts)), { code: 'invalid-ai-output' });
  assert.throws(() => normalizeDirectorEndingPairs(passCorrection, scope, facts), { code: 'director_ending_review_invalid' });
  const earlier = structuredClone(valid); Object.assign(earlier.pairs[0], { relation: 'incompatible-final-facts', phase: 'preceding', sourceField: 'screenplay', quote: 'He steps toward the table', reachedFact: 'He steps toward the table.', correction: 'Restore the physical final state.' });
  const contraryBranch = branches.find(branch => branch.properties.relation.enum[0] === 'incompatible-final-facts');
  assert.throws(() => validateLocalAiOutput(earlier.pairs[0], contraryBranch), { code: 'invalid-ai-output' });
  assert.throws(() => validateLocalAiOutput(earlier, directorEndingPairsSchema(scope, facts)), { code: 'invalid-ai-output' });
  assert.throws(() => normalizeDirectorEndingPairs(earlier, scope, facts), { code: 'director_ending_review_invalid' });
});

test('a genuinely unresolved physical resolution cannot pass merely because no contrary quote exists', () => {
  const { scope, facts } = normalizedFixture();
  const pairs = facts.facts.map(fact => compatible(fact.id)); pairs[0] = { factId: 'ending_1', relation: 'unresolved', phase: 'unstated', sourceField: '', quote: '', reachedFact: '',
    explanation: 'The essential lamp placement remains unfinished, so its required stability cannot be established.', correction: 'Complete the placement and show the lamp stable before the story ends.' };
  const result = normalizeDirectorEndingPairs(validateLocalAiOutput(pairOutput(pairs), directorEndingPairsSchema(scope, facts)), scope, facts);
  assert.equal(result.passed, false); assert.equal(result.issues[0].relation, 'unresolved'); assert.match(result.checks[0].correction, /Complete the placement/);
  pairs[0].correction = ''; assert.throws(() => normalizeDirectorEndingPairs(pairOutput(pairs), scope, facts), { code: 'director_ending_review_invalid' });
});

test('independent pair-stage coverage prevents an omitted broken-vase ending from passing on its compatible lamp subset', () => {
  const { project, story } = fixture();
  story.endingPrompt = 'The lamp stands upright and the vase is unbroken.';
  story.script = 'The lamp stands upright. The vase breaks and remains broken.';
  story.beats.at(-1).result = story.script;
  const scope = directorEndingReviewScope(project, story);
  // The first model falsely calls this complete. JS cannot infer noun semantics;
  // the independent pair-stage model must explicitly check the whole ending.
  const facts = normalizeDirectorEndingFacts({ coverage: 'complete', correction: '', facts: [{ subjectId: 'lamp', dimension: 'pose', quote: 'The lamp stands upright', requiredFact: 'The lamp is upright.' }] }, scope);
  const raw = pairOutput([compatible('ending_1', { phase: 'final', sourceField: 'last_result', quote: 'The lamp stands upright.', reachedFact: 'The lamp is upright.', explanation: 'The lamp endpoint is upright.' })]);
  raw.coverage = { verdict: 'needs-repair', quote: 'the vase is unbroken', missingFact: 'The required intact vase condition is missing from the extracted facts.', correction: 'Evaluate and preserve the required unbroken vase; the screenplay instead ends with it broken.' };
  const result = normalizeDirectorEndingPairs(validateLocalAiOutput(raw, directorEndingPairsSchema(scope, facts)), scope, facts);
  assert.equal(result.pairs[0].relation, 'compatible'); assert.equal(result.passed, false);
  assert.equal(result.issues.length, 1); assert.equal(result.issues[0].id, 'ending_coverage'); assert.equal(result.checks[0].passed, false);
  assert.deepEqual(result.issues[0].requiredSource, { sourceField: 'ending', quote: 'the vase is unbroken' });
  assert.match(result.checks[0].correction, /instead ends with it broken/);
  assert.match(directorEndingPairsMessages(project, story, scope, facts)[0].content, /Do not trust the extractor's complete claim/);
  for (const mutation of [
    value => { delete value.coverage; },
    value => { value.coverage.verdict = 'complete'; },
    value => { value.coverage.quote = 'An invented ending condition'; },
    value => { value.coverage.missingFact = ''; },
    value => { value.coverage.correction = ''; },
  ]) {
    const changed = structuredClone(raw); mutation(changed);
    assert.throws(() => normalizeDirectorEndingPairs(changed, scope, facts), { code: 'director_ending_review_invalid' });
  }
  const falseComplete = structuredClone(raw); falseComplete.coverage.verdict = 'complete';
  assert.throws(() => validateLocalAiOutput(falseComplete, directorEndingPairsSchema(scope, facts)), { code: 'invalid-ai-output' });
});

test('original Korean ending and endpoint quotations stay unchanged while semantic descriptions are English', () => {
  const { project, story } = fixture(); story.endingPrompt = '남자는 방 안에서 서 있다.'; story.script = '남자는 방 안에서 서 있다.'; story.beats.at(-1).result = story.script;
  const scope = directorEndingReviewScope(project, story), raw = { coverage: 'complete', correction: '', facts: [{ subjectId: 'man', dimension: 'pose', quote: '서 있다', requiredFact: 'The man remains standing.' }] };
  const facts = normalizeDirectorEndingFacts(raw, scope);
  const result = normalizeDirectorEndingPairs(pairOutput([compatible('ending_1', { phase: 'final', sourceField: 'last_result', quote: '남자는 방 안에서 서 있다.', reachedFact: 'The man stands inside the room.', explanation: 'The unchanged Korean source explicitly reaches the required standing posture.' })]), scope, facts);
  assert.equal(result.passed, true); assert.equal(result.pairs[0].requiredSource.quote, '서 있다'); assert.equal(result.pairs[0].quote, story.script);
  const translated = structuredClone(raw); translated.facts[0].quote = 'The man stands.';
  assert.throws(() => normalizeDirectorEndingFacts(translated, scope), { code: 'director_ending_review_invalid' });
});

test('extraction cannot silently approve unresolved, empty, duplicate, ungrounded or over-limit physical requirements', () => {
  const { scope } = normalizedFixture(), valid = lampFacts();
  const variants = [
    raw => { raw.coverage = 'unresolved'; raw.correction = 'Identify the complete physical ending before approval.'; },
    raw => { raw.facts = []; },
    raw => { raw.facts.push(structuredClone(raw.facts[0])); },
    raw => { raw.facts[0].subjectId = 'imaginary_actor'; },
    raw => { raw.facts[0].dimension = 'emotion'; },
    raw => { raw.facts[0].quote = 'A fabricated final outcome'; },
    raw => { raw.facts[0].requiredFact = 'Incomplete '.repeat(30); },
    raw => { raw.correction = 'No correction needed'; },
    raw => { raw.facts = Array(9).fill(raw.facts[0]); },
  ];
  for (const mutate of variants) { const raw = structuredClone(valid); mutate(raw); assert.throws(() => normalizeDirectorEndingFacts(raw, scope), { code: 'director_ending_review_invalid' }); }
  const passCorrection = structuredClone(valid); passCorrection.correction = 'N/A';
  const completeBranch = directorEndingFactsSchema(scope).oneOf.find(branch => branch.properties.coverage.enum[0] === 'complete');
  assert.throws(() => validateLocalAiOutput(passCorrection, completeBranch), { code: 'invalid-ai-output' });
  assert.throws(() => validateLocalAiOutput(passCorrection, directorEndingFactsSchema(scope)), { code: 'invalid-ai-output' });
  assert.throws(() => normalizeDirectorEndingFacts(passCorrection, scope), { code: 'director_ending_review_invalid' });
});

test('unique case-only full-phrase quotes retain immutable source bytes; ambiguous overlaps, punctuation, whitespace and translated evidence fail', () => {
  const { project, story } = fixture();
  story.endingPrompt = 'The lamp stands upright.'; story.script = 'He finishes: the lamp stands upright.'; story.beats.at(-1).result = story.script;
  const scope = directorEndingReviewScope(project, story);
  const raw = { coverage: 'complete', correction: '', facts: [{ subjectId: 'lamp', dimension: 'pose', quote: 'the lamp stands upright.', requiredFact: 'The lamp stands upright.' }] };
  const facts = normalizeDirectorEndingFacts(raw, scope);
  assert.equal(facts.facts[0].quote, 'The lamp stands upright.');
  const pairs = pairOutput([compatible('ending_1', { phase: 'final', sourceField: 'last_result', quote: 'The lamp stands upright.', reachedFact: 'The lamp is upright.', explanation: 'The final result explicitly reaches the upright pose.' })]);
  const result = normalizeDirectorEndingPairs(pairs, scope, facts);
  assert.equal(result.pairs[0].quote, 'the lamp stands upright.');
  assert.deepEqual(result.pairs[0].requiredSource, { sourceField: 'ending', quote: 'The lamp stands upright.' });
  for (const quote of ['The lamp stands upright!', 'The  lamp stands upright.', '램프가 똑바로 서 있다.']) {
    const changed = structuredClone(pairs); changed.pairs[0].quote = quote;
    assert.throws(() => normalizeDirectorEndingPairs(changed, scope, facts), { code: 'director_ending_review_invalid' });
  }
  const duplicate = structuredClone(raw); duplicate.facts.push({ ...raw.facts[0], quote: 'The lamp stands upright.' });
  assert.throws(() => normalizeDirectorEndingFacts(duplicate, scope), { code: 'director_ending_review_invalid' });
  story.endingPrompt = 'AaAa';
  const ambiguous = directorEndingReviewScope(project, story);
  const fragment = { coverage: 'complete', correction: '', facts: [{ subjectId: 'lamp', dimension: 'pose', quote: 'aAA', requiredFact: 'The lamp remains upright.' }] };
  assert.throws(() => normalizeDirectorEndingFacts(fragment, ambiguous), error => error.code === 'director_ending_review_invalid' && /different source spellings/.test(error.message));
  // An exact quote remains valid even if another source occurrence differs in
  // case; there is no ambiguity about the spelling the provider actually chose.
  fragment.facts[0].quote = 'AaA';
  assert.equal(normalizeDirectorEndingFacts(fragment, ambiguous).facts[0].quote, 'AaA');
});

test('the complete six-fact request and each response schema fit 8K while oversized original instructions fail honestly', () => {
  const { project, story, scope, facts } = normalizedFixture();
  const factsMessages = directorEndingFactsMessages(project, story, scope), pairsMessages = directorEndingPairsMessages(project, story, scope, facts);
  for (const [messages, schema] of [[factsMessages, directorEndingFactsSchema(scope)], [pairsMessages, directorEndingPairsSchema(scope, facts)]]) {
    // Conservative ASCII estimate, with full non-ASCII original-authority text
    // counted separately. These are preflight bounds, not native token counts.
    const tokens = text => Math.ceil([...text].reduce((n, c) => n + (c.codePointAt(0) < 128 ? 1 / 3 : Math.max(2, Math.ceil(Buffer.byteLength(c) / 2))), 0));
    const measured = messages.reduce((n, message) => n + tokens(message.content) + 16, 0) + tokens(JSON.stringify(schema)) + scope.maxTokens + 128 + 32 + 512;
    assert.ok(measured <= 8192, `Complete input, full schema, JSON, optional reasoning and template margin are reserved: ${measured}`);
  }
  const before = structuredClone(project); project.script = 'Original complete human requirement. '.repeat(1000);
  assert.throws(() => directorEndingReviewScope(project, story), { code: 'director_ending_review_context_too_large', statusCode: 413 });
  assert.equal(project.script.length, 37000); assert.equal(story.script, fixture().story.script); project.script = before.script;
  assert.throws(() => directorEndingPairsMessages(project, story, scope, facts, 'Full uncut correction. '.repeat(1000)), { code: 'director_ending_review_context_too_large' });
  assert.throws(() => directorEndingReviewScope(project, story, { maxTokens: 700 }), TypeError);
});

test('story-to-Plan obligation comparison handles people, animals and landscapes using the same complete-source evidence contract', () => {
  for (const [script, ending, partial, final, repair] of [
    ['Two researchers find a safe path and bring the group home.', 'The group arrives home and closes the gate.',
      'The researchers find a safe path.', 'The group waits on the path.', 'Complete the group return and closing gate in the last shot.'],
    ['A dog descends the slope, looks back, and rests near the trees.', 'The dog turns back, then wags its tail as the sunlight fades.',
      'The dog descends the slope.', 'The dog pauses near trees.', 'Perform the concluding turn, wag and fading sunlight in the closing sequence.'],
    ['Clouds gather above the empty valley and rain reaches the river.', 'Rain falls across the valley and the river rises.',
      'Clouds gather above the valley.', 'The valley remains dry.', 'Depict the requested rain and consequent river rise in the closing event.'],
  ]) {
    const authority = { humanInput: { idea: '', script: '', comments: [] }, confirmedStory: { script, endingPrompt: ending },
      plan: { shots: [{ id: 'opening', action: partial }, { id: 'closing', action: final }],
        finalPhysicalOutcome: { id: 'closing', endState: final } } };
    const binding = directorStoryPlanCoverageBinding(authority), scope = { authorityFingerprint: 'exact-mock-current-input', storyCoverageBinding: binding };
    const sourceRef = Object.keys(binding.sourceFields).find(ref => binding.sourceFields[ref].kind === 'conclusion');
    const openingRef = Object.keys(binding.planFields).find(ref => binding.planFields[ref].shotId === 'opening');
    const closingRef = Object.keys(binding.planFields).find(ref => binding.planFields[ref].shotId === 'closing');
    const raw = { checks: Object.keys(binding.sourceFields).map(ref => ({ sourceRef: ref,
      verdict: ref === sourceRef ? 'missing' : 'covered', requiredMeaning: binding.sourceFields[ref].text,
      planRefs: [ref === sourceRef ? closingRef : openingRef], explanation: ref === sourceRef
        ? 'The actual closing Plan stops before realizing the complete original concluding event.' : 'Mock comparison retains the outlined opening event.',
      repairShotIds: ref === sourceRef ? ['closing'] : [], repairDirection: ref === sourceRef ? repair : '' })),
      summary: 'The same general comparison localizes a missing story conclusion.' };
    validateLocalAiOutput(raw, directorStoryPlanCoverageSchema(binding));
    const result = normalizeDirectorStoryPlanCoverage(raw, scope);
    assert.equal(result.passed, false); assert.equal(result.issues.length, 1);
    assert.deepEqual(result.issues[0].shotIds, ['closing']); assert.equal(result.issues[0].origin, 'production_plan');
    assert.equal(result.issues[0].sourceCoverage.source.text, ending);
    assert.match(directorStoryPlanCoverageInstruction, /story is a big outline/);
    assert.match(directorStoryPlanCoverageInstruction, /omitted requested action\/change/);
    assert.equal(result.filmPassed, undefined);
  }
});

test('story Plan selectors preserve JSON-valued final states and original Unicode while source-ending contradiction and progression omission stay distinct repairs', () => {
  const authority = { humanInput: { script: '원문 지시를 보존해. {"final":"집"}', comments: [] },
    confirmedStory: { script: 'Two hikers cross the bridge and reach home.', endingPrompt: 'Both hikers remain safely at home.' },
    plan: { shots: [{ id: 'crossing', action: 'One hiker waits before the bridge.' }, { id: 'closing', action: 'The hikers depart from home.' }],
      finalPhysicalOutcome: { actors: { a: { location: 'away' }, b: { location: 'away' } } } } };
  const before = structuredClone(authority), binding = directorStoryPlanCoverageBinding(authority);
  const scope = { authorityFingerprint: 'mock-exact-input', storyCoverageBinding: binding };
  const finalRef = Object.keys(binding.planFields).find(ref => binding.planFields[ref].path === '/plan/finalPhysicalOutcome');
  const raw = { checks: Object.entries(binding.sourceFields).map(([sourceRef, source]) => ({ sourceRef,
    verdict: source.kind === 'conclusion' ? 'contradicted' : source.kind === 'progression' ? 'missing' : 'covered',
    requiredMeaning: 'Preserve the complete requested source meaning.', planRefs: [finalRef], explanation: source.kind === 'conclusion'
      ? 'The Plan sends both hikers away instead of retaining the requested reached-home ending.' : source.kind === 'progression'
        ? 'The Plan never performs the outlined bridge crossing before the closing event.' : 'Mock source direction is retained.',
    repairShotIds: source.kind === 'conclusion' ? ['closing'] : source.kind === 'progression' ? ['crossing'] : [],
    repairDirection: source.kind === 'conclusion' ? 'Keep both hikers home after arrival.' : source.kind === 'progression' ? 'Stage the bridge crossing before arrival.' : '' })),
    summary: 'Grounded coverage findings keep omission and contrary outcome separate.' };
  const result = normalizeDirectorStoryPlanCoverage(raw, scope);
  assert.deepEqual(result.issues.map(issue => issue.sourceCoverage.verdict), ['missing', 'contradicted']);
  assert.deepEqual(result.issues.map(issue => issue.shotIds), [['crossing'], ['closing']]);
  assert.equal(result.checks.find(row => row.source.kind === 'human-direction').source.text, authority.humanInput.script);
  assert.deepEqual(result.issues[1].sourceCoverage.planEvidence[0].value, authority.plan.finalPhysicalOutcome);
  assert.deepEqual(authority, before);
});

test('coverage outcome-first rows retain actual earlier-window gesture evidence and independently rejected raw findings without judging prose', () => {
  const authority = { humanInput: { idea: '', script: '', comments: [] },
    confirmedStory: { script: 'The visitor acknowledges the host and leaves calmly.', endingPrompt: 'The visitor nods before calmly leaving.' },
    plan: { shots: [{ id: 'closing', action: 'The visitor acknowledges the host and leaves calmly.', timedEventRealization: [
      { startSeconds: 0, endSeconds: 2, performed: { visitor: 'The visitor nods to the host.' } },
      { startSeconds: 2, endSeconds: 10, performed: { visitor: 'The visitor calmly leaves the room.' } },
    ], endState: 'The visitor is outside the room.' }], finalPhysicalOutcome: { id: 'closing', endState: 'The visitor is outside the room.' } } };
  const binding = directorStoryPlanCoverageBinding(authority), schema = directorStoryPlanCoverageSchema(binding);
  for (const branch of schema.properties.checks.items.oneOf) {
    assert.equal(Object.keys(branch.properties)[0], 'verdict');
    assert.equal(branch.required[0], 'verdict');
    assert.equal(branch.additionalProperties, false);
  }
  assert.match(directorStoryPlanCoverageInstruction, /choose verdict first/);
  assert.match(directorStoryPlanCoverageInstruction, /transient expression or gesture may complete in an earlier timed window without endpoint repetition/);
  const early = Object.keys(binding.planFields).find(ref => binding.planFields[ref].path.endsWith('/timedEventRealization/0/performed/visitor'));
  const final = Object.keys(binding.planFields).find(ref => binding.planFields[ref].path === '/plan/finalPhysicalOutcome');
  const raw = { checks: Object.entries(binding.sourceFields).map(([sourceRef, source]) => ({ verdict:'covered', sourceRef,
    ...(source.kind === 'conclusion' ? { finalPlanRef: final } : {}),
    requiredMeaning:source.text, planRefs:[early,final], explanation:'Explicit test-authored comparison: the earlier closing-window gesture completes before the lasting calm departure.',
    repairShotIds:[], repairDirection:'' })), summary:'Independent mock comparison; not native judgment or pixel quality.' };
  const scope = { authorityFingerprint:'mock-full-source-window-context', storyCoverageBinding:binding };
  validateLocalAiOutput(raw,schema);
  const normalized=normalizeDirectorStoryPlanCoverage(raw,scope);
  assert.equal(normalized.passed,true);
  assert.equal(normalized.checks[1].planEvidence[0].value,'The visitor nods to the host.');
  const dishonest = structuredClone(raw);
  dishonest.checks[1] = { ...dishonest.checks[1], verdict:'missing', explanation:'The required gesture is absent.',
    repairShotIds:['closing'], repairDirection:'Perform the original requested gesture.' };
  delete dishonest.checks[1].finalPlanRef;
  const before=structuredClone(dishonest);
  validateLocalAiOutput(dishonest,schema);
  const failure=normalizeDirectorStoryPlanCoverage(dishonest,scope);
  assert.equal(failure.passed,false);
  assert.equal(failure.issues[0].reason,dishonest.checks[1].explanation);
  assert.deepEqual(failure.issues[0].sourceCoverage.planEvidence.map(row=>row.ref),[early,final]);
  assert.deepEqual(dishonest,before,'Even a disputed semantic finding is never erased or promoted from positive evidence/prose by normalization.');
});

test('covered conclusions select their real closing witness separately without rewriting earlier supporting references for any source', () => {
  for (const [script, ending, action] of [
    ['A quiet event begins and resolves.','The event reaches its calm resolution.','The event resolves calmly.'],
    ['A person crosses the room and leaves.','The person pauses outside.','The person pauses outside.'],
    ['An animal follows the path and settles.','The animal rests beside the tree.','The animal rests beside the tree.'],
    ['Clouds gather and rain reaches the valley.','Rain falls over the valley.','Rain falls over the valley.'],
  ]) {
    const authority={humanInput:{idea:'',script:'',comments:[]},confirmedStory:{script,endingPrompt:ending},
      plan:{shots:[{id:'opening',action:script},{id:'closing',action}],finalPhysicalOutcome:{id:'closing',endState:action}}};
    const binding=directorStoryPlanCoverageBinding(authority),schema=directorStoryPlanCoverageSchema(binding);
    const scope={authorityFingerprint:'typed-full-source-mock',storyCoverageBinding:binding};
    const earlierRef=Object.keys(binding.planFields).find(ref=>binding.planFields[ref].shotId==='opening');
    const closingRef=Object.keys(binding.planFields).find(ref=>binding.planFields[ref].path==='/plan/finalPhysicalOutcome');
    const raw={checks:Object.entries(binding.sourceFields).map(([sourceRef,source])=>({verdict:'covered',sourceRef,
      requiredMeaning:source.text,planRefs:[earlierRef],explanation:'Explicit test-authored comparison with a separate supplied closing completion witness.',
      ...(source.kind==='conclusion'?{finalPlanRef:closingRef}:{}),repairShotIds:[],repairDirection:''})),summary:'Contract test only.'};
    const before=structuredClone(raw);validateLocalAiOutput(raw,schema);
    const result=normalizeDirectorStoryPlanCoverage(raw,scope),conclusion=result.checks.find(c=>c.source.kind==='conclusion');
    assert.equal(result.passed,true);assert.deepEqual(conclusion.planRefs,[earlierRef]);
    assert.deepEqual(conclusion.planEvidence.map(e=>e.ref),[earlierRef]);
    assert.equal(conclusion.finalPlanRef,closingRef);assert.equal(conclusion.finalPlanEvidence.shotId,'closing');
    assert.deepEqual(conclusion.finalPlanEvidence.value,authority.plan.finalPhysicalOutcome);
    assert.deepEqual(result.canonicalEnding.finalPlanEvidence,conclusion.finalPlanEvidence);assert.deepEqual(raw,before);
    for(const edit of [c=>{delete c.finalPlanRef;},c=>{c.finalPlanRef=earlierRef;},c=>{c.finalPlanRef='P_UNKNOWN';}]) {
      const bad=structuredClone(raw);edit(bad.checks.find(c=>binding.sourceFields[c.sourceRef].kind==='conclusion'));
      assert.throws(()=>validateLocalAiOutput(bad,schema),{code:'invalid-ai-output'});
      assert.throws(()=>normalizeDirectorStoryPlanCoverage(bad,scope),{code:'director_plan_story_coverage_invalid'});
    }
    const negative=structuredClone(raw),row=negative.checks.find(c=>binding.sourceFields[c.sourceRef].kind==='conclusion');
    delete row.finalPlanRef;Object.assign(row,{verdict:'missing',explanation:'The independently supplied test verdict reports an unfulfilled conclusion.',
      repairShotIds:['closing'],repairDirection:'Complete the original requested conclusion.'});
    validateLocalAiOutput(negative,schema);assert.equal(normalizeDirectorStoryPlanCoverage(negative,scope).passed,false);
  }
});
