import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { audioCuesMixPlan } from './comfy-video-audio-cues.mjs';
import { directorMcpAudioMeasurementReferenceSchema } from './director-mcp-audio-measurement-receipts.mjs';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const time = z.number().finite().min(0).max(14400);
const cueTime = z.number().finite().min(0).max(3600);
const text = maximum => z.string().max(maximum).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/);
const source = z.strictObject({ kind: z.enum(['asset', 'video-audio']), assetId: id.max(128) });
const provenance = z.strictObject({
  kind: z.enum(['registered-audio', 'voice-take', 'music-generation', 'music-repaint', 'video-native-audio']),
  operationId: id.optional(), workId: id.optional(), takeId: id.optional(), parentAssetId: id.optional(),
});
export const directorMcpFilmAudioCueSchema = z.strictObject({
  cueId: id.max(160), role: z.enum(['dialogue', 'music', 'sfx', 'ambience']), source, sourceRevision: hash,
  mixedNativeRoles: z.array(z.enum(['ambience', 'sfx'])).min(1).max(2)
    .refine(value => new Set(value).size === value.length).meta({ uniqueItems: true }).optional()
    .describe('Declared ambience/sfx retained together in one video-native-audio source cue. Include the primary role; no stem separation or audible-content verification.'),
  sourceIn: cueTime, sourceOut: cueTime, timelineStart: cueTime,
  gainDb: z.number().finite().min(-60).max(12).default(0), fadeIn: cueTime.default(0), fadeOut: cueTime.default(0),
  shotId: id.optional(), dialogueIndex: z.number().int().min(0).max(11).optional(),
  castId: id.optional(), utteranceId: id.optional(), requirementIds: z.array(id).max(64).default([]), provenance,
}).refine(value => value.sourceOut > value.sourceIn
  && value.fadeIn + value.fadeOut <= value.sourceOut - value.sourceIn
  && new Set(value.requirementIds).size === value.requirementIds.length
  && (!value.mixedNativeRoles || value.provenance.kind === 'video-native-audio' && value.source.kind === 'video-audio'
    && value.mixedNativeRoles.includes(value.role)),
  'Use a nonempty exact source range, fades within it and distinct requirement IDs.');
export const directorMcpFilmAudioMixSchema = z.strictObject({
  schemaVersion: z.literal(1), cues: z.array(directorMcpFilmAudioCueSchema).max(64).default([]),
  original: z.strictObject({ muted: z.boolean().default(false), gainDb: z.number().finite().min(-60).max(12).default(0) })
    .default({ muted: false, gainDb: 0 }),
}).refine(value => new Set(value.cues.map(item => item.cueId)).size === value.cues.length, 'Keep stable distinct audio cue identities.');

/** Explicit audio state is opt-in; absent audio never rewrites a legacy edit. */
export function normalizeDirectorFilmAudio(value) {
  if (value === undefined) return undefined;
  const parsed = directorMcpFilmAudioMixSchema.safeParse(value);
  if (!parsed.success) throw Object.assign(Error('Use the exact Film audio cue contract with registered source revisions and bounded trims, gains and fades.'),
    { statusCode: 400, code: 'director_film_audio_invalid' });
  return parsed.data;
}

/** The source owner verifies bytes. Creative attribution remains a declared relationship. */
export async function validateDirectorFilmAudio({ project, audioMix, duration, probeAudio }) {
  const normalized = normalizeDirectorFilmAudio(audioMix);
  if (normalized === undefined) return undefined;
  if (typeof probeAudio !== 'function') throw Object.assign(Error('The existing media owner does not provide registered audio inspection.'),
    { statusCode: 503, code: 'director_film_audio_unavailable' });
  const fail = message => Object.assign(Error(message), { statusCode: 409, code: 'director_film_audio_invalid' });
  const audioSources = [];
  for (const cue of normalized.cues) {
    if (cue.timelineStart + cue.sourceOut - cue.sourceIn > duration + 1e-6)
      throw fail('Keep each cue completely inside the explicit Film duration; do not silently clip its ending.');
    if (cue.requirementIds.some(requirementId => !project.authoring.requirements?.some(item => item.id === requirementId)))
      throw fail('Bind audio cues only to requirements retained in this Film.');
    if (cue.castId && !project.story?.characters?.some(item => item.id === cue.castId))
      throw fail('Bind this audio take to an existing Film cast identity.');
    const shot = cue.shotId ? project.plan?.shots?.find(item => item.id === cue.shotId) : null;
    if (cue.shotId && !shot) throw fail('Choose a saved Film shot for this cue.');
    if (cue.role === 'dialogue' || cue.dialogueIndex !== undefined || cue.utteranceId !== undefined) {
      const utterance = shot?.dialogue?.[cue.dialogueIndex];
      if (!utterance || !cue.castId || cue.castId !== utterance.characterId)
        throw fail('A dialogue take must bind the exact saved shot, dialogue index and speaking cast identity.');
      const utteranceId = utterance.id || 'utterance_' + digest({ shotId: shot.id, dialogueIndex: cue.dialogueIndex, utterance }).slice(0, 32);
      if (cue.utteranceId !== undefined && cue.utteranceId !== utteranceId)
        throw fail('This utterance identity does not match the exact saved dialogue.');
      cue.utteranceId = utteranceId;
    }
    const measured = await probeAudio(project.environmentId, { source: cue.source, sourceRevision: cue.sourceRevision });
    if ((measured.sourceRevision || measured.revision) !== cue.sourceRevision || !Number.isFinite(measured.duration)
      || measured.duration <= 0 || cue.sourceOut > measured.duration + 1e-6)
      throw fail('The audio cue source changed, is unavailable or its selected trim exceeds measured audio duration.');
    audioSources.push(measured);
  }
  const shared = { schemaVersion: 1, original: normalized.original, cues: normalized.cues.map(cue => Object.fromEntries(
    ['cueId', 'source', 'sourceRevision', 'sourceIn', 'sourceOut', 'timelineStart', 'gainDb', 'fadeIn', 'fadeOut'].map(key => [key, cue[key]]))) };
  try { audioCuesMixPlan(shared, { audioSources, videoDuration: duration }); }
  catch (error) { throw fail('The exact source/output audio sample grid cannot fit this Film duration: ' + error.message); }
  return normalized;
}

export const directorMcpFilmAudioObservationSchema = z.strictObject({
  kind: z.enum(['direct-native-consumption', 'signal-measurement', 'asr', 'forced-alignment', 'audio-model-observation', 'av-model-observation']),
  sourceRevision: hash, range: z.strictObject({ start: time, end: time }).refine(value => value.end > value.start),
  cueIds: z.array(id).max(64).default([]),
  observer: z.strictObject({ tool: text(200).min(1), version: text(200).min(1), modelRevision: text(200).optional() }),
  coverage: z.enum(['complete', 'partial', 'unknown']),
  timing: z.strictObject({ unit: z.enum(['seconds', 'samples', 'frames', 'none']), accuracy: z.enum(['measured', 'model-estimated', 'unknown', 'unavailable']),
    errorSeconds: time.optional(), sampleRate: z.number().int().min(1).max(384000).optional() }),
  findings: text(8000).min(1), errors: z.array(text(1000)).max(32).default([]), uncertainty: z.array(text(1000)).max(32).default([]),
  measurementReference: directorMcpAudioMeasurementReferenceSchema.optional(),
}).describe('Observer record only. A client declaration or tool observation does not establish direct listening, acting, musical quality or AV pass. Optional artwork acceptance is a separate exact-version record and cannot supply any unverified required observation.');
