import { directorStoryCausalPropMessages } from './director-world.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const invalid = message => Object.assign(new Error(message), { statusCode: 422, retryableOutput: true });
const record = properties => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) });
const origins = ['already-present-at-film-start', 'physically-created-later-on-camera'];
const kinds = ['movable-object', 'worn-object', 'articulated-fixture'];
const visibilities = ['visible', 'hidden', 'offscreen'];
const exact = (value, keys, label) => {
  if (!object(value) || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) throw invalid('Return only the complete ' + label + ' fields.');
};
const english = (value, maximum, label) => {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum || !/[A-Za-z]{2}/.test(value)
    || /[\x00-\x08\x0b\x0c\x0e-\x1f\u3131-\uD79D\u4e00-\u9fff]/u.test(value)) throw invalid(`Write the complete English ${label} within ${maximum} characters. Nothing is truncated.`);
  return value.trim();
};
const textTokens = value => {
  let ascii = 0, unicode = 0;
  for (const character of String(value)) character.codePointAt(0) < 128 ? ascii++ : unicode += Math.max(2, Math.ceil(Buffer.byteLength(character) / 2));
  return Math.ceil(ascii / 3 + unicode);
};

function registryFacts(registry, source) {
  if (!object(registry) || !Array.isArray(registry.props) || !Array.isArray(registry.evidence) || !Array.isArray(registry.roles)
    || registry.props.length > 8) throw invalid('Choose the complete extracted causal prop registry, with at most eight distinct props, evidence and roles.');
  const ids = new Set(), events = new Map(source.events.map(event => [event.id, event]));
  const facts = registry.props.map(prop => {
    if (!object(prop) || typeof prop.id !== 'string' || !prop.id || ids.has(prop.id)) throw invalid('Keep every extracted prop identity exactly once before assigning film-start state.');
    ids.add(prop.id);
    const role = registry.roles.filter(item => item?.propId === prop.id), evidence = registry.evidence.filter(item => item?.propId === prop.id);
    if (role.length !== 1 || evidence.length !== 1 || !kinds.includes(role[0].kind) || !origins.includes(role[0].origin)) throw invalid('Prop ' + prop.id + ': preserve its one extracted role, origin and source evidence.');
    if (!events.has(evidence[0].eventId) || typeof evidence[0].quote !== 'string' || !evidence[0].quote
      || !['description', 'cause', 'result'].some(key => events.get(evidence[0].eventId)[key]?.includes(evidence[0].quote))) throw invalid('Prop ' + prop.id + ': retain its accepted exact original local-event evidence.');
    return { id: prop.id, description: english(prop.description, 180, 'prop appearance'), kind: role[0].kind, origin: role[0].origin,
      existsAtFilmStart: role[0].origin === origins[0], eventId: evidence[0].eventId, quote: evidence[0].quote };
  });
  if (registry.evidence.length !== facts.length || registry.roles.length !== facts.length
    || [...registry.evidence, ...registry.roles].some(item => !ids.has(item?.propId))) throw invalid('Preserve exact known-prop coverage in the extracted evidence and roles.');
  return facts;
}

function rejectedStateContext(project, task, review) {
  if (review === undefined) return undefined;
  exact(review, ['story', 'checks'], 'rejected state review');
  const previous = review.story;
  if (!object(previous) || previous.mode === 'script' || !Array.isArray(previous.beats)
    || !Array.isArray(previous.continuity?.groups) || !Array.isArray(review.checks) || !review.checks.length) {
    throw invalid('Provide the immediately rejected automatic story and its complete failed prop_coverage checks.');
  }
  const criterionChecks = review.checks.map(check => {
    exact(check, ['criterion', 'passed', 'evidence', 'correction'], 'rejected prop coverage check');
    if (check.criterion !== 'prop_coverage' || check.passed !== false) throw invalid('Rejected state context contains only complete failed prop_coverage checks.');
    english(check.evidence, 240, 'rejected state evidence'); english(check.correction, 400, 'rejected state correction');
    return structuredClone(check);
  });
  // Location identity is exact. Historical prop IDs are preserved even when
  // the next narrative renamed them; they never become current registry IDs.
  const matching = previous.continuity.groups.filter(group => group.locationId === task.locationId);
  const worlds = matching.map(group => {
    if (typeof group.id !== 'string' || !Array.isArray(group.props)) throw invalid('Keep the complete previous rejected world and prop states.');
    return { id: group.id, locationId: group.locationId, props: group.props.map(prop => {
      exact(prop, ['id', 'description', 'initialState'], 'rejected prop');
      exact(prop.initialState, ['exists', 'location', 'ownerId', 'visibility'], 'rejected prop initial state');
      if (typeof prop.id !== 'string' || !prop.id || typeof prop.initialState.exists !== 'boolean'
        || typeof prop.initialState.ownerId !== 'string' || !visibilities.includes(prop.initialState.visibility)) throw invalid('Keep each complete rejected prop identity and physical state.');
      english(prop.description, 180, 'rejected prop appearance'); english(prop.initialState.location, 100, 'rejected prop location');
      return structuredClone(prop);
    }) };
  });
  const source = matching.length ? JSON.parse(directorStoryCausalPropMessages(project, previous, task)[1].content) : undefined;
  return { storyFingerprint: typeof previous.fingerprint === 'string' ? previous.fingerprint : '', criterionChecks, worlds,
    filmStartEventId: source ? (source.chronology || source.events.map(event => event.id))[0] || '' : '',
    chronology: source ? source.chronology || source.events.map(event => event.id) : [], events: source?.events || [],
    ...(source?.precedingEvents?.length ? { precedingEvents: source.precedingEvents } : {}),
    ...(source ? { cast: source.cast } : { applicability: 'No exact previous locationId matches this task. These historical checks do not establish current object aliases or states.' }) };
}

export function directorPropStartStateScope(project, story, task, registry, { worlds = [], contextTokens = 8192, maxTokens, reviewRegistry = false, rejectedStateReview } = {}) {
  if (typeof reviewRegistry !== 'boolean') throw new TypeError('Choose whether this physical-state pass also reviews registry identities.');
  // Reuse the extractor's complete event selection, never its current state
  // guesses. Prior world states alone are already accepted application facts.
  const source = JSON.parse(directorStoryCausalPropMessages(project, story, task, undefined, { worlds })[1].content);
  const props = registryFacts(registry, source), known = new Set(props.map(prop => prop.id));
  const prior = new Map();
  for (const prop of source.previouslyBuiltProps || []) {
    if (!known.has(prop.id)) continue;
    const state = prop.initialState;
    if (!object(state) || typeof state.exists !== 'boolean' || typeof state.heldBy !== 'string'
      || !visibilities.includes(state.visibility)) throw invalid('Prop ' + prop.id + ': the accepted prior film-start state is incomplete.');
    const accepted = { propId: prop.id, exists: state.exists, holderId: state.heldBy,
      location: english(state.location, 100, 'accepted film-start prop location'), visibility: state.visibility };
    if (props.find(item => item.id === prop.id).existsAtFilmStart !== accepted.exists) throw invalid('Prop ' + prop.id + ': its extracted origin conflicts with the accepted prior film-start existence. Keep the prior origin and state.');
    if (prior.has(prop.id) && JSON.stringify(prior.get(prop.id)) !== JSON.stringify(accepted)) throw invalid('Prop ' + prop.id + ': accepted prior worlds disagree about its film-start state. Resolve the conflict without overwriting either state.');
    prior.set(prop.id, accepted);
  }
  const chronology = source.chronology || source.events.map(event => event.id);
  const actorIds = new Set([...(source.cast || []).map(actor => actor.id), ...[...prior.values()].map(state => state.holderId).filter(Boolean)]);
  const cast = (story.characters || []).filter(actor => actorIds.has(actor.id)).map(({ id, name }) => ({ id, name }));
  if (cast.length !== actorIds.size) throw invalid('A film-start holder must identify a known living cast member.');
  const rejectedReview = rejectedStateContext(project, task, rejectedStateReview);
  const payload = { stateTask: { id: task.id, locationId: task.locationId }, filmStartEventId: chronology[0] || '', chronology,
    events: source.events, ...(source.precedingEvents?.length ? { precedingEvents: source.precedingEvents } : {}),
    ...(source.endingPrompt !== undefined ? { endingPrompt: source.endingPrompt } : {}),
    ...(source.objective !== undefined ? { objective: source.objective } : {}), cast, props,
    acceptedFilmStartStates: [...prior.values()], ...(rejectedReview ? { rejectedStateReview: rejectedReview } : {}), ...(reviewRegistry ? { registryIdentityReview: true,
      canonicalCharacters: (story.characters || []).filter(actor => actorIds.has(actor.id)).map(actor => ({
        ...Object.fromEntries(['id', 'name', 'appearance', 'imagePrompt'].filter(key => actor[key] !== undefined).map(key => [key, actor[key]])),
      })) } : {}) };
  const outputLimit = maxTokens ?? Math.min(1800, Math.max(900, props.length * (reviewRegistry ? 320 : 220)));
  if (!Number.isSafeInteger(contextTokens) || contextTokens < 2048 || !Number.isSafeInteger(outputLimit)
    || outputLimit < 900 || outputLimit > 1800 || outputLimit >= contextTokens) throw new TypeError('Choose valid film-start state context and output limits.');
  const scope = { ...structuredClone(task), registry: {
    props: registry.props.map(({ id, description }) => ({ id, description })), evidence: structuredClone(registry.evidence), roles: structuredClone(registry.roles),
  }, payload, contextTokens, maxTokens: outputLimit };
  const inputTokens = directorPropStartStateMessages(project, story, scope).reduce((sum, message) => sum + textTokens(message.content) + 16, 0);
  const inputBudget = contextTokens - outputLimit - textTokens(JSON.stringify(directorPropStartStateSchema(scope))) - 512;
  if (inputTokens > inputBudget) throw Object.assign(new Error(`The complete causal registry, relevant chronology and accepted film-start states do not fit the ${contextTokens}-token state writer. Nothing was truncated.`), { statusCode: 413, code: 'director_prop_start_state_context_too_large' });
  return { ...scope, inputTokens, inputBudget };
}

export function directorPropStartStateSchema(scope) {
  const props = scope.payload.props.map(prop => prop.id), events = scope.payload.chronology, cast = scope.payload.cast.map(actor => actor.id);
  const branch = (custody, holderIds) => record({
    propId: { type: 'string', enum: props.length ? props : [''] },
    custody: { type: 'string', enum: custody, description: 'Positive physical state choice before the first global film action, not eventual or legal ownership.' },
    holderId: { type: 'string', enum: holderIds, description: 'Unheld requires empty; held or worn requires the actual known cast member physically carrying or wearing this object.' },
    location: { type: 'string', minLength: 1, maxLength: 100 },
    visibility: { type: 'string', enum: visibilities,
      description: 'Visibility at fictional film start: visible if already seen at the first action; hidden/offscreen only when the sequence later reveals or reframes it. Source-photo absence does not decide this state.' },
    eventId: { type: 'string', enum: events.length ? events : [''], description: 'Known original event supporting this reconstruction of film-start state; its action has not yet occurred.' },
    evidence: { type: 'string', minLength: 1, maxLength: 180, description: 'Concise English explanation grounded in the supplied source event or accepted prior state. Do not invent an event or holder.' },
  });
  const branches = [branch(['unheld'], [''])];
  if (cast.length) branches.push(branch(['held', 'worn'], cast));
  return record({ ...(scope.payload.registryIdentityReview ? { registryChecks: { type: 'array', minItems: props.length, maxItems: props.length,
    items: record({ propId: { type: 'string', enum: props.length ? props : [''] },
      verdict: { type: 'string', enum: ['independent', 'aggregate-overlap', 'duplicate', 'uncertain'] },
      relatedPropIds: { type: 'array', maxItems: Math.max(0, props.length - 1), items: { type: 'string', enum: props.length ? props : [''] } },
      evidence: { type: 'string', minLength: 1, maxLength: 140 }, correction: { type: 'string', maxLength: 200 } }) } } : {}),
    propStates: { type: 'array', minItems: props.length, maxItems: props.length,
    items: branches.length === 1 ? branches[0] : { oneOf: branches } } });
}

export function directorPropStartStateMessages(project, story, scope, correction) {
  const identityInstruction = scope.payload.registryIdentityReview ? 'First independently check EVERY prop identity in registryChecks. independent means one distinct physical state unit. aggregate-overlap means this propId describes an ensemble/collection that includes the separate member objects in relatedPropIds; duplicate means the same actual object has multiple IDs, listed in relatedPropIds. A suit plus its separately manipulated jacket must not have two independent overlapping worn states: keep the full suit appearance in canonicalCharacters, but identify the suit aggregate and its jacket/vest members as overlap. A container and its contents are distinct independent objects, as are an attached mechanism and the separate item it releases; do not label mere containment, contact or ownership as duplication. An intact ensemble with no separately registered component can remain one unit. Read full original events and canonical appearance; never guess relationships from IDs or colors alone. uncertain means the supplied facts cannot resolve identity. independent requires relatedPropIds=[] and correction=""; failures require concise source-grounded English evidence and an actionable correction, with actual known related IDs for overlap/duplicate. Keep ALL propStates even when identity fails; the application rejects the registry and asks its extractor to resolve it, never silently deletes objects or treats a failed identity as passed. Canonical appearance describes observed film-start clothing, not an immutable later worn state after an explicitly removed component. ' : '';
  const rejectedInstruction = scope.payload.rejectedStateReview ? 'rejectedStateReview is the immediately previous FAILED draft, not accepted state or new human authority. Read its complete failed checks and rejected local states/events to avoid repeating the diagnosed error. Reconstruct BEFORE the CURRENT filmStartEventId from the current complete events; a pickup result must not be backdated to its starting custody. Re-evaluate a prior correction against the current sequence: even a critic can wrongly demand prior release for a normal unheld pickup. Historical renamed IDs establish no aliases and must not be copied into the current output. acceptedFilmStartStates alone retains its separate exact-preservation contract. ' : '';
  return [{ role: 'system', content: identityInstruction + rejectedInstruction + 'Independently reconstruct each supplied prop’s physical state BEFORE filmStartEventId, the first action in the entire film. Return propStates JSON for EVERY known prop exactly once. Choose a positive custody value: unheld means resting, stored, attached to scenery or otherwise physically carried by nobody; held means physically held/carried by the named cast member, including an item inside that actor’s worn pocket or carried bag; worn means actually worn by that cast member. A concealed watch in an actor’s worn pocket is held with that actor’s holderId and hidden visibility, even before the hand removes it. A watch in a drawer or on furniture is unheld, not carried by a nearby actor. Unheld requires holderId "". Held/worn requires the actual known cast ID. Physical custody is not legal ownership, the actor who later uses it or the actor who happens to stand nearby. Read every complete event description, cause and result in chronology order, including precedingEvents in other locations; do not substitute the start of the current location for film start. A later lift/pickup/receipt establishes a transfer after the film starts: reconstruct the source table, container or giver before that transfer, without backdating the receiving actor’s custody. Empty holderId before an explicit pickup from furniture/floor is normal; it needs no invented prior release or transfer. Clothes already worn at film start may be worn; a later transfer out of one’s own worn pocket can start already held/worn. Objects resting on furniture or tablecloth are unheld even when the same actor later lifts, pockets or rearranges them. Visibility comes from the fictional event sequence, not source-photo coverage: an object already visibly observed at the first action starts visible unless that action actually reveals it or brings it into frame. A fictional object need not appear in the reference photo to start visible. Hidden/offscreen is appropriate for a later stated uncovering or reframing; do not invent that event or conceal an already observed object. Objects revealed from hiding already exist in their original container/place. existsAtFilmStart is fixed by the application from the explicit origin: a physically-created-later-on-camera prop is initially unheld and hidden/offscreen, never visible or carried before creation. Do not output or change existence. Preserve every acceptedFilmStartStates field EXACTLY for a previously registered shared prop; later travel and pickup belong to later shot ledgers. Current provisional state guesses are deliberately absent. Use only supplied prop identities, appearances and living cast identities; add no object, actor, action, unsupported custody or invented origin. Return the precise physical location and visibility at film start, not the ending. Cite one known eventId with concise English evidence at most 180 characters explaining the source-grounded reading; evidence is an explanation, not a translated quotation. Supplied event text and literal quotes retain their complete original language. Do not rewrite the narrative or its event timing.' },
  { role: 'user', content: JSON.stringify({ ...scope.payload, ...(correction ? { correction } : {}) }) }];
}

export function normalizeDirectorPropStartStates(value, scope) {
  exact(value, ['propStates', ...(scope.payload.registryIdentityReview ? ['registryChecks'] : [])], 'film-start state output');
  const registryReview = scope.payload.registryIdentityReview ? normalizeRegistryChecks(value.registryChecks, scope) : undefined;
  const facts = scope.payload.props, ids = new Set(), cast = new Set(scope.payload.cast.map(actor => actor.id));
  if (!Array.isArray(value.propStates) || value.propStates.length !== facts.length) throw invalid('Return every known prop exactly once in propStates; do not omit or add identities.');
  const states = new Map(), stateEvidence = [];
  for (const state of value.propStates) {
    exact(state, ['propId', 'custody', 'holderId', 'location', 'visibility', 'eventId', 'evidence'], 'physical prop state');
    const prop = facts.find(item => item.id === state.propId);
    if (!prop || ids.has(state.propId)) throw invalid('Use each known propId exactly once; do not duplicate or invent a prop identity.');
    ids.add(state.propId);
    if (!['unheld', 'held', 'worn'].includes(state.custody) || typeof state.holderId !== 'string'
      || state.custody === 'unheld' && state.holderId !== ''
      || state.custody !== 'unheld' && !cast.has(state.holderId)) throw invalid('Prop ' + state.propId + ': choose unheld with holderId empty, or held/worn with the known actor who physically carries/wears it before the first film action.');
    if (!visibilities.includes(state.visibility)) throw invalid('Prop ' + state.propId + ': choose visible, hidden or offscreen at film start.');
    if (!prop.existsAtFilmStart && (state.custody !== 'unheld' || state.holderId || state.visibility === 'visible')) throw invalid('Prop ' + state.propId + ': its explicit physical creation occurs later; before film start it must be unheld and hidden/offscreen.');
    if (!scope.payload.chronology.includes(state.eventId)) throw invalid('Prop ' + state.propId + ': cite a known relevant original eventId for film-start evidence.');
    const location = english(state.location, 100, 'film-start prop location'), evidence = english(state.evidence, 180, 'film-start state evidence');
    const initialState = { exists: prop.existsAtFilmStart, location, ownerId: state.holderId, visibility: state.visibility };
    const accepted = scope.payload.acceptedFilmStartStates.find(item => item.propId === prop.id);
    if (accepted && (initialState.exists !== accepted.exists || initialState.location !== accepted.location
      || initialState.ownerId !== accepted.holderId || initialState.visibility !== accepted.visibility)) throw invalid('Prop ' + prop.id + ': preserve its complete exact accepted film-start state; a later pickup, transfer or arrival cannot reset it.');
    states.set(prop.id, initialState);
    stateEvidence.push({ propId: prop.id, custody: state.custody, eventId: state.eventId, evidence });
  }
  return { props: scope.registry.props.map(prop => ({ ...structuredClone(prop), initialState: states.get(prop.id) })),
    evidence: structuredClone(scope.registry.evidence), roles: structuredClone(scope.registry.roles), stateEvidence,
    ...(registryReview ? { registryReview } : {}) };
}

function normalizeRegistryChecks(rows, scope) {
  const known = new Set(scope.payload.props.map(prop => prop.id)), seen = new Set();
  if (!Array.isArray(rows) || rows.length !== known.size) throw invalid('Check every registered prop identity exactly once before assigning independent states.');
  const checks = rows.map(row => {
    exact(row, ['propId', 'verdict', 'relatedPropIds', 'evidence', 'correction'], 'registry identity check');
    if (!known.has(row.propId) || seen.has(row.propId) || !['independent', 'aggregate-overlap', 'duplicate', 'uncertain'].includes(row.verdict)) throw invalid('Use every known propId once with an explicit registry identity verdict.');
    seen.add(row.propId);
    if (!Array.isArray(row.relatedPropIds) || new Set(row.relatedPropIds).size !== row.relatedPropIds.length
      || row.relatedPropIds.some(id => id === row.propId || !known.has(id))) throw invalid('Registry identity relationships must name distinct OTHER known prop IDs.');
    const evidence = english(row.evidence, 140, 'registry identity evidence');
    if (row.verdict === 'independent' && (row.relatedPropIds.length || row.correction !== '')
      || ['aggregate-overlap', 'duplicate'].includes(row.verdict) && !row.relatedPropIds.length) throw invalid('An independent unit has no related IDs or correction; overlap and duplication require actual related object IDs.');
    const correction = row.verdict === 'independent' ? '' : english(row.correction, 200, 'registry identity correction');
    return { propId: row.propId, verdict: row.verdict, relatedPropIds: [...row.relatedPropIds], evidence, correction };
  });
  const failed = checks.filter(check => check.verdict !== 'independent');
  if (failed.length) throw Object.assign(invalid('Resolve the causal prop registry identities before assigning states. ' + failed.map(check => check.propId + ': ' + check.correction).join(' ')),
    { code: 'director_causal_prop_identity_failed', retryableOutput: false, registryReview: { passed: false, checks } });
  return { passed: true, checks };
}
