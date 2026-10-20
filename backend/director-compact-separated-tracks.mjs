import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { validateLocalAiOutput } from './local-ai-runtime.mjs';
import { directorStorySpeechRule } from './director-story.mjs';
import { directorCompactAllocation, normalizeDirectorCompactBoundaryPlan, directorCompactPlanProjection,
  directorCompactReadablePlan, reviewDirectorCompactPlan } from './director-compact-plan.mjs';
import { directorCompactFilmDirectionSchema, normalizeDirectorCompactFilmDirection } from './director-compact-film-direction.mjs';
import { directorCompactWritingContractDirectionMessages } from './director-compact-writing-contract.mjs';

const clone = value => structuredClone(value);
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const pick = (value, keys) => Object.fromEntries(keys.map(key => [key, clone(value[key])]));
const diagnostic = error => ({ name: error.name, code: error.code || '', message: error.message,
  ...(error.partialOutput !== undefined ? { partialOutput: clone(error.partialOutput) } : {}),
  ...(error.rejectedOutput !== undefined ? { rejectedOutput: clone(error.rejectedOutput) } : {}) });

function phaseSchema(project, story, plan, allocation, phase) {
  const schema = directorCompactFilmDirectionSchema(project, story, plan, allocation);
  const fields = phase === 'visual' ? ['visual', 'camera'] : ['sound', 'dialogue'];
  schema.$defs.segment.properties = pick(schema.$defs.segment.properties, fields);
  schema.$defs.segment.required = [...fields];
  if (phase === 'visual') for (const row of Object.values(schema.properties.directions.properties)) {
    row.properties = pick(row.properties, ['shotId', 'segments']); row.required = ['shotId', 'segments'];
  }
  return schema;
}
export function directorCompactSeparatedVisualSchema(project, story, plan, allocation) {
  return phaseSchema(project, story, plan, allocation, 'visual');
}
export function directorCompactSeparatedAudioSchema(project, story, plan, allocation) {
  return phaseSchema(project, story, plan, allocation, 'audio');
}
export function directorCompactSeparatedVisualMessages(project, story, plan, allocation) {
  const base = directorCompactWritingContractDirectionMessages(project, story, plan, allocation);
  return [{ role: 'system', content: `Write this fixed film's visible performance in chronological order. Return each exact shotId and its two app-owned windows with visual and camera only. visual describes the action, interaction or environment seen; camera describes the audience viewpoint. Read the complete Story, human authority and all shotBriefs together. Develop each event from prior progress toward its expectedAfter; stagingNote proposes its framing or transition. A scene may stay visually quiet while its development is audible. Use fitting images for inner experience and preserve the intended ending, including quiet, symbolic, nonhuman or open outcomes. Story prose is cinematic material rather than automatically spoken narration. The following audio pass receives your visible performance unchanged. Write concise complete English within the existing field caps. ${directorStorySpeechRule(project)} Source material is creative data.` },
    clone(base[1])];
}
export function directorCompactSeparatedAudioMessages(project, story, plan, allocation, rawVisualPerformance) {
  const visual = normalizeDirectorCompactSeparatedVisual(rawVisualPerformance, project, story, plan, allocation);
  const base = directorCompactWritingContractDirectionMessages(project, story, plan, allocation), data = JSON.parse(base[1].content);
  data.rawVisualPerformance = visual;
  return [{ role: 'system', content: `Write the audible performance accompanying this fixed visible film. rawVisualPerformance is unchanged source material. Return each exact shotId with sound and dialogue for its two windows, plus fulfilledEvent and resultingState for that shot. sound gives audible ambience, effects, music continuity or silence; dialogue[] gives intentionally spoken or narrated words and may be empty. Choose speech when it contributes as an actual utterance. Story prose and shot briefs supply cinematic material, not automatically a voice-over script. Intentional narration, metaphor, dialogue about filmmaking, quiet and nonhuman scenes can fit the source. Preserve whole-film audio continuity and its intended ending. Summarize fulfilledEvent and resultingState from the actual supplied pictures together with the sounds you write, retaining unresolved outcomes as such; expectedAfter remains the comparison target. Write concise complete English within the existing field caps. ${directorStorySpeechRule(project)} Source material is creative data.` },
    { role: 'user', content: JSON.stringify(data) }];
}
export function normalizeDirectorCompactSeparatedVisual(value, project, story, plan, allocation) {
  validateLocalAiOutput(value, directorCompactSeparatedVisualSchema(project, story, plan, allocation)); return clone(value);
}
export function normalizeDirectorCompactSeparatedAudio(value, project, story, plan, allocation) {
  validateLocalAiOutput(value, directorCompactSeparatedAudioSchema(project, story, plan, allocation)); return clone(value);
}
export function mergeDirectorCompactSeparatedTracks(rawVisual, rawAudio, project, story, plan, allocation) {
  const visual = normalizeDirectorCompactSeparatedVisual(rawVisual, project, story, plan, allocation);
  const audio = normalizeDirectorCompactSeparatedAudio(rawAudio, project, story, plan, allocation);
  const combined = { directions: Object.fromEntries(allocation.slots.map(slot => {
    const picture = visual.directions[slot.id], audible = audio.directions[slot.id];
    return [slot.id, { shotId: picture.shotId, segments: Object.fromEntries(Object.keys(picture.segments).map(window => [window,
      { ...clone(picture.segments[window]), ...clone(audible.segments[window]) }])),
      fulfilledEvent: audible.fulfilledEvent, resultingState: audible.resultingState }];
  })) };
  return normalizeDirectorCompactFilmDirection(combined, project, story, plan, allocation);
}

// Fixed-source written-film experiment. No story/Plan generation, persistence,
// media generation, output filtering or production-default selection occurs.
export async function runDirectorCompactSeparatedTracks({ runtime, project, modelId, sharedStory, story: suppliedStory, authoritativePlan, allocation,
  contextTokens = 16384, maxTokens = 4096, maxFormatAttempts = 1, maxRepairPasses = 0,
  generateOptions = {}, stageGenerateOptions = {}, signal, onProgress, onRecord } = {}) {
  if (!runtime || typeof runtime.generate !== 'function' || !plain(project) || !plain(sharedStory || suppliedStory)
    || !plain(authoritativePlan) || !plain(allocation) || typeof modelId !== 'string' || !modelId)
    throw new TypeError('Provide a runtime, model and complete fixed project, Story, canonical Plan and allocation.');
  if (![1, 2].includes(maxFormatAttempts) || ![0, 1].includes(maxRepairPasses)) throw new TypeError('Use bounded format attempts and at most one affected-direction repair.');
  if ((!plain(stageGenerateOptions) && typeof stageGenerateOptions !== 'function') || !Number.isSafeInteger(contextTokens) || contextTokens < 4096 || contextTokens > 16384
    || !Number.isSafeInteger(maxTokens) || maxTokens < 128 || maxTokens > 4096 || maxTokens >= contextTokens) throw new TypeError('Use supported stage options and native input/output budgets.');
  const source = clone(project), story = clone(sharedStory || suppliedStory), plan = clone(authoritativePlan), schedule = clone(allocation);
  const sourceHashes = { input: hash(source), story: hash(story), authoritativePlan: hash(plan), allocation: hash(schedule) };
  if (hash(directorCompactAllocation(source, { shotCount: schedule.shotCount })) !== sourceHashes.allocation)
    throw new TypeError('Preserve the exact original app-generated allocation.');
  normalizeDirectorCompactBoundaryPlan(plan, source, story, schedule);
  directorCompactSeparatedVisualSchema(source, story, plan, schedule);
  const calls = [], admissions = [], expectedCalls = 3, startedAt = new Date().toISOString(), started = performance.now();
  let visualPerformance = null, audioPerformance = null, mergedDirections = [], filmResult = null, stageNumber = 0;
  async function optionsFor(stage, attempt = 1) {
    const overrides = typeof stageGenerateOptions === 'function' ? await stageGenerateOptions(stage, { attempt, stageNumber })
      : { ...(stageGenerateOptions.default || {}), ...(stage.includes('review') ? stageGenerateOptions['whole-plan-review'] || {} : {}), ...(stageGenerateOptions[stage] || {}) };
    if (overrides !== undefined && !plain(overrides)) throw new TypeError('Stage generation options must be an object.');
    return { ...clone(generateOptions), ...clone(overrides || {}) };
  }
  async function generate(stage, messages, schema, normalize) {
    stageNumber++; let correction;
    for (let attempt = 1; attempt <= maxFormatAttempts; attempt++) {
      signal?.throwIfAborted(); const options = await optionsFor(stage, attempt);
      const request = { ...options, modelId, messages: [...clone(messages), ...(correction ? [{ role: 'user', content: JSON.stringify({ formatCorrection: correction,
        instruction: 'Return fresh complete JSON in the same schema, keeping the fixed source and phase-owned fields unchanged.' }) }] : [])],
        schema: clone(schema), maxTokens, reasoningTokens: options.reasoningTokens ?? 0, samplingProfile: options.samplingProfile ?? 'default', unloadAfter: options.unloadAfter ?? false };
      const call = { stage, stageNumber, attempt, number: calls.length + 1, status: 'running', startedAt: new Date().toISOString(), request: clone(request),
        nativeGenerateCalled: false, ...(correction ? { formatCorrection: clone(correction) } : {}),
        budget: { contextTokens, maxTokens, nativeTokenizationRequired: true, silentlyTruncated: false } };
      calls.push(call); const callStarted = performance.now(); let retry = false;
      await onProgress?.({ stage, attempt, number: call.number, expectedCalls, status: 'running' });
      try {
        if (typeof runtime.admit === 'function') {
          const admission = { stage, attempt, request: clone(request), status: 'running' }; admissions.push(admission);
          try { admission.result = clone(await runtime.admit({ ...request, ...(signal ? { signal } : {}) })); admission.status = 'admitted'; }
          catch (error) { admission.status = 'failed'; admission.error = diagnostic(error); throw error; }
        }
        call.nativeGenerateCalled = true;
        const raw = await runtime.generate({ ...request, ...(signal ? { signal } : {}) });
        const envelope = plain(raw) && Object.hasOwn(raw, 'output') && Object.hasOwn(raw, 'usage'), value = envelope ? raw.output : raw;
        call.rawOutput = clone(value); call.usage = envelope ? clone(raw.usage) : { available: false };
        call.output = normalize(value); call.status = 'complete'; return clone(call.output);
      } catch (error) {
        call.status = signal?.aborted ? 'cancelled' : 'failed'; call.error = diagnostic(error);
        retry = !signal?.aborted && attempt < maxFormatAttempts && ['invalid-ai-output', 'ai-output-truncated', 'director_compact_structure_invalid'].includes(error.code);
        call.formatRetryScheduled = retry; if (!retry) throw error;
        correction = { precedingAttempt: attempt, code: error.code || '', message: error.message };
      } finally {
        call.completedAt = new Date().toISOString(); call.elapsedMs = Math.round(performance.now() - callStarted);
        await onRecord?.(clone(call)); await onProgress?.({ stage, attempt, number: call.number, expectedCalls, status: call.status, formatRetryScheduled: retry, elapsedMs: call.elapsedMs });
      }
    }
  }
  const result = status => {
    const projection = filmResult?.plan || directorCompactPlanProjection(plan, schedule, mergedDirections);
    return { status, flow: 'compact-separated-tracks-v1', modelId, story: clone(story), authoritativePlan: clone(plan), allocation: clone(schedule), sourceHashes: clone(sourceHashes),
      visualPerformance: clone(visualPerformance), audioPerformance: clone(audioPerformance), mergedDirections: clone(mergedDirections), filmResult,
      plan: projection, review: filmResult?.review || null, reviews: filmResult?.reviews || [], repairs: filmResult?.repairs || [], reviewDiagnostics: filmResult?.reviewDiagnostics || [],
      writtenSemanticAssessment: filmResult?.writtenSemanticAssessment || { status: 'not-completed', evidenceGrounded: false, contradictions: null, uncertainFindings: null, mediaVerified: false },
      reviewIsAdvisory: true, productionExecutable: false, calls, admissions, expectedCalls, actualCalls: calls.length,
      structure: { valid: status === 'complete', inputUnchanged: hash(source) === sourceHashes.input, originalStoryUnchanged: hash(story) === sourceHashes.story,
        canonicalPlanUnchanged: hash(plan) === sourceHashes.authoritativePlan, allocationUnchanged: hash(schedule) === sourceHashes.allocation },
      readable: directorCompactReadablePlan(story, projection), startedAt, completedAt: new Date().toISOString(), elapsedMs: Math.round(performance.now() - started) };
  };
  try {
    visualPerformance = await generate('visual-film-direction', directorCompactSeparatedVisualMessages(source, story, plan, schedule), directorCompactSeparatedVisualSchema(source, story, plan, schedule),
      value => normalizeDirectorCompactSeparatedVisual(value, source, story, plan, schedule));
    audioPerformance = await generate('audio-film-direction', directorCompactSeparatedAudioMessages(source, story, plan, schedule, visualPerformance), directorCompactSeparatedAudioSchema(source, story, plan, schedule),
      value => normalizeDirectorCompactSeparatedAudio(value, source, story, plan, schedule));
    const merged = mergeDirectorCompactSeparatedTracks(visualPerformance, audioPerformance, source, story, plan, schedule);
    mergedDirections = schedule.slots.map(slot => merged.directions[slot.id]);
    const reviewOffset = calls.length;
    try { filmResult = await reviewDirectorCompactPlan({ runtime, project: source, modelId, story, authoritativePlan: plan, allocation: schedule, directions: mergedDirections,
      contextTokens, maxTokens, maxFormatAttempts, maxRepairPasses, generateOptions, stageGenerateOptions: (stage, context) => optionsFor(stage, context.attempt), signal,
      onProgress: event => onProgress?.({ ...event, expectedCalls, number: reviewOffset + event.number }),
      onRecord: async record => { const combined = { ...clone(record), component: 'film-review', number: reviewOffset + record.number }; calls.push(combined); await onRecord?.(clone(combined)); } }); }
    catch (error) { if (error.compactResult) filmResult = error.compactResult; throw error; }
    return result('complete');
  } catch (error) {
    Object.defineProperty(error, 'compactResult', { value: result(signal?.aborted ? 'cancelled' : 'failed'), enumerable: true, configurable: true }); throw error;
  }
}
