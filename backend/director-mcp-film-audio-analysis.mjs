import * as z from 'zod/v4';
import { createHash } from 'node:crypto';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { voiceTranscriptionTiming } from './voice-transcription-timing.mjs';

const uuid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const model = z.enum(['qwen3-asr-0.6b', 'whisper-large-v3-turbo']);
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const sha = value => createHash('sha256').update(value).digest('hex');
const copy = value => structuredClone(value);
const same = (left, right) => digest(left) === digest(right);
const overlap = (left, right) => left.start < right.end && right.start < left.end;
const fail = (field, reason, statusCode = 409) => Object.assign(Error('Use the exact current Film audio and the same retained Voice analysis request.'),
  { statusCode, code: 'director_film_audio_analysis_invalid', audioAnalysisIssue: { field, reason,
    nextAction: 'read-current-film-audio-analysis-context-and-recover-original-request' } });
export const directorAudioAnalysisOptionsSchema = z.strictObject({
  modelId: model, language: z.string().regex(/^[A-Za-z][A-Za-z -]{0,39}$/).default('Auto'),
  range: z.strictObject({ start: z.number().finite().min(0).max(14400), end: z.number().finite().positive().max(14400) })
    .refine(value => value.end > value.start && value.end - value.start <= 30),
});
const vocal = new Set(['dialogue', 'narration', 'song']);

function promptOutsideSpokenAndVisibleLiterals(prompt) {
  // H3's actual spoken content and visible double-quoted strings can contain
  // literal marker text. Their contents are not serializer instructions.
  return prompt.replace(/<d\b[^>]*>[\s\S]*?<\/d\s*>/gi, '')
    .replace(/"(?:\\.|[^"\\])*"/g, '').replace(/“[^”]*”/g, '');
}

// Versioned intent metadata belongs to the retained analysis binding. Legacy
// bindings are compared with their original v1 shape, never backfilled from a
// later plan or generation. A direction match remains an ASR clue, not hearing.
function promptInstructionContext(project, resolved, nativeShots, elements) {
  const selected = nativeShots.map(row => ({ shotId: row.shotId, native: row.native,
    sound: project.plan?.shots?.find(shot => shot.id === row.shotId)?.sound || {} }));
  const nativeElements = elements.filter(item => item.binding.kind === 'native');
  const soundIntentDigest = digest({ shots: selected, elements: nativeElements });
  const retained = resolved.generationPrompt, prompt = retained?.text;
  const base = { policyVersion: 2, soundIntentDigest, source: 'retained-generation-prompt-not-current-plan-or-audio-observation',
    available: false, complete: true, directions: [] };
  if (typeof prompt !== 'string' || !prompt.length || prompt.length > 64000)
    return { ...base, reason: 'retained-generation-prompt-unavailable' };
  const directionText = promptOutsideSpokenAndVisibleLiterals(prompt),
    legacyPlanningBlockPresent = /\[Director native audio direction\][\s\S]*?\[\/Director native audio direction\]/.test(directionText), candidates = [];
  // These are actual model fields, not a translated interpretation of a plan.
  for (const match of prompt.matchAll(/(?:^|\n)(overall_soundscape|non_diegetic_music)\s*:\s*([\s\S]*?)(?=\n[a-z_]+\s*:|$)/g))
    if (comparable(match[2]) && comparable(match[2]) !== 'na')
      candidates.push({ kind: match[1] === 'non_diegetic_music' ? 'music' : 'soundscape', field: match[1], text: match[2].trim() });
  // Old operation snapshots can contain an already-forwarded plan block. Read
  // its actual text rather than reconstituting it from the current editable plan.
  const oldBlock = directionText.match(/\[Director native audio direction\]([\s\S]*?)\[\/Director native audio direction\]/)?.[1];
  for (const match of (oldBlock || '').matchAll(/(?:^|\n)(ambience|sfx|music)\s*:\s*([^\n]+)/g))
    candidates.push({ kind: match[1], field: 'retained-prompt.' + match[1], text: match[2].trim() });
  const normalizedPrompt = comparable(directionText), oldNative = retained.nativeSound;
  const retainedDirections = [
    { kind: 'soundscape', field: 'snapshot.nativeSound.direction', text: oldNative?.direction },
    ...(Array.isArray(oldNative?.intentElements) ? oldNative.intentElements : []).filter(item => !vocal.has(item.kind))
      .map(item => ({ kind: item.kind, field: 'snapshot.nativeSound.intentElements.direction', text: item.direction })),
  ];
  for (const item of retainedDirections) if (typeof item.text === 'string' && comparable(item.text).length >= 12
    && normalizedPrompt.includes(comparable(item.text))) candidates.push({ ...item, text: item.text.trim() });
  const seen = new Set(), directions = []; let characters = 0, complete = true;
  for (const item of candidates) {
    const key = digest(item.text);
    if (seen.has(key)) continue;
    if (directions.length >= 32 || item.text.length > 4000 || characters + item.text.length > 16000) { complete = false; continue; }
    seen.add(key); characters += item.text.length;
    directions.push({ ...item, sourceDigest: key });
  }
  return { ...base, available: directions.length > 0, complete: directions.length > 0 && complete, legacyPlanningBlockPresent,
    ...(directions.length ? {} : { reason: 'retained-non-vocal-directions-unavailable' }), operationId: retained.operationId || null,
    promptDigest: digest(prompt), directions };
}

/** Authored expectations, not recognition. No text-length timing or presumed
 * hearing is generated. A whole-input transcript cannot locate an utterance. */
export function directorAudioAnalysisIntent(project, resolved, selectedRange = resolved.range, { policyVersion = 2 } = {}) {
  const film = project.authoring?.film || {}, sound = project.authoring?.soundPlan;
  const sceneTarget = ['candidate', 'placement'].includes(resolved.target?.kind);
  const placements = film.placements || [];
  const shotIds = sceneTarget ? [resolved.shot?.id].filter(Boolean) : placements.filter(placement => {
    const map = resolved.render?.compiled?.timeMap?.find(item => item.placementId === placement.id);
    return !map || overlap({ start: map.timelineStart, end: map.timelineEnd }, selectedRange);
  }).map(item => item.shotId);
  const keepNative = sceneTarget || film.audioMix?.original?.muted !== true;
  const nativeShots = keepNative ? (sound?.shots || []).filter(item => shotIds.includes(item.shotId) && item.native.enabled) : [];
  const cues = sceneTarget ? [] : (film.audioMix?.cues || []).filter(cue => overlap(selectedRange,
    { start: cue.timelineStart, end: cue.timelineStart + cue.sourceOut - cue.sourceIn }));
  const elements = (sound?.elements || []).filter(item => item.binding.kind === 'native'
    ? keepNative && (item.scope === 'whole-work' || item.shotIds.some(shotId => nativeShots.some(row => row.shotId === shotId)))
    : cues.some(cue => cue.cueId === item.binding.cueId));
  const voices = elements.filter(item => vocal.has(item.kind)).map(item => ({ elementId: item.id, kind: item.kind,
    language: item.voice?.language || null, text: item.voice?.text || null, binding: copy(item.binding) }));
  for (const cue of cues.filter(cue => cue.role === 'dialogue')) {
    if (voices.some(item => item.binding.kind === 'cue' && item.binding.cueId === cue.cueId)) continue;
    const line = project.plan?.shots?.find(shot => shot.id === cue.shotId)?.dialogue?.[cue.dialogueIndex];
    voices.push({ cueId: cue.cueId, kind: line?.delivery === 'V.O.' ? 'narration' : 'dialogue',
      language: project.spokenLanguage || project.language || null, text: line?.text || null, binding: { kind: 'cue', cueId: cue.cueId } });
  }
  // Legacy plans can declare native dialogue without v2 elements. Preserve its
  // intentional-voice status; lack of timed text never means silence is planned.
  const declaredNativeVoice = nativeShots.some(item => item.native.roles.includes('dialogue'));
  return { schemaVersion: policyVersion === 2 ? 2 : 1, shotIds: [...new Set(shotIds)], voices,
    voiceExpected: voices.length > 0 || declaredNativeVoice,
    expectedText: voices.map(item => item.text).filter(Boolean).join('\n'),
    musicExpected: elements.some(item => ['music', 'song'].includes(item.kind)) || nativeShots.some(item => item.native.roles.includes('music'))
      || cues.some(cue => cue.role === 'music'),
    plannedTextClock: 'authored-target-intent-not-word-aligned',
    expectedTextRangeComplete: false, timingVerified: false,
    scope: 'Authored intentions applicable to this source/range. Unknown utterance timing can include text outside a selected subrange.',
    ...(policyVersion === 2 ? { promptInstructions: promptInstructionContext(project, resolved, nativeShots, elements) } : {}) };
}

export function directorAudioAnalysisIntentMatches(project, resolved, binding, range = binding?.range) {
  return same(binding?.intent, directorAudioAnalysisIntent(project, resolved, range,
    { policyVersion: binding?.intent?.schemaVersion === 2 && binding.intent.promptInstructions?.policyVersion === 2 ? 2 : 1 }));
}

/** A candidate and its exact current placement can name the same already
 * analyzed native source. This never retargets the immutable binding or proves
 * listening. Changed target scopes are deliberately limited to one identical
 * full used range; same-target segmented analysis keeps its existing rules. */
export function directorAudioAnalysisTargetEquivalent(project, binding, resolved) {
  if (!binding?.target || !resolved?.target) return false;
  if (same(binding.target, resolved.target)) return true;
  const kinds = [binding.target.kind, resolved.target.kind];
  if (!kinds.includes('candidate') || !kinds.includes('placement')) return false;
  const candidate = binding.target.kind === 'candidate' ? binding.target : resolved.target;
  const placed = binding.target.kind === 'placement' ? binding.target : resolved.target;
  const placement = project?.authoring?.film?.placements?.find(item => item.id === placed.placementId);
  if (!placement || !project.id || !project.environmentId || binding.projectId !== project.id || binding.environmentId !== project.environmentId
    || placement.operationId !== candidate.operationId || !placement.operationId || placement.shotId !== resolved.shot?.id
    || !hash(binding.sourceRevision) || placement.sourceRevision !== binding.sourceRevision || resolved.sourceRevision !== binding.sourceRevision
    || !same(binding.source, resolved.source) || !['asset', 'job'].includes(resolved.source?.kind)
    || resolved.source.kind === 'job' && resolved.source.environmentId !== project.environmentId
    || !Number.isFinite(placement.sourceIn) || !Number.isFinite(placement.sourceOut) || placement.sourceIn < 0 || placement.sourceOut <= placement.sourceIn
    || !same(binding.range, resolved.range) || !same(resolved.range, { start: placement.sourceIn, end: placement.sourceOut })) return false;
  return directorAudioAnalysisIntentMatches(project, resolved, binding);
}

/** Exact bounded next arguments, not an execution. Select one ready existing
 * model for a range; multiple choices are alternatives, not a batch to run. */
export function directorAudioAnalysisRangePlan({ project, resolved, models = [], analyses = [] }) {
  const range = resolved?.range, choices = models.filter(item => model.safeParse(item.modelId).success)
    .map(item => ({ modelId: item.modelId, ready: item.ready === true, modelReady: item.modelReady === true,
      runtimeReady: item.runtimeReady === true, preparationWouldInstall: false }));
  const empty = { schemaVersion: 1, available: false, models: choices, rangePage: { items: [], total: 0, returned: 0, truncated: false },
    supportedWorkRemaining: false, pendingReadRefs: [], sourceClock: 'video-origin-normalized-audio-segment',
    analysisIsListening: false, canSupplyCreativePass: false, blockedReason: 'exact-current-source-unavailable' };
  if (!project?.id || !project.environmentId || !hash(resolved?.sourceRevision) || !resolved.source || !range
    || !Number.isFinite(range.start) || !Number.isFinite(range.end) || range.start < 0 || range.end <= range.start || range.end > 14400)
    return empty;
  if (resolved.measurement?.hasAudio === false) return { ...empty, blockedReason: 'source-has-no-audio-stream' };
  if (range.end - range.start > 3600) return { ...empty, blockedReason: 'analysis-range-plan-exceeds-existing-audio-bounds' };
  const ready = choices.filter(item => item.ready), items = [], reads = [];
  for (let start = range.start, index = 0; start < range.end; index++) {
    const end = Math.min(start + 30, range.end), currentRange = { start, end };
    const retained = analyses.map(item => item.binding || item).find(binding => binding.projectId === project.id
      && binding.environmentId === project.environmentId && directorAudioAnalysisTargetEquivalent(project, binding, resolved) && same(binding.source, resolved.source)
      && binding.sourceRevision === resolved.sourceRevision && same(binding.range, currentRange)
      && directorAudioAnalysisIntentMatches(project, resolved, binding, currentRange));
    const readReference = retained ? { toolName: 'awiw_app_director_audio_analysis_get',
      arguments: { projectId: project.id, requestId: retained.requestId } } : null;
    if (readReference) reads.push(readReference);
    items.push({ index, range: currentRange, retainedOriginalRequest: Boolean(retained), readReference,
      startOptions: retained ? [] : ready.map(item => ({ toolName: 'awiw_app_director_audio_analysis_start',
        arguments: { projectId: project.id, expectedRevision: project.revision, target: copy(resolved.target), sourceRevision: resolved.sourceRevision,
          modelId: item.modelId, language: 'Auto', range: copy(currentRange) },
        requestId: 'Create one new UUID only for a genuinely new analysis; recover the retained request after any uncertain reply.' })) });
    start = end;
  }
  return { ...empty, available: ready.length > 0, blockedReason: ready.length ? null : 'no-existing-selected-asr-ready-no-install-or-fallback',
    target: copy(resolved.target), source: copy(resolved.source), sourceRevision: resolved.sourceRevision,
    rangePage: { items, total: items.length, returned: items.length, truncated: false }, pendingReadRefs: reads,
    supportedWorkRemaining: ready.length > 0 && items.some(item => !item.retainedOriginalRequest),
    coverage: { requestedStart: range.start, requestedEnd: range.end, gaps: 0, overlaps: 0, actualDecodedSamples: null,
      scope: 'Planned original-source ranges, not an executed or timed speech observation.' },
    instruction: 'Choose one ready model option per needed range, never every alternative. Existing same-basis requests must be read, not recreated. ASR text is auxiliary suspicion, not listening or quality pass.' };
}

function decodedPcm(value, resolved, range) {
  if (!value || value.mimeType !== 'audio/wav' || value.sourceRevision !== resolved.sourceRevision
    || !same(value.source, resolved.source) || value.start !== range.start || value.end !== range.end
    || value.sampleRate !== 16000 || value.channels !== 1 || typeof value.data !== 'string'
    || value.data.length > 1_400_000 || !value.data.length) throw fail('input', 'exact-pcm-extraction-mismatch');
  const bytes = Buffer.from(value.data, 'base64');
  if (bytes.toString('base64') !== value.data || bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF'
    || bytes.toString('ascii', 8, 12) !== 'WAVE') throw fail('input', 'invalid-pcm-wav');
  let format = false, samples;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const kind = bytes.toString('ascii', offset, offset + 4), length = bytes.readUInt32LE(offset + 4), start = offset + 8;
    if (kind === 'fmt ' && length >= 16 && start + 16 <= bytes.length) format = bytes.readUInt16LE(start) === 1
      && bytes.readUInt16LE(start + 2) === 1 && bytes.readUInt32LE(start + 4) === 16000 && bytes.readUInt16LE(start + 14) === 16;
    if (kind === 'data') { samples = Math.min(length, bytes.length - start) / 2; break; }
    if (length > bytes.length - start) break;
    offset = start + length + length % 2;
  }
  if (!format || !Number.isSafeInteger(samples) || samples <= 0 || samples !== value.sampleCount || value.duration !== samples / 16000
    || Math.abs(samples - (range.end - range.start) * 16000) > 32)
    throw fail('input', 'pcm-sample-metadata-mismatch');
  return { bytes, samples };
}
const bindingContent = binding => Object.fromEntries(Object.entries(binding).filter(([key]) => key !== 'bindingDigest'));
function validateBinding(binding) {
  if (!binding || binding.schemaVersion !== 1 || !hash(binding.bindingDigest) || digest(bindingContent(binding)) !== binding.bindingDigest
    || !uuid.safeParse(binding.requestId).success || !model.safeParse(binding.modelId).success
    || !uuid.safeParse(binding.voiceSource?.id).success || !hash(binding.voiceSource.revision) || !hash(binding.input?.sha256)
    || !hash(binding.voiceFingerprint) || binding.voiceFingerprint !== digest({ interface: 'director-pinned-audio-asr-v1',
      projectId: binding.projectId, environmentId: binding.environmentId, target: binding.target, source: binding.source,
      sourceRevision: binding.sourceRevision, range: binding.range, modelId: binding.modelId, language: binding.language,
      voiceSource: binding.voiceSource, input: binding.input, intent: binding.intent })) throw fail('binding', 'retained-binding-integrity');
}

/** A narrowly bound adapter to the existing Voice owner. The caller persists
 * the immutable prepared binding in its existing journal BEFORE submit.
 * No model installation, inference loop, retry scheduler or new storage exists. */
export function createDirectorFilmAudioAnalysis({ voice, media }) {
  const available = ['catalog', 'putSource', 'submit', 'get'].every(name => typeof voice?.[name] === 'function')
    && typeof media?.audioSegment === 'function';
  const supported = () => { if (!available) throw fail('adapter', 'existing-voice-audio-adapter-unavailable', 503); };
  async function prepare({ project, resolved, requestId, modelId, language = 'Auto', range = resolved.range, assertCurrent, actorKey }) {
    supported();
    const parsed = directorAudioAnalysisOptionsSchema.safeParse({ modelId, language, range });
    if (!parsed.success || typeof assertCurrent !== 'function' || !uuid.safeParse(requestId).success || !project?.id || !project.environmentId
      || !hash(resolved?.sourceRevision) || !resolved.source || !['asset', 'job'].includes(resolved.source.kind)
      || resolved.source.kind === 'job' && resolved.source.environmentId !== project.environmentId
      || !resolved.range || range.start < resolved.range.start || range.end > resolved.range.end) throw fail('input', 'exact-owned-target-and-bounded-range-required', 400);
    const catalog = await voice.catalog(), readiness = modelId === 'whisper-large-v3-turbo' ? catalog.whisper : catalog.stt || catalog.asr;
    if (readiness?.modelId !== modelId && readiness?.id !== modelId || readiness?.ready !== true)
      throw fail('modelId', 'selected-existing-asr-not-ready-no-install-or-fallback', 503);
    await assertCurrent?.();
    const audio = await media.audioSegment(project.environmentId, { source: copy(resolved.source), sourceRevision: resolved.sourceRevision,
      start: range.start, end: range.end });
    const decoded = decodedPcm(audio, resolved, range);
    await assertCurrent?.();
    const imported = await voice.putSource({ name: 'Director-ASR-' + requestId + '.wav', dataUrl: 'data:audio/wav;base64,' + audio.data });
    if (!uuid.safeParse(imported?.id).success || imported.revision !== sha(decoded.bytes) || imported.size !== decoded.bytes.length
      || imported.mimeType !== 'audio/wav') throw fail('voiceSource', 'cached-voice-source-bytes-mismatch');
    try { await assertCurrent?.(); }
    catch (error) {
      error.audioAnalysisPreparedSource = { projectId: project.id, requestId, voiceSourceId: imported.id,
        sourceRevision: imported.revision, bytes: imported.size, preserve: true, reason: 'current-work-changed-after-existing-voice-cache-import' };
      throw error;
    }
    const binding = { schemaVersion: 1, projectId: project.id, environmentId: project.environmentId, requestId,
      ...(hash(actorKey) ? { actorKey } : {}),
      target: copy(resolved.target), source: copy(resolved.source), sourceRevision: resolved.sourceRevision, range: copy(range),
      modelId, language, voiceSource: { id: imported.id, revision: imported.revision },
      input: { sha256: sha(decoded.bytes), bytes: decoded.bytes.length, sampleRate: 16000, channels: 1,
        sampleCount: decoded.samples, duration: decoded.samples / 16000, methodVersion: audio.methodVersion || null,
        sourceClock: 'existing-owner-video-origin-normalized-audio-segment' }, intent: directorAudioAnalysisIntent(project, resolved, range) };
    binding.voiceFingerprint = digest({ interface: 'director-pinned-audio-asr-v1', ...Object.fromEntries(
      ['projectId', 'environmentId', 'target', 'source', 'sourceRevision', 'range', 'modelId', 'language', 'voiceSource', 'input', 'intent'].map(key => [key, binding[key]])) });
    return { ...binding, bindingDigest: digest(binding) };
  }
  function assertRun(binding, run) {
    if (!run || run.id !== binding.requestId || run.kind !== 'stt' || run.mcpRequestFingerprint !== binding.voiceFingerprint
      || run.settings?.modelId !== binding.modelId || run.settings.language !== binding.language || run.source?.id !== binding.voiceSource.id
      || run.source.revision !== binding.voiceSource.revision) throw fail('run', 'voice-run-owner-input-mismatch');
    return run;
  }
  async function submit(binding, { assertCurrent } = {}) {
    supported(); validateBinding(binding);
    if (typeof assertCurrent !== 'function') throw fail('revision', 'current-owner-admission-guard-required');
    await assertCurrent();
    const run = await voice.submit({ kind: 'stt', sourceId: binding.voiceSource.id, settings: { modelId: binding.modelId, language: binding.language } },
      { requestId: binding.requestId, fingerprint: binding.voiceFingerprint, assertExecutionAdmission: assertCurrent });
    return projectRun(binding, assertRun(binding, run));
  }
  async function read(binding) {
    supported(); validateBinding(binding);
    let run;
    try { run = await voice.get(binding.requestId); }
    catch (error) { if (error.statusCode === 404) throw fail('run', 'original-voice-run-missing', 404); throw error; }
    return projectRun(binding, assertRun(binding, run));
  }
  async function models() {
    supported();
    const catalog = await voice.catalog();
    return [['qwen3-asr-0.6b', catalog.stt || catalog.asr], ['whisper-large-v3-turbo', catalog.whisper]].map(([modelId, value]) => ({
      modelId, ready: value?.ready === true && (value.modelId === modelId || value.id === modelId),
      modelReady: value?.modelReady === true, runtimeReady: value?.runtimeReady === true,
      inspection: 'existing-voice-readiness-only-not-model-load-or-inference', installOrDownloadPerformed: false }));
  }
  return { available, prepare, submit, read, models };
}

function comparable(text) { return String(text || '').normalize('NFC').toLocaleLowerCase('und').replace(/[^\p{L}\p{N}]/gu, ''); }

/** Bounded lexical clue over the exact retained prompt directions. This does
 * not localize an utterance, prove speech or judge whether an ASR is correct. */
export function directorAudioPromptInstructionComparison(intent, transcript) {
  const instructions = intent?.promptInstructions;
  const base = { policyVersion: instructions?.policyVersion || null, status: 'unavailable-legacy-binding',
    scope: 'retained-prompt-input-risk-not-listening-or-speech-proof', speechConfirmed: false, matchingDirections: [],
    ...(typeof instructions?.legacyPlanningBlockPresent === 'boolean' ? { legacyPlanningBlockPresent: instructions.legacyPlanningBlockPresent } : {}) };
  if (instructions?.policyVersion !== 2) return base;
  if (!instructions.available && !instructions.legacyPlanningBlockPresent) return { ...base, status: 'retained-direction-evidence-unavailable' };
  if (intent.voiceExpected) return { ...base, status: 'planned-voice-outside-unplanned-direction-check' };
  const spoken = comparable(transcript), size = 12;
  if (spoken.length < size) return { ...base, status: 'no-substantial-direction-overlap' };
  const grams = new Set();
  for (let index = 0; index <= spoken.length - size; index++) grams.add(spoken.slice(index, index + size));
  const matchingDirections = [];
  for (const direction of instructions.directions || []) {
    const original = comparable(direction.text);
    if (original.length < size) continue;
    let matchedCharacters = 0, end = 0;
    for (let index = 0; index <= original.length - size; index++) if (grams.has(original.slice(index, index + size))) {
      matchedCharacters += Math.max(0, index + size - Math.max(index, end)); end = index + size;
    }
    if (matchedCharacters >= size && matchedCharacters / Math.min(original.length, spoken.length) >= .35)
      matchingDirections.push({ kind: direction.kind, field: direction.field, sourceDigest: direction.sourceDigest, matchedCharacters });
  }
  return { ...base, status: matchingDirections.length ? 'possible-direction-recitation'
    : instructions.legacyPlanningBlockPresent ? 'unplanned-transcript-with-legacy-planning-block' : 'no-substantial-direction-overlap',
    comparisonComplete: instructions.complete, matchingDirections };
}
function projectRun(binding, run) {
  const result = { schemaVersion: 1, requestId: binding.requestId, projectId: binding.projectId, environmentId: binding.environmentId,
    target: copy(binding.target), source: copy(binding.source), sourceRevision: binding.sourceRevision, range: copy(binding.range),
    bindingDigest: binding.bindingDigest, input: copy(binding.input), status: run.status,
    kind: 'asr-assistance-not-audio-understanding', modelId: binding.modelId, language: binding.language,
    actualListeningVerified: false, creativePass: false, audioVerified: false, audiovisualVerified: false, approvalGranted: false,
    timing: voiceTranscriptionTiming(binding.modelId), findings: [],
    limitations: ['ASR can hallucinate speech in silence/music, miss speech and confuse language or singing.',
      'A transcript is not proof speech existed; an empty transcript does not prove voice absence.',
      'No word/utterance timestamps, confidence, performance, musical ending, SFX meaning or AV/lip-sync judgment is supplied.'],
    repairOptions: ['inspect-exact-audio-evidence', 'regenerate-affected-native-audio-take', 'adjust-exact-used-range-after-timed-evidence',
      'replace-whole-mixed-track-with-explicit-role-coverage', 'separate-planned-voice-or-music-production', 'adjust-explicit-mix'],
    scope: 'Auxiliary source-bound transcript comparison and suspicion only, never a review pass or listening attestation.' };
  if (run.status !== 'complete') return { ...result, nextAction: ['failed', 'cancelled'].includes(run.status)
    ? 'inspect-original-voice-run-without-blind-retry' : 'read-this-original-analysis-request' };
  if (typeof run.result?.text !== 'string' || run.result.text.length > 64000 || run.result.modelId !== binding.modelId)
    throw fail('result', 'voice-result-text-or-model-mismatch');
  result.transcript = run.result.text; result.detectedLanguage = typeof run.result.language === 'string' ? run.result.language : null;
  result.reportedInputDuration = Number.isFinite(run.result.duration) ? run.result.duration : null;
  result.intent = copy(binding.intent);
  const spoken = comparable(result.transcript), expected = comparable(binding.intent.expectedText);
  result.promptInstructionComparison = directorAudioPromptInstructionComparison(binding.intent, result.transcript);
  if (!binding.intent.voiceExpected && spoken) result.findings.push({ code: binding.intent.musicExpected ? 'possible-unplanned-vocal-in-music' : 'possible-unplanned-voice',
    severity: 'suspected-not-confirmed', nextAction: 'inspect-exact-sound-and-planned-roles-before-choosing-repair' });
  if (binding.intent.voiceExpected && expected && spoken !== expected) result.findings.push({ code: 'possible-planned-text-discrepancy',
    severity: 'suspected-not-confirmed', expectedText: binding.intent.expectedText,
    comparison: { exactOriginalEqual: result.transcript === binding.intent.expectedText, normalizedWholeTextEqual: spoken === expected,
      timingLocalized: false, omissionOrSubstitutionConfirmed: false },
    nextAction: 'compare-asr-error-or-range-mismatch-with-actual-sound-before-correcting' });
  if (['possible-direction-recitation','unplanned-transcript-with-legacy-planning-block'].includes(result.promptInstructionComparison.status)) result.findings.push({ code: 'possible-prompt-spoken-direction',
    severity: 'suspected-not-confirmed', comparison: copy(result.promptInstructionComparison),
    nextAction: 'compare-current-prompt-directions-and-specific-counterevidence-or-choose-supported-targeted-correction' });
  if (!spoken) result.findings.push({ code: 'no-lexical-output-not-proof-of-no-voice', severity: 'unverified', nextAction: 'retain-unknown-content-observation' });
  if (expected && spoken === expected) result.findings.push({ code: 'planned-text-lexically-consistent-not-listening-proof', severity: 'auxiliary-consistency-only',
    exactOriginalEqual: result.transcript === binding.intent.expectedText, nextAction: 'retain-unverified-performance-ending-and-av-items' });
  result.nextAction = result.findings.some(item => item.severity === 'suspected-not-confirmed') ? 'investigate-suspected-content-before-targeted-repair' : 'continue-supported-checks-retain-unverified-audio-quality';
  return result;
}
