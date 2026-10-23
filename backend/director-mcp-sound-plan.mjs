import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const text = max => z.string().max(max).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/);
const meaningful = max => text(max).refine(value => value.trim().length > 0);
const time = z.number().finite().min(0).max(3600);
const gain = z.number().finite().min(-60).max(12);
const roles = ['dialogue', 'music', 'sfx', 'ambience'];
const role = z.enum(roles);
const route = z.enum(['music-generation', 'music-repaint', 'voice-take', 'registered-audio', 'video-native-audio']);
const native = z.strictObject({ enabled: z.boolean(), roles: z.array(role).max(4), direction: text(2000) })
  .refine(value => new Set(value.roles).size === value.roles.length
    && (value.enabled ? value.roles.length > 0 && value.direction.trim().length > 0 : !value.roles.length && !value.direction.trim()));

/** Authored intent only. Routes name existing owners; this never generates a
 * cue, separates stems, verifies a role or certifies what a person heard. */
export const directorMcpSoundPlanSchema = z.strictObject({
  schemaVersion: z.literal(1), direction: meaningful(4000),
  original: z.strictObject({ muted: z.boolean(), gainDb: gain }),
  shots: z.array(z.strictObject({ shotId: id, native })).min(1).max(96),
  cues: z.array(z.strictObject({ cueId: id.max(160), role, route, required: z.boolean(),
    sourceIn: time.default(0), timelineStart: time, duration: time.positive(), gainDb: gain, fadeIn: time, fadeOut: time,
    direction: meaningful(2000), shotId: id.optional(), dialogueIndex: z.number().int().min(0).max(11).optional(), castId: id.optional(),
  })).max(64),
  overlapIntent: meaningful(2000).optional(), transitions: meaningful(2000).optional(),
}).superRefine((value, context) => {
  if (new Set(value.shots.map(row => row.shotId)).size !== value.shots.length)
    context.addIssue({ code: 'custom', path: ['shots'], message: 'Use one native audio decision per shot.' });
  if (new Set(value.cues.map(row => row.cueId)).size !== value.cues.length)
    context.addIssue({ code: 'custom', path: ['cues'], message: 'Keep distinct planned cue identities.' });
  for (const [index, cue] of value.cues.entries()) if (cue.fadeIn + cue.fadeOut > cue.duration)
    context.addIssue({ code: 'custom', path: ['cues', index], message: 'Keep fades inside the planned cue duration.' });
});

const copy = value => structuredClone(value);
const fail = (code, field, reason) => Object.assign(Error('Check the saved sound plan and its exact generation or mix binding.'),
  { statusCode: 409, code, soundIssue: { field, reason } });
const invalid = (field, reason) => fail('director_sound_plan_invalid', field, reason);
const existing = project => project.authoring?.soundPlan;
const soundRole = { ambience: 'ambience', effects: 'sfx', music: 'music' };
const near = (left, right) => typeof left === 'number' && typeof right === 'number' && Math.abs(left - right) <= 1e-9;

export function validateDirectorSoundPlan(project, value) {
  const parsed = directorMcpSoundPlanSchema.safeParse(value);
  if (!parsed.success) throw invalid('soundPlan', 'schema');
  const plan = parsed.data, shots = project.plan?.shots;
  if (!shots?.length) throw invalid('shots', 'saved-plan-required');
  if (plan.shots.length !== shots.length || plan.shots.some(row => !shots.some(shot => shot.id === row.shotId)))
    throw invalid('shots', 'exact-shot-coverage-required');
  let at = 0;
  const ranges = shots.map(shot => { const start = at; at += shot.duration; return { shot, start, end: at }; });
  if (!Number.isFinite(at) || at <= 0 || at > 3600) throw invalid('shots', 'duration');
  for (const cue of plan.cues) {
    if (cue.timelineStart + cue.duration > at + 1e-9 || cue.sourceIn + cue.duration > 3600)
      throw invalid('cues', 'range-exceeds-plan');
    const shot = cue.shotId ? shots.find(row => row.id === cue.shotId) : null;
    if (cue.shotId && !shot) throw invalid('cues', 'unknown-shot');
    if (cue.castId && !project.story?.characters?.some(row => row.id === cue.castId)) throw invalid('cues', 'unknown-cast');
    if (cue.role === 'dialogue' || cue.dialogueIndex !== undefined) {
      const line = shot?.dialogue?.[cue.dialogueIndex];
      if (!line || !cue.castId || line.characterId !== cue.castId) throw invalid('cues', 'saved-dialogue-binding-required');
    }
  }
  for (const { shot, start, end } of ranges) {
    const decision = plan.shots.find(row => row.shotId === shot.id).native;
    if (decision.roles.includes('dialogue') && !shot.dialogue?.length) throw invalid('shots', 'saved-native-dialogue-required');
    const intended = Object.entries(shot.sound || {}).filter(([, value]) => typeof value === 'string' && value.trim()).map(([key]) => soundRole[key]).filter(Boolean);
    if (shot.dialogue?.length) intended.push('dialogue');
    for (const expected of new Set(intended)) {
      const nativeRoute = !plan.original.muted && decision.enabled && decision.roles.includes(expected);
      const cueRoute = plan.cues.some(cue => cue.role === expected && cue.timelineStart < end && cue.timelineStart + cue.duration > start
        && (!cue.shotId || cue.shotId === shot.id));
      if (!nativeRoute && !cueRoute) throw invalid('shots', 'authored-sound-without-route');
    }
  }
  if (!plan.original.muted && plan.cues.length
    && (!plan.overlapIntent?.trim() || !plan.transitions?.trim())) throw invalid('overlapIntent', 'mixed-track-intent-required');
  return copy(plan);
}

export function directorSoundPlanFingerprint(project) {
  return existing(project) === undefined ? null : digest(validateDirectorSoundPlan(project, existing(project)));
}

/** The saved sound plan chooses the native audio switch and only its native
 * directions enter the native prompt. Other cue directions stay on their own
 * owner route. Text is preserved, never translated or guessed. */
export function prepareDirectorSoundGeneration(project, shotId, executionInput, recipe) {
  const authoredPrompt = executionInput?.prompt;
  if (existing(project) === undefined) return { authoredPrompt, prompt: authoredPrompt, enabled: undefined, soundPlanFingerprint: null };
  const soundPlan = validateDirectorSoundPlan(project, existing(project));
  const shot = project.plan.shots.find(row => row.id === shotId), selected = soundPlan.shots.find(row => row.shotId === shotId);
  if (!shot || !selected) throw invalid('shotId', 'unknown-shot');
  const native = selected.native;
  for (const settings of [project.videoSettings, executionInput?.settings]) if (settings?.generateAudio !== undefined && settings.generateAudio !== native.enabled)
    throw fail('director_sound_plan_conflict', 'generateAudio', 'explicit-setting-conflicts-with-native-route');
  const audioAvailable = typeof recipe === 'boolean' ? recipe : recipe?.audioSupport?.available === true;
  if (native.enabled && !audioAvailable) throw fail('director_sound_plan_native_unavailable', 'generateAudio', 'native-audio-unavailable');
  let prompt = authoredPrompt;
  if (native.enabled) {
    const details = [native.direction];
    for (const [field, expected] of Object.entries(soundRole)) if (native.roles.includes(expected) && shot.sound?.[field]?.trim())
      details.push(`${expected}: ${shot.sound[field]}`);
    if (native.roles.includes('dialogue')) for (const line of shot.dialogue || [])
      details.push(`Dialogue (${line.characterId}${line.delivery ? ', ' + line.delivery : ''}): ${line.text}`);
    const excluded = roles.filter(value => !native.roles.includes(value));
    prompt = authoredPrompt + '\n\n[Director native audio direction]\nRequested native roles: ' + native.roles.join(', ') + '.\n'
      + details.join('\n') + (excluded.length ? '\nDo not add these roles to the native track: ' + excluded.join(', ') + '.' : '')
      + '\n[/Director native audio direction]';
  }
  return { authoredPrompt, prompt, enabled: native.enabled, soundPlanFingerprint: digest(soundPlan),
    nativeRoles: copy(native.roles), direction: native.direction,
    roleAuthority: 'authored-native-role-request-not-measured-stems-or-proven-content' };
}
export const assertDirectorSoundGeneration = prepareDirectorSoundGeneration;
export const compileDirectorSoundPrompt = (project, shot, inputPrompt) => {
  if (existing(project) === undefined) return inputPrompt;
  // This text-only helper does not declare real recipe support. The generation
  // entry point must call prepareDirectorSoundGeneration with its live recipe.
  return prepareDirectorSoundGeneration(project, typeof shot === 'string' ? shot : shot.id,
    { prompt: inputPrompt }, true).prompt;
};

/** A working edit may bind sources cumulatively. Final render needs every
 * required planned cue, while neither path tolerates a conflicting bound mix. */
export function assertDirectorSoundMix(project, audioMix, { final = false, duration, requireBoundOriginal = false } = {}) {
  if (existing(project) === undefined) return { applicable: false, ready: true, missingRequiredCueIds: [] };
  const plan = validateDirectorSoundPlan(project, existing(project));
  const plannedDuration = project.plan.shots.reduce((total, shot) => total + shot.duration, 0);
  const usedDuration = duration === undefined ? plannedDuration : duration;
  if (!Number.isFinite(usedDuration) || usedDuration <= 0 || usedDuration > plannedDuration + 1e-9
    || final && !near(usedDuration, plannedDuration)) throw fail('director_sound_plan_conflict', 'audioMix', 'output-duration-mismatch');
  if (!audioMix) {
    if (final || requireBoundOriginal) throw fail('director_sound_plan_incomplete', 'audioMix', 'planned-mix-not-bound');
    return { applicable: true, ready: false, missingRequiredCueIds: plan.cues.filter(row => row.required).map(row => row.cueId),
      originalControlPending: true, plannedDuration, usedDuration, cumulativePreview: !final && usedDuration < plannedDuration,
      finalReady: false, soundPlanFingerprint: digest(plan) };
  }
  if (audioMix.original?.muted !== plan.original.muted || !near(audioMix.original?.gainDb, plan.original.gainDb))
    throw fail('director_sound_plan_conflict', 'original', 'whole-track-control-mismatch');
  const actual = audioMix.cues;
  if (!Array.isArray(actual) || new Set(actual.map(cue => cue?.cueId)).size !== actual.length)
    throw fail('director_sound_plan_conflict', 'cues', 'cue-identities-invalid');
  for (const cue of actual) {
    const planned = plan.cues.find(row => row.cueId === cue.cueId);
    if (!planned) throw fail('director_sound_plan_conflict', 'cues', 'unplanned-cue');
    if (cue.role !== planned.role || cue.provenance?.kind !== planned.route)
      throw fail('director_sound_plan_conflict', 'cues', 'role-or-route-mismatch');
    const visibleDuration = Math.min(planned.duration, Math.max(0, usedDuration - planned.timelineStart));
    const prefix = !final && visibleDuration < planned.duration - 1e-9;
    if (visibleDuration <= 0 || ['sourceIn', 'timelineStart', 'gainDb', 'fadeIn'].some(key => !near(cue[key], planned[key]))
      || !near(cue.fadeOut, prefix ? 0 : planned.fadeOut) || !near(cue.sourceOut - cue.sourceIn, visibleDuration))
      throw fail('director_sound_plan_conflict', 'cues', 'timing-or-mix-mismatch');
    if (['shotId', 'castId', 'dialogueIndex'].some(key => planned[key] !== undefined && cue[key] !== planned[key]))
      throw fail('director_sound_plan_conflict', 'cues', 'dialogue-or-shot-mismatch');
  }
  const missing = plan.cues.filter(cue => cue.required && !actual.some(row => row.cueId === cue.cueId)).map(cue => cue.cueId);
  if (final && missing.length) throw fail('director_sound_plan_incomplete', 'cues', 'required-cue-not-bound');
  return { applicable: true, ready: !missing.length, missingRequiredCueIds: missing, soundPlanFingerprint: digest(plan),
    plannedDuration, usedDuration, cumulativePreview: !final && usedDuration < plannedDuration,
    finalReady: !missing.length && near(usedDuration, plannedDuration),
    originalControlScope: 'whole-original-mixed-track-not-individual-native-roles', semanticReview: 'not-evaluated' };
}
