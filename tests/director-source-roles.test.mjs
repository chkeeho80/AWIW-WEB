import test from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTOR_SOURCE_ROLE_MAX_PARTS, DIRECTOR_SOURCE_ROLE_MAX_ANCHOR_LENGTH, DIRECTOR_SOURCE_ROLES,
  directorSourceRolesSchema, directorSourceRolesMessages, directorSourceRolesSourceDigest,
  normalizeDirectorSourceRoles, normalizeDirectorSourceRolesBatch, directorSourceRolesCurrent } from '../backend/director-source-roles.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorSourceRoleCueReply } from './helpers/director-source-roles-fixture.mjs';

const evidence = 'The exact source describes this role without adding a new action or changing its words.';
const invalidInput = cause => cause.code === 'director_source_roles_invalid_input' && cause.statusCode === 400;
const invalidOutput = cause => cause.code === 'director_source_roles_invalid' && cause.statusCode === 422 && cause.retryableOutput === true;
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
function inputFor(texts) {
  let cursor = 0;
  const sourceCues = texts.map((text, index) => { const cue = { index, startOffset: cursor, endOffset: cursor + text.length, text };
    cursor = cue.endOffset; return cue; });
  return { sourceAction: texts.join(''), sourceCues, sourceSequence: sourceCues.map(cue => ({ kind: 'cue', index: cue.index })),
    sourcePassage: texts.join(''), humanAuthority: { idea: '', script: '', style: '', references: [], comments: [] } };
}
const wholeReply = (input, roles) => ({ cues: Object.fromEntries(input.sourceCues.map(cue => [String(cue.index), { role: roles[cue.index], evidence }])) });
const part = (startOffset, endOffset, role) => ({ startOffset, endOffset, role, evidence });
const cueReply = (input, index, parts) => directorSourceRoleCueReply(input.sourceAction, input.sourceCues[index], parts);
const mixed = followingParts => ({ firstPart: { role: 'established-condition', evidence }, followingParts });
const next = (startAnchor, role = 'performed-event') => ({ startAnchor, role, evidence });

test('static spatial background keeps exact established conditions with no fabricated temporal change or model offsets', () => {
  const input = freeze(inputFor(['EXT. LAKE - NIGHT\n\n', 'The lake reflects a starry blue sky. ', 'Below the horizon, the sky blends into a golden band.']));
  const raw = freeze(wholeReply(input, Array(3).fill('established-condition'))), before = structuredClone({ input, raw });
  const normalized = normalizeDirectorSourceRoles(raw, input);
  assert.equal(normalized.semanticApproval, false); assert.equal(normalized.version, 1);
  assert.deepEqual(normalized.cues.map(cue => cue.parts[0].role), Array(3).fill('established-condition'));
  assert.deepEqual(normalized.cues.map(({ parts, ...cue }) => cue), input.sourceCues);
  assert.equal(normalized.cues.flatMap(cue => cue.parts).map(part => part.text).join(''), input.sourceAction);
  assert.deepEqual({ input, raw }, before); assert.deepEqual(normalized.source, input);
  assert.equal(directorSourceRolesCurrent(input, normalized), true);
  assert.deepEqual(Object.keys(raw.cues[0]), ['role', 'evidence']);
});

test('present ongoing motion and a subsequent performed gesture keep different source-selected roles', () => {
  const input = inputFor(['Mara is already walking beside the river. ', 'She stops and opens the gate.']);
  const normalized = normalizeDirectorSourceRoles(wholeReply(input, ['established-condition', 'performed-event']), input);
  assert.equal(normalized.cues[0].parts[0].role, 'established-condition');
  assert.equal(normalized.cues[1].parts[0].role, 'performed-event');
  assert.match(directorSourceRolesMessages(input)[0].content, /Motion already in progress can be an established continuing condition/);
  assert.equal(Object.hasOwn(normalized.cues[0].parts[0], 'window'), false);
});

test('mixed condition and entrance use an exact textual split while the app retains both complete parts', () => {
  const condition = 'The room is empty; ', action = 'the door opens and Mara enters.';
  const input = inputFor([condition + action]), raw = { cues: { 0: mixed([next('the door opens')]) } };
  const normalized = normalizeDirectorSourceRoles(raw, input);
  assert.deepEqual(normalized.cues[0].parts, [
    { ...part(0, condition.length, 'established-condition'), text: condition },
    { ...part(condition.length, input.sourceAction.length, 'performed-event'), text: action },
  ]);
  assert.equal(normalized.cues[0].parts.map(part => part.text).join(''), input.sourceAction);
  assert.equal(directorSourceRolesCurrent(input, normalized), true);
  assert.equal(Object.hasOwn(normalized.cues[0].parts[1], 'startAnchor'), false, 'transport anchor is not persisted source authority');
});

test('explicit lighting change remains an event and camera/opening/closing presentation preserve all source words', () => {
  const input = inputFor(['Fade in from black. ', 'The lantern glows red. ', 'Then its light brightens from red to white. ',
    'The camera reveals the doorway. ', 'Hold on the closed door, then fade to black.']);
  const roles = ['opening-cue', 'established-condition', 'performed-event', 'camera-direction', 'closing-cue'];
  const normalized = normalizeDirectorSourceRoles(wholeReply(input, roles), input);
  assert.deepEqual(normalized.cues.map(cue => cue.parts[0].role), roles);
  assert.deepEqual(normalized.source.sourceSequence, input.sourceSequence);
  assert.deepEqual(Object.keys(normalized.cues[2].parts[0]), ['startOffset', 'endOffset', 'role', 'evidence', 'text']);
  assert.equal(normalized.cues[2].parts[0].text, input.sourceCues[2].text);
});

test('Unicode, leading/trailing whitespace, repeated passages in different cues and full human timing stay exact', () => {
  const first = '\n밤의 호수 🌌  ', second = '빛은 그대로다.\r\n';
  const input = inputFor([first + second, first + second]);
  input.humanAuthority = { idea: '0–2초 고정.\n2–8초 이동.', script: '대사를 번역하지 마. 마지막 Ω', style: '짙은 밤',
    references: [{ id: '참조[.*]', description: '빛은 8초에만 변해.' }], comments: [{ text: '여백도 보존.' }] };
  input.sourceRange = { startOffset: 230, endOffset: 230 + input.sourceAction.length, sourceText: input.sourceAction };
  const before = structuredClone(input), raw = freeze({ cues: Object.fromEntries(input.sourceCues.map(cue => [cue.index,
    mixed([next(second, 'established-condition')])])) });
  const normalized = normalizeDirectorSourceRoles(raw, freeze(input));
  assert.equal(normalized.cues.flatMap(cue => cue.parts).map(part => part.text).join(''), before.sourceAction);
  assert.equal(normalized.cues[1].parts[0].startOffset, before.sourceCues[1].startOffset);
  const data = JSON.parse(directorSourceRolesMessages(input, { correction: 'Keep complete source and authored timing.' })[1].content);
  for (const key of ['sourceAction', 'sourceCues', 'sourceSequence', 'sourceRange', 'humanAuthority']) assert.deepEqual(data[key], before[key]);
  assert.deepEqual(input, before); assert.equal(directorSourceRolesCurrent(input, normalized), true);
  for (const startAnchor of ['\udf0c', '\ud83c'])
    assert.throws(() => normalizeDirectorSourceRoles({ cues: { 0: mixed([next(startAnchor)]), 1: raw.cues[1] } }, input), invalidOutput);
});

test('repeated anchors are ambiguous even when a later match would be in order, and a longer exact anchor resolves them', () => {
  const input = inputFor(['A waits. The light remains red. Then A moves. The light turns blue.  \n']);
  const ambiguous = freeze({ cues: { 0: mixed([next('The light')]) } }), before = structuredClone(ambiguous);
  assert.throws(() => normalizeDirectorSourceRoles(ambiguous, input), cause => invalidOutput(cause)
    && /more than once/.test(cause.message) && /longer exact phrase/.test(cause.message));
  assert.deepEqual(ambiguous, before);
  const normalized = normalizeDirectorSourceRoles({ cues: { 0: mixed([next('The light turns blue.')]) } }, input);
  const split = input.sourceAction.indexOf('The light turns blue.');
  assert.deepEqual(normalized.cues[0].parts.map(value => [value.startOffset, value.endOffset]), [[0, split], [split, input.sourceAction.length]]);
  assert.equal(normalized.cues[0].parts[1].text, 'The light turns blue.  \n');
  assert.equal(directorSourceRolesCurrent(input, normalized), true);
});

test('missing, foreign, empty, rewritten and out-of-order anchor transport fails without offset fallback or source repair', () => {
  const input = inputFor(['A quiet room. ', 'Mara enters; the door closes; the room becomes quiet.']);
  const valid = wholeReply(input, ['established-condition', 'performed-event']);
  const mutations = [raw => delete raw.cues[1], raw => raw.cues.extra = structuredClone(raw.cues[0]),
    raw => raw.cues[0].role = 'unknown', raw => raw.cues[0].startOffset = 0, raw => raw.cues[0].text = 'Replacement',
    raw => raw.cues[1] = mixed([]), raw => raw.cues[1] = mixed([next('')]),
    raw => raw.cues[1] = mixed([next('A quiet room')]), raw => raw.cues[1] = mixed([next('Mara enters')]),
    raw => raw.cues[1] = mixed([next('the room becomes'), next('the door closes')]),
    raw => raw.cues[1] = mixed([next('the door closes'), next('the door closes')]),
    raw => raw.cues[1] = mixed([next('the Door closes')]), raw => raw.cues[1] = mixed([next('  the door closes')]),
    raw => raw.cues[1] = { parts: [part(13, input.sourceAction.length, 'performed-event')] },
    raw => raw.approved = true, raw => raw.cues[0].evidence = ' ', raw => raw.cues[0].evidence = '한국어 증거만'];
  for (const change of mutations) { const raw = structuredClone(valid); change(raw);
    assert.throws(() => normalizeDirectorSourceRoles(raw, input), invalidOutput); }
});

test('stale source tables and invalid sequences fail before inference; currentness binds full source and human provenance', () => {
  const input = inputFor(['The room is blue. ', 'The door opens.']), raw = wholeReply(input, ['established-condition', 'performed-event']);
  const normalized = normalizeDirectorSourceRoles(raw, input);
  const invalidInputs = [data => data.sourceCues[0].text = 'X'.repeat(data.sourceCues[0].text.length),
    data => data.sourceCues[1].startOffset--, data => data.sourceCues[0].index = 2, data => data.sourceCues.pop(),
    data => data.sourceSequence.reverse(), data => data.sourceSequence.push({ kind: 'cue', index: 0 }),
    data => data.sourceSequence.push({ kind: 'dialogue', index: 2 }), data => data.sourceSequence.pop()];
  for (const change of invalidInputs) {
    const changed = structuredClone(input); change(changed);
    assert.throws(() => directorSourceRolesSchema(changed), invalidInput);
    assert.throws(() => directorSourceRolesMessages(changed), invalidInput);
    assert.equal(directorSourceRolesCurrent(changed, normalized), false);
  }
  const changedHuman = structuredClone(input); changedHuman.humanAuthority.comments.push({ text: 'Keep blue light until the final frame.' });
  assert.notEqual(directorSourceRolesSourceDigest(changedHuman), normalized.sourceDigest);
  assert.equal(directorSourceRolesCurrent(changedHuman, normalized), false);
  assert.equal(directorSourceRolesCurrent(inputFor(['The room is red. ', 'The door opens.']), normalized), false);
  for (const sourceRange of [{ startOffset: -1, endOffset: 3, sourceText: 'text' },
    { startOffset: 0, endOffset: input.sourceAction.length + 1, sourceText: input.sourceAction },
    { startOffset: 0, endOffset: input.sourceAction.length, sourceText: 'X'.repeat(input.sourceAction.length) }])
    assert.throws(() => directorSourceRolesSchema({ ...input, sourceRange }), invalidInput);
  for (const mutate of [roles => roles.sourceDigest = '0'.repeat(64), roles => roles.cues[0].parts[0].text += ' ',
    roles => roles.source.sourcePassage += ' ', roles => roles.semanticApproval = true, roles => roles.cues.pop(),
    roles => roles.cues[0].parts[0].role = 'unknown', roles => roles.injected = true,
    roles => roles.cues[0].parts[0].startOffset++, roles => roles.cues[0].parts[0].endOffset--,
    roles => roles.cues[0].parts[0].startAnchor = 'The room', roles => roles.cues.reverse()]) {
    const changed = structuredClone(normalized); mutate(changed); assert.equal(directorSourceRolesCurrent(input, changed), false);
  }
  assert.equal(directorSourceRolesCurrent({ ...input, physicalPosition: 'Later unrelated staging' }, normalized), true);
});

test('dialogue-only source preserves exact speech/interleaving without a fabricated visual cue', () => {
  const input = { sourceAction: '', sourceCues: [], sourceSequence: [{ kind: 'dialogue', index: 0 }],
    sourcePassage: 'NARRATOR\n안녕, 밤의 호수.\n', dialogue: [{ characterId: '', text: '안녕, 밤의 호수.', delivery: 'quiet' }],
    humanAuthority: { script: '대사를 그대로 사용해.' } }, raw = { cues: {} };
  const schema = directorSourceRolesSchema(input);
  assert.equal(Object.hasOwn(schema, '$defs'), false); assert.equal(validateLocalAiOutput(raw, schema), raw);
  const normalized = normalizeDirectorSourceRoles(raw, input);
  assert.deepEqual(normalized.cues, []); assert.deepEqual(normalized.source, input);
  assert.equal(directorSourceRolesCurrent(input, normalized), true);
  assert.throws(() => normalizeDirectorSourceRoles({ cues: { 0: { role: 'performed-event', evidence } } }, input), invalidOutput);
  const missingOrder = structuredClone(input); delete missingOrder.sourceSequence;
  assert.throws(() => directorSourceRolesMessages(missingOrder), invalidInput);
});

test('native schema has offset-free uniform and mixed choices with only primitive one-hop definitions', () => {
  const input = inputFor(['One static view. ', 'Then a door opens.']), schema = directorSourceRolesSchema(input);
  assert.deepEqual(schema.properties.cues.required, ['0', '1']);
  assert.equal(DIRECTOR_SOURCE_ROLE_MAX_PARTS, 6); assert.equal(DIRECTOR_SOURCE_ROLE_MAX_ANCHOR_LENGTH, 100);
  assert.deepEqual(Object.keys(schema.$defs), ['sourceRole', 'roleEvidence']);
  assert.deepEqual(schema.$defs.sourceRole.enum, DIRECTOR_SOURCE_ROLES);
  assert.equal(JSON.stringify(schema.$defs).includes('$ref'), false);
  assert.doesNotMatch(JSON.stringify(schema), /startOffset|endOffset|middleParts|lastPart/);
  for (const cue of input.sourceCues) {
    const choice = schema.properties.cues.properties[cue.index], [uniform, split] = choice.oneOf;
    assert.deepEqual(Object.keys(choice), ['oneOf']);
    assert.deepEqual(uniform.required, ['role', 'evidence']); assert.equal(uniform.additionalProperties, false);
    assert.deepEqual(split.required, ['firstPart', 'followingParts']); assert.equal(split.additionalProperties, false);
    assert.equal(split.properties.followingParts.minItems, 1); assert.equal(split.properties.followingParts.maxItems, 5);
    assert.deepEqual(split.properties.followingParts.items.required, ['startAnchor', 'role', 'evidence']);
    for (const definition of [uniform, split.properties.firstPart, split.properties.followingParts.items]) {
      assert.equal(definition.additionalProperties, false);
      assert.deepEqual(definition.properties.role, { $ref: '#/$defs/sourceRole' });
      assert.deepEqual(definition.properties.evidence, { $ref: '#/$defs/roleEvidence' });
    }
  }
  const system = directorSourceRolesMessages(input)[0].content;
  assert.match(system, /Do not calculate or return any numeric source offsets/);
  assert.match(system, /Anchors identify split positions, not replacement or shortened source/);
});

test('two, three and six source parts normalize to machine-owned contiguous offsets without losing any character', () => {
  const input = inputFor(['ABCDEFGHIJKL']);
  for (const count of [2, 3, 6]) {
    const parts = Array.from({ length: count }, (_, index) => part(index * 12 / count, (index + 1) * 12 / count,
      DIRECTOR_SOURCE_ROLES[index % DIRECTOR_SOURCE_ROLES.length]));
    const raw = { cues: { 0: cueReply(input, 0, parts) } }, normalized = normalizeDirectorSourceRoles(raw, input);
    assert.equal(validateLocalAiOutput(raw, directorSourceRolesSchema(input)), raw);
    assert.deepEqual(normalized.cues[0].parts.map(({ text, ...value }) => value), parts);
    assert.equal(normalized.cues[0].parts.map(part => part.text).join(''), input.sourceAction);
    assert.equal(directorSourceRolesCurrent(input, normalized), true);
  }
  const raw = { cues: { 0: mixed(['B', 'C', 'D', 'E', 'F', 'G'].map(anchor => next(anchor))) } };
  assert.throws(() => normalizeDirectorSourceRoles(raw, input), invalidOutput);
});

test('one-character and supplementary-character cues have no false interior boundaries', () => {
  const input = inputFor(['X', '🌌', 'AB']), schema = directorSourceRolesSchema(input);
  assert.equal(schema.properties.cues.properties[0].oneOf, undefined);
  assert.equal(schema.properties.cues.properties[1].oneOf, undefined);
  assert.equal(schema.properties.cues.properties[2].oneOf[1].properties.followingParts.maxItems, 1);
  const raw = wholeReply(input, Array(3).fill('established-condition'));
  raw.cues[2] = mixed([next('B')]);
  assert.equal(normalizeDirectorSourceRoles(raw, input).cues.flatMap(cue => cue.parts).map(part => part.text).join(''), 'X🌌AB');
});

const estimatedTokens = value => { let ascii = 0, unicode = 0; for (const character of String(value))
  character.codePointAt(0) < 128 ? ascii++ : unicode += Math.max(2, Math.ceil(Buffer.byteLength(character) / 2));
  return Math.ceil(ascii / 3 + unicode); };
const estimatedRequest = (schema, messages, raw) => messages.reduce((sum, message) => sum + estimatedTokens(message.content) + 16, 0)
  + estimatedTokens(JSON.stringify(schema)) + estimatedTokens(JSON.stringify(raw)) + 512;
function budgetInput(count) {
  const input = inputFor(Array.from({ length: count }, () => 'The blue scene surrounds the pond; soft light and existing ripples continue across the surface.\n'));
  input.humanAuthority = { idea: '', script: '', style: 'Keep current colors and continuous water motion.',
    references: [{ description: '', notes: 'A complete source reference.' }], comments: [{ text: 'Retain the entire source ending.' }] };
  return input;
}
const maximumReply = input => ({ cues: Object.fromEntries(input.sourceCues.map(cue => {
  const parts = Array.from({ length: DIRECTOR_SOURCE_ROLE_MAX_PARTS }, (_, index) => ({
    startOffset: cue.startOffset + Math.floor(index * cue.text.length / DIRECTOR_SOURCE_ROLE_MAX_PARTS),
    endOffset: cue.startOffset + Math.floor((index + 1) * cue.text.length / DIRECTOR_SOURCE_ROLE_MAX_PARTS),
    role: 'established-condition', evidence: 'The literal source establishes this continuing condition.'.padEnd(100, 'a'),
  }));
  const raw = cueReply(input, cue.index, parts);
  raw.followingParts.forEach((selection, index) => selection.startAnchor = input.sourceAction.slice(parts[index + 1].startOffset,
    Math.min(cue.endOffset, parts[index + 1].startOffset + DIRECTOR_SOURCE_ROLE_MAX_ANCHOR_LENGTH)));
  return [cue.index, raw];
})) });

test('four-cue 8K requests preserve full authority and reserve all six parts with complete evidence/anchors', () => {
  const input = budgetInput(4), schema = directorSourceRolesSchema(input), messages = directorSourceRolesMessages(input), raw = maximumReply(input);
  assert.equal(validateLocalAiOutput(raw, schema), raw);
  assert.equal(normalizeDirectorSourceRoles(raw, input).cues.flatMap(cue => cue.parts).map(part => part.text).join(''), input.sourceAction);
  const total = estimatedRequest(schema, messages, raw);
  assert.ok(total < 8192, `Complete input/schema/max-parts output uses ${total}/8192 estimated tokens.`);
  const data = JSON.parse(messages[1].content);
  assert.deepEqual(data.sourceCues, input.sourceCues); assert.deepEqual(data.humanAuthority, input.humanAuthority);
  assert.equal(data.sourceAction, input.sourceAction);
  assert.throws(() => directorSourceRolesMessages(input, { correction: ' ' }), invalidInput);
});

test('bounded cue-output batches keep the same full source and merge into an exact current normalized receipt', () => {
  const input = freeze(budgetInput(8)), raw = freeze(maximumReply(input)), before = structuredClone({ input, raw });
  const merged = { cues: {} };
  for (const cueIndices of [[0, 1, 2, 3], [4, 5, 6, 7]]) {
    const schema = directorSourceRolesSchema(input, { cueIndices }), messages = directorSourceRolesMessages(input, { cueIndices });
    const data = JSON.parse(messages[1].content);
    assert.deepEqual(data.requestedCueIndices, cueIndices);
    for (const key of ['sourceAction', 'sourceCues', 'sourceSequence', 'sourcePassage', 'humanAuthority']) assert.deepEqual(data[key], input[key]);
    assert.deepEqual(schema.properties.cues.required, cueIndices.map(String));
    const selected = freeze({ cues: Object.fromEntries(cueIndices.map(index => [index, raw.cues[index]])) });
    const result = normalizeDirectorSourceRolesBatch(selected, input, cueIndices);
    assert.deepEqual(result, selected); assert.notEqual(result, selected);
    const total = estimatedRequest(schema, messages, selected);
    assert.ok(total < 8192, `Full eight-cue authority and four-cue output uses ${total}/8192 tokens.`);
    Object.assign(merged.cues, result.cues);
  }
  assert.deepEqual(merged, raw);
  assert.deepEqual(normalizeDirectorSourceRoles(merged, input), normalizeDirectorSourceRoles(raw, input));
  assert.equal(directorSourceRolesCurrent(input, normalizeDirectorSourceRoles(merged, input)), true);
  assert.deepEqual({ input, raw }, before);
  assert.ok(estimatedRequest(directorSourceRolesSchema(input), directorSourceRolesMessages(input), raw)
    > estimatedRequest(directorSourceRolesSchema(input, { cueIndices: [0, 1, 2, 3] }), directorSourceRolesMessages(input, { cueIndices: [0, 1, 2, 3] }), { cues: Object.fromEntries([0, 1, 2, 3].map(index => [index, raw.cues[index]])) }));
});

test('partial output rejects unknown/missing rows, ambiguous anchors and old raw shapes; partial success is not complete approval', () => {
  const input = inputFor(['The water is blue. ', 'A boat arrives. ', 'The camera follows it.']);
  const full = wholeReply(input, ['established-condition', 'performed-event', 'camera-direction']);
  for (const cueIndices of [[], [0, 0], [3], [-1], [0.5], ['0'], null]) {
    assert.throws(() => directorSourceRolesSchema(input, { cueIndices }), invalidInput);
    assert.throws(() => directorSourceRolesMessages(input, { cueIndices }), invalidInput);
    assert.throws(() => normalizeDirectorSourceRolesBatch(full, input, cueIndices), invalidInput);
  }
  const partial = { cues: { 1: full.cues[1] } }, normalized = normalizeDirectorSourceRolesBatch(partial, input, [1]);
  assert.deepEqual(normalized, partial);
  assert.throws(() => normalizeDirectorSourceRoles(partial, input), invalidOutput);
  for (const mutate of [raw => delete raw.cues[1], raw => raw.cues[0] = full.cues[0],
    raw => raw.cues[1].startOffset = input.sourceCues[1].startOffset, raw => raw.cues[1].evidence = '']) {
    const invalid = structuredClone(partial); mutate(invalid);
    assert.throws(() => normalizeDirectorSourceRolesBatch(invalid, input, [1]), invalidOutput);
  }
  assert.equal(validateLocalAiOutput(partial, directorSourceRolesSchema(input, { cueIndices: [1] })), partial);
  assert.deepEqual(directorSourceRolesSchema({ sourceAction: '', sourceCues: [] }, { cueIndices: [] }).properties.cues.required, []);
});
