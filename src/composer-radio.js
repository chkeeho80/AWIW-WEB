import { t, getLocale } from './i18n.js';
import './locales/composer-radio.js';
import { enhanceChoicePickers } from './choice-picker.js';

const STORAGE = 'awiw.composer.radio.v1';
const SPEAKERS = ['vivian','serena','uncle_fu','dylan','eric','ryan','aiden','ono_anna','sohee'];
const tr = (key, values) => t(`composerRadio.${key}`, values);
const clone = value => JSON.parse(JSON.stringify(value));
const active = value => ['queued','running'].includes(value?.status);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const id = () => globalThis.crypto.randomUUID();
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);
const bounded = (value, maximum, fallback = '') => typeof value === 'string' ? value.slice(0, maximum) : fallback;
const defaults = () => ({model:'',language:getLocale() === 'ko' ? 'Korean' : 'English',cast:[{id:id(),name:getLocale() === 'ko' ? '해설' : 'Narrator',speaker:getLocale() === 'ko' ? 'sohee' : 'ryan',instruct:''}],lines:[],seed:0,format:'flac',folder:'',background:null});

export function restoreRadioDraft(value) {
  const draft = defaults();
  if (!object(value)) return draft;
  draft.model = bounded(value.model,500);
  if (['Korean','English'].includes(value.language)) draft.language = value.language;
  draft.folder = bounded(value.folder,180);
  if (Number.isSafeInteger(value.seed) && value.seed >= 0) draft.seed = value.seed;
  if (['flac','mp3','wav','opus'].includes(value.format)) draft.format = value.format;
  const ids = new Set();
  if (Array.isArray(value.cast) && value.cast.length) draft.cast = value.cast.slice(0,8).filter(object).map(character => {
    const nextId = validId(character.id) && !ids.has(character.id) ? character.id : id(); ids.add(nextId);
    return {id:nextId,name:bounded(character.name,60),speaker:bounded(character.speaker,100,draft.language === 'Korean' ? 'sohee' : 'ryan'),instruct:bounded(character.instruct,500)};
  });
  if (!draft.cast.length) draft.cast = defaults().cast;
  const lineIds = new Set();
  if (Array.isArray(value.lines)) draft.lines = value.lines.slice(0,60).filter(object).map(line => {
    const nextId = validId(line.id) && !lineIds.has(line.id) ? line.id : id(); lineIds.add(nextId);
    return {id:nextId,castId:bounded(line.castId,80),text:bounded(line.text,1000),pause:Number.isFinite(line.pause) && line.pause >= 0 && line.pause <= 5 ? line.pause : .4};
  });
  if (object(value.background) && typeof value.background.assetId === 'string' && value.background.assetId) draft.background = {assetId:bounded(value.background.assetId,80),volumeDb:Number.isFinite(value.background.volumeDb) && value.background.volumeDb >= -60 && value.background.volumeDb <= 0 ? value.background.volumeDb : -18,loop:value.background.loop !== false};
  return draft;
}

export function safeRadioMediaUrl(value, gallery = false) {
  if (typeof value !== 'string' || !value.startsWith(gallery ? '/api/gallery/images/' : '/api/comfy/') || /[\\\u0000-\u001f]/.test(value)) return '';
  try { const parsed = new URL(value,'http://localhost'); return parsed.origin === 'http://localhost' && parsed.pathname.startsWith(gallery ? '/api/gallery/images/' : '/api/comfy/') ? value : ''; } catch { return ''; }
}

export function createRadioComposer({escapeHtml,icon = () => '',toast = () => {},navigate = () => {},openWorkflow = () => {},fetcher = (...args) => fetch(...args),storage,pollMs = 2000} = {}) {
  if (storage === undefined) try { storage = globalThis.localStorage; } catch { storage = null; }
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g,char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char])));
  let saved; try { saved = JSON.parse(storage?.getItem(STORAGE) || 'null'); } catch {}
  const state = {draft:restoreRadioDraft(saved?.draft),title:bounded(saved?.title,160),premise:bounded(saved?.premise,2000),targetSeconds:Number.isFinite(saved?.targetSeconds) && saved.targetSeconds >= 15 && saved.targetSeconds <= 300 ? saved.targetSeconds : 90,environmentId:bounded(saved?.environmentId,100),environments:[],catalog:null,loading:true,starting:false,submitting:false,uncertain:false,releasing:false,canceling:false,error:'',historyError:'',storageError:!storage?.setItem,jobs:[],selectedId:'',selected:null,aiReady:false,aiChecking:true,aiRun:null,aiSource:bounded(saved?.aiRequest?.source,200000),aiRequestId:bounded(saved?.aiRequest?.id,100),aiError:'',aiSubmitting:false,aiReplace:false,undo:null,picker:false,pickerLoading:false,pickerError:'',audioAssets:[],audioQuery:'',backgroundName:bounded(saved?.backgroundName,300) || bounded(saved?.draft?.background?.filename,300),backgroundUrl:'',backgroundError:''};
  let host,controller,timer,searchTimer,epoch=0,checking=false,polling=false,aiPolling=false,readNumber=0,pickerRead=0,backgroundRead=0;
  let contextHtml='',choicesHtml='',historyHtml='',aiHtml='',mediaKey='',actionsHtml='',backgroundKey='';
  const env = () => state.environments.find(item => item.id === state.environmentId);
  const route = suffix => `/api/comfy/environments/${encodeURIComponent(state.environmentId)}${suffix}`;
  const status = job => tr(['queued','running','complete','failed','canceled'].includes(job?.status) ? job.status : 'unknown');
  const speakers = () => Array.isArray(state.catalog?.speakers) && state.catalog.speakers.length ? state.catalog.speakers.map(value => typeof value === 'string' ? {id:value,label:tr('speaker_'+value)} : value) : SPEAKERS.map(value => ({id:value,label:tr('speaker_'+value)}));
  const formats = () => state.catalog?.formats?.length ? state.catalog.formats : ['flac','mp3'];
  const source = () => JSON.stringify({title:state.title,premise:state.premise,targetSeconds:state.targetSeconds,language:state.draft.language,cast:state.draft.cast,lines:state.draft.lines});
  state.aiVersion=0;state.aiModels=[];state.aiModelId=bounded(saved?.aiModelId,120);state.aiMode=['ideas','script','polish','performance'].includes(saved?.aiRequest?.kind) ? saved.aiRequest.kind : 'script';state.aiLineIds=Array.isArray(saved?.aiRequest?.lineIds) ? saved.aiRequest.lineIds.filter(validId) : [];state.polishInstruction=bounded(saved?.polishInstruction,1000);state.performanceInstruction=bounded(saved?.performanceInstruction,1000);
  const aiModelName = modelId => state.aiModels.find(model=>model.id===modelId)?.name || modelId;
  const aiKind = () => state.aiRun?.kind || state.aiMode;
  const aiSourceFor = kind => ['polish','performance'].includes(kind) ? JSON.stringify({source:source(),instruction:state[kind+'Instruction']}) : source();
  const terminalAi = () => ['complete','failed','canceled','interrupted'].includes(state.aiRun?.status);
  const aiCandidates = () => Array.isArray(state.aiRun?.candidates) ? state.aiRun.candidates : state.aiRun?.candidate ? [state.aiRun.candidate] : [];
  const candidateId = (candidate,index) => validId(candidate.id) ? candidate.id : 'legacy-'+index;
  const writingValid = () => Number.isFinite(state.targetSeconds) && state.targetSeconds>=15 && state.targetSeconds<=300 && state.draft.cast.every(character=>character.name.trim()) && new Set(state.draft.cast.map(character=>character.name.trim().toLowerCase())).size===state.draft.cast.length;
  const dialogueValid = () => state.draft.lines.length>0 && spokenCount()<=12000 && state.draft.lines.every(line=>line.text.trim() && state.draft.cast.some(character=>character.id===line.castId) && Number.isFinite(line.pause) && line.pause>=0 && line.pause<=5);
  const spokenCount = () => state.draft.lines.reduce((count,line)=>count+line.text.trim().length,0);
  const generationBlocker = () => {
    if(state.submitting)return 'submitting';
    if(state.uncertain)return 'generationUncertain';
    if(state.starting)return 'starting';
    if(state.loading)return 'generationChecking';
    if(!state.environmentId || !state.catalog?.ready)return 'generationSpeechNeeded';
    if(!state.catalog.models?.includes(state.draft.model))return 'generationModelNeeded';
    if(!(state.catalog.languages || ['Korean','English']).includes(state.draft.language))return 'generationLanguageNeeded';
    if(!formats().includes(state.draft.format))return 'generationFormatNeeded';
    if(!state.draft.cast.length || new Set(state.draft.cast.map(character=>character.name.trim().toLowerCase())).size!==state.draft.cast.length || state.draft.cast.some(character=>!character.name.trim() || !speakers().some(voice=>voice.id===character.speaker)))return 'generationCastNeeded';
    if(!state.draft.lines.length)return 'generationDialogueNeeded';
    if(spokenCount()>12000)return 'textLimit';
    if(!dialogueValid())return 'generationDialogueIncomplete';
    if(state.draft.background && state.catalog.backgroundSupported===false)return 'backgroundSetup';
    if(!Number.isSafeInteger(state.draft.seed) || state.draft.seed<0)return 'generationSeedNeeded';
    return '';
  };
  const ready = () => !generationBlocker();
  const button = (action,label,disabled=false,value) => `<button type="button" class="button" data-cr-action="${action}"${disabled ? ' disabled' : ''}${value !== undefined ? ` data-value="${esc(value)}"` : ''}>${esc(label)}</button>`;
  const option = (value,label,selected) => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
  const request = async (url,body,signal=controller?.signal) => {
    const own=epoch,response=await fetcher(url,{signal,method:body === undefined ? 'GET' : 'POST',headers:body === undefined ? {} : {'Content-Type':'application/json','X-AWIW-Request':'1'},...(body === undefined ? {} : {body:JSON.stringify(body)})}),data=await response.json();
    if (own !== epoch) throw new DOMException('Radio workspace changed.','AbortError');
    if (!response.ok) throw Object.assign(new Error(data.error?.message || tr('connectionError')),{statusCode:response.status});
    return data;
  };
  function persist() {
    if(state.undo && state.undo.after!==source())state.undo=null;
    try { if (!storage?.setItem) throw new Error('Storage unavailable'); storage.setItem(STORAGE,JSON.stringify({draft:state.draft,title:state.title,premise:state.premise,targetSeconds:state.targetSeconds,environmentId:state.environmentId,backgroundName:state.backgroundName,aiModelId:state.aiModelId,polishInstruction:state.polishInstruction,performanceInstruction:state.performanceInstruction,aiRequest:{id:state.aiRequestId,source:state.aiSource,lineIds:state.aiLineIds,kind:state.aiMode}})); state.storageError=false; } catch { state.storageError=true; }
    const label=host?.querySelector('[data-cr-storage]'); if(label){label.textContent=tr(state.storageError ? 'storageError' : 'local');label.dataset.state=state.storageError ? 'error' : 'saved';}
  }
  function castMarkup() {
    return state.draft.cast.map(character => `<section class="cr-character" data-cr-character="${esc(character.id)}"><div class="cr-two"><label class="field"><span>${tr('characterName')}</span><input data-cr-cast-field="name" data-id="${esc(character.id)}" value="${esc(character.name)}" maxlength="60" required></label><label class="field"><span>${tr('voice')}</span><select data-cr-cast-field="speaker" data-id="${esc(character.id)}">${!speakers().some(voice => voice.id === character.speaker) ? option(character.speaker,`${character.speaker} · ${tr('unavailable')}`,character.speaker) : ''}${speakers().map(voice => option(voice.id,tr('speaker_'+voice.id).startsWith('composerRadio.') ? voice.label || voice.id : tr('speaker_'+voice.id),character.speaker)).join('')}</select></label></div><label class="field"><span>${tr('direction')}</span><input data-cr-cast-field="instruct" data-id="${esc(character.id)}" maxlength="500" value="${esc(character.instruct)}" placeholder="${esc(tr('directionPlaceholder'))}"></label><div class="cr-actions">${button('remove-cast',tr('removeCast'),state.draft.cast.length === 1 || state.draft.lines.some(line => line.castId === character.id),character.id)}</div></section>`).join('');
  }
  function linesMarkup() {
    return state.draft.lines.length ? state.draft.lines.map((line,index) => `<section class="cr-line" data-cr-line="${esc(line.id)}"><div class="cr-line-heading"><strong>${tr('line',{number:index+1})}</strong><div class="cr-line-actions">${button('line-up',tr('up'),index === 0,line.id)}${button('line-down',tr('down'),index === state.draft.lines.length-1,line.id)}${button('ai-polish-line',tr('aiPolishLine'),false,line.id)}${button('remove-line',tr('removeLine'),false,line.id)}</div></div><div class="cr-line-meta"><label class="field"><span>${tr('character')}</span><select data-cr-line-field="castId" data-id="${esc(line.id)}">${!state.draft.cast.some(character => character.id === line.castId) ? option(line.castId,tr('character'),line.castId) : ''}${state.draft.cast.map(character => option(character.id,character.name || tr('character'),line.castId)).join('')}</select></label><label class="field"><span>${tr('pause')}</span><input type="number" data-cr-line-field="pause" data-id="${esc(line.id)}" value="${esc(line.pause)}" min="0" max="5" step="0.1" required></label></div><label class="field"><span class="sr-only">${tr('lineText')} ${index+1}</span><textarea data-cr-line-field="text" data-id="${esc(line.id)}" maxlength="1000" rows="2" placeholder="${esc(tr('linePlaceholder'))}" required>${esc(line.text)}</textarea></label><div data-cr-line-ai="${esc(line.id)}"></div></section>`).join('') : `<p class="cr-muted">${tr('emptyScript')}</p>`;
  }
  function render() {
    return `<section class="cr-workspace"><header class="cr-toolbar"><div class="cr-context" data-cr-context></div><div class="cr-generate-controls"><span class="cr-muted" id="radio-generation-reason" data-cr-generate-reason role="status"></span>${button('show-dialogue',tr('showDialogue'))}<button type="button" class="button primary" data-cr-generate aria-describedby="radio-generation-reason">${tr('generate')}</button></div></header><div class="cr-scroll"><div class="cr-note" data-cr-note></div><form class="cr-columns"><div class="cr-author"><section class="cr-card"><div class="cr-heading"><h2><span class="cr-step">1</span>${tr('idea')}</h2></div><label class="field"><span>${tr('projectTitle')}</span><input data-cr-author="title" value="${esc(state.title)}" maxlength="160" placeholder="${esc(tr('titlePlaceholder'))}"></label><label class="field"><span>${tr('examples')}</span><select data-cr-example><option value="">${tr('examples')}</option>${['Station','Radio','Shop'].map(value => option(value,tr('example'+value),'')).join('')}</select></label><p class="cr-muted">${tr('exampleHelp')}</p><label class="field"><span>${tr('premise')}</span><textarea data-cr-author="premise" rows="3" maxlength="2000" placeholder="${esc(tr('premisePlaceholder'))}">${esc(state.premise)}</textarea></label><div class="cr-two"><label class="field"><span>${tr('language')}</span><select data-cr-field="language">${['Korean','English'].map(value => option(value,tr(value),state.draft.language)).join('')}</select></label><label class="field"><span>${tr('targetSeconds')}</span><input type="number" data-cr-author="targetSeconds" min="15" max="300" step="1" value="${esc(state.targetSeconds)}" required></label></div><p class="cr-muted">${tr('durationHelp')}</p><div class="cr-ai" data-cr-ai></div></section><section class="cr-card" data-cr-dialogue><div class="cr-heading"><h2 tabindex="-1" data-cr-dialogue-heading><span class="cr-step">2</span>${tr('script')}</h2>${button('add-line',tr('addLine'),state.draft.lines.length >= 60)}</div><div class="cr-ai" data-cr-script-ai></div><p class="cr-muted">${tr('scriptLimit')}</p><div class="cr-ai-tools"><label class="field"><span>${tr('polishInstruction')}</span><input data-cr-ai-input="polishInstruction" value="${esc(state.polishInstruction)}" maxlength="1000" placeholder="${esc(tr('polishPlaceholder'))}"></label><div class="cr-actions">${button('ai-polish',tr('aiPolishAll'))}</div><div data-cr-polish-ai></div></div><p class="cr-muted" data-cr-summary></p><p class="cr-error" data-cr-script-error role="status"></p><div class="cr-lines" data-cr-lines>${linesMarkup()}</div><span class="cr-save" data-cr-storage></span></section></div><aside class="cr-side"><section class="cr-card"><div class="cr-heading"><h2>${tr('listen')}</h2>${button('library',tr('library'))}</div><div data-cr-active></div><div class="cr-preview" data-cr-preview></div><div class="cr-actions" data-cr-result-actions></div><p class="cr-error" data-cr-history-error role="status"></p><details data-cr-result-details hidden><summary>${tr('resultSettings')}</summary><pre class="cr-result-settings" data-cr-result-settings></pre></details></section><section class="cr-card"><div class="cr-heading"><h2><span class="cr-step">3</span>${tr('cast')}</h2>${button('add-cast',tr('addCast'),state.draft.cast.length >= 8)}</div><p class="cr-muted">${tr('castHelp')}</p><div class="cr-ai-tools"><label class="field"><span>${tr('performanceInstruction')}</span><input data-cr-ai-input="performanceInstruction" value="${esc(state.performanceInstruction)}" maxlength="1000" placeholder="${esc(tr('performancePlaceholder'))}"></label><div class="cr-actions">${button('ai-performance',tr('aiPerformance'))}</div><div data-cr-performance-ai></div></div><div class="cr-cast" data-cr-cast>${castMarkup()}</div><p class="cr-muted">${tr('voiceHelp')}</p></section><section class="cr-card"><h2>${tr('background')}</h2><p class="cr-muted">${tr('backgroundHelp')}</p><div data-cr-background></div><div data-cr-picker></div></section><section class="cr-card"><h2>${tr('options')}</h2><div data-cr-model-options></div><label class="field"><span>${tr('folder')}</span><input data-cr-field="folder" maxlength="180" value="${esc(state.draft.folder)}" placeholder="${esc(tr('folderPlaceholder'))}"></label><p class="cr-muted">${tr('folderHelp')}</p><small class="cr-muted" data-cr-output-location></small><details><summary>${tr('advanced')}</summary><label class="field"><span>${tr('seed')}</span><input data-cr-field="seed" type="number" min="0" max="${Number.MAX_SAFE_INTEGER}" step="1" value="${esc(state.draft.seed)}" required></label></details></section><section class="cr-card"><h2>${tr('history')}</h2><div class="cr-history" data-cr-history></div></section></aside></form></div></section>`;
  }
  function enhance() { if(host)enhanceChoicePickers(host,{selector:'select[data-cr-example],select[data-cr-field],select[data-cr-cast-field],select[data-cr-line-field],select[data-cr-environment],select[data-cr-ai-model]',signal:controller.signal}); }
  function paintToolbar() {
    if(!host)return;
    const context=`${state.environments.length > 1 ? `<label>${tr('environment')}<select data-cr-environment>${state.environments.map(item => option(item.id,item.name,state.environmentId)).join('')}</select></label>` : `<span class="cr-muted">${tr('environment')}</span><strong>${esc(env()?.name || '—')}</strong>`}${state.catalog?.ready ? `<span class="cr-ready">${tr('ready')}</span>` : ''}${button('refresh',tr('refresh'),state.loading)}${button('launcher',tr('launcher'))}${button('release',tr(state.releasing ? 'releasing' : 'release'),state.releasing || state.jobs.some(active) || !state.catalog?.ready)}`;
    if(context!==contextHtml){host.querySelector('[data-cr-context]').innerHTML=context;contextHtml=context;enhance();}
    const blocker=generationBlocker(),generate=host.querySelector('[data-cr-generate]');generate.disabled=!!blocker;const label=tr(state.submitting ? 'submitting' : 'generate');if(generate.textContent!==label)generate.textContent=label;
    const reason=host.querySelector('[data-cr-generate-reason]');reason.textContent=blocker ? tr(blocker) : tr('generationReady',{lines:state.draft.lines.length});
    generate.title=reason.textContent;host.querySelector('[data-cr-action=show-dialogue]').hidden=!['generationDialogueNeeded','generationDialogueIncomplete','textLimit'].includes(blocker);
    let note='';if(state.error)note=`<p class="cr-error" role="alert">${esc(state.error)}</p>${state.uncertain ? `<div class="cr-actions">${button('reconnect',tr('reconnect'))}</div>` : ''}`;
    else if(!state.loading && !state.catalog?.ready)note=`<strong>${tr(state.catalog ? 'setup' : 'offline')}</strong><p>${esc(state.catalog?.reason || tr('manualHelp'))}</p><div class="cr-actions">${state.environmentId ? button('start',tr(state.starting ? 'starting' : 'start'),state.starting) : ''}${button('launcher',tr('launcher'))}${button('hub',tr('model'))}</div>`;
    const slot=host.querySelector('[data-cr-note]');if(slot.innerHTML!==note)slot.innerHTML=note;
  }
  function paintChoices() {
    if(!host)return;
    const models=state.catalog?.models || [],selected=state.draft.model,available= models.includes(selected);
    const markup=`<label class="field"><span>${tr('model')}</span><select data-cr-field="model">${!selected ? option('',tr('chooseModel'),'') : !available ? option(selected,`${selected} · ${tr('unavailable')}`,selected) : ''}${models.map(value => option(value,value,selected)).join('')}</select></label><label class="field"><span>${tr('format')}</span><select data-cr-field="format">${!formats().includes(state.draft.format) ? option(state.draft.format,`${state.draft.format.toUpperCase()} · ${tr('unavailable')}`,state.draft.format) : ''}${formats().map(value => option(value,value.toUpperCase(),state.draft.format)).join('')}</select></label>`;
    if(markup!==choicesHtml){host.querySelector('[data-cr-model-options]').innerHTML=markup;choicesHtml=markup;enhance();}
    const location=state.catalog?.outputLocation || state.catalog?.options?.output;host.querySelector('[data-cr-output-location]').textContent=typeof location === 'string' ? location : location?.root || '';
  }
  function paintAuthorStructure({cast=false,lines=false}={}) {
    if(!host)return;
    if(cast)host.querySelector('[data-cr-cast]').innerHTML=castMarkup();
    if(lines)host.querySelector('[data-cr-lines]').innerHTML=linesMarkup();
    host.querySelector('[data-cr-summary]').textContent=tr('lineSummary',{lines:state.draft.lines.length,characters:state.draft.cast.length})+' · '+tr('textCount',{count:spokenCount()});
    host.querySelector('[data-cr-script-error]').textContent=spokenCount()>12000 ? tr('textLimit') : '';
    for(const control of host.querySelectorAll('[data-cr-action=remove-cast]'))control.disabled=state.draft.cast.length===1 || state.draft.lines.some(line=>line.castId===control.dataset.value);
    host.querySelector('[data-cr-action=add-cast]').disabled=state.draft.cast.length>=8;host.querySelector('[data-cr-action=add-line]').disabled=state.draft.lines.length>=60;enhance();paintToolbar();
  }
  function previewAi(candidate,index,kind,stale) {
    const key=candidateId(candidate,index),names=new Map((kind==='ideas' ? candidate.cast || [] : state.draft.cast).map(character=>[character.id,character.name]));
    const writerId=state.aiRun?.input?.modelId || state.aiRun?.modelId || '';
    const writer=writerId ? `<small class="cr-muted" data-cr-written-by="${esc(writerId)}" title="${esc(writerId)}">${esc(tr('writtenBy',{name:aiModelName(writerId)}))}</small>` : '';
    const applied=state.aiApplied?.id===key && state.aiApplied.source===aiSourceFor(kind);
    const baselineCast=Array.isArray(state.aiRun?.input?.cast) ? state.aiRun.input.cast : state.draft.cast,baselineLines=Array.isArray(state.aiRun?.input?.currentLines) ? state.aiRun.input.currentLines : state.draft.lines;
    let body='';
    if(kind==='ideas')body=`<p class="cr-ai-plot">${esc(candidate.premise || '')}</p><ul class="cr-ai-cast-list">${(candidate.cast || []).map(character=>`<li><strong>${esc(character.name)}</strong><span>${esc(tr('speaker_'+character.speaker))}</span>${character.instruct ? `<small>${esc(character.instruct)}</small>` : ''}</li>`).join('')}</ul><p class="cr-muted">${tr('aiStoryEffects')}</p>`;
    else if(kind==='performance')body=`<ul class="cr-ai-changes">${(candidate.cast || []).map(character=>{const previous=baselineCast.find(value=>value.id===character.id);return `<li><strong>${esc(previous?.name || character.name || tr('character'))}</strong><small>${esc(previous?.instruct || tr('notSet'))} → ${esc(character.instruct || tr('notSet'))}</small></li>`;}).join('')}${(candidate.pauses || []).map(value=>{const line=baselineLines.find(item=>item.id===value.lineId),number=baselineLines.indexOf(line)+1;return `<li><strong>${esc(tr('line',{number}))}</strong><small>${esc(line?.text || '')}</small><span>${esc(line?.pause ?? '—')} → ${esc(value.pause)} ${tr('seconds')}</span></li>`;}).join('')}</ul>`;
    else body=`<pre>${esc((candidate.lines || []).map(line=>`${names.get(line.castId) || tr('character')}: ${line.text}`).join('\n\n'))}</pre>${kind==='polish' ? `<p class="cr-muted">${tr('aiPolishEffects')}</p>` : `<p class="cr-muted">${tr('aiScriptEffects')}</p>`}`;
    const label=kind==='ideas' ? 'aiUseStory' : kind==='performance' ? 'aiUsePerformance' : kind==='polish' ? 'aiUsePolish' : 'aiUse';
    const replaceLabel=kind==='ideas' ? 'aiReplaceStory' : kind==='performance' ? 'aiReplacePerformance' : kind==='polish' ? 'aiReplacePolish' : 'aiReplace';
    const warning=kind==='ideas' && state.draft.lines.length ? 'aiStoryReplace' : 'aiStale';
    return `<article class="cr-ai-preview" data-cr-candidate="${esc(key)}"><div class="cr-heading"><strong>${esc(candidate.label || tr('aiCandidate',{number:index+1}))}</strong><span class="cr-muted">${index+1} / ${aiCandidates().length}</span></div>${candidate.title ? `<h3>${esc(candidate.title)}</h3>` : ''}${candidate.summary ? `<p class="cr-muted">${esc(candidate.summary)}</p>` : ''}${writer}${body}${!applied && (stale || kind==='ideas' && state.draft.lines.length) ? `<p class="cr-ai-warning">${tr(warning)}</p>` : ''}<div class="cr-actions">${applied ? `<span class="cr-ready">${tr('aiAlreadyApplied')}</span>` : state.aiReplace===key ? button('ai-replace',tr(replaceLabel),false,key)+button('ai-keep',tr('aiKeep')) : button('ai-use',tr(label),false,key)}</div></article>`;
  }
  function paintAi() {
    if(!host)return;
    const kind=aiKind(),candidates=aiCandidates(),stale=state.aiSource && state.aiSource!==aiSourceFor(kind),busy=state.aiSubmitting || active(state.aiRun),enabled=state.aiReady && state.aiVersion>=2 && !busy;
    const modelChoice=state.aiModels.length>1 ? `<label class="cr-ai-model"><span>${tr('writingAi')}</span><select data-cr-ai-model${busy ? ' disabled' : ''}>${state.aiModels.map(model=>option(model.id,model.name || model.id,state.aiModelId)).join('')}</select></label>` : state.aiModels.length===1 ? `<span class="cr-ai-model"><span>${tr('writingAi')}</span><strong data-cr-ai-model-name>${esc(aiModelName(state.aiModelId))}</strong></span>` : '';
    const progress=`${tr('aiWorking')}${Number.isFinite(state.aiRun?.completedStages) && Number.isFinite(state.aiRun?.totalStages) ? ` ${state.aiRun.completedStages} / ${state.aiRun.totalStages}` : ''}`;
    const stopped=terminalAi() && state.aiRun.status!=='complete' ? `<p class="cr-ai-warning">${tr(candidates.length ? 'aiPartial' : 'aiStopped')}</p>` : '';
    let markup=`<p class="cr-muted">${tr(state.aiChecking ? 'aiChecking' : state.aiReady && state.aiVersion<2 ? 'aiUpdateNeeded' : state.aiReady ? 'aiReady' : 'aiOffline')}</p><div class="cr-actions cr-ai-controls">${modelChoice}${button('ai-ideas',tr('aiIdeas'),!enabled || !writingValid())}${busy && state.aiRun?.id && kind==='ideas' ? button('ai-cancel',tr('aiCancel')) : button('ai-refresh',tr('aiRefresh'),state.aiChecking)}${!state.aiReady ? button('ai-setup',tr('aiSetup')) : ''}${state.undo && kind!=='script' ? button('undo',tr('aiUndo')) : ''}</div>${busy && kind==='ideas' ? `<p class="cr-muted" role="status">${progress}</p>` : ''}${state.aiError && kind==='ideas' ? `<p class="cr-error" role="status">${esc(state.aiError)}</p>` : ''}`;
    if(kind==='ideas'){
      markup+=stopped;
      if(terminalAi()){
        const previews=`<div class="cr-ai-candidates">${candidates.map((candidate,index)=>previewAi(candidate,index,kind,stale)).join('')}</div>`;
        markup+=state.aiApplied?.source===aiSourceFor(kind) ? `<details data-cr-story-suggestions><summary>${tr('aiReviewStories')}</summary>${previews}</details>` : previews;
      }
    }
    if(markup!==aiHtml){const slot=host.querySelector('[data-cr-ai]'),top=slot.scrollTop;slot.innerHTML=markup;slot.scrollTop=top;aiHtml=markup;enhance();}
    const scriptSlot=host.querySelector('[data-cr-script-ai]');
    let scriptMarkup=`<p class="cr-muted">${esc(tr(!state.premise.trim() ? 'aiDialogueNeedsStory' : !state.draft.lines.length ? 'aiDialogueNext' : 'aiDialogueHelp',{title:state.title || tr('titlePlaceholder')}))}</p><div class="cr-actions">${button('ai-write',tr('aiDialogueWrite'),!enabled || !state.premise.trim() || !writingValid())}${busy && kind==='script' && state.aiRun?.id ? button('ai-cancel',tr('aiCancel')) : ''}${state.undo && kind==='script' ? button('undo',tr('aiUndo')) : ''}</div>`;
    if(!state.aiReady || state.aiReady && state.aiVersion<2)scriptMarkup+=`<p class="cr-muted">${tr(state.aiChecking ? 'aiChecking' : state.aiReady ? 'aiUpdateNeeded' : 'aiOffline')}</p>`;
    if(kind==='script'){
      scriptMarkup+=(busy ? `<p class="cr-muted" role="status">${progress}</p>` : '')+(state.aiError ? `<p class="cr-error" role="status">${esc(state.aiError)}</p>` : '')+stopped;
      if(terminalAi()){
        const previews=`<div class="cr-ai-candidates">${candidates.map((candidate,index)=>previewAi(candidate,index,kind,stale)).join('')}</div>`;
        scriptMarkup+=state.aiApplied?.source===aiSourceFor(kind) ? `<details data-cr-script-suggestions><summary>${tr('aiReviewScripts')}</summary>${previews}</details>` : previews;
      }
    }
    if(scriptSlot.innerHTML!==scriptMarkup)scriptSlot.innerHTML=scriptMarkup;
    const localPolish=kind==='polish' && state.aiLineIds.length===1 ? [...host.querySelectorAll('[data-cr-line-ai]')].find(slot=>slot.dataset.crLineAi===state.aiLineIds[0]) : null;
    const localStatus=busy ? `<p class="cr-muted" role="status">${tr('aiWorking')}</p>${state.aiRun?.id ? `<div class="cr-actions">${button('ai-cancel',tr('aiCancel'))}</div>` : ''}` : state.aiError ? `<p class="cr-error" role="status">${esc(state.aiError)}</p>` : '';
    for(const type of ['polish','performance']){
      const slot=host.querySelector(`[data-cr-${type}-ai]`),content=kind===type && !(type==='polish' && localPolish) ? localStatus+(terminalAi() ? candidates.map((candidate,index)=>previewAi(candidate,index,kind,stale)).join('') : '') : '';
      if(slot.innerHTML!==content)slot.innerHTML=content;
    }
    for(const slot of host.querySelectorAll('[data-cr-line-ai]')){const content=slot===localPolish ? localStatus+(terminalAi() ? candidates.map((candidate,index)=>previewAi(candidate,index,kind,stale)).join('') : '') : '';if(slot.innerHTML!==content)slot.innerHTML=content;}
    for(const control of host.querySelectorAll('[data-cr-action=ai-polish],[data-cr-action=ai-performance]'))control.disabled=!enabled || !dialogueValid() || !writingValid();
    for(const control of host.querySelectorAll('[data-cr-action=ai-polish-line]')){const line=state.draft.lines.find(value=>value.id===control.dataset.value);control.disabled=!enabled || !line?.text.trim() || !state.draft.cast.some(character=>character.id===line.castId) || !writingValid();}
  }
  async function checkAi() {
    state.aiChecking=true;paintAi();const own=epoch;
    try {const value=await request('/api/radio/ai/status');state.aiReady=value.runtime?.ready === true || value.ready === true;state.aiVersion=Number.isInteger(value.assistantVersion) ? value.assistantVersion : 0;const models=Array.isArray(value.runtime?.models) ? value.runtime.models : [];state.aiModels=models.filter(model=>model?.installed===true && typeof model.id==='string' && /^[A-Za-z0-9_-]{1,120}$/.test(model.id)).map(model=>({id:model.id,name:bounded(model.name,200,model.id)}));if(!state.aiModels.some(model=>model.id===state.aiModelId)){const defaults=value.runtime?.selectedModelIds || value.runtime?.defaultModelIds || [];state.aiModelId=defaults.find(id=>state.aiModels.some(model=>model.id===id)) || state.aiModels[0]?.id || '';}persist();const restored=state.aiRequestId && (value.runs || []).find(run=>run.id===state.aiRequestId);if(restored)state.aiRun=restored;if(state.aiRequestId)await pollAi();}
    catch(error){if(own===epoch && error.name!=='AbortError'){state.aiReady=false;state.aiVersion=0;state.aiError=error.message;}}
    finally{if(own===epoch){state.aiChecking=false;paintAi();}}
  }
  async function pollAi() {
    if(!host || !state.aiRequestId || aiPolling)return;aiPolling=true;const own=epoch;
    const requestId=state.aiRequestId;
    try{const value=await request('/api/radio/ai/runs/'+encodeURIComponent(requestId));if(requestId!==state.aiRequestId)return;state.aiRun=value.run || value;state.aiError=state.aiRun.error?.message || state.aiRun.error || '';paintAi();}
    catch(error){if(own===epoch && error.name!=='AbortError'){state.aiError=error.message;paintAi();}}
    finally{if(own===epoch)aiPolling=false;}
  }
  async function writeAi(kind='script',lineId='') {
    if(state.aiSubmitting || active(state.aiRun) || !state.aiReady || state.aiVersion<2 || !writingValid())return;
    if(kind==='script' && !state.premise.trim())return;
    const currentLines=['polish','performance'].includes(kind) ? state.draft.lines.filter(line=>!lineId || line.id===lineId) : [];
    if(['polish','performance'].includes(kind) && (!currentLines.length || currentLines.some(line=>!line.text.trim() || !state.draft.cast.some(character=>character.id===line.castId))))return;
    const body=clone({kind,modelId:state.aiModelId,premise:state.premise,title:state.title,language:state.draft.language,targetSeconds:state.targetSeconds,cast:state.draft.cast,currentLines,instruction:kind==='polish' ? state.polishInstruction : kind==='performance' ? state.performanceInstruction : ''});
    state.aiSubmitting=true;state.aiError='';state.aiReplace=false;state.aiApplied=null;state.aiRun=null;state.aiRequestId='';state.aiMode=kind;state.aiSource=aiSourceFor(kind);state.aiLineIds=currentLines.map(line=>line.id);const own=epoch;persist();paintAi();if(kind==='script')showDialogue();
    try{const value=await request('/api/radio/ai/runs',body);state.aiRun=value.run || value;state.aiRequestId=state.aiRun.id || '';persist();if(state.aiRequestId)await pollAi();}
    catch(error){if(own===epoch && error.name!=='AbortError'){state.aiError=error.message;}}
    finally{if(own===epoch){state.aiSubmitting=false;paintAi();}}
  }
  function applyAi(value='',force=false) {
    const candidates=aiCandidates(),index=candidates.findIndex((candidate,index)=>candidateId(candidate,index)===value),candidate=candidates[index>=0 ? index : !value ? 0 : -1],kind=aiKind();
    if(!terminalAi() || !object(candidate))return;
    const key=candidateId(candidate,index>=0 ? index : 0),stale=state.aiSource!==aiSourceFor(kind),needsConfirm=stale || kind==='ideas' && state.draft.lines.length || kind==='script' && state.aiRun.kind && state.draft.lines.length;
    if(needsConfirm && !force){state.aiReplace=key;paintAi();return;}
    const before={draft:clone(state.draft),title:state.title,premise:state.premise,targetSeconds:state.targetSeconds};
    let nextCast=clone(state.draft.cast),nextLines=clone(state.draft.lines),nextTitle=state.title,nextPremise=state.premise;
    const validLines=lines=>Array.isArray(lines) && lines.length>0 && lines.length<=60 && new Set(lines.map(line=>line.id)).size===lines.length && lines.every(line=>validId(line.id) && typeof line.text==='string' && line.text.trim() && line.text.length<=1000 && nextCast.some(character=>character.id===line.castId)) && lines.reduce((sum,line)=>sum+line.text.length,0)<=12000;
    if(kind==='ideas'){
      if(typeof candidate.premise!=='string' || !candidate.premise.trim() || candidate.premise.length>2000 || !Array.isArray(candidate.cast) || !candidate.cast.length || candidate.cast.length>8 || new Set(candidate.cast.map(character=>character.id)).size!==candidate.cast.length || candidate.cast.some(character=>!validId(character.id) || !character.name?.trim() || character.name.length>60 || !SPEAKERS.includes(character.speaker) || typeof character.instruct!=='string' || character.instruct.length>500)){state.aiError=tr('aiError');paintAi();return;}
      nextCast=candidate.cast.map(({id,name,speaker,instruct})=>({id,name,speaker,instruct}));nextLines=[];nextPremise=candidate.premise;nextTitle=bounded(candidate.title,160,nextTitle);
    }else if(kind==='script'){
      if(!validLines(candidate.lines)){state.aiError=tr('aiCastChanged');paintAi();return;}
      nextLines=restoreRadioDraft({...state.draft,lines:candidate.lines}).lines;nextTitle=bounded(candidate.title,160,nextTitle);
    }else if(kind==='polish'){
      const expected=state.aiLineIds,lines=candidate.lines;
      if(!validLines(lines) || lines.length!==expected.length || lines.some(line=>!expected.includes(line.id) || !state.draft.lines.some(current=>current.id===line.id && current.castId===line.castId))){state.aiError=tr('aiCastChanged');paintAi();return;}
      const updates=new Map(lines.map(line=>[line.id,line.text]));nextLines=nextLines.map(line=>updates.has(line.id) ? {...line,text:updates.get(line.id)} : line);
    }else if(kind==='performance'){
      if(!Array.isArray(candidate.cast) || !Array.isArray(candidate.pauses) || new Set(candidate.cast.map(character=>character.id)).size!==candidate.cast.length || candidate.cast.some(character=>!nextCast.some(current=>current.id===character.id) || typeof character.instruct!=='string' || character.instruct.length>500) || new Set(candidate.pauses.map(line=>line.lineId)).size!==candidate.pauses.length || candidate.pauses.some(line=>!nextLines.some(current=>current.id===line.lineId) || !Number.isFinite(line.pause) || line.pause<0 || line.pause>5)){state.aiError=tr('aiCastChanged');paintAi();return;}
      const directions=new Map(candidate.cast.map(character=>[character.id,character.instruct])),pauses=new Map(candidate.pauses.map(line=>[line.lineId,line.pause]));nextCast=nextCast.map(character=>directions.has(character.id) ? {...character,instruct:directions.get(character.id)} : character);nextLines=nextLines.map(line=>pauses.has(line.id) ? {...line,pause:pauses.get(line.id)} : line);
    }else return;
    state.draft.cast=nextCast;state.draft.lines=nextLines;state.title=nextTitle;state.premise=nextPremise;state.aiReplace=false;state.aiApplied={id:key,source:aiSourceFor(kind)};state.undo={before,after:source()};syncDraft();persist();toast(tr(kind==='ideas' ? 'aiStoryApplied' : kind==='performance' ? 'aiPerformanceApplied' : kind==='polish' ? 'aiPolishApplied' : 'aiApplied'));if(kind==='ideas')showDialogue();else if(kind==='script')showDialogue(true);
  }
  function selectedFile() {return (state.selected?.files || []).find(file=>safeRadioMediaUrl(file.url) && /\.(flac|wav|mp3|ogg|opus)$/i.test(file.filename || ''));}
  function paintResults() {
    if(!host)return;
    const selected=state.selected,file=selectedFile(),key=file ? `${selected.promptId}:${file.url}` : `empty:${selected?.status || ''}`;
    if(key!==mediaKey){host.querySelector('[data-cr-preview]').innerHTML=file ? `<strong data-cr-result-name>${esc(selected.name || tr('title'))}</strong><audio controls preload="metadata" src="${esc(file.url)}" aria-label="${esc(selected.name || tr('title'))}"></audio><small class="cr-muted" data-cr-result-time></small>` : `<div class="cr-empty">${icon('radio')}<strong>${selected ? status(selected) : tr('emptyResult')}</strong><p>${esc(selected?.error || tr('emptyResultHelp'))}</p></div>`;mediaKey=key;}
    if(file){host.querySelector('[data-cr-result-name]').textContent=selected.name || tr('title');const seconds=selected.progress?.elapsedSeconds ?? (selected.startedAt && selected.finishedAt ? (Date.parse(selected.finishedAt)-Date.parse(selected.startedAt))/1000 : null);host.querySelector('[data-cr-result-time]').textContent=Number.isFinite(seconds) && seconds>=0 ? tr('generationTime',{time:`${Math.floor(seconds/60)}m ${Math.round(seconds%60)}s`}) : '';}
    const actions=`${file ? `<a class="button" href="${esc(file.url)}" download="${esc(file.filename)}">${tr('download')}</a>` : ''}${selected?.settings ? button('reuse',tr('reuse')) : ''}${selected?.graph || selected?.prompt ? button('workflow',tr('workflow')) : ''}`;if(actions!==actionsHtml){host.querySelector('[data-cr-result-actions]').innerHTML=actions;actionsHtml=actions;}
    const current=state.jobs.find(job=>job.status==='running') || state.jobs.find(active),progress=current?.progress?.node;
    const activeMarkup=current ? `<div class="cr-active"><strong>${status(current)}</strong>${Number.isFinite(progress?.value) && Number.isFinite(progress?.max) && progress.max>0 ? `<progress value="${progress.value}" max="${progress.max}"></progress>` : ''}<div>${button('stop',tr('stop'),state.canceling,current.promptId)}</div></div>` : '';
    const slot=host.querySelector('[data-cr-active]');if(slot.innerHTML!==activeMarkup)slot.innerHTML=activeMarkup;
    const markup=state.jobs.length ? state.jobs.map(job=>`<button type="button" class="cr-history-row" data-cr-action="select" data-value="${esc(job.promptId)}" aria-pressed="${state.selectedId===job.promptId}"><span>${esc(job.name || tr('title'))}</span><small>${status(job)}</small></button>`).join('') : `<p class="cr-muted">${tr('noHistory')}</p>`;
    if(markup!==historyHtml){const node=host.querySelector('[data-cr-history]'),top=node.scrollTop;node.innerHTML=markup;node.scrollTop=top;historyHtml=markup;}
    host.querySelector('[data-cr-history-error]').textContent=state.historyError;
    host.querySelector('[data-cr-result-details]').hidden=!selected?.settings;
    const details=host.querySelector('[data-cr-result-settings]'),text=selected?.settings ? JSON.stringify(selected.settings,null,2) : '';if(details.textContent!==text)details.textContent=text;
  }
  async function loadJob(promptId) {const read=++readNumber,value=await request(route('/radio/jobs/'+encodeURIComponent(promptId)));if(state.selectedId!==promptId || read!==readNumber)return;state.selected=value.job || value;paintResults();}
  async function poll() {
    if(!host || !state.environmentId || polling)return false;polling=true;const own=epoch,environmentId=state.environmentId;
    try{const value=await request(route('/radio/jobs'));if(environmentId!==state.environmentId)return false;state.jobs=value.items || [];state.historyError=typeof value.error==='string' ? value.error : value.error?.message || '';const previous=state.selected,current=state.jobs.find(job=>job.promptId===state.selectedId);if(current)state.selected={...previous,...current};else if(!state.selectedId && state.jobs.length){state.selectedId=state.jobs[0].promptId;state.selected=state.jobs[0];}paintResults();paintToolbar();if(state.selectedId && (!state.selected?.graph && !state.selected?.prompt || previous?.status!==state.selected?.status))await loadJob(state.selectedId);return !state.historyError;}
    catch(error){if(own===epoch && error.name!=='AbortError'){state.historyError=error.message;paintResults();}return false;}
    finally{if(own===epoch)polling=false;}
  }
  async function refresh() {
    if(!host || checking)return;checking=true;state.loading=true;state.error='';const own=epoch;paintToolbar();
    try{const value=await request('/api/comfy/environments');state.environments=value.items || [];if(!env()){const next=state.environments[0]?.id || '';if(next!==state.environmentId){state.environmentId=next;state.catalog=null;state.jobs=[];state.selected=null;state.selectedId='';readNumber++;}}if(!state.environmentId)return;state.catalog=await request(route('/radio/catalog'));state.starting=false;if(!state.draft.model && state.catalog.defaults?.model)state.draft.model=state.catalog.defaults.model;await poll();}
    catch(error){if(own===epoch && error.name!=='AbortError'){state.catalog=null;state.error=error.message;if(state.environmentId)await poll();}}
    finally{if(own===epoch){checking=false;state.loading=false;paintChoices();paintToolbar();paintResults();paintBackground();persist();}}
  }
  function paintBackground() {
    if(!host)return;
    const background=state.draft.background,url=safeRadioMediaUrl(state.backgroundUrl,true),key=JSON.stringify([background?.assetId || '',url]);
    if(key!==backgroundKey){host.querySelector('[data-cr-background]').innerHTML=background ? `<div class="cr-background-preview"><strong>${esc(state.backgroundName || background.assetId)}</strong>${url ? `<audio controls preload="none" src="${esc(url)}"></audio>` : ''}<label class="field"><span>${tr('backgroundVolume')}</span><input type="number" data-cr-background-field="volumeDb" min="-60" max="0" step="1" value="${background.volumeDb}" required></label><label class="cr-check"><input type="checkbox" data-cr-background-field="loop"${background.loop ? ' checked' : ''}>${tr('backgroundLoop')}</label><div class="cr-actions">${button('background-open',tr('chooseBackground'))}${button('background-remove',tr('removeBackground'))}</div><p class="cr-error" data-cr-background-warning role="status"></p></div>` : button('background-open',tr('chooseBackground'));backgroundKey=key;}
    const open=host.querySelector('[data-cr-background] [data-cr-action=background-open]');open.disabled=state.catalog?.ready && state.catalog.backgroundSupported===false;
    if(background){host.querySelector('[data-cr-background] strong').textContent=state.backgroundName || background.assetId;host.querySelector('[data-cr-background-warning]').textContent=state.catalog?.backgroundSupported===false ? tr('backgroundSetup') : state.backgroundError;host.querySelector('[data-cr-background-field=volumeDb]').value=background.volumeDb;host.querySelector('[data-cr-background-field=loop]').checked=background.loop;}
  }
  async function restoreBackgroundPresentation() {
    const assetId=state.draft.background?.assetId,read=++backgroundRead,own=epoch;
    if(!host || !assetId)return;
    const current=()=>host && own===epoch && read===backgroundRead && state.draft.background?.assetId===assetId;
    state.backgroundError='';
    try {
      const asset=await request('/api/gallery/images/'+encodeURIComponent(assetId));
      if(!current())return;
      if(asset.id!==assetId || asset.mediaType!=='audio' || asset.availability!=='available')throw new Error(tr('backgroundUnavailable'));
      state.backgroundName=bounded(asset.metadata?.audio?.title || asset.audio?.title || asset.name || asset.file,300,state.backgroundName || assetId);
      state.backgroundUrl=safeRadioMediaUrl(asset.audioUrl || asset.previewUrl,true);state.backgroundError=state.backgroundUrl ? '' : tr('backgroundUnavailable');paintBackground();persist();
    } catch(error) {
      if(current() && error.name!=='AbortError'){state.backgroundUrl='';state.backgroundError=tr('backgroundUnavailable');paintBackground();}
    }
  }
  function paintPicker() {
    if(!host)return;const slot=host.querySelector('[data-cr-picker]');
    if(!state.picker){slot.innerHTML='';return;}
    if(!slot.querySelector('[data-cr-audio-search]'))slot.innerHTML=`<section class="cr-picker"><div class="cr-heading"><h3>${tr('pickerTitle')}</h3>${button('background-close',tr('close'))}</div><label class="field"><span>${tr('pickerSearch')}</span><input data-cr-audio-search value="${esc(state.audioQuery)}"></label><div data-cr-picker-results></div></section>`;
    const results=state.pickerLoading ? `<p class="cr-muted">${tr('pickerLoading')}</p>` : state.pickerError ? `<p class="cr-error" role="status">${esc(state.pickerError)}</p>` : state.audioAssets.length ? `<div class="cr-picker-list">${state.audioAssets.map(asset=>{const url=safeRadioMediaUrl(asset.audioUrl || asset.previewUrl,true);return `<article class="cr-picker-row"><strong>${esc(asset.audio?.title || asset.name || asset.file)}</strong>${url ? `<audio controls preload="none" src="${esc(url)}"></audio>` : ''}<div>${button('background-use',tr('pickerUse'),false,asset.id)}</div></article>`;}).join('')}</div>` : `<p class="cr-muted">${tr('pickerEmpty')}</p>`;
    slot.querySelector('[data-cr-picker-results]').innerHTML=results;
  }
  async function loadAudio() {const read=++pickerRead;state.pickerLoading=true;state.pickerError='';paintPicker();try{const value=await request('/api/gallery/images?mediaType=audio&limit=40'+(state.audioQuery ? '&q='+encodeURIComponent(state.audioQuery) : ''));if(read!==pickerRead)return;state.audioAssets=(value.items || []).filter(asset=>asset.mediaType==='audio');}catch(error){if(read===pickerRead && error.name!=='AbortError')state.pickerError=error.message;}finally{if(read===pickerRead){state.pickerLoading=false;paintPicker();}}}
  function syncDraft() {
    if(!host)return;
    for(const control of host.querySelectorAll('[data-cr-author]'))control.value=state[control.dataset.crAuthor];
    for(const control of host.querySelectorAll('[data-cr-field]'))control.value=state.draft[control.dataset.crField];
    choicesHtml='';paintChoices();paintAuthorStructure({cast:true,lines:true});paintBackground();paintAi();persist();
  }
  function changed(field) {
    if(field.hasAttribute('data-cr-ai-model')){if(!state.aiSubmitting && !active(state.aiRun) && state.aiModels.some(model=>model.id===field.value)){state.aiModelId=field.value;persist();paintAi();}return;}
    if(field.dataset.crAiInput){const key=field.dataset.crAiInput;if(['polishInstruction','performanceInstruction'].includes(key)){state[key]=bounded(field.value,1000);state.aiReplace=false;persist();paintAi();}return;}
    if(field.dataset.crAuthor){const key=field.dataset.crAuthor;state[key]=field.type==='number' ? field.valueAsNumber : field.value;}
    else if(field.dataset.crField){const key=field.dataset.crField;state.draft[key]=field.type==='number' ? field.valueAsNumber : field.value;if(key==='folder')field.setCustomValidity(/^(?:[A-Za-z]:|[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)|[%\u0000-\u001f]/.test(field.value) ? tr('invalidFolder') : '');}
    else if(field.dataset.crCastField){const character=state.draft.cast.find(value=>value.id===field.dataset.id);if(!character)return;character[field.dataset.crCastField]=field.value;if(field.dataset.crCastField==='name'){for(const select of host.querySelectorAll('[data-cr-line-field=castId]')){for(const node of select.options)if(node.value===character.id)node.textContent=character.name || tr('character');}enhance();}}
    else if(field.dataset.crLineField){const line=state.draft.lines.find(value=>value.id===field.dataset.id);if(!line)return;line[field.dataset.crLineField]=field.type==='number' ? field.valueAsNumber : field.value;}
    else if(field.dataset.crBackgroundField && state.draft.background)state.draft.background[field.dataset.crBackgroundField]=field.type==='checkbox' ? field.checked : field.valueAsNumber;
    else return;
    if(state.undo && state.undo.after!==source())state.undo=null;state.aiReplace=false;persist();paintAi();paintAuthorStructure();paintToolbar();
  }
  async function generate() {
    if(!ready() || !host.querySelector('form').reportValidity())return;state.submitting=true;state.error='';const own=epoch,settings=clone(state.draft);paintToolbar();persist();
    try{const value=await request(route('/radio/generate'),{settings,name:state.title || tr('titlePlaceholder')}),job=value.job;if(job?.promptId){state.jobs=[job,...state.jobs.filter(item=>item.promptId!==job.promptId)];state.selectedId=job.promptId;state.selected=job;paintResults();}else if(value.prompt_id)state.selectedId=value.prompt_id;await poll();}
    catch(error){if(own===epoch && error.name!=='AbortError'){state.uncertain=!error.statusCode || error.statusCode>=500;state.error=state.uncertain ? tr('networkHelp') : error.message;}}
    finally{if(own===epoch){state.submitting=false;paintToolbar();}}
  }
  function showDialogue(lines=false) {
    const section=host?.querySelector(lines ? '[data-cr-lines]' : '[data-cr-dialogue]'),scroller=host?.querySelector('.cr-scroll');
    if(section && scroller)scroller.scrollTop+=section.getBoundingClientRect().top-scroller.getBoundingClientRect().top;
    host?.querySelector(lines ? '[data-cr-line-field=text]' : '[data-cr-dialogue-heading]')?.focus({preventScroll:true});
  }
  async function action(name,value) {
    if(name==='show-dialogue'){showDialogue();return;}
    if(name==='refresh')return refresh();if(name==='launcher')return navigate('comfy','launcher');if(name==='hub')return navigate('comfy','model-hub');if(name==='library')return navigate('assets','music');if(name==='ai-setup')return navigate('composer','prompt');
    if(name==='start'){state.starting=true;paintToolbar();try{await request(route('/runtime/start'),{});}catch(error){state.starting=false;throw error;}return;}
    if(name==='reconnect'){if(await poll()){state.uncertain=false;state.error='';paintToolbar();}return;}
    if(name==='add-cast' && state.draft.cast.length<8){state.draft.cast.push({id:id(),name:`${tr('character')} ${state.draft.cast.length+1}`,speaker:state.draft.language==='Korean' ? 'sohee' : 'aiden',instruct:''});paintAuthorStructure({cast:true,lines:true});persist();paintAi();return;}
    if(name==='remove-cast'){if(state.draft.cast.length<=1 || state.draft.lines.some(line=>line.castId===value)){toast(tr('castInUse'));return;}state.draft.cast=state.draft.cast.filter(character=>character.id!==value);paintAuthorStructure({cast:true,lines:true});persist();paintAi();return;}
    if(name==='add-line' && state.draft.lines.length<60){const line={id:id(),castId:state.draft.cast[0].id,text:'',pause:.4};state.draft.lines.push(line);paintAuthorStructure({lines:true});persist();paintAi();host.querySelector(`[data-cr-line="${line.id}"] textarea`)?.focus({preventScroll:true});return;}
    if(['remove-line','line-up','line-down'].includes(name)){const index=state.draft.lines.findIndex(line=>line.id===value);if(index<0)return;if(name==='remove-line')state.draft.lines.splice(index,1);else{const next=index+(name==='line-up' ? -1 : 1);if(next<0 || next>=state.draft.lines.length)return;[state.draft.lines[index],state.draft.lines[next]]=[state.draft.lines[next],state.draft.lines[index]];}paintAuthorStructure({lines:true});persist();paintAi();return;}
    if(name==='ai-refresh')return checkAi();if(name==='ai-write')return writeAi('script');if(name==='ai-ideas')return writeAi('ideas');if(name==='ai-polish')return writeAi('polish');if(name==='ai-polish-line')return writeAi('polish',value);if(name==='ai-performance')return writeAi('performance');if(name==='ai-use')return applyAi(value);if(name==='ai-replace')return applyAi(value,true);if(name==='ai-keep'){state.aiReplace=false;paintAi();return;}
    if(name==='ai-cancel' && active(state.aiRun)){await request('/api/radio/ai/runs/'+encodeURIComponent(state.aiRun.id)+'/cancel',{});await pollAi();return;}
    if(name==='undo' && state.undo && state.undo.after===source()){state.draft.cast=state.undo.before.draft.cast;state.draft.lines=state.undo.before.draft.lines;state.title=state.undo.before.title;state.premise=state.undo.before.premise;state.targetSeconds=state.undo.before.targetSeconds;state.undo=null;state.aiApplied=null;syncDraft();return;}
    if(name==='background-open'){state.picker=true;paintPicker();return loadAudio();}if(name==='background-close'){state.picker=false;pickerRead++;paintPicker();return;}
    if(name==='background-remove'){backgroundRead++;state.draft.background=null;state.backgroundName='';state.backgroundUrl='';state.backgroundError='';paintBackground();paintToolbar();persist();return;}
    if(name==='background-use'){const asset=state.audioAssets.find(item=>item.id===value);if(!asset)return;backgroundRead++;state.draft.background={assetId:asset.id,volumeDb:-18,loop:true};state.backgroundName=bounded(asset.audio?.title || asset.name || asset.file,300);state.backgroundUrl=asset.audioUrl || asset.previewUrl || '';state.backgroundError='';state.picker=false;paintBackground();paintPicker();paintToolbar();persist();return;}
    if(name==='select'){state.selectedId=value;state.selected=state.jobs.find(job=>job.promptId===value) || null;paintResults();await loadJob(value);return;}
    if(name==='reuse' && state.selected?.settings){state.draft=restoreRadioDraft(state.selected.settings);state.title=state.selected.name || state.title;state.undo=null;state.backgroundName=bounded(state.selected.settings.background?.filename,300);state.backgroundUrl='';state.backgroundError='';syncDraft();restoreBackgroundPresentation();toast(tr('settingsCopied'));return;}
    if(name==='workflow' && state.selected){const job=state.selected;return openWorkflow({name:job.name || tr('title'),environmentId:state.environmentId,workflow:job.graph || job.prompt,format:job.graph ? 'comfy-ui' : 'comfy-api'});}
    if(name==='stop' && !state.canceling && state.jobs.some(job=>job.promptId===value && active(job))){state.canceling=true;paintResults();try{await request(route('/cancel'),{promptId:value});toast(tr('cancelRequested'));await poll();}finally{state.canceling=false;paintResults();}return;}
    if(name==='release' && !state.releasing && !state.jobs.some(active)){state.releasing=true;paintToolbar();try{const result=await request(route('/memory/release'),{});toast(tr(result.requested ? 'released' : 'busy'));}finally{state.releasing=false;paintToolbar();}}
  }
  function fail(error) {if(error.name==='AbortError' || !host)return;state.error=error.message;paintToolbar();}
  function unmount(){if(state.submitting)state.uncertain=true;epoch++;controller?.abort();clearInterval(timer);clearTimeout(searchTimer);host=null;checking=false;polling=false;aiPolling=false;state.submitting=false;state.aiSubmitting=false;state.canceling=false;state.releasing=false;readNumber++;pickerRead++;backgroundRead++;}
  function mount(element) {
    unmount();host=element;controller=new AbortController();contextHtml=choicesHtml=historyHtml=aiHtml=mediaKey=actionsHtml=backgroundKey='';host.innerHTML=render();const options={signal:controller.signal};
    host.addEventListener('click',event=>{const control=event.target.closest?.('[data-cr-action]');if(control && !control.disabled)action(control.dataset.crAction,control.dataset.value || '').catch(fail);else if(event.target.closest?.('[data-cr-generate]'))generate().catch(fail);},options);
    host.addEventListener('input',event=>{if(event.target.hasAttribute('data-cr-audio-search')){state.audioQuery=event.target.value;clearTimeout(searchTimer);searchTimer=setTimeout(()=>loadAudio(),250);return;}changed(event.target);},options);
    host.addEventListener('change',event=>{const field=event.target;if(field.hasAttribute('data-cr-example') && ['Station','Radio','Shop'].includes(field.value)){state.premise=tr('example'+field.value+'Plot');if(!state.title)state.title=tr('example'+field.value);host.querySelector('[data-cr-author=premise]').value=state.premise;host.querySelector('[data-cr-author=title]').value=state.title;persist();paintAi();return;}if(field.hasAttribute('data-cr-environment')){state.environmentId=field.value;state.catalog=null;state.jobs=[];state.selected=null;state.selectedId='';readNumber++;persist();paintResults();refresh();return;}changed(field);},options);
    host.addEventListener('submit',event=>event.preventDefault(),options);
    host.addEventListener('play',event=>{if(event.target.tagName==='AUDIO')for(const audio of host.querySelectorAll('audio'))if(audio!==event.target)audio.pause();},{...options,capture:true});
    enhance();paintAuthorStructure();paintChoices();paintToolbar();paintResults();paintAi();paintBackground();persist();restoreBackgroundPresentation();refresh();checkAi();timer=setInterval(()=>{poll();if(active(state.aiRun))pollAi();if(state.starting && !checking)refresh();},pollMs);
  }
  function openAsset(value) {if(!value?.settings)return;state.draft=restoreRadioDraft(value.settings);state.title=bounded(value.title,160,state.title);state.undo=null;state.backgroundName=bounded(value.settings.background?.filename,300);state.backgroundUrl='';state.backgroundError='';persist();if(host){syncDraft();restoreBackgroundPresentation();}navigate('composer','radio');}
  return {mount,unmount,openAsset};
}




