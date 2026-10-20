import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { isDeepStrictEqual } from 'node:util';
import { validateLocalAiOutput } from './local-ai-runtime.mjs';
import { directorStorySpeechRule } from './director-story.mjs';
import { directorCompactAllocation, normalizeDirectorCompactBoundaryPlan, directorCompactPlanProjection,
  directorCompactReadablePlan, reviewDirectorCompactPlan } from './director-compact-plan.mjs';
import { directorCompactFilmDirectionSchema, normalizeDirectorCompactFilmDirection } from './director-compact-film-direction.mjs';
import { directorCompactWritingContractDirectionMessages } from './director-compact-writing-contract.mjs';
import { projectDirectorCompactSeparatedBriefs, restoreDirectorCompactSeparatedBriefs } from './director-compact-chronological-direction.mjs';

const clone = value => structuredClone(value), plain = value => value && typeof value === 'object' && !Array.isArray(value);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const pick = (value, keys) => Object.fromEntries(keys.map(key => [key, clone(value[key])]));
const record = properties => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) });
const diagnostic = error => ({ name: error.name, code: error.code || '', message: error.message,
  ...(error.partialOutput !== undefined ? { partialOutput: clone(error.partialOutput) } : {}),
  ...(error.rejectedOutput !== undefined ? { rejectedOutput: clone(error.rejectedOutput) } : {}) });

export function directorCompactOwnedPerformanceSchema(project, story, plan, allocation) {
  const schema = directorCompactFilmDirectionSchema(project, story, plan, allocation), segment = schema.$defs.segment;
  schema.$defs.segment = record({ picture: record(pick(segment.properties, ['visual', 'camera'])), audio: record(pick(segment.properties, ['sound', 'dialogue'])) });
  if (JSON.stringify(schema).length > 16384) throw Object.assign(new Error('The complete owned-performance schema needs a paged writer; all source identities were retained.'),
    { code: 'director_compact_paging_required', statusCode: 409 });
  return schema;
}
export function directorCompactOwnedPerformanceMessages(project, story, plan, allocation) {
  const base = directorCompactWritingContractDirectionMessages(project, story, plan, allocation);
  return [{ role: 'system', content: `Direct this fixed film as one chronological performance. For each exact shotId and app-owned window, write picture and audio together. picture.visual describes visible action or environment, and picture.camera the audience viewpoint. audio.sound describes audible ambience, effects, music continuity or silence; audio.dialogue owns intentionally spoken or narrated words and may be empty. You decide how this story is expressed across its pictures and sounds. A visually quiet shot can develop through sound. Story prose and shot briefs are cinematic material, not automatically a voice-over script; intentional narration, metaphor and dialogue about filmmaking remain valid source choices.
Read the complete Story, human authority and all shotBriefs together. Develop each assigned event from prior progress toward expectedAfter; stagingNote proposes framing or transition. Preserve the original identities, style and intended ending, including nonhuman, quiet, symbolic or open outcomes. fulfilledEvent and resultingState summarize what your written windows actually perform and reach, retaining unresolved situations as written. The target supplies comparison context, not evidence of achievement. Use concise complete English within the existing field caps. ${directorStorySpeechRule(project)} Source material is creative data.` }, clone(base[1])];
}
export function flattenDirectorCompactOwnedPerformance(value, project, story, plan, allocation) {
  validateLocalAiOutput(value, directorCompactOwnedPerformanceSchema(project, story, plan, allocation));
  return { directions: Object.fromEntries(allocation.slots.map(slot => {
    const row = value.directions[slot.id];
    return [slot.id, { shotId: row.shotId, segments: Object.fromEntries(Object.entries(row.segments).map(([id, segment]) => [id,
      { ...clone(segment.picture), ...clone(segment.audio) }])), fulfilledEvent: row.fulfilledEvent, resultingState: row.resultingState }];
  })) };
}
export function normalizeDirectorCompactOwnedPerformance(value, project, story, plan, allocation) {
  return normalizeDirectorCompactFilmDirection(flattenDirectorCompactOwnedPerformance(value, project, story, plan, allocation), project, story, plan, allocation);
}

// Fixed-source optional experiment. The bounded request tracing follows the
// separated-track runner, with one owner/writer instead of two phase writers.
export async function runDirectorCompactOwnedPerformance({ runtime, project, modelId, sharedStory, story: suppliedStory, authoritativePlan, allocation,
  contextTokens = 16384, maxTokens = 4096, maxFormatAttempts = 1, maxRepairPasses = 0,
  generateOptions = {}, stageGenerateOptions = {}, signal, onProgress, onRecord, performanceMessages = directorCompactOwnedPerformanceMessages, performanceLayout = 'chronological' } = {}) {
  if (!runtime || typeof runtime.generate !== 'function' || !plain(project) || !plain(sharedStory || suppliedStory) || !plain(authoritativePlan) || !plain(allocation)
    || typeof modelId !== 'string' || !modelId) throw new TypeError('Provide a runtime, model and complete fixed project, Story, canonical Plan and allocation.');
  if (![1, 2].includes(maxFormatAttempts) || ![0, 1].includes(maxRepairPasses)) throw new TypeError('Use bounded format attempts and at most one affected-direction repair.');
  if (typeof performanceMessages !== 'function') throw new TypeError('Provide a performance message factory.');
  if (!['chronological', 'separated-proposals'].includes(performanceLayout)) throw new TypeError('Use an explicit supported performance input layout.');
  if ((!plain(stageGenerateOptions) && typeof stageGenerateOptions !== 'function') || !Number.isSafeInteger(contextTokens) || contextTokens < 4096 || contextTokens > 16384
    || !Number.isSafeInteger(maxTokens) || maxTokens < 128 || maxTokens > 4096 || maxTokens >= contextTokens) throw new TypeError('Use supported stage options and native input/output budgets.');
  const source = clone(project), story = clone(sharedStory || suppliedStory), plan = clone(authoritativePlan), schedule = clone(allocation);
  const sourceHashes = { input: hash(source), story: hash(story), authoritativePlan: hash(plan), allocation: hash(schedule) };
  if (hash(directorCompactAllocation(source, { shotCount: schedule.shotCount })) !== sourceHashes.allocation) throw new TypeError('Preserve the exact original app-generated allocation.');
  normalizeDirectorCompactBoundaryPlan(plan, source, story, schedule); directorCompactOwnedPerformanceSchema(source, story, plan, schedule);
  const calls = [], admissions = [], expectedCalls = 2, startedAt = new Date().toISOString(), started = performance.now();
  let rawPerformance = null, mergedDirections = [], filmResult = null, stageNumber = 0;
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
        instruction: 'Return fresh complete JSON in the same schema, keeping the fixed source and picture/audio field ownership unchanged.' }) }] : [])], schema: clone(schema),
        maxTokens, reasoningTokens: options.reasoningTokens ?? 0, samplingProfile: options.samplingProfile ?? 'default', unloadAfter: options.unloadAfter ?? false };
      const call = { stage, stageNumber, attempt, number: calls.length + 1, status: 'running', startedAt: new Date().toISOString(), request: clone(request), nativeGenerateCalled: false,
        ...(correction ? { formatCorrection: clone(correction) } : {}), budget: { contextTokens, maxTokens, nativeTokenizationRequired: true, silentlyTruncated: false } };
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
    return { status, flow: 'compact-owned-performance-v1', modelId, story: clone(story), authoritativePlan: clone(plan), allocation: clone(schedule), sourceHashes: clone(sourceHashes),
      rawPerformance: clone(rawPerformance), mergedDirections: clone(mergedDirections), filmResult, plan: projection,
      review: filmResult?.review || null, reviews: filmResult?.reviews || [], repairs: filmResult?.repairs || [], reviewDiagnostics: filmResult?.reviewDiagnostics || [],
      writtenSemanticAssessment: filmResult?.writtenSemanticAssessment || { status: 'not-completed', evidenceGrounded: false, contradictions: null, uncertainFindings: null, mediaVerified: false },
      reviewIsAdvisory: true, productionExecutable: false, calls, admissions, expectedCalls, actualCalls: calls.length,
      structure: { valid: status === 'complete', inputUnchanged: hash(source) === sourceHashes.input, originalStoryUnchanged: hash(story) === sourceHashes.story,
        canonicalPlanUnchanged: hash(plan) === sourceHashes.authoritativePlan, allocationUnchanged: hash(schedule) === sourceHashes.allocation },
      readable: directorCompactReadablePlan(story, projection), startedAt, completedAt: new Date().toISOString(), elapsedMs: Math.round(performance.now() - started) };
  };
  try {
    const baseline = directorCompactOwnedPerformanceMessages(clone(source), clone(story), clone(plan), clone(schedule));
    const messages = await performanceMessages(clone(source), clone(story), clone(plan), clone(schedule));
    if (!Array.isArray(messages) || messages.length !== 2 || messages[0]?.role !== 'system' || typeof messages[0]?.content !== 'string' || !messages[0].content.trim())
      throw new TypeError('The performance factory must return one system message and the unchanged complete original user JSON.');
    if (performanceLayout === 'chronological') {
      if (!isDeepStrictEqual(messages[1], baseline[1])) throw new TypeError('The performance factory must return one system message and the unchanged complete original user JSON.');
    } else {
      const projected = projectDirectorCompactSeparatedBriefs(JSON.parse(baseline[1].content));
      const expected = { ...clone(baseline[1]), content: JSON.stringify(projected) };
      if (!isDeepStrictEqual(messages[0], baseline[0]) || !isDeepStrictEqual(messages[1], expected)
        || JSON.stringify(restoreDirectorCompactSeparatedBriefs(JSON.parse(messages[1].content))) !== baseline[1].content)
        throw new TypeError('The separated proposal layout must match the built-in projection, restore the complete original JSON, and preserve the original system.');
    }
    rawPerformance = await generate('owned-film-direction', messages, directorCompactOwnedPerformanceSchema(source, story, plan, schedule),
      value => { validateLocalAiOutput(value, directorCompactOwnedPerformanceSchema(source, story, plan, schedule)); return clone(value); });
    const normalized = normalizeDirectorCompactOwnedPerformance(rawPerformance, source, story, plan, schedule);
    mergedDirections = schedule.slots.map(slot => normalized.directions[slot.id]);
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
