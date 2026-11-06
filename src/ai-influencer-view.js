import { INFLUENCER_ACTION_EXAMPLES, INFLUENCER_AUDIO_MODES, INFLUENCER_PORTRAIT_PRESETS, influencerAudioMode } from './ai-influencer-settings.js';
import {renderVideoEditorLink} from './video-edit-entry.js';
import {readableTakeLabel} from './director-take-label.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const fileUrl = assetId => identifier(assetId) ? '/api/gallery/images/' + encodeURIComponent(assetId) + '/file' : '';
const thumbnailUrl = assetId => identifier(assetId) ? '/api/gallery/images/' + encodeURIComponent(assetId) + '/thumbnail' : '';
const localUrl = value => typeof value === 'string' && /^\/(?!\/)/.test(value) ? value : '';
const activeStatuses = new Set(['accepted','pending','preparing','prepared','submitting','queued','running','generating','stopping']);
const knownStatuses = new Set(['ready','pending','preparing','running','stopping','complete','completed','failed','canceled','cancelled','unknown']);

function helpers({ tr, icon = () => '', esc = escape, busy = false, readOnly = false }) {
  const disabled = busy || readOnly;
  const button = (action, label, { primary = false, muted = false, disabled: unavailable = disabled, attrs = '', iconName = '' } = {}) => `<button type="button" class="button${primary ? ' primary' : ''}${muted ? ' aii-button-quiet' : ''}" data-ai-action="${esc(action)}"${unavailable ? ' disabled' : ''} ${attrs}>${iconName ? icon(iconName) : ''}<span>${esc(label)}</span></button>`;
  const field = (key, label, content, className = '') => `<label class="field ${className}"><span>${esc(label)}</span>${content}</label>`;
  const select = (key, label, options, selected, { disabled: unavailable = disabled, className = '' } = {}) => field(key, label, `<select data-ai-field="${esc(key)}"${unavailable ? ' disabled' : ''}>${options.map(item => { const row = typeof item === 'object' ? item : { value: item, label: item }; return `<option value="${esc(row.value)}"${String(row.value) === String(selected) ? ' selected' : ''}${row.disabled ? ' disabled' : ''}>${esc(row.label ?? row.value)}</option>`; }).join('')}</select>`, className);
  const number = (key, label, value, { min = 0, max = Number.MAX_SAFE_INTEGER, step = 1, placeholder = '', disabled: unavailable = disabled } = {}) => field(key, label, `<input type="number" data-ai-field="${esc(key)}" value="${value === null || value === undefined ? '' : esc(value)}" min="${esc(min)}" max="${esc(max)}" step="${esc(step)}" placeholder="${esc(placeholder)}"${unavailable ? ' disabled' : ''}>`);
  const check = (key, label, value, { title = '', disabled: unavailable = disabled } = {}) => `<label class="aii-check"${title ? ` title="${esc(title)}"` : ''}><input type="checkbox" data-ai-field="${esc(key)}"${value ? ' checked' : ''}${unavailable ? ' disabled' : ''}><span>${esc(label)}</span></label>`;
  return { tr, icon, esc, disabled, button, field, select, number, check };
}

function castView(options, h) {
  const { selected, characters = [], draft, references = options.rows || [], characterPickerOpen = options.castPickerOpen || false, referencesOpen = false } = options;
  const { tr, icon, esc, button, select, check, disabled } = h;
  const portrait = selected?.candidates?.find(item => item.assetId === selected.canonicalId)?.assetId || references.find(item => item.role === 'portrait')?.assetId || references[0]?.assetId;
  return `<section class="aii-castbar" aria-label="${esc(tr('cast'))}">
    <div class="aii-current-cast">${portrait ? `<img src="${esc(thumbnailUrl(portrait))}" alt="">` : `<span class="aii-cast-placeholder" aria-hidden="true">${icon('image')}</span>`}<div><span>${esc(tr('cast'))}</span><strong>${esc(selected?.name || tr('castChoose'))}</strong></div>${button('character-picker', tr('castChange'), { iconName: 'chevron-down', attrs: `aria-expanded="${Boolean(characterPickerOpen)}" aria-controls="aii-character-picker"` })}</div>
    <div class="aii-castbar-actions"><details class="aii-references" data-ai-detail="references"${referencesOpen ? ' open' : ''}><summary>${icon('layers')}<span>${esc(tr('referenceCount', { count: references.length }))}</span>${icon('chevron-down')}</summary><div class="aii-reference-popover"><div class="aii-reference-heading"><strong>${esc(tr('reference'))}</strong><span>${esc(tr('referencePreview'))}</span></div>${references.length ? `<div class="aii-reference-list">${references.map((item,index) => `<button type="button" data-ai-action="reference" data-id="${esc(item.assetId)}" title="${esc(tr('role_' + item.role))}"><img src="${esc(thumbnailUrl(item.assetId))}" alt="${esc(tr('role_' + item.role))}" loading="lazy"><span>Picture ${index + 1}</span></button>`).join('')}</div>` : `<p class="aii-help">${esc(tr('referencesEmpty'))}</p>`}<div class="aii-reference-options">${check('includeBodyReferences', tr('includeBodyReferences'), draft.includeBodyReferences, { title: tr('bodyReferencesHelp') })}${select('refImageSize', tr('referenceSize'), ['match','max'].map(value => ({ value, label: tr('referenceSize_' + value) })), draft.refImageSize || 'match')}</div><p class="aii-help">${esc(tr('referenceHelp'))}</p></div></details>${button('studio', tr('studio'), { muted: true, iconName: 'arrow-up-right', disabled: false })}</div>
    <div id="aii-character-picker" class="aii-cast-picker"${characterPickerOpen ? '' : ' hidden'}><div class="aii-picker-heading"><strong>${esc(tr('cast'))}</strong>${button('refresh', tr('refresh'), { muted: true, iconName: 'refresh-cw' })}</div>${characters.length ? `<div class="aii-cast-list">${characters.map(character => { const candidate = character.candidates?.find(item => item.assetId === character.canonicalId); return `<button type="button" data-ai-action="character" data-id="${esc(character.id)}" aria-pressed="${character.id === selected?.id}"${disabled ? ' disabled' : ''}>${candidate ? `<img src="${esc(thumbnailUrl(candidate.assetId))}" alt="" loading="lazy">` : icon('image')}<span>${esc(character.name || tr('untitled'))}</span></button>`; }).join('')}</div>` : `<div class="aii-picker-empty"><p>${esc(tr('emptyHelp'))}</p>${button('studio', tr('studio'), { iconName: 'plus', disabled: false })}</div>`}</div>
  </section>`;
}

function sceneView(options, h) {
  const { draft, prompt = '' } = options, { tr, icon, esc, disabled, button, select, field } = h;
  const audioMode=influencerAudioMode(draft),example=INFLUENCER_ACTION_EXAMPLES.find(item=>item.id===options.selectedExampleId);
  return `<section class="aii-scene-card"><header class="aii-section-heading"><h2>${esc(tr('scene'))}</h2></header>
    ${draft.promptOverride?`<div class="aii-override-notice" role="status"><span>${esc(tr('promptOverrideActive'))}</span>${button('reset-prompt',tr('promptReset'),{muted:true,disabled})}</div>`:''}
    ${field('location', tr('location'), `<textarea data-ai-field="location" rows="2" maxlength="1000" placeholder="${esc(tr('locationPlaceholder'))}"${disabled ? ' disabled' : ''}>${esc(draft.location)}</textarea>`, 'aii-location-field')}
    ${field('action', tr('action'), `<textarea data-ai-field="action" rows="4" maxlength="2000" placeholder="${esc(tr('actionPlaceholder'))}"${disabled ? ' disabled' : ''}>${esc(draft.action)}</textarea>`, 'aii-action-field')}
    <details class="aii-examples" data-ai-detail="examples"><summary>${icon('wand-sparkles')}<span>${esc(tr('actionExamples'))}</span></summary><div class="aii-detail-body">${select('actionExample',tr('selectActionExample'),[{value:'',label:tr('selectActionExample')},...INFLUENCER_ACTION_EXAMPLES.map(item=>({value:item.id,label:tr('example_'+item.id)}))],example?.id||'')}${example?`<p class="aii-example-preview">${esc(example.prompt)}</p><div class="aii-inline-actions">${button('apply-example',tr(draft.action?.trim()?'replaceAction':'useExample'),{iconName:'pencil',disabled:disabled||Boolean(draft.promptOverride)})}</div>`:`<p class="aii-help">${esc(tr('examplesHelp'))}</p>`}</div></details>
    <div class="aii-voice-row">${select('audioMode', tr('audioMode'), INFLUENCER_AUDIO_MODES.map(value => ({ value, label: tr('audio_' + value) })), audioMode)}<span class="aii-help">${esc(tr('audioHelp_'+audioMode))}</span></div>
    ${!['speech','singing'].includes(audioMode) ? '' : field('dialogue', tr(audioMode === 'singing' ? 'singingText' : 'speechText'), `<textarea data-ai-field="dialogue" rows="2" maxlength="2000" placeholder="${esc(tr('dialoguePlaceholder'))}"${disabled ? ' disabled' : ''}>${esc(draft.dialogue)}</textarea>`, 'aii-dialogue-field')}
    <details class="aii-prompt" data-ai-detail="prompt"><summary>${icon('file')}<span>${esc(tr('prompt'))}</span>${draft.promptOverride ? `<span class="aii-chip">${esc(tr('promptEdit'))}</span>` : ''}</summary><div class="aii-detail-body">${field('promptOverride', tr('promptEdit'), `<textarea data-ai-field="promptOverride" data-ai-prompt rows="8" maxlength="16000" placeholder="${esc(prompt)}"${disabled ? ' disabled' : ''}>${esc(draft.promptOverride || prompt)}</textarea>`)}<p class="aii-help">${esc(tr('promptOverrideHelp'))}</p><div class="aii-inline-actions">${button('copy', tr('copy'), { iconName: 'copy', disabled: false })}${button('reset-prompt', tr('promptReset'), { muted: true, disabled: disabled || !draft.promptOverride })}</div></div></details>
  </section>`;
}

function outputView(options, h) {
  const { draft, recipe, environments = [], environmentId = '', environment, durationOptions } = options;
  const { tr, esc, disabled, button, select, field, number, check } = h;
  const output = draft.output || {}, profiles = recipe?.samplingProfiles || [], decoding = recipe?.decodingProfiles || [];
  const durations = Array.isArray(durationOptions) ? durationOptions : durationOptions?.options || [];
  const lengthOptions = durations.map(item => typeof item === 'object' ? { value: item.value ?? item.seconds, label: tr('seconds', { count: item.seconds ?? item.value }) } : { value: item, label: tr('seconds', { count: item }) });
  if (!lengthOptions.some(item => String(item.value) === String(draft.duration))) lengthOptions.unshift({ value: draft.duration, label: tr('seconds', { count: draft.duration }) + (recipe ? ' · ' + tr('unavailable') : ''), disabled: Boolean(recipe) });
  const dimensions = `${draft.width}x${draft.height}`, aspectOptions = INFLUENCER_PORTRAIT_PRESETS.map(item => ({ value: `${item.width}x${item.height}`, label: `${tr('aspect_portrait')} · ${item.width} × ${item.height}` }));
  if (!aspectOptions.some(item => item.value === dimensions)) aspectOptions.unshift(draft.width>0&&draft.height>0&&draft.width*16===draft.height*9
    ?{value:dimensions,label:`${tr('aspect_portrait')} · ${draft.width} × ${draft.height}`}
    :{ value: '', label: tr('portraitRequired'), disabled: true });
  const currentDuration = !Array.isArray(durationOptions) && durationOptions?.current;
  const actualLength = currentDuration?.valid && Number.isFinite(currentDuration.seconds) && Math.abs(currentDuration.seconds - Number(draft.duration)) > .005;
  const currentEnvironment = environment || environments.find(item => item.id === environmentId);
  const selectedProfile = profiles.find(item => item.id === draft.samplingProfileId), selectedSteps = draft.steps ?? selectedProfile?.steps ?? recipe?.defaults?.steps ?? '';
  return `<section class="aii-output-card"><header class="aii-section-heading"><h2>${esc(tr('output'))}</h2><span class="aii-model-state" data-state="${recipe?.available ? 'ready' : 'missing'}"><span></span>${esc(recipe?.name || tr('noModel'))}</span></header>
    <div class="aii-output-grid">${select('dimensions', tr('resolution'), aspectOptions, aspectOptions.some(item=>item.value===dimensions)?dimensions:'')}${select('duration', tr('duration'), lengthOptions, draft.duration)}${select('output.format', tr('fileFormat'), ['mp4','webm','avi','webp'].map(value => ({ value, label: value === 'webp' ? 'Animated WebP' : value.toUpperCase() })), output.format || 'mp4')}</div>
    <div class="aii-output-meta"><span>${esc(recipe?.defaults?.fps || 24)} FPS${actualLength ? ' · ' + esc(tr('actualDuration', { seconds: Number(currentDuration.seconds.toFixed(3)) })) : ''}</span></div>
    ${output.format === 'webp' && draft.generateAudio !== false ? `<p class="aii-help aii-warning">${esc(tr('webpAudioHelp'))}</p>` : ''}
    <div class="aii-folder-row">${field('output.folder', tr('saveFolder'), `<input data-ai-field="output.folder" value="${esc(output.folder || '')}" maxlength="180" placeholder="${esc(tr('folderAuto'))}"${disabled ? ' disabled' : ''}>`)}${button('browser-folder', tr('folderBrowse'), { iconName: 'folder-open' })}</div>
    <details class="aii-advanced" data-ai-detail="advanced"><summary><span>${esc(tr('advanced'))}</span><span>${esc(selectedProfile?.name || draft.samplingProfileId || 'Base')} · ${esc(selectedSteps)} ${esc(tr('steps'))}</span></summary><div class="aii-detail-body">
      <div class="aii-fixed-value"><span>${esc(tr('environment'))}</span><strong>${esc(currentEnvironment?.name || tr('noEnvironment'))}</strong></div>
      <div class="aii-advanced-grid">${profiles.length ? select('samplingProfileId', tr('samplingProfile'), profiles.map(item => ({ value: item.id, label: item.name || item.id, disabled: item.available === false })), draft.samplingProfileId || 'base') : ''}${decoding.length ? select('decodingProfileId', tr('decodingProfile'), decoding.map(item => ({ value: item.id, label: item.name || tr('decoding_' + item.id), disabled: item.available === false })), draft.decodingProfileId || 'standard') : ''}${number('steps', tr('steps'), draft.steps, { min: selectedProfile?.fixedSteps ? selectedProfile.steps : recipe?.limits?.steps?.min || 2, max: selectedProfile?.fixedSteps ? selectedProfile.steps : recipe?.limits?.steps?.max || 60, placeholder: String(selectedSteps), disabled: disabled || selectedProfile?.fixedSteps === true })}${select('memoryMode', tr('memoryMode'), ['balanced','conservative'].map(value => ({ value, label: tr('memory_' + value) })), draft.memoryMode || 'balanced')}${number('seed', tr('seed'), draft.seed ?? 0, { disabled: disabled || draft.random })}</div><div class="aii-advanced-checks">${check('random', tr('random'), draft.random)}${check('output.embedWorkflow', tr('embedWorkflow'), output.embedWorkflow !== false)}</div>
    </div></details>
  </section>`;
}

/** Pure presentation: the work controller and shared Video owner retain all execution state. */
export function renderInfluencerProduction(options) {
  const h = helpers(options), { tr, icon, esc, button } = h, production = options.production || {};
  const takes = options.takes || production.takes || [], selectedTake = options.selectedTake || takes.find(item => item.selected) || (production.assetId ? { assetId: production.assetId, url: production.videoUrl } : null);
  const takeName=(take,index)=>readableTakeLabel(take?.label,tr('takeLabel',{count:index+1}));
  const selectedIndex=Math.max(0,takes.findIndex(item=>item.assetId===selectedTake?.assetId));
  const assetId = selectedTake?.assetId || production.assetId, videoUrl = localUrl(selectedTake?.url || production.videoUrl) || fileUrl(assetId);
  const rawStatus = production.status || 'ready', status = ({idle:'ready',accepted:'pending',prepared:'preparing',submitting:'preparing',completed:'complete',cancelled:'canceled',uncertain:'unknown',interrupted:'canceled'})[rawStatus] || rawStatus;
  const active = activeStatuses.has(status), progress = Number.isFinite(production.progress) ? Math.min(100, Math.max(0, production.progress)) : null;
  const statusLabel = knownStatuses.has(status) ? tr(status) : production.message || tr('pending');
  return `<section class="aii-preview" data-ai-production aria-label="${esc(tr('result'))}"><header class="aii-section-heading"><h2>${esc(tr('result'))}</h2><div class="aii-result-tools">${videoUrl ? button('view-larger', tr('openResult'), { muted: true, disabled: false, iconName: 'scan' }) : ''}</div></header>
    <div class="aii-run-status" data-ai-run-status role="status" aria-live="polite"${active || production.error || status === 'failed' || status === 'canceled' ? '' : ' hidden'}><div><strong data-ai-status-label>${esc(statusLabel)}</strong><span data-ai-phase>${esc(production.message || production.phase || '')}</span></div><progress data-ai-progress max="100"${progress === null ? '' : ` value="${progress}"`}${active ? '' : ' hidden'} aria-label="${esc(statusLabel)}"></progress>${production.error ? `<p class="aii-error" role="alert">${esc(production.error)}</p>` : ''}</div>
    <div class="aii-video-stage" data-ai-result>${videoUrl ? `<video controls playsinline preload="metadata" src="${esc(videoUrl)}"${identifier(assetId) ? ` poster="${esc(thumbnailUrl(assetId))}"` : ''} aria-label="${esc(tr('result'))}"></video>` : `<div class="aii-result-empty">${icon('video')}<h3>${esc(tr('resultEmptyTitle'))}</h3><p>${esc(tr('resultEmptyHelp'))}</p><span class="aii-output-placeholder">${esc(options.draft?.width || 576)} × ${esc(options.draft?.height || 1024)} · ${esc(tr('seconds', { count: options.draft?.duration || '10' }))}</span></div>`}</div>
    ${videoUrl ? `<div class="aii-result-actions"><span>${esc(takeName(selectedTake,selectedIndex))}</span><a class="button" href="${esc(localUrl(selectedTake?.downloadUrl)||videoUrl)}" download>${icon('download')}<span>${esc(tr('download'))}</span></a>${renderVideoEditorLink(selectedTake ? selectedTake.assetId : production.assetId)}${identifier(assetId) ? button('select-take', tr('selectResult'), { disabled: false, attrs: `data-id="${esc(assetId)}"`, iconName: 'check' }) : ''}</div>` : ''}
    ${takes.length ? `<section class="aii-take-history" aria-label="${esc(tr('history'))}"><div class="aii-history-heading"><h3>${esc(tr('history'))}</h3><span>${esc(takes.length)}</span></div><div class="aii-take-strip">${takes.map((take,index) => `<button type="button" data-ai-action="take" data-id="${esc(take.assetId || take.id)}" aria-pressed="${(take.assetId || take.id) === assetId}" title="${esc(takeName(take,index))}">${identifier(take.assetId) ? `<img src="${esc(localUrl(take.thumbnailUrl) || thumbnailUrl(take.assetId))}" alt="" loading="lazy">` : icon('video')}<span>${esc(takeName(take,index))}</span></button>`).join('')}</div></section>` : ''}
  </section>`;
}

export function renderInfluencerWorkspace(options) {
  const h = helpers(options), { tr, esc, button } = h, { draft, recipe, error = '', production = {}, busy = false, loading = false, readOnly = false, canGenerate = false } = options;
  const active = activeStatuses.has(production.status), modelName = recipe?.name || tr('noModel');
  return `<header class="studio-heading aii-heading"><div><h1>${esc(tr('title'))}</h1><span class="studio-kicker">AI INFLUENCER</span></div><div class="aii-heading-actions"><p>${esc(tr('description'))}</p></div></header>
    ${castView(options,h)}
    <div class="aii-workspace"><div class="aii-editor aii-form-scroll">${sceneView(options,h)}${outputView(options,h)}</div>${renderInfluencerProduction(options)}</div>
    <footer class="aii-execution"><div class="aii-execution-copy"><span data-ai-status role="status" aria-live="polite">${esc(error || (readOnly ? tr('readOnly') : loading ? tr('loading') : active ? tr('running') : tr('generateHint')))}</span><small>${esc(modelName)} · ${esc(draft.width)} × ${esc(draft.height)} · ${esc(tr('seconds', { count: draft.duration }))} · ${esc((draft.output?.format || 'mp4').toUpperCase())}</small></div><div class="aii-execution-actions">${active ? button('stop', tr('stop'), { iconName: 'square', disabled: readOnly || production.status === 'stopping' }) : button('generate', tr(production.canResume&&!production.preparing?'resumeRequest':'generate'), { primary: true, iconName: 'video', disabled: busy || loading || readOnly || !canGenerate })}</div></footer>`;
}
