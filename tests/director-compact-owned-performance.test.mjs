import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorCompactAllocation } from '../backend/director-compact-plan.mjs';
import { compileDirectorCompactCausalPlan } from '../backend/director-compact-causal-plan.mjs';
import { directorCompactFilmDirectionSchema } from '../backend/director-compact-film-direction.mjs';
import { directorCompactWritingContractDirectionMessages } from '../backend/director-compact-writing-contract.mjs';
import { directorStorySpeechRule } from '../backend/director-story.mjs';
import { directorCompactOwnedPerformanceSchema, directorCompactOwnedPerformanceMessages, flattenDirectorCompactOwnedPerformance,
  normalizeDirectorCompactOwnedPerformance, runDirectorCompactOwnedPerformance } from '../backend/director-compact-owned-performance.mjs';

const clone = value => structuredClone(value), hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const words = '우리는 이 영화를 만들고 있어. The camera is a character in our film.';
function fixture(kind = 'person') {
  const references = kind === 'empty' ? [] : [{ id: kind, sourceId: `source_${kind}`, role: 'auto', label: kind, description: 'Original reference.' }];
  const project = { targetSeconds: 60, idea: '', script: `NARRATOR\n${words}`, style: 'Original quiet style.', language: 'English', spokenLanguage: 'English', references,
    referenceAnalysis: references.map(r => ({ referenceId: r.id, description: 'Original observation.' })), comments: ['An open ending is intended.'] };
  const story = { title: `A ${kind} film`, synopsis: 'A quiet view accompanies speech.', bible: 'Original world facts.',
    script: `A quiet view remains.\nNARRATOR\n${words}\n\nThe question stays open.`, endingPrompt: 'The question stays open.', characters: [],
    locations: [{ id: 'place', name: 'Place', description: 'Original setting.', referenceIds: references.map(r => r.id) }], provenance: { original: true } };
  const allocation = directorCompactAllocation(project, { shotCount: 6 }), raw = { filmTreatment: 'One visual approach.', audioTreatment: 'A narrated voice settles into silence.',
    initialState: 'The before situation.', clips: Object.fromEntries(allocation.slots.map((slot, index) => [slot.id, { title: `Moment ${index + 1}`, assignedEvent: `Allocated event ${index + 1}.`,
      intendedChange: `Story role ${index + 1}.`, reachedState: `Planned result ${index + 1}.`, transition: index ? 'cut' : 'opening', entryInstruction: 'Continue the existing scene.',
      castIds: [], locationId: 'place', referenceIds: references.map(r => r.id) }])) };
  return { project, story, allocation, plan: compileDirectorCompactCausalPlan(raw, project, story, allocation) };
}
function response(f, text = words) { return { directions: Object.fromEntries(f.allocation.slots.map(slot => [slot.id, { shotId: slot.id,
  segments: { segment_01: { picture: { visual: 'A quiet scene remains visible, including any described expression.', camera: 'The audience sees a steady view.' },
    audio: { sound: 'Wind remains audible.', dialogue: text ? [{ speakerId: '', text, delivery: 'Intentional narration.' }] : [] } },
    segment_02: { picture: { visual: 'The quiet view remains unresolved.', camera: 'The same viewpoint.' }, audio: { sound: '', dialogue: [] } } },
  fulfilledEvent: 'The written voice was heard.', resultingState: 'The written question remains open, independently of the planned target.' }])) }; }
const opts = f => ({ project: f.project, story: f.story, authoritativePlan: f.plan, allocation: f.allocation, modelId: 'fixed-model' });
function runtimeFor(f, { repair = false, invalidFirst = false, truncated = false, unavailableReview = false } = {}) {
  let writes = 0, reviews = 0;
  return { async admit() { return { contextFits: true }; }, async generate(request) {
    if (request.schema.$defs?.segment?.properties.picture) {
      if (truncated) throw Object.assign(new Error('Writer stopped before JSON finished.'), { code: 'ai-output-truncated', partialOutput: '{"directions":' });
      const value = response(f); if (invalidFirst && !writes++) delete value.directions.shot_004;
      return { output: value, usage: { available: false } };
    }
    if (request.schema.properties.directions) {
      const initial = normalizeDirectorCompactOwnedPerformance(response(f), f.project, f.story, f.plan, f.allocation);
      return { directions: Object.fromEntries(Object.keys(request.schema.properties.directions.properties).map(id => {
        const row = clone(initial.directions[id]); row.segments[0].visual = 'A newly reviewed visible action.'; row.resultingState = 'An independently repaired written situation.'; return [id, row];
      })) };
    }
    if (unavailableReview) throw Object.assign(new Error('Review context unavailable.'), { code: 'ai-context-too-large' });
    const input = JSON.parse(request.messages[1].content), value = { storyCoverage: 'unclear', endingCoverage: 'unclear', authoredDirections: 'preserved', summary: 'Advisory written assessment.', findings: [] };
    if (repair && !reviews++) value.findings = [{ kind: 'event-scope', severity: 'contradiction', shotId: 'shot_001',
      leftFactId: input.authoritativePlan.clips.shot_001.assignedEvent.factId, rightFactId: input.writtenDirections[0].segments[0].visual.factId,
      explanation: 'The assigned event differs from the actual direction.', repair: { target: 'direction', instruction: 'Reconcile this cited local action.' } }];
    return value;
  } };
}

test('grouped schema only nests the existing exact fields, hard caps, speaker enum and window identities', () => {
  const f = fixture(), base = directorCompactFilmDirectionSchema(f.project, f.story, f.plan, f.allocation), grouped = directorCompactOwnedPerformanceSchema(f.project, f.story, f.plan, f.allocation);
  const segment = grouped.$defs.segment; assert.deepEqual(Object.keys(segment.properties), ['picture', 'audio']);
  assert.deepEqual(Object.keys(segment.properties.picture.properties), ['visual', 'camera']); assert.deepEqual(Object.keys(segment.properties.audio.properties), ['sound', 'dialogue']);
  const restored = clone(grouped); restored.$defs.segment = { type: 'object', additionalProperties: false,
    properties: { ...segment.properties.picture.properties, ...segment.properties.audio.properties }, required: [...segment.properties.picture.required, ...segment.properties.audio.required] };
  assert.equal(JSON.stringify(restored), JSON.stringify(base)); assert.deepEqual(restored, base);
  assert.equal(segment.properties.audio.properties.dialogue.items.properties.text.maxLength, 240);
  assert.deepEqual(segment.properties.audio.properties.dialogue.items.properties.speakerId.enum, ['']); assert.ok(JSON.stringify(grouped).length < 16384);
});
test('dedicated owner messages preserve the entire base user JSON and hashes without stacking earlier prompt suffixes', () => {
  const f = fixture(), before = clone(f), base = directorCompactWritingContractDirectionMessages(f.project, f.story, f.plan, f.allocation),
    owned = directorCompactOwnedPerformanceMessages(f.project, f.story, f.plan, f.allocation);
  assert.equal(owned[1].content, base[1].content); assert.equal(hash(JSON.parse(owned[1].content)), hash(JSON.parse(base[1].content)));
  assert.ok(owned[0].content.includes('audio.dialogue owns')); assert.ok(owned[0].content.includes('visually quiet shot can develop through sound'));
  assert.ok(owned[0].content.includes(directorStorySpeechRule(f.project))); assert.equal(owned[0].content.includes('Writing guide for the existing fields'), false);
  assert.deepEqual(f, before);
});
test('flatten copies literal picture, sound, exact speech, language and actual declarations without deletion or target substitution', () => {
  const f = fixture('animal'), raw = response(f), before = clone(raw), flat = flattenDirectorCompactOwnedPerformance(raw, f.project, f.story, f.plan, f.allocation),
    normalized = normalizeDirectorCompactOwnedPerformance(raw, f.project, f.story, f.plan, f.allocation);
  for (const slot of f.allocation.slots) {
    const row = raw.directions[slot.id], target = flat.directions[slot.id];
    assert.deepEqual(target.segments.segment_01, { ...row.segments.segment_01.picture, ...row.segments.segment_01.audio });
    assert.equal(target.segments.segment_01.dialogue[0].text, words); assert.equal(target.fulfilledEvent, row.fulfilledEvent); assert.equal(target.resultingState, row.resultingState);
    assert.notEqual(target.resultingState, f.plan.boundaries[f.plan.clips[slot.id].endBoundaryId].state); assert.notEqual(target.resultingState, target.segments.segment_02.visual);
    assert.deepEqual(normalized.directions[slot.id].segments.map(s => [s.start, s.end]), [[0, 5], [5, 10]]);
  }
  assert.deepEqual(raw, before);
});
test('optional silence, nonhuman narration, metaphor and authored filmmaking words remain legitimate raw output', () => {
  const f = fixture('landscape');
  for (const text of ['', words, 'I am a landscape remembering the sea.', 'The camera is part of our film.']) {
    const raw = response(f, text), normalized = normalizeDirectorCompactOwnedPerformance(raw, f.project, f.story, f.plan, f.allocation);
    assert.deepEqual(normalized.directions.shot_001.segments[0].dialogue.map(d => d.text), text ? [text] : []);
    assert.equal(normalized.directions.shot_001.segments[1].sound, ''); assert.equal(normalized.directions.shot_001.segments[0].visual, raw.directions.shot_001.segments.segment_01.picture.visual);
  }
});
test('unknown/missing groups, misplaced track fields, invalid IDs and generated timestamps are rejected without editing raw output', () => {
  const f = fixture();
  for (const mutate of [raw => delete raw.directions.shot_001.segments.segment_01.audio, raw => raw.directions.shot_001.segments.segment_01.picture.sound = 'Wrong owner.',
    raw => raw.directions.shot_001.segments.segment_01.audio.visual = 'Wrong owner.', raw => raw.directions.shot_001.segments.segment_01.start = 0,
    raw => raw.directions.shot_001.shotId = 'shot_002', raw => delete raw.directions.shot_004, raw => raw.directions.shot_007 = clone(raw.directions.shot_001)]) {
    const raw = response(f); mutate(raw); const before = clone(raw);
    assert.throws(() => normalizeDirectorCompactOwnedPerformance(raw, f.project, f.story, f.plan, f.allocation)); assert.deepEqual(raw, before);
  }
});
for (const kind of ['empty', 'animal', 'landscape']) test(`${kind} has two base calls with raw grouped/pre-review/final outputs and stable request trace numbers`, async () => {
  const f = fixture(kind), before = clone(f), records = [], progress = [];
  const result = await runDirectorCompactOwnedPerformance({ ...opts(f), runtime: runtimeFor(f), generateOptions: { seed: 141000 },
    stageGenerateOptions: { default: { reasoningTokens: 0, samplingProfile: 'default' }, 'whole-plan-review': { reasoningTokens: 1024, samplingProfile: 'grounded' } },
    onRecord: record => records.push(clone(record)), onProgress: event => progress.push(clone(event)) });
  assert.equal(result.actualCalls, 2); assert.equal(result.expectedCalls, 2); assert.equal(records.length, 2);
  assert.deepEqual(result.calls.map(c => c.stage), ['owned-film-direction', 'whole-plan-review']);
  for (const [i, call] of result.calls.entries()) assert.deepEqual(progress.filter(e => e.stage === call.stage).map(e => e.number), [i + 1, i + 1]);
  assert.deepEqual(result.rawPerformance, result.calls[0].rawOutput); assert.deepEqual(result.mergedDirections, result.plan.shots.map(s => s.direction));
  assert.deepEqual(result.sourceHashes, { input: hash(f.project), story: hash(f.story), authoritativePlan: hash(f.plan), allocation: hash(f.allocation) });
  assert.deepEqual(f, before); assert.deepEqual(result.story, f.story); assert.equal(result.productionExecutable, false);
  assert.equal(result.calls[1].request.reasoningTokens, 1024); assert.equal(result.calls[1].request.samplingProfile, 'grounded');
  assert.ok(result.calls.every(c => c.request.seed === 141000));
});
test('one existing finite affected repair can change final direction without rewriting the original grouped or pre-review outputs', async () => {
  const f = fixture(), result = await runDirectorCompactOwnedPerformance({ ...opts(f), runtime: runtimeFor(f, { repair: true }), maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 4); assert.equal(result.repairs.length, 1);
  assert.deepEqual(result.calls.map(c => c.stage), ['owned-film-direction', 'whole-plan-review', 'repair-timed-batch', 'repaired-plan-review']);
  const original = result.rawPerformance.directions.shot_001.segments.segment_01.picture.visual;
  assert.equal(result.mergedDirections[0].segments[0].visual, original); assert.notEqual(result.plan.shots[0].direction.segments[0].visual, original);
  assert.deepEqual(result.mergedDirections, result.repairs[0].before); assert.deepEqual(result.authoritativePlan, f.plan); assert.deepEqual(result.story, f.story);
  assert.equal(result.productionExecutable, false);
});
test('bounded format retry retains the rejected raw grouping and exact source while preserving two-call base meaning', async () => {
  const f = fixture(), result = await runDirectorCompactOwnedPerformance({ ...opts(f), runtime: runtimeFor(f, { invalidFirst: true }), maxFormatAttempts: 2 });
  assert.equal(result.actualCalls, 3); assert.equal(result.expectedCalls, 2); assert.equal(result.calls[0].status, 'failed'); assert.ok(result.calls[0].rawOutput);
  assert.equal(result.calls[0].request.messages[1].content, result.calls[1].request.messages[1].content); assert.equal(result.calls[1].request.messages.length, 3);
  assert.deepEqual(result.story, f.story); assert.deepEqual(result.authoritativePlan, f.plan);
});
test('truncation and advisory review failure retain actual partial/raw outputs without manufactured quality readiness', async () => {
  const f = fixture(); await assert.rejects(runDirectorCompactOwnedPerformance({ ...opts(f), runtime: runtimeFor(f, { truncated: true }) }), error => {
    assert.equal(error.compactResult.rawPerformance, null); assert.deepEqual(error.compactResult.mergedDirections, []);
    assert.equal(error.compactResult.calls[0].error.partialOutput, '{"directions":'); assert.equal(error.compactResult.productionExecutable, false); return true;
  });
  const result = await runDirectorCompactOwnedPerformance({ ...opts(f), runtime: runtimeFor(f, { unavailableReview: true }) });
  assert.equal(result.actualCalls, 2); assert.ok(result.rawPerformance); assert.equal(result.mergedDirections.length, 6); assert.equal(result.review, null);
  assert.equal(result.writtenSemanticAssessment.contradictions, null); assert.equal(result.productionExecutable, false);
});
test('fixed-source validation, cancellation and exact admission reject without extra generation or source changes', async () => {
  const f = fixture(); let invoked = 0;
  const runtime = { async generate() { invoked++; throw new Error('Unexpected generation.'); } };
  await assert.rejects(runDirectorCompactOwnedPerformance({ ...opts(f), runtime, contextTokens: 4096, maxTokens: 4096 }), /budgets/);
  await assert.rejects(runDirectorCompactOwnedPerformance({ ...opts(f), runtime, allocation: { ...f.allocation, targetSeconds: 61 } }), /exact original/);
  await assert.rejects(runDirectorCompactOwnedPerformance({ ...opts(f), runtime, signal: AbortSignal.abort() }), error => error.compactResult.status === 'cancelled');
  await assert.rejects(runDirectorCompactOwnedPerformance({ ...opts(f), runtime: { ...runtime, async admit() { throw Object.assign(new Error('Context too large.'), { code: 'ai-context-too-large' }); } } }), error => {
    assert.equal(error.compactResult.calls[0].nativeGenerateCalled, false); return true;
  });
  assert.equal(invoked, 0);
});
test('omitted message hook preserves the pre-hook default request digest and equals the explicit default factory', async () => {
  const f = fixture('empty');
  // Captured before adding the optional message hook.
  assert.equal(hash(directorCompactOwnedPerformanceMessages(f.project, f.story, f.plan, f.allocation)), '4ff33192116bba4dc76ff118fd4ca2ed7ea902b6280599b997d7a72da2eeafd5');
  const implicit = await runDirectorCompactOwnedPerformance({ ...opts(f), runtime: runtimeFor(f) });
  const explicit = await runDirectorCompactOwnedPerformance({ ...opts(f), runtime: runtimeFor(f), performanceMessages: directorCompactOwnedPerformanceMessages });
  assert.deepEqual(implicit.calls.map(c => c.request), explicit.calls.map(c => c.request));
});
test('optional message factory receives deep source clones and can change only its system without mutating fixed input', async () => {
  const f = fixture(), before = clone(f);
  const result = await runDirectorCompactOwnedPerformance({ ...opts(f), runtime: runtimeFor(f), performanceMessages(project, story, plan, allocation) {
    const messages = directorCompactOwnedPerformanceMessages(project, story, plan, allocation);
    project.style = 'Changed local clone.'; story.provenance.original = false; plan.clips.shot_001.assignedEvent = 'Changed local clone.'; allocation.slots[0].duration = 99;
    messages[0].content = 'A custom system with unchanged full source data.'; return messages;
  } });
  assert.deepEqual(f, before); assert.deepEqual(result.story, f.story); assert.deepEqual(result.authoritativePlan, f.plan); assert.deepEqual(result.allocation, f.allocation);
  assert.equal(result.calls[0].request.messages[0].content, 'A custom system with unchanged full source data.'); assert.equal(result.actualCalls, 2);
});
test('message hook contract rejects changed source JSON or invalid roles before generation without semantic output rules', async () => {
  const f = fixture(); let invoked = 0;
  for (const change of [messages => messages[1].content += ' ', messages => messages[0].role = 'user', messages => messages[0].content = '',
    messages => messages.push({ role: 'user', content: 'An extra stage input.' })]) {
    await assert.rejects(runDirectorCompactOwnedPerformance({ ...opts(f), runtime: { async generate() { invoked++; } }, performanceMessages(...args) {
      const messages = directorCompactOwnedPerformanceMessages(...args); change(messages); return messages;
    } }), error => {
      assert.ok(error.message.includes('unchanged complete original user JSON')); assert.equal(error.compactResult.actualCalls, 0); assert.equal(error.compactResult.productionExecutable, false); return true;
    });
  }
  assert.equal(invoked, 0);
});
