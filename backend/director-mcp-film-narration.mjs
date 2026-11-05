import * as z from 'zod/v4';
import { directorMcpFilmAudioCueSchema } from './director-mcp-film-audio.mjs';
import { normalizeDirectorStoryDraft, directorStoryFingerprint } from './director-story.mjs';
import { normalizeDirectorPlan, normalizeDirectorShotStructure } from './director-plan.mjs';
import { directorFilmEdit } from './director-mcp-film-policy.mjs';
import { directorRequestTrace } from './director-mcp-requirements.mjs';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const text = max => z.string().max(max).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/).refine(value => value.trim().length > 0);
const index = z.number().int().min(0).max(11);
export const directorMcpFilmNarrationSchema = z.strictObject({
  requestId: z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/),
  expectedRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER), reason: text(4000),
  narrator: z.strictObject({ castId: id, definition: z.strictObject({ name: text(180), appearance: text(1800),
    imagePrompt: text(2000).optional(), referenceIds: z.array(id).max(9).optional() }).optional() }),
  dialogue: z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('existing'), shotId: id, dialogueIndex: index }),
    z.strictObject({ mode: z.literal('append'), shotId: id, text: text(800), delivery: z.literal('V.O.') }),
  ]),
  cue: directorMcpFilmAudioCueSchema.safeExtend({ role: z.literal('dialogue') }),
}).describe('Bind explicitly authored or saved V.O. dialogue to one exact registered voice cue using existing owners atomically. No invented words/cast, visible cast addition, ambience fallback, listening/review/approval or host-safety attestation.');

export function narrationInputError(field, reason, statusCode = 409) {
  return Object.assign(Error('Check the explicit narration binding field: ' + field), {
    statusCode, code: 'director_film_narration_invalid', narrationIssue: { field, reason },
  });
}
export function parseDirectorFilmNarration(body) {
  const result = directorMcpFilmNarrationSchema.safeParse(body);
  if (!result.success) {
    const path = result.error.issues[0]?.path || [];
    // Return schema field names only, never supplied values or untrusted key names.
    const known = ['requestId', 'expectedRevision', 'reason', 'narrator', 'dialogue', 'cue'];
    const nested = ['castId', 'definition', 'name', 'appearance', 'imagePrompt', 'referenceIds', 'mode', 'shotId', 'dialogueIndex', 'text', 'delivery',
      'cueId', 'role', 'source', 'kind', 'assetId', 'sourceRevision', 'sourceIn', 'sourceOut', 'timelineStart', 'gainDb', 'fadeIn', 'fadeOut', 'provenance', 'requirementIds'];
    const field = known.includes(path[0]) ? path.filter(item => typeof item === 'string' && (known.includes(item) || nested.includes(item))).join('.') : 'input';
    throw narrationInputError(field, 'schema', 400);
  }
  return result.data;
}

/** Pure authored staging; no writes, probes, splitting, synthesis or perception. */
export function prepareDirectorFilmNarration(before, input) {
  const value = structuredClone(before), edit = directorFilmEdit(value);
  const refuse = (field, reason) => { throw narrationInputError(field, reason); };
  if (!value.story || !value.plan?.shots?.length) refuse('plan', 'saved-story-plan-required');
  if (value.execution || value.production || value.ai) refuse('plan', 'other-production-owner');
  if (value.authoring.planStale || value.plan.storyId !== value.story.id || value.plan.storyFingerprint !== directorStoryFingerprint(value.story)) refuse('plan', 'stale-plan');
  if (value.authoring.planRequestTrace?.fingerprint !== directorRequestTrace(value).fingerprint) refuse('plan', 'stale-request-trace');
  if (!edit.placements.length) refuse('placements', 'saved-edit-required');
  const shot = value.plan.shots.find(item => item.id === input.dialogue.shotId);
  if (!shot) refuse('dialogue.shotId', 'unknown-shot');
  let narrator = value.story.characters?.find(item => item.id === input.narrator.castId);
  if (narrator && input.narrator.definition) refuse('narrator.definition', 'existing-cast-definition-conflict');
  if (!narrator && !input.narrator.definition) refuse('narrator.definition', 'explicit-new-narrator-required');
  if (!narrator) {
    narrator = { id: input.narrator.castId, ...structuredClone(input.narrator.definition) };
    value.story = normalizeDirectorStoryDraft({ ...value.story, characters: [...(value.story.characters || []), narrator] }, value,
      { previous: value.story, output: false, externalEditorial: true, mode: value.story.mode });
  }
  let dialogueIndex = input.dialogue.dialogueIndex;
  if (input.dialogue.mode === 'append') {
    if (shot.dialogue.some(line => line.characterId === narrator.id && line.text === input.dialogue.text && /^V\.?O\.?$/i.test(line.delivery?.trim() || '')))
      refuse('dialogue', 'duplicate-dialogue-use-existing');
    if (shot.dialogue.length >= 12) refuse('dialogue', 'dialogue-limit');
    dialogueIndex = shot.dialogue.length;
    shot.dialogue.push({ characterId: narrator.id, text: input.dialogue.text, delivery: input.dialogue.delivery });
  }
  const line = shot.dialogue[dialogueIndex];
  if (!line?.text?.trim()) refuse('dialogue.dialogueIndex', 'missing-saved-dialogue');
  if (line.characterId !== narrator.id) refuse('narrator.castId', 'speaking-cast-mismatch');
  if (!/^V\.?O\.?$/i.test(line.delivery?.trim() || '')) refuse('dialogue', 'not-offscreen-voice');
  for (const item of value.plan.shots) normalizeDirectorShotStructure(item, value.story, false);
  value.plan = normalizeDirectorPlan({ ...value.plan, storyId: value.story.id, storyFingerprint: directorStoryFingerprint(value.story) },
    value.references, value.materials, value, { externalEditorial: true });
  const normalizedLine = value.plan.shots.find(item => item.id === shot.id).dialogue[dialogueIndex];
  if (!normalizedLine || normalizedLine.characterId !== narrator.id || normalizedLine.text !== line.text.trim()
    || !/^V\.?O\.?$/i.test(normalizedLine.delivery?.trim() || '')) refuse('dialogue', 'normalized-dialogue-mismatch');
  const utteranceId = normalizedLine.id || 'utterance_' + digest({ shotId: shot.id, dialogueIndex, utterance: normalizedLine }).slice(0, 32);
  const expected = { shotId: shot.id, castId: narrator.id, dialogueIndex, utteranceId };
  for (const [field, selected] of Object.entries(expected)) if (input.cue[field] !== undefined && input.cue[field] !== selected) refuse('cue.' + field, 'binding-mismatch');
  const cue = { ...structuredClone(input.cue), ...expected };
  if (cue.timelineStart + cue.sourceOut - cue.sourceIn > edit.placements.reduce((sum, item) => sum + item.sourceOut - item.sourceIn, 0) + 1e-6)
    refuse('cue.timelineStart', 'timeline-range-exceeded');
  const oldCues = edit.audioMix?.cues || [];
  if (oldCues.some(item => item.cueId === cue.cueId)) refuse('cue.cueId', 'duplicate-cue');
  if (oldCues.some(item => item.role === 'dialogue' && item.shotId === shot.id && item.dialogueIndex === dialogueIndex))
    refuse('cue', 'dialogue-already-bound-use-edit');
  value.authoring.planStale = false;
  value.authoring.planRequestTrace = { requestId: input.requestId, fingerprint: directorRequestTrace(value).fingerprint };
  return { project: value, input: { requestId: input.requestId, expectedRevision: input.expectedRevision, reason: input.reason,
    placements: edit.placements.map(({ id, shotId, operationId, sourceRevision, sourceIn, sourceOut, colorTransform }) => ({ id, shotId, operationId, sourceRevision, sourceIn, sourceOut,
      ...(colorTransform ? { colorTransform: structuredClone(colorTransform) } : {}) })),
    audioMix: { schemaVersion: 1, original: structuredClone(edit.audioMix?.original || { muted: false, gainDb: 0 }), cues: [...oldCues, cue] } },
  binding: { castId: narrator.id, narratorCreated: !before.story.characters.some(item => item.id === narrator.id), shotId: shot.id, dialogueIndex,
    utteranceId, text: normalizedLine.text, delivery: normalizedLine.delivery, cueId: cue.cueId, source: cue.source, sourceRevision: cue.sourceRevision,
    sourceRange: { start: cue.sourceIn, end: cue.sourceOut }, timelineRange: { start: cue.timelineStart, end: cue.timelineStart + cue.sourceOut - cue.sourceIn },
    attribution: 'explicit-client-authored-relationship-not-verified-spoken-content', spokenTextVerified: false, reviewed: false, approved: false,
    sourceInspection: 'registered-source-bytes-and-stream-only', creativeProvenanceVerified: false,
    warning: 'This source is not independently confirmed as spoken narration. Saved production text is a comparison/linking reference, not proof of actual words, hearing or performance.',
    next: 'Inspect the current Film and exact changed basis; render and complete required checks before presenting a review copy for separate user acceptance.' } };
}
