import { createHash } from 'node:crypto';
import { directorStoryCausalPropSchema, directorStoryCausalPropMessages, normalizeDirectorStoryCausalProps } from './director-world.mjs';
import { directorPropStartStateScope, directorPropStartStateSchema, directorPropStartStateMessages, normalizeDirectorPropStartStates } from './director-prop-start-state.mjs';
import { directorNarrativeHumanAuthority, packDirectorNarrativePlanFacts, unpackDirectorNarrativePlanFacts } from './director-narrative-plan.mjs';
import { validateLocalAiOutput } from './local-ai-runtime.mjs';

const clone = value => structuredClone(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const record = properties => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) });
const fields = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, clone(value[key])]));
const invalid = message => Object.assign(new Error(message), { statusCode: 422, retryableOutput: true, code: 'director_narrative_props_invalid' });
const sourceFields = ['description', 'cause', 'result'];
const reasoningTokens = 1024;
const registeredIdentityIds = project => [
  ...(project?.story?.characters || []), ...(project?.story?.locations || []),
  ...(project?.story?.continuity?.groups || []).flatMap(group => group.props || []),
  ...(project?.plan?.shots || []).flatMap(shot => [
    ...(shot.continuity?.start?.props || []), ...(shot.continuity?.end?.props || []),
  ]),
].map(item => item.id).filter(id => typeof id === 'string');
const textTokens = value => {
  let ascii = 0, unicode = 0;
  for (const character of String(value)) character.codePointAt(0) < 128 ? ascii++ : unicode += Math.max(2, Math.ceil(Buffer.byteLength(character) / 2));
  return Math.ceil(ascii / 3 + unicode);
};

function sourceScope(project, task, worlds, { authorityProject = project, allocation } = {}) {
  const story = project?.story;
  if (story?.pipeline !== 'narrative-first-v1' || !story.script?.trim() || !Array.isArray(story.beats)
    || !Array.isArray(story.characters) || !Array.isArray(story.locations)) throw new TypeError('Prepare the complete narrative-first story and its production events before registering interaction objects.');
  // Keep the active world identity and original script mode; the older
  // extractor's groupId is an explicit adapter, not a replacement story.
  const assigned = { ...clone(task), groupId: task?.id };
  const originalStory = fields(story, ['title', 'synopsis', 'bible', 'script', 'endingPrompt', 'characters', 'locations']);
  const humanAuthority = directorNarrativeHumanAuthority(authorityProject, allocation, {
    eventIds: story.beats.filter(event => (event.locationId || '') === assigned.locationId).map(event => event.id),
    scope: 'current-set-and-unassigned-records',
  });
  const productionScript = story.productionScript;
  const authority = { originalStory, ...(typeof productionScript === 'string' && productionScript !== story.script ? { productionScript } : {}), humanAuthority };
  const sourceFingerprint = hash({ ...authority, events: story.beats, task: assigned, previousProps: worlds.map(world => fields(world, ['id', 'locationId', 'props'])) });
  // The extractor validates application-assigned location/group identity.
  const source = JSON.parse(directorStoryCausalPropMessages(project, story, assigned, undefined, { worlds })[1].content);
  const reservedIdentityIds = [...new Set([...registeredIdentityIds(project), ...registeredIdentityIds(authorityProject),
    ...worlds.flatMap(world => world.props || []).map(prop => prop.id)])];
  return { story: clone(story), task: assigned, worlds: clone(worlds), source, authority, sourceFingerprint, reservedIdentityIds };
}

function boundedScope(stage, source, schema, messages, contextTokens, maxTokens, extra = {}) {
  if (!Number.isSafeInteger(contextTokens) || contextTokens < 2048 || !Number.isSafeInteger(maxTokens)
    || maxTokens < 900 || maxTokens > 2400 || maxTokens >= contextTokens) throw new TypeError('Choose valid narrative object context and output limits.');
  const inputCost = values => values.reduce((sum, message) => sum + textTokens(message.content) + 16, 0);
  let inputTokens = inputCost(messages);
  const schemaTokens = textTokens(JSON.stringify(schema));
  // The native runtime adds thoughts and closing tags to max_tokens; these
  // reservations are independent of the schema/message estimate and margin.
  const inputBudget = contextTokens - maxTokens - reasoningTokens - 32 - schemaTokens - 512;
  // Prefer the complete plain packet. Overflow can share exact repeated
  // strings/objects; the selectable local event fields stay inline literal.
  // Scope source/fingerprints and normalized evidence always use the original
  // complete records, never model-authored text or the sharing representation.
  if (inputTokens > inputBudget) {
    messages = messages.map(message => {
      if (message.role !== 'user') return message;
      const payload = JSON.parse(message.content), literal = {};
      if (Object.hasOwn(payload, 'events')) { literal.events = payload.events; delete payload.events; }
      const packed = packDirectorNarrativePlanFacts(payload, { shareExactSegments: true, minimumStringLength: 24 });
      return { ...message, content: JSON.stringify(packed.packing ? { ...packed, facts: { ...literal, ...packed.facts } } : { ...literal, ...packed }) };
    });
    if (messages.some(message => message.role === 'user' && JSON.parse(message.content).packing === 'director-exact-strings-v1'))
      messages = messages.map(message => message.role === 'system' ? { ...message, content: message.content
        + ' {factRef:"ID"} resolves the complete sharedFacts[ID] string/object. Concatenate textParts in order with exact whitespace. facts retains every input; facts.events stays literal for sourceEvidence event/field selection.' } : message);
    inputTokens = inputCost(messages);
  }
  if (inputTokens > inputBudget) throw Object.assign(new Error(`The complete narrative, human directions and ${stage} facts do not fit the ${contextTokens}-token object ${stage} request. Nothing was truncated.`),
    { statusCode: 413, code: 'director_narrative_prop_context_too_large', stage, inputTokens, inputBudget, schemaTokens, maxTokens });
  return { ...source, ...extra, stage, schema, messages, payload: unpackDirectorNarrativePlanFacts(JSON.parse(messages[1].content)), contextTokens, maxTokens,
    inputTokens, inputBudget, schemaTokens, samplingProfile: 'grounded', reasoningTokens };
}

function withAuthority(messages, source) {
  const payload = JSON.parse(messages[1].content);
  const system = source.authority.humanAuthority.authoredContext?.authoredPlanDirections?.shots.length
    ? { ...messages[0], content: messages[0].content + ' humanAuthority.authoredContext retains exact saved current-set/unassigned domain directions. Preserve explicit assignments and unassigned source context. authoredPlanProjection describes source routing, not approval.' }
    : messages[0];
  return [system, { role: 'user', content: JSON.stringify({ ...payload, ...source.authority, sourceFingerprint: source.sourceFingerprint,
    completeCurrentEvents: clone(source.story.beats.filter(event => (event.locationId || '') === source.task.locationId)) }) }];
}

function sharedEvidenceSchema(story, task) {
  const schema = directorStoryCausalPropSchema(story, task);
  // Both existence-origin alternatives select from the same literal event
  // fields. A root-local reference shares their identical grammar without
  // changing any native response field, source choice or normalizer contract.
  const branches = schema.properties.causalProps.items.oneOf;
  const sourceEvidence = clone(branches[0].properties.sourceEvidence);
  for (const branch of branches) {
    if (JSON.stringify(branch.properties.sourceEvidence) !== JSON.stringify(sourceEvidence))
      throw new TypeError('Interaction-object origin alternatives must share exact source selectors.');
    branch.properties.sourceEvidence = { $ref: '#/$defs/sourceEvidence' };
  }
  return { ...schema, $defs: { sourceEvidence } };
}

function nativeIdentityContract(source, base, proposedRegistry = []) {
  const retainedIdentities = [...new Map([...source.source.previouslyBuiltProps, ...proposedRegistry]
    .map(prop => [prop.id, fields(prop, ['id', 'description'])])).values()];
  const reserved = new Set([...source.reservedIdentityIds, ...retainedIdentities.map(prop => prop.id)]);
  const namespace = 'prop_' + hash({ groupId: source.task.id, locationId: source.task.locationId }).slice(0, 8) + '_';
  const newIdentityIds = [];
  // This is the identity namespace, not the number of physical records. All
  // retained candidates remain available even when their count exceeds eight.
  for (let ordinal = 1; newIdentityIds.length < base.properties.causalProps.maxItems; ordinal++) {
    const id = namespace + ordinal;
    if (!reserved.has(id)) { newIdentityIds.push(id); reserved.add(id); }
  }
  const origins = base.properties.causalProps.items.oneOf;
  const withoutOrigin = branch => { const result = clone(branch); delete result.properties.origin; return result; };
  if (origins.some(branch => hash(withoutOrigin(branch)) !== hash(withoutOrigin(origins[0]))))
    throw new TypeError('Share origin alternatives only when every other native property is unchanged.');
  const propDefinition = retained => {
    const branch = clone(origins[0]);
    branch.properties.id = { type: 'string', enum: retained ? retainedIdentities.map(prop => prop.id) : newIdentityIds };
    if (retained) delete branch.properties.description;
    branch.required = branch.required.filter(key => !retained || key !== 'description');
    // The origin alternatives have exactly the same source/role fields. Their
    // enum union retains the same response language without repeating those
    // complete fields for each origin and exceeding small-model admission.
    branch.properties.origin = { type: 'string', enum: origins.flatMap(item => item.properties.origin.enum),
      description: origins.map(item => item.properties.origin.description).join(' ') };
    // Runtime references are one hop; the shared prop has a literal selector.
    branch.properties.sourceEvidence = clone(base.$defs.sourceEvidence);
    return branch;
  };
  // The native grammar has exactly eight nullable physical record slots.
  // Identity is selected independently from the complete retained/new names;
  // repeated selected IDs are rejected below, never merged or pruned.
  const causalProps = record(Object.fromEntries(Array.from({ length: base.properties.causalProps.maxItems }, (_, index) =>
    ['slot_' + (index + 1), { $ref: '#/$defs/physicalRecord' }])));
  const physicalRecord = { oneOf: [{ type: 'null' }, ...(retainedIdentities.length ? [propDefinition(true)] : []),
    ...(newIdentityIds.length ? [propDefinition(false)] : [])] };
  return { schema: { ...record({ causalProps }), $defs: { physicalRecord } }, retainedIdentities, newIdentityIds,
    maxActiveProps: base.properties.causalProps.maxItems };
}

const identityInstruction = ' causalProps has eight physical record slots slot_1 through slot_8: return EVERY slot exactly once, with null for an unused slot or one complete physical-object record. Each active record selects one distinct id from the supplied retained identities or newIdentityIds. Retained ids resolve their supplied immutable description; do not write description for them. A genuinely new or different corrected physical unit selects one unused newIdentityIds id and writes its concise English description. Identity candidates are optional names, not missing objects to supply. Select independent physical interaction units requiring their own existence, location, attachment or custody. Source appearances, attached features and changing visual conditions stay in their complete event and object depiction without needing a separate custody identity. Select only source-supported units, never fill unused slots or register cast/scenery as objects. A selected id has one kind/origin/sourceEvidence and, in coverage, all its usedByEventIds in that single record. Independently correct those semantic fields; never repeat an id for different events or alternate origins. null is your explicit unused slot choice. Selecting an id grants no approval.';
function identityMessages(messages, contract) {
  return messages.map(message => message.role === 'system'
    ? { ...message, content: message.content.replace('Use short meaningful IDs.', 'Use the supplied application identity selectors.') + identityInstruction }
    : { ...message, content: JSON.stringify({ ...JSON.parse(message.content), newIdentityIds: contract.newIdentityIds }) });
}

function decodeNativeIdentities(value, scope) {
  const selectedIds = new Set();
  return Object.values(value.causalProps).filter(prop => prop !== null).map(({ id, usedByEventIds, ...prop }) => {
    if (selectedIds.has(id)) throw invalid('Select each application-assigned object identity once.');
    selectedIds.add(id);
    const retained = scope.retainedIdentities.find(item => item.id === id);
    if (retained) {
      return { ...prop, id: retained.id, description: retained.description };
    }
    if (!scope.newIdentityIds.includes(id)) throw invalid('Use an exact application-assigned object identity selector.');
    return { ...prop, id };
  });
}

export function directorNarrativePropExtractionScope(project, task, { worlds = [], contextTokens = 8192, authorityProject = project, allocation } = {}) {
  const source = sourceScope(project, task, worlds, { authorityProject, allocation });
  const contract = nativeIdentityContract(source, sharedEvidenceSchema(source.story, source.task));
  const messages = identityMessages(withAuthority(directorStoryCausalPropMessages(project, source.story, source.task, undefined, { worlds }), source), contract);
  return boundedScope('extraction', source, contract.schema, messages, contextTokens, 1800,
    { retainedIdentities: contract.retainedIdentities, newIdentityIds: contract.newIdentityIds, maxActiveProps: contract.maxActiveProps,
      maxCalls: 2, structuralOutputRetries: 1 });
}

export function normalizeDirectorNarrativePropExtraction(value, scope) {
  validateLocalAiOutput(value, scope.schema);
  return normalizeDirectorStoryCausalProps({ causalProps: decodeNativeIdentities(value, scope) }, scope.story, scope.task, { worlds: scope.worlds });
}

function identityWire(registry, source) {
  if (!object(registry) || !Array.isArray(registry.props) || !Array.isArray(registry.roles) || !Array.isArray(registry.evidence)) throw invalid('Supply every extracted object, role and exact source-field evidence before independent coverage.');
  const causalProps = registry.props.map(prop => {
    const roles = registry.roles.filter(role => role.propId === prop.id), evidence = registry.evidence.filter(item => item.propId === prop.id);
    if (roles.length !== 1 || evidence.length !== 1) throw invalid('Keep one exact source and role per extracted object.');
    const event = source.story.beats.find(event => event.id === evidence[0].eventId);
    const field = sourceFields.find(field => typeof event?.[field] === 'string' && event[field] === evidence[0].quote && event[field].trim());
    if (!field) throw invalid('Object ' + prop.id + ': retain the complete original event field, not a generated quote or substring.');
    return { id: prop.id, description: prop.description, kind: roles[0].kind, origin: roles[0].origin, sourceEvidence: { eventId: event.id, field } };
  });
  if (registry.roles.length !== causalProps.length || registry.evidence.length !== causalProps.length) throw invalid('Keep exact extracted-object role and source coverage.');
  // Reuse the exact selector/identity boundary independently of state guesses.
  normalizeDirectorStoryCausalProps({ causalProps }, source.story, source.task, { worlds: source.worlds });
  return causalProps;
}

export function directorNarrativePropCoverageScope(project, task, registry, { worlds = [], contextTokens = 8192, authorityProject = project, allocation } = {}) {
  const source = sourceScope(project, task, worlds, { authorityProject, allocation }), proposedRegistry = identityWire(registry, source);
  const base = sharedEvidenceSchema(source.story, source.task), events = source.source.events;
  const contract = nativeIdentityContract(source, base, proposedRegistry);
  // An existing identity is selected, not rewritten. The native writer still
  // chooses whether to retain it and independently authors its physical role,
  // origin and complete event coverage. Only a genuinely new identity needs
  // new descriptive prose; decoding a reuse selector grants no approval.
  for (const branch of contract.schema.$defs.physicalRecord.oneOf.filter(branch => branch.type === 'object')) {
    branch.properties.usedByEventIds = { type: 'array', minItems: 1, maxItems: events.length, uniqueItems: true,
      items: { type: 'string', enum: events.map(event => event.id) } };
    branch.required.push('usedByEventIds');
  }
  const schema = contract.schema;
  const messages = [{ role: 'system', content: 'Independently compare the proposed inventory with EVERY complete current-location event, original narrative, humanAuthority and previouslyBuiltProps. Return the complete corrected causalProps of tangible inanimate units needing physical existence, location, attachment or custody. Directing preserves illumination, reflection and expressive changes in the complete events; correct any visual condition assigned object custody or physical creation. Include tangible supports/emitters for source-supported physical interaction, choosing by role rather than names. Retain independent objects for possession, movement, reveal, creation and manipulation. Each active record supplies usedByEventIds for ALL local events using that one object; object-free events need no object. Stationary scenery stays geometry; separate containers/mechanisms from independent contents/released objects. Retained id selectors resolve the exact immutable description already supplied in proposedRegistry or previouslyBuiltProps; do not recopy or reauthor that description. For a genuinely new or different corrected physical object select a newIdentityIds id and write its concise English description. Independently correct kind/origin/sourceEvidence/usedByEventIds even when reusing an identity. Correct overlapping/background aggregates without losing required objects. Shared previouslyBuiltProps retain exact IDs, descriptions and film-start existence across locations. sourceEvidence selects an exact local event/field resolved to its complete original text. Full chronology determines already-present-at-film-start versus physically-created-later-on-camera: reveal/pickup is not creation; physical creation requires explicit manufacture/formation. Describe only new identity appearance and source-supported attachment/support; a separate writer authors film-start location/custody/visibility. Preserve complete human directions and original story. This fallible source-bound inventory grants no semantic or pixel approval.' },
  { role: 'user', content: JSON.stringify({ ...source.source, ...source.authority, sourceFingerprint: source.sourceFingerprint,
    proposedRegistry, inventoryAuthority: { semanticApproval: false, pixelApproval: false },
    completeCurrentEvents: clone(source.story.beats.filter(event => (event.locationId || '') === source.task.locationId)) }) }];
  return boundedScope('coverage', source, schema, identityMessages(withAuthority(messages, source), contract), contextTokens, 2400,
    { proposedRegistry, retainedIdentities: contract.retainedIdentities, newIdentityIds: contract.newIdentityIds,
      maxActiveProps: contract.maxActiveProps, maxCalls: 2, structuralOutputRetries: 1 });
}

export function normalizeDirectorNarrativePropCoverage(value, scope) {
  validateLocalAiOutput(value, scope.schema);
  const causalProps = decodeNativeIdentities(value, scope);
  const registry = normalizeDirectorStoryCausalProps({ causalProps }, scope.story, scope.task, { worlds: scope.worlds });
  const eventUsage = Object.fromEntries(scope.source.events.map(event => [event.id, []]));
  for (const prop of Object.values(value.causalProps)) {
    if (prop === null) continue;
    const id = prop.id;
    // The runtime's JSON schema validator does not enforce uniqueItems.
    if (new Set(prop.usedByEventIds).size !== prop.usedByEventIds.length) throw invalid('Object ' + id + ': select each supplied local event once.');
    for (const eventId of prop.usedByEventIds) eventUsage[eventId].push(id);
  }
  const coverage = { version: 1, scope: 'source-object-coverage', sourceFingerprint: scope.sourceFingerprint,
    registryFingerprint: hash({ props: registry.props.map(prop => fields(prop, ['id', 'description'])), evidence: registry.evidence, roles: registry.roles }),
    eventUsage, originalReply: clone(value), semanticApproval: false, pixelApproval: false };
  return { registry, coverage };
}

export function directorNarrativePropOutputCorrectionScope(scope, rejectedReply, reason) {
  if (!['extraction', 'coverage'].includes(scope?.stage) || !scope.schema || !scope.authority
    || typeof reason !== 'string' || !reason.trim()) throw new TypeError('Correct only a rejected narrative inventory response with its complete source scope and reason.');
  const identityCorrection = 'Independently curate physical identities, roles, origins and event usage in the eight physical record slots; use null for an unused slot. Select each retained or new id at most once. Identity namespace candidates need no objects. Source details can remain in the unchanged event and object depiction without a separate physical custody unit. Choose by source-supported physical role, not names; do not merge independent objects or edit source to satisfy the limit.';
  const outputCorrection = { reason, ...(rejectedReply !== undefined ? { rejectedReply: clone(rejectedReply) } : {}),
    instruction: 'This is a rejected machine inventory response, not a new story or human direction. Independently reconsider the complete response against every original event and its chronology. Return the complete corrected response in the same schema, preserving source and existing physical identities. '
      + identityCorrection + ' No selection grants semantic or pixel approval.' };
  const payload = { ...clone(scope.payload), outputCorrection };
  const messages = [scope.messages[0], { role: 'user', content: JSON.stringify(payload) }];
  return boundedScope(scope.stage, scope, scope.schema, messages, scope.contextTokens, scope.maxTokens,
    { outputCorrection, maxCalls: 1, structuralOutputRetries: 0 });
}

export function directorNarrativePropStartScope(project, task, registry, { worlds = [], contextTokens = 8192, authorityProject = project, allocation } = {}) {
  const source = sourceScope(project, task, worlds, { authorityProject, allocation });
  identityWire(registry, source);
  const stateScope = directorPropStartStateScope(project, source.story, source.task, registry, { worlds, contextTokens, reviewRegistry: false });
  const schema = directorPropStartStateSchema(stateScope), messages = withAuthority(directorPropStartStateMessages(project, source.story, stateScope), source);
  return boundedScope('film-start-state', source, schema, messages, contextTokens, stateScope.maxTokens, { stateScope });
}

export function normalizeDirectorNarrativePropStartStates(value, scope) {
  validateLocalAiOutput(value, scope.schema);
  return normalizeDirectorPropStartStates(value, scope.stateScope);
}
