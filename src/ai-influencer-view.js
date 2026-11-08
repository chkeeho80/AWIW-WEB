import { INFLUENCER_ACTION_EXAMPLES, INFLUENCER_AUDIO_MODES, INFLUENCER_PORTRAIT_PRESETS, influencerAudioMode } from './ai-influencer-settings.js';
import {CHARACTER_BASE_REFERENCE_ROLES,CHARACTER_BODY_REFERENCE_ROLES} from './character-studio-state.js';
import {renderVideoEditorLink} from './video-edit-entry.js';
import {readableTakeLabel} from './director-take-label.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const fileUrl = assetId => identifier(assetId) ? '/api/gallery/images/' + encodeURIComponent(assetId) + '/file' : '';
const thumbnailUrl = assetId => identifier(assetId) ? '/api/gallery/images/' + encodeURIComponent(assetId) + '/thumbnail' : '';
const localUrl = value => typeof value === 'string' && /^\/(?!\/)/.test(value) ? value : '';
const activeStatuses = new Set(['accepted','pending','preparing','prepared','submitting','queued','running','generating','stopping']);
const knownStatuses = new Set(['ready','pending','queued','preparing','running','stopping','complete','completed','failed','canceled','cancelled','unknown']);
const productionStatus=value=>({idle:'ready',accepted:'pending',prepared:'preparing',submitting:'preparing',completed:'complete',cancelled:'canceled',uncertain:'unknown',interrupted:'canceled'})[value]||value;

function helpers({ tr, icon = () => '', esc = escape, busy = false, readOnly = false }) {
  const disabled = busy || readOnly;
  const button = (action, label, { primary = false, muted = false, disabled: unavailable = disabled, attrs = '', iconName = '' } = {}) => `<button type="button" class="button${primary ? ' primary' : ''}${muted ? ' aii-button-quiet' : ''}" data-ai-action="${esc(action)}" aria-label="${esc(label)}"${/\btitle=/.test(attrs)?'':` title="${esc(label)}"`}${unavailable ? ' disabled' : ''} ${attrs}>${iconName ? icon(iconName) : ''}<span>${esc(label)}</span></button>`;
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
  const referenceState=role=>{
    const row=selected?.references?.[role],sent=references.some(item=>item.role===role),recorded=options.projection?.graph?.nodes.find(node=>node.kind==='reference'&&node.provenance?.characterId===selected?.id&&node.provenance?.role===role)?.approval;
    return sent?'approved':row?.assetId?(row.canonicalId&&row.canonicalId!==selected.canonicalId?'stale':['unreviewed','stale','rejected'].includes(recorded)?recorded:'unreviewed'):'missing';
  };
  const reviewRoles=CHARACTER_BASE_REFERENCE_ROLES.filter(role=>['stale','unreviewed','rejected'].includes(referenceState(role)));
  const roleTiles=`<div class="aii-cast-reference-strip">${[...CHARACTER_BASE_REFERENCE_ROLES,...(draft.includeBodyReferences?CHARACTER_BODY_REFERENCE_ROLES:[])].map(role=>{const row=selected?.references?.[role],status=referenceState(role);return `<button type="button" class="aii-role-reference" data-ai-action="reference" data-id="${esc(row?.assetId||'')}" data-approval="${status}" title="${esc(tr('role_'+role)+' · '+tr('referenceState_'+status))}"${row?.assetId?'':' disabled'}>${row?.assetId?`<img src="${esc(thumbnailUrl(row.assetId))}" alt="">`:icon('image')}<span>${esc(tr('roleShort_'+role))}</span><i aria-hidden="true"></i></button>`;}).join('')}</div>`;
  return `<section class="aii-castbar" data-empty="${!selected}" aria-label="${esc(tr('cast'))}">
    <div class="aii-current-cast">${portrait ? `<img src="${esc(thumbnailUrl(portrait))}" alt="">` : `<span class="aii-cast-placeholder" aria-hidden="true">${icon('image')}</span>`}<div><span>${esc(tr('cast'))}</span><strong>${esc(selected?.name || tr('castChoose'))}</strong></div>${button('character-picker', tr('castChange'), { iconName: 'chevron-down', attrs: `aria-expanded="${Boolean(characterPickerOpen)}" aria-controls="aii-character-picker"` })}</div>
    <div class="aii-castbar-actions"><details class="aii-references"${selected?'':' hidden'} data-ai-detail="references"${referencesOpen ? ' open' : ''}><summary><span class="aii-reference-count">${esc(tr('referenceCount', { count: references.length }))}</span>${icon('chevron-down')}</summary><div class="aii-reference-popover"><div class="aii-reference-heading"><strong>${esc(tr('reference'))}</strong></div>${roleTiles}${references.length?'':`<p class="aii-help">${esc(tr('referencesEmpty'))}</p>`}<div class="aii-reference-options">${check('includeBodyReferences', tr('includeBodyReferences'), draft.includeBodyReferences, { title: tr('bodyReferencesHelp') })}${select('refImageSize', tr('referenceSize'), ['match','max'].map(value => ({ value, label: tr('referenceSize_' + value) })), draft.refImageSize || 'match')}</div></div></details>${button('studio', tr('studio'), { muted: true, iconName: 'arrow-up-right', disabled: false,attrs:`title="${esc(tr('studio'))}"` })}</div>
    ${reviewRoles.length?`<span class="aii-reference-warning" title="${esc(reviewRoles.map(role=>tr('role_'+role)+' · '+tr('referenceState_'+referenceState(role))).join('\n'))}">${esc(tr('referencesNeedReview',{count:reviewRoles.length}))}</span>`:''}
    <div id="aii-character-picker" class="aii-cast-picker"${characterPickerOpen ? '' : ' hidden'}><div class="aii-picker-heading"><strong>${esc(tr('cast'))}</strong>${button('refresh', tr('refresh'), { muted: true, iconName: 'refresh-cw' })}</div>${characters.length ? `<div class="aii-cast-list">${characters.map(character => { const candidate = character.candidates?.find(item => item.assetId === character.canonicalId); return `<button type="button" data-ai-action="character" data-id="${esc(character.id)}" aria-pressed="${character.id === selected?.id}"${disabled ? ' disabled' : ''}>${candidate ? `<img src="${esc(thumbnailUrl(candidate.assetId))}" alt="" loading="lazy">` : icon('image')}<span>${esc(character.name || tr('untitled'))}</span></button>`; }).join('')}</div>` : `<div class="aii-picker-empty"><p>${esc(tr('emptyHelp'))}</p>${button('studio', tr('studio'), { iconName: 'plus', disabled: false })}</div>`}</div>
  </section>`;
}

function directionView(options, h) {
  const { draft, prompt = '' } = options, { tr, icon, esc, disabled, button, field } = h;
  return `<section class="aii-scene-card"><header class="aii-section-heading"><h2>${esc(tr('scene'))}</h2></header>
    ${draft.promptOverride?`<div class="aii-override-notice" role="status"><span>${esc(tr('promptOverrideActive'))}</span>${button('reset-prompt',tr('promptReset'),{muted:true,disabled})}</div>`:''}
    ${field('location', tr('location'), `<textarea data-ai-field="location" rows="2" maxlength="1000" placeholder="${esc(tr('locationPlaceholder'))}"${disabled ? ' disabled' : ''}>${esc(draft.location)}</textarea>`, 'aii-location-field')}
    ${field('action', tr('action'), `<textarea data-ai-field="action" rows="4" maxlength="2000" placeholder="${esc(tr('actionPlaceholder'))}"${disabled ? ' disabled' : ''}>${esc(draft.action)}</textarea>`, 'aii-action-field')}
    <section class="aii-inspiration"><h3>${esc(tr('actionExamples'))}</h3><div class="aii-activity-presets" aria-label="${esc(tr('activity'))}">${INFLUENCER_ACTION_EXAMPLES.map(item=>button('load-example',tr('example_'+item.id),{disabled:disabled||Boolean(draft.promptOverride),attrs:`data-id="${esc(item.id)}" title="${esc(item.prompt)}"`})).join('')}</div></section>
    <details class="aii-prompt" data-ai-detail="prompt"><summary>${icon('file')}<span>${esc(tr('prompt'))}</span>${draft.promptOverride ? `<span class="aii-chip">${esc(tr('promptEdit'))}</span>` : ''}</summary><div class="aii-detail-body">${field('promptOverride', tr('promptEdit'), `<textarea data-ai-field="promptOverride" data-ai-prompt rows="8" maxlength="16000" placeholder="${esc(prompt)}"${disabled ? ' disabled' : ''}>${esc(draft.promptOverride || prompt)}</textarea>`)}<p class="aii-help">${esc(tr('promptOverrideHelp'))}</p><div class="aii-inline-actions">${button('copy', tr('copy'), { iconName: 'copy', disabled: false })}${button('reset-prompt', tr('promptReset'), { muted: true, disabled: disabled || !draft.promptOverride })}</div></div></details>
  </section>`;
}

function soundView(options,h){
  const {draft}=options,{tr,esc,select,field,disabled}=h,audioMode=influencerAudioMode(draft);
  return `<section class="aii-sound-card"><header class="aii-section-heading"><h2>${esc(tr('audioMode'))}</h2></header><div class="aii-voice-row">${select('audioMode',tr('audioMode'),INFLUENCER_AUDIO_MODES.map(value=>({value,label:tr('audio_'+value)})),audioMode)}</div>${['speech','singing'].includes(audioMode)?field('dialogue',tr(audioMode==='singing'?'singingText':'speechText'),`<textarea data-ai-field="dialogue" rows="3" maxlength="2000" placeholder="${esc(tr('dialoguePlaceholder'))}"${disabled?' disabled':''}>${esc(draft.dialogue)}</textarea>`,'aii-dialogue-field'):''}<span class="aii-help">${esc(tr('audioHelp_'+audioMode))}</span></section>`;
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
  return `<section class="aii-output-card"><header class="aii-section-heading"><h2>${esc(tr('output'))}</h2></header>
    <div class="aii-output-grid">${select('dimensions', tr('resolution'), aspectOptions, aspectOptions.some(item=>item.value===dimensions)?dimensions:'')}${select('duration', tr('duration'), lengthOptions, draft.duration)}${select('output.format', tr('fileFormat'), ['mp4','webm','avi','webp'].map(value => ({ value, label: value === 'webp' ? 'Animated WebP' : value.toUpperCase() })), output.format || 'mp4')}</div>
    <div class="aii-model-summary"><div><span>${esc(recipe?.name || tr('noModel'))}</span><span class="aii-ready" data-state="${recipe?.available?'ready':'missing'}">${esc(tr(recipe?.available?'readyBadge':'modelMissing'))}</span></div><span>${esc(currentEnvironment?.name||tr('noEnvironment'))} · ${esc(recipe?.defaults?.fps||24)} FPS${actualLength?' · '+esc(tr('actualDuration',{seconds:Number(currentDuration.seconds.toFixed(3))})):''}</span></div>
    ${output.format === 'webp' && draft.generateAudio !== false ? `<p class="aii-help aii-warning">${esc(tr('webpAudioHelp'))}</p>` : ''}
    <div class="aii-folder-row">${field('output.folder', tr('saveFolder'), `<input data-ai-field="output.folder" value="${esc(output.folder || '')}" maxlength="180" placeholder="${esc(tr('folderAuto'))}"${disabled ? ' disabled' : ''}>`)}${button('browser-folder', tr('folderBrowse'), { iconName: 'folder-open' })}</div>
    <details class="aii-advanced" data-ai-detail="advanced"><summary><span>${esc(tr('advanced'))}</span><span>${esc(selectedProfile?.name || draft.samplingProfileId || 'Base')} · ${esc(selectedSteps)} ${esc(tr('steps'))}</span></summary><div class="aii-detail-body">
      <div class="aii-fixed-value"><span>${esc(tr('environment'))}</span><strong>${esc(currentEnvironment?.name||tr('noEnvironment'))}</strong></div>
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
  const rawStatus = production.status || 'ready', status = productionStatus(rawStatus);
  const active = activeStatuses.has(status), progress = Number.isFinite(production.progress) ? Math.min(100, Math.max(0, production.progress)) : null;
  const statusLabel = knownStatuses.has(status) ? tr(status) : production.message || tr('pending');
  return `<section class="aii-preview" data-ai-production aria-label="${esc(tr('result'))}"><header class="aii-section-heading"><h2>${esc(tr('result'))}</h2><div class="aii-result-tools">${videoUrl ? button('view-larger', tr('openResult'), { muted: true, disabled: false, iconName: 'scan' }) : ''}</div></header>
    <div class="aii-run-status" data-ai-run-status role="status" aria-live="polite"${active || production.error || status === 'failed' || status === 'canceled' ? '' : ' hidden'}><div><strong data-ai-status-label>${esc(statusLabel)}</strong><span data-ai-phase>${esc(production.message || production.phase || '')}</span></div><progress data-ai-progress max="100"${progress === null ? '' : ` value="${progress}"`}${active ? '' : ' hidden'} aria-label="${esc(statusLabel)}"></progress>${production.error ? `<p class="aii-error" role="alert">${esc(production.error)}</p>` : ''}</div>
    <div class="aii-video-stage" data-ai-result>${videoUrl ? `<video controls playsinline preload="metadata" src="${esc(videoUrl)}"${identifier(assetId) ? ` poster="${esc(thumbnailUrl(assetId))}"` : ''} aria-label="${esc(tr('result'))}"></video>` : `<div class="aii-result-empty">${icon('video')}<h3>${esc(tr('resultEmptyTitle'))}</h3><p>${esc(tr('resultEmptyHelp'))}</p><span class="aii-output-placeholder">${esc(options.draft?.width || 576)} × ${esc(options.draft?.height || 1024)} · ${esc(tr('seconds', { count: options.draft?.duration || '10' }))}</span></div>`}</div>
    ${videoUrl ? `<div class="aii-result-actions"><span>${esc(takeName(selectedTake,selectedIndex))}</span><a class="button" href="${esc(localUrl(selectedTake?.downloadUrl)||videoUrl)}" title="${esc(tr('download'))}" aria-label="${esc(tr('download'))}" download>${icon('download')}<span>${esc(tr('download'))}</span></a>${renderVideoEditorLink(selectedTake ? selectedTake.assetId : production.assetId)}${identifier(assetId) ? button('select-take', tr('selectResult'), { disabled: false, attrs: `data-id="${esc(assetId)}"`, iconName: 'check' }) : ''}</div>` : ''}
    ${takes.length&&options.showTakeHistory!==false ? `<section class="aii-take-history" aria-label="${esc(tr('history'))}"><div class="aii-history-heading"><h3>${esc(tr('history'))}</h3><span>${esc(takes.length)}</span></div><div class="aii-take-strip">${takes.map((take,index) => `<button type="button" data-ai-action="take" data-id="${esc(take.assetId || take.id)}" aria-pressed="${(take.assetId || take.id) === assetId}" title="${esc(takeName(take,index))}">${identifier(take.assetId) ? `<img src="${esc(localUrl(take.thumbnailUrl) || thumbnailUrl(take.assetId))}" alt="" loading="lazy">` : icon('video')}<span>${esc(takeName(take,index))}</span></button>`).join('')}</div></section>` : ''}
  </section>`;
}

export const renderInfluencerCast=options=>castView(options,helpers(options));
export const renderInfluencerSettings=options=>{const h=helpers(options);return directionView(options,h)+soundView(options,h)+outputView(options,h);};
export const renderInfluencerManualDirection=options=>directionView(options,helpers(options));
export const renderInfluencerManualMaterials=options=>`<div data-ai-cast>${renderInfluencerCast(options)}</div><div data-ai-direction>${renderInfluencerManualDirection(options)}</div>`;
export const renderInfluencerManualSettings=options=>{const h=helpers(options);return soundView(options,h)+outputView(options,h);};
export function renderInfluencerManualComposition(options){
  const {tr,icon,esc}=helpers(options),{selected,references=options.rows||[]}=options,portrait=options.row?.assetId||references.find(item=>item.role==='portrait')?.assetId||references[0]?.assetId||selected?.candidates?.find(item=>item.assetId===selected.canonicalId)?.assetId;
  return `<section class="aii-composition" data-ai-composition><header class="aii-section-heading"><h2>${esc(tr('reference'))}</h2>${selected?`<span>${esc(selected.name||tr('untitled'))}</span>`:''}</header><div class="aii-composition-stage">${identifier(portrait)?`<button type="button" data-ai-action="reference" data-id="${esc(portrait)}" title="${esc(tr('reference'))}"><img src="${esc(fileUrl(portrait))}" alt="${esc(selected?.name||tr('reference'))}"></button>`:`<div class="aii-reference-empty">${icon('image')}<span>${esc(tr('castChoose'))}</span></div>`}</div></section>`;
}
export function renderInfluencerExecution(options){
  const {tr,esc,button}=helpers(options),{error='',production={},busy=false,loading=false,readOnly=false,canGenerate=false}=options,active=activeStatuses.has(production.status);
  return `<div class="aii-execution-copy"><span data-ai-status role="status" aria-live="polite">${esc(error||(readOnly?tr('readOnly'):loading?tr('loading'):active?tr('running'):tr('takesPreserved')))}</span></div><div class="aii-execution-actions">${active?button('stop',tr('stop'),{iconName:'square',disabled:readOnly||production.status==='stopping'}):button('generate',tr(production.canResume&&!production.preparing?'resumeRequest':'generate'),{primary:true,iconName:'video',disabled:busy||loading||readOnly||!canGenerate})}</div>`;
}

export function renderInfluencerSceneList(options){
  const {tr,esc,icon,button}=helpers(options),{draft,takes=[],projection,selectedTake,canGenerate=false}=options;
  const selectedId=selectedTake?.assetId||selectedTake?.id,nodes=projection?.graph?.nodes||[],requests=nodes.filter(node=>node.kind==='video-take');
  const thumbnail=(take,index)=>`<button type="button" class="aii-take-thumbnail" data-ai-action="take" data-id="${esc(take.assetId||take.id)}" aria-pressed="${(take.assetId||take.id)===selectedId}" title="${esc(readableTakeLabel(take.label,tr('takeLabel',{count:index+1})))}">${identifier(take.assetId)?`<img src="${esc(localUrl(take.thumbnailUrl)||thumbnailUrl(take.assetId))}" alt="">`:icon('video')}<span>${esc(tr('takeLabel',{count:index+1}))}</span></button>`;
  const receipts=requests.filter(node=>!takes.some(take=>take.assetId&&take.assetId===node.assetId));
  return `<div class="aii-ribbon-heading"><h2>${esc(tr('history'))}<span>${takes.length?esc(takes.length):''}</span></h2><span>${esc(tr('seconds',{count:draft.duration}))} · ${esc(draft.width)} × ${esc(draft.height)}</span></div><div class="aii-manual-take-ribbon">${takes.map(thumbnail).join('')}${receipts.map((node,index)=>`<button type="button" class="aii-receipt-thumbnail" data-ai-action="inspect-request" data-id="${esc(node.id)}" title="${esc(node.provenance?.requestId||tr('generationRequest',{number:index+1}))}">${icon('video')}<strong>${esc(tr('generationRequest',{number:index+1}))}</strong><span class="aii-request-status" data-status="${esc(node.status)}">${esc(tr(knownStatuses.has(productionStatus(node.status))?productionStatus(node.status):'unknown'))}</span></button>`).join('')}${button('generate',tr('newTake'),{disabled:!canGenerate,iconName:'plus',attrs:`title="${esc(tr('newTake'))}"`})}${!takes.length&&!receipts.length?`<p class="aii-ribbon-empty">${esc(tr('noGenerationRequests'))}</p>`:''}</div>`;
}

export function renderInfluencerManualSummary(options){
  const {tr,esc}=helpers(options),{draft}=options,rows=[['location',draft.location],['action',draft.action],...(['speech','singing'].includes(influencerAudioMode(draft))?[[influencerAudioMode(draft)==='singing'?'singingText':'speechText',draft.dialogue]]:[])].filter(([,value])=>value?.trim());
  return `<section class="aii-manual-summary" data-ai-scene-summary><header class="aii-section-heading"><h2>${esc(tr('currentScene'))}</h2><span>${esc(tr('audio_'+influencerAudioMode(draft)))}</span></header>${rows.length?`<dl>${rows.map(([label,value])=>`<div><dt>${esc(tr(label))}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`:`<p class="aii-help">${esc(tr('sceneEmpty'))}</p>`}</section>`;
}

export function renderInfluencerWorkspace(options){
  const {tr,esc,button}=helpers(options);
  return `<div class="aii-studio aii-manual-studio"><aside class="aii-manual-materials aii-form-scroll">${renderInfluencerManualMaterials(options)}</aside><section class="aii-center"><p class="aii-recovery-warning" data-ai-recovery role="status"${options.recoveryNotice?'':' hidden'}>${esc(options.recoveryNotice||'')}</p><nav class="aii-center-views" aria-label="${esc(tr('workspaceView'))}">${button('scene-view',tr('sceneView'),{attrs:'aria-pressed="true"',disabled:false,iconName:'video'})}${button('materials-view',tr('materialsView'),{attrs:'aria-pressed="false"',disabled:false,iconName:'network'})}</nav><div class="aii-workspace" data-ai-scene-workspace><section class="aii-scene-list" data-ai-scene-list>${renderInfluencerSceneList(options)}</section><div class="aii-manual-comparison">${renderInfluencerManualComposition(options)}${renderInfluencerProduction({...options,showTakeHistory:false})}</div>${renderInfluencerManualSummary(options)}</div><section class="aii-materials" data-ai-materials hidden><div data-ai-material-map></div></section></section><aside class="aii-inspector"><div class="aii-editor aii-form-scroll" data-ai-editor>${renderInfluencerManualSettings(options)}</div><div class="aii-material-inspector" data-ai-material-inspector hidden><header><h2>${esc(tr('selectedMaterial'))}</h2>${button('scene-view',tr('sceneView'),{disabled:false})}</header><div data-ai-material-detail></div></div><footer class="aii-execution" data-ai-execution>${renderInfluencerExecution(options)}</footer></aside></div>`;
}
