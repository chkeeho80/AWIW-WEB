import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { validateLocalAiOutput } from './local-ai-runtime.mjs';
import { directorShotScheduleSchema } from './director-shot-timeline.mjs';

const clone = value => structuredClone(value);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const record = properties => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) });
const text = { type: 'string', maxLength: 140, pattern: '^[^"\\\\\\x00-\\x1f]{0,140}$' };
const invalid = message => Object.assign(new Error(message), { statusCode: 422, code: 'director_event_performance_invalid', retryableOutput: true });
const basis = (input, context) => hash({ version: 1, input, context });
function creative(input, context) {
  if (input.creativeSourceTiming !== true || context.productionTimingAuthority?.scope !== 'expanded-production-event')
    throw new TypeError('Performance-first drafting belongs to the expanded creative event path.');
}
function expanded(schema, definitions) {
  return schema.$ref ? clone(definitions[schema.$ref.slice(8)]) : clone(schema);
}
function reachableDefinitions(schema, definitions = {}) {
  const selected = new Set();
  const visit = value => {
    if (!value || typeof value !== 'object') return;
    if (typeof value.$ref === 'string' && value.$ref.startsWith('#/$defs/')) {
      const name = value.$ref.slice(8);
      if (!Object.hasOwn(definitions, name)) throw new TypeError('Keep every referenced native output definition.');
      if (!selected.has(name)) { selected.add(name); visit(definitions[name]); }
    }
    for (const key of ['properties', 'patternProperties', 'dependentSchemas'])
      for (const child of Object.values(value[key] || {})) visit(child);
    for (const key of ['items', 'additionalProperties', 'not', 'if', 'then', 'else']) visit(value[key]);
    for (const key of ['oneOf', 'anyOf', 'allOf', 'prefixItems']) for (const child of value[key] || []) visit(child);
  };
  visit(schema);
  if (selected.size) schema.$defs = Object.fromEntries([...selected].map(name => [name, clone(definitions[name])]));
  return schema;
}
export function directorEventPerformanceSchema(input) {
  const physical = directorShotScheduleSchema(input), actorSchemas = physical.properties.windows.items.properties.actors.properties;
  const fields = Object.fromEntries(['sourceRoles', 'sourceWindows'].filter(key => physical.properties[key])
    .map(key => [key, clone(physical.properties[key])]));
  fields.windows = { type: 'array', minItems: 4, maxItems: 4, items: record({ sceneActivity: clone(text),
    actors: record(Object.fromEntries(Object.entries(actorSchemas).map(([id, schema]) => [id,
      clone(expanded(schema, physical.$defs).properties.performance)]))) }) };
  fields.dialogueWindows = clone(physical.properties.dialogueWindows);
  return reachableDefinitions(record(fields), physical.$defs);
}

// This is a declared task projection, not an exact sharing codec. Remove only
// known automatic preparation/failed drafts; preserve unknown source/human keys.
function freshPayload(messages, archiveRef, { performer = false } = {}) {
  const allOmitted = [];
  const users = messages.filter(message => message.role === 'user').map(message => {
    const data = JSON.parse(message.content), current = data.CURRENT, context = data.completeContext;
    const omitted = [];
    const remove = (object, key, path) => {
      if (object && Object.hasOwn(object, key)) { delete object[key]; omitted.push(path + '/' + key); }
    };
    if (performer) {
      for (const key of ['propDefinitions', 'sourceOwnedPropPresence', 'authorOpeningProps', 'physicalSchedule']) remove(current, key, '/CURRENT');
      if (!current?.inheritedStart) remove(current, 'startingState', '/CURRENT');
      for (const key of ['preparedOpeningProposal', 'preparedPropStateProposals']) remove(context, key, '/completeContext');
      remove(context?.location, 'description', '/completeContext/location');
      for (const key of ['layout', 'axis', 'cameraSide', 'props']) remove(context?.preparedSet, key, '/completeContext/preparedSet');
    }
    for (const key of ['failedContract', 'rejectedCandidate', 'rejectedFindings']) remove(context?.automaticRepair, key, '/completeContext/automaticRepair');
    allOmitted.push(...omitted);
    return { ...message, content: JSON.stringify(data) };
  });
  users.push({ role: 'user', content: JSON.stringify({ writerTaskArchive: {
    scope: 'operation-local-canonical-input-not-transmitted-in-full', archiveRef: clone(archiveRef),
    omittedWriterPaths: allOmitted, semanticApproval: false, pixelApproval: false,
  } }) });
  return users;
}
const performerInstruction = `Write an unapproved timed performance draft for only the complete allocated currentEvent. Return the supplied JSON schema.
Full current source, exact speech and human directions determine this event; human instructions take priority. Identity describes who may appear, not a duty to act. Four windows are consecutive parts of this event: advance its activity/change or sustain an ongoing condition and its reached result. Stillness is valid.
Write each actor performance as one complete short clause within its bound, normally 8–16 words, or empty for a nonperforming row. sceneActivity supplies source-grounded environment activity independently of cast and may be empty. Allocate every unchanged cue and dialogue occurrence using their exact selectors and speech order. Classify cue meaning with fallible sourceRoles; descriptions need not become new actions.
established-condition is already true setting, appearance or ongoing state; performed-event is an action, reaction or state change occurring in this event; camera-direction explicitly directs the view or reveal; opening-cue and closing-cue explicitly direct opening or terminal presentation. A window END or event result records its resulting scene/state and does not itself mean closing presentation. Classify a cue combining a condition with performed change as performed-event, and anchor each role evidence in that complete unchanged cue.
Accepted incoming facts and human-authored contracts remain exact. Focused automaticRepair.findings supplies independent fallible repair advice, never new source or approval. Correct the actual proposed realization rather than repeating rejected performances. Global preparation and complete failed drafts remain in the linked operation-local archive. This stage writes no physical ledger, camera or final Plan. Its complete draft and subsequent physical realization require independent meaning review.`;
export function directorEventPerformanceMessages(messages, input, context, archiveRef) {
  creative(input, context);
  const payloads = freshPayload(messages, archiveRef, { performer: true });
  return [{ role: 'system', content: performerInstruction }, ...payloads];
}
export function normalizeDirectorEventPerformance(value, input, context) {
  creative(input, context); validateLocalAiOutput(value, directorEventPerformanceSchema(input));
  const speech = Object.values(value.dialogueWindows);
  if (speech.some((window, index) => index && window < speech[index - 1]))
    throw invalid('Keep every exact spoken occurrence in its supplied order.');
  const draft = { version: 1, scope: 'unapproved-current-event-performance', sourceDigest: basis(input, context),
    raw: clone(value), semanticApproval: false, pixelApproval: false };
  draft.proposalDigest = hash(draft); return draft;
}
function currentPerformance(draft, input, context) {
  const normalized = normalizeDirectorEventPerformance(draft?.raw, input, context);
  if (!isDeepStrictEqual(normalized, draft)) throw invalid('Bind the complete unchanged performance draft to current source, human directions and accepted incoming facts.');
  return draft.raw;
}
export function directorEventPhysicsSchema(input) {
  const physical = directorShotScheduleSchema(input), window = clone(physical.properties.windows.items);
  window.properties.actors = record(Object.fromEntries(Object.entries(window.properties.actors.properties).map(([id, value]) => {
    const schema = expanded(value, physical.$defs);
    delete schema.properties.performance; schema.required = schema.required.filter(key => key !== 'performance');
    return [id, schema];
  })));
  const schema = record({ ...Object.fromEntries(['connection', 'openingPlacements', 'openingProps'].filter(key => physical.properties[key])
    .map(key => [key, clone(physical.properties[key])])),
    windows: record(Object.fromEntries([0, 1, 2, 3].map(index => [String(index), clone(window)]))) });
  return reachableDefinitions(schema, physical.$defs);
}
const physicsInstruction = `Interpret the exact fixed, unapproved four-window performance draft as physical states for only the allocated current event. Return the physics-only JSON. The app inserts every performance, sceneActivity and timing selector unchanged afterward; choose states, not new performance or timing.
Full source and literal human directions are authority. boundPerformanceDraft is fallible proposed staging, not source. Registry descriptions identify objects/geometry, not extra actions. Each indexed END records that window's performance and carries into next START. Preserve actual accepted previous END at time zero; otherwise compose its ready-to-act opening from current source/human directions.
in-scene and offscreen mean physically present; not-yet-entered and exited mean physically absent. Identity registration alone establishes neither presence nor performance. Body orientation differs from attention; concise complete position/travel/pose states record actual consequences.
ownerId means physically holding, carrying or wearing an object; resting against, sitting on, touching or standing beside a fixture is not custody. Nonexistent objects have no holder and cannot be physically visible. Visibility records concealment/offscreen presence, not brightness or emission. Illumination or framing alone does not create/destroy objects. Unchanged objects persist.
Focused independent repair advice is fallible, never source or approval. Full failed history remains archived outside this writer. Independent timed review judges the reconstructed proposed actions and physical states together; no structural result grants Plan/pixel approval.`;
export function directorEventPhysicsMessages(messages, draft, input, context, archiveRef) {
  creative(input, context); currentPerformance(draft, input, context);
  const users = freshPayload(messages, archiveRef).map((message, index, all) => {
    if (index !== all.length - 1) return message;
    const data = JSON.parse(message.content);
    data.boundPerformanceDraft = clone(draft);
    return { ...message, content: JSON.stringify(data) };
  });
  return [{ role: 'system', content: physicsInstruction }, ...users];
}
export function directorEventPhysicsReply(value, draft, input, context) {
  const proposed = currentPerformance(draft, input, context);
  validateLocalAiOutput(value, directorEventPhysicsSchema(input));
  const original = directorShotScheduleSchema(input);
  const reply = Object.fromEntries(['connection', 'openingPlacements', 'openingProps'].filter(key => original.properties[key])
    .map(key => [key, clone(value[key])]));
  for (const key of ['sourceRoles', 'sourceWindows', 'dialogueWindows']) if (original.properties[key]) reply[key] = clone(proposed[key]);
  reply.windows = [0, 1, 2, 3].map(index => ({ sceneActivity: proposed.windows[index].sceneActivity,
    actors: Object.fromEntries(Object.entries(value.windows[String(index)].actors).map(([id, state]) => [id, {
      performance: proposed.windows[index].actors[id], ...clone(state),
    }])), propChanges: clone(value.windows[String(index)].propChanges) }));
  validateLocalAiOutput(reply, directorShotScheduleSchema(input, { sceneActivity: true }));
  return reply;
}
