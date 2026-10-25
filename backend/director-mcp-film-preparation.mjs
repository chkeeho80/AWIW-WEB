import { directorRequestTrace } from './director-mcp-requirements.mjs';
import { directorFilmEdit, directorFilmRenderFingerprint } from './director-mcp-film-policy.mjs';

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
  return {
    schemaVersion: 1, projectId: project.id, projectRevision: project.revision, editVersion: edit.editVersion,
    renderPlanFingerprint: directorFilmRenderFingerprint(project), ready: missing.length === 0,
    scope: 'authoring-and-retained-source-reference-preparation-not-media-byte-validation',
    mediaValidation: 'Existing render admission still validates exact source bytes/revisions, audio cue bounds, output settings and frame/sample grids; this read does not prove those checks passed.',
    next: missing,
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
