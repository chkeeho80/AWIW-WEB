import test from 'node:test';
import assert from 'node:assert/strict';
import { directorInitialCastSchema, directorInitialCastMessages, normalizeDirectorInitialCast,
  directorInitialCastAuditSchema, directorInitialCastAuditMessages, normalizeDirectorInitialCastAudit,
  directorInitialCastAuditCurrent } from '../backend/director-initial-cast.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const actor = { id: 'actor_001', name: 'Mara', appearance: 'A person wearing a dark coat.' };
const evidence = 'The exact source establishes the selected physical starting condition before its subsequent events.';
function inputFor(openingText, laterText = 'A door opens and Mara enters the hall.', otherText = 'Mara waits in a different room.') {
  const opening = { id: 'source_opening', text: openingText, startOffset: 0, endOffset: openingText.length, locationId: 'hall' };
  const later = { id: 'source_later', text: laterText, startOffset: opening.endOffset, endOffset: opening.endOffset + laterText.length, locationId: 'hall' };
  const other = { id: 'source_other', text: otherText, startOffset: later.endOffset, endOffset: later.endOffset + otherText.length, locationId: 'other-room' };
  return { actors: [structuredClone(actor)], sourceCues: [opening, later, other],
    openingRange: { startOffset: opening.startOffset, endOffset: opening.endOffset, sourceText: openingText }, locationId: 'hall' };
}
const reply = (mode, sourceCueId) => ({ actors: { actor_001: { mode, sourceCueId, evidence } } });
const invalidInput = cause => cause.code === 'director_initial_cast_invalid_input' && cause.statusCode === 400;
const invalidOutput = cause => cause.code === 'director_initial_cast_invalid' && cause.statusCode === 422 && cause.retryableOutput === true;

for (const [title, opening, later, mode, cueId] of [
  ['motion already in progress at the opening', 'Mara is walking down the hall as the scene opens.', undefined, 'opening-present', 'source_opening'],
  ['an already-standing initial subject', 'Mara stands beside the window, staring into the rain.', undefined, 'opening-present', 'source_opening'],
  ['an actual first-shot entrance', 'An empty hall. The door opens and Mara enters.', undefined, 'opening-entry', 'source_opening'],
  ['a later static reveal of someone physically present', 'The hall is seen from the doorway.', 'The camera reveals Mara seated quietly behind the table.', 'pre-existing-static', 'source_later'],
  ['a genuine future entrance', 'The hall is empty.', 'Later, the door opens and Mara arrives in the hall.', 'later-entry', 'source_later'],
  ['an actor physically established in another set', 'The hall is empty.', undefined, 'other-set', 'source_other'],
]) test(`initial-cast grammar preserves a source-grounded interpretation for ${title}`, () => {
  const input = inputFor(opening, later), raw = reply(mode, cueId), before = structuredClone({ input, raw });
  const schema = directorInitialCastSchema(input);
  assert.equal(validateLocalAiOutput(raw, schema), raw);
  const normalized = normalizeDirectorInitialCast(raw, input);
  assert.equal(normalized.version, 1); assert.equal(normalized.semanticApproval, false);
  assert.equal(normalized.actors.actor_001.mode, mode); assert.equal(normalized.actors.actor_001.sourceCueId, cueId);
  assert.deepEqual(normalized.actors.actor_001.source, input.sourceCues.find(cue => cue.id === cueId));
  assert.deepEqual(normalized.openingRange, input.openingRange);
  assert.deepEqual(Object.keys(normalized.actors.actor_001), ['mode', 'sourceCueId', 'evidence', 'source']);
  assert.deepEqual({ input, raw }, before, 'interpretation keeps literal source and raw result unchanged');
});

test('an empty registered cast has an exact empty native record without fabricated identities or unavailable branches', () => {
  const input = inputFor('An empty lake beneath the night sky.'); input.actors = []; input.sourceCues = [];
  const schema = directorInitialCastSchema(input), raw = { actors: {} };
  assert.equal(Object.hasOwn(schema, '$defs'), false); assert.equal(validateLocalAiOutput(raw, schema), raw);
  assert.deepEqual(normalizeDirectorInitialCast(raw, input).actors, {});
  assert.deepEqual(JSON.parse(directorInitialCastMessages(input)[1].content).actors, []);
  assert.throws(() => normalizeDirectorInitialCast({ actors: { unknown: reply('opening-present', 'source_opening').actors.actor_001 } }, input), invalidOutput);
});

test('complete referenced native records bind each mode to its literal opening, later-set or other-set source range', () => {
  const input = inputFor('Mara is already standing in the hall.'), schema = directorInitialCastSchema(input);
  assert.deepEqual(schema.properties.actors.properties.actor_001, { $ref: '#/$defs/initialCast' });
  for (const branch of schema.$defs.initialCast.oneOf) {
    assert.equal(branch.type, 'object'); assert.equal(branch.additionalProperties, false);
    assert.deepEqual(branch.required, ['sourceCueId', 'mode', 'evidence']);
    assert.equal(Object.hasOwn(branch, 'oneOf'), false); assert.equal(JSON.stringify(branch).includes('$ref'), false);
  }
  for (const [mode, sourceCueId] of [['unknown', 'source_opening'], ['opening-present', 'source_later'], ['opening-entry', 'source_other'],
    ['later-entry', 'source_opening'], ['pre-existing-static', 'source_other'], ['other-set', 'source_opening'], ['opening-present', 'missing-source']])
    assert.throws(() => normalizeDirectorInitialCast(reply(mode, sourceCueId), input), invalidOutput);
  for (const raw of [{ actors: {} }, { ...reply('opening-present', 'source_opening'), approved: true },
    { actors: { ...reply('opening-present', 'source_opening').actors, extra: reply('opening-present', 'source_opening').actors.actor_001 } },
    { actors: { actor_001: { ...reply('opening-present', 'source_opening').actors.actor_001, coordinates: 'invented' } } }])
    assert.throws(() => normalizeDirectorInitialCast(raw, input), invalidOutput);
});

test('invalid IDs, offsets, source substitutions and incomplete evidence fail before a classification can become a world dependency', () => {
  const base = inputFor('Mara is already standing in the hall.');
  for (const change of [input => input.actors.push(structuredClone(input.actors[0])), input => input.sourceCues.push(structuredClone(input.sourceCues[0])),
    input => input.openingRange.endOffset++, input => input.sourceCues[0].endOffset++, input => input.sourceCues[0].startOffset = -1,
    input => input.sourceCues[0].text = 'X'.repeat(input.sourceCues[0].text.length), input => input.sourceCues = []]) {
    const input = structuredClone(base); change(input); assert.throws(() => directorInitialCastSchema(input), invalidInput);
    assert.throws(() => directorInitialCastMessages(input), invalidInput);
  }
  for (const text of ['', ' ', '한국어만으로 된 증거', 'X'.repeat(201)]) {
    const raw = reply('opening-present', 'source_opening'); raw.actors.actor_001.evidence = text;
    assert.throws(() => normalizeDirectorInitialCast(raw, base), invalidOutput);
  }
});

test('full Unicode source, human timing and repeated sentence identity remain exact in messages and normalized provenance', () => {
  const input = inputFor('민아는 이미 창가에 서 있다.\n', '민아는 이미 창가에 서 있다.\n');
  input.actors[0].name = '민아 [.*]';
  input.humanAuthority = { idea: '0–2초 창가를 보여줘.\n2–8초 이동.', script: '어휘를 번역하지 마.\n끝까지 보존.', style: '밤의 푸른빛',
    references: [{ id: '참조', description: '8초에 문을 열어.' }], comments: [{ text: '마지막 글자 Ω' }] };
  const before = structuredClone(input), messages = directorInitialCastMessages(input, { correction: 'Preserve the exact authored timing and physical meaning.' });
  const data = JSON.parse(messages[1].content);
  assert.deepEqual(data.humanAuthority, before.humanAuthority); assert.deepEqual(data.sourceCues, before.sourceCues); assert.deepEqual(data.openingRange, before.openingRange);
  assert.equal(data.actors[0].name, '민아 [.*]'); assert.match(messages[0].content, /location in the text is provenance, not proof of an entrance/);
  const raw = reply('pre-existing-static', 'source_later'), normalized = normalizeDirectorInitialCast(raw, input);
  assert.equal(normalized.actors.actor_001.source.startOffset, input.sourceCues[1].startOffset);
  assert.equal(normalized.actors.actor_001.source.text, input.sourceCues[1].text); assert.deepEqual(input, before);
});

test('eight complete cast records share a small native grammar and retain full appearance/source/human data within a representative 16K extraction budget', () => {
  const input = inputFor('Mara stands by the window. '.repeat(40), 'Mara rests behind the table. '.repeat(40), 'Mara waits in the other room. '.repeat(40));
  input.actors = Array.from({ length: 8 }, (_, index) => ({ id: `actor_${index}`, name: 'N'.repeat(180), appearance: 'A'.repeat(1800) }));
  input.humanAuthority = { idea: '', script: '', style: '', references: [{ description: '' }] };
  const schema = directorInitialCastSchema(input), one = directorInitialCastSchema({ ...input, actors: [input.actors[0]] });
  assert.ok(JSON.stringify(schema).length - JSON.stringify(one).length < 600, 'cast growth adds references rather than duplicating source-choice unions');
  const messages = directorInitialCastMessages(input), data = JSON.parse(messages[1].content);
  assert.deepEqual(data.actors, input.actors); assert.deepEqual(data.sourceCues, input.sourceCues);
  const estimate = value => { let ascii = 0, unicode = 0; for (const char of String(value)) char.codePointAt(0) < 128 ? ascii++ : unicode += Math.max(2, Math.ceil(Buffer.byteLength(char) / 2)); return Math.ceil(ascii / 3 + unicode); };
  assert.ok(messages.reduce((sum, message) => sum + estimate(message.content), 0) + estimate(JSON.stringify(schema)) + 1800 + 256 < 16384,
    'full representative input plus schema, bounded output and framing fit; arbitrarily long human/source inputs are still caller-budgeted without clipping');
});

const judgment = (verdict = 'grounded', reason = 'The selected cue directly supports this actor and physical interpretation.') => ({
  verdict, reason, correction: verdict === 'grounded' ? '' : 'Select the actual actor-owned source and derive its physical timing.',
});
const auditReply = (sourceCueId, cueVerdict = 'grounded', modeVerdict = 'grounded') => ({ actors: { actor_001: {
  sourceCueId, cueOwnership: judgment(cueVerdict), modeCompatibility: judgment(modeVerdict),
} } });
const invalidAudit = cause => cause.code === 'director_initial_cast_audit_invalid' && cause.statusCode === 422 && cause.retryableOutput === true;

test('initial-cast selection asks for the actor-owned exact cue before choosing its physical mode', () => {
  const input = inputFor('A dramatic sky is filled with stars.', 'A lone figure stands beside the lake.');
  const schema = directorInitialCastSchema(input), messages = directorInitialCastMessages(input);
  for (const branch of schema.$defs.initialCast.oneOf)
    assert.deepEqual(Object.keys(branch.properties), ['sourceCueId', 'mode', 'evidence']);
  assert.match(messages[0].content, /First select each actor sourceCueId whose exact text actually depicts that actor/);
  assert.match(messages[0].content, /Then choose its mode from that actor-owned cue/);
});

test('independent audit preserves a structurally valid but unsupported background cue as findings before world binding', () => {
  const input = inputFor('Above, a dramatic sky is filled with stars.', 'A lone figure stands at the lake, gazing at the reflection.');
  input.actors[0] = { id: 'actor_001', name: 'Unnamed observer', appearance: 'A lone person in simple clothing.' };
  const proposal = normalizeDirectorInitialCast(reply('opening-present', 'source_opening'), input);
  const raw = auditReply('source_opening', 'unsupported', 'unsupported');
  raw.actors.actor_001.cueOwnership.reason = 'The selected cue describes the sky and stars.';
  raw.actors.actor_001.modeCompatibility.reason = 'The selected cue supplies a background rather than an actor starting condition.';
  const before = structuredClone({ input, proposal, raw }), receipt = normalizeDirectorInitialCastAudit(raw, input, proposal);
  assert.equal(receipt.passed, false); assert.equal(receipt.status, 'needs_changes');
  assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
  assert.deepEqual(receipt.findings.map(finding => finding.check), ['cueOwnership', 'modeCompatibility']);
  assert.ok(receipt.findings.every(finding => finding.actorId === 'actor_001' && finding.sourceCueId === 'source_opening'
    && finding.correction && finding.citation.source === 'app-derived-selected-cue' && finding.citation.text === input.sourceCues[0].text));
  assert.equal(directorInitialCastAuditCurrent(input, proposal, receipt), true, 'A negative review is still a current preserved receipt, never an admission pass.');
  assert.equal(proposal.actors.actor_001.sourceCueId, 'source_opening', 'The audit does not rewrite the rejected proposal.');
  assert.deepEqual({ input, proposal, raw }, before);
});

test('audit checks actor ownership separately from mode compatibility and admits a grounded later static interpretation', () => {
  const input = inputFor('The hall is seen from the doorway.', 'The camera reveals Mara seated quietly behind the table.');
  const proposal = normalizeDirectorInitialCast(reply('pre-existing-static', 'source_later'), input);
  const schema = directorInitialCastAuditSchema(input, proposal), raw = auditReply('source_later');
  assert.deepEqual(schema.properties.actors.properties.actor_001.properties.cueOwnership, { $ref: '#/$defs/judgment' });
  assert.deepEqual(schema.properties.actors.properties.actor_001.properties.sourceCueId.enum, ['source_later']);
  validateLocalAiOutput(raw, schema); const receipt = normalizeDirectorInitialCastAudit(raw, input, proposal);
  assert.equal(receipt.passed, true); assert.equal(receipt.status, 'passed'); assert.deepEqual(receipt.findings, []);
  assert.equal(receipt.actors.actor_001.mode, 'pre-existing-static'); assert.equal(receipt.actors.actor_001.sourceCueId, 'source_later');
  assert.equal(receipt.pixelApproval, false); assert.equal(directorInitialCastAuditCurrent(input, proposal, receipt), true);
  const wrongModeProposal = normalizeDirectorInitialCast(reply('later-entry', 'source_later'), input), wrongMode = auditReply('source_later', 'grounded', 'unsupported');
  wrongMode.actors.actor_001.modeCompatibility.reason = 'The source depicts an already seated actor rather than a performed arrival.';
  const rejected = normalizeDirectorInitialCastAudit(wrongMode, input, wrongModeProposal);
  assert.equal(rejected.passed, false); assert.deepEqual(rejected.findings.map(finding => finding.check), ['modeCompatibility']);
  const uncertain = normalizeDirectorInitialCastAudit(auditReply('source_later', 'unresolved', 'unresolved'), input, proposal);
  assert.equal(uncertain.passed, false); assert.ok(uncertain.findings.every(finding => finding.verdict === 'unresolved'));
});

test('audit messages retain full source, exact selected cue, literal proposal and human timing without echoing them as proof', () => {
  const input = inputFor('The hall is quiet.\n', '민아는 창가에서 이미 기다리고 있다. 🌌\n');
  input.actors[0].name = '민아 [.*]'; input.humanAuthority = { idea: '0–2초 풍경만 보여줘.\n2초부터 인물을 보여줘.',
    script: '원문 대사를 번역하지 마.', references: [{ description: '이미 서 있는 인물.' }], comments: [{ text: '끝 Ω' }] };
  const proposal = normalizeDirectorInitialCast(reply('pre-existing-static', 'source_later'), input), before = structuredClone({ input, proposal });
  const messages = directorInitialCastAuditMessages(input, proposal, { correction: 'Compare the literal selected cue before the proposed rationale.' });
  const data = JSON.parse(messages[1].content);
  assert.deepEqual(data.proposal, before.proposal); assert.deepEqual(data.sourceCues, before.input.sourceCues);
  assert.deepEqual(data.humanAuthority, before.input.humanAuthority); assert.deepEqual(data.openingRange, before.input.openingRange);
  assert.deepEqual(data.reviewTargets[0].selectedCue, proposal.actors.actor_001.source);
  assert.match(messages[0].content, /selectedCue and actor identity, reading the literal cue itself before the proposal explanation/);
  assert.match(messages[0].content, /Judge both checks independently/);
  const receipt = normalizeDirectorInitialCastAudit(auditReply('source_later'), input, proposal);
  assert.equal(receipt.passed, true); assert.deepEqual({ input, proposal }, before);
  assert.throws(() => directorInitialCastAuditMessages(input, proposal, { correction: ' ' }), invalidInput);
});

test('audit citations bind the singleton selected cue without asking the model to copy or repair text', () => {
  const input = inputFor('Mara stands beside the lake 🌌.', 'The camera reveals the far shore.');
  const proposal = normalizeDirectorInitialCast(reply('opening-present', 'source_opening'), input);
  const mutations = [raw => raw.actors.actor_001.sourceCueId = '',
    raw => raw.actors.actor_001.sourceCueId = 'source_later',
    raw => raw.actors.actor_001.sourceCueId = 'unknown',
    raw => delete raw.actors.actor_001.sourceCueId,
    raw => raw.actors.actor_001.cueOwnership.sourceQuote = 'Mara is waiting near the lake.',
    raw => raw.actors.actor_001.modeCompatibility.citation = input.sourceCues[0],
    raw => raw.actors.actor_001.cueOwnership.correction = 'Choose another cue.',
    raw => raw.actors.actor_001.cueOwnership.reason = '한국어만으로 된 이유'];
  for (const change of mutations) {
    const raw = auditReply('source_opening'); change(raw);
    assert.throws(() => normalizeDirectorInitialCastAudit(raw, input, proposal), invalidAudit);
  }
  const unsupported = auditReply('source_opening', 'unsupported', 'grounded');
  unsupported.actors.actor_001.cueOwnership.correction = '';
  assert.throws(() => normalizeDirectorInitialCastAudit(unsupported, input, proposal), invalidAudit);
  const oldQuote = { actors: { actor_001: { cueOwnership: { ...judgment(), sourceQuote: input.sourceCues[0].text },
    modeCompatibility: { ...judgment(), sourceQuote: input.sourceCues[0].text } } } };
  assert.throws(() => normalizeDirectorInitialCastAudit(oldQuote, input, proposal), invalidAudit, 'Historical copied-quote output is never accepted through compatibility coercion.');
});

test('ninety-character and longer Unicode cues remain complete app-derived citations while raw audit judgments stay untouched', () => {
  const ninety = 'A small animal sits on a wooden platform, wearing a striped hat and a brown jacket.'.padEnd(90, ' ');
  assert.equal(ninety.length, 90);
  for (const source of [ninety, '민아는 이미 창가에 앉아 있다. 🌌 "café"\r\n'.repeat(5) + '끝 Ω']) {
    const input = inputFor(source), proposal = normalizeDirectorInitialCast(reply('opening-present', 'source_opening'), input);
    const raw = auditReply('source_opening'), before = structuredClone({ input, proposal, raw });
    const schema = directorInitialCastAuditSchema(input, proposal), receipt = normalizeDirectorInitialCastAudit(raw, input, proposal);
    assert.equal(receipt.version, 2); assert.equal(receipt.passed, true);
    for (const check of ['cueOwnership', 'modeCompatibility']) {
      assert.deepEqual(receipt.actors.actor_001[check].citation,
        { source: 'app-derived-selected-cue', ...input.sourceCues[0] });
      assert.equal(Object.hasOwn(raw.actors.actor_001[check], 'sourceQuote'), false);
      assert.equal(Object.hasOwn(schema.$defs.judgment.oneOf[0].properties, 'sourceQuote'), false);
    }
    assert.deepEqual({ input, proposal, raw }, before, 'Normalization does not repair or rewrite AI output, source text or human provenance.');
    assert.equal(directorInitialCastAuditCurrent(input, proposal, receipt), true);
    assert.match(directorInitialCastAuditMessages(input, proposal)[0].content, /application binds the complete unchanged selected cue text and offsets/);
  }
});

test('identical repeated cue text does not permit a different source occurrence or another actor citation', () => {
  const repeated = 'Mara is seated beside the window. 🌌\n';
  const input = inputFor(repeated, repeated); input.actors.push({ id: 'actor_002', name: 'A different person', appearance: 'A dark coat.' });
  const proposal = normalizeDirectorInitialCast({ actors: { actor_001: reply('opening-present', 'source_opening').actors.actor_001,
    actor_002: reply('pre-existing-static', 'source_later').actors.actor_001 } }, input);
  const raw = { actors: { actor_001: auditReply('source_opening').actors.actor_001,
    actor_002: auditReply('source_later').actors.actor_001 } };
  const receipt = normalizeDirectorInitialCastAudit(raw, input, proposal);
  assert.notEqual(receipt.actors.actor_001.cueOwnership.citation.startOffset, receipt.actors.actor_002.cueOwnership.citation.startOffset);
  assert.equal(receipt.actors.actor_001.cueOwnership.citation.text, receipt.actors.actor_002.cueOwnership.citation.text);
  const changed = structuredClone(raw); changed.actors.actor_001.sourceCueId = 'source_later';
  assert.throws(() => normalizeDirectorInitialCastAudit(changed, input, proposal), invalidAudit);
  const swapped = structuredClone(receipt); swapped.actors.actor_001.cueOwnership.citation = structuredClone(receipt.actors.actor_002.cueOwnership.citation);
  assert.equal(directorInitialCastAuditCurrent(input, proposal, swapped), false);
});

test('audit currentness binds complete source, identity, proposal, app-derived exact citation and human provenance', () => {
  const input = inputFor('Mara is already standing beside the window.'); input.humanAuthority = { comments: [{ text: 'Keep the opening view.' }] };
  const proposal = normalizeDirectorInitialCast(reply('opening-present', 'source_opening'), input), receipt = normalizeDirectorInitialCastAudit(auditReply('source_opening'), input, proposal);
  for (const mutate of [value => value.humanAuthority.comments.push({ text: 'Frame the actor later.' }),
    value => value.actors[0].appearance += ' A different coat.', value => value.sourceCues[1].text = 'X'.repeat(value.sourceCues[1].text.length)]) {
    const changed = structuredClone(input); mutate(changed); assert.equal(directorInitialCastAuditCurrent(changed, proposal, receipt), false);
  }
  for (const mutate of [value => value.actors.actor_001.evidence = 'A different source interpretation.',
    value => value.actors.actor_001.source.text += ' ', value => value.semanticApproval = true]) {
    const changed = structuredClone(proposal); mutate(changed); assert.equal(directorInitialCastAuditCurrent(input, changed, receipt), false);
  }
  for (const mutate of [value => value.inputFingerprint = '0'.repeat(64), value => value.auditDigest = '0'.repeat(64),
    value => value.actors.actor_001.sourceCueId = 'source_later', value => value.actors.actor_001.cueOwnership.citation.text = 'Changed words.',
    value => value.actors.actor_001.cueOwnership.citation.startOffset++, value => value.actors.actor_001.modeCompatibility.citation.source = 'ai-copied-quote',
    value => value.version = 1,
    value => value.pixelApproval = true, value => value.findings.push({ actorId: 'actor_001' }), value => value.injected = true]) {
    const changed = structuredClone(receipt); mutate(changed); assert.equal(directorInitialCastAuditCurrent(input, proposal, changed), false);
  }
  const staleProposal = structuredClone(proposal); staleProposal.actors.actor_001.sourceCueId = 'source_later';
  assert.throws(() => directorInitialCastAuditSchema(input, staleProposal), invalidInput);
  assert.throws(() => directorInitialCastAuditMessages(input, staleProposal), invalidInput);
  assert.throws(() => normalizeDirectorInitialCastAudit({ actors: {} }, input, staleProposal), invalidInput);
});

test('an empty cast audit has an exact empty result without inference or fabricated judgments', () => {
  const input = inputFor('An empty lake under the night sky.'); input.actors = []; input.sourceCues = [];
  const proposal = normalizeDirectorInitialCast({ actors: {} }, input), schema = directorInitialCastAuditSchema(input, proposal);
  assert.equal(Object.hasOwn(schema, '$defs'), false);
  const result = normalizeDirectorInitialCastAudit({ actors: {} }, input, proposal);
  assert.equal(result.passed, true); assert.deepEqual(result.actors, {}); assert.deepEqual(result.findings, []);
  assert.equal(result.pixelApproval, false); assert.equal(directorInitialCastAuditCurrent(input, proposal, result), true);
  const data = JSON.parse(directorInitialCastAuditMessages(input, proposal)[1].content); assert.deepEqual(data.reviewTargets, []);
});

test('focused one and two actor audit requests keep full Unicode source and fixed citation IDs within an honest 8K reserve', () => {
  for (const count of [1, 2]) {
    const input = inputFor('민아는 창가에 이미 서 있다. '.repeat(6));
    input.actors = Array.from({ length: count }, (_, index) => ({ id: 'actor_' + index, name: '민아 [.*]', appearance: 'A person in a dark coat.' }));
    input.humanAuthority = { script: '0–2초 풍경, 이후 인물을 보여줘. 원문 끝 Ω', comments: [] };
    const proposal = normalizeDirectorInitialCast({ actors: Object.fromEntries(input.actors.map(actor => [actor.id,
      { sourceCueId: 'source_opening', mode: 'opening-present', evidence }])) }, input);
    const schema = directorInitialCastAuditSchema(input, proposal), messages = directorInitialCastAuditMessages(input, proposal);
    const raw = { actors: Object.fromEntries(input.actors.map(actor => [actor.id,
      { sourceCueId: 'source_opening', ...Object.fromEntries(['cueOwnership', 'modeCompatibility'].map(check => [check, {
        verdict: 'unsupported', reason: 'The selected source supports this focused judgment.'.padEnd(100, 'a'),
        correction: 'Select a source-owned physical interpretation from the complete unchanged text.'.padEnd(100, 'a'),
      }])) }])) };
    validateLocalAiOutput(raw, schema); const estimate = value => { let ascii = 0, unicode = 0; for (const char of String(value))
      char.codePointAt(0) < 128 ? ascii++ : unicode += Math.max(2, Math.ceil(Buffer.byteLength(char) / 2)); return Math.ceil(ascii / 3 + unicode); };
    const reserve = 384 + count * 450, outputTokens = estimate(JSON.stringify(raw));
    assert.ok(outputTokens <= reserve, `Complete bounded ${count}-actor output uses ${outputTokens}/${reserve} tokens.`);
    const total = messages.reduce((sum, message) => sum + estimate(message.content) + 16, 0) + estimate(JSON.stringify(schema)) + reserve + 512;
    assert.ok(total < 8192, `Complete literal input/schema/output/framing uses ${total}/8192 estimated tokens.`);
    const data = JSON.parse(messages[1].content); assert.deepEqual(data.sourceCues, input.sourceCues);
    assert.deepEqual(data.proposal, proposal); assert.deepEqual(data.humanAuthority, input.humanAuthority);
  }
});
