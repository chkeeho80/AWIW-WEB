import test from 'node:test';
import assert from 'node:assert/strict';
import {
  directorNarrativePlanAllocation, normalizeDirectorNarrativeStoryboard, directorNarrativeScreenplayRanges,
  directorNarrativeWorldTasks, normalizeDirectorNarrativeWorld, applyDirectorNarrativeWorlds,
  directorNarrativeSourceRolesScopes, normalizeDirectorNarrativeSourceRolesBatch,
  normalizeDirectorNarrativeSourceRoles, unpackDirectorNarrativePlanFacts,
} from '../backend/director-narrative-plan.mjs';

function fixture({ legacySource = true } = {}) {
  const script = Array.from({ length: 8 }, (_, index) =>
    `The landscape region ${index} retains visible stone texture, soft light, distant mountains and a gentle river under the same night sky.`).join(' ');
  const project = { id: 'role-budget-film', targetSeconds: 10, language: 'English', spokenLanguage: 'English',
    idea: '', script: '', style: '', references: [], comments: [], recipeId: 'minimax-h3-ref2va',
    videoSettings: { generateAudio: true }, story: { id: 'source', status: 'confirmed', title: 'One landscape',
      synopsis: 'A connected view of one landscape.', bible: 'The same night landscape.', script,
      endingPrompt: 'The view ends on the same landscape.', characters: [],
      locations: [{ id: 'landscape', name: 'Landscape', description: 'A river between mountain slopes.',
        imagePrompt: 'A river between mountain slopes.', referenceIds: [] }],
      beats: [{ id: 'whole', title: 'One landscape', description: script, cause: 'One starting scene.', result: 'The same scene remains.',
        weight: 1, characterIds: [], locationId: 'landscape', groupId: 'unprepared', referenceIds: [] }],
      continuity: { version: 1, objective: 'Show one landscape.', groups: [{ id: 'unprepared', locationId: 'landscape',
        layout: 'One connected landscape.', axis: 'River to mountains.', cameraSide: 'near', props: [] }] },
      worldPrepared: false, pipeline: 'narrative-first-v1' } };
  const allocation = directorNarrativePlanAllocation(project);
  assert.equal(allocation.shots.length, 1);
  project.story = normalizeDirectorNarrativeStoryboard({ events: [{ id: allocation.shots[0].beatId,
    title: 'One landscape', description: script, cause: 'One starting scene.', result: 'The same scene remains.',
    characterIds: [], locationId: 'landscape', dialogue: [] }] }, project, allocation);
  if (legacySource) {
    // A saved pre-expansion storyboard owns literal screenplay timing. Current
    // expanded production events instead author their roles inline in performance.
    delete project.story.productionScript;
    delete project.story.storyboard.productionSource;
    project.story.storyboard.sourceRanges = directorNarrativeScreenplayRanges(script, allocation);
  }
  const [task] = directorNarrativeWorldTasks(project.story);
  const world = normalizeDirectorNarrativeWorld({ layoutSourceId: 'landscape',
    axis: { fromLandmarkId: 'set_left', toLandmarkId: 'set_right', filmingSide: 'near' },
    openingStill: 'The continuous landscape starts at night with its river and mountain slopes.', initialActors: {}, props: [] }, project.story, task);
  project.story = applyDirectorNarrativeWorlds(project.story, [world]);
  return { project, allocation, script };
}

const payload = scope => unpackDirectorNarrativePlanFacts(JSON.parse(scope.messages.find(message => message.role === 'user').content));
test('legacy literal source cues use bounded output batches while every 8K request retains all source authority', () => {
  const { project, allocation, script } = fixture(), before = structuredClone(project);
  const scopes = directorNarrativeSourceRolesScopes(project, allocation, 0, [], { contextTokens: 8192 });
  assert.ok(scopes.length >= 2);
  const merged = { cues: {} }, seen = [];
  for (const scope of scopes) {
    assert.ok(scope.cueIndices.length <= 4);
    assert.ok(scope.inputTokens <= scope.inputBudget);
    const input = payload(scope);
    assert.equal(input.sourceAction, script);
    assert.equal(input.sourcePassage, script);
    assert.equal(input.sourceCues.map(cue => cue.text).join(''), script);
    assert.deepEqual(input.humanAuthority, payload(scopes[0]).humanAuthority);
    const raw = { cues: Object.fromEntries(scope.cueIndices.map(index => {
      return [String(index), { role: 'established-condition', evidence: 'The continuing source landscape remains established' }];
    })) };
    const valid = normalizeDirectorNarrativeSourceRolesBatch(raw, project, allocation, 0, [], { cueIndices: scope.cueIndices });
    assert.deepEqual(valid, raw);
    Object.assign(merged.cues, valid.cues); seen.push(...scope.cueIndices);
  }
  assert.deepEqual(seen, [0, 1, 2, 3, 4, 5, 6, 7]);
  const roles = normalizeDirectorNarrativeSourceRoles(merged, project, allocation, 0);
  assert.equal(roles.cues.flatMap(cue => cue.parts.map(part => part.text)).join(''), script);
  assert.equal(roles.semanticApproval, false);
  assert.deepEqual(project, before);
  const incomplete = structuredClone(merged); delete incomplete.cues['7'];
  assert.throws(() => normalizeDirectorNarrativeSourceRoles(incomplete, project, allocation, 0));
});

test('expanded production events use inline creative role proposals rather than legacy literal-source batches', () => {
  const { project, allocation } = fixture({ legacySource: false }), before = structuredClone(project);
  assert.deepEqual(directorNarrativeSourceRolesScopes(project, allocation, 0), []);
  assert.deepEqual(project, before);
});

test('a manual story retains its authored direction and skips automatic source-role batches', () => {
  const { project, allocation } = fixture(); project.idea = 'Use my complete authored camera instructions.';
  const before = structuredClone(project);
  assert.deepEqual(directorNarrativeSourceRolesScopes(project, allocation, 0), []);
  assert.deepEqual(project, before);
});
