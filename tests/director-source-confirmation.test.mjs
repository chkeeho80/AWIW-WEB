import test from 'node:test';
import assert from 'node:assert/strict';
import { directorSourceConfirmationScope, normalizeDirectorSourceConfirmation, directorSourceConfirmationDecision,
  DIRECTOR_SOURCE_CONFIRMATION_VERSION } from '../backend/director-source-confirmation.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const copy = value => structuredClone(value);
const packet = scope => unpackDirectorNarrativePlanFacts(JSON.parse(scope.messages[1].content));
const feasible = () => ({ verdict: 'feasible', reason: 'The source describes a compatible next action.',
  shotRepairDirection: 'Continue from the previously reached result, then perform the current event in its authored order.', conflicts: [] });
const uncertain = () => ({ verdict: 'uncertain', reason: 'The sources permit more than one unresolved interpretation.', shotRepairDirection: '', conflicts: [] });
const review = (kind = 'shot-checkpoint', origin = 'production_plan') => ({ passed: false, coverage: { kind, shotIds: ['shot-2'] },
  issues: [{ category: 'continuity', origin, shotIds: ['shot-2'], message: 'Candidate disagrees with the event.', repairDirection: 'WRONG CRITIC PRESCRIPTION' }],
  rawJudgment: { passed: false, issues: ['Unchanged independent critic diagnostic.'] } });
function fixture() {
  const previousEvent = { id: 'event-1', title: 'Approach', description: 'The courier walks across the yard and puts a red parcel beside the gate.',
    cause: 'The courier arrives.', result: 'The delivery feels possible.', characterIds: ['courier'], locationId: 'yard',
    dialogue: [{ characterId: 'courier', text: '여기 두겠습니다. 🙂', delivery: 'Quietly, after placing the parcel.' }] };
  const currentEvent = { id: 'event-2', title: 'Collect', description: 'The courier returns to the gate and picks up the red parcel.',
    cause: 'The parcel remains beside the gate.', result: 'The courier carries the parcel toward the door.', characterIds: ['courier'], locationId: 'yard', dialogue: [] };
  return { originalStory: { title: 'A delivery', synopsis: 'A courier delivers a parcel.', bible: 'A gray-coated courier in a quiet yard.',
    script: 'The courier arrives, pauses, retrieves a parcel and completes the delivery.', endingPrompt: 'The recipient receives the parcel.',
    characters: [{ id: 'courier', name: 'Courier', appearance: 'Gray coat with a blue scarf.', referenceIds: ['reference-person'] }],
    locations: [{ id: 'yard', name: 'Yard', description: 'The gate and house are connected by a short path.', referenceIds: [] }] },
    currentEvent, previousEvent,
    humanAuthority: { idea: '', script: '', style: 'Quiet realism', spokenLanguage: 'Korean', targetSeconds: 60,
      comments: [{ id: 'human-note', text: '원문을 바꾸지 마세요.\n반복 대사: “네.” “네.” 🙂', shotId: 'shot-2' }],
      currentAuthoredContext: { prompt: '문을 향해 돌아서기.', camera: 'Wide, fixed.',
        props: [{ id: 'parcel', initialState: { exists: true, ownerId: '', location: 'beside the gate', visibility: 'visible' } }] },
      'a/b~c': { instruction: 'Preserve this complete human field.' } },
    currentSlot: { eventId: 'event-2', shotId: 'shot-2', duration: 10, position: 2 } };
}
const conflict = (left, right) => ({ verdict: 'confirmed-source-conflict', reason: 'Two source claims cannot both hold.', shotRepairDirection: '',
  conflicts: [{ left, right, reason: 'The mutually exclusive authored results must be resolved in the editable expanded event.' }] });

test('source-only confirmation retains complete original source, eight-field previous/current events and literal human authority', () => {
  const input = fixture(), original = copy(input), scope = directorSourceConfirmationScope(input), data = packet(scope);
  assert.deepEqual(input, original);
  for (const field of ['originalStory', 'currentEvent', 'previousEvent', 'humanAuthority', 'currentSlot']) assert.deepEqual(data[field], input[field]);
  assert.equal(Object.keys(data.originalStory).length, 7); assert.equal(Object.keys(data.currentEvent).length, 8);
  assert.equal(Object.keys(data.previousEvent).length, 8);
  assert.equal(data.previousEvent.description, input.previousEvent.description, 'A thematic result must not erase the earlier actual action or prop consequence.');
  assert.equal(data.humanAuthority.comments[0].text, input.humanAuthority.comments[0].text);
  assert.ok(data.sourcePaths.includes('/humanAuthority/a~1b~0c/instruction'));
  assert.equal(scope.sourceTexts['/humanAuthority/a~1b~0c/instruction'], input.humanAuthority['a/b~c'].instruction);
  assert.equal(scope.encoding, 'plain'); assert.equal(scope.maxCalls, 1); assert.equal(scope.structuralOutputRetries, 0);
  assert.equal(scope.samplingProfile, 'grounded'); assert.equal(scope.version, DIRECTOR_SOURCE_CONFIRMATION_VERSION);
  assert.equal(scope.semanticApproval, false); assert.equal(scope.pixelApproval, false);
  assert.equal(data.taskScope.candidateEvidenceIncluded, false); assert.equal(data.taskScope.previousEventRole, 'past-authored-context');
  assert.ok(scope.messages[0].content.includes('compatible new directing detail is legitimate'));
  assert.equal(scope.inputBudget, scope.contextTokens - scope.maxTokens - scope.thoughtReserve - scope.schemaTokens - 256);
  assert.equal(scope.thoughtReserve, 544); assert.ok(scope.inputTokens <= scope.inputBudget);
});

test('first-event confirmation accepts null preceding event without inventing past evidence', () => {
  const input = fixture(); input.previousEvent = null; input.currentSlot.position = 1;
  const scope = directorSourceConfirmationScope(input), data = packet(scope);
  assert.equal(data.previousEvent, null); assert.ok(!Object.keys(scope.sourceTexts).some(path => path.startsWith('/previousEvent/')));
});

test('source-only repair keeps identity captions and explicit human persistence exact while current expression remains event context', () => {
  const input = fixture();
  input.originalStory.characters[0].appearance = 'A gray-coated courier with an initially cheerful expression.';
  input.originalStory.characters[0].imagePrompt = input.originalStory.characters[0].appearance;
  input.humanAuthority.references = [{ id: 'portrait', description: 'The courier smiles toward the camera in this portrait.' }];
  input.humanAuthority.comments.push({ id: 'persistent', text: 'Keep the courier in the same gray coat throughout; keep both feet on the ground in this shot.' });
  input.currentEvent.description = 'The courier pauses after a loud crash, the smile fading as both eyebrows rise.';
  input.currentEvent.result = 'The courier watches the gate with widened eyes and an unsmiling face.';
  const before = copy(input), scope = directorSourceConfirmationScope(input), data = packet(scope);
  for (const key of ['originalStory', 'previousEvent', 'currentEvent', 'humanAuthority']) assert.deepEqual(data[key], input[key]);
  assert.equal(scope.sourceTexts['/originalStory/characters/0/appearance'], input.originalStory.characters[0].appearance);
  assert.equal(scope.sourceTexts['/humanAuthority/references/0/description'], input.humanAuthority.references[0].description);
  const raw = feasible();
  raw.shotRepairDirection = 'Keep the same coat and grounded feet, then let the smile fade and eyebrows rise in response to the current sound.';
  const rejected = review('shot-checkpoint', 'shot_plan');
  const result = directorSourceConfirmationDecision(rejected, normalizeDirectorSourceConfirmation(raw, scope), scope);
  assert.equal(result.independentShotRepairDirection, raw.shotRepairDirection);
  assert.deepEqual(result.originalCheckpointReview, rejected);
  assert.equal(result.originalCheckpointReview.passed, false);
  assert.equal(result.semanticApproval, false); assert.equal(result.pixelApproval, false);
  assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.deepEqual(input, before);
});

test('person, animal and landscape event tasks use the same source projection without entity-specific conditions', () => {
  const cases = [
    ['A courier retrieves a parcel.', 'The courier reaches the gate.', ['courier']],
    ['An otter swims under a branch and climbs onto a bank.', 'The otter reaches the shallow water.', ['otter']],
    ['Mist moves across a valley, revealing a river.', 'Cloud shadows move over the hillside.', []],
  ];
  let system;
  for (const [description, past, characterIds] of cases) {
    const input = fixture(); input.currentEvent.description = description; input.currentEvent.characterIds = characterIds;
    input.previousEvent.description = past; input.originalStory.script = description; input.humanAuthority = { script: '', comments: [] };
    const scope = directorSourceConfirmationScope(input), data = packet(scope);
    if (system === undefined) system = scope.messages[0].content; else assert.equal(scope.messages[0].content, system);
    assert.equal(data.currentEvent.description, description); assert.equal(data.previousEvent.description, past);
    assert.deepEqual(data.currentEvent.characterIds, characterIds);
    assert.equal(normalizeDirectorSourceConfirmation(feasible(), scope).semanticApproval, false);
  }
});

test('candidate staging, first-picture and critic directions are not accepted as source records', () => {
  const input = fixture();
  for (const key of ['failedCandidate', 'firstPictureFocus', 'critic', 'automaticRepair', 'failedContract']) {
    assert.throws(() => directorSourceConfirmationScope({ ...input, [key]: { content: 'BAD PHYSICAL CANDIDATE' } }), TypeError);
  }
  const scope = directorSourceConfirmationScope(input);
  const receipt = normalizeDirectorSourceConfirmation(feasible(), scope), diagnosis = directorSourceConfirmationDecision(review(), receipt, scope);
  assert.equal(scope.messages.some(message => message.content.includes('WRONG CRITIC PRESCRIPTION')), false);
  assert.equal(diagnosis.originalCheckpointReview.issues[0].repairDirection, 'WRONG CRITIC PRESCRIPTION', 'Retain the failed critic in diagnostics, outside source evidence.');
});

test('schema enforces the three distinct outcomes using actual native one-hop output validation', () => {
  const scope = directorSourceConfirmationScope(fixture());
  const validConflict = conflict({ sourcePath: '/currentEvent/cause', exactText: 'The parcel remains beside the gate.' },
    { sourcePath: '/humanAuthority/currentAuthoredContext/props/0/initialState/location', exactText: 'beside the gate' });
  for (const value of [feasible(), uncertain(), validConflict]) assert.doesNotThrow(() => validateLocalAiOutput(value, scope.schema));
  const bad = [ { ...uncertain(), shotRepairDirection: 'Copy the failed shot.' }, { ...feasible(), conflicts: validConflict.conflicts },
    { ...validConflict, conflicts: [] }, { ...validConflict, shotRepairDirection: 'Fix this upstream.' },
    { ...feasible(), semanticApproval: true }, { ...feasible(), verdict: 'passed' } ];
  for (const value of bad) assert.throws(() => validateLocalAiOutput(value, scope.schema), error => error.code === 'invalid-ai-output');
  assert.ok(JSON.stringify(scope.schema).length <= 16384);
});

test('feasible outcome preserves the failed review and creates only independent current-shot advice', () => {
  const scope = directorSourceConfirmationScope(fixture()), initial = review(), before = copy(initial), raw = feasible();
  const normalized = normalizeDirectorSourceConfirmation(raw, scope), result = directorSourceConfirmationDecision(initial, normalized, scope);
  assert.equal(result.target, 'repair-current-shot'); assert.equal(result.upstreamRevisionAuthorized, false);
  assert.equal(result.independentShotRepairDirection, raw.shotRepairDirection);
  assert.deepEqual(result.originalCheckpointReview, before); assert.deepEqual(initial, before);
  assert.deepEqual(result.sourceConfirmation.rawJudgment, raw);
  assert.equal(result.originalCheckpointReview.passed, false); assert.equal(result.originalCheckpointReview.issues[0].origin, 'production_plan');
  assert.equal(result.semanticApproval, false); assert.equal(result.pixelApproval, false);
  result.originalCheckpointReview.issues[0].message = 'changed copy'; assert.deepEqual(initial, before);
});

test('uncertain outcome neither supplies repair advice nor authorizes source revision', () => {
  const scope = directorSourceConfirmationScope(fixture()), receipt = normalizeDirectorSourceConfirmation(uncertain(), scope);
  const result = directorSourceConfirmationDecision(review(), receipt, scope);
  assert.equal(result.target, 'unresolved-source-check'); assert.equal(result.upstreamRevisionAuthorized, false);
  assert.equal(Object.hasOwn(result, 'independentShotRepairDirection'), false);
  assert.equal(result.originalCheckpointReview.passed, false); assert.equal(result.semanticApproval, false); assert.equal(result.pixelApproval, false);
});

test('literal source conflict has two computed source spans and permits only an upstream routing decision', () => {
  const input = fixture(); input.humanAuthority.currentAuthoredContext.props[0].initialState.location = 'inside the locked house';
  const scope = directorSourceConfirmationScope(input), raw = conflict({ sourcePath: '/currentEvent/cause', exactText: 'The parcel remains beside the gate.' },
    { sourcePath: '/humanAuthority/currentAuthoredContext/props/0/initialState/location', exactText: 'inside the locked house' });
  const receipt = normalizeDirectorSourceConfirmation(raw, scope), result = directorSourceConfirmationDecision(review(), receipt, scope);
  assert.equal(result.target, 'revise-expanded-production-source'); assert.equal(result.upstreamRevisionAuthorized, true);
  assert.deepEqual(result.sourceConfirmation.rawJudgment, raw);
  for (const pair of receipt.conflicts) for (const ref of [pair.left, pair.right])
    assert.equal(scope.sourceTexts[ref.sourcePath].slice(ref.startOffset, ref.endOffset), ref.exactText);
  assert.equal(result.semanticApproval, false); assert.equal(result.pixelApproval, false);
  assert.deepEqual(packet(scope).humanAuthority, input.humanAuthority, 'A conflict receipt cannot rewrite human instructions.');
});

test('quoted Unicode source with duplicate occurrences is resolved exactly without model offset arithmetic', () => {
  const input = fixture(); input.currentEvent.description = '🙂 첫 장면. 편지는 닫혀 있다. 다음 장면. 편지는 닫혀 있다.';
  input.humanAuthority.script = '편지는 열려 있다.';
  const scope = directorSourceConfirmationScope(input), raw = conflict({ sourcePath: '/currentEvent/description', exactText: '편지는 닫혀 있다.' },
    { sourcePath: '/humanAuthority/script', exactText: '편지는 열려 있다.' });
  const receipt = normalizeDirectorSourceConfirmation(raw, scope), witness = receipt.conflicts[0].left;
  assert.equal(witness.startOffset, input.currentEvent.description.indexOf('편지는 닫혀 있다.'));
  assert.equal(witness.endOffset, witness.startOffset + '편지는 닫혀 있다.'.length);
  assert.equal(witness.occurrenceCount, 2); assert.equal(witness.occurrence, 0);
  assert.equal(raw.conflicts[0].left.startOffset, undefined);
  assert.deepEqual(receipt.rawJudgment, raw);
});

test('nonliteral, empty, unknown and identical witness claims cannot authorize upstream revision', () => {
  const scope = directorSourceConfirmationScope(fixture());
  const left = { sourcePath: '/currentEvent/cause', exactText: 'The parcel remains beside the gate.' };
  const right = { sourcePath: '/currentEvent/result', exactText: 'The courier carries the parcel toward the door.' };
  for (const value of [conflict({ ...left, exactText: 'The parcel remains inside the gate.' }, right),
    conflict({ ...left, sourcePath: '/failedCandidate/start' }, right), conflict({ ...left, exactText: '' }, right), conflict(left, left)])
    assert.throws(() => normalizeDirectorSourceConfirmation(value, scope));
  assert.throws(() => normalizeDirectorSourceConfirmation({ ...feasible(), reason: ' ' }, scope), TypeError);
  assert.throws(() => normalizeDirectorSourceConfirmation({ ...feasible(), shotRepairDirection: '\n' }, scope), TypeError);
});

test('current source binding rejects stale receipts and modified normalized outcomes', () => {
  const input = fixture(), scope = directorSourceConfirmationScope(input), receipt = normalizeDirectorSourceConfirmation(feasible(), scope);
  const changed = copy(input); changed.currentEvent.description += ' A different action.';
  const newScope = directorSourceConfirmationScope(changed);
  assert.notEqual(scope.inputFingerprint, newScope.inputFingerprint);
  assert.throws(() => directorSourceConfirmationDecision(review(), receipt, newScope), TypeError);
  assert.throws(() => directorSourceConfirmationDecision(review(), { ...receipt, shotRepairDirection: 'Edited derived prescription.' }, scope), TypeError);
  assert.throws(() => directorSourceConfirmationDecision(review(), { ...receipt, semanticApproval: true }, scope), TypeError);
  assert.throws(() => directorSourceConfirmationDecision(review(), { ...receipt, verdict: 'confirmed-source-conflict' }, scope), TypeError);
  const audit = { ...receipt, reviewer: { id: 'local-writer', thinkingTokens: 512 } };
  assert.deepEqual(directorSourceConfirmationDecision(review(), audit, scope).sourceConfirmation.reviewer, audit.reviewer);
});

test('focused and whole-plan rejected shot and upstream reviews share source-only directing without candidate approval', () => {
  const scope = directorSourceConfirmationScope(fixture()), receipt = normalizeDirectorSourceConfirmation(feasible(), scope);
  for (const kind of ['shot-checkpoint', 'shot-detail', 'whole-plan', 'story-overview', 'narrative-overview']) for (const origin of ['shot_plan', 'production_plan', 'source_story']) {
    const initial = review(kind, origin), result = directorSourceConfirmationDecision(initial, receipt, scope);
    assert.equal(result.target, 'repair-current-shot'); assert.deepEqual(result.originalCheckpointReview, initial);
    assert.equal(result.originalCheckpointReview.issues[0].origin, origin);
  }
  assert.throws(() => directorSourceConfirmationDecision(review('shot-checkpoint', 'unknown-origin'), receipt, scope), TypeError);
  assert.throws(() => directorSourceConfirmationDecision(review('unknown-scope'), receipt, scope), TypeError);
});

test('shot repair interpretation keeps the raw negative and object witness outside sources and cannot turn it into a pass', () => {
  const input = fixture(), scope = directorSourceConfirmationScope(input), rejected = review('shot-checkpoint', 'shot_plan');
  rejected.issues[0].objectEvidence = [{ sourcePath: '/currentEvent/description', exactText: 'red parcel',
    target: { id: 'parcel', description: 'One red parcel.' }, semanticApproval: false, pixelApproval: false }];
  rejected.rawJudgment.issues = copy(rejected.issues);
  const before = copy(rejected), raw = feasible(), normalized = normalizeDirectorSourceConfirmation(raw, scope);
  const result = directorSourceConfirmationDecision(rejected, normalized, scope);
  assert.equal(result.target, 'repair-current-shot');
  assert.equal(result.upstreamRevisionAuthorized, false);
  assert.equal(result.originalCheckpointReview.passed, false);
  assert.deepEqual(result.originalCheckpointReview, before);
  assert.deepEqual(result.sourceConfirmation.rawJudgment, raw);
  assert.equal(result.semanticApproval, false); assert.equal(result.pixelApproval, false);
  assert.deepEqual(packet(scope).currentEvent, input.currentEvent);
  assert.deepEqual(packet(scope).humanAuthority, input.humanAuthority);
  assert.equal(JSON.stringify(packet(scope)).includes('WRONG CRITIC PRESCRIPTION'), false);
  assert.equal(Object.hasOwn(result, 'candidatePassed'), false);
  result.originalCheckpointReview.issues[0].objectEvidence[0].exactText = 'changed copy';
  assert.deepEqual(rejected, before);
  for (const verdict of ['false-positive', 'passed', 'candidate-approved'])
    assert.throws(() => normalizeDirectorSourceConfirmation({ ...raw, verdict }, scope), { code: 'invalid-ai-output' });
});

test('uncertain or evidenced source-conflict interpretation of a shot finding remains unapproved and source-bound', () => {
  const input = fixture(), scope = directorSourceConfirmationScope(input), initial = review('shot-checkpoint', 'shot_plan');
  const unresolved = directorSourceConfirmationDecision(initial, normalizeDirectorSourceConfirmation(uncertain(), scope), scope);
  assert.equal(unresolved.target, 'unresolved-source-check');
  assert.equal(Object.hasOwn(unresolved, 'independentShotRepairDirection'), false);
  assert.equal(unresolved.originalCheckpointReview.passed, false);
  const raw = conflict({ sourcePath: '/currentEvent/cause', exactText: input.currentEvent.cause },
    { sourcePath: '/humanAuthority/currentAuthoredContext/props/0/initialState/location', exactText: 'beside the gate' });
  const result = directorSourceConfirmationDecision(initial, normalizeDirectorSourceConfirmation(raw, scope), scope);
  assert.equal(result.target, 'revise-expanded-production-source');
  assert.deepEqual(result.sourceConfirmation.rawJudgment, raw);
  assert.equal(result.originalCheckpointReview.passed, false);
  for (const witness of [result.sourceConfirmation.conflicts[0].left, result.sourceConfirmation.conflicts[0].right])
    assert.equal(scope.sourceTexts[witness.sourcePath].slice(witness.startOffset, witness.endOffset), witness.exactText);
  assert.equal(result.semanticApproval, false); assert.equal(result.pixelApproval, false);
});

test('large repeated exact human/story text fits by reversible aliases without source truncation', () => {
  const input = fixture(), literal = '🙂 바닷바람을 듣고 기다린다. 원문 대사를 바꾸지 않는다.\n'.repeat(55);
  input.originalStory.script = literal; input.humanAuthority.script = literal;
  const original = copy(input), scope = directorSourceConfirmationScope(input), data = packet(scope);
  assert.equal(scope.encoding, 'shared-facts'); assert.ok(scope.plainInputTokens > scope.inputBudget);
  assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.equal(data.originalStory.script, literal); assert.equal(data.humanAuthority.script, literal);
  assert.deepEqual(input, original); assert.equal(scope.sourceTexts['/humanAuthority/script'], literal);
});

test('nonfitting complete sources report measured context cost without changing source or model capacity', () => {
  const input = fixture(); input.humanAuthority.script = Array.from({ length: 600 }, (_, index) => `Human authority ${index}: retain its complete distinct instruction. `).join('');
  const original = copy(input);
  assert.throws(() => directorSourceConfirmationScope(input), error => {
    assert.equal(error.code, 'director_source_confirmation_context_too_large'); assert.equal(error.statusCode, 413);
    assert.equal(error.budget.contextTokens, 8192); assert.equal(error.budget.maxTokens, 1024); assert.equal(error.budget.reasoningTokens, 512);
    assert.ok(error.budget.inputTokens > error.budget.inputBudget); assert.ok(error.message.includes('Nothing was truncated.'));
    return true;
  });
  assert.deepEqual(input, original);
});

test('native schema overflow uses a lossless path registry without removing any human facts', () => {
  const input = fixture(); input.humanAuthority.notes = Array.from({ length: 300 }, (_, index) => ({ text: `Exact human authority ${index}.` }));
  const before = copy(input), scope = directorSourceConfirmationScope(input, { contextTokens: 16384 }), data = packet(scope);
  assert.ok(scope.sourcePathAliases); assert.equal(data.taskScope.sourcePathEncoding, 'app-owned-aliases');
  assert.deepEqual(data.sourcePaths, scope.sourcePathAliases);
  assert.deepEqual(data.humanAuthority, input.humanAuthority); assert.deepEqual(input, before);
  assert.equal(scope.schemaLength <= scope.schemaLengthLimit, true); assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.ok(scope.messages[0].content.includes('short app-owned aliases to exact literal source paths'));
  const alias = path => Object.keys(data.sourcePaths).find(id => data.sourcePaths[id] === path);
  const raw = conflict({ sourcePath: alias('/currentEvent/cause'), exactText: 'The parcel remains beside the gate.' },
    { sourcePath: alias('/humanAuthority/notes/299/text'), exactText: 'Exact human authority 299.' });
  assert.doesNotThrow(() => validateLocalAiOutput(raw, scope.schema));
  const receipt = normalizeDirectorSourceConfirmation(raw, scope);
  assert.equal(receipt.conflicts[0].left.sourcePath, '/currentEvent/cause');
  assert.equal(receipt.conflicts[0].right.sourcePath, '/humanAuthority/notes/299/text');
  assert.deepEqual(receipt.rawJudgment, raw, 'Native aliases remain unchanged in the raw judgment.');
  assert.equal(directorSourceConfirmationDecision(review(), receipt, scope).target, 'revise-expanded-production-source');
});

test('unknown, modified and stale path aliases cannot bypass source binding or exact quote validation', () => {
  const input = fixture(); input.humanAuthority.notes = Array.from({ length: 300 }, (_, index) => ({ text: `Exact human authority ${index}.` }));
  const scope = directorSourceConfirmationScope(input, { contextTokens: 16384 });
  const alias = path => Object.keys(scope.sourcePathAliases).find(id => scope.sourcePathAliases[id] === path);
  const raw = conflict({ sourcePath: alias('/currentEvent/cause'), exactText: 'The parcel remains beside the gate.' },
    { sourcePath: alias('/humanAuthority/notes/299/text'), exactText: 'Exact human authority 299.' });
  const unknown = copy(raw); unknown.conflicts[0].left.sourcePath = 'unknown-alias';
  assert.throws(() => normalizeDirectorSourceConfirmation(unknown, scope), error => error.code === 'invalid-ai-output');
  const nonliteral = copy(raw); nonliteral.conflicts[0].right.exactText = 'Exact human authority 998.';
  assert.throws(() => normalizeDirectorSourceConfirmation(nonliteral, scope), TypeError);
  const modified = copy(scope); modified.sourcePathAliases[raw.conflicts[0].left.sourcePath] = '/currentEvent/result';
  assert.throws(() => normalizeDirectorSourceConfirmation(raw, modified), TypeError);
  const changedInput = copy(input); changedInput.humanAuthority.notes[299].text = 'Changed exact human authority.';
  const current = directorSourceConfirmationScope(changedInput, { contextTokens: 16384 });
  const receipt = normalizeDirectorSourceConfirmation(raw, scope);
  assert.throws(() => directorSourceConfirmationDecision(review(), receipt, current), TypeError);
  assert.throws(() => normalizeDirectorSourceConfirmation(raw, current), TypeError);
});

test('native transport limits still reject complete sources that cannot fit after lossless path aliases', () => {
  const input = fixture(); input.humanAuthority.notes = Array.from({ length: 5000 }, (_, index) => ({ text: `Exact human authority ${index}.` }));
  const before = copy(input);
  assert.throws(() => directorSourceConfirmationScope(input, { contextTokens: 16384 }), error => {
    assert.equal(error.code, 'director_source_confirmation_transport_too_large');
    assert.ok(error.budget.schemaLength > error.budget.schemaLengthLimit || error.budget.inputBytes > error.budget.inputBytesLimit);
    assert.ok(error.message.includes('Nothing was truncated.'));
    return true;
  });
  assert.deepEqual(input, before);
});

test('budget options match native answer limits and include thought reserve only when requested', () => {
  const noThinking = directorSourceConfirmationScope(fixture(), { reasoningTokens: 0 });
  assert.equal(noThinking.thoughtReserve, 0); assert.equal(noThinking.reasoningTokens, 0);
  assert.equal(noThinking.inputBudget, noThinking.contextTokens - noThinking.maxTokens - noThinking.schemaTokens - 256);
  for (const options of [{ maxTokens: 127 }, { maxTokens: 4097 }, { reasoningTokens: -1 }, { reasoningTokens: 1025 }, { contextTokens: 1024 }])
    assert.throws(() => directorSourceConfirmationScope(fixture(), options), TypeError);
});

test('mismatched event identities and missing exact source fields cannot enter the confirmation task', () => {
  const input = fixture();
  assert.throws(() => directorSourceConfirmationScope({ ...input, currentSlot: { ...input.currentSlot, eventId: 'different' } }), TypeError);
  assert.throws(() => directorSourceConfirmationScope({ ...input, previousEvent: { ...input.previousEvent, id: input.currentEvent.id } }), TypeError);
  const missing = copy(input); delete missing.previousEvent.description;
  assert.throws(() => directorSourceConfirmationScope(missing), TypeError);
});
