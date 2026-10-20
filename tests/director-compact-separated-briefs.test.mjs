import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorCompactAllocation } from '../backend/director-compact-plan.mjs';
import { compileDirectorCompactCausalPlan } from '../backend/director-compact-causal-plan.mjs';
import { directorCompactOwnedPerformanceMessages, runDirectorCompactOwnedPerformance } from '../backend/director-compact-owned-performance.mjs';
import { projectDirectorCompactSeparatedBriefs, restoreDirectorCompactSeparatedBriefs, directorCompactSeparatedBriefsMessages,
  runDirectorCompactSeparatedBriefs } from '../backend/director-compact-separated-briefs.mjs';

const clone = value => structuredClone(value), hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function fixture() {
  const project = { targetSeconds: 60, idea: '', script: 'NARRATOR\n원래 말. The original words.', style: 'Original symbolic style.', language: 'English', spokenLanguage: 'English',
    references: [], referenceAnalysis: [], comments: ['An open question remains.'] };
  const story = { title: 'A film', synopsis: 'A change leaves its meaning open.', bible: 'Original world facts.', script: 'A change is perceived. The final question remains open.',
    endingPrompt: 'The question remains open.', characters: [], locations: [{ id: 'place', name: 'Place', description: 'Original setting.', referenceIds: [] }] };
  const allocation = directorCompactAllocation(project, { shotCount: 6 }), raw = { filmTreatment: 'One visual approach.', audioTreatment: 'Natural sound and silence.', initialState: 'The before situation.',
    clips: Object.fromEntries(allocation.slots.map((slot, index) => [slot.id, { title: `Moment ${index + 1}`, assignedEvent: `Assigned event ${index + 1}.`, intendedChange: 'Its open meaning.',
      reachedState: `Planned result ${index + 1}.`, transition: index ? 'cut' : 'opening', entryInstruction: `Original proposal ${index + 1}.  원래 공백도 그대로.`,
      castIds: [], locationId: 'place', referenceIds: [] }])) };
  return { project, story, allocation, plan: compileDirectorCompactCausalPlan(raw, project, story, allocation) };
}
function response(f) { return { directions: Object.fromEntries(f.allocation.slots.map(slot => [slot.id, { shotId: slot.id,
  segments: { segment_01: { picture: { visual: 'An actual visible development.', camera: 'A quiet view.' }, audio: { sound: '', dialogue: [] } },
    segment_02: { picture: { visual: 'An unresolved visible consequence.', camera: 'The view continues.' }, audio: { sound: 'Natural wind.', dialogue: [] } } },
  fulfilledEvent: 'The actual written development occurred.', resultingState: 'The actual written consequence remains unresolved.' }])) }; }
const options = f => ({ project: f.project, story: f.story, authoritativePlan: f.plan, allocation: f.allocation, modelId: 'fixed-model' });
function runtimeFor(f, requests = [], repair = false) {
  let reviews = 0;
  return { async admit(request) { requests.push({ kind: 'admit', request: clone(request) }); return { contextFits: true }; }, async generate(request) {
    requests.push({ kind: 'generate', request: clone(request) });
    if (request.schema.$defs?.segment?.properties.picture) return response(f);
    if (request.schema.properties.directions) return { directions: Object.fromEntries(Object.keys(request.schema.properties.directions.properties).map(id => [id,
      { shotId: id, segments: [{ start: 0, end: 5, visual: 'A revised actual action.', camera: 'Its view.', sound: '', dialogue: [] },
        { start: 5, end: 10, visual: 'A revised actual result.', camera: 'Its view.', sound: '', dialogue: [] }], fulfilledEvent: 'A revised event.', resultingState: 'A revised written result.' }])) };
    const input = JSON.parse(request.messages[1].content), value = { storyCoverage: 'unclear', endingCoverage: 'unclear', authoredDirections: 'preserved', summary: 'Advisory assessment.', findings: [] };
    if (repair && !reviews++) value.findings = [{ kind: 'event-scope', severity: 'contradiction', shotId: 'shot_001', leftFactId: input.authoritativePlan.clips.shot_001.assignedEvent.factId,
      rightFactId: input.writtenDirections[0].segments[0].visual.factId, explanation: 'The written event differs.', repair: { target: 'direction', instruction: 'Reconcile this local action.' } }];
    return value;
  } };
}

test('pure codec separates exact role/text before core briefs and restores every source value, key order and canonical digest', () => {
  const f = fixture(), before = clone(f), input = JSON.parse(directorCompactOwnedPerformanceMessages(f.project, f.story, f.plan, f.allocation)[1].content), original = clone(input);
  const projected = projectDirectorCompactSeparatedBriefs(input), restored = restoreDirectorCompactSeparatedBriefs(projected);
  assert.deepEqual(restored, input); assert.equal(JSON.stringify(restored), JSON.stringify(input)); assert.equal(hash(restored), hash(input));
  assert.deepEqual(projected.canonicalPlanDigest, input.canonicalPlanDigest);
  assert.deepEqual(Object.keys(projected).slice(-2), ['stagingProposals', 'shotBriefs']);
  assert.deepEqual(projected.stagingProposals, input.shotBriefs.map(brief => ({ shotId: brief.id, stagingNote: brief.stagingNote })));
  for (const [index, brief] of projected.shotBriefs.entries()) {
    assert.equal(Object.hasOwn(brief, 'stagingNote'), false); const { stagingNote, ...originalCore } = input.shotBriefs[index]; assert.deepEqual(brief, originalCore);
    assert.equal(projected.stagingProposals[index].stagingNote.role, stagingNote.role); assert.equal(projected.stagingProposals[index].stagingNote.text, stagingNote.text);
  }
  assert.deepEqual(input, original); assert.deepEqual(f, before);
});
test('duplicate, missing, unknown, unused or inline proposal residues are technical join failures without source rewriting', () => {
  const f = fixture(), input = JSON.parse(directorCompactOwnedPerformanceMessages(f.project, f.story, f.plan, f.allocation)[1].content), projected = projectDirectorCompactSeparatedBriefs(input);
  for (const change of [value => value.stagingProposals.push(clone(value.stagingProposals[0])), value => value.stagingProposals.pop(),
    value => value.stagingProposals[0].shotId = 'unknown', value => value.shotBriefs[0].stagingNote = clone(value.stagingProposals[0].stagingNote),
    value => value.stagingProposals[0].extra = 'Unused metadata.', value => value.shotBriefs[0].id = value.shotBriefs[1].id]) {
    const value = clone(projected); change(value); const before = clone(value); assert.throws(() => restoreDirectorCompactSeparatedBriefs(value)); assert.deepEqual(value, before);
  }
});
test('message factory changes layout only with the exact original system and no new source-role or authority text', () => {
  const f = fixture(), original = directorCompactOwnedPerformanceMessages(f.project, f.story, f.plan, f.allocation), actual = directorCompactSeparatedBriefsMessages(f.project, f.story, f.plan, f.allocation);
  assert.deepEqual(actual[0], original[0]); assert.equal(actual[1].role, original[1].role);
  assert.equal(JSON.stringify(restoreDirectorCompactSeparatedBriefs(JSON.parse(actual[1].content))), original[1].content);
  const parsed = JSON.parse(actual[1].content); assert.equal(parsed.authority.suppliedScript, f.project.script); assert.equal(parsed.completeStory.script, f.story.script);
});
test('actual admit, generation and record all receive the same verified projected JSON with two unchanged native stages', async () => {
  const f = fixture(), before = clone(f), requests = [], records = [];
  const result = await runDirectorCompactSeparatedBriefs({ ...options(f), runtime: runtimeFor(f, requests), onRecord: record => records.push(clone(record)) });
  const expected = directorCompactSeparatedBriefsMessages(f.project, f.story, f.plan, f.allocation);
  assert.deepEqual(requests[0].request.messages, expected); assert.deepEqual(requests[1].request.messages, expected); assert.deepEqual(records[0].request.messages, expected);
  assert.deepEqual(result.calls[0].request.messages, expected); assert.equal(result.actualCalls, 2); assert.equal(result.expectedCalls, 2);
  assert.deepEqual(result.calls.map(c => c.stage), ['owned-film-direction', 'whole-plan-review']); assert.deepEqual(result.rawPerformance, response(f));
  assert.deepEqual(result.mergedDirections, result.plan.shots.map(s => s.direction)); assert.deepEqual(f, before); assert.equal(result.productionExecutable, false);
});
test('explicit layout supports only its built-in lossless mapping, never a callback bypass or changed system/core facts', async () => {
  const f = fixture(); let generated = 0;
  for (const change of [messages => messages[0].content += ' Extra instructions.', messages => { const data = JSON.parse(messages[1].content); data.shotBriefs[0].event = 'Changed fact.'; messages[1].content = JSON.stringify(data); },
    messages => { const data = JSON.parse(messages[1].content); data.stagingProposals.reverse(); messages[1].content = JSON.stringify(data); }]) {
    await assert.rejects(runDirectorCompactOwnedPerformance({ ...options(f), runtime: { async generate() { generated++; } }, performanceLayout: 'separated-proposals', performanceMessages(...args) {
      const messages = directorCompactSeparatedBriefsMessages(...args); change(messages); return messages;
    } }), /built-in projection/);
  }
  await assert.rejects(runDirectorCompactOwnedPerformance({ ...options(f), runtime: { async generate() { generated++; } }, performanceLayout: () => true }), /explicit supported/);
  await assert.rejects(runDirectorCompactOwnedPerformance({ ...options(f), runtime: { async generate() { generated++; } }, performanceMessages: directorCompactSeparatedBriefsMessages }), /unchanged complete original/);
  assert.equal(generated, 0);
});
test('existing bounded review repair can alter final directions while original source and initial grouped performance remain separate', async () => {
  const f = fixture(), result = await runDirectorCompactSeparatedBriefs({ ...options(f), runtime: runtimeFor(f, [], true), maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 4); assert.equal(result.repairs.length, 1); assert.equal(result.productionExecutable, false);
  assert.deepEqual(result.calls.map(c => c.stage), ['owned-film-direction', 'whole-plan-review', 'repair-timed-batch', 'repaired-plan-review']);
  assert.equal(result.mergedDirections[0].segments[0].visual, result.rawPerformance.directions.shot_001.segments.segment_01.picture.visual);
  assert.notEqual(result.plan.shots[0].direction.segments[0].visual, result.mergedDirections[0].segments[0].visual);
  assert.deepEqual(result.story, f.story); assert.deepEqual(result.authoritativePlan, f.plan); assert.deepEqual(result.allocation, f.allocation);
});
