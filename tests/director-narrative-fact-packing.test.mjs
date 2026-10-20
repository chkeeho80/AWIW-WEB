import test from 'node:test';
import assert from 'node:assert/strict';
import { packDirectorNarrativePlanFacts, unpackDirectorNarrativePlanFacts, packDirectorNarrativePlanSchema,
  directorNarrativePlanAllocation, normalizeDirectorNarrativeStoryboard, directorNarrativeWorldTasks,
  applyDirectorNarrativeWorlds, directorNarrativeScheduleScope } from '../backend/director-narrative-plan.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const copy = value => structuredClone(value);
const exactSegments = { shareExactSegments: true, minimumStringLength: 24 };
const encodedLength = value => JSON.stringify(value).length;
const hasControl = value => Array.isArray(value) ? value.some(hasControl)
  : value && typeof value === 'object'
    ? Object.hasOwn(value, 'factRef') || Object.hasOwn(value, 'textParts') || Object.values(value).some(hasControl)
    : false;

test('repeated output clauses share one-hop definitions with the complete language and END description intact', () => {
  const row = { type: 'object', additionalProperties: false, properties: { performance: { type: 'string', maxLength: 140 },
    facing: { type: 'string', enum: ['body forward', 'body left'] }, exists: { type: 'boolean' } },
    required: ['performance', 'facing', 'exists'], description: 'Complete physical END after this window action; body orientation is separate from transient attention.' };
  const original = { type: 'object', additionalProperties: false, properties: { first: copy(row), second: copy(row),
    literal: { type: 'string', enum: ['Ω exact ending'] } }, required: ['first', 'second', 'literal'],
    $defs: { n0: { type: 'string', enum: ['original reserved definition'] } } };
  const before = copy(original), packed = packDirectorNarrativePlanSchema(original);
  assert.ok(encodedLength(packed) < encodedLength(original));
  assert.deepEqual(packed.$defs.n0, original.$defs.n0);
  const unroll = value => Array.isArray(value) ? value.map(unroll) : value && typeof value === 'object'
    ? Object.keys(value).length === 1 && value.$ref ? unroll(packed.$defs[value.$ref.slice(8)])
      : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unroll(v)])) : value;
  const restored = unroll(packed); restored.$defs = copy(original.$defs);
  assert.deepEqual(restored, original, 'all field order, descriptions, enums, required fields and bounds remain exact');
  const accepted = { first: { performance: 'Looks left while the body remains forward.', facing: 'body forward', exists: true },
    second: { performance: 'Turns the body left and settles.', facing: 'body left', exists: false }, literal: 'Ω exact ending' };
  validateLocalAiOutput(accepted, original); validateLocalAiOutput(accepted, packed);
  for (const mutate of [v => { v.first.facing = 'invented'; }, v => { delete v.second.exists; },
    v => { v.first.performance = 'x'.repeat(141); }, v => { v.second.extra = 'unapproved'; }]) {
    const bad = copy(accepted); mutate(bad);
    for (const schema of [original, packed]) assert.throws(() => validateLocalAiOutput(bad, schema), e => e.code === 'invalid-ai-output');
  }
  assert.deepEqual(original, before, 'schema factoring never mutates original grammar/source records');
});

test('existing root-local references and property maps remain literal rather than becoming nested references', () => {
  const clause = { type: 'object', additionalProperties: false, properties: { value: { $ref: '#/$defs/longText' } }, required: ['value'] };
  const row = { type: 'object', additionalProperties: false, properties: { state: { type: 'string', maxLength: 88 }, flag: { type: 'boolean' } }, required: ['state', 'flag'] };
  const schema = { type: 'object', additionalProperties: false, properties: { a: copy(clause), b: copy(clause), c: copy(row), d: copy(row) },
    required: ['a', 'b', 'c', 'd'], $defs: { longText: { type: 'string', maxLength: 100 } } };
  const packed = packDirectorNarrativePlanSchema(schema);
  assert.deepEqual(packed.properties.a, clause); assert.deepEqual(packed.properties.b, clause);
  validateLocalAiOutput({ a: { value: 'exact Ω' }, b: { value: '' }, c: { state: 'one', flag: true }, d: { state: 'two', flag: false } }, packed);
  assert.ok(!Object.hasOwn(packed.properties, '$ref'), 'a property-name map is never mistaken for a JSON schema');
});

test('schema sharing treats const, enum and default objects as literal data and preserves reserved definitions', () => {
  const literal = { properties: { same: { type: 'string', maxLength: 140 } }, items: { $ref: '#/$defs/n0' },
    oneOf: [{ required: ['same'] }], $defs: { n1: { type: 'boolean' } } };
  const row = { type: 'object', properties: { text: { type: 'string', maxLength: 140 }, flag: { type: 'boolean' } },
    additionalProperties: false, required: ['text', 'flag'] };
  const original = { type: 'object', properties: { first: copy(row), second: copy(row),
    literal: { type: 'object', const: copy(literal), enum: [copy(literal)], default: copy(literal) } },
    required: ['first', 'second', 'literal'], additionalProperties: false,
    $defs: { n0: { type: 'string', enum: ['reserved original clause'] }, n1: { type: 'boolean' } } };
  const packed = packDirectorNarrativePlanSchema(original);
  assert.ok(encodedLength(packed) < encodedLength(original));
  assert.deepEqual(packed.properties.literal, original.properties.literal);
  for (const name of ['n0', 'n1']) assert.deepEqual(packed.$defs[name], original.$defs[name]);
  assert.deepEqual(original.properties.literal.const.items, { $ref: '#/$defs/n0' }, 'literal reference-shaped JSON is untouched');
});

function schemaLimitFixture(propCount = 8) {
  const project = { id: 'transport-fixture', targetSeconds: 60, language: 'English', idea: '', script: '', style: '', references: [], comments: [],
    story: { id: 'outline', status: 'confirmed', pipeline: 'narrative-first-v1', title: 'Fixture outline', synopsis: 'A generic transported outline.',
      script: 'One looks across the room. One begins to move. One reaches the opposite side.', endingPrompt: 'One reaches the opposite side.',
      characters: [{ id: 'one', name: 'One', appearance: 'A known subject.' }, { id: 'other', name: 'Other', appearance: 'Another known subject.' }],
      locations: [{ id: 'room', name: 'Room', description: 'An enclosed room with a clear central path.' }], beats: [],
      continuity: { version: 1, objective: 'Fixture outline', groups: [] } } };
  const allocation = directorNarrativePlanAllocation(project);
  const events = allocation.shots.map(slot => ({ id: slot.beatId, title: 'Event', description: project.story.script,
    cause: 'A new development starts.', result: 'The reached result advances the outline.', characterIds: ['one'], locationId: 'room', dialogue: [] }));
  let story = normalizeDirectorNarrativeStoryboard({ events }, project, allocation);
  const [task] = directorNarrativeWorldTasks(story);
  const props = Array.from({ length: propCount }, (_, i) => ({ id: 'prop_00000000_' + (i + 1), description: 'Registered object ' + i,
    initialState: { exists: true, location: 'Inside the room.', ownerId: '', visibility: 'visible' } }));
  const initialActors = Object.fromEntries(story.characters.map(actor => [actor.id, { presenceTiming: 'later-event', presence: 'not-yet-entered',
    position: '', facing: '', travel: '', pose: '', source: { cueId: 'source_0_27', startOffset: 0, endOffset: 27, text: 'One looks across the room. ' } }]));
  story = applyDirectorNarrativeWorlds(story, [{ ...task, layout: 'The complete room.', axis: 'left to right', cameraSide: 'near', props,
    initialActors, openingStill: { version: 1, text: 'The room waits for action.' } }]);
  return { project: { ...project, story }, allocation };
}
function expandGeneratedSchema(schema) {
  const generated = new Set(Object.keys(schema.$defs || {}).filter(name => /^n\d+$/u.test(name)));
  const expand = value => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if (Object.keys(value).length === 1 && value.$ref && generated.has(value.$ref.slice(8))) return copy(schema.$defs[value.$ref.slice(8)]);
      const out = copy(value);
      if (value.properties) out.properties = Object.fromEntries(Object.entries(value.properties).map(([key, child]) => [key, expand(child)]));
      for (const key of ['items', 'additionalProperties']) if (value[key] && typeof value[key] === 'object') out[key] = expand(value[key]);
      for (const key of ['oneOf', 'anyOf', 'allOf']) if (Array.isArray(value[key])) out[key] = value[key].map(expand);
      return out;
    }
    return value;
  };
  const out = expand(schema);
  if (out.$defs) for (const name of generated) delete out.$defs[name];
  if (out.$defs && !Object.keys(out.$defs).length) delete out.$defs;
  return out;
}
function schemaContractValue(schema, root = schema) {
  if (schema.$ref) return schemaContractValue(root.$defs[schema.$ref.slice(8)], root);
  if (Object.hasOwn(schema, 'const')) return copy(schema.const);
  if (schema.enum) return copy(schema.enum[0]);
  if (schema.oneOf) return schemaContractValue(schema.oneOf[0], root);
  if (schema.type === 'object') return Object.fromEntries((schema.required || []).map(key => [key, schemaContractValue(schema.properties[key], root)]));
  if (schema.type === 'array') return Array.from({ length: schema.minItems || 0 }, () => schemaContractValue(schema.items, root));
  if (schema.type === 'boolean') return false;
  if (schema.type === 'integer' || schema.type === 'number') return schema.minimum || 0;
  return 'staging'.slice(0, schema.maxLength ?? 7).padEnd(schema.minLength || 0, 'x');
}
test('a complete two-actor eight-prop schedule shares its oversized grammar even when the plain input fits', () => {
  const f = schemaLimitFixture(), before = copy(f);
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 16384 });
  const original = expandGeneratedSchema(scope.schema);
  assert.ok(encodedLength(original) > 16384, 'the complete unshared schedule exceeds the independent 16,384-character runtime limit');
  const estimate = text => Math.ceil([...text].reduce((sum, character) => sum + (character.codePointAt(0) < 128 ? 1 / 3 : Math.max(2, Math.ceil(Buffer.byteLength(character) / 2))), 0));
  const originalBudget = 16384 - scope.maxTokens - estimate(JSON.stringify(original)) - 512;
  assert.ok(scope.inputTokens < originalBudget, 'this is schema overflow alone, not the existing input-overflow fallback');
  assert.ok(encodedLength(scope.schema) <= 16384); assert.equal(scope.contextTokens, 16384); assert.equal(scope.maxTokens, 6016);
  assert.deepEqual(scope.schema, packDirectorNarrativePlanSchema(original));
  assert.ok(scope.messages.filter(message => message.role === 'user').every(message => JSON.parse(message.content).packing === undefined),
    'fitting source messages remain complete plain JSON');
  assert.deepEqual(Object.keys(original.properties.openingProps.properties), f.project.story.continuity.groups[0].props.map(prop => prop.id));
  const valid = schemaContractValue(original); validateLocalAiOutput(valid, original); validateLocalAiOutput(valid, scope.schema);
  for (const mutate of [v => { v.windows.pop(); }, v => { delete v.openingProps.prop_00000000_8; },
    v => { v.windows[0].actors.one.presence = 'invented'; }, v => { v.openingProps.prop_00000000_1.ownerId = 'unregistered'; },
    v => { v.sourceWindows['0'] = 4; }]) {
    const bad = copy(valid); mutate(bad);
    for (const schema of [original, scope.schema]) assert.throws(() => validateLocalAiOutput(bad, schema), error => error.code === 'invalid-ai-output');
  }
  assert.deepEqual(f, before, 'no source, inventory, allocation, timing or approval metadata is altered');
});
test('a smaller complete schedule retains its existing unshared output and plain-message representation', () => {
  const f = schemaLimitFixture(1), before = copy(f);
  const scope = directorNarrativeScheduleScope(f.project, f.allocation, 0, [], { contextTokens: 16384 });
  assert.ok(encodedLength(scope.schema) < 16384);
  assert.ok(Object.keys(scope.schema.$defs || {}).every(name => !/^n\d+$/u.test(name)));
  assert.ok(scope.messages.filter(message => message.role === 'user').every(message => JSON.parse(message.content).packing === undefined));
  assert.deepEqual(f, before);
});

function assertExactRoundTrip(original, options) {
  const before = copy(original), packed = packDirectorNarrativePlanFacts(original, options);
  const unpacked = unpackDirectorNarrativePlanFacts(packed);
  assert.deepEqual(unpacked, original);
  assert.equal(JSON.stringify(unpacked), JSON.stringify(original), 'all original field order, whitespace and Unicode code units survive transport');
  assert.deepEqual(original, before, 'packing does not mutate source records');
  return packed;
}

test('default fact packing preserves complete Unicode leaves and their embedded derived prompts', () => {
  const source = '  바다를 응시한다. 完整原文 / e\u0301 / 👩🏽‍🚀 / हिन्दी\t"quoted" \\ path\r\n\n  Exact spaces remain. '.repeat(5);
  const original = { originalStory: { script: source, bible: source }, currentEvent: { description: source },
    authoredPrompt: '  BEFORE\r\n' + source + '\nAFTER\t ', empty: '', flag: false, count: 0, missing: null };
  const packed = assertExactRoundTrip(original);
  assert.equal(packed.packing, 'director-exact-strings-v1');
  assert.ok(encodedLength(packed) < encodedLength(original));
  assert.deepEqual(packed, packDirectorNarrativePlanFacts(original, { shareExactSegments: false, minimumStringLength: 64 }),
    'the default transport remains the explicitly disabled-segment contract');
});

test('opt-in exact segment sharing preserves distinct complete strings instead of summarizing their repeated lines', () => {
  const segment = '  눈앞의 바다는 잔잔하고 물결의 밝기는 천천히 변한다. Every original pause remains exact.\r\n';
  const repeatedLines = segment.repeat(4);
  const original = { script: 'Story opening\n' + repeatedLines + 'Story ending\t',
    shotPrompt: 'Direction begins:\n' + repeatedLines + 'End the camera move. ',
    humanDirection: '\tHuman prefix\n' + repeatedLines + 'Human suffix\r\n', short: 'exact', empty: '' };
  const ordinary = assertExactRoundTrip(original);
  assert.equal(ordinary.packing, undefined, 'distinct whole strings are not newly segmented in default mode');
  const packed = assertExactRoundTrip(original, exactSegments);
  assert.equal(packed.packing, 'director-exact-strings-v1');
  assert.ok(encodedLength(packed) < encodedLength(original));
  assert.ok(Object.values(packed.sharedFacts).includes(segment), 'the shared line includes its original spaces and CRLF');
  assert.ok(hasControl(packed.facts));
});

test('opt-in nested shared objects reconstruct duplicate physical states and embedded complete prose', () => {
  const source = '  The fox uncovers the berry; its leaf moves aside.\nThe berry remains the same small red berry. '.repeat(4);
  const state = { characters: [{ id: 'fox', position: 'Beside the berry. ', facing: 'Toward the berry.', pose: 'Standing on all four paws.' }],
    props: [{ id: 'berry', description: 'One small red berry.', exists: true, ownerId: '', location: 'Under the leaf.\t', visibility: 'hidden' }],
    source, prompt: 'OPEN\n' + source + '\r\nEND', metadata: { semanticApproval: false, pixelApproval: false } };
  const original = { previousEND: copy(state), currentSTART: copy(state), nested: [{ referenceState: copy(state) }],
    exactScript: source, derivedPrompt: '  CAMERA\n' + source + '\nSTOP  ' };
  const packed = assertExactRoundTrip(original, exactSegments);
  assert.equal(packed.packing, 'director-exact-strings-v1');
  const objectFacts = Object.entries(packed.sharedFacts).filter(([id, value]) => id.startsWith('o') && value && typeof value === 'object');
  assert.ok(objectFacts.length > 0, 'duplicate complete objects can share an exact reference');
  assert.ok(objectFacts.some(([, value]) => hasControl(value)), 'opt-in object facts may reference exact nested text/object facts');
  assert.ok(encodedLength(packed) < encodedLength(original));
  const restored = unpackDirectorNarrativePlanFacts(packed);
  restored.currentSTART.props[0].location = 'Changed only after decoding.';
  assert.equal(restored.previousEND.props[0].location, 'Under the leaf.\t', 'decoded duplicate objects do not alias mutable records');
});

test('default shared-object facts retain literal nested strings without opting into recursive segment controls', () => {
  const source = 'The complete authored field remains literal inside a default shared object.\n  Keep every space. '.repeat(3);
  const state = { source, prompt: 'PREFIX\n' + source + '\nSUFFIX', nested: { literal: source }, approved: false };
  const original = { one: copy(state), two: copy(state), three: copy(state) };
  const packed = assertExactRoundTrip(original);
  assert.equal(packed.packing, 'director-exact-strings-v1');
  const sharedState = Object.entries(packed.sharedFacts).find(([id, value]) => id.startsWith('o') && value?.source === source);
  assert.ok(sharedState);
  assert.deepEqual(sharedState[1], state);
  assert.equal(hasControl(sharedState[1]), false, 'default object facts preserve the previous literal nested representation');
  assert.deepEqual(packed, packDirectorNarrativePlanFacts(original, { shareExactSegments: false }));
});

test('unknown and cyclic shared references are rejected rather than dropping or inventing narrative facts', () => {
  const wire = (facts, sharedFacts) => ({ packing: 'director-exact-strings-v1', facts, sharedFacts });
  assert.throws(() => unpackDirectorNarrativePlanFacts(wire({ nested: [{ factRef: 'missing' }] }, {})),
    { name: 'TypeError', message: 'Unknown complete shared narrative fact.' });
  assert.throws(() => unpackDirectorNarrativePlanFacts(wire({ textParts: ['prefix ', { factRef: 'missing' }, ' suffix'] }, {})),
    { name: 'TypeError', message: 'Unknown complete shared narrative fact.' });
  assert.throws(() => unpackDirectorNarrativePlanFacts(wire({ factRef: 'a' }, { a: { factRef: 'a' } })),
    { name: 'TypeError', message: 'Cyclic complete shared narrative fact.' });
  assert.throws(() => unpackDirectorNarrativePlanFacts(wire({ factRef: 'a' },
    { a: { child: { factRef: 'b' } }, b: { textParts: ['literal ', { factRef: 'a' }] } })),
  { name: 'TypeError', message: 'Cyclic complete shared narrative fact.' });
});

test('literal reserved control-shaped domain objects stay literal in both default and opt-in transport', () => {
  const source = 'Exact original domain data remains unchanged even beside a reserved literal object.\n  '.repeat(6);
  for (const literal of [{ factRef: 'f1' }, { factRef: { authored: 'literal object value' } },
    { textParts: ['literal ', { factRef: 'not-a-transport-reference' }] }, { textParts: 'literal string value' }]) {
    const original = { script: source, repeated: source, nested: [{ domainValue: literal }], prompt: 'Before ' + source + ' after' };
    for (const options of [undefined, exactSegments]) {
      const packed = assertExactRoundTrip(original, options);
      assert.deepEqual(packed, original, 'a sole-key domain shape is not reinterpreted as a generated packing token');
      assert.notStrictEqual(packed, original);
      assert.equal(packed.packing, undefined);
      assert.deepEqual(packed.nested[0].domainValue, literal);
    }
  }
});
