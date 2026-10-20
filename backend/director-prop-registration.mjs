import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const identity = value => typeof value === 'string' && value.length > 0;
const stateKeys = ['exists', 'location', 'ownerId', 'visibility'];
const visibility = new Set(['visible', 'hidden', 'offscreen']);
const kinds = new Set(['movable-object', 'worn-object', 'articulated-fixture']);
const origins = new Set(['already-present-at-film-start', 'physically-created-later-on-camera']);
const sourceFields = ['description', 'cause', 'result'];
const exactState = state => object(state) && Object.keys(state).length === stateKeys.length
  && stateKeys.every(key => Object.hasOwn(state, key)) && typeof state.exists === 'boolean'
  && identity(state.location) && typeof state.ownerId === 'string' && visibility.has(state.visibility);
const canonical = value => Array.isArray(value) ? value.map(canonical) : object(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const fingerprint = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

// The independent extractor/state writer already interpreted the original
// events. This receipt verifies their exact registration and preservation;
// it does not re-interpret prose, establish visibility, or approve a film.
export function directorStoryPropRegistrationReview(story, { registries } = {}) {
  if (!object(story) || !Array.isArray(registries)) throw new TypeError('Supply the current story and its current-attempt normalized causal registries.');
  const groups = story.continuity?.groups || [], cast = story.characters || [], beats = story.beats || [];
  if (!Array.isArray(groups) || !Array.isArray(cast) || !Array.isArray(beats)) throw new TypeError('Supply complete story cast, beats and continuity groups.');
  const issues = [], castIds = new Set(cast.map(actor => actor.id)), locations = new Set((story.locations || []).map(place => place.id));
  const issue = (criterion, code, evidence, correction, groupId) => issues.push({ criterion, code, evidence, correction,
    ...(groupId ? { groupId } : {}), scope: 'exact-prop-registration', source: 'application' });
  const coverage = (code, evidence, groupId) => issue('prop_coverage', code, evidence,
    'Preserve every current normalized registry object, exact film-start state and original event provenance; resolve this structural defect without rewriting events or backdating later custody.', groupId);
  const conflict = (propId, groupId) => issue('cast_prop_separation', 'cast-prop-id-collision',
    'Prop ' + propId + ' uses the exact registered living cast ID ' + propId + '.',
    'Keep the living cast ID in characters and give its distinct inanimate interaction object a separate ID; preserve the original object and events.', groupId);
  const registryByLocation = new Map(), groupLocations = new Set(), shared = new Map();
  for (const registry of registries) {
    if (!object(registry) || typeof registry.locationId !== 'string' || registryByLocation.has(registry.locationId)) {
      coverage('registry-location-coverage', 'Each current story location must have one distinct normalized registry.'); continue;
    }
    registryByLocation.set(registry.locationId, registry);
  }
  if (new Set(cast.map(actor => actor.id)).size !== cast.length || cast.some(actor => !identity(actor.id)))
    coverage('cast-id-registration', 'The complete living cast registry contains invalid or duplicate IDs.');
  if (new Set(beats.map(beat => beat.id)).size !== beats.length || beats.some(beat => !identity(beat.id)))
    coverage('event-id-registration', 'The complete original event registry contains invalid or duplicate IDs.');
  if (new Set(groups.map(group => group.id)).size !== groups.length)
    coverage('group-id-registration', 'The physical continuity groups contain duplicate IDs.');

  for (const group of groups) {
    const { id: groupId, locationId } = group;
    if (groupLocations.has(locationId)) coverage('group-location-coverage', 'Location ' + locationId + ' has multiple independent film-start ledgers.', groupId);
    groupLocations.add(locationId);
    if (locationId && !locations.has(locationId)) coverage('unknown-group-location', 'Group ' + groupId + ' names an unregistered story location ' + locationId + '.', groupId);
    const registry = registryByLocation.get(locationId);
    if (!registry) { coverage('missing-current-registry', 'Group ' + groupId + ' has no current-attempt normalized causal registry.', groupId); continue; }
    if (![registry.props, registry.roles, registry.evidence, group.props].every(Array.isArray)) {
      coverage('incomplete-registry', 'Group ' + groupId + ' lacks its complete normalized objects, roles, source evidence or world ledger.', groupId); continue;
    }
    const expectedIds = registry.props.map(prop => prop.id), actualIds = group.props.map(prop => prop.id), expected = new Set(expectedIds);
    if (expected.size !== expectedIds.length || expectedIds.some(id => !identity(id)))
      coverage('prop-id-registration', 'Group ' + groupId + ' has invalid or duplicate normalized object IDs.', groupId);
    if (new Set(actualIds).size !== actualIds.length || actualIds.length !== expected.size || actualIds.some(id => !expected.has(id)))
      coverage('world-prop-coverage', 'Group ' + groupId + ' adds, omits or duplicates a normalized causal object.', groupId);
    const rows = (array, name) => {
      const records = Array.isArray(array) ? array : [];
      if (records.length !== expected.size || new Set(records.map(row => row.propId)).size !== expected.size
        || records.some(row => !expected.has(row.propId))) coverage('incomplete-' + name, 'Group ' + groupId + ' lacks exact one-to-one ' + name + ' for every object.', groupId);
      return new Map(records.map(row => [row.propId, row]));
    };
    const roles = rows(registry.roles, 'roles'), sources = rows(registry.evidence, 'source-evidence');
    const states = rows(registry.stateEvidence, 'state-evidence');
    if (expected.size) {
      const identityChecks = rows(registry.registryReview?.checks, 'identity-checks');
      if (registry.registryReview?.passed !== true || [...identityChecks.values()].some(row => row.verdict !== 'independent'
        || !Array.isArray(row.relatedPropIds) || row.relatedPropIds.length || row.correction !== ''))
        coverage('unaccepted-registry-identity', 'Group ' + groupId + ' has no complete passed independent object-identity review.', groupId);
    }
    const local = beats.filter(beat => beat.groupId === groupId), lastLocal = beats.reduce((last, beat, index) => local.includes(beat) ? index : last, -1);
    if (local.some(beat => beat.locationId !== locationId)) coverage('event-group-location', 'Group ' + groupId + ' includes an event assigned to another story location.', groupId);
    const chronology = new Set(beats.slice(0, lastLocal + 1).map(beat => beat.id));
    for (const prop of registry.props) {
      if (castIds.has(prop.id)) conflict(prop.id, groupId);
      if (locations.has(prop.id)) coverage('prop-location-id-collision', 'Prop ' + prop.id + ' reuses an exact story location ID.', groupId);
      const actual = group.props.find(item => item.id === prop.id), initial = prop.initialState;
      if (!exactState(initial) || !actual || actual.description !== prop.description || !isDeepStrictEqual(actual.initialState, initial))
        coverage('film-start-preservation', 'Prop ' + prop.id + ' does not preserve its complete normalized appearance and film-start state.', groupId);
      if (exactState(initial)) {
        if (initial.ownerId && !castIds.has(initial.ownerId)) coverage('unknown-film-start-holder', 'Prop ' + prop.id + ' names an unknown living film-start holder ' + initial.ownerId + '.', groupId);
        if (shared.has(prop.id) && !isDeepStrictEqual(shared.get(prop.id), prop)) coverage('shared-film-start-preservation', 'Shared prop ' + prop.id + ' changes its registered appearance or global film-start state between groups.', groupId);
        else shared.set(prop.id, prop);
      }
      const role = roles.get(prop.id), source = sources.get(prop.id), state = states.get(prop.id);
      if (!role || !kinds.has(role.kind) || !origins.has(role.origin)
        || exactState(initial) && initial.exists !== (role.origin === 'already-present-at-film-start'))
        coverage('origin-registration', 'Prop ' + prop.id + ' has an invalid typed role or a film-start existence inconsistent with its registered origin.', groupId);
      const original = beats.find(beat => beat.id === source?.eventId);
      if (!original || original.groupId !== groupId || original.locationId !== locationId || typeof source.quote !== 'string'
        || !sourceFields.some(field => typeof original[field] === 'string' && original[field].length && original[field] === source.quote))
        coverage('immutable-event-evidence', 'Prop ' + prop.id + ' does not cite an exact complete original local event field.', groupId);
      if (!state || !chronology.has(state.eventId) || !['unheld', 'held', 'worn'].includes(state.custody)
        || typeof state.evidence !== 'string' || !state.evidence.trim()
        || exactState(initial) && (state.custody === 'unheld' ? initial.ownerId !== '' : !castIds.has(initial.ownerId)))
        coverage('film-start-state-registration', 'Prop ' + prop.id + ' lacks a known original chronology event or internally consistent normalized custody choice.', groupId);
      if (exactState(initial) && !initial.exists && (initial.ownerId || initial.visibility === 'visible'))
        coverage('later-creation-start-state', 'Prop ' + prop.id + ' does not yet exist at film start but is registered visible or physically held.', groupId);
    }
    for (const prop of group.props) if (castIds.has(prop.id) && !expected.has(prop.id)) conflict(prop.id, groupId);
  }
  for (const locationId of registryByLocation.keys()) if (!groupLocations.has(locationId))
    coverage('unassigned-current-registry', 'A supplied current registry for ' + locationId + ' has no matching physical continuity group.');
  const checks = ['prop_coverage', 'cast_prop_separation'].map(criterion => {
    const failed = issues.filter(issue => issue.criterion === criterion);
    return { criterion, passed: !failed.length, evidence: failed.length ? failed[0].evidence : criterion === 'prop_coverage'
      ? 'Every normalized causal object preserves its exact identity, film-start state and original event registration.'
      : 'Every interaction object ID is distinct from every exact registered living cast ID.',
    correction: failed.length ? failed.map(issue => issue.evidence).join(' ') : '', scope: 'exact-prop-registration', source: 'application' };
  });
  return { version: 1, scope: 'exact-prop-registration', passed: !issues.length, semanticApproval: false, checks, issues,
    registryFingerprints: registries.map(registry => ({ locationId: registry.locationId, fingerprint: fingerprint(registry) })),
    semanticChecksRequired: ['causal-object-coverage', 'physical-custody-sequence', 'visibility-and-reveal', 'living-identity-separation'] };
}
