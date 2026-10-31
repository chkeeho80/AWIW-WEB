import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorH3SoundPromptGuidanceFor, assertDirectorH3SoundPrompt } from './director-h3-sound-prompt.mjs';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const text = max => z.string().max(max).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/);
const meaningful = max => text(max).refine(value => value.trim().length > 0);
const time = z.number().finite().min(0).max(3600);
const gain = z.number().finite().min(-60).max(12);
const roles = ['dialogue', 'music', 'sfx', 'ambience'];
const role = z.enum(roles);
const route = z.enum(['music-generation', 'music-repaint', 'voice-take', 'registered-audio', 'video-native-audio']);
const nativeRoles = z.array(role).max(4).refine(value => new Set(value).size === value.length)
  .meta({ uniqueItems: true });
const mixedNativeRoles = z.array(z.enum(['ambience', 'sfx'])).min(1).max(2)
  .refine(value => new Set(value).size === value.length).meta({ uniqueItems: true })
  .describe('Optional declared ambience/sfx roles retained together in one video-native-audio cue. Include its primary role; this does not split stems or verify audible content.');
const native = z.discriminatedUnion('enabled', [
  z.strictObject({ enabled: z.literal(false), roles: nativeRoles.length(0),
    direction: text(2000).regex(/^\s*$/).describe('Disabled native generation has an empty direction. Put retained-source audio notes in soundPlan.direction; original.muted separately controls existing video audio.') }),
  z.strictObject({ enabled: z.literal(true), roles: nativeRoles.min(1),
    direction: text(2000).regex(/\S/).describe('Enabled native generation needs a non-whitespace direction and at least one distinct requested role.') }),
]).describe('An explicit native generation decision, not a source-track mute or evidence of audible content.');
const elementKind = z.enum(['music', 'ambience', 'sfx', 'dialogue', 'narration', 'song']);
const voice = z.strictObject({ language: meaningful(100), text: meaningful(8000), castId: id.optional(),
  dialogueIndex: z.number().int().min(0).max(11).optional() });
const element = z.strictObject({ id, kind: elementKind, scope: z.enum(['whole-work', 'shots']),
  shotIds: z.array(id).max(96).default([]),
  binding: z.union([z.strictObject({ kind: z.literal('native') }), z.strictObject({ kind: z.literal('cue'), cueId: id.max(160) })]),
  required: z.boolean(), direction: meaningful(2000),
  connection: z.strictObject({ mode: z.enum(['continuous', 'segmented', 'single-event']), direction: meaningful(2000) }),
  voice: voice.optional(),
});

/** Authored intent only. Routes name existing owners; this never generates a
 * cue, separates stems, verifies a role or certifies what a person heard. */
const soundPlanFields = {
  direction: meaningful(4000),
  original: z.strictObject({ muted: z.boolean(), gainDb: gain }),
  shots: z.array(z.strictObject({ shotId: id, native })).min(1).max(96),
  cues: z.array(z.strictObject({ cueId: id.max(160), role, route, required: z.boolean(), mixedNativeRoles: mixedNativeRoles.optional(),
    sourceIn: time.default(0), timelineStart: time, duration: time.positive(), gainDb: gain, fadeIn: time, fadeOut: time,
    direction: meaningful(2000), shotId: id.optional(), dialogueIndex: z.number().int().min(0).max(11).optional(), castId: id.optional(),
  })).max(64),
  overlapIntent: meaningful(2000).optional(), transitions: meaningful(2000).optional(),
};
export const directorMcpSoundPlanSchema = z.discriminatedUnion('schemaVersion', [
  z.strictObject({ schemaVersion: z.literal(1), ...soundPlanFields,
    elements: z.never().optional().describe('Version 1 has no explicit elements field. Use version 2 to author sound elements.') }),
  z.strictObject({ schemaVersion: z.literal(2), ...soundPlanFields,
    elements: z.array(element).max(160).describe('Required in version 2. Declare the actual planned native or cue elements and bindings. An empty list is only appropriate when no sound elements are intended; it never removes authored sound or source audio.') }),
]).superRefine((value, context) => {
  if (new Set(value.shots.map(row => row.shotId)).size !== value.shots.length)
    context.addIssue({ code: 'custom', path: ['shots'], message: 'Use one native audio decision per shot.' });
  if (new Set(value.cues.map(row => row.cueId)).size !== value.cues.length)
    context.addIssue({ code: 'custom', path: ['cues'], message: 'Keep distinct planned cue identities.' });
  for (const [index, cue] of value.cues.entries()) if (cue.fadeIn + cue.fadeOut > cue.duration)
    context.addIssue({ code: 'custom', path: ['cues', index], message: 'Keep fades inside the planned cue duration.' });
  if (value.elements && new Set(value.elements.map(row => row.id)).size !== value.elements.length)
    context.addIssue({ code: 'custom', path: ['elements'], message: 'Keep distinct sound element identities.' });
});

const copy = value => structuredClone(value);
const fail = (code, field, reason) => Object.assign(Error('Check the saved sound plan and its exact generation or mix binding.'),
  { statusCode: 409, code, soundIssue: { field, reason } });
const invalid = (field, reason) => fail('director_sound_plan_invalid', field, reason);

/** Project schema errors to static fields/reasons only. Never reflect submitted
 * directions, unknown property names or arbitrary Zod/provider messages. */
export function directorSoundPlanSchemaIssue(input, issues) {
  const issue = issues?.find(value => value.path?.[0] === 'soundPlan');
  if (!issue) return undefined;
  const [, group, shotIndex, nativeKey, key] = issue.path;
  if (group === 'elements') return { field: 'elements', reason: input?.soundPlan?.schemaVersion === 2 && input.soundPlan.elements === undefined
    ? 'explicit-sound-elements-required' : input?.soundPlan?.schemaVersion === 1 && input.soundPlan.elements !== undefined
      ? 'elements-not-allowed-in-version-1' : 'sound-elements-invalid' };
  if (group === 'shots' && Number.isInteger(shotIndex) && shotIndex >= 0 && shotIndex < 96 && nativeKey === 'native') {
    const value = input?.soundPlan?.shots?.[shotIndex]?.native;
    const field = ['enabled', 'roles', 'direction'].includes(key) ? 'shots.native.' + key : 'shots.native';
    let reason = 'native-setting-invalid';
    if (key === 'direction' && typeof value?.enabled === 'boolean')
      reason = value.enabled ? 'enabled-native-direction-required' : 'disabled-native-direction-must-be-empty';
    if (key === 'roles') reason = value?.enabled === false ? 'disabled-native-roles-must-be-empty'
      : Array.isArray(value?.roles) && new Set(value.roles).size !== value.roles.length ? 'duplicate-native-roles'
        : 'enabled-native-roles-invalid';
    return { field, shotIndex, reason };
  }
  return { field: 'soundPlan', reason: 'schema' };
}
const existing = project => project.authoring?.soundPlan;
const soundRole = { ambience: 'ambience', effects: 'sfx', music: 'music' };
const elementRole = { music: 'music', ambience: 'ambience', sfx: 'sfx', dialogue: 'dialogue', narration: 'dialogue', song: 'music' };
const vocalKinds = new Set(['dialogue', 'narration', 'song']);
const near = (left, right) => typeof left === 'number' && typeof right === 'number' && Math.abs(left - right) <= 1e-9;
const cueRoles = cue => cue.mixedNativeRoles ?? [cue.role];

function validateElements(project, plan, ranges, duration) {
  for (const item of plan.elements) {
    const field = 'elements.' + item.id;
    if (new Set(item.shotIds).size !== item.shotIds.length || item.shotIds.some(shotId => !ranges.some(row => row.shot.id === shotId)))
      throw invalid(field, 'unknown-or-repeated-shot');
    if (item.scope === 'whole-work' ? item.shotIds.length > 0 : !item.shotIds.length)
      throw invalid(field, 'scope-shot-coverage-mismatch');
    if (vocalKinds.has(item.kind) !== Boolean(item.voice)) throw invalid(field, 'explicit-vocal-language-and-text-required');
    if (item.voice?.castId && !project.story?.characters?.some(row => row.id === item.voice.castId))
      throw invalid(field, 'unknown-voice-cast');
    const selected = item.scope === 'whole-work' ? ranges : ranges.filter(row => item.shotIds.includes(row.shot.id));
    const expected = elementRole[item.kind];
    if (item.binding.kind === 'native') {
      if (item.scope === 'whole-work') throw invalid(field, 'whole-work-track-requires-one-cue');
      if (selected.length > 1 && item.connection.mode === 'continuous')
        throw invalid(field, 'independent-native-tracks-are-not-one-continuous-source');
      if (item.required && plan.original.muted) throw invalid(field, 'required-native-track-not-retained');
      for (const { shot } of selected) {
        const decision = plan.shots.find(row => row.shotId === shot.id).native;
        if (!decision.enabled || !decision.roles.includes(expected)) throw invalid(field, 'native-role-binding-mismatch');
        if (['dialogue', 'narration'].includes(item.kind)) {
          const line = shot.dialogue?.[item.voice.dialogueIndex];
          if (!line || !item.voice.castId || line.characterId !== item.voice.castId || line.text !== item.voice.text)
            throw invalid(field, 'saved-voice-line-mismatch');
        }
      }
    } else {
      const cue = plan.cues.find(row => row.cueId === item.binding.cueId);
      if (!cue || !cueRoles(cue).includes(expected) || item.required && !cue.required) throw invalid(field, 'cue-role-or-required-binding-mismatch');
      if (item.scope === 'whole-work' && (!near(cue.timelineStart, 0) || !near(cue.duration, duration)
        || item.connection.mode !== 'continuous')) throw invalid(field, 'whole-work-cue-coverage-required');
      if (selected.some(row => cue.timelineStart >= row.end || cue.timelineStart + cue.duration <= row.start))
        throw invalid(field, 'cue-does-not-cover-declared-shots');
      if (item.scope === 'shots' && ranges.some(row => cue.timelineStart < row.end && cue.timelineStart + cue.duration > row.start
        && !item.shotIds.includes(row.shot.id))) throw invalid(field, 'cue-extends-outside-declared-shots');
      if (['dialogue', 'narration'].includes(item.kind)) {
        const line = project.plan.shots.find(row => row.id === cue.shotId)?.dialogue?.[cue.dialogueIndex];
        if (!line || !item.voice.castId || cue.castId !== item.voice.castId || line.characterId !== item.voice.castId
          || line.text !== item.voice.text || item.voice.dialogueIndex !== cue.dialogueIndex)
          throw invalid(field, 'saved-voice-line-mismatch');
      }
      if (item.kind === 'song' && cue.route === 'voice-take') throw invalid(field, 'speech-take-is-not-a-song-generation-route');
    }
  }
  for (const { shot } of ranges) for (const requestedRole of plan.shots.find(row => row.shotId === shot.id).native.roles)
    if (!plan.elements.some(item => item.binding.kind === 'native' && item.shotIds.includes(shot.id) && elementRole[item.kind] === requestedRole))
      throw invalid('shots.' + shot.id, 'native-role-without-planned-element');
  for (const cue of plan.cues) if (!plan.elements.some(item => item.binding.kind === 'cue' && item.binding.cueId === cue.cueId))
    throw invalid('cues.' + cue.cueId, 'cue-without-planned-element');
  for (const cue of plan.cues) for (const retainedRole of cue.mixedNativeRoles || [])
    if (!plan.elements.some(item => item.binding.kind === 'cue' && item.binding.cueId === cue.cueId && elementRole[item.kind] === retainedRole))
      throw invalid('cues.' + cue.cueId, 'mixed-native-role-without-planned-element');
}

export function validateDirectorSoundPlan(project, value, { requireElements = false } = {}) {
  const parsed = directorMcpSoundPlanSchema.safeParse(value);
  if (!parsed.success) throw Object.assign(invalid('soundPlan', 'schema'), {
    soundIssue: directorSoundPlanSchemaIssue({ soundPlan: value }, parsed.error.issues.map(issue => ({ ...issue, path: ['soundPlan', ...issue.path] }))),
  });
  const plan = parsed.data, shots = project.plan?.shots;
  if (requireElements && plan.schemaVersion !== 2) throw invalid('schemaVersion', 'explicit-sound-elements-required');
  if (!shots?.length) throw invalid('shots', 'saved-plan-required');
  if (plan.shots.length !== shots.length || plan.shots.some(row => !shots.some(shot => shot.id === row.shotId)))
    throw invalid('shots', 'exact-shot-coverage-required');
  let at = 0;
  const ranges = shots.map(shot => { const start = at; at += shot.duration; return { shot, start, end: at }; });
  if (!Number.isFinite(at) || at <= 0 || at > 3600) throw invalid('shots', 'duration');
  for (const cue of plan.cues) {
    if (cue.mixedNativeRoles && (cue.route !== 'video-native-audio' || !cue.mixedNativeRoles.includes(cue.role)))
      throw invalid('cues', 'mixed-native-role-binding-mismatch');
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
      const cueRoute = plan.cues.some(cue => cueRoles(cue).includes(expected) && cue.timelineStart < end && cue.timelineStart + cue.duration > start
        && (!cue.shotId || cue.shotId === shot.id));
      if (!nativeRoute && !cueRoute) throw invalid('shots', 'authored-sound-without-route');
    }
  }
  if (!plan.original.muted && plan.cues.length
    && (!plan.overlapIntent?.trim() || !plan.transitions?.trim())) throw invalid('overlapIntent', 'mixed-track-intent-required');
  if (plan.schemaVersion === 2) validateElements(project, plan, ranges, at);
  return copy(plan);
}

export function directorSoundPlanFingerprint(project) {
  return existing(project) === undefined ? null : digest(validateDirectorSoundPlan(project, existing(project)));
}

/** Planning readiness is not an audio observation, source binding or quality pass. */
export function directorSoundPlanPreparation(project, { requireElements = false } = {}) {
  const result = { schemaVersion: 1, scope: 'authored-sound-routing-not-content-verification', ready: false,
    requiredPlanVersion: requireElements ? 2 : null, elements: [],
    contentVerified: false, audioVerified: false, audiovisualVerified: false,
    mixedNativeTrack: 'Original mute/gain controls the whole mixed native track, not individual sound roles.',
    repairOptions: [
      { kind: 'change-native-request', toolName: 'awiw_app_director_plan_save',
        executionToolName: 'awiw_app_director_shot_generate', instruction: 'Compare the observed defect, change the relevant saved native direction or voice request, preserve good originals and judge the new exact result.' },
      { kind: 'replace-whole-native-track', toolName: 'awiw_app_director_edit_save',
        instruction: 'Explicitly plan replacement sources for every required audible role before muting a mixed original. Muting alone does not satisfy a sound request; role separation is not available through this control.' },
      { kind: 'replace-or-remix-cue', toolName: 'awiw_app_director_edit_save',
        instruction: 'Use an existing Music generation/Repaint, Voice take or registered source, pin its actual source revision and update only the intended cue range/gain/fades together with the saved sound plan.' },
      { kind: 'observation-unavailable', instruction: 'Report the unsupported content judgment and its production impact. Signal metrics, ASR text or delegated acceptance cannot establish audible content or suitability.' },
    ],
    next: { toolName: 'awiw_app_director_plan_save', arguments: { projectId: project.id, expectedRevision: project.revision },
      stillRequired: ['soundPlan'], instruction: 'Declare the actual sound elements, scopes, voice language/text and existing native or cue routes before new production.' },
  };
  if (existing(project) === undefined) return { ...result, reason: 'sound-plan-missing' };
  try {
    const plan = validateDirectorSoundPlan(project, existing(project), { requireElements });
    return { ...result, ready: true, reason: plan.schemaVersion === 2 ? 'explicit-element-routes-planned' : 'legacy-plan-retained',
      planVersion: plan.schemaVersion, soundPlanFingerprint: digest(plan), next: null,
      elements: (plan.elements || []).map(item => ({ ...copy(item), audioRole: elementRole[item.kind],
        generationOwner: item.binding.kind === 'native' ? 'existing-video-composer' : plan.cues.find(cue => cue.cueId === item.binding.cueId).route,
        sourceBinding: item.binding.kind === 'native' ? 'native-operation-result-required' : 'exact-registered-audio-source-required',
        voiceAuthority: item.voice ? 'authored-language-and-content-not-transcription-or-listening' : null })),
    };
  } catch (error) {
    return { ...result, reason: error.soundIssue?.reason || 'sound-plan-invalid',
      issue: { code: error.code || 'director_sound_plan_invalid', field: error.soundIssue?.field || 'soundPlan',
        reason: error.soundIssue?.reason || 'schema' } };
  }
}

export function directorH3SoundPromptGuidance(project, shotId, recipe, executionInput = {}) {
  if (existing(project) === undefined) return { applicable: false };
  const soundPlan = validateDirectorSoundPlan(project, existing(project));
  const shot = project.plan.shots.find(row => row.id === shotId), selected = soundPlan.shots.find(row => row.shotId === shotId);
  if (!shot || !selected) throw invalid('shotId', 'unknown-shot');
  const intentElements = (soundPlan.elements || []).filter(item => item.binding.kind === 'native' && item.shotIds.includes(shotId));
  const voiceRequests = intentElements.filter(item => item.voice).map(item => ({ elementId: item.id, kind: item.kind,
    ...copy(item.voice), authority: 'authored-language-and-content-not-verified-speech' }));
  return directorH3SoundPromptGuidanceFor({ project, shot, recipe, input: executionInput, native: selected.native,
    intentElements, voiceRequests, soundPlanFingerprint: digest(soundPlan) });
}

/** The saved plan owns the audio switch and roles. H3 receives a complete
 * model-ready authored prompt, never concatenated planning metadata. Other
 * recipes retain their existing explicit native-direction behavior. */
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
  const intentElements = (soundPlan.elements || []).filter(item => item.binding.kind === 'native' && item.shotIds.includes(shotId));
  const voiceRequests = intentElements.filter(item => item.voice).map(item => ({ elementId: item.id, kind: item.kind,
    ...copy(item.voice), authority: 'authored-language-and-content-not-verified-speech' }));
  const h3PromptGuidance = directorH3SoundPromptGuidanceFor({ project, shot, recipe, input: executionInput, native,
    intentElements, voiceRequests, soundPlanFingerprint: digest(soundPlan) });
  if (h3PromptGuidance.applicable) assertDirectorH3SoundPrompt(authoredPrompt, h3PromptGuidance, { project, shot, voiceRequests });
  else if (native.enabled) {
    const vocalRequested = voiceRequests.length > 0 || native.roles.includes('dialogue');
    const details = ['Generate only the assigned native sound roles for this scene.',
      ...(!vocalRequested ? ['Keep the assigned sounds free of spoken or sung words.'] : []),
      ...(native.roles.includes('music') && !voiceRequests.some(item => item.kind === 'song') ? ['Any music assigned to this scene is instrumental.'] : []),
      native.direction];
    for (const [field, expected] of Object.entries(soundRole)) if (native.roles.includes(expected) && shot.sound?.[field]?.trim())
      details.push(`${expected}: ${shot.sound[field]}`);
    for (const item of intentElements) details.push(`${item.kind}: ${item.direction}`);
    if (soundPlan.schemaVersion === 2) for (const request of voiceRequests) {
      const line = shot.dialogue?.[request.dialogueIndex];
      details.push(`${request.kind === 'song' ? 'Sung' : 'Spoken'} words (${request.language}${request.castId ? ', ' + request.castId : ''}${line?.delivery ? ', ' + line.delivery : ''}): ${request.text}`);
    }
    else if (native.roles.includes('dialogue')) for (const line of shot.dialogue || [])
      details.push(`Dialogue (${line.characterId}${line.delivery ? ', ' + line.delivery : ''}): ${line.text}`);
    prompt = authoredPrompt + '\n\n[Director native audio direction]\nRequested native roles: ' + native.roles.join(', ') + '.\n'
      + details.join('\n') + '\n[/Director native audio direction]';
  }
  return { authoredPrompt, prompt, enabled: native.enabled, soundPlanFingerprint: digest(soundPlan),
    nativeRoles: copy(native.roles), direction: native.direction, intentElements: copy(intentElements), voiceRequests,
    ...(h3PromptGuidance.applicable ? { promptGuidance: h3PromptGuidance } : {}),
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

function editedSoundTimeline(project) {
  const placements = project.authoring?.film?.placements;
  if (placements === undefined) return null;
  if (!Array.isArray(placements)) throw fail('director_sound_plan_conflict', 'audioMix', 'output-duration-mismatch');
  const planned = new Set(project.plan.shots.map(shot => shot.id)), seen = new Set();
  let duration = 0;
  for (const placement of placements) {
    if (!placement || !planned.has(placement.shotId) || !Number.isFinite(placement.sourceIn)
      || !Number.isFinite(placement.sourceOut) || placement.sourceIn < 0 || placement.sourceOut <= placement.sourceIn)
      throw fail('director_sound_plan_conflict', 'audioMix', 'output-duration-mismatch');
    duration += placement.sourceOut - placement.sourceIn;
    seen.add(placement.shotId);
  }
  if (!Number.isFinite(duration)) throw fail('director_sound_plan_conflict', 'audioMix', 'output-duration-mismatch');
  return { duration, complete: placements.length > 0 && [...planned].every(shotId => seen.has(shotId)) };
}

/** A working edit may bind sources cumulatively. Final render needs every
 * required planned cue, while neither path tolerates a conflicting bound mix. */
export function assertDirectorSoundMix(project, audioMix, { final = false, duration, requireBoundOriginal = false } = {}) {
  if (existing(project) === undefined) return { applicable: false, ready: true, missingRequiredCueIds: [] };
  const plan = validateDirectorSoundPlan(project, existing(project));
  const plannedDuration = project.plan.shots.reduce((total, shot) => total + shot.duration, 0);
  // Nominal generation lengths are not selected edit lengths. Only the owner's
  // explicit, complete placement timeline can replace that nominal duration.
  // Partial edits remain previews; this does not validate source bytes or art.
  const edited = editedSoundTimeline(project), expectedDuration = edited?.complete ? edited.duration : plannedDuration;
  const durationBasis = edited?.complete ? 'complete-edit-placements' : 'nominal-shot-plan';
  const coverageAllowsFinal = edited === null || edited.complete;
  const usedDuration = duration === undefined ? expectedDuration : duration;
  if (!Number.isFinite(usedDuration) || usedDuration <= 0 || usedDuration > expectedDuration + 1e-9
    || final && (!coverageAllowsFinal || !near(usedDuration, expectedDuration)))
    throw fail('director_sound_plan_conflict', 'audioMix', 'output-duration-mismatch');
  const completeOutput = coverageAllowsFinal && near(usedDuration, expectedDuration);
  if (!audioMix) {
    if (final || requireBoundOriginal) throw fail('director_sound_plan_incomplete', 'audioMix', 'planned-mix-not-bound');
    return { applicable: true, ready: false, missingRequiredCueIds: plan.cues.filter(row => row.required).map(row => row.cueId),
      originalControlPending: true, plannedDuration, expectedDuration, durationBasis, usedDuration,
      cumulativePreview: !final && usedDuration < expectedDuration,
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
    if (digest(cue.mixedNativeRoles ?? null) !== digest(planned.mixedNativeRoles ?? null)
      || cue.mixedNativeRoles && (cue.provenance?.kind !== 'video-native-audio' || cue.source?.kind !== 'video-audio'))
      throw fail('director_sound_plan_conflict', 'cues', 'mixed-native-roles-mismatch');
    const visibleDuration = Math.min(planned.duration, Math.max(0, usedDuration - planned.timelineStart));
    const clipped = visibleDuration < planned.duration - 1e-9, prefix = !final && !completeOutput && clipped;
    if (visibleDuration <= 0 || completeOutput && clipped
      || ['sourceIn', 'timelineStart', 'gainDb', 'fadeIn'].some(key => !near(cue[key], planned[key]))
      || !near(cue.fadeOut, prefix ? 0 : planned.fadeOut) || !near(cue.sourceOut - cue.sourceIn, visibleDuration))
      throw fail('director_sound_plan_conflict', 'cues', 'timing-or-mix-mismatch');
    if (['shotId', 'castId', 'dialogueIndex'].some(key => planned[key] !== undefined && cue[key] !== planned[key]))
      throw fail('director_sound_plan_conflict', 'cues', 'dialogue-or-shot-mismatch');
  }
  const missing = plan.cues.filter(cue => cue.required && !actual.some(row => row.cueId === cue.cueId)).map(cue => cue.cueId);
  if (final && missing.length) throw fail('director_sound_plan_incomplete', 'cues', 'required-cue-not-bound');
  return { applicable: true, ready: !missing.length, missingRequiredCueIds: missing, soundPlanFingerprint: digest(plan),
    plannedDuration, expectedDuration, durationBasis, usedDuration,
    cumulativePreview: !final && usedDuration < expectedDuration,
    finalReady: coverageAllowsFinal && !missing.length && near(usedDuration, expectedDuration),
    plannedElementIds: (plan.elements || []).map(item => item.id), contentVerified: false,
    originalControlScope: 'whole-original-mixed-track-not-individual-native-roles', semanticReview: 'not-evaluated' };
}
