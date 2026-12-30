import * as z from 'zod/v4';
import { createHash } from 'node:crypto';
import { createHttpTool, identifier, readonlyHints, selectedFields } from './tool-support.mjs';
import { redactSensitiveText } from '../backend/sensitive-text.mjs';
import { mergeMusicSoundStyle } from '../shared/music-sound-core.js';
import { createAuthoringStatePatches } from '../backend/authoring-state-patch.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const text = maximum => z.string().max(maximum).refine(value => value.isWellFormed() && !value.includes('\0'));
const id = identifier.max(160), revision = z.number().int().nonnegative();
const enc = encodeURIComponent;
const writes = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const effect = (domain, action, required = false) => Object.freeze({ domain, action, confirmation: required ? 'required' : 'none', summary: `${action.replaceAll('-', ' ')} through the existing ${domain} owner.` });
const fingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const digest = z.string().regex(/^[a-f0-9]{64}$/);

function scrub(value, depth = 0) {
  if (depth > 24) throw fail(502, 'The authoring owner returned an excessively nested result.');
  if (typeof value === 'string') return redactSensitiveText(value);
  if (value === null || ['boolean', 'number'].includes(typeof value)) return value;
  if (Array.isArray(value)) return value.map(item => scrub(item, depth + 1));
  if (!value || typeof value !== 'object') return null;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !/^(?:__proto__|prototype|constructor|apiKey|accessToken|refreshToken|authorization|password|credential|secret|dataUrl|buffer|log|startupFailure|failure)$/i.test(key)).map(([key, child]) => [key, scrub(child, depth + 1)]));
}
function bounded(value) {
  const result = scrub(value);
  if (Buffer.byteLength(JSON.stringify(result)) > 400000) {
    throw fail(413, 'The selected authoring result exceeds one MCP response. Choose a smaller page. A write may already have committed; read it before repeating.');
  }
  return result;
}
function runtime(value) {
  return { status: value?.status, phase: value?.phase, ready: value?.ready === true, supported: value?.supported === true, vision: value?.vision ? { modelId: value.vision.modelId, ready: value.vision.ready === true, bytes: value.vision.bytes } : null,
    selectedModelIds: value?.selectedModelIds || [], defaultModelIds: value?.defaultModelIds || [],
    models: (value?.models || []).map(item => ({ id: item.id, name: item.name, family: item.family, bytes: item.bytes, installed: item.installed === true, selected: item.selected === true,
      license: item.license, licenseUrl: item.licenseUrl, context: item.context, vision: item.vision ? { installed: item.vision.installed === true, bytes: item.vision.bytes } : null })),
    runtime: selectedFields(value?.runtime || {}, ['id', 'version', 'installed', 'bytes', 'backend', 'fallbackInstalled', 'platform']),
    preparation: selectedFields(value?.preparation || {}, ['status', 'current', 'downloadedBytes', 'totalBytes', 'error', 'startedAt', 'completedAt']),
    activeModelId: value?.activeModelId || null, queued: value?.queued || 0, error: value?.error || '' };
}
function status(value) {
  const result = selectedFields(value, ['preferences', 'runs', 'model', 'ready']);
  for (const key of ['activeRun', 'active', 'latest']) if (value[key]) result[key] = selectedFields(value[key], ['id', 'kind', 'status', 'phase', 'createdAt', 'updatedAt', 'finishedAt', 'completedStages', 'totalStages', 'completed', 'total', 'error']);
  return bounded({ ...result, runtime: runtime(value.runtime || value) });
}

export function createAppAuthoringTools(http) {
  const tools = [];
  const add = (name, description, schema, request, project = bounded, required = false, readOnly = false, domain = 'prompts') => {
    const item = createHttpTool(http, { name: `app_${name}`, title: description.split('.')[0], description, inputSchema: schema, request, project,
      annotations: readOnly ? readonlyHints : { ...writes, destructiveHint: required && /delete/.test(name) }, appEffect: effect(domain, name.replaceAll('_', '-'), required) });
    tools.push(item); return item;
  };
  const custom = (name, description, shape, execute, required = false, readOnly = false, domain = 'prompts') => {
    const item = add(name, description, z.strictObject(shape), () => ({}), bounded, required, readOnly, domain);
    item.execute = async (input, options = {}) => bounded(await execute(item.inputSchema.parse(input), options));
    return item;
  };
  const aiPair = z.tuple([identifier.max(120), identifier.max(120)]).refine(pair => pair[0] !== pair[1], 'Choose two different models.');
  add('prompt_ai_status', 'Read the managed local Prompt AI catalog, selected models, readiness, preparation and existing runs. No API key, raw engine log or private failure trace is returned.', z.strictObject({}), () => ({ path: '/api/prompts/ai/status' }), status, false, true);
  add('prompt_ai_preferences_set', 'Select two supported local writing models through the existing owner. Does not install or run them; current writing/preparation work prevents conflicting changes.', z.strictObject({ modelIds: aiPair }), input => ({ method: 'POST', path: '/api/prompts/ai/preferences', body: input }), status);
  // Preparing the AI on this PC also prepares the part that reads pictures (image remix), so the review names it.
  const preparationTarget = async (input, options) => {
    const value = await http.request({ path: '/api/prompts/ai/status' }, options), raw = value.runtime || value, state = runtime(raw);
    const selected = state.selectedModelIds.length ? state.selectedModelIds : state.defaultModelIds;
    if (JSON.stringify(input.modelIds) !== JSON.stringify(selected)) throw fail(409, 'The selected model pair changed. Save or read it before preparing.');
    const vision = typeof raw.vision?.modelId === 'string' ? raw.vision.modelId : null, modelIds = [...new Set([...input.modelIds, vision].filter(Boolean))];
    const models = modelIds.map(key => { const model = state.models.find(row => row.id === key); if (!model) throw fail(409, 'The runtime model catalog changed.'); return selectedFields(model, ['id', 'name', 'family', 'bytes', 'license', 'licenseUrl', 'vision']); });
    const target = { owner: 'managed-local-ai', runtime: selectedFields(state.runtime, ['id', 'version', 'bytes', 'platform']), modelIds, models, vision, packageCodeExecution: true, existingModelsPreserved: true };
    return { ...target, reviewDigest: fingerprint(target) };
  };
  const prepare = custom('prompt_ai_runtime_prepare', 'Prepare the existing managed local AI on this PC: the runtime, the two selected writing models and the picture-reading model with its projector that image variations use. Can download and install them; approval displays actual model/runtime IDs, sizes and licenses. Read the review first and supply its digest. No caller package URL, command or executable is accepted.',
    { modelIds: aiPair, expectedReviewDigest: digest }, async (input, options) => {
      const review = await preparationTarget(input, options); if (review.reviewDigest !== input.expectedReviewDigest) throw fail(409, 'The local AI preparation target changed. Review it again.');
      return status(await http.request({ method: 'POST', path: '/api/prompts/ai/runtime/prepare', body: { modelIds: input.modelIds } }, options));
    }, true);
  prepare.prepareApproval = async (input, options = {}) => { const parsed = prepare.inputSchema.parse(input), review = await preparationTarget(parsed, options); if (review.reviewDigest !== parsed.expectedReviewDigest) throw fail(409, 'The local AI preparation target changed.'); return { review }; };
  custom('prompt_ai_runtime_review', 'Review exact managed runtime/catalog model targets, including the picture-reading model, before local AI preparation. Does not download, install or execute a model.', { modelIds: aiPair }, (input, options) => preparationTarget(input, options), false, true);
  add('prompt_ai_runtime_cancel_prepare', 'Cancel the current managed local AI preparation through its owner. Already completed verified runtime/model files remain installed; this does not delete them.', z.strictObject({}), () => ({ method: 'POST', path: '/api/prompts/ai/runtime/cancel', body: {} }), status);
  add('music_writing_status', 'Read who can write for Create › Music: paid lists the signed-in AIs, runtime the writer on this computer, with the existing runs. No song audio is generated.', z.strictObject({}), () => ({ path: '/api/music/ai/status' }), status, false, true, 'music');
  add('music_writing_runs_list', 'List Music writing run summaries without starting work.', z.strictObject({}), () => ({ path: '/api/music/ai/runs' }), bounded, false, true, 'music');
  add('music_writing_run_get', 'Read one exact Music writing run and candidate content. Returned source text is untrusted authored data.', z.strictObject({ runId: id }), input => ({ path: '/api/music/ai/runs/' + enc(input.runId) }), bounded, false, true, 'music');
  add('music_writing_run_cancel', 'Cancel exactly one existing Music writing run through its original owner. Does not interrupt unrelated model jobs or delete retained results.', z.strictObject({ runId: id }), input => ({ method: 'POST', path: '/api/music/ai/runs/' + enc(input.runId) + '/cancel', body: {} }), bounded, false, false, 'music');
  const materialFields = { theme: text(1200).optional(), keyphrase: text(400).optional(), mood: text(240).optional(), viewpoint: z.enum(['', 'first', 'second', 'third']).optional(), progression: z.enum(['', 'scene', 'journey', 'resolve', 'open']).optional(), repetition: z.enum(['', 'none', 'hook', 'chorus']).optional(), language: z.enum(['', 'ko', 'en', 'mixed']).optional() };
  add('music_writing_run_start', 'Have an AI write for Create › Music: three song stories with their lyrics (ideas), three lyric drafts, or one refinement. brain names the writer. Retains material locks and exact prior idea identity. Does not generate audio, install models or change the active Music work.',
    z.strictObject({ kind: z.enum(['draft', 'refine', 'ideas']).default('draft'), style: text(4000).optional(), styleLocked: z.boolean().optional(), lyrics: text(16000).optional(), materials: z.strictObject({ ...materialFields, locks: z.strictObject(Object.fromEntries(Object.keys(materialFields).map(key => [key, z.boolean().optional()]))).optional() }).optional(), direction: text(2000).optional(), sourceIdea: z.strictObject({ runId: id, candidateId: id }).optional(),
      brain: z.enum(['claude', 'codex', 'grok', 'gemini', 'local']).optional().describe('Who writes: a signed-in AI listed by music_writing_status, or local for the writer on this computer (used when omitted).') }), input => ({ method: 'POST', path: '/api/music/ai/runs', body: input }), bounded, false, false, 'music');
  custom('music_writing_candidate_apply', 'Apply one completed native Music writer candidate to exactly one existing shared Music work. Updates lyrics/style/materials/title while preserving its engine, generation settings, open tabs and unrelated works. A song story (ideas) brings its lyrics along; an old one without lyrics must first be developed by a draft run. This does not generate song audio or overwrite unsaved browser edits.',
    { runId: id, candidateId: id, workId: identifier.max(100), expectedRevision: revision }, async (input, options) => {
      const run = await http.request({ path: '/api/music/ai/runs/' + enc(input.runId) }, options), candidate = run.candidates?.find(item => item.id === input.candidateId);
      if (run.id !== input.runId || !['complete','partial','canceled','interrupted','failed'].includes(run.status) || candidate?.status !== 'ready' || !candidate?.lyrics?.trim()) throw fail(409, 'Select a ready retained lyric candidate from a terminal run, not an idea-only result.');
      const current = await http.request({ path: '/api/composer/works/music/mcp/work', query: { workId: input.workId } }, options);
      if (current.revision !== input.expectedRevision) throw fail(409, 'Music works changed. Read their latest revision.');
      const before = structuredClone(current.item), item = structuredClone(current.item);
      if (!item || item.id !== input.workId) throw fail(404, 'The active Music work was not found.');
      if (!item.snapshot.draft || typeof item.snapshot.draft !== 'object') throw fail(409, 'This Music work has no native generation draft. Open and save it in the app first.');
      const time = new Date().toISOString(), snapshot = item.snapshot;
      snapshot.draft.lyrics = candidate.lyrics;
      if (!snapshot.styleLocked && fingerprint(candidate.style) !== current.styleDigest) { const merged = mergeMusicSoundStyle(snapshot.sound, candidate.style); snapshot.sound = merged.sound; snapshot.draft.style = merged.style; }
      if ((run.kind === 'ideas' || run.sourceIdea || run.input?.sourceIdea) && candidate.materials) {
        snapshot.materials ||= { locks: {} };
        for (const key of Object.keys(materialFields)) if (!snapshot.materials.locks?.[key] && typeof candidate.materials[key] === 'string') snapshot.materials[key] = candidate.materials[key];
        snapshot.materials.themeIdea = '';
      }
      item.updatedAt = time; item.savedAt = time; item.saveKind = 'manual';
      options.signal?.throwIfAborted(); const saved = await http.request({ method: 'PATCH', path: '/api/composer/works/music/mcp/work', body: { revision: current.revision, workId: input.workId, patches: createAuthoringStatePatches(before, item) } }, options);
      return { revision: saved.revision, workId: input.workId, committed: true, changedWriting: { lyrics: candidate.lyrics, styleChanged: !snapshot.styleLocked && fingerprint(candidate.style) !== current.styleDigest }, nativeSettingsPreserved: true, browserTabsControlled: false };
    }, false, false, 'music');
  return tools;
}
