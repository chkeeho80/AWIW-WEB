import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorCompactAllocation } from '../backend/director-compact-plan.mjs';
import { compileDirectorCompactCausalPlan } from '../backend/director-compact-causal-plan.mjs';
import { directorCompactFilmDirectionSchema } from '../backend/director-compact-film-direction.mjs';
import { directorCompactWritingContractDirectionMessages } from '../backend/director-compact-writing-contract.mjs';
import { directorStorySpeechRule } from '../backend/director-story.mjs';
import { directorCompactSeparatedVisualSchema, directorCompactSeparatedAudioSchema, directorCompactSeparatedVisualMessages,
  directorCompactSeparatedAudioMessages, normalizeDirectorCompactSeparatedVisual, normalizeDirectorCompactSeparatedAudio,
  mergeDirectorCompactSeparatedTracks, runDirectorCompactSeparatedTracks } from '../backend/director-compact-separated-tracks.mjs';

const clone = value => structuredClone(value), hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const exactLine = '우리는 이 영화를 만들고 있어. The camera is a character in our film.';
function fixture(kind = 'person') {
  const references = kind === 'empty' ? [] : [{ id: kind, sourceId: `source_${kind}`, role: 'auto', label: kind, description: 'Original reference prose.' }];
  const project = { targetSeconds: 60, idea: '', script: `NARRATOR\n${exactLine}`, style: 'Original quiet style.', language: 'English', spokenLanguage: 'English', references,
    referenceAnalysis: references.map(ref => ({ referenceId: ref.id, description: 'Original observation.' })), comments: ['Keep the outcome open.'] };
  const story = { title: `A ${kind} film`, synopsis: 'An audible event accompanies a quiet scene.', bible: 'Original world facts.',
    script: `The view remains quiet. A voice speaks.\nNARRATOR\n${exactLine}\n\nThe question remains open.`, endingPrompt: 'The question remains open.',
    characters: [], locations: [{ id: 'place', name: 'Place', description: 'Original setting.', referenceIds: references.map(ref => ref.id) }],
    originalProvenance: { note: 'Extra immutable Story metadata.' } };
  const allocation = directorCompactAllocation(project, { shotCount: 6 }), board = { filmTreatment: 'One shared visual approach.', audioTreatment: 'Wind and intentional speech settle into silence.',
    initialState: 'The situation before the first event.', clips: Object.fromEntries(allocation.slots.map((slot, index) => [slot.id,
      { title: `Moment ${index + 1}`, assignedEvent: `An assigned audible event ${index + 1}.`, intendedChange: `Its story role ${index + 1}.`,
        reachedState: `The intended reached state ${index + 1}.`, transition: index ? 'cut' : 'opening', entryInstruction: 'A quiet view continues.',
        castIds: [], locationId: 'place', referenceIds: references.map(ref => ref.id) }])) };
  return { project, story, allocation, plan: compileDirectorCompactCausalPlan(board, project, story, allocation) };
}
function visualResponse(allocation) { return { directions: Object.fromEntries(allocation.slots.map(slot => [slot.id, { shotId: slot.id,
  segments: { segment_01: { visual: 'A visually quiet scene remains in view.', camera: 'A steady wide viewpoint.' },
    segment_02: { visual: 'The same view remains visually quiet.', camera: 'The steady viewpoint continues.' } } }])) }; }
function audioResponse(allocation, lines = []) { return { directions: Object.fromEntries(allocation.slots.map(slot => [slot.id, { shotId: slot.id,
  segments: { segment_01: { sound: 'Wind remains audible.', dialogue: lines.map(text => ({ speakerId: '', text, delivery: 'An intentional narrated utterance.' })) },
    segment_02: { sound: '', dialogue: [] } }, fulfilledEvent: 'The written sound was heard during a quiet view.', resultingState: 'The actual written question remains unresolved.' }])) }; }
function mock(f, { repair = false, invalidFirst = false, failAudio = false, unavailableReview = false } = {}) {
  let visualCalls = 0, audioCalls = 0, reviews = 0;
  return { async admit() { return { contextFits: true }; }, async generate(request) {
    if (request.schema.properties.directions) {
      if (request.schema.$defs?.segment.properties.visual && !request.schema.$defs.segment.properties.sound) {
        const value = visualResponse(f.allocation); if (invalidFirst && !visualCalls++) delete value.directions.shot_002;
        return { output: value, usage: { available: false } };
      }
      if (request.schema.$defs?.segment.properties.sound && !request.schema.$defs.segment.properties.visual) {
        if (failAudio) throw Object.assign(new Error('Audio response did not finish.'), { code: 'ai-output-truncated', partialOutput: '{"directions":' });
        const value = audioResponse(f.allocation, [exactLine]); if (invalidFirst && !audioCalls++) delete value.directions.shot_003;
        return value;
      }
      const merged = mergeDirectorCompactSeparatedTracks(visualResponse(f.allocation), audioResponse(f.allocation, [exactLine]), f.project, f.story, f.plan, f.allocation);
      return { directions: Object.fromEntries(Object.keys(request.schema.properties.directions.properties).map(id => {
        const value = clone(merged.directions[id]); value.segments[0].visual = 'A semantically repaired visible action.'; value.resultingState = 'An independently revised written result.'; return [id, value];
      })) };
    }
    if (unavailableReview) throw Object.assign(new Error('Review context unavailable.'), { code: 'ai-context-too-large' });
    const input = JSON.parse(request.messages[1].content), value = { storyCoverage: 'unclear', endingCoverage: 'unclear', authoredDirections: 'preserved', summary: 'Advisory written assessment.', findings: [] };
    if (repair && !reviews++) value.findings = [{ kind: 'event-scope', severity: 'contradiction', shotId: 'shot_001',
      leftFactId: input.authoritativePlan.clips.shot_001.assignedEvent.factId, rightFactId: input.writtenDirections[0].segments[0].visual.factId,
      explanation: 'The event and actual written direction differ.', repair: { target: 'direction', instruction: 'Reconcile this affected written action.' } }];
    return value;
  } };
}
const options = f => ({ project: f.project, story: f.story, authoritativePlan: f.plan, allocation: f.allocation, modelId: 'fixed-model' });

test('phase schemas own disjoint performance fields and recombine to the exact existing native grammar and hard caps', () => {
  const f = fixture(), base = directorCompactFilmDirectionSchema(f.project, f.story, f.plan, f.allocation),
    visual = directorCompactSeparatedVisualSchema(f.project, f.story, f.plan, f.allocation), audio = directorCompactSeparatedAudioSchema(f.project, f.story, f.plan, f.allocation);
  assert.deepEqual(Object.keys(visual.$defs.segment.properties), ['visual', 'camera']); assert.deepEqual(Object.keys(audio.$defs.segment.properties), ['sound', 'dialogue']);
  const restored = clone(base); restored.$defs.segment.properties = { ...visual.$defs.segment.properties, ...audio.$defs.segment.properties };
  restored.$defs.segment.required = [...visual.$defs.segment.required, ...audio.$defs.segment.required];
  for (const slot of f.allocation.slots) {
    assert.deepEqual(Object.keys(visual.properties.directions.properties[slot.id].properties), ['shotId', 'segments']);
    restored.properties.directions.properties[slot.id] = clone(audio.properties.directions.properties[slot.id]);
  }
  assert.deepEqual(restored, base); assert.equal(JSON.stringify(restored), JSON.stringify(base));
  assert.equal(audio.$defs.segment.properties.dialogue.items.properties.text.maxLength, 240);
  assert.deepEqual(audio.$defs.segment.properties.dialogue.items.properties.speakerId.enum, ['']);
  assert.ok(JSON.stringify(visual).length < 16384); assert.ok(JSON.stringify(audio).length < 16384);
});
test('visual receives the exact complete base source JSON; audio adds only an immutable raw visual clone', () => {
  const f = fixture(), raw = visualResponse(f.allocation), before = clone({ f, raw });
  const base = directorCompactWritingContractDirectionMessages(f.project, f.story, f.plan, f.allocation),
    visual = directorCompactSeparatedVisualMessages(f.project, f.story, f.plan, f.allocation), audio = directorCompactSeparatedAudioMessages(f.project, f.story, f.plan, f.allocation, raw);
  assert.equal(visual[1].content, base[1].content);
  const data = JSON.parse(audio[1].content), { rawVisualPerformance, ...source } = data;
  assert.equal(JSON.stringify(source), base[1].content); assert.deepEqual(rawVisualPerformance, raw);
  assert.equal(data.authority.suppliedScript, f.project.script); assert.equal(data.completeStory.script, f.story.script);
  assert.ok(visual[0].content.includes('visually quiet while its development is audible'));
  assert.ok(audio[0].content.includes('dialogue[]')); assert.ok(audio[0].content.includes('not automatically a voice-over script'));
  assert.ok(visual[0].content.includes(directorStorySpeechRule(f.project))); assert.ok(audio[0].content.includes(directorStorySpeechRule(f.project)));
  data.rawVisualPerformance.directions.shot_001.segments.segment_01.visual = 'A local decoded copy changed.';
  assert.deepEqual({ f, raw }, before);
});
test('merge literally copies each owned raw field and reattaches app time without goals, last-visual substitutes or speech filters', () => {
  const f = fixture('animal'), visual = visualResponse(f.allocation), audio = audioResponse(f.allocation, [exactLine, 'The camera frames our film within a film.']), before = clone({ f, visual, audio });
  const merged = mergeDirectorCompactSeparatedTracks(visual, audio, f.project, f.story, f.plan, f.allocation);
  for (const slot of f.allocation.slots) {
    const row = merged.directions[slot.id], v = visual.directions[slot.id], a = audio.directions[slot.id];
    assert.deepEqual(row.segments, [{ start: 0, end: 5, ...v.segments.segment_01, ...a.segments.segment_01 }, { start: 5, end: 10, ...v.segments.segment_02, ...a.segments.segment_02 }]);
    assert.equal(row.fulfilledEvent, a.fulfilledEvent); assert.equal(row.resultingState, a.resultingState);
    assert.notEqual(row.resultingState, f.plan.boundaries[f.plan.clips[slot.id].endBoundaryId].state); assert.notEqual(row.resultingState, row.segments[1].visual);
  }
  assert.deepEqual({ f, visual, audio }, before);
});
test('optional empty speech, offscreen sound, silence, authored original language and intentional narration all remain literal data', () => {
  const f = fixture('landscape'), visual = visualResponse(f.allocation);
  for (const lines of [[], [exactLine], ['The narrator describes the camera as a character.']]) {
    const audio = audioResponse(f.allocation, lines), result = mergeDirectorCompactSeparatedTracks(visual, audio, f.project, f.story, f.plan, f.allocation);
    assert.deepEqual(result.directions.shot_001.segments[0].dialogue.map(d => d.text), lines);
    assert.equal(result.directions.shot_001.segments[1].sound, ''); assert.equal(result.directions.shot_001.segments[0].visual, visual.directions.shot_001.segments.segment_01.visual);
  }
});
test('phase field injection, unknown/missing slots or windows and generated timestamps fail without rewriting candidates', () => {
  const f = fixture();
  for (const [phase, change] of [['visual', value => value.directions.shot_001.segments.segment_01.sound = 'Injected sound.'],
    ['visual', value => delete value.directions.shot_001.segments.segment_02], ['visual', value => value.directions.shot_001.shotId = 'shot_002'],
    ['visual', value => value.directions.shot_001.segments.segment_01.start = 0], ['audio', value => value.directions.shot_001.segments.segment_01.visual = 'Injected picture.'],
    ['audio', value => value.directions.shot_007 = clone(value.directions.shot_001)], ['audio', value => delete value.directions.shot_003],
    ['audio', value => value.directions.shot_001.segments.segment_03 = clone(value.directions.shot_001.segments.segment_01)]]) {
    const value = phase === 'visual' ? visualResponse(f.allocation) : audioResponse(f.allocation); change(value); const before = clone(value);
    assert.throws(() => (phase === 'visual' ? normalizeDirectorCompactSeparatedVisual : normalizeDirectorCompactSeparatedAudio)(value, f.project, f.story, f.plan, f.allocation));
    assert.deepEqual(value, before);
  }
});
for (const kind of ['empty', 'animal', 'landscape']) test(`${kind} fixed-source runner has three base calls with exact raw records, input hashes and stable progress numbers`, async () => {
  const f = fixture(kind), before = clone(f), records = [], progress = [];
  const result = await runDirectorCompactSeparatedTracks({ ...options(f), runtime: mock(f), generateOptions: { seed: 141000 },
    stageGenerateOptions: { default: { reasoningTokens: 0, samplingProfile: 'default' }, 'whole-plan-review': { reasoningTokens: 1024, samplingProfile: 'grounded' } },
    onRecord: record => records.push(clone(record)), onProgress: event => progress.push(clone(event)) });
  assert.equal(result.actualCalls, 3); assert.equal(result.expectedCalls, 3); assert.equal(records.length, 3);
  assert.deepEqual(result.calls.map(c => c.stage), ['visual-film-direction', 'audio-film-direction', 'whole-plan-review']);
  for (const [index, call] of result.calls.entries()) assert.deepEqual(progress.filter(e => e.stage === call.stage).map(e => e.number), [index + 1, index + 1]);
  assert.deepEqual(result.visualPerformance, result.calls[0].rawOutput); assert.deepEqual(result.audioPerformance, result.calls[1].rawOutput);
  assert.deepEqual(result.mergedDirections, result.plan.shots.map(s => s.direction)); assert.deepEqual(f, before);
  assert.deepEqual(result.sourceHashes, { input: hash(f.project), story: hash(f.story), authoritativePlan: hash(f.plan), allocation: hash(f.allocation) });
  assert.ok(Object.entries(result.structure).filter(([k]) => k !== 'valid').every(([, v]) => v === true)); assert.equal(result.productionExecutable, false);
  assert.equal(result.calls[2].request.reasoningTokens, 1024); assert.equal(result.calls[2].request.samplingProfile, 'grounded');
  assert.ok(result.calls.every(c => c.request.seed === 141000));
});
test('one existing semantic repair can change final visuals while raw visual and initial merged tracks remain immutable', async () => {
  const f = fixture(), result = await runDirectorCompactSeparatedTracks({ ...options(f), runtime: mock(f, { repair: true }), maxRepairPasses: 1 });
  assert.equal(result.actualCalls, 5); assert.equal(result.repairs.length, 1);
  assert.deepEqual(result.calls.map(c => c.stage), ['visual-film-direction', 'audio-film-direction', 'whole-plan-review', 'repair-timed-batch', 'repaired-plan-review']);
  const original = result.visualPerformance.directions.shot_001.segments.segment_01.visual;
  assert.equal(result.mergedDirections[0].segments[0].visual, original); assert.notEqual(result.plan.shots[0].direction.segments[0].visual, original);
  assert.deepEqual(result.mergedDirections, result.repairs[0].before); assert.deepEqual(result.plan.shots[1].direction, result.mergedDirections[1]);
  assert.deepEqual(result.authoritativePlan, f.plan); assert.deepEqual(result.story, f.story); assert.equal(result.productionExecutable, false);
});
test('each writer has at most two explicit format attempts and retains rejected raw output with the same fixed source', async () => {
  const f = fixture(), result = await runDirectorCompactSeparatedTracks({ ...options(f), runtime: mock(f, { invalidFirst: true }), maxFormatAttempts: 2 });
  assert.equal(result.actualCalls, 5); assert.deepEqual(result.calls.map(c => c.stage), ['visual-film-direction', 'visual-film-direction', 'audio-film-direction', 'audio-film-direction', 'whole-plan-review']);
  for (const pair of [[result.calls[0], result.calls[1]], [result.calls[2], result.calls[3]]]) {
    assert.equal(pair[0].status, 'failed'); assert.ok(pair[0].rawOutput); assert.equal(pair[0].formatRetryScheduled, true);
    assert.equal(pair[0].request.messages[1].content, pair[1].request.messages[1].content); assert.equal(pair[1].request.messages.length, 3);
  }
  assert.deepEqual(result.story, f.story); assert.deepEqual(result.authoritativePlan, f.plan);
});
test('audio truncation preserves completed visual input, actual failed request and partial output without inventing merged directions', async () => {
  const f = fixture(); await assert.rejects(runDirectorCompactSeparatedTracks({ ...options(f), runtime: mock(f, { failAudio: true }) }), error => {
    const result = error.compactResult; assert.equal(result.status, 'failed'); assert.deepEqual(result.visualPerformance, visualResponse(f.allocation));
    assert.equal(result.audioPerformance, null); assert.deepEqual(result.mergedDirections, []); assert.equal(result.calls.at(-1).error.partialOutput, '{"directions":');
    assert.equal(result.productionExecutable, false); assert.equal(result.writtenSemanticAssessment.contradictions, null); return true;
  });
});
test('unavailable advisory review retains both tracks and merged directions without fabricated approval', async () => {
  const f = fixture(), result = await runDirectorCompactSeparatedTracks({ ...options(f), runtime: mock(f, { unavailableReview: true }) });
  assert.equal(result.actualCalls, 3); assert.equal(result.review, null); assert.equal(result.writtenSemanticAssessment.status, 'unavailable');
  assert.equal(result.writtenSemanticAssessment.contradictions, null); assert.equal(result.mergedDirections.length, 6);
  assert.equal(result.productionExecutable, false); assert.deepEqual(result.visualPerformance, visualResponse(f.allocation));
});
test('invalid fixed allocation, impossible budgets, cancelled requests and exact context rejection trigger no speculative generation', async () => {
  const f = fixture(); let generated = 0;
  const runtime = { async generate() { generated++; throw new Error('Unexpected generation.'); } };
  await assert.rejects(runDirectorCompactSeparatedTracks({ ...options(f), allocation: { ...f.allocation, targetSeconds: 61 }, runtime }), /exact original/);
  await assert.rejects(runDirectorCompactSeparatedTracks({ ...options(f), runtime, contextTokens: 4096, maxTokens: 4096 }), /budgets/);
  await assert.rejects(runDirectorCompactSeparatedTracks({ ...options(f), runtime, signal: AbortSignal.abort() }), error => error.compactResult.status === 'cancelled');
  await assert.rejects(runDirectorCompactSeparatedTracks({ ...options(f), runtime: { ...runtime, async admit() { throw Object.assign(new Error('Input too large.'), { code: 'ai-context-too-large' }); } } }), error => {
    assert.equal(error.compactResult.calls[0].nativeGenerateCalled, false); assert.equal(error.compactResult.admissions[0].status, 'failed'); return true;
  });
  assert.equal(generated, 0);
});
