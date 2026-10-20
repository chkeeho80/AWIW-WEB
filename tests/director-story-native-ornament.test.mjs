import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { directorStoryDirectionScopes, directorStoryDirectionMessages, directorExactStoryDirectionIssues,
  normalizeDirectorStoryDirection, directorStoryWorldTasks } from '../backend/director-story.mjs';
import { directorPropStartStateScope, directorPropStartStateSchema, directorPropStartStateMessages,
  normalizeDirectorPropStartStates } from '../backend/director-prop-start-state.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

// Exact native failures are transport/context counterexamples. These tests
// intentionally do not pretend that new prompt wording proves model quality.
const fixture = () => JSON.parse(readFileSync(new URL('./fixtures/director-12s-ornament-direction-failure.json', import.meta.url), 'utf8'));
const messages = (project, story, scope) => directorStoryDirectionMessages(project, story, undefined, scope);
const request = (project, story, scope) => JSON.parse(messages(project, story, scope)[1].content);

test('actual ornament retries retain distinct registered identities, full geometry and ordinary unheld pickup instead of accepting native false claims', () => {
  const data = fixture(), before = structuredClone(data);
  assert.equal(data.directionAttempts.length, 3);
  assert.equal(data.project.idea, ''); assert.equal(data.project.script, '');
  for (const attempt of data.directionAttempts) {
    const story = attempt.draft, [group] = story.continuity.groups;
    const scopes = directorStoryDirectionScopes(data.project, story, { atomic: true });
    const identity = scopes.find(scope => scope.criteria[0] === 'cast_prop_separation');
    const custody = scopes.find(scope => scope.criteria[0] === 'prop_coverage');
    const geometry = scopes.find(scope => scope.criteria[0] === 'spatial_geometry');
    assert.deepEqual(request(data.project, story, identity).story.group, group);
    assert.deepEqual(request(data.project, story, identity).story.castRegistry, story.characters.map(({ id, name }) => ({ id, name })));
    assert.deepEqual(request(data.project, story, custody).story.beats, story.beats.map(({ title, weight, referenceIds, ...beat }) => beat));
    assert.equal(request(data.project, story, geometry).story.script, story.script);
    assert.match(messages(data.project, story, identity)[0].content, /Compare ONLY registered group\.props\[\]\.id\/description with castRegistry\[\]\.id\/name/);
    assert.match(messages(data.project, story, identity)[0].content, /shared event participation is not identity/);
    assert.match(messages(data.project, story, custody)[0].content, /Empty ownerId followed by an explicit pickup.*coherent unheld-to-held/);
    assert.match(messages(data.project, story, geometry)[0].content, /room location ID and a table-relative position.*compatible/);
    assert.match(messages(data.project, story, geometry)[0].content, /never call visible\/offscreen a layout position/);
    assert.equal(directorExactStoryDirectionIssues(data.project, story).some(issue => issue.criterion === 'cast_prop_separation'), false);
    for (const scope of scopes) assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
    // A syntactically valid false verdict remains a failure, even though its
    // semantics are wrong. No noun whitelist silently grants native approval.
    for (const check of attempt.checks.filter(check => !check.passed)) {
      const scope = scopes.find(scope => scope.criteria[0] === check.criterion);
      assert.equal(normalizeDirectorStoryDirection({ checks: [check] }, scope).passed, false);
    }
  }
  const duplicate = structuredClone(data.directionAttempts[2].draft);
  duplicate.continuity.groups[0].props[0].description = duplicate.characters[0].name;
  assert.ok(directorExactStoryDirectionIssues(data.project, duplicate).some(issue => issue.criterion === 'cast_prop_separation'));
  assert.deepEqual(data, before);
});

test('actual suit and curtain fabric omissions reach appearance-focused material review while genuine unseen-first-action staging remains a defect', () => {
  const data = fixture(), story = data.directionAttempts[2].draft;
  const scopes = directorStoryDirectionScopes(data.project, story, { atomic: true });
  const materials = scopes.filter(scope => scope.kind === 'material-feasibility');
  assert.equal(materials.length, 2);
  for (const scope of materials) {
    const payload = request(data.project, story, scope);
    const entity = payload.target.role === 'character' ? story.characters[0] : story.locations[0];
    assert.deepEqual(payload.target.entity, entity);
    assert.deepEqual(payload.supportingContext.beats, story.beats.map(({ title, weight, referenceIds, ...beat }) => beat));
    assert.match(messages(data.project, story, scope)[0].content, /distinguishable visible appearance and required physical function/);
    assert.match(messages(data.project, story, scope)[0].content, /Unspecified textile.*is not a defect/);
    assert.match(messages(data.project, story, scope)[0].content, /preserve genuine human material requests and action-dependent properties/);
  }
  const stage = scopes.find(scope => scope.kind === 'action-stageability');
  const group = request(data.project, story, stage).story.group;
  assert.equal(group.props[0].initialState.visibility, 'offscreen');
  assert.match(story.beats[0].description, /observes the gold ornament/);
  assert.match(story.beats[1].description, /picks up the gold ornament/);
  assert.match(messages(data.project, story, stage)[0].content, /already visibly observed at the first action starts visible unless/);
  assert.match(messages(data.project, story, stage)[0].content, /cite the missing transition rather than demanding every prop be initially visible/);
  const nativeVisibilityFailure = data.directionAttempts[2].checks.find(check => check.criterion === 'prop_coverage');
  assert.equal(normalizeDirectorStoryDirection({ checks: [nativeVisibilityFailure] }, scopes.find(scope => scope.criteria[0] === 'prop_coverage')).passed, false);
});

test('actual ornament first observation reconstructs fictional visible unheld start without backdating pickup or changing the full chronology', () => {
  const data = fixture(), story = data.directionAttempts[2].draft, registry = data.causalPropRegistries[2];
  const [task] = directorStoryWorldTasks(story);
  const scope = directorPropStartStateScope(data.project, story, task, registry, { reviewRegistry: true });
  const output = { registryChecks: registry.registryReview.checks, propStates: registry.props.map(prop => ({
    propId: prop.id, custody: 'unheld', holderId: '', location: prop.id === registry.props[0].id ? 'On the wooden table in opulent_room' : 'At left-center in opulent_room',
    visibility: 'visible', eventId: story.beats[0].id,
    evidence: prop.id === registry.props[0].id ? 'Beat 1 already observes the ornament on its table before the later pickup.' : 'Beat 1 places the table in the room; it supports the unheld ornament.',
  })) };
  const payload = JSON.parse(directorPropStartStateMessages(data.project, story, scope)[1].content);
  assert.deepEqual(payload.events, story.beats.map(({ title, weight, referenceIds, groupId, ...beat }) => beat));
  assert.equal(payload.filmStartEventId, story.beats[0].id);
  assert.ok(payload.props.every(prop => !Object.hasOwn(prop, 'initialState')));
  const schema = directorPropStartStateSchema(scope), system = directorPropStartStateMessages(data.project, story, scope)[0].content;
  assert.match(system, /fictional event sequence, not source-photo coverage/);
  assert.match(system, /A fictional object need not appear in the reference photo to start visible/);
  assert.match(system, /Empty holderId before an explicit pickup.*normal/);
  assert.match(system, /Hidden\/offscreen is appropriate for a later stated uncovering or reframing/);
  validateLocalAiOutput(output, schema);
  const result = normalizeDirectorPropStartStates(output, scope);
  assert.deepEqual(result.props.map(prop => [prop.initialState.ownerId, prop.initialState.visibility]), [['', 'visible'], ['', 'visible']]);
  assert.deepEqual(result.evidence, registry.evidence);
  assert.deepEqual(result.roles, registry.roles);
  assert.equal(registry.props[0].initialState.visibility, 'offscreen');
  assert.ok(scope.inputTokens <= scope.inputBudget);
});
