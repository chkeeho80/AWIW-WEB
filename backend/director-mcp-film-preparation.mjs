import { directorRequestTrace } from './director-mcp-requirements.mjs';
import { directorFilmEdit, directorFilmRenderFingerprint } from './director-mcp-film-policy.mjs';
import { directorMcpFilmAudioCueSchema } from './director-mcp-film-audio.mjs';

const diagnosticLimit = 8, cueLimit = 4;

/** This check concerns stream structure, not silence/audibility or prose intent.
 * Every schema-valid cue with a nonempty in-bounds interval contributes an audio
 * stream. 0 dB is unity gain; even the allowed -60 dB minimum is not a mute. */
function audioContradictions(project, edit, fullRead) {
  const duration = edit.placements.reduce((sum, item) => sum + item.sourceOut - item.sourceIn, 0);
  const cues = (edit.audioMix?.cues || []).flatMap((value, index) => {
    const parsed = directorMcpFilmAudioCueSchema.safeParse(value);
    if (!parsed.success || !Number.isFinite(duration) || duration <= 0) return [];
    const cue = parsed.data, end = cue.timelineStart + cue.sourceOut - cue.sourceIn;
    // Invalid/out-of-bounds mixes retain the existing strict audio admission
    // gate. Do not reinterpret them as playable or silently shorten their range.
    if (cue.timelineStart >= duration || end > duration) return [];
    return [{ cueId: cue.cueId, path: `authoring.film.audioMix.cues[${index}]`, role: cue.role,
      source: cue.source, sourceRevision: cue.sourceRevision, sourceRange: { start: cue.sourceIn, end: cue.sourceOut },
      timelineRange: { start: cue.timelineStart, end }, gainDb: cue.gainDb }];
  });
  const items = []; let total = 0;
  if (cues.length) for (const [index, requirement] of (project.authoring?.requirements || []).entries()) {
    if (requirement.kind !== 'required') continue;
    for (const [checkIndex, check] of (requirement.evidence?.executionChecks || []).entries()) {
      if (check.kind !== 'audio-stream-absence') continue;
      total++;
      if (items.length >= diagnosticLimit) continue;
      const path = `authoring.requirements[${index}]`;
      items.push({ code: 'final-audio-absence-conflicts-with-cue', requirementId: requirement.id,
        requirementPath: path, executionCheckPath: `${path}.evidence.executionChecks[${checkIndex}]`,
        expected: 'The final rendered file has no audio stream.', originalAudioMuted: edit.audioMix.original?.muted === true,
        conflictingCues: { total: cues.length, returned: Math.min(cues.length, cueLimit), items: cues.slice(0, cueLimit),
          truncated: cues.length > cueLimit, fullRead },
        next: { toolName: 'awiw_app_director_requirements_save', arguments: { projectId: project.id },
          instruction: 'Reconcile this exact structured condition with the retained user request before rendering. Change it only to an explicitly agreed condition; then update the request mapping and plan.' },
        alternative: { toolName: 'awiw_app_director_edit_save', arguments: { projectId: project.id },
          instruction: 'Only if the retained requirement really forbids final audio, explicitly revise the conflicting cue mix to that agreed requirement. Do not delete conditions or cues automatically.' } });
    }
  }
  return { scope: 'structured-final-audio-stream-absence-versus-selected-cues-not-natural-language-understanding',
    total, returned: items.length, items, truncated: total > items.length, fullRead,
    cueRule: 'Schema-valid nonempty source range entirely inside the nominal edit; every allowed finite gain (-60 through +12 dB), including 0 dB, retains an audio stream. Cue content is not assumed audible or silent.',
    originalMuteScope: 'audioMix.original.muted controls only original video audio, never separately added cues.',
    mediaValidation: 'No audio bytes, source revision, actual stream, sample/frame fit or creative quality is verified by this structured preflight.' };
}

/** Read-only authoring preflight. The existing media owner still checks bytes,
 * audio, frame/sample grids and output options at actual render admission. */
export function directorFilmRenderPreparation(project) {
  const edit = directorFilmEdit(project), trace = directorRequestTrace(project), missing = [];
  const ref = toolName => ({ toolName, arguments: { projectId: project.id } });
  const add = (code, message, toolName) => missing.push({ code, message, ...ref(toolName) });
  if (!project.environmentId) add('environment-unbound', 'Bind the existing source environment before source inspection or rendering.', 'awiw_app_director_execution_settings_save');
  if (!project.story || !project.plan?.shots?.length) add('plan-missing', 'Save the authored story and explicit shot plan before editing or rendering.', 'awiw_app_director_plan_save');
  if (project.authoring?.planStale) add('plan-stale', 'The story changed. Explicitly review and save the matching plan before rendering.', 'awiw_app_director_plan_save');
  if (!trace.complete) add('request-mapping-incomplete', 'Map the exact retained request passages, including uncovered punctuation, and preserve all required conditions before rendering.', 'awiw_app_director_plan_save');
  if (project.authoring?.planRequestTrace?.fingerprint !== trace.fingerprint)
    add('plan-request-basis-stale', 'Review the current requirements and request mapping in the plan save before rendering. Do not postpone this bookkeeping until after rendering.', 'awiw_app_director_plan_save');
  if (!edit.placements.length) add('placements-missing', 'Save the selected exact sources, used ranges and audio mix before rendering.', 'awiw_app_director_edit_save');
  for (const placement of edit.placements) {
    if (!project.plan?.shots?.some(shot => shot.id === placement.shotId)
      || !placement.operationId || !/^[a-f0-9]{64}$/.test(placement.sourceRevision || '')
      || !Number.isFinite(placement.sourceIn) || !Number.isFinite(placement.sourceOut) || placement.sourceIn < 0 || placement.sourceOut <= placement.sourceIn) {
      add('placement-source-invalid', 'A placement lacks its current shot, exact source receipt or valid used range. Repair this explicit edit before rendering.', 'awiw_app_director_edit_save');
      break;
    }
  }
  const contradictions = audioContradictions(project, edit, ref('awiw_app_director_project_get'));
  if (contradictions.total) {
    const first = contradictions.items[0];
    missing.push({ code: 'audio-requirement-contradiction',
      message: `Required condition ${first.requirementId} forbids a final audio stream but the selected mix adds an audio cue. Original video mute does not mute added cues. Reconcile the exact condition and mix, then save the matching request mapping and plan before rendering.`,
      requirementId: first.requirementId, requirementPath: first.requirementPath, executionCheckPath: first.executionCheckPath,
      audioCuePath: first.conflictingCues.items[0].path, ...ref('awiw_app_director_requirements_save') });
  }
  return {
    schemaVersion: 1, projectId: project.id, projectRevision: project.revision, editVersion: edit.editVersion,
    renderPlanFingerprint: directorFilmRenderFingerprint(project), ready: missing.length === 0,
    scope: 'authoring-and-retained-source-reference-preparation-not-media-byte-validation',
    mediaValidation: 'Existing render admission still validates exact source bytes/revisions, audio cue bounds, output settings and frame/sample grids; this read does not prove those checks passed.',
    next: missing,
    audioContradictions: contradictions,
    requestTrace: { fingerprint: trace.fingerprint, complete: trace.complete, sourceCount: trace.sources.length,
      uncoveredCount: trace.uncovered.length, uncovered: trace.uncovered.slice(0, 8).map(item => ({ ...item,
        text: item.text.slice(0, 512), textLength: item.text.length, textTruncated: item.text.length > 512 })), uncoveredTruncated: trace.uncovered.length > 8,
      unmappedRequiredCount: trace.unmappedRequiredIds.length, unmappedRequiredIds: trace.unmappedRequiredIds.slice(0, 8),
      uncertainRequirementCount: trace.uncertainRequirementIds.length, invalidMappingCount: trace.invalidMappingCount,
      fullReadReference: ref('awiw_app_director_project_get'),
      emptyRequirementsRequireUserConfirmation: false, originalChatAuthenticityVerifiedByServer: false },
    placements: { total: edit.placements.length, duration: edit.placements.reduce((sum, item) => sum + item.sourceOut - item.sourceIn, 0) },
    preservation: 'Read-only advice. No plan, render, review, feedback or approval is saved or copied by this check.',
  };
}

export function assertDirectorFilmRenderPreparation(project) {
  const preparation = directorFilmRenderPreparation(project);
  if (!preparation.ready) throw Object.assign(Error('Finish renderPreparation.next from current film_get before admitting a render; no render or source change was made.'), {
    statusCode: 409, code: 'director_film_render_preparation_required', currentRevision: project.revision,
  });
  return preparation;
}
