import test from 'node:test';
import assert from 'node:assert/strict';
import { directorCompactAllocation } from '../backend/director-compact-plan.mjs';
import { compileDirectorCompactCausalPlan } from '../backend/director-compact-causal-plan.mjs';
import { directorCompactOwnedPerformanceSchema, directorCompactOwnedPerformanceMessages, normalizeDirectorCompactOwnedPerformance } from '../backend/director-compact-owned-performance.mjs';
import { directorCompactAudiencePerformanceMessages, runDirectorCompactAudiencePerformance } from '../backend/director-compact-audience-performance.mjs';
import { directorStorySpeechRule } from '../backend/director-story.mjs';

const clone = value => structuredClone(value), words = '원문 대사 그대로. An intentionally spoken line.';
function fixture(kind = 'empty') {
  const references = kind === 'empty' ? [] : [{ id: kind, sourceId: `source_${kind}`, role: 'auto', label: kind, description: 'Original reference.' }];
  const project = { targetSeconds: 60, idea: '', script: `NARRATOR\n${words}`, style: 'Original symbolic style.', language: 'English', spokenLanguage: 'English', references,
    referenceAnalysis: references.map(r => ({ referenceId: r.id, description: 'Original observation.' })), comments: ['Keep the final ambiguity.'] };
  const story = { title: `A ${kind} film`, synopsis: 'A changing experience reveals a still-open meaning.', bible: 'Original world and identities.',
    script: `A change is perceived. Its meaning remains an open question.\nNARRATOR\n${words}`, endingPrompt: 'The final question remains open.',
    characters: [], locations: [{ id: 'place', name: 'Place', description: 'Original setting.', referenceIds: references.map(r => r.id) }] };
  const allocation = directorCompactAllocation(project, { shotCount: 6 }), raw = { filmTreatment: 'Original visual approach.', audioTreatment: 'The sound can settle into silence.', initialState: 'The before situation.',
    clips: Object.fromEntries(allocation.slots.map((slot, index) => [slot.id, { title: `Moment ${index + 1}`, assignedEvent: `Assigned event ${index + 1}.`, intendedChange: 'Its still-open meaning.',
      reachedState: `Planned target ${index + 1}.`, transition: index ? 'cut' : 'opening', entryInstruction: 'Enter from previous progress.', castIds: [], locationId: 'place', referenceIds: references.map(r => r.id) }])) };
  return { project, story, allocation, plan: compileDirectorCompactCausalPlan(raw, project, story, allocation) };
}
function response(f) { return { directions: Object.fromEntries(f.allocation.slots.map(slot => [slot.id, { shotId: slot.id,
  segments: { segment_01: { picture: { visual: 'A compatible invented screen detail develops.', camera: 'The audience sees its progression.' },
    audio: { sound: 'A compatible sound changes.', dialogue: [{ speakerId: '', text: words, delivery: 'Intentional narration.' }] } },
    segment_02: { picture: { visual: 'The visible detail retains an unresolved implication.', camera: 'A quiet view holds.' }, audio: { sound: '', dialogue: [] } } },
  fulfilledEvent: 'The actual invented detail developed.', resultingState: 'The audience sees a still-unresolved situation.' }])) }; }
function runtimeFor(f, repair = false) {
  let reviews = 0;
  return { async generate(request) {
    if (request.schema.$defs?.segment?.properties.picture) return response(f);
    if (request.schema.properties.directions) {
      const normalized = normalizeDirectorCompactOwnedPerformance(response(f), f.project, f.story, f.plan, f.allocation);
      return { directions: Object.fromEntries(Object.keys(request.schema.properties.directions.properties).map(id => {
        const row = clone(normalized.directions[id]); row.segments[0].visual = 'A revised compatible visible performance.'; return [id, row];
      })) };
    }
    const data = JSON.parse(request.messages[1].content), value = { storyCoverage: 'unclear', endingCoverage: 'unclear', authoredDirections: 'preserved', summary: 'Advisory assessment only.', findings: [] };
    if (repair && !reviews++) value.findings = [{ kind: 'event-scope', severity: 'contradiction', shotId: 'shot_001',
      leftFactId: data.authoritativePlan.clips.shot_001.assignedEvent.factId, rightFactId: data.writtenDirections[0].segments[0].visual.factId,
      explanation: 'The allocated event and written action differ.', repair: { target: 'direction', instruction: 'Reconcile this local action.' } }];
    return value;
  } };
}
const options = f => ({ project: f.project, sharedStory: f.story, authoritativePlan: f.plan, allocation: f.allocation, modelId: 'fixed-model' });

test('audience factory changes only the dedicated system while full source JSON and native output contract remain unchanged', () => {
  const f = fixture('landscape'), before = clone(f), original = directorCompactOwnedPerformanceMessages(f.project, f.story, f.plan, f.allocation),
    actual = directorCompactAudiencePerformanceMessages(f.project, f.story, f.plan, f.allocation);
  assert.equal(actual[1].content, original[1].content); assert.notEqual(actual[0].content, original[0].content);
  assert.equal(actual[0].content.startsWith(original[0].content), false); assert.equal(actual[0].content.includes('Writing guide for the existing fields'), false);
  assert.ok(actual[0].content.includes('develop compatible depicted contents')); assert.ok(actual[0].content.includes('intended ending and deliberate ambiguity'));
  assert.ok(actual[0].content.includes(directorStorySpeechRule(f.project))); assert.deepEqual(f, before);
  const schema = directorCompactOwnedPerformanceSchema(f.project, f.story, f.plan, f.allocation);
  assert.deepEqual(Object.keys(schema.$defs.segment.properties), ['picture', 'audio']); assert.equal(schema.properties.creativeInterpretation, undefined);
});
for (const kind of ['empty', 'animal', 'landscape']) test(`${kind} reuses two-call instrumentation and preserves original facts plus literal newly invented performance details`, async () => {
  const f = fixture(kind), before = clone(f), records = [];
  const result = await runDirectorCompactAudiencePerformance({ ...options(f), runtime: runtimeFor(f), onRecord: record => records.push(clone(record)) });
  assert.equal(result.actualCalls, 2); assert.equal(result.expectedCalls, 2); assert.equal(records.length, 2);
  assert.deepEqual(result.calls.map(c => c.stage), ['owned-film-direction', 'whole-plan-review']);
  assert.deepEqual(result.calls[0].request.messages, directorCompactAudiencePerformanceMessages(f.project, f.story, f.plan, f.allocation));
  assert.equal(result.calls[0].request.messages[1].content, directorCompactOwnedPerformanceMessages(f.project, f.story, f.plan, f.allocation)[1].content);
  assert.deepEqual(result.rawPerformance, response(f)); assert.deepEqual(result.story, f.story); assert.deepEqual(result.authoritativePlan, f.plan); assert.deepEqual(f, before);
  assert.equal(result.plan.shots[0].direction.segments[0].dialogue[0].text, words);
  assert.equal(result.plan.shots[0].direction.segments[0].visual, response(f).directions.shot_001.segments.segment_01.picture.visual);
  assert.notEqual(result.plan.shots[0].direction.resultingState, result.plan.shots[0].endState);
  assert.equal(result.productionExecutable, false); assert.equal(result.writtenSemanticAssessment.mediaVerified, false);
});
test('existing finite repair remains separate from the initial audience performance and does not create another writing stage', async () => {
  const f = fixture(), result = await runDirectorCompactAudiencePerformance({ ...options(f), runtime: runtimeFor(f, true), maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 4); assert.deepEqual(result.calls.map(c => c.stage), ['owned-film-direction', 'whole-plan-review', 'repair-timed-batch', 'repaired-plan-review']);
  assert.equal(result.mergedDirections[0].segments[0].visual, result.rawPerformance.directions.shot_001.segments.segment_01.picture.visual);
  assert.notEqual(result.plan.shots[0].direction.segments[0].visual, result.mergedDirections[0].segments[0].visual);
  assert.deepEqual(result.story, f.story); assert.deepEqual(result.authoritativePlan, f.plan); assert.equal(result.productionExecutable, false);
});
