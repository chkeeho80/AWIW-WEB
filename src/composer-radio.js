import { composerExecutionBinding, composerEnvironmentBinding, newComposerEnvironment, retainComposerEnvironment, composerExecutionRequest } from './composer-execution-environment.js';
import { restoreComposerJobEnvironments, rememberComposerJobEnvironment, composerJobEnvironment, composerJobEnvironmentGroups } from './composer-job-environments.js';
import { t, getLocale } from './i18n.js';
import { composerHint,modelHubTarget } from './composer-hints.js';
import './locales/composer-radio.js';
import { enhanceChoicePickers } from './choice-picker.js';
import { radioCastView, radioLinesView, radioWorkspaceView } from './composer-radio-view.js';
import { paintComposerExecution } from './composer-execution.js';
import { renderComposerIconButton, renderComposerIconLink } from './composer-controls.js';
import { bindComposerSplitters, readPanelGeometry } from './composer-regions.js';
import { createComposerWorkSession, workText } from './composer-work-session.js';
import { renderComposerStart, composerStartText } from './composer-start.js';
import { createComposerRecentAudio } from './composer-recent-audio.js';
import { updateComposerRecentPreview } from './composer-recent.js';
import { createComposerAiSetup } from './composer-ai-setup.js';
import { createRadioVoicePreview } from './composer-radio-voice-preview.js';

const STORAGE = 'awiw.composer.radio.v1';
const REGION_STORAGE = 'awiw.composer.radio.regions.v1';
const SPEAKERS = ['vivian','serena','uncle_fu','dylan','eric','ryan','aiden','ono_anna','sohee'];
const tr = (key, values) => t(`composerRadio.${key}`, values);
const clone = value => JSON.parse(JSON.stringify(value));
const active = value => ['queued','running'].includes(value?.status);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const id = () => globalThis.crypto.randomUUID();
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);
const bounded = (value, maximum, fallback = '') => typeof value === 'string' ? value.slice(0, maximum) : fallback;
const invalidFolder = value => /^(?:[A-Za-z]:|[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)|[%\u0000-\u001f]/.test(value);
const defaults = () => ({model:'',language:getLocale() === 'ko' ? 'Korean' : 'English',cast:[{id:id(),name:getLocale() === 'ko' ? '해설' : 'Narrator',speaker:getLocale() === 'ko' ? 'sohee' : 'ryan',instruct:'',role:'narrator'}],lines:[],seed:0,format:'flac',folder:'',background:null});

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
    return {id:nextId,name:bounded(character.name,60),speaker:bounded(character.speaker,100,draft.language === 'Korean' ? 'sohee' : 'ryan'),instruct:bounded(character.instruct,500),...(['character','narrator'].includes(character.role) ? {role:character.role} : {})};
  });
  if (!draft.cast.length) draft.cast = defaults().cast;
  const lineIds = new Set();
  if (Array.isArray(value.lines)) draft.lines = value.lines.slice(0,60).filter(object).map(line => {
    const nextId = validId(line.id) && !lineIds.has(line.id) ? line.id : id(); lineIds.add(nextId);
    return {id:nextId,castId:bounded(line.castId,80),text:bounded(line.text,1000),pause:Number.isFinite(line.pause) && line.pause >= 0 && line.pause <= 5 ? line.pause : .4,...(typeof line.note === 'string' ? {note:bounded(line.note,500)} : {}),...(typeof line.instruct === 'string' ? {instruct:bounded(line.instruct,250)} : {})};
  });
  if (object(value.background) && typeof value.background.assetId === 'string' && value.background.assetId) draft.background = {assetId:bounded(value.background.assetId,80),volumeDb:Number.isFinite(value.background.volumeDb) && value.background.volumeDb >= -60 && value.background.volumeDb <= 0 ? value.background.volumeDb : -18,loop:value.background.loop !== false};
  return draft;
}

export function safeRadioMediaUrl(value, gallery = false) {
  if (typeof value !== 'string' || !value.startsWith(gallery ? '/api/gallery/images/' : '/api/comfy/') || /[\\\u0000-\u001f]/.test(value)) return '';
  try { const parsed = new URL(value,'http://localhost'); return parsed.origin === 'http://localhost' && parsed.pathname.startsWith(gallery ? '/api/gallery/images/' : '/api/comfy/') ? value : ''; } catch { return ''; }
}

export function createRadioComposer({escapeHtml,icon = () => '',toast = () => {},navigate = () => {},openWorkflow = () => {},fetcher = (...args) => fetch(...args),storage,workStore,pollMs = 2000} = {}) {
  const aiSetup=createComposerAiSetup({fetcher,toast,onClose:()=>checkAi()});
  if (storage === undefined) try { storage = globalThis.localStorage; } catch { storage = null; }
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g,char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char])));
  let saved; try { saved = JSON.parse(storage?.getItem(STORAGE) || 'null'); } catch {}
  let savedRegions;try{savedRegions=JSON.parse(storage?.getItem(REGION_STORAGE)||'null');}catch{}
  const regions={ideaCollapsed:savedRegions?.ideaCollapsed===true,listenCollapsed:savedRegions?.listenCollapsed===true};
  const state = {draft:restoreRadioDraft(saved?.draft),title:bounded(saved?.title,160),premise:bounded(saved?.premise,2000),targetSeconds:Number.isFinite(saved?.targetSeconds) && saved.targetSeconds >= 15 && saved.targetSeconds <= 300 ? saved.targetSeconds : 90,environmentId:bounded(saved?.environmentId,100),environments:[],catalog:null,loading:true,starting:false,submitting:false,uncertain:false,releasing:false,canceling:false,error:'',historyError:'',storageError:!storage?.setItem,jobs:[],selectedId:'',selected:null,aiReady:false,aiChecking:true,aiRun:null,aiSource:bounded(saved?.aiRequest?.source,200000),aiRequestId:bounded(saved?.aiRequest?.id,100),aiError:'',aiSubmitting:false,aiReplace:false,undo:null,picker:false,pickerLoading:false,pickerError:'',audioAssets:[],audioQuery:'',backgroundName:bounded(saved?.backgroundName,300) || bounded(saved?.draft?.background?.filename,300),backgroundUrl:'',backgroundError:''};
  state.executionBinding = composerExecutionBinding(saved?.executionBinding);
  let host,controller,timer,searchTimer,splitters,epoch=0,checking=false,polling=false,liveChecking=false,admitting=false,aiPolling=false,readNumber=0,pickerRead=0,backgroundRead=0,environmentStamp='';
  let choicesHtml='',historyHtml='',aiHtml='',mediaKey='',actionsHtml='',backgroundKey='';
  let workSession,legacyHistory=true,displayedWork=false,sessionReady=false,pendingAsset=null,assetOpening=false,resultOpeningKey='',resultAssetError=null;
  const hasWork=()=>workSession?.hasCurrent()===true;
  const recentAudio=createComposerRecentAudio({kind:'radio',fetcher,onPreview:(id,preview,options)=>{if(host&&!hasWork())updateComposerRecentPreview(host,id,preview,options);}});
  state.jobIds=Array.isArray(saved?.jobIds)?saved.jobIds.filter(id=>typeof id==='string'&&id.length<=100):[];state.jobEnvironments=restoreComposerJobEnvironments(saved?.jobEnvironments,state.jobIds,state.environmentId);if(state.jobIds.includes(saved?.selectedJobId))state.selectedId=saved.selectedJobId;state.aiUncertain=saved?.aiUncertain===true;state.aiKnownRunIds=Array.isArray(saved?.aiRequest?.knownRunIds)?saved.aiRequest.knownRunIds.filter(validId).slice(0,256):[];
  state.uncertain=saved?.generationUncertain===true;
  const disclosureState = new Map();
  const aiSlotHtml = new WeakMap();
  const env = () => state.environments.find(item => item.id === state.environmentId);
  const route = (suffix,environmentId=state.environmentId) => `/api/comfy/environments/${encodeURIComponent(environmentId)}${suffix}`;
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
    if(voicePreview.busy())return 'voiceBusy';
    if(state.submitting)return 'submitting';
    if(state.uncertain)return 'generationUncertain';
    if(state.loading||checking)return 'generationChecking';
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
    if(invalidFolder(state.draft.folder))return 'invalidFolder';
    return '';
  };
  const ready = () => hasWork() && !generationBlocker();
  const actionIcons = {library:'action-open-library','show-asset':'action-open-library',reuse:'action-reuse-settings',workflow:'workflow',refresh:'action-refresh',hub:'box','ai-refresh':'action-refresh',undo:'action-undo','background-remove':'x','background-close':'x','remove-cast':'trash-2','remove-line':'trash-2','line-up':'chevron-up','line-down':'chevron-down'};
  const button = (action,label,disabled=false,value) => {
    const attributes = `data-cr-action="${action}"${value !== undefined ? ` data-value="${esc(value)}"` : ''}`;
    return actionIcons[action] ? renderComposerIconButton({icon:actionIcons[action],label,disabled,attributes}) : `<button type="button" class="button" ${attributes}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
  };
  const option = (value,label,selected) => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
  const request = async (url,body,signal=controller?.signal) => {
    if(body!==undefined&&/\/(?:prepare|generate)$/.test(url))body=composerExecutionRequest(state,body);
    const own=epoch,response=await fetcher(url,{signal,method:body === undefined ? 'GET' : 'POST',headers:body === undefined ? {} : {'Content-Type':'application/json','X-AWIW-Request':'1'},...(body === undefined ? {} : {body:JSON.stringify(body)})}),data=await response.json();
    if (own !== epoch) throw new DOMException('Radio workspace changed.','AbortError');
    if (!response.ok) throw Object.assign(new Error(composerHint(data.error, 'message') || tr('connectionError')),{statusCode:response.status});
    return data;
  };
  const voicePreview=createRadioVoicePreview({tr,esc,request,route,safeUrl:safeRadioMediaUrl,context:()=>({draft:state.draft,catalog:state.catalog,environmentId:state.environmentId,executionBinding:state.executionBinding,speakers:speakers(),episodeBusy:state.submitting||state.uncertain||state.jobs.some(active),setupReason:composerHint(state.catalog)}),onChange:()=>{persist();paintToolbar();}});
  voicePreview.restore(saved?.voicePreview);
  function persist() {
    if(workSession && !hasWork())return;
    if(state.undo && state.undo.after!==source())state.undo=null;
    try { if (!storage?.setItem) throw new Error('Storage unavailable'); storage.setItem(STORAGE,JSON.stringify(workSnapshot())); state.storageError=false; } catch { state.storageError=true; }
    workSession?.capture();
    const label=host?.querySelector('[data-cr-storage]'); if(label){label.textContent=tr(state.storageError ? 'storageError' : 'local');label.dataset.state=state.storageError ? 'error' : 'saved';}
  }
  function workSnapshot(){return clone({draft:state.draft,title:state.title,premise:state.premise,targetSeconds:state.targetSeconds,environmentId:state.environmentId,executionBinding:state.executionBinding,backgroundName:state.backgroundName,aiModelId:state.aiModelId,polishInstruction:state.polishInstruction,performanceInstruction:state.performanceInstruction,aiRequest:{id:state.aiRequestId,source:state.aiSource,lineIds:state.aiLineIds,kind:state.aiMode,knownRunIds:state.aiKnownRunIds},aiUncertain:state.aiUncertain,jobIds:state.jobIds,jobEnvironments:state.jobEnvironments,selectedJobId:state.selectedId,generationUncertain:state.uncertain,voicePreview:voicePreview.snapshot()});}
  async function applyWorkSnapshot(value){
    ++epoch;voicePreview.restore(value?.voicePreview);checking=polling=aiPolling=false;readNumber++;pickerRead++;backgroundRead++;clearTimeout(searchTimer);disclosureState.clear();
    const previousEnvironment=state.environmentId;
    Object.assign(state,{draft:restoreRadioDraft(value?.draft),title:bounded(value?.title,160),premise:bounded(value?.premise,2000),targetSeconds:Number.isFinite(value?.targetSeconds)&&value.targetSeconds>=15&&value.targetSeconds<=300?value.targetSeconds:90,environmentId:bounded(value?.environmentId,100),executionBinding:composerExecutionBinding(value?.executionBinding),backgroundName:bounded(value?.backgroundName,300),backgroundUrl:'',backgroundError:'',aiModelId:bounded(value?.aiModelId,120),polishInstruction:bounded(value?.polishInstruction,1000),performanceInstruction:bounded(value?.performanceInstruction,1000),aiRequestId:bounded(value?.aiRequest?.id,100),aiSource:bounded(value?.aiRequest?.source,200000),aiMode:['ideas','script','polish','performance'].includes(value?.aiRequest?.kind)?value.aiRequest.kind:'script',aiLineIds:Array.isArray(value?.aiRequest?.lineIds)?value.aiRequest.lineIds.filter(validId):[],aiRun:null,aiApplied:null,aiSubmitting:false,aiUncertain:value?.aiUncertain===true,aiChecking:true,aiError:'',aiReplace:false,undo:null,picker:false,pickerLoading:false,pickerError:'',audioAssets:[],audioQuery:'',jobs:[],selected:null,selectedId:'',jobIds:Array.isArray(value?.jobIds)?value.jobIds.filter(id=>typeof id==='string'&&id.length<=100):[],error:'',historyError:'',uncertain:false,submitting:false,canceling:false,releasing:false});
    state.jobEnvironments=restoreComposerJobEnvironments(value?.jobEnvironments,state.jobIds,state.environmentId);
    if(typeof value?.selectedJobId==='string'&&state.jobIds.includes(value.selectedJobId))state.selectedId=value.selectedJobId;
    if(previousEnvironment!==state.environmentId)state.catalog=null;
    state.uncertain=value?.generationUncertain===true;
    state.aiKnownRunIds=Array.isArray(value?.aiRequest?.knownRunIds)?value.aiRequest.knownRunIds.filter(validId).slice(0,256):[];
    legacyHistory=false;choicesHtml=historyHtml=aiHtml=mediaKey=actionsHtml=backgroundKey='';
    if(host){for(const field of host.querySelectorAll('[data-cr-ai-input]'))field.value=state[field.dataset.crAiInput];syncDraft();paintPicker();paintResults();await Promise.allSettled([refresh(),checkAi(),restoreBackgroundPresentation()]);}
  }
  workSession=createComposerWorkSession({kind:'radio',storage,store:workStore,hasLegacyWork:!!(saved?.draft && typeof saved.draft==='object' && !Array.isArray(saved.draft)),getSnapshot:workSnapshot,applySnapshot:applyWorkSnapshot,createSnapshot:()=>{const next=defaults();Object.assign(next,{model:state.draft.model,format:state.draft.format,language:state.draft.language,seed:state.draft.seed});next.cast[0].speaker=next.language==='Korean'?'sohee':'ryan';return {...newComposerEnvironment(state.environments,state.environmentId),draft:next,title:'',premise:'',targetSeconds:state.targetSeconds,backgroundName:'',aiModelId:state.aiModelId,polishInstruction:state.polishInstruction,performanceInstruction:state.performanceInstruction,aiRequest:{id:'',source:'',lineIds:[],kind:'script'},jobIds:[],selectedJobId:''};},duplicateSnapshot:value=>({...value,voicePreview:{text:value.voicePreview?.text||'',receipt:null},aiRequest:{id:'',source:'',lineIds:[],kind:value.aiRequest?.kind||'script'},aiUncertain:false,jobIds:[],selectedJobId:'',generationUncertain:false}),isBusy:()=>hasWork()&&(voicePreview.busy()||state.submitting||state.uncertain||state.canceling||state.releasing||state.jobs.some(active)||!!(state.loading&&state.jobIds.length)||state.aiSubmitting||state.aiUncertain||active(state.aiRun)||!!(state.aiChecking&&state.aiRequestId)),toast,onChange:()=>{paintToolbar();resumeAsset();}});
  workSession.restoreLocal();
  const viewContext = () => ({state, speakers, tr, esc, button, option});
  const castMarkup = () => radioCastView(viewContext());
  const linesMarkup = () => radioLinesView(viewContext());
  function dividerMarkup(region) {
    const collapsed=regions[region+'Collapsed'],isIdea=region==='idea';
    return `<div class="composer-region-divider panel-resize-gap"><div class="composer-region-resize" data-cr-region-resize="${region}" role="separator" tabindex="${collapsed?'-1':'0'}" aria-orientation="vertical" aria-label="${esc(tr(isIdea?'resizeIdea':'resizeListen'))}" aria-controls="cr-${region}-region"></div></div>`;
  }
  function headerCollapse(region) {
    const collapsed=regions[region+'Collapsed'],isIdea=region==='idea';
    return renderComposerIconButton({icon:isIdea?'chevron-left':'chevron-right',label:tr(isIdea?'hideIdea':'hideListen'),className:'composer-region-collapse panel-header-toggle',attributes:`data-cr-action="toggle-region" data-value="${region}" data-cr-region-toggle="${region}" aria-controls="cr-${region}-region" aria-expanded="${!collapsed}"`});
  }
  function railMarkup(region) {
    const isIdea=region==='idea',collapsed=regions[region+'Collapsed'];
    return renderComposerIconButton({icon:isIdea?'chevron-right':'chevron-left',label:tr(collapsed?isIdea?'showIdea':'showListen':isIdea?'hideIdea':'hideListen'),className:'composer-region-rail',attributes:`data-cr-action="toggle-region" data-value="${region}" data-cr-region-toggle="${region}" aria-controls="cr-${region}-region" aria-expanded="${!collapsed}"`}).replace('</button>',`<span>${esc(tr(isIdea?'setupRegion':'listenRegion'))}</span></button>`);
  }
  function syncRegions() {
    const columns=host?.querySelector('.cr-columns');if(!columns)return;
    for(const region of ['idea','listen']){
      const collapsed=regions[region+'Collapsed'],isIdea=region==='idea',controls=columns.querySelectorAll(`[data-cr-region-toggle="${region}"]`),panel=columns.querySelector(isIdea?'.cr-preparation':'.cr-side'),focused=host.ownerDocument.activeElement;
      const compactStudio=host.ownerDocument.documentElement.dataset.ui==='studio'&&host.ownerDocument.documentElement.dataset.studioPage==='radio';
      const moveFocus=panel.contains(focused)&&(collapsed&&(host.ownerDocument.defaultView.innerWidth>=1000||compactStudio)||!collapsed&&focused?.classList.contains('composer-region-rail'));
      columns.dataset[isIdea?'crIdeaCollapsed':'crListenCollapsed']=String(collapsed);
      for(const control of controls){const label=tr(collapsed?isIdea?'showIdea':'showListen':isIdea?'hideIdea':'hideListen');control.setAttribute('aria-expanded',String(!collapsed));control.setAttribute('aria-label',label);control.setAttribute('title',label);control.dataset.composerTooltip=label;if(control.classList.contains('composer-region-collapse'))control.querySelector('img')?.setAttribute('src',`/public/icons/${isIdea?!collapsed?'chevron-left':'chevron-right':!collapsed?'chevron-right':'chevron-left'}.svg`);}
      if(moveFocus)panel.querySelector(collapsed?'.composer-region-rail':'.panel-header-toggle')?.focus({preventScroll:true});
    }
    splitters?.refresh();
  }
  function setRegionCollapsed(region,collapsed){if(!['idea','listen'].includes(region))return;regions[region+'Collapsed']=collapsed;try{storage?.setItem(REGION_STORAGE,JSON.stringify(regions));}catch{}syncRegions();}
  const render = () => radioWorkspaceView({...viewContext(), castMarkup, linesMarkup, regions, dividerMarkup, railMarkup, headerCollapse,workToolbar:workSession.render(),workSaveButton:workSession.renderSaveButton(),startHtml:startMarkup(),hasWork:hasWork()});
  function startMarkup(disabled=false){return renderComposerStart({kind:'radio',choices:[{label:composerStartText('createRadio'),description:composerStartText('createRadioHelp'),icon:'radio',attributes:'data-work-action="new"',disabled}],openDisabled:disabled,toolsHtml:hasWork()?'':workSession.renderSaveButton({statusOnly:true}),contentHtml:workSession.renderRecent({items:recentAudio.project(workSession.getState().items),icon:'radio',disabled})});}
  function paintWorkState(){
    if(!host)return;
    const current=hasWork(),start=host.querySelector('[data-cr-start]');
    if(displayedWork&&!current){++epoch;checking=polling=aiPolling=false;readNumber++;pickerRead++;backgroundRead++;clearTimeout(searchTimer);state.loading=state.aiChecking=false;state.picker=false;for(const audio of host.querySelectorAll('audio'))if(!audio.paused)audio.pause();}
    displayedWork=current;start.hidden=current;host.querySelector('.cr-scroll').hidden=!current;host.querySelector('[data-composer-execution]').hidden=!current;
    if(current && start.firstChild)start.replaceChildren();
    if(!current){const disabled=host.querySelector('[data-composer-workbar] [data-work-action=new]')?.disabled===true,html=startMarkup(disabled);if(start.innerHTML!==html)start.innerHTML=html;}
    if(current)recentAudio.cancel();else void recentAudio.load(workSession.getState().items);
  }
  function rememberDisclosures() {
    for(const section of host?.querySelectorAll('details[data-cr-disclosure]') || []) disclosureState.set(section.dataset.crDisclosure, section.open);
  }
  function restoreDisclosures() {
    for(const section of host?.querySelectorAll('details[data-cr-disclosure]') || []) if(disclosureState.has(section.dataset.crDisclosure))section.open=disclosureState.get(section.dataset.crDisclosure);
  }
  function revealControl(control) {
    if(!control)return;
    if(control.closest('.cr-preparation')&&regions.ideaCollapsed)setRegionCollapsed('idea',false);
    if(control.closest('.cr-side')&&regions.listenCollapsed)setRegionCollapsed('listen',false);
    for(let parent=control.parentElement;parent && parent!==host;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
    const target=control.hasAttribute('data-choice-picker-native') ? control.nextElementSibling?.querySelector('.choice-picker-trigger:not([hidden])') || control : control;
    target.focus({preventScroll:true});
    target.scrollIntoView?.({block:'nearest'});
  }
  function validateFolder() {
    host?.querySelector('[data-cr-field=folder]')?.setCustomValidity(invalidFolder(state.draft.folder) ? tr('invalidFolder') : '');
  }
  function enhance() { if(host)enhanceChoicePickers(host,{selector:'select[data-cr-example],select[data-cr-field],select[data-cr-cast-field],select[data-cr-line-field],select[data-cr-ai-model]',signal:controller.signal}); }
  function paintToolbar() {
    if(!host)return;
    workSession.paint();
    paintWorkState();
    host.querySelector('[data-cr-action=refresh]').disabled = state.loading;
    const release = host.querySelector('[data-cr-action=release]'); release.disabled = state.releasing || voicePreview.busy() || state.jobs.some(active) || !state.catalog?.ready; release.textContent = tr(state.releasing ? 'releasing' : 'release');
    const blocker=generationBlocker(),generate=host.querySelector('[data-cr-generate]');generate.disabled=!hasWork()||!!blocker;const label=tr(state.submitting ? 'submitting' : 'generate');if(generate.textContent!==label)generate.textContent=label;
    generate.title=blocker ? tr(blocker) : tr('generationReady',{lines:state.draft.lines.length});
    paintExecution();voicePreview.paint();
  }
  function paintExecution() {
    if (!host) return;
    const current = state.jobs.find(job => job.status === 'running') || state.jobs.find(active), progress = current?.progress?.node;
    const blocker = generationBlocker(), offline = !state.loading && !state.catalog, disconnected = offline || state.uncertain;
    const title = disconnected ? tr(state.uncertain ? 'connectionError' : 'offline') : current ? status(current) : state.loading ? tr('generationChecking') : state.submitting ? tr('submitting') : !state.catalog?.ready ? tr('setup') : blocker ? tr(blocker) : tr('generationReady',{lines:state.draft.lines.length});
    const detail = state.error || (!state.catalog?.ready && !state.loading ? composerHint(state.catalog) || tr('manualHelp') : '');
    const started = Date.parse(current?.startedAt || '');
    const elapsedMs = Number.isFinite(current?.progress?.elapsedSeconds) ? current.progress.elapsedSeconds * 1000 : Number.isFinite(started) ? Math.max(0, Date.now() - started) : null;
    paintComposerExecution(host, {state: disconnected ? 'disconnected' : current ? current.status : state.loading ? 'blocked' : state.submitting ? 'running' : state.error ? 'failed' : blocker ? 'blocked' : 'ready', active: !disconnected && (!!current || state.submitting), title, detail, value: progress?.value, max: progress?.max, elapsedMs: disconnected ? null : elapsedMs, progressLabel: tr('generateListen')});
    const titleNode=host.querySelector('[data-composer-title]'),nextAction=disconnected||current||state.loading||state.submitting?'':['generationDialogueNeeded','generationDialogueIncomplete','textLimit'].includes(blocker)?'show-dialogue':['generationModelNeeded','generationLanguageNeeded','generationFormatNeeded','generationCastNeeded','generationSeedNeeded','backgroundSetup','invalidFolder'].includes(blocker)?'show-required':'';
    titleNode.setAttribute('role',nextAction?'button':'status');
    if(nextAction){titleNode.setAttribute('tabindex','0');titleNode.dataset.crAction=nextAction;}
    else{titleNode.removeAttribute('tabindex');delete titleNode.dataset.crAction;}
    host.querySelector('[data-cr-action=launcher]').hidden = !offline;
    host.querySelector('[data-cr-action=reconnect]').hidden = !state.uncertain;
    const stop = host.querySelector('[data-cr-action=stop]'); stop.hidden = !current; stop.disabled = state.canceling || disconnected; stop.dataset.value = current?.promptId || '';
  }
  function paintChoices() {
    if(!host)return;
    const models=state.catalog?.models || [],selected=state.draft.model,available= models.includes(selected);
    const model=`<label class="field"><span>${tr('model')}</span><select data-cr-field="model">${!selected ? option('',tr('chooseModel'),'') : !available ? option(selected,`${selected} · ${tr('unavailable')}`,selected) : ''}${models.map(value => option(value,value,selected)).join('')}</select></label>`;
    const format=`<label class="field"><span>${tr('format')}</span><select data-cr-field="format">${!formats().includes(state.draft.format) ? option(state.draft.format,`${state.draft.format.toUpperCase()} · ${tr('unavailable')}`,state.draft.format) : ''}${formats().map(value => option(value,value.toUpperCase(),state.draft.format)).join('')}</select></label>`;
    if(model!==choicesHtml.model)host.querySelector('[data-cr-model-options]').innerHTML=model;
    if(format!==choicesHtml.format)host.querySelector('[data-cr-format-options]').innerHTML=format;
    choicesHtml={model,format};enhance();validateFolder();
    const location=state.catalog?.outputLocation || state.catalog?.options?.output;host.querySelector('[data-cr-output-location]').textContent=typeof location === 'string' ? location : location?.root || '';
  }
  function paintAuthorStructure({cast=false,lines=false}={}) {
    if(!host)return;
    rememberDisclosures();
    if(cast)host.querySelector('[data-cr-cast]').innerHTML=castMarkup();
    if(lines)host.querySelector('[data-cr-lines]').innerHTML=linesMarkup();
    restoreDisclosures();
    for(const card of host.querySelectorAll('[data-cr-line]')){const line=state.draft.lines.find(value=>value.id===card.dataset.crLine);if(line){const tone=String(Math.max(0,state.draft.cast.findIndex(character=>character.id===line.castId))%4);if(card.dataset.crCastTone!==tone)card.dataset.crCastTone=tone;}}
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
    else {
      const notes=(candidate.lines || []).map((line,index)=>line.note || line.instruct ? `<div><dt>${esc(tr('line',{number:index+1}))} · ${esc(names.get(line.castId) || tr('character'))}</dt>${line.note ? `<dd class="cr-ai-line-note"><strong>${tr('sceneNote')}</strong> ${esc(line.note)}</dd>` : ''}${line.instruct ? `<dd class="cr-ai-line-instruct"><strong>${tr('lineDirection')}</strong> ${esc(line.instruct)}</dd>` : ''}</div>` : '').join('');
      body=`<pre class="cr-ai-spoken">${esc((candidate.lines || []).map(line=>`${names.get(line.castId) || tr('character')}: ${line.text}`).join('\n\n'))}</pre>${notes ? `<dl class="cr-ai-notes">${notes}</dl>` : ''}${kind==='polish' ? `<p class="cr-muted">${tr('aiPolishEffects')}</p>` : `<p class="cr-muted">${tr('aiScriptEffects')}</p>`}`;
    }
    const label=kind==='ideas' ? 'aiUseStory' : kind==='performance' ? 'aiUsePerformance' : kind==='polish' ? 'aiUsePolish' : 'aiUse';
    const replaceLabel=kind==='ideas' ? 'aiReplaceStory' : kind==='performance' ? 'aiReplacePerformance' : kind==='polish' ? 'aiReplacePolish' : 'aiReplace';
    const warning=kind==='ideas' && state.draft.lines.length ? 'aiStoryReplace' : 'aiStale';
    const previewBody=`<details data-cr-disclosure="preview-${esc(key)}"><summary>${tr('readCandidate')}</summary>${body}</details>`;
    return `<article class="cr-ai-preview" data-cr-candidate="${esc(key)}"><div class="cr-heading"><strong>${esc(candidate.label || tr('aiCandidate',{number:index+1}))}</strong><span class="cr-muted">${index+1} / ${aiCandidates().length}</span></div>${candidate.title ? `<h3>${esc(candidate.title)}</h3>` : ''}${candidate.summary ? `<p class="cr-muted">${esc(candidate.summary)}</p>` : ''}${writer}${previewBody}${!applied && (stale || kind==='ideas' && state.draft.lines.length) ? `<p class="cr-ai-warning">${tr(warning)}</p>` : ''}<div class="cr-actions">${applied ? `<span class="cr-ready">${tr('aiAlreadyApplied')}</span>` : state.aiReplace===key ? button('ai-replace',tr(replaceLabel),false,key)+button('ai-keep',tr('aiKeep')) : button('ai-use',tr(label),false,key)}</div></article>`;
  }
  function updateAiSlot(slot,markup) {
    if(aiSlotHtml.get(slot)!==markup){slot.innerHTML=markup;aiSlotHtml.set(slot,markup);}
  }
  function paintAi() {
    if(!host)return;
    workSession.paint();
    rememberDisclosures();
    const kind=aiKind(),candidates=aiCandidates(),stale=state.aiSource && state.aiSource!==aiSourceFor(kind),busy=state.aiSubmitting || state.aiUncertain || active(state.aiRun),enabled=state.aiReady && state.aiVersion>=2 && !busy;
    const modelChoice=state.aiModels.length>1 ? `<label class="cr-ai-model"><span class="sr-only">${tr('writingAi')}</span><select data-cr-ai-model${busy ? ' disabled' : ''}>${state.aiModels.map(model=>option(model.id,model.name || model.id,state.aiModelId)).join('')}</select></label>` : state.aiModels.length===1 ? `<span class="cr-ai-model"><span class="sr-only">${tr('writingAi')}</span><strong data-cr-ai-model-name>${esc(aiModelName(state.aiModelId))}</strong></span>` : '';
    const progress=`${tr('aiWorking')}${Number.isFinite(state.aiRun?.completedStages) && Number.isFinite(state.aiRun?.totalStages) ? ` ${state.aiRun.completedStages} / ${state.aiRun.totalStages}` : ''}`;
    const stopped=terminalAi() && state.aiRun.status!=='complete' ? `<p class="cr-ai-warning">${tr(candidates.length ? 'aiPartial' : 'aiStopped')}</p>` : '';
    let markup=`<p class="cr-muted">${tr(state.aiChecking ? 'aiChecking' : state.aiReady && state.aiVersion<2 ? 'aiUpdateNeeded' : state.aiReady ? 'aiReady' : 'aiOffline')}</p><div class="cr-actions cr-ai-controls">${modelChoice}${button('ai-ideas',tr('aiIdeas'),!enabled || !writingValid())}${busy && state.aiRun?.id && kind==='ideas' ? button('ai-cancel',tr('aiCancel')) : button('ai-refresh',tr('aiRefresh'),state.aiChecking)}${button('ai-setup',tr('aiSetup'),busy)}${state.undo && kind!=='script' ? button('undo',tr('aiUndo')) : ''}</div>${busy && kind==='ideas' ? `<p class="cr-muted" role="status">${progress}</p>` : ''}${state.aiError && kind==='ideas' ? `<p class="cr-error" role="status">${esc(state.aiError)}</p>` : ''}`;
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
        scriptMarkup+=`<details data-cr-script-suggestions data-cr-disclosure="script-suggestions"><summary>${tr('aiReviewScripts')} · ${candidates.length}</summary>${previews}</details>`;
      }
    }
    updateAiSlot(scriptSlot,scriptMarkup);
    const localPolish=kind==='polish' && state.aiLineIds.length===1 ? [...host.querySelectorAll('[data-cr-line-ai]')].find(slot=>slot.dataset.crLineAi===state.aiLineIds[0]) : null;
    const localStatus=busy ? `<p class="cr-muted" role="status">${tr('aiWorking')}</p>${state.aiRun?.id ? `<div class="cr-actions">${button('ai-cancel',tr('aiCancel'))}</div>` : ''}` : state.aiError ? `<p class="cr-error" role="status">${esc(state.aiError)}</p>` : '';
    for(const type of ['polish','performance']){
      const slot=host.querySelector(`[data-cr-${type}-ai]`),content=kind===type && !(type==='polish' && localPolish) ? localStatus+(terminalAi() ? candidates.map((candidate,index)=>previewAi(candidate,index,kind,stale)).join('') : '') : '';
      updateAiSlot(slot,content);
    }
    for(const slot of host.querySelectorAll('[data-cr-line-ai]')){const content=slot===localPolish ? localStatus+(terminalAi() ? candidates.map((candidate,index)=>previewAi(candidate,index,kind,stale)).join('') : '') : '';updateAiSlot(slot,content);}
    for(const control of host.querySelectorAll('[data-cr-action=ai-polish],[data-cr-action=ai-performance]'))control.disabled=!enabled || !dialogueValid() || !writingValid();
    restoreDisclosures();
    for(const control of host.querySelectorAll('[data-cr-action=ai-polish-line]')){const line=state.draft.lines.find(value=>value.id===control.dataset.value);control.disabled=!enabled || !line?.text.trim() || !state.draft.cast.some(character=>character.id===line.castId) || !writingValid();}
  }
  async function checkAi({reconcileUncertain=false}={}) {
    if(!host || !hasWork())return;
    state.aiChecking=true;paintAi();const own=epoch;
    try {const value=await request('/api/radio/ai/status');state.aiReady=value.runtime?.ready === true || value.ready === true;state.aiVersion=Number.isInteger(value.assistantVersion) ? value.assistantVersion : 0;const models=Array.isArray(value.runtime?.models) ? value.runtime.models : [];state.aiModels=models.filter(model=>model?.installed===true && typeof model.id==='string' && /^[A-Za-z0-9_-]{1,120}$/.test(model.id)).map(model=>({id:model.id,name:bounded(model.name,200,model.id)}));if(!state.aiModels.some(model=>model.id===state.aiModelId)){const defaults=value.runtime?.selectedModelIds || value.runtime?.defaultModelIds || [];state.aiModelId=defaults.find(id=>state.aiModels.some(model=>model.id===id)) || state.aiModels[0]?.id || '';}
      if(state.aiUncertain&&reconcileUncertain){
        let baseline;try{baseline=JSON.parse(state.aiSource);if(typeof baseline.source==='string')baseline=JSON.parse(baseline.source);}catch{}
        const recovered=(value.runs||[]).find(run=>!state.aiKnownRunIds.includes(run.id)&&(run.kind||run.input?.kind)===state.aiMode&&baseline&&['title','premise','targetSeconds','language','cast'].every(key=>JSON.stringify(run.input?.[key])===JSON.stringify(baseline[key])));
        if(recovered)state.aiRequestId=recovered.id;state.aiUncertain=false;state.aiError='';
      }
      if(!state.aiUncertain)state.aiKnownRunIds=(value.runs||[]).map(run=>run.id).filter(validId).slice(0,256);
      persist();const restored=state.aiRequestId && (value.runs || []).find(run=>run.id===state.aiRequestId);if(restored)state.aiRun=restored;if(state.aiRequestId)await pollAi();}
    catch(error){if(own===epoch && error.name!=='AbortError'){state.aiReady=false;state.aiVersion=0;state.aiError=error.message;}}
    finally{if(own===epoch){state.aiChecking=false;paintAi();}}
  }
  async function pollAi() {
    if(!host || !hasWork() || !state.aiRequestId || aiPolling)return;aiPolling=true;const own=epoch;
    const requestId=state.aiRequestId;
    try{const value=await request('/api/radio/ai/runs/'+encodeURIComponent(requestId));if(requestId!==state.aiRequestId)return;const run=value.run || value;if(run.id!==requestId)throw new Error(tr('aiError'));state.aiRun=run;state.aiError=state.aiRun.error?.message || state.aiRun.error || '';paintAi();}
    catch(error){if(own===epoch && error.name!=='AbortError'){state.aiError=error.message;paintAi();}}
    finally{if(own===epoch)aiPolling=false;}
  }
  async function writeAi(kind='script',lineId='') {
    if(!hasWork() || state.aiSubmitting || state.aiUncertain || active(state.aiRun) || !state.aiReady || state.aiVersion<2 || !writingValid())return;
    if(kind==='script' && !state.premise.trim())return;
    const currentLines=['polish','performance'].includes(kind) ? state.draft.lines.filter(line=>!lineId || line.id===lineId) : [];
    if(['polish','performance'].includes(kind) && (!currentLines.length || currentLines.some(line=>!line.text.trim() || !state.draft.cast.some(character=>character.id===line.castId))))return;
    const body=clone({kind,modelId:state.aiModelId,premise:state.premise,title:state.title,language:state.draft.language,targetSeconds:state.targetSeconds,cast:state.draft.cast,currentLines,instruction:kind==='polish' ? state.polishInstruction : kind==='performance' ? state.performanceInstruction : ''});
    state.aiSubmitting=true;state.aiError='';state.aiReplace=false;state.aiApplied=null;state.aiRun=null;state.aiRequestId='';state.aiMode=kind;state.aiSource=aiSourceFor(kind);state.aiLineIds=currentLines.map(line=>line.id);const own=epoch;persist();paintAi();if(kind==='script')showDialogue();
    try{const value=await request('/api/radio/ai/runs',body);state.aiRun=value.run || value;state.aiRequestId=state.aiRun.id || '';persist();if(state.aiRequestId)await pollAi();}
    catch(error){if(own===epoch && error.name!=='AbortError'){state.aiUncertain=!error.statusCode||error.statusCode>=500;state.aiError=error.message;}}
    finally{if(own===epoch){state.aiSubmitting=false;persist();paintAi();}}
  }
  function applyAi(value='',force=false) {
    if(!hasWork())return;
    const candidates=aiCandidates(),index=candidates.findIndex((candidate,index)=>candidateId(candidate,index)===value),candidate=candidates[index>=0 ? index : !value ? 0 : -1],kind=aiKind();
    if(!terminalAi() || !object(candidate))return;
    const key=candidateId(candidate,index>=0 ? index : 0),stale=state.aiSource!==aiSourceFor(kind),needsConfirm=stale || kind==='ideas' && state.draft.lines.length || kind==='script' && state.aiRun.kind && state.draft.lines.length;
    if(needsConfirm && !force){state.aiReplace=key;paintAi();return;}
    const before={draft:clone(state.draft),title:state.title,premise:state.premise,targetSeconds:state.targetSeconds};
    let nextCast=clone(state.draft.cast),nextLines=clone(state.draft.lines),nextTitle=state.title,nextPremise=state.premise;
    const validLines=lines=>Array.isArray(lines) && lines.length>0 && lines.length<=60 && new Set(lines.map(line=>line.id)).size===lines.length && lines.every(line=>validId(line.id) && typeof line.text==='string' && line.text.trim() && line.text.length<=1000 && (!Object.hasOwn(line,'note') || typeof line.note==='string' && line.note.length<=500) && (!Object.hasOwn(line,'instruct') || typeof line.instruct==='string' && line.instruct.length<=250) && nextCast.some(character=>character.id===line.castId)) && lines.reduce((sum,line)=>sum+line.text.length,0)<=12000;
    if(kind==='ideas'){
      if(typeof candidate.premise!=='string' || !candidate.premise.trim() || candidate.premise.length>2000 || !Array.isArray(candidate.cast) || !candidate.cast.length || candidate.cast.length>8 || new Set(candidate.cast.map(character=>character.id)).size!==candidate.cast.length || candidate.cast.some(character=>!validId(character.id) || !character.name?.trim() || character.name.length>60 || !SPEAKERS.includes(character.speaker) || typeof character.instruct!=='string' || character.instruct.length>500)){state.aiError=tr('aiError');paintAi();return;}
      nextCast=candidate.cast.map(({id,name,speaker,instruct,role})=>({id,name,speaker,instruct,...(['character','narrator'].includes(role) ? {role} : {})}));nextLines=[];nextPremise=candidate.premise;nextTitle=bounded(candidate.title,160,nextTitle);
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
  const resultKey=(job,file)=>job&&file?JSON.stringify([composerJobEnvironment(state,job.promptId),job.promptId,job.files.indexOf(file)]):'';
  function paintResults() {
    if(!host)return;
    const selected=state.selected,file=selectedFile(),key=file ? `${selected.promptId}:${file.url}` : `empty:${selected?.status || ''}`;
    if(key!==mediaKey){host.querySelector('[data-cr-preview]').innerHTML=file ? `<strong data-cr-result-name>${esc(selected.name || tr('title'))}</strong><audio controls preload="metadata" src="${esc(file.url)}" aria-label="${esc(selected.name || tr('title'))}"></audio><small class="cr-muted" data-cr-result-time></small>` : `<div class="cr-empty">${icon('radio')}<strong>${selected ? status(selected) : tr('emptyResult')}</strong><p>${esc(selected?.error || tr('emptyResultHelp'))}</p></div>`;mediaKey=key;}
    if(file){host.querySelector('[data-cr-result-name]').textContent=selected.name || tr('title');const seconds=selected.progress?.elapsedSeconds ?? (selected.startedAt && selected.finishedAt ? (Date.parse(selected.finishedAt)-Date.parse(selected.startedAt))/1000 : null);host.querySelector('[data-cr-result-time]').textContent=Number.isFinite(seconds) && seconds>=0 ? tr('generationTime',{time:`${Math.floor(seconds/60)}m ${Math.round(seconds%60)}s`}) : '';}
    const recorded=selected?.status==='complete'&&selected.outputsFinalized!==false&&file&&(!file.type||file.type==='output'),assetKey=resultKey(selected,file),fileIndex=file?selected.files.indexOf(file):-1,registration=selected?.assetRegistrations?.[fileIndex];
    const actions=`${file ? renderComposerIconLink({icon:'download',label:tr('download'),href:file.url,download:file.filename}) : ''}${recorded?button('show-asset',tr('showAsset'),Boolean(resultOpeningKey)):''}${selected?.settings ? button('reuse',tr('reuse')) : ''}${selected?.graph || selected?.prompt ? button('workflow',tr('workflow')) : ''}`;if(actions!==actionsHtml){host.querySelector('[data-cr-result-actions]').innerHTML=actions;actionsHtml=actions;}
    const location=host.querySelector('[data-cr-result-location]'),savedPath=registration?.status==='complete'?registration.path:[file?.subfolder,file?.filename].filter(Boolean).join('/');
    location.hidden=!recorded;location.textContent=recorded?tr('savedFile',{path:savedPath||file.filename}):'';
    const issue=host.querySelector('[data-cr-result-error]');issue.textContent=resultAssetError?.key===assetKey?resultAssetError.message:registration?.status==='failed'?tr('assetNotLinked',{error:registration.error}):'';issue.hidden=!issue.textContent;
    paintExecution();
    const markup=state.jobs.length ? state.jobs.map(job=>`<button type="button" class="cr-history-row" data-cr-action="select" data-value="${esc(job.promptId)}" aria-pressed="${state.selectedId===job.promptId}"><span>${esc(job.name || tr('title'))}</span><small>${status(job)}</small></button>`).join('') : `<p class="cr-muted">${tr('noHistory')}</p>`;
    if(markup!==historyHtml){const node=host.querySelector('[data-cr-history]'),top=node.scrollTop;node.innerHTML=markup;node.scrollTop=top;historyHtml=markup;}
    host.querySelector('[data-cr-history-error]').textContent=state.historyError;
    host.querySelector('[data-cr-result-details]').hidden=!selected?.settings;
    const details=host.querySelector('[data-cr-result-settings]'),text=selected?.settings ? JSON.stringify(selected.settings,null,2) : '';if(details.textContent!==text)details.textContent=text;
  }
  async function loadJob(promptId) {const read=++readNumber,value=await request(route('/radio/jobs/'+encodeURIComponent(promptId),composerJobEnvironment(state,promptId)));if(state.selectedId!==promptId || read!==readNumber)return;state.selected=value.job || value;paintResults();}
  async function poll() {
    if(!host || !hasWork() || !state.environmentId || polling)return false;polling=true;const own=epoch,environmentId=state.environmentId;
    try{
      const environments=composerJobEnvironmentGroups(state),results=await Promise.allSettled(environments.map(async environmentId=>({environmentId,value:await request(route('/radio/jobs',environmentId))})));
      if(own!==epoch||environmentId!==state.environmentId)return false;const jobs=[],errors=[],unavailable=new Set();
      for(const [index,result] of results.entries()){if(result.status==='rejected'){unavailable.add(environments[index]);if(result.reason.name!=='AbortError')errors.push(result.reason.message);continue;}const {environmentId,value}=result.value;for(const job of value.items||[]){if(legacyHistory||state.jobIds.includes(job.promptId)&&composerJobEnvironment(state,job.promptId)===environmentId){rememberComposerJobEnvironment(state,job.promptId,environmentId);jobs.push(job);}}const error=typeof value.error==='string'?value.error:value.error?.message;if(error){unavailable.add(environmentId);errors.push(error);}}
      // Keep job ownership and the busy guard until this environment responds again.
      for(const job of state.jobs){const owner=composerJobEnvironment(state,job.promptId);if(unavailable.has(owner)&&!jobs.some(item=>item.promptId===job.promptId&&composerJobEnvironment(state,item.promptId)===owner))jobs.push(job);}
      state.jobs=jobs;if(legacyHistory)state.jobIds=state.jobs.map(job=>job.promptId);state.historyError=errors.join(' ');const previous=state.selected,current=state.jobs.find(job=>job.promptId===state.selectedId);if(current)state.selected={...previous,...current};else if(!state.selectedId && state.jobs.length){state.selectedId=state.jobs[0].promptId;state.selected=state.jobs[0];}persist();paintResults();paintToolbar();if(state.selectedId && (!state.selected?.graph && !state.selected?.prompt || previous?.status!==state.selected?.status))await loadJob(state.selectedId);return !state.historyError;}
    catch(error){if(own===epoch && error.name!=='AbortError'){state.historyError=error.message;paintResults();}return false;}
    finally{if(own===epoch)polling=false;}
  }
  const environmentFingerprint=rows=>JSON.stringify(rows.map(row=>[row.id,row.defaultForNewWork,row.currentForNewWork,row.runtimeState,row.executionBinding?.identity,row.executionBinding?.registryId,row.executionBinding?.profileRevision,row.connection]));
  async function checkLiveEnvironment(){if(!host||!hasWork()||checking||liveChecking)return;liveChecking=true;const own=epoch;try{const value=await request('/api/comfy/environments'),rows=value.items||[],target={...state,environments:rows};retainComposerEnvironment(target,{busy:state.submitting||state.uncertain||state.jobs.some(active)});if(own===epoch&&(target.environmentId!==state.environmentId||environmentFingerprint(rows)!==environmentStamp||!state.catalog))await refresh({silent:true,environments:rows});}catch(error){if(own===epoch&&error.name!=='AbortError')state.error=error.message;}finally{if(own===epoch)liveChecking=false;}}
  async function refresh({silent=false,environments}={}) {
    if(!host || !hasWork() || checking)return;checking=true;if(!silent)state.loading=true;state.error='';const own=epoch;if(!silent)paintToolbar();
    try{const value=environments?{items:environments}:await request('/api/comfy/environments');state.environments=value.items || [];environmentStamp=environmentFingerprint(state.environments);retainComposerEnvironment(state,{busy:voicePreview.busy()||state.submitting||state.uncertain||state.jobs.some(active)});if(!state.environmentId){state.catalog=null;return;}state.catalog=await request(route('/radio/catalog'));state.starting=false;if(!state.draft.model && state.catalog.defaults?.model)state.draft.model=state.catalog.defaults.model;await poll();}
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
    if(!host || !hasWork())return;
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
    if(!hasWork())return;
    if(field.hasAttribute('data-cr-voice-text')){voicePreview.input(field.value);return;}
    if(field.hasAttribute('data-cr-ai-model')){if(!state.aiSubmitting && !active(state.aiRun) && state.aiModels.some(model=>model.id===field.value)){state.aiModelId=field.value;persist();paintAi();}return;}
    if(field.dataset.crAiInput){const key=field.dataset.crAiInput;if(['polishInstruction','performanceInstruction'].includes(key)){state[key]=bounded(field.value,1000);state.aiReplace=false;persist();paintAi();}return;}
    if(field.dataset.crAuthor){const key=field.dataset.crAuthor;state[key]=field.type==='number' ? field.valueAsNumber : field.value;}
    else if(field.dataset.crField){const key=field.dataset.crField;state.draft[key]=field.type==='number' ? field.valueAsNumber : field.value;if(key==='folder')field.setCustomValidity(/^(?:[A-Za-z]:|[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)|[%\u0000-\u001f]/.test(field.value) ? tr('invalidFolder') : '');}
    else if(field.dataset.crCastField){const character=state.draft.cast.find(value=>value.id===field.dataset.id);if(!character)return;if(field.dataset.crCastField==='role' && !field.value)delete character.role;else character[field.dataset.crCastField]=field.value;if(field.dataset.crCastField==='name'){for(const select of host.querySelectorAll('[data-cr-line-field=castId]')){for(const node of select.options)if(node.value===character.id)node.textContent=character.name || tr('character');}enhance();}}
    else if(field.dataset.crLineField){const line=state.draft.lines.find(value=>value.id===field.dataset.id);if(!line)return;line[field.dataset.crLineField]=field.type==='number' ? field.valueAsNumber : field.value;}
    else if(field.dataset.crBackgroundField && state.draft.background)state.draft.background[field.dataset.crBackgroundField]=field.type==='checkbox' ? field.checked : field.valueAsNumber;
    else return;
    if(state.undo && state.undo.after!==source())state.undo=null;state.aiReplace=false;persist();paintAi();paintAuthorStructure();paintToolbar();
  }
  async function generate() {
    if(admitting||!host || !hasWork())return;
    const form=host.querySelector('.cr-columns'),invalid=form.querySelector(':invalid');
    if(invalid){revealControl(invalid);form.reportValidity();return;}
    if(!ready() || !form.reportValidity())return;const preflight=epoch;admitting=true;try{await refresh({silent:true});}finally{if(preflight===epoch)admitting=false;}if(preflight!==epoch||!host||!hasWork()||!ready())return;state.submitting=true;state.error='';const own=epoch,environmentId=state.environmentId,settings=clone(state.draft);paintToolbar();persist();
    try{const value=await request(route('/radio/generate',environmentId),{settings,name:state.title || tr('titlePlaceholder')}),job=value.job;rememberComposerJobEnvironment(state,job?.promptId||value.prompt_id,environmentId);if(job?.promptId){if(!state.jobIds.includes(job.promptId))state.jobIds.push(job.promptId);state.jobs=[job,...state.jobs.filter(item=>item.promptId!==job.promptId)];state.selectedId=job.promptId;state.selected=job;persist();paintResults();}else if(value.prompt_id){state.selectedId=value.prompt_id;if(!state.jobIds.includes(value.prompt_id))state.jobIds.push(value.prompt_id);persist();}await poll();}
    catch(error){if(own===epoch && error.name!=='AbortError'){state.uncertain=!error.statusCode || error.statusCode>=500;state.error=state.uncertain ? tr('networkHelp') : error.message;}}
    finally{if(own===epoch){state.submitting=false;persist();paintToolbar();}}
  }
  function showDialogue(lines=false) {
    const invalid=host?.querySelector('[data-cr-lines] :invalid');
    if(invalid){revealControl(invalid);return;}
    revealControl(host?.querySelector(lines ? '[data-cr-line-field=text]' : '[data-cr-dialogue-heading]'));
  }
  async function action(name,value) {
    if(!hasWork())return;
    if(name==='voice-preview')return voicePreview.start(value);
    if(name==='voice-stop')return voicePreview.cancel();
    if(name==='voice-reconnect')return voicePreview.poll({retry:true});
    if(name==='toggle-region'){setRegionCollapsed(value,!regions[value+'Collapsed']);return;}
    if(name==='show-dialogue'){showDialogue();return;}
    if(name==='show-required'){
      if(generationBlocker()==='generationCastNeeded'){
        const names=new Set();
        for(const character of state.draft.cast){
          const duplicate=names.has(character.name.trim().toLowerCase());names.add(character.name.trim().toLowerCase());
          const field=!character.name.trim() || duplicate ? 'name' : !speakers().some(voice=>voice.id===character.speaker) ? 'speaker' : '';
          if(field){revealControl([...host.querySelectorAll('[data-cr-cast-field]')].find(control=>control.dataset.id===character.id && control.dataset.crCastField===field));return;}
        }
      }
      const selectors={generationModelNeeded:'[data-cr-field=model]',generationLanguageNeeded:'[data-cr-field=language]',generationFormatNeeded:'[data-cr-field=format]',generationCastNeeded:'[data-cr-cast] :invalid, [data-cr-cast-field=name]',generationSeedNeeded:'[data-cr-field=seed]',backgroundSetup:'[data-cr-action=background-remove]',invalidFolder:'[data-cr-field=folder]'};
      revealControl(host.querySelector(selectors[generationBlocker()] || '.cr-columns :invalid'));return;
    }
    if(name==='refresh')return refresh();if(name==='launcher')return navigate('comfy','launcher');if(name==='hub')return navigate('comfy',modelHubTarget({environmentId:state.environmentId,bundleId:'qwen3-tts-custom-voice',returnTo:'director/radio'}));if(name==='library')return navigate('assets','music');if(name==='ai-setup')return aiSetup.open();
    if(name==='show-asset'){
      const job=state.selected,file=selectedFile();if(resultOpeningKey||job?.status!=='complete'||job.outputsFinalized===false||!file||file.type&&file.type!=='output')return;
      const own=epoch,owner=composerJobEnvironment(state,job.promptId),fileIndex=job.files.indexOf(file),key=resultKey(job,file);
      resultOpeningKey=key;resultAssetError=null;paintResults();
      try{
        const receipt=await request(route(`/radio/jobs/${encodeURIComponent(job.promptId)}/asset`,owner),{fileIndex});
        if(own!==epoch||!host)return;
        if(!receipt?.assetId)throw Error(tr('assetUnavailable'));
        const registration={status:'complete',...receipt};
        for(const item of state.jobs)if(item.promptId===job.promptId&&composerJobEnvironment(state,item.promptId)===owner)item.assetRegistrations={...item.assetRegistrations,[fileIndex]:registration};
        if(resultKey(state.selected,selectedFile())!==key)return;
        state.selected.assetRegistrations={...state.selected.assetRegistrations,[fileIndex]:registration};
        navigate('assets',`music?asset=${encodeURIComponent(receipt.assetId)}`);
      }catch(error){if(own===epoch&&host&&error.name!=='AbortError'){resultAssetError={key,message:tr('assetNotLinked',{error:error.message})};}}
      finally{if(resultOpeningKey===key)resultOpeningKey='';if(own===epoch)paintResults();}
      return;
    }
    if(name==='reconnect'){if(await poll()){state.uncertain=false;state.error='';persist();paintToolbar();}return;}
    if(name==='add-cast' && state.draft.cast.length<8){state.draft.cast.push({id:id(),name:`${tr('character')} ${state.draft.cast.length+1}`,speaker:state.draft.language==='Korean' ? 'sohee' : 'aiden',instruct:'',role:'character'});paintAuthorStructure({cast:true,lines:true});persist();paintAi();return;}
    if(name==='remove-cast'){if(state.draft.cast.length<=1 || state.draft.lines.some(line=>line.castId===value)){toast(tr('castInUse'));return;}state.draft.cast=state.draft.cast.filter(character=>character.id!==value);paintAuthorStructure({cast:true,lines:true});persist();paintAi();return;}
    if(name==='add-line' && state.draft.lines.length<60){const line={id:id(),castId:state.draft.cast[0].id,text:'',pause:.4};state.draft.lines.push(line);paintAuthorStructure({lines:true});persist();paintAi();host.querySelector(`[data-cr-line="${line.id}"] textarea`)?.focus({preventScroll:true});return;}
    if(['remove-line','line-up','line-down'].includes(name)){const index=state.draft.lines.findIndex(line=>line.id===value);if(index<0)return;if(name==='remove-line')state.draft.lines.splice(index,1);else{const next=index+(name==='line-up' ? -1 : 1);if(next<0 || next>=state.draft.lines.length)return;[state.draft.lines[index],state.draft.lines[next]]=[state.draft.lines[next],state.draft.lines[index]];}paintAuthorStructure({lines:true});persist();paintAi();return;}
    if(name==='ai-refresh')return checkAi({reconcileUncertain:true});if(name==='ai-write')return writeAi('script');if(name==='ai-ideas')return writeAi('ideas');if(name==='ai-polish')return writeAi('polish');if(name==='ai-polish-line')return writeAi('polish',value);if(name==='ai-performance')return writeAi('performance');if(name==='ai-use')return applyAi(value);if(name==='ai-replace')return applyAi(value,true);if(name==='ai-keep'){state.aiReplace=false;paintAi();return;}
    if(name==='ai-cancel' && active(state.aiRun)){await request('/api/radio/ai/runs/'+encodeURIComponent(state.aiRun.id)+'/cancel',{});await pollAi();return;}
    if(name==='undo' && state.undo && state.undo.after===source()){state.draft.cast=state.undo.before.draft.cast;state.draft.lines=state.undo.before.draft.lines;state.title=state.undo.before.title;state.premise=state.undo.before.premise;state.targetSeconds=state.undo.before.targetSeconds;state.undo=null;state.aiApplied=null;syncDraft();return;}
    if(name==='background-open'){state.picker=true;paintPicker();return loadAudio();}if(name==='background-close'){state.picker=false;pickerRead++;paintPicker();return;}
    if(name==='background-remove'){backgroundRead++;state.draft.background=null;state.backgroundName='';state.backgroundUrl='';state.backgroundError='';paintBackground();paintToolbar();persist();return;}
    if(name==='background-use'){const asset=state.audioAssets.find(item=>item.id===value);if(!asset)return;backgroundRead++;state.draft.background={assetId:asset.id,volumeDb:-18,loop:true};state.backgroundName=bounded(asset.audio?.title || asset.name || asset.file,300);state.backgroundUrl=asset.audioUrl || asset.previewUrl || '';state.backgroundError='';state.picker=false;paintBackground();paintPicker();paintToolbar();persist();return;}
    if(name==='select'){state.selectedId=value;state.selected=state.jobs.find(job=>job.promptId===value) || null;paintResults();await loadJob(value);return;}
    if(name==='reuse' && state.selected?.settings){state.draft=restoreRadioDraft(state.selected.settings);state.title=state.selected.name || state.title;state.undo=null;state.backgroundName=bounded(state.selected.settings.background?.filename,300);state.backgroundUrl='';state.backgroundError='';syncDraft();restoreBackgroundPresentation();toast(tr('settingsCopied'));return;}
    if(name==='workflow' && state.selected){const job=state.selected;return openWorkflow({name:job.name || tr('title'),environmentId:composerJobEnvironment(state,job.promptId),workflow:job.graph || job.prompt,format:job.graph ? 'comfy-ui' : 'comfy-api'});}
    if(name==='stop' && !state.canceling && state.jobs.some(job=>job.promptId===value && active(job))){state.canceling=true;paintResults();try{await request(route('/cancel',composerJobEnvironment(state,value)),{promptId:value});toast(tr('cancelRequested'));await poll();}finally{state.canceling=false;paintResults();}return;}
    if(name==='release' && !state.releasing && !voicePreview.busy() && !state.jobs.some(active)){state.releasing=true;paintToolbar();try{const result=await request(route('/memory/release'),{});toast(tr(result.requested ? 'released' : 'busy'));}finally{state.releasing=false;paintToolbar();}}
  }
  function fail(error) {if(error.name==='AbortError' || !host)return;state.error=error.message;paintToolbar();}
  function unmount(){recentAudio.cancel();voicePreview.unmount();aiSetup.close({notify:false,restoreFocus:false});sessionReady=false;if(state.submitting)state.uncertain=true;if(state.aiSubmitting)state.aiUncertain=true;workSession.unmount();splitters?.dispose();splitters=null;epoch++;controller?.abort();clearInterval(timer);clearTimeout(searchTimer);host=null;checking=false;polling=false;liveChecking=false;admitting=false;aiPolling=false;state.submitting=false;state.aiSubmitting=false;state.canceling=false;state.releasing=false;readNumber++;pickerRead++;backgroundRead++;}
  function mount(element,mountOptions={}) {
    unmount();state.loading=true;state.aiChecking=true;host=element;controller=new AbortController();choicesHtml=historyHtml=aiHtml=mediaKey=actionsHtml=backgroundKey='';host.innerHTML=render();voicePreview.mount(host);const options={signal:controller.signal};
    const columns=host.querySelector('.cr-columns'),remaining=other=>Math.max(0,columns.getBoundingClientRect().width-columns.querySelector(other).getBoundingClientRect().width-300-readPanelGeometry(columns).dividerWidth*2);
    splitters=bindComposerSplitters(columns,{key:'awiw.composer.radio.regions',storage,splitters:[{selector:'[data-cr-region-resize="idea"]',panel:'.cr-preparation',variable:'--cr-idea-width',min:300,max:()=>remaining('.cr-side'),direction:1,isCollapsed:()=>regions.ideaCollapsed},{selector:'[data-cr-region-resize="listen"]',panel:'.cr-side',variable:'--cr-listen-width',min:220,max:()=>remaining('.cr-preparation'),direction:-1,isCollapsed:()=>regions.listenCollapsed}]});
    host.addEventListener('click',event=>{const control=event.target.closest?.('[data-cr-action]');if(control && !control.disabled)action(control.dataset.crAction,control.dataset.value || '').catch(fail);else if(event.target.closest?.('[data-cr-generate]'))generate().catch(fail);},options);
    host.addEventListener('keydown',event=>{const title=event.target.closest('[data-composer-title][data-cr-action][role=button]');if(title&&['Enter',' '].includes(event.key)){event.preventDefault();title.click();}},options);
    host.addEventListener('input',event=>{if(!hasWork())return;if(event.target.hasAttribute('data-cr-audio-search')){state.audioQuery=event.target.value;clearTimeout(searchTimer);searchTimer=setTimeout(()=>loadAudio(),250);return;}changed(event.target);},options);
    host.addEventListener('change',event=>{if(!hasWork())return;const field=event.target;if(field.hasAttribute('data-cr-example') && ['Station','Radio','Shop'].includes(field.value)){state.premise=tr('example'+field.value+'Plot');if(!state.title)state.title=tr('example'+field.value);host.querySelector('[data-cr-author=premise]').value=state.premise;host.querySelector('[data-cr-author=title]').value=state.title;persist();paintAi();return;}changed(field);},options);
    host.addEventListener('submit',event=>event.preventDefault(),options);
    host.addEventListener('play',event=>{if(event.target.tagName==='AUDIO')for(const audio of host.querySelectorAll('audio'))if(audio!==event.target)audio.pause();},{...options,capture:true});
    enhance();paintAuthorStructure();paintChoices();paintToolbar();paintResults();paintAi();paintBackground();persist();void workSession.mount(host,mountOptions).then(()=>{if(host===element){sessionReady=true;resumeAsset();restoreBackgroundPresentation();refresh();checkAi();}});timer=setInterval(async()=>{if(!host||host.ownerDocument.hidden)return;if(!checking)await checkLiveEnvironment();poll();voicePreview.poll();if(active(state.aiRun))pollAi();if(state.starting && !checking)refresh();},pollMs);
  }
  function resumeAsset(){
    if(!pendingAsset||assetOpening||!host||!sessionReady||!workSession.canCreateWork())return;
    const snapshot=pendingAsset;assetOpening=true;
    void workSession.createWork({snapshot}).then(created=>{if(created&&pendingAsset===snapshot){pendingAsset=null;persist();}}).catch(fail).finally(()=>{assetOpening=false;if(pendingAsset!==snapshot)resumeAsset();});
  }
  function openAsset(value) {
    if(!value?.settings)return false;
    if(hasWork()&&(voicePreview.busy()||state.submitting||state.uncertain||state.canceling||state.releasing||state.jobs.some(active)||!!(state.loading&&state.jobIds.length)||state.aiSubmitting||state.aiUncertain||active(state.aiRun)||!!(state.aiChecking&&state.aiRequestId))){toast(workText('busy'));return false;}
    if(!hasWork()){
      const snapshot={...workSnapshot(),draft:restoreRadioDraft(value.settings),title:bounded(value.title,160),premise:'',environmentId:typeof value.environmentId==='string'?value.environmentId:state.environmentId,executionBinding:composerEnvironmentBinding(state.environments,value.environmentId||state.environmentId),backgroundName:bounded(value.settings.background?.filename,300),aiRequest:{id:'',source:'',lineIds:[],kind:'script',knownRunIds:[]},aiUncertain:false,jobIds:[],selectedJobId:'',generationUncertain:false,voicePreview:{text:voicePreview.snapshot().text,receipt:null}};
      pendingAsset=snapshot;navigate('director','radio');resumeAsset();return true;
    }
    voicePreview.restore({text:voicePreview.snapshot().text});state.draft=restoreRadioDraft(value.settings);state.title=bounded(value.title,160,state.title);state.undo=null;state.backgroundName=bounded(value.settings.background?.filename,300);state.backgroundUrl='';state.backgroundError='';persist();if(host){syncDraft();restoreBackgroundPresentation();}navigate('director','radio');return true;
  }
  return {mount,unmount,openAsset};
}




