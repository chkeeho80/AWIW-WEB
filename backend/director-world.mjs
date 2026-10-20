import { createHash } from 'node:crypto';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fields = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
const invalid = message => Object.assign(new Error(message), { statusCode: 422, retryableOutput: true });
const record = properties => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) });
const string = maxLength => ({ type: 'string', minLength: 1, maxLength });
const kinds = ['movable-object', 'worn-object', 'articulated-fixture'];
const origins = ['already-present-at-film-start', 'physically-created-later-on-camera'];
const sourceFields = ['description', 'cause', 'result'];
const identity = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value);
const english = (value, max, label) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || !/[A-Za-z]{2}/.test(value)
    || /[\x00-\x08\x0b\x0c\x0e-\x1f\u3131-\uD79D\u4e00-\u9fff]/u.test(value)) throw invalid(`Write the complete English ${label} within ${max} characters. Nothing is truncated.`);
  return value.trim();
};
const exactRecord = (value, keys, label) => {
  if (!object(value) || Object.keys(value).length !== keys.length || keys.some(key => !(key in value))) throw invalid('Return only the complete ' + label + ' fields.');
};
function localEvents(story, task) {
  const narrative = story?.pipeline === 'narrative-first-v1';
  const groupId = 'world_' + createHash('sha256').update(narrative ? task?.locationId || '' : JSON.stringify(task?.locationId || '')).digest('hex').slice(0, 16);
  if (!story || story.mode === 'script' && !narrative || !task || task.id !== groupId || task.groupId !== groupId
    || task.locationId && !(story.locations || []).some(location => location.id === task.locationId)) throw invalid('Extract props only for an application-assigned automatic story location.');
  return (story.beats || []).filter(beat => (beat.locationId || '') === task.locationId);
}
const previousProps = worlds => worlds.flatMap(world => world.props || []);
const availableSourceFields = event => sourceFields.filter(field => typeof event[field] === 'string' && event[field].trim());
const independentUnitInstruction = 'Register independent physical state units, never both an ensemble/collection and the same separately manipulated members. If a jacket is removed from a three-piece suit, register that jacket and other actual manipulated garments separately; the complete suit appearance remains in canonical character material, not a second overlapping always-worn prop. An intact ensemble with no separately registered member can be one unit. A container and its contents, or a fixture and its released object, remain distinct objects. Do not infer relationships from names alone, merge members, remove causal objects or change events to resolve an overlap.';
function retainedIdentityContracts(events, repair) {
  return (repair.registry?.props || []).map(prop => {
    const role = repair.registry.roles?.find(item => item.propId === prop.id), source = repair.registry.evidence?.find(item => item.propId === prop.id);
    const event = events.find(item => item.id === source?.eventId);
    return { id: prop.id, kind: role?.kind, origin: role?.origin, sourceEvidenceChoices: availableSourceFields(event)
      .filter(field => event[field] === source?.quote).map(field => ({ eventId: event.id, field })) };
  });
}
function sourceEvidenceSchema(events) {
  const branches = events.filter(event => availableSourceFields(event).length).map(event => record({
    eventId: { type: 'string', enum: [event.id] }, field: { type: 'string', enum: availableSourceFields(event) },
  }));
  const schema = branches.length ? { oneOf: branches } : record({ eventId: { type: 'string', enum: [''] }, field: { type: 'string', enum: [''] } });
  return { ...schema, description: 'Select the original local event and its actual description, cause or result field supporting this object. The application copies that entire immutable source field; do not generate a quotation.' };
}

export function directorStoryCausalPropSchema(story, task) {
  const events = localEvents(story, task);
  const propBranch = (origin, exists) => record({
    id: { ...string(80), pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' },
    description: { ...string(180), description: 'One independent inanimate physical state unit, not an ensemble duplicated alongside its members. Preserve appearance and source-supported physical attachment/support, separately from mutable location; container and contents remain distinct.' },
    kind: { type: 'string', enum: kinds, description: 'movable-object: an unattached whole item physically carryable. worn-object: an object worn by cast. articulated-fixture: an attached set object or structure with a moving part; contact or movement of that part does not transfer custody of the whole fixture.' },
    origin: { type: 'string', enum: [origin], description: exists
      ? 'This object physically exists before the first film action, including hidden contents. Inventing an object while writing fiction does not create it on camera; discovery/reveal/retrieval uses this branch.'
      : 'An explicit later action physically manufactures, forms or creates this object on camera. It does not exist at film start. Fictional invention, discovery/reveal/retrieval are not physical creation.' },
    sourceEvidence: sourceEvidenceSchema(events),
  });
  return record({ causalProps: { type: 'array', maxItems: events.length ? 8 : 0, items: {
    oneOf: [propBranch(origins[0], true), propBranch(origins[1], false)],
  } } });
}

export function directorStoryCausalPropMessages(project, story, task, correction, { worlds = [], registryRepair } = {}) {
  const events = localEvents(story, task);
  const timeline = story.beats || [], lastLocal = timeline.reduce((last, event, index) => events.includes(event) ? index : last, -1);
  const eventFields = ['id', 'description', 'cause', 'result', 'characterIds', 'locationId'];
  const precedingEvents = timeline.filter((event, index) => index < lastLocal && !events.includes(event));
  const actorIds = new Set([...events, ...precedingEvents].flatMap(event => event.characterIds || []));
  return [{ role: 'system', content: 'Extract distinct causal interaction objects for the complete current-location events as causalProps JSON; do not rewrite geometry or story. Read EVERY event description/cause/result and the full ending. Register tangible inanimate units needing physical existence, location, attachment or custody to stage an event. Directing retains illumination, reflection and expressive changes in the complete events; visual conditions have no object custody or physical creation. Include tangible supports/emitters for source-supported physical interaction, choosing by physical role rather than names. Retain independent objects for movement, possession, reveal, creation, removal and manipulated mechanisms. Each portable/revealed object needs its OWN stable ID/state; containers or attached mechanisms and their independent contents are separate. Prioritize movable, hidden and worn objects. Choose kind by physical role: movable-object is a carryable unattached whole item; worn-object is worn by cast; articulated-fixture is an attached structure with a causally manipulated moving part. Contact or movement of an attached part does not transfer custody of the whole fixture. Preserve the attachment/support implied by the complete source; do not invent detachment. Stable scenery without manipulation remains geometry; glancing at it adds no prop. Cast people/animals/body parts are not props. Add no events, contents or appearances beyond staging the stated object; keep ambiguous observed clothing/wrapping uncertain rather than inventing restraint/traps. Return sourceEvidence selecting one known local eventId and field description, cause or result whose complete facts establish participation. The application resolves the complete immutable original field in its original language. Do not author quotes or old eventId/evidence fields. A valid selector is source provenance, not permission to invent an object, origin or event. Write concise English appearance and source-supported attachment/support separately from mutable location. Determine origin from full chronology: already-present-at-film-start includes existing contents later found, revealed or retrieved. physically-created-later-on-camera requires an explicit event physically making/forming that exact object; fictional invention is not physical creation; merely placing an existing key, picking up, receiving, introducing or discovering it never qualifies. Select evidence establishing object and origin. Return no initialState, exists, location, holder or visibility guesses: an independent reviewer reconstructs film-start states before admission. Shared objects retain EXACT prior IDs, descriptions and film-start existence across locations; travel/possession does not recreate them. Use short meaningful IDs. Another writer builds landmarks; keep the registry complete without background padding. Return at most eight distinct objects; if events need more, the unapproved narrative requires simplification; never merge objects or delete facts.' },
  { role: 'user', content: JSON.stringify({ causalPropTask: { id: task.id, locationId: task.locationId },
    independentUnitInstruction,
    events: events.map(event => fields(event, eventFields)),
    ...(precedingEvents.length ? { filmStartEvent: fields(timeline[0], eventFields), precedingEvents: precedingEvents.map(event => fields(event, eventFields)),
      chronology: timeline.filter((event, index) => index <= lastLocal).map(event => event.id),
      initialStateInstruction: 'Reconstruct state before filmStartEvent, NOT before the first current-location event. precedingEvents are complete earlier events in other places and establish prior pickups, transfers and creation. Extract only objects supported by events; cite local evidence. Preserve an already registered shared object’s exact film-start state.' } : {}),
    endingPrompt: story.endingPrompt, objective: story.continuity?.objective,
    cast: (story.characters || []).filter(actor => actorIds.has(actor.id)).map(actor => fields(actor, ['id', 'name'])),
    previouslyBuiltProps: previousProps(worlds).map(prop => ({ ...fields(prop, ['id', 'description']), initialState: {
      ...fields(prop.initialState, ['exists', 'location', 'visibility']), heldBy: prop.initialState.ownerId } })),
    ...(registryRepair ? { rejectedRegistry: { ...structuredClone(registryRepair),
      retainedIdentityContracts: retainedIdentityContracts(events, registryRepair),
      instruction: 'This is a rejected machine registry and independent identity review, not a human story change. Resolve only the identified overlapping or duplicate units. Preserve all independent member/unaffected IDs, exact descriptions, kind, origin and sourceEvidence. For every retained ID copy kind and origin EXACTLY from retainedIdentityContracts and select one of its exact sourceEvidenceChoices; do not reclassify a movable-object as worn-object or change existence to repair identity. An independent verdict row remains mandatory even if a duplicate row lists it as related; preserve separate members. For actual duplicate aliases retain at least one existing identity. Keep complete original events, canonical appearances and accepted prior film-start states. Never return an empty registry to evade review.' } } : {}),
    ...(correction ? { correction } : {}),
  }) }];
}

const textTokens = value => {
  let ascii = 0, unicode = 0;
  for (const character of String(value)) character.codePointAt(0) < 128 ? ascii++ : unicode += Math.max(2, Math.ceil(Buffer.byteLength(character) / 2));
  return Math.ceil(ascii / 3 + unicode);
};
export function directorStoryCausalPropScope(project, story, task, { worlds = [], contextTokens = 8192, maxTokens = 1800, registryRepair } = {}) {
  if (!Number.isSafeInteger(contextTokens) || contextTokens < 2048 || !Number.isSafeInteger(maxTokens) || maxTokens < 900 || maxTokens > 2400 || maxTokens >= contextTokens) throw new TypeError('Choose valid causal prop extraction context and output limits.');
  const messages = directorStoryCausalPropMessages(project, story, task, undefined, { worlds, registryRepair });
  const inputTokens = messages.reduce((sum, message) => sum + textTokens(message.content) + 16, 0);
  const inputBudget = contextTokens - maxTokens - textTokens(JSON.stringify(directorStoryCausalPropSchema(story, task))) - 512;
  if (inputTokens > inputBudget) throw Object.assign(new Error(`The complete current-location events and ending do not fit the ${contextTokens}-token causal prop extractor. Nothing was truncated.`), { statusCode: 413, code: 'director_causal_prop_context_too_large' });
  return { ...structuredClone(task), contextTokens, maxTokens, inputTokens, inputBudget };
}

export function normalizeDirectorStoryCausalProps(value, story, task, { worlds = [], registryRepair } = {}) {
  const events = localEvents(story, task), cast = (story.characters || []).map(actor => actor.id), locations = (story.locations || []).map(location => location.id), prior = previousProps(worlds);
  exactRecord(value, ['causalProps'], 'causal prop extraction');
  if (!Array.isArray(value.causalProps) || value.causalProps.length > 8 || !events.length && value.causalProps.length) throw invalid('Return at most eight distinct objects supported by this location’s events.');
  const ids = new Set(), evidence = [], roles = [];
  const props = value.causalProps.map(prop => {
    exactRecord(prop, ['id', 'description', 'kind', 'origin', 'sourceEvidence'], 'causal prop identity and origin');
    if (!identity(prop.id)) throw invalid('Prop ' + JSON.stringify(prop.id) + ': use one short alphanumeric object ID with optional underscores or hyphens.');
    if (ids.has(prop.id)) throw invalid('Prop ' + prop.id + ': this ID occurs more than once. Keep each distinct interaction object under its own ID.');
    if (cast.includes(prop.id)) throw invalid('Prop ' + prop.id + ': this ID identifies a living cast member. Register only the separate inanimate object, never the actor or body part.');
    if (locations.includes(prop.id)) throw invalid('Prop ' + prop.id + ': this ID already identifies story location ' + prop.id + '. Use a distinct object ID. If that location is actually furniture or a zone inside another set, the narrative must correct its physical location assignments rather than treating the furniture as another room.');
    if (!kinds.includes(prop.kind)) throw invalid('Prop ' + prop.id + ': choose movable-object, worn-object or articulated-fixture for kind. Stable furniture and scenery remain fixed geometry unless their moving mechanism is manipulated.');
    if (!origins.includes(prop.origin)) throw invalid('Prop ' + prop.id + ': choose origin already-present-at-film-start or physically-created-later-on-camera. Discovery and pickup are not physical creation.');
    ids.add(prop.id);
    exactRecord(prop.sourceEvidence, ['eventId', 'field'], 'immutable source evidence selector');
    const event = events.find(event => event.id === prop.sourceEvidence.eventId), field = prop.sourceEvidence.field;
    if (!event || !availableSourceFields(event).includes(field)) throw invalid('Prop ' + prop.id + ': choose a known current-location sourceEvidence.eventId and one of its nonempty description, cause or result fields. The application never searches another event or rewrites the selected source.');
    const quote = event[field];
    const description = english(prop.description, 180, 'prop appearance'), established = prior.find(item => item.id === prop.id);
    if (established && established.description !== description) throw invalid('Reuse the exact previously built appearance for prop ' + prop.id + '.');
    const exists = prop.origin === origins[0];
    if (established) {
      exactRecord(established.initialState, ['exists', 'location', 'ownerId', 'visibility'], 'previously accepted film-start physical prop state');
      if (established.initialState.exists !== exists) throw invalid('Prop ' + prop.id + ': its origin must preserve the complete previously registered film-start state, including existence. A later pickup or location transfer is not physical creation.');
    }
    // New identities have no accepted spatial/custody state yet. This explicit
    // provisional record is transport for the mandatory independent state
    // writer, never permission to admit these placeholder fields into a film.
    const initialState = established ? structuredClone(established.initialState) : {
      exists, location: 'Pending independent film-start physical-state review', ownerId: '', visibility: 'offscreen',
    };
    evidence.push({ propId: prop.id, eventId: event.id, quote }); roles.push({ propId: prop.id, kind: prop.kind, origin: prop.origin });
    return { id: prop.id, description, initialState };
  });
  if (registryRepair) validateRegistryRepair({ props, evidence, roles }, registryRepair, prior);
  return { props, evidence, roles };
}

function validateRegistryRepair(registry, repair, prior) {
  const { props, evidence, roles } = registry;
  const original = repair.registry?.props, checks = repair.review?.checks;
  if (!Array.isArray(original) || !Array.isArray(checks) || checks.length !== original.length
    || new Set(checks.map(check => check.propId)).size !== original.length
    || checks.some(check => !original.some(prop => prop.id === check.propId))) throw invalid('A focused registry repair needs its complete rejected objects and exact independent review coverage.');
  const aggregateIds = new Set(checks.filter(check => check.verdict === 'aggregate-overlap').map(check => check.propId));
  const duplicateGroups = checks.filter(check => check.verdict === 'duplicate').map(check => new Set([check.propId, ...check.relatedPropIds]));
  const required = new Set(original.filter(prop => !['aggregate-overlap', 'duplicate'].includes(checks.find(check => check.propId === prop.id).verdict)
    || prior.some(item => item.id === prop.id)).map(prop => prop.id));
  for (const check of checks.filter(check => check.verdict === 'aggregate-overlap')) {
    if (!check.relatedPropIds.length || check.relatedPropIds.some(id => !original.some(prop => prop.id === id) || aggregateIds.has(id))) throw invalid('An aggregate repair must identify its actual separate nonaggregate member IDs before it can change that generated registry.');
    for (const id of check.relatedPropIds) required.add(id);
  }
  for (const id of required) if (!props.some(prop => prop.id === id)) throw invalid('Focused registry repair must preserve independent member/unaffected prop ' + id + '. Do not delete a causal object to evade the rejected overlap.');
  for (const group of duplicateGroups) if (![...group].some(id => props.some(prop => prop.id === id))) throw invalid('Focused registry repair must retain at least one original identity for duplicate objects ' + [...group].join(', ') + '. Do not remove the actual object.');
  for (const prop of props) {
    const accepted = original.find(item => item.id === prop.id);
    if (accepted && accepted.description !== prop.description) throw invalid('Focused registry repair must preserve exact observed appearance for retained prop ' + prop.id + '. Resolve identity granularity without rewriting the object.');
    if (accepted) {
      const originalRole = repair.registry.roles?.find(item => item.propId === prop.id), role = roles.find(item => item.propId === prop.id);
      const originalEvidence = repair.registry.evidence?.find(item => item.propId === prop.id), source = evidence.find(item => item.propId === prop.id);
      if (!originalRole || role.kind !== originalRole.kind || role.origin !== originalRole.origin
        || !originalEvidence || source.eventId !== originalEvidence.eventId || source.quote !== originalEvidence.quote) throw invalid('Focused registry repair must preserve the retained prop ' + prop.id + ' role, film-start existence origin and exact immutable source evidence. Identity overlap does not authorize changing its physical chronology or source facts.');
    }
  }
}
