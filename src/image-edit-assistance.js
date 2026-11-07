import {renderIcon} from './icons.js';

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
  const button = (action, label, disabled = false, className='') => `<button type="button" class="button ${className}" data-ie-action="${action}"${disabled ? ' disabled' : ''}>${esc(tr(label))}</button>`;
  const iconButton=(action,label,icon,disabled=false)=>`<button type="button" class="button ie-assistance-icon" data-ie-action="${action}" title="${esc(tr(label))}" aria-label="${esc(tr(label))}"${action==='prompt-settings'?' aria-haspopup="dialog"':''}${disabled?' disabled':''}>${renderIcon(icon,{size:16})}</button>`;
  const englishField = (name, label, value) => `<label class="field"><span>${esc(tr(label))}</span><textarea data-ie-field="${name}" maxlength="${name === 'manualReplacementPrompt' ? 8000 : 4000}" rows="3"${busy ? ' disabled' : ''}>${esc(value)}</textarea></label>`;
  const defaultRemoval = context.operation==='remove'&&prepared?.method==='passthrough'&&!context.replacementPrompt.trim()&&!context.scenePrompt.trim();
  const help=tr(context.generationMode==='guided' ? needsPreparation ? 'koreanPreparationHelp' : 'englishPreparationHelp' : 'imagePreparationHelp');
  const unavailableHelp=unavailable?(preparationCodes.has(status.code)?tr(`preparationStatus_${status.code}`):status.reason||tr('preparationUnavailable')):'';
  const shortStatus=prepared?tr(accepted?'preparedAcceptedShort':'preparedReviewShort'):!status?tr('preparationCheckingShort'):unavailable?tr(preparationCodes.has(status.code)?`preparationShort_${status.code}`:'preparationUnavailableShort'):tr(needsPreparation?'preparationNeededShort':'preparationReadyShort');
  const statusHelp=prepared?tr(accepted?'preparedAccepted':context.generationMode==='guided'?'preparedReview':'imagePreparedReady'):unavailableHelp||help;
  return `<section class="ie-language-assist" data-ie-preparation-state="${status ? status.available||status.vision?.available ? 'available' : 'unavailable' : 'loading'}" aria-label="${esc(tr('prepareEnglish'))}">
    <div class="ie-assistance-status-row"><span class="ie-assistance-status" role="status"${unavailable?' data-ie-preparation-unavailable':''} title="${esc(statusHelp)}" aria-label="${esc(statusHelp)}">${esc(shortStatus)}</span>${status?.available&&status.execution==='cpu'?`<small class="ie-assistance-execution" title="${esc(tr('preparationCpu')+(status.model?.name?' · '+status.model.name:''))}">CPU</small>`:''}<div class="ie-assistance-actions">${button('prepare-english','prepareEnglishShort',busy||!hasText||!canPrepare,'ie-prepare-button')}${iconButton('refresh-preparation','preparationRefresh','refresh-cw',busy)}${iconButton('prompt-settings','manualEnglish','settings-2')}</div></div>
    ${context.generationMode!=='guided'&&status?.vision&&!status.vision.available?`<small class="ie-assistance-vision" data-ie-vision-unavailable title="${esc(tr('imagePreparationUnavailable'))}">${esc(tr('preparationVisionUnavailableShort'))}</small>`:''}
    ${prepared ? `<div class="ie-prepared-preview" data-ie-prepared-preview title="${esc(tr(prepared.method==='local-ai-vision'?'imagePreparedHelp':defaultRemoval?'defaultRemovalPreparedHelp':'preparedPreviewHelp'))}">${context.operation !== 'remove'||prepared.prepared.replacementPrompt ? `<label class="field"><span>${esc(tr('preparedInstruction'))}</span><textarea rows="3" maxlength="8000" data-ie-field="preparedReplacementPrompt" data-ie-prepared="replacementPrompt"${busy?' disabled':''}>${esc(prepared.prepared.replacementPrompt)}</textarea></label>` : ''}${prepared.prepared.scenePrompt ? `<label class="field"><span>${esc(tr('preparedScene'))}</span><textarea rows="3" maxlength="4000" data-ie-field="preparedScenePrompt" data-ie-prepared="scenePrompt"${busy?' disabled':''}>${esc(prepared.prepared.scenePrompt)}</textarea></label>` : ''}<div class="ie-prepared-review-row"><span class="ie-mask-summary" data-ie-prepared-status role="status" title="${esc(statusHelp)}">${esc(tr(accepted?'preparedAcceptedShort':'preparedReviewShort'))}</span>${button('use-prepared','usePrepared',busy||accepted)}</div></div>` : ''}
    <dialog class="ie-assistance-dialog ie-prompt-settings-dialog" data-ie-dialog="prompt-settings" aria-label="${esc(tr('manualEnglish'))}"><header><h3>${esc(tr('manualEnglish'))}</h3>${iconButton('close-dialog','assistanceClose','x')}</header><div class="ie-assistance-dialog-body"><p class="muted small" title="${esc(tr('manualEnglishHelp'))}">${esc(tr('manualEnglishShortHelp'))}</p>${englishField('manualReplacementPrompt','preparedInstruction',manualReplacementPrompt)}${englishField('manualScenePrompt','preparedScene',manualScenePrompt)}<div class="ie-control-actions">${button('prepare-manual','previewManual',busy||!hasText)}</div></div><footer>${button('close-dialog','assistanceClose')}</footer></dialog>
  </section>`;
}

export function imageEditMemoryGuide({ assessment, engine, busy, tr, esc, compact=false }) {
  const ram = assessment?.hardware?.ram, gpu = assessment?.hardware?.gpu;
  const status = ['ready', 'caution', 'blocked', 'unknown'].includes(assessment?.status) ? assessment.status : 'unknown';
  const reading = (value, name) => `<div><dt>${esc(name)}</dt><dd>${esc(gib(value?.freeBytes))} ${esc(tr('memoryFree'))} / ${esc(gib(value?.totalBytes))}${value?.fresh === false ? `<small>${esc(tr('memoryStale'))}</small>` : ''}</dd></div>`;
  const isUnion = engine === 'native-inpaint', isFlux3 = engine === 'flux3-reference-edit', isMoss=engine==='moss-reference-edit';
  const sources = `<a href="${isMoss?'https://github.com/Chenkin-x/ComfyUI-Moss-Image-Edit':isFlux3?'https://huggingface.co/black-forest-labs/flux-3-image-klein-comfy':officialUnionUrl}" target="_blank" rel="noopener noreferrer">${esc(tr(isMoss?'mossOfficial':isFlux3?'flux3Official':'unionOfficial'))}</a> · <a href="https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/cli_args.py" target="_blank" rel="noopener noreferrer">${esc(tr('comfyMemoryGuide'))}</a>`;
  const mode = assessment?.memoryMode?.id;
  if(isMoss){const originalTr=tr;tr=(key,values)=>originalTr(key==='referenceMemoryHelp'?'mossMemoryHelp':key,values);}
  const content=`
    <p class="ie-mask-summary" data-ie-memory-status role="status">${esc(tr(`memoryStatus${status[0].toUpperCase()}${status.slice(1)}`))}</p>
    ${mode ? `<p class="muted small ie-memory-mode">${esc(tr('memoryMode'))}: ${esc(modeIds.has(mode) ? tr(`memoryMode_${mode}`) : mode)}</p>` : ''}
    <dl class="ie-memory-readings">${reading(gpu, 'VRAM')}${reading(ram, 'RAM')}</dl>
    ${assessment?.issues?.length ? `<ul class="ie-memory-issues">${assessment.issues.map(issue => `<li data-ie-memory-issue="${esc(issue.code)}" data-severity="${esc(issue.severity)}">${esc(issueCodes.has(issue.code) ? tr(`memoryIssue_${issue.code}`) : issue.message)}</li>`).join('')}</ul>` : ''}
    <div class="ie-control-actions"><button type="button" class="button" data-ie-action="check-resources"${busy ? ' disabled' : ''}>${esc(tr('memoryRefresh'))}</button><button type="button" class="button" data-ie-action="release-models" title="${esc(tr('releaseModelsHelp'))}"${busy ? ' disabled' : ''}>${esc(tr('releaseModels'))}</button></div>`;
  const guidance=`<p class="muted small">${esc(gpu?.name || tr('memoryGpuUnknown'))}</p><p class="muted small">${esc(tr('releaseModelsHelp'))}</p><div class="ie-control-actions"><button type="button" class="button" data-ie-action="launcher"${busy ? ' disabled' : ''}>${esc(tr('launcher'))}</button></div><p class="muted small">${esc(tr(isFlux3?'flux3MemoryHelp':isUnion ? 'unionMemoryHelp' : 'referenceMemoryHelp'))}</p><p class="muted small">${esc(tr('memoryGuardHelp'))}</p>${assessment?.policy ? `<p class="muted small">${esc(tr('memoryGuardRamLimits', { percent: assessment.policy.ramBlockPercent, free: gib(assessment.policy.ramBlockFreeBytes) }))}${isUnion ? ` ${esc(tr('memoryGuardUnionLimit', { vram: gib(assessment.policy.unionOffloadRequiredAtOrBelowBytes) }))}` : ''}</p>` : ''}<p class="muted small">${esc(tr('memoryOffloadHelp'))}</p><p class="muted small">${esc(tr('memoryRedHelp'))}</p><p class="muted small">${sources}</p>`;
  if(compact)return `<section class="ie-memory-compact" data-ie-memory-guide data-status="${status}" aria-label="${esc(tr('memoryTitle'))}"><button type="button" class="button ie-memory-summary" data-ie-action="memory-settings" title="${esc(tr(`memoryStatus${status[0].toUpperCase()}${status.slice(1)}`))}" aria-haspopup="dialog"><span>${esc(tr('memorySummaryTitle'))}</span><strong>${esc(tr('memoryShort_'+status))}</strong>${renderIcon('settings-2',{size:16})}</button><dialog class="ie-assistance-dialog ie-memory-settings-dialog" data-ie-dialog="memory-settings" aria-label="${esc(tr('memoryTitle'))}"><header><h3>${esc(tr('memoryTitle'))}</h3><button type="button" class="button ie-assistance-icon" data-ie-action="close-dialog" title="${esc(tr('assistanceClose'))}" aria-label="${esc(tr('assistanceClose'))}">${renderIcon('x',{size:16})}</button></header><div class="ie-assistance-dialog-body ie-memory-guide">${content}<div class="ie-memory-guidance"><h4>${esc(tr('memoryGuideline'))}</h4>${guidance}</div></div><footer><button type="button" class="button" data-ie-action="close-dialog">${esc(tr('assistanceClose'))}</button></footer></dialog></section>`;
  return `<section class="ie-memory-guide" data-ie-memory-guide data-status="${status}" aria-label="${esc(tr('memoryTitle'))}"><h4>${esc(tr('memoryTitle'))}</h4>${content}<details class="ie-memory-details" data-ie-disclosure="memory-details"${status === 'blocked' ? ' data-ie-force-open open' : ''}><summary>${esc(tr('memoryGuideline'))}</summary>${guidance}</details></section>`;
}
