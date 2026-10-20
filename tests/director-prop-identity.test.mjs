import test from 'node:test';
import assert from 'node:assert/strict';
import { directorStoryWorldTasks } from '../backend/director-story.mjs';
import { directorStoryCausalPropMessages, directorStoryCausalPropScope, normalizeDirectorStoryCausalProps } from '../backend/director-world.mjs';
import { directorPropStartStateScope, directorPropStartStateSchema, directorPropStartStateMessages,
  normalizeDirectorPropStartStates } from '../backend/director-prop-start-state.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const copy = value => structuredClone(value);
const retryable = error => error.statusCode === 422 && error.retryableOutput === true;
const prop = (id, description, kind, eventId) => ({ id, description, kind, origin: 'already-present-at-film-start', sourceEvidence: { eventId, field: 'description' } });
function fixture() {
  // Explicit mocked contracts reproduce native whole-suit/member overlap; this
  // proves registry admission and retention, not a native semantic/video pass.
  const project = { idea: 'Keep the full observed outfit and room.', script: 'HUMAN SCRIPT MUST REMAIN EXACT.', references: [{ id: 'portrait', description: 'Retain the navy suit and cream shirt.' }] };
  const story = { mode: 'references', script: 'The man removes his jacket, drapes it on the chair and adjusts his vest.',
    endingPrompt: 'The man wears his vest, trousers and cream shirt; the jacket rests on the chair.',
    characters: [{ id: 'man', name: 'The Man', appearance: 'A man wearing a navy three-piece suit consisting of a jacket, vest and trousers, with a cream shirt.',
      imagePrompt: 'Full-length man in the complete navy jacket, vest and trousers with a cream shirt, hands in his pockets.' }],
    locations: [{ id: 'room', name: 'The Ornate Room' }],
    beats: [
      { id: 'start', description: 'The man stands in his complete navy three-piece suit and cream shirt beside an upholstered chair.', cause: 'He is ready to remove the jacket.', result: 'He reaches for its buttons.', characterIds: ['man'], locationId: 'room' },
      { id: 'remove', description: 'The man unbuttons his navy jacket and slides it off his shoulders.', cause: 'He has reached the jacket buttons.', result: 'He holds the removed jacket.', characterIds: ['man'], locationId: 'room' },
      { id: 'drape', description: 'The man drapes the jacket over the upholstered chair and adjusts his navy vest and cream shirt.', cause: 'The jacket is now in his hands.', result: 'The jacket rests on the chair; the vest and shirt remain worn.', characterIds: ['man'], locationId: 'room' },
    ], continuity: { objective: 'Remove and set down the jacket while retaining the remaining outfit.' } };
  const task = directorStoryWorldTasks(story)[0], value = { causalProps: [
    prop('suit', 'Navy three-piece suit consisting of a jacket, vest and trousers.', 'worn-object', 'start'),
    prop('jacket', 'Navy suit jacket.', 'worn-object', 'remove'),
    prop('vest', 'Navy suit vest.', 'worn-object', 'drape'),
    prop('shirt', 'Cream dress shirt.', 'worn-object', 'drape'),
    prop('chair', 'Upholstered chair.', 'movable-object', 'drape'),
  ] };
  const registry = normalizeDirectorStoryCausalProps(value, story, task);
  return { project, story, task, value, registry };
}
function output(scope, rejected = true) {
  return { registryChecks: scope.payload.props.map(item => ({ propId: item.id,
    verdict: rejected && item.id === 'suit' ? 'aggregate-overlap' : 'independent',
    relatedPropIds: rejected && item.id === 'suit' ? ['jacket', 'vest'] : [],
    evidence: item.id === 'suit' ? 'The complete suit includes the separately removed jacket and separately adjusted vest.' : 'The original event identifies this distinct physical object.',
    correction: rejected && item.id === 'suit' ? 'Keep the separate jacket and vest units; retain the full suit in canonical appearance instead of overlapping prop state.' : '',
  })), propStates: scope.payload.props.map(item => ({ propId: item.id, custody: item.kind === 'worn-object' ? 'worn' : 'unheld',
    holderId: item.kind === 'worn-object' ? 'man' : '', location: item.kind === 'worn-object' ? 'Worn by the man' : 'Beside the man in the ornate room',
    visibility: 'visible', eventId: item.eventId, evidence: 'The full chronology starts before the jacket is removed or draped on the chair.' })) };
}
function rejectedFixture() {
  const f = fixture(), scope = directorPropStartStateScope(f.project, f.story, f.task, f.registry, { reviewRegistry: true });
  const raw = output(scope); let error;
  try { normalizeDirectorPropStartStates(raw, scope); } catch (caught) { error = caught; }
  assert.equal(error?.code, 'director_causal_prop_identity_failed');
  return { ...f, scope, raw, error, registryRepair: { registry: copy(f.registry), review: copy(error.registryReview) } };
}

test('native whole-suit/member overlap rejects with complete identities and diagnostics, without rewriting the observed outfit or source', () => {
  const f = fixture(), before = copy(f);
  const scope = directorPropStartStateScope(f.project, f.story, f.task, f.registry, { reviewRegistry: true }), raw = output(scope), rawBefore = copy(raw);
  validateLocalAiOutput(raw, directorPropStartStateSchema(scope));
  assert.deepEqual(scope.payload.canonicalCharacters, f.story.characters);
  assert.deepEqual(scope.payload.events, f.story.beats);
  assert.equal(scope.payload.endingPrompt, f.story.endingPrompt);
  assert.throws(() => normalizeDirectorPropStartStates(raw, scope), error => {
    assert.equal(error.code, 'director_causal_prop_identity_failed'); assert.equal(error.retryableOutput, false);
    assert.equal(error.statusCode, 422); assert.equal(error.registryReview.passed, false);
    assert.deepEqual(error.registryReview.checks, raw.registryChecks);
    return true;
  });
  assert.deepEqual(raw, rawBefore); assert.deepEqual(f, before);
});

test('focused extraction removes only the rejected aggregate and keeps all members, full source events and canonical appearance', () => {
  const f = rejectedFixture(), before = copy({ project: f.project, story: f.story, registryRepair: f.registryRepair });
  const input = JSON.parse(directorStoryCausalPropMessages(f.project, f.story, f.task, undefined, { registryRepair: f.registryRepair })[1].content);
  assert.deepEqual(input.events, f.story.beats); assert.deepEqual(input.rejectedRegistry.registry, f.registry);
  assert.deepEqual(input.rejectedRegistry.review, f.error.registryReview);
  assert.deepEqual(input.rejectedRegistry.retainedIdentityContracts, f.value.causalProps.map(({ id, kind, origin, sourceEvidence }) => ({ id, kind, origin, sourceEvidenceChoices: [sourceEvidence] })));
  assert.match(input.rejectedRegistry.instruction, /copy kind and origin EXACTLY/);
  assert.match(input.rejectedRegistry.instruction, /not a human story change/); assert.match(input.rejectedRegistry.instruction, /Never return an empty registry/);
  const fixed = { causalProps: f.value.causalProps.filter(item => item.id !== 'suit') };
  const registry = normalizeDirectorStoryCausalProps(fixed, f.story, f.task, { registryRepair: f.registryRepair });
  assert.deepEqual(registry.props.map(item => item.id), ['jacket', 'vest', 'shirt', 'chair']);
  const scope = directorPropStartStateScope(f.project, f.story, f.task, registry, { reviewRegistry: true });
  const reviewed = normalizeDirectorPropStartStates(output(scope, false), scope);
  assert.equal(reviewed.registryReview.passed, true); assert.equal(reviewed.registryReview.checks.length, 4);
  assert.deepEqual(reviewed.props.find(item => item.id === 'jacket').initialState, { exists: true, location: 'Worn by the man', ownerId: 'man', visibility: 'visible' });
  assert.equal(reviewed.stateEvidence.find(item => item.propId === 'jacket').custody, 'worn');
  assert.deepEqual(reviewed.evidence, registry.evidence);
  assert.deepEqual({ project: f.project, story: f.story, registryRepair: f.registryRepair }, before);
});

test('focused extraction cannot evade overlap by deleting actual member/unaffected objects, emptying the registry or rewriting their appearances', () => {
  const f = rejectedFixture(), fixed = { causalProps: f.value.causalProps.filter(item => item.id !== 'suit') };
  for (const id of ['jacket', 'vest', 'shirt', 'chair']) {
    const missing = { causalProps: fixed.causalProps.filter(item => item.id !== id) }, before = copy(missing);
    assert.throws(() => normalizeDirectorStoryCausalProps(missing, f.story, f.task, { registryRepair: f.registryRepair }), /must preserve independent member\/unaffected prop/);
    assert.deepEqual(missing, before);
  }
  assert.throws(() => normalizeDirectorStoryCausalProps({ causalProps: [] }, f.story, f.task, { registryRepair: f.registryRepair }), retryable);
  const renamed = copy(fixed); renamed.causalProps[0].id = 'replacement-jacket';
  assert.throws(() => normalizeDirectorStoryCausalProps(renamed, f.story, f.task, { registryRepair: f.registryRepair }), /must preserve/);
  const recolored = copy(fixed); recolored.causalProps[0].description = 'Bright red jacket.';
  assert.throws(() => normalizeDirectorStoryCausalProps(recolored, f.story, f.task, { registryRepair: f.registryRepair }), /exact observed appearance/);
  for (const mutate of [item => { item.kind = 'movable-object'; }, item => { item.origin = 'physically-created-later-on-camera'; },
    item => { item.sourceEvidence.eventId = 'start'; }, item => { item.sourceEvidence.field = 'cause'; }]) {
    const changed = copy(fixed); mutate(changed.causalProps.find(item => item.id === 'shirt')); const before = copy(changed);
    assert.throws(() => normalizeDirectorStoryCausalProps(changed, f.story, f.task, { registryRepair: f.registryRepair }), /role, film-start existence origin and exact immutable source evidence/);
    assert.deepEqual(changed, before);
  }
});

test('duplicate aliases retain the independently reviewed canonical unit; all-duplicate aliases keep at least one original identity', () => {
  const f = fixture(), alias = prop('jacket-alias', 'The same navy suit jacket.', 'worn-object', 'remove');
  const value = { causalProps: [...f.value.causalProps.filter(item => item.id !== 'suit'), alias] };
  const registry = normalizeDirectorStoryCausalProps(value, f.story, f.task);
  const scope = directorPropStartStateScope(f.project, f.story, f.task, registry, { reviewRegistry: true }), raw = output(scope, false);
  Object.assign(raw.registryChecks.at(-1), { verdict: 'duplicate', relatedPropIds: ['jacket'], evidence: 'The alias and jacket identify the same removed jacket in the remove event.', correction: 'Retain one existing jacket identity and all unrelated objects.' });
  let review; assert.throws(() => normalizeDirectorPropStartStates(raw, scope), error => { review = error.registryReview; return error.code === 'director_causal_prop_identity_failed'; });
  const registryRepair = { registry, review };
  const canonical = { causalProps: value.causalProps.filter(item => item.id !== 'jacket-alias') };
  assert.ok(normalizeDirectorStoryCausalProps(canonical, f.story, f.task, { registryRepair }).props.some(item => item.id === 'jacket'));
  const onlyAlias = { causalProps: value.causalProps.filter(item => item.id !== 'jacket') };
  assert.throws(() => normalizeDirectorStoryCausalProps(onlyAlias, f.story, f.task, { registryRepair }), /must preserve independent member\/unaffected prop jacket/);
  const missingBoth = { causalProps: value.causalProps.filter(item => !['jacket', 'jacket-alias'].includes(item.id)) };
  assert.throws(() => normalizeDirectorStoryCausalProps(missingBoth, f.story, f.task, { registryRepair }), /must preserve independent member\/unaffected prop jacket/);
  const allAliases = copy(registryRepair); Object.assign(allAliases.review.checks.find(check => check.propId === 'jacket'), {
    verdict: 'duplicate', relatedPropIds: ['jacket-alias'], correction: 'Keep one exact existing identity for this same jacket.' });
  for (const repaired of [canonical, onlyAlias]) assert.ok(normalizeDirectorStoryCausalProps(repaired, f.story, f.task, { registryRepair: allAliases }).props.some(item => ['jacket', 'jacket-alias'].includes(item.id)));
  assert.throws(() => normalizeDirectorStoryCausalProps(missingBoth, f.story, f.task, { registryRepair: allAliases }), /retain at least one original identity/);
});

test('native mislabeled aggregate duplicate cannot delete separately reviewed independent members through incoming related IDs', () => {
  const f = rejectedFixture(), mislabeled = copy(f.registryRepair);
  const whole = mislabeled.review.checks.find(check => check.propId === 'suit');
  whole.verdict = 'duplicate'; whole.relatedPropIds = ['jacket', 'vest', 'shirt', 'chair'];
  for (const missingId of whole.relatedPropIds) {
    const missingMember = { causalProps: f.value.causalProps.filter(item => item.id !== missingId) };
    assert.throws(() => normalizeDirectorStoryCausalProps(missingMember, f.story, f.task, { registryRepair: mislabeled }), /must preserve independent member\/unaffected prop/);
  }
  assert.throws(() => normalizeDirectorStoryCausalProps({ causalProps: [f.value.causalProps[0]] }, f.story, f.task, { registryRepair: mislabeled }), /must preserve/);
  const corrected = { causalProps: f.value.causalProps.filter(item => item.id !== 'suit') };
  assert.deepEqual(normalizeDirectorStoryCausalProps(corrected, f.story, f.task, { registryRepair: mislabeled }).props.map(item => item.id), ['jacket', 'vest', 'shirt', 'chair']);
});

test('accepted prior film-start identities and states cannot be deleted or reset during a focused registry repair', () => {
  const f = rejectedFixture(), accepted = copy(f.registry.props.find(item => item.id === 'jacket'));
  accepted.initialState = { exists: true, location: 'Worn on the man shoulders before the first action', ownerId: 'man', visibility: 'visible' };
  const worlds = [{ props: [accepted] }], fixed = { causalProps: f.value.causalProps.filter(item => item.id !== 'suit') };
  const registry = normalizeDirectorStoryCausalProps(fixed, f.story, f.task, { registryRepair: f.registryRepair, worlds });
  assert.deepEqual(registry.props.find(item => item.id === 'jacket').initialState, accepted.initialState);
  const scope = directorPropStartStateScope(f.project, f.story, f.task, registry, { worlds, reviewRegistry: true }), raw = output(scope, false);
  const jacketState = raw.propStates.find(item => item.propId === 'jacket');
  assert.throws(() => normalizeDirectorPropStartStates(raw, scope), /complete exact accepted film-start state/);
  jacketState.location = accepted.initialState.location;
  assert.deepEqual(normalizeDirectorPropStartStates(raw, scope).props.find(item => item.id === 'jacket').initialState, accepted.initialState);
  const deletePrior = copy(f.registryRepair); deletePrior.review.checks.find(item => item.propId === 'jacket').verdict = 'duplicate';
  deletePrior.review.checks.find(item => item.propId === 'jacket').relatedPropIds = ['vest'];
  assert.throws(() => normalizeDirectorStoryCausalProps({ causalProps: fixed.causalProps.filter(item => item.id !== 'jacket') }, f.story, f.task, { registryRepair: deletePrior, worlds }), /must preserve/);
});

test('quiet intact ensemble and genuine container/contents are allowed, with no name/color heuristic rejection', () => {
  const f = fixture(), intact = { causalProps: [copy(f.value.causalProps[0])] }, before = copy(f.story);
  f.story.beats = [f.story.beats[0]]; f.story.endingPrompt = 'The man remains quietly beside the chair in the full suit.';
  const registry = normalizeDirectorStoryCausalProps(intact, f.story, f.task);
  const scope = directorPropStartStateScope(f.project, f.story, f.task, registry, { reviewRegistry: true });
  assert.equal(normalizeDirectorPropStartStates(output(scope, false), scope).registryReview.passed, true);
  f.story = before;
  f.story.beats.push({ id: 'open-box', description: 'The man opens a box and removes its ball.', cause: 'The ball is in the box.', result: 'The man holds the ball.', characterIds: ['man'], locationId: 'room' });
  const nested = { causalProps: [prop('box', 'A blue box.', 'movable-object', 'open-box'), prop('ball', 'A blue ball inside the box.', 'movable-object', 'open-box')] };
  const nestedRegistry = normalizeDirectorStoryCausalProps(nested, f.story, f.task), nestedScope = directorPropStartStateScope(f.project, f.story, f.task, nestedRegistry, { reviewRegistry: true });
  assert.equal(normalizeDirectorPropStartStates(output(nestedScope, false), nestedScope).registryReview.passed, true);
  const system = directorPropStartStateMessages(f.project, f.story, nestedScope)[0].content;
  assert.match(system, /container and its contents are distinct independent objects/); assert.match(system, /never guess relationships from IDs or colors alone/);
});

test('incomplete, duplicated, unknown, self-related and uncertain registry verdicts cannot become a passed registry', () => {
  const f = fixture(), scope = directorPropStartStateScope(f.project, f.story, f.task, f.registry, { reviewRegistry: true });
  const mutations = [raw => { delete raw.registryChecks; }, raw => { raw.registryChecks.pop(); },
    raw => { raw.registryChecks[1] = copy(raw.registryChecks[0]); }, raw => { raw.registryChecks[0].propId = 'unknown'; },
    raw => { raw.registryChecks[0].relatedPropIds = ['suit']; }, raw => { raw.registryChecks[0].relatedPropIds = ['unknown']; },
    raw => { raw.registryChecks[0].verdict = 'auto-fixed'; }, raw => { raw.registryChecks[0].correction = 'Remove this unit.'; },
    raw => { raw.registryChecks[0].verdict = 'aggregate-overlap'; }, raw => { raw.registryChecks[0].evidence = ' '; },
    raw => { Object.assign(raw.registryChecks[0], { verdict: 'uncertain', evidence: 'The source cannot establish whether these are separate objects.', correction: 'Resolve the supplied identities without changing source facts.' }); }];
  for (const mutate of mutations) {
    const raw = output(scope, false); mutate(raw); const before = copy(raw);
    assert.throws(() => normalizeDirectorPropStartStates(raw, scope), error => error.statusCode === 422);
    assert.deepEqual(raw, before);
  }
});

test('focused repair token estimate includes every rejected identity and full review, reserves output and rejects 8k overflow without clipping', () => {
  const f = rejectedFixture(), before = copy({ story: f.story, registryRepair: f.registryRepair });
  const ordinary = directorStoryCausalPropScope(f.project, f.story, f.task), focused = directorStoryCausalPropScope(f.project, f.story, f.task, { registryRepair: f.registryRepair });
  const tokenize = value => { let ascii = 0, unicode = 0; for (const char of String(value)) char.codePointAt(0) < 128 ? ascii++ : unicode += Math.max(2, Math.ceil(Buffer.byteLength(char) / 2)); return Math.ceil(ascii / 3 + unicode); };
  const messages = directorStoryCausalPropMessages(f.project, f.story, f.task, undefined, { registryRepair: f.registryRepair });
  assert.equal(focused.inputTokens, messages.reduce((sum, message) => sum + tokenize(message.content) + 16, 0));
  assert.ok(focused.inputTokens > ordinary.inputTokens); assert.equal(focused.maxTokens, 1800);
  assert.ok(focused.inputBudget < 8192 - focused.maxTokens); assert.ok(focused.inputTokens <= focused.inputBudget);
  // Every source field and review sentence stays within its real product cap.
  // The duplicated complete source evidence, not invalid overlong review text,
  // pushes a previously fitting extraction beyond the native 8k budget.
  const detailedStory = copy(f.story);
  for (const event of detailedStory.beats) event.description += ' The full original clothing and room details remain part of this immutable event. '.repeat(17);
  assert.ok(detailedStory.beats.every(event => event.description.length <= 1800));
  const detailedRegistry = normalizeDirectorStoryCausalProps(f.value, detailedStory, f.task);
  const detailedRepair = { registry: detailedRegistry, review: copy(f.error.registryReview) };
  const detailedBefore = copy({ detailedStory, detailedRepair });
  assert.ok(directorStoryCausalPropScope(f.project, detailedStory, f.task).inputTokens <= focused.inputBudget);
  assert.throws(() => directorStoryCausalPropScope(f.project, detailedStory, f.task, { registryRepair: detailedRepair }), error => error.statusCode === 413 && error.code === 'director_causal_prop_context_too_large' && /Nothing was truncated/.test(error.message));
  const complete = JSON.parse(directorStoryCausalPropMessages(f.project, detailedStory, f.task, undefined, { registryRepair: detailedRepair })[1].content);
  assert.deepEqual(complete.events, detailedStory.beats); assert.deepEqual(complete.rejectedRegistry.registry, detailedRegistry);
  assert.deepEqual(complete.rejectedRegistry.review, f.error.registryReview);
  assert.deepEqual({ detailedStory, detailedRepair }, detailedBefore);
  assert.deepEqual({ story: f.story, registryRepair: f.registryRepair }, before);
});

test('registry identity state pass preserves bounded output reservation including maximum eight units and full canonical/source input', () => {
  const f = fixture();
  const extra = Array.from({ length: 3 }, (_, index) => prop('button-' + index, 'A distinct loose replacement button ' + index + '.', 'movable-object', 'start'));
  const registry = normalizeDirectorStoryCausalProps({ causalProps: [...f.value.causalProps, ...extra] }, f.story, f.task);
  const scope = directorPropStartStateScope(f.project, f.story, f.task, registry, { reviewRegistry: true });
  assert.equal(scope.maxTokens, 1800); assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.equal(directorPropStartStateSchema(scope).properties.registryChecks.minItems, 8);
  assert.deepEqual(scope.payload.canonicalCharacters, f.story.characters); assert.deepEqual(scope.payload.events, f.story.beats);
  assert.throws(() => directorPropStartStateScope(f.project, f.story, f.task, registry, { reviewRegistry: true, maxTokens: 1801 }), TypeError);
  const hugeStory = copy(f.story); hugeStory.characters[0].appearance += ' FULL CANONICAL OUTFIT NEVER TRUNCATED. '.repeat(650);
  const before = copy(hugeStory);
  assert.throws(() => directorPropStartStateScope(f.project, hugeStory, f.task, registry, { reviewRegistry: true }), error => error.statusCode === 413 && error.code === 'director_prop_start_state_context_too_large');
  assert.deepEqual(hugeStory, before);
});
