const hangul = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/u;
// Match the service's immutable quoted lettering and name handling.
const quoted = /"[^"]{1,8000}"|“[^”]{1,8000}”|‘[^’]{1,8000}’|(?<![\p{L}\p{N}])'[^']{1,8000}'(?![\p{L}\p{N}])/gu;
const validBytes = value => Number.isFinite(value) && value >= 0;
const gib = value => validBytes(value) ? `${(value / 1024 ** 3).toFixed(1)} GiB` : '—';
const officialUnionUrl = 'https://huggingface.co/alibaba-pai/Qwen-Image-2.1-Fun-Controlnet-Union';
const issueCodes = new Set(['ram_pressure_high', 'ram_pressure_elevated', 'union_offload_disabled', 'union_memory_caution', 'vram_pressure', 'resource_data_unknown', 'memory_mode_unknown', 'cpu_mode', 'cpu_pressure']);
const modeIds = new Set(['automatic', 'normal_vram', 'conserve_vram', 'no_vram', 'cpu', 'gpu_only', 'high_vram', 'unknown']);
const preparationCodes = new Set(['prompt_assist_unavailable', 'prompt_assist_busy', 'prompt_assist_memory_low', 'prompt_assist_comfy_busy']);
const preparationErrorCodes = new Set(['invalid_edit_translation', 'invalid_edit_prompt_context', 'edit_literal_changed', 'edit_prompt_stale', 'edit_translation_required']);

export function imageEditErrorMessage(issue, tr) {
  if (preparationCodes.has(issue?.code)) return tr(`preparationStatus_${issue.code}`);
  if (preparationErrorCodes.has(issue?.code)) return tr(`preparationError_${issue.code}`);
  return typeof issue === 'string' ? issue : issue?.message;
}

export function imageEditNeedsPreparation({ replacementPrompt = '', scenePrompt = '' } = {}) {
  return [replacementPrompt, scenePrompt].some(value => hangul.test(value.replace(quoted, '')));
}

export function imageEditPromptAssistance({ context, status, prepared, accepted, manualReplacementPrompt = '', manualScenePrompt = '', busy, canDrainGuidance = false, tr, esc }) {
  const needsPreparation = imageEditNeedsPreparation(context);
  const hasText = Boolean(context.replacementPrompt.trim() || context.scenePrompt.trim());
  const unavailable = status && !status.available && !status.vision?.available;
  const canPrepare = status?.available || status?.vision?.available || canDrainGuidance && status?.code === 'prompt_assist_busy';
  const button = (action, label, disabled = false) => `<button type="button" class="button" data-ie-action="${action}"${disabled ? ' disabled' : ''}>${esc(tr(label))}</button>`;
  const englishField = (name, label, value) => `<label class="field"><span>${esc(tr(label))}</span><textarea data-ie-field="${name}" maxlength="${name === 'manualReplacementPrompt' ? 8000 : 4000}" rows="3"${busy ? ' disabled' : ''}>${esc(value)}</textarea></label>`;
  const expanded = needsPreparation || prepared || manualReplacementPrompt || manualScenePrompt;
  const defaultRemoval = context.operation==='remove'&&prepared?.method==='passthrough'&&!context.replacementPrompt.trim()&&!context.scenePrompt.trim();
  const tag = expanded ? 'section' : 'details';
  return `<${tag} class="ie-language-assist" ${expanded ? '' : 'data-ie-disclosure="language-help"'} data-ie-preparation-state="${status ? status.available||status.vision?.available ? 'available' : 'unavailable' : 'loading'}" aria-label="${esc(tr('prepareEnglish'))}">${expanded ? '' : `<summary>${esc(tr('prepareEnglish'))}</summary>`}
    <p class="muted small">${esc(tr(context.generationMode==='guided' ? needsPreparation ? 'koreanPreparationHelp' : 'englishPreparationHelp' : 'imagePreparationHelp'))}</p>
    ${context.generationMode!=='guided'&&status?.vision&&!status.vision.available?`<p class="muted small" data-ie-vision-unavailable>${esc(tr('imagePreparationUnavailable'))}</p>`:''}
    ${!status ? `<p class="muted small" role="status">${esc(tr('preparationChecking'))}</p>` : ''}
    ${unavailable ? `<p class="ie-help" data-ie-preparation-unavailable>${esc(preparationCodes.has(status.code) ? tr(`preparationStatus_${status.code}`) : status.reason || tr('preparationUnavailable'))} ${esc(tr('manualEnglishHelp'))}</p>` : ''}
    <div class="ie-control-actions">${button('prepare-english', 'prepareEnglish', busy || !hasText || !canPrepare)}</div>
    ${prepared ? `<div class="ie-prepared-preview" data-ie-prepared-preview><p class="muted small">${esc(tr(prepared.method==='local-ai-vision'?'imagePreparedHelp':defaultRemoval?'defaultRemovalPreparedHelp':'preparedPreviewHelp'))}</p>${context.operation !== 'remove'||prepared.prepared.replacementPrompt ? `<label class="field"><span>${esc(tr('preparedInstruction'))}</span><textarea rows="3" maxlength="8000" data-ie-field="preparedReplacementPrompt" data-ie-prepared="replacementPrompt"${busy?' disabled':''}>${esc(prepared.prepared.replacementPrompt)}</textarea></label>` : ''}${prepared.prepared.scenePrompt ? `<label class="field"><span>${esc(tr('preparedScene'))}</span><textarea rows="3" maxlength="4000" data-ie-field="preparedScenePrompt" data-ie-prepared="scenePrompt"${busy?' disabled':''}>${esc(prepared.prepared.scenePrompt)}</textarea></label>` : ''}<p class="ie-mask-summary" data-ie-prepared-status role="status">${esc(tr(accepted ? 'preparedAccepted' : context.generationMode==='guided'?'preparedReview':'imagePreparedReady'))}</p>${button('use-prepared', 'usePrepared', busy || accepted)}</div>` : ''}
    <details class="ie-manual-english" data-ie-disclosure="manual-english"><summary>${esc(tr('manualEnglish'))}</summary><p class="muted small">${esc(tr('manualEnglishHelp'))}</p>${englishField('manualReplacementPrompt', 'preparedInstruction', manualReplacementPrompt)}${englishField('manualScenePrompt', 'preparedScene', manualScenePrompt)}${button('prepare-manual', 'previewManual', busy || !hasText)}</details>
    <details class="ie-local-ai-details" data-ie-disclosure="local-ai"><summary>${esc(tr('preparationRefresh'))}</summary>${status?.available && status.execution === 'cpu' ? `<p class="muted small">${esc(tr('preparationCpu'))}${status.model?.name ? ` · ${esc(status.model.name)}` : ''}</p>` : ''}<div class="ie-control-actions">${button('refresh-preparation', 'preparationRefresh', busy)}</div></details>
  </${tag}>`;
}

export function imageEditMemoryGuide({ assessment, engine, busy, tr, esc }) {
  const ram = assessment?.hardware?.ram, gpu = assessment?.hardware?.gpu;
  const status = ['ready', 'caution', 'blocked', 'unknown'].includes(assessment?.status) ? assessment.status : 'unknown';
  const reading = (value, name) => `<div><dt>${esc(name)}</dt><dd>${esc(gib(value?.freeBytes))} ${esc(tr('memoryFree'))} / ${esc(gib(value?.totalBytes))}${value?.fresh === false ? `<small>${esc(tr('memoryStale'))}</small>` : ''}</dd></div>`;
  const isUnion = engine === 'native-inpaint', isFlux3 = engine === 'flux3-reference-edit', isMoss=engine==='moss-reference-edit';
  const sources = `<a href="${isMoss?'https://github.com/Chenkin-x/ComfyUI-Moss-Image-Edit':isFlux3?'https://huggingface.co/black-forest-labs/flux-3-image-klein-comfy':officialUnionUrl}" target="_blank" rel="noopener noreferrer">${esc(tr(isMoss?'mossOfficial':isFlux3?'flux3Official':'unionOfficial'))}</a> · <a href="https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/cli_args.py" target="_blank" rel="noopener noreferrer">${esc(tr('comfyMemoryGuide'))}</a>`;
  const mode = assessment?.memoryMode?.id;
  if(isMoss){const originalTr=tr;tr=(key,values)=>originalTr(key==='referenceMemoryHelp'?'mossMemoryHelp':key,values);}
  return `<section class="ie-memory-guide" data-ie-memory-guide data-status="${status}" aria-label="${esc(tr('memoryTitle'))}"><h4>${esc(tr('memoryTitle'))}</h4>
    <p class="ie-mask-summary" data-ie-memory-status role="status">${esc(tr(`memoryStatus${status[0].toUpperCase()}${status.slice(1)}`))}</p>
    ${mode ? `<p class="muted small ie-memory-mode">${esc(tr('memoryMode'))}: ${esc(modeIds.has(mode) ? tr(`memoryMode_${mode}`) : mode)}</p>` : ''}
    <dl class="ie-memory-readings">${reading(gpu, 'VRAM')}${reading(ram, 'RAM')}</dl>
    ${assessment?.issues?.length ? `<ul class="ie-memory-issues">${assessment.issues.map(issue => `<li data-ie-memory-issue="${esc(issue.code)}" data-severity="${esc(issue.severity)}">${esc(issueCodes.has(issue.code) ? tr(`memoryIssue_${issue.code}`) : issue.message)}</li>`).join('')}</ul>` : ''}
    <div class="ie-control-actions"><button type="button" class="button" data-ie-action="check-resources"${busy ? ' disabled' : ''}>${esc(tr('memoryRefresh'))}</button><button type="button" class="button" data-ie-action="release-models" title="${esc(tr('releaseModelsHelp'))}"${busy ? ' disabled' : ''}>${esc(tr('releaseModels'))}</button></div>
    <details class="ie-memory-details" data-ie-disclosure="memory-details"${status === 'blocked' ? ' data-ie-force-open open' : ''}><summary>${esc(tr('memoryGuideline'))}</summary><p class="muted small">${esc(gpu?.name || tr('memoryGpuUnknown'))}</p><p class="muted small">${esc(tr('releaseModelsHelp'))}</p><div class="ie-control-actions"><button type="button" class="button" data-ie-action="launcher"${busy ? ' disabled' : ''}>${esc(tr('launcher'))}</button></div><p class="muted small">${esc(tr(isFlux3?'flux3MemoryHelp':isUnion ? 'unionMemoryHelp' : 'referenceMemoryHelp'))}</p><p class="muted small">${esc(tr('memoryGuardHelp'))}</p>${assessment?.policy ? `<p class="muted small">${esc(tr('memoryGuardRamLimits', { percent: assessment.policy.ramBlockPercent, free: gib(assessment.policy.ramBlockFreeBytes) }))}${isUnion ? ` ${esc(tr('memoryGuardUnionLimit', { vram: gib(assessment.policy.unionOffloadRequiredAtOrBelowBytes) }))}` : ''}</p>` : ''}<p class="muted small">${esc(tr('memoryOffloadHelp'))}</p><p class="muted small">${esc(tr('memoryRedHelp'))}</p><p class="muted small">${sources}</p></details>
  </section>`;
}
