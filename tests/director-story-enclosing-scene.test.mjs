import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { directorAutomaticSceneId, directorStoryDraftSchema, directorStoryDraftMessages,
  normalizeDirectorStoryNarrativeDraft, directorStoryWorldTasks, directorStorySpatialRoleScope,
  directorStorySpatialRoleMessages, directorStoryDirectionScopes, directorStoryDirectionMessages,
  normalizeDirectorStoryDirection } from '../backend/director-story.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const frozen = () => JSON.parse(readFileSync(new URL('./fixtures/director-12s-gold-scene-failure.json', import.meta.url), 'utf8'));
const narrative = draft => ({ ...Object.fromEntries(['title','synopsis','bible','script','endingPrompt','characters','locations'].map(key => [key, structuredClone(draft[key])])),
  objective: draft.continuity.objective, beats: draft.beats.map(({ groupId, ...beat }) => ({ ...beat })) });
const schemaFor = (project, mode = 'references') => directorStoryDraftSchema(project.references, project.targetSeconds, mode,
  { narrativeOnly: true, enclosingSceneId: directorAutomaticSceneId(project, mode) });

test('actual gold story cannot declare furniture as its app-owned short-film scene or bypass the contract with an optimistic role review', () => {
  const f = frozen(), before = structuredClone(f), wire = narrative(f.draft), schema = schemaFor(f.project);
  assert.equal(f.spatialReview.passed, true, 'the historical native role critic wrongly approved a declared table');
  assert.equal(wire.locations[0].id, 'left_table');
  assert.equal(directorAutomaticSceneId(f.project, 'references'), 'scene_1');
  assert.deepEqual(schema.properties.locations.items.properties.id.enum, ['scene_1']);
  assert.deepEqual(schema.properties.beats.items.properties.locationId.enum, ['scene_1']);
  assert.throws(() => validateLocalAiOutput(wire, schema));
  assert.throws(() => normalizeDirectorStoryNarrativeDraft(wire, f.project, { mode: 'references' }), /app-owned enclosing scene_1/);
  const inconsistent = structuredClone(wire); inconsistent.locations[0].id = 'scene_1';
  assert.throws(() => normalizeDirectorStoryNarrativeDraft(inconsistent, f.project, { mode: 'references' }), /EVERY beat/);
  assert.deepEqual(f, before, 'rejection never remaps the existing failed draft or source authorities');
});

test('a newly written enclosing scene preserves distinct furniture positions and every complete native event while making one world, not one world per object', () => {
  const f = frozen(), before = structuredClone(f), wire = narrative(f.draft);
  wire.locations = [{ ...wire.locations[0], id: 'scene_1', name: 'Ornate Room', description: f.project.referenceAnalysis[0].setting }];
  wire.beats = wire.beats.map(beat => ({ ...beat, locationId: 'scene_1' }));
  validateLocalAiOutput(wire, schemaFor(f.project));
  const story = normalizeDirectorStoryNarrativeDraft(wire, f.project, { mode: 'references' }), tasks = directorStoryWorldTasks(story);
  assert.equal(tasks.length, 1); assert.equal(tasks[0].locationId, 'scene_1');
  assert.ok(story.beats.every(beat => beat.locationId === 'scene_1' && beat.groupId === tasks[0].groupId));
  assert.equal(story.script, f.draft.script); assert.equal(story.endingPrompt, f.draft.endingPrompt);
  for (const [index, beat] of story.beats.entries()) for (const key of ['description','cause','result','characterIds']) assert.deepEqual(beat[key], f.draft.beats[index][key]);
  assert.match(story.beats[0].description, /dark wooden table/); assert.match(story.beats[2].description, /white-clothed table/);
  assert.equal(story.status, 'draft'); assert.equal(story.worldPrepared, false); assert.equal(story.directionReview, undefined,
    'an app scene identity proves only structural scope, not semantics or rendered-film quality');
  const scope = directorStorySpatialRoleScope(f.project, story), request = JSON.parse(directorStorySpatialRoleMessages(f.project, story, scope)[1].content);
  assert.equal(request.story.script, f.draft.script); assert.equal(request.authority.references[0].observed.setting, f.project.referenceAnalysis[0].setting);
  assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget); assert.deepEqual(f, before);
});

test('writer receives a container identity with full observed settings and uncertainty, never source-derived furniture IDs or an invented plot', () => {
  const f = frozen(), before = structuredClone(f), messages = directorStoryDraftMessages(f.project, 'references', undefined, { narrativeOnly: true });
  const request = JSON.parse(messages[1].content);
  assert.equal(request.enclosingScene.id, 'scene_1'); assert.match(request.enclosingScene.contract, /same locationId on EVERY beat/);
  assert.match(request.enclosingScene.contract, /same sceneId never means the same actor or prop position/);
  assert.match(request.enclosingScene.contract, /if those do not establish a space, invent a coherent fictional scene without claiming it was observed/);
  assert.deepEqual(request.references[0].observed, Object.fromEntries(['description','subjects','setting','style','uncertainties'].map(key => [key, f.project.referenceAnalysis[0][key]])));
  const unknown = structuredClone(f.project); unknown.referenceAnalysis[0].setting = 'Not visible.';
  unknown.referenceAnalysis[0].uncertainties = ['No enclosing environment can be established from this image.'];
  const unknownRequest = JSON.parse(directorStoryDraftMessages(unknown, 'references', undefined, { narrativeOnly: true })[1].content);
  assert.deepEqual(unknownRequest.references[0].observed.uncertainties, unknown.referenceAnalysis[0].uncertainties);
  assert.equal(unknownRequest.references[0].observed.setting, 'Not visible.'); assert.deepEqual(f, before);
});

test('all human plot authorities, authored mode and multi-set durations retain their existing identities without a single-scene restriction', () => {
  const f = frozen(), wire = narrative(f.draft), human = 'Move from the room into the garden with the object.';
  for (const edit of [project => project.idea = human, project => project.script = human, project => project.style = human,
    project => project.references[0].description = human]) {
    const project = structuredClone(f.project); edit(project);
    assert.equal(directorAutomaticSceneId(project, 'references'), null);
    assert.equal(schemaFor(project).properties.beats.items.properties.locationId.enum, undefined);
    assert.equal(JSON.parse(directorStoryDraftMessages(project, 'references', undefined, { narrativeOnly: true })[1].content).enclosingScene, undefined);
    assert.doesNotThrow(() => normalizeDirectorStoryNarrativeDraft(wire, project, { mode: 'references' }));
  }
  assert.equal(directorAutomaticSceneId({ ...f.project, targetSeconds: 60 }, 'references'), null);
  assert.equal(directorAutomaticSceneId(f.project, 'script'), null); assert.equal(directorAutomaticSceneId(f.project, 'idea'), null);
  assert.throws(() => directorStoryDraftSchema([], 60, 'references', { narrativeOnly: true, enclosingSceneId: 'scene_1' }), TypeError);
  assert.throws(() => directorStoryDraftSchema([], 12, 'script', { enclosingSceneId: 'scene_1' }), TypeError);
});

test('actual gold initial-state and identity scopes retain semantic review after exact registration and never reinterpret the initial snapshot as after pickup', () => {
  const f = frozen(), before = structuredClone(f);
  const scopes = directorStoryDirectionScopes(f.project, f.draft, { atomic: true, partition: true, contextTokens: 8192 });
  for (const criterion of ['prop_coverage','cast_prop_separation']) {
    const scope = scopes.find(item => item.kind === 'world-geometry' && item.criteria[0] === criterion);
    const messages = directorStoryDirectionMessages(f.project, f.draft, undefined, scope), request = JSON.parse(messages[1].content);
    assert.deepEqual(request.story.group.props, f.draft.continuity.groups[0].props);
    assert.deepEqual(request.story.beats.map(beat => beat.description), f.draft.beats.map(beat => beat.description));
    assert.equal(request.story.script, f.draft.script); assert.match(messages[0].content, /applicationRegistrationReview/);
    const nativeCheck = f.checks.find(check => check.criterion === criterion);
    assert.equal(normalizeDirectorStoryDirection({ checks: [nativeCheck] }, scope).passed, false,
      'text instructions and structural registration never turn a semantic model rejection into approval');
    assert.ok(scope.estimatedInputTokens <= scope.inputTokenBudget);
    if (criterion === 'prop_coverage') {
      assert.match(messages[0].content, /initial snapshot never describes custody AFTER pickup/);
      assert.match(messages[0].content, /actual initialState owner\/location\/visibility and earliest incompatible event source\/recipient together/);
    } else {
      assert.notEqual(f.draft.continuity.groups[0].props[0].id, f.draft.characters[0].id);
      assert.match(messages[0].content, /Distinct supplied ID strings cannot be claimed equal through ownership/);
      assert.match(messages[0].content, /living duplicate can have different IDs/);
    }
  }
  assert.deepEqual(f, before);
});
