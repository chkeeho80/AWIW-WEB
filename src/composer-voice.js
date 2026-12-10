import { mountVoiceSettingsDeck } from './composer-voice-settings-deck.js';
import { t, getLocale } from './i18n.js';
import { createComposerHomePainter } from './composer-home-dom.js';
import './locales/composer-voice.js';
import { createStageFrame, renderStageRecipe, paintStageRecipe } from './create-stage-frame.js';
import './locales/create-stage-frame.js';
import { createComposerWorkSession, workText } from './composer-work-session.js';
import { renderComposerStart } from './composer-start.js';
import { createComposerRecentAudio } from './composer-recent-audio.js';
import { updateComposerRecentPreview } from './composer-recent.js';
import { renderComposerIconButton } from './composer-controls.js';
import { renderIcon } from './icons.js';
import { composerOutputText, renderComposerOutputSettings, renderComposerOutputFolder } from './composer-output-settings.js';
import { createFolderPicker } from './folder-picker.js';
import { relativeOutputFolder } from './composer-prompt-tools.js';
import { renderComposerExecution, paintComposerExecution } from './composer-execution.js';
import { bindComposerSplitters, readPanelGeometry } from './composer-regions.js';
import { logicalRect } from './ui-geometry.js';
import { composerWorkIsDeleted } from './composer-work-merge.js';
import { createVoiceMicrophone } from './voice-microphone.js';
import { createVoiceTakePlayers } from './voice-take-player.js';
import { createVoiceSpeakerPicker } from './voice-speaker-picker.js';
import { renderComposerIconLink } from './composer-controls.js';
import './locales/voice-stage.js';
import { mountVoiceLightLine } from './voice-light-line.js';
import { createTranscribeStage, transcribeColor, clock as listenClock } from './voice-transcribe-stage.js';
import { createVoiceCharacterStage, restoreCharacterDraft, CANDIDATE_COLORS } from './voice-character-stage.js';

const STORAGE = 'awiw.composer.voice.v1';
const TTS_MODEL = 'qwen3-tts-custom-voice';
const TTS_SMALL_MODEL = 'qwen3-tts-0.6b-custom-voice';
const COSY_MODEL = 'cosyvoice3-0.5b';
const COSY_PRESETS = ['ko-male','ko-female','en-male','en-female'];
const ASR_MODEL = 'qwen3-asr-0.6b';
const WHISPER_MODEL = 'whisper-large-v3-turbo';
const WRITING_LIMIT = 262144;
const VOICES = ['sohee','ryan','aiden','vivian','serena','uncle_fu','dylan','eric','ono_anna'];
const VOICE_META = {sohee:['female','Korean'],ryan:['male','English'],aiden:['male','English'],vivian:['female','Chinese'],serena:['female','Chinese'],uncle_fu:['male','Chinese'],dylan:['male','Chinese'],eric:['male','Chinese'],ono_anna:['female','Japanese']};
const LANGUAGES = ['Korean','English','Chinese','Japanese','German','French','Russian','Portuguese','Spanish','Italian'];
const tr = (key, values) => t('composerVoice.' + key, values);
const st = (key, values) => t('createStage.' + key, values);
const copy = value => JSON.parse(JSON.stringify(value));
const bounded = (value, max, fallback = '') => typeof value === 'string' ? value.slice(0,max) : fallback;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const resultModel = job => ({'qwen3-tts-custom-voice':'Qwen3-TTS 1.7B','qwen3-tts-0.6b-custom-voice':'Qwen3-TTS 0.6B','cosyvoice3-0.5b':'CosyVoice3 0.5B','qwen3-asr-0.6b':'Qwen3-ASR 0.6B','whisper-large-v3-turbo':'Whisper large-v3-turbo'}[job?.settings?.modelId] || job?.settings?.modelId || (job?.kind==='tts'?'Qwen3-TTS 1.7B':'Qwen3-ASR 0.6B'));
const active = value => ['queued','running'].includes(value?.status);
const hasSavedResult = job => Boolean(job?.saved?.workId || job?.saved?.assetId);
const sttModel = value => value === WHISPER_MODEL ? WHISPER_MODEL : ASR_MODEL;
const ttsModel = value => [TTS_SMALL_MODEL,'Qwen3-TTS-12Hz-0.6B-CustomVoice'].includes(value)?TTS_SMALL_MODEL:value===COSY_MODEL?COSY_MODEL:TTS_MODEL;
const ttsLabel = value => tr(value===TTS_SMALL_MODEL?'smallTtsModel':value===COSY_MODEL?'cosyTtsModel':'defaultTtsModel');
const vs = (key, values) => t('voiceStage.' + key, values);
const VOICE_COLORS = {sohee:['#ffb86b','#ff7b9c'],ryan:['#7ee0a5','#2b8fd6'],aiden:['#8fd3ff','#6a6cff'],ono_anna:['#c9a2ff','#ff7bd5'],vivian:['#ffd56b','#ff8f6b'],serena:['#9ff0e0','#5c9dff'],uncle_fu:['#e8c98a','#b0703f'],dylan:['#a98bff','#5cb8ff'],eric:['#8affc8','#2f9d7a']};
const CLONE_COLORS = ['#9aa0a6','#4a4f55'];
const STARTERS = ['ad','docu','game','intro','book'];
// Two ways to make a voice: the audio model reads the words at once; the video model finds a character's own voice.
const WAYS = ['reader','character'];
const CHARACTER_COLOR = '#ff9d5c';
// Each voice gets its own bar signature (heights from its id), drawn in its own colours.
function voiceBars(id,count=5){
  let hash=2166136261;for(const char of String(id||'voice'))hash=Math.imul(hash^char.charCodeAt(0),16777619);
  const out=[];for(let index=0;index<count;index++){hash=Math.imul(hash^(hash>>>13),2654435761);out.push(.3+((hash>>>0)%71)/100);}
  const top=Math.max(...out);return out.map(value=>Math.round(value/top*100)/100);
}
const barsHtml=(id,count)=>voiceBars(id,count).map(value=>`<i style="--h:${value}"></i>`).join('');
const voiceMark=(id,colors,cls='cvoice-mark',count=5)=>`<span class="${cls}" style="--cvoice-c1:${colors[0]};--cvoice-c2:${colors[1]}" aria-hidden="true">${barsHtml(id,count)}</span>`;
const clock = seconds => { const value = Math.max(0, Math.round(Number(seconds) || 0)); return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0'); };
// Subtitles follow the written script. Without word timings the current line is
// estimated from each sentence's share of the characters; the stage says so.
export function voiceSentences(text) {
  return String(text || '').split(/(?<=[.!?。！？…])\s+|\n+/).map(value => value.trim()).filter(Boolean);
}
export function voiceSentenceAt(sentences, fraction) {
  const total = sentences.reduce((sum, value) => sum + value.length, 0);
  if (!total) return 0;
  let at = Math.max(0, Math.min(1, Number(fraction) || 0)) * total;
  for (let index = 0; index < sentences.length; index++) { at -= sentences[index].length; if (at < 0) return index; }
  return sentences.length - 1;
}
const defaults = () => ({text:'',language:getLocale() === 'ko' ? 'Korean' : 'English',speaker:getLocale() === 'ko' ? 'sohee' : 'ryan',instruct:'',seed:0,format:'wav',folder:'',model:TTS_MODEL,referenceText:'',sttLanguage:'Auto',sttModel:ASR_MODEL,way:'reader',character:restoreCharacterDraft()});

export function safeVoiceMediaUrl(value) {
  if(typeof value !== 'string' || /[\\\u0000-\u001f]/.test(value))return '';
  try {
    const url = new URL(value,'http://localhost');
    return url.origin === 'http://localhost' && /^\/api\/(?:voice\/(?:sources|runs)\/[^/]+\/file|gallery\/images\/[^/]+\/(?:audio|file|preview))$/.test(url.pathname) ? value : '';
  } catch { return ''; }
}

export function restoreVoiceDraft(value) {
  const next = defaults();
  if(!object(value))return next;
  // Preserve imported or saved writing even when it exceeds one generation.
  // Readiness explains the request limit instead of silently cutting the text.
  next.text = bounded(value.text,WRITING_LIMIT);
  next.model = ttsModel(value.modelId||value.model);
  next.referenceText = bounded(value.referenceText,3000);
  next.language = bounded(value.language,60,next.language);
  next.speaker = bounded(value.speaker || value.voice,100,next.speaker);
  next.instruct = bounded(value.instruct || value.instruction,500);
  // Older saved work represents the automatic output folder by omitting this
  // field. Keep that representation so merely opening it preserves its manual
  // save receipt; choosing a folder creates the field through the usual input.
  if(Object.hasOwn(value,'folder'))next.folder = bounded(value.folder,180);
  else delete next.folder;
  if(Number.isSafeInteger(value.seed) && value.seed >= 0 && value.seed <= 2147483647)next.seed = value.seed;
  next.sttLanguage = bounded(value.sttLanguage,60,'Auto');
  next.sttModel = sttModel(value.sttModel);
  // Work saved before the character way existed keeps its saved shape when it is merely opened.
  if(Object.hasOwn(value,'way'))next.way = value.way === 'character' ? 'character' : 'reader'; else delete next.way;
  if(Object.hasOwn(value,'character'))next.character = restoreCharacterDraft(value.character); else delete next.character;
  return next;
}

function restoreSource(value) {
  if(!object(value) || !validId(value.id))return null;
  const attribution=object(value.attribution)?Object.fromEntries(Object.entries(value.attribution).filter(([key,item])=>/^[A-Za-z]{1,40}$/.test(key)&&typeof item==='string').map(([key,item])=>[key,bounded(item,2000)])):null;
  return {id:value.id,name:bounded(value.name,300),url:safeVoiceMediaUrl(value.url),...(validId(value.assetId) ? {assetId:value.assetId} : {}),...(typeof value.revision === 'string' ? {revision:bounded(value.revision,100)} : {}),...(COSY_PRESETS.includes(value.presetId)?{presetId:value.presetId,presetLabel:bounded(value.presetLabel,300),referenceText:bounded(value.referenceText,3000),...(attribution?{attribution}:{})}:{})};
}
function restoreReference(value,settings) {
  const restored=restoreSource(value);if(restored)return restored;
  return validId(settings?.referenceSourceId)?{id:settings.referenceSourceId,name:tr('referenceAudio'),url:`/api/voice/sources/${encodeURIComponent(settings.referenceSourceId)}/file`}:null;
}
function restoreReferenceAsr(value) {
  if(!object(value)||!validId(value.sourceId))return null;
  return {runId:validId(value.runId)?value.runId:'',sourceId:value.sourceId,sourceRevision:bounded(value.sourceRevision,100),modelId:sttModel(value.modelId),fallback:value.fallback===true,status:value.status==='submitting'&&!validId(value.runId)?'cancelled':['submitting','queued','running','complete','failed','cancelled','unavailable'].includes(value.status)?value.status:'cancelled',phase:bounded(value.phase,60),progress:typeof value.progress==='number'?value.progress:null,textVersion:Number.isSafeInteger(value.textVersion)?value.textVersion:0,initialText:bounded(value.initialText,3000),recognizedText:bounded(value.recognizedText,64000),applied:value.applied===true,error:bounded(value.error,2000)};
}
function restoreTextSource(value,text) {
  if(!object(value)||!['prompt','transcript'].includes(value.type)||typeof value.id!=='string'||!value.id||value.id.length>160||/[\u0000-\u001f]/.test(value.id))return null;
  return {type:value.type,id:value.id,view:['draft','final','saved','transcript'].includes(value.view)?value.view:'draft',title:bounded(value.title,160),text:bounded(text??value.text,WRITING_LIMIT)};
}
const textSourceKey=value=>value?JSON.stringify([value.type,value.id,value.view,value.text]):'';

export function createVoiceComposer({escapeHtml,toast=()=>{},navigate=()=>{},microphoneFactory=createVoiceMicrophone,folderPicker,fetcher=(...args)=>fetch(...args),storage,workStore,pollMs=1500}={}) {
  if(storage === undefined)try{storage=globalThis.localStorage;}catch{storage=null;}
  const esc=escapeHtml || (value=>String(value ?? '').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char])));
  const outputPicker=folderPicker||createFolderPicker({esc});
  let saved;try{saved=JSON.parse(storage?.getItem(STORAGE)||'null');}catch{}
  const state={mode:saved?.mode==='stt'?'stt':'tts',draft:restoreVoiceDraft(saved?.draft),source:restoreSource(saved?.source),reference:restoreReference(saved?.reference,saved?.draft),transcript:bounded(saved?.transcript,64000),transcriptEdited:saved?.transcriptEdited===true,transcripts:object(saved?.transcripts)?copy(saved.transcripts):{},jobIds:Array.isArray(saved?.jobIds)?saved.jobIds.filter(validId).slice(0,256):[],selectedJobId:validId(saved?.selectedJobId)?saved.selectedJobId:'',catalog:null,loading:false,submitting:false,uploading:false,settingUp:false,saving:false,cancelling:false,error:'',historyError:'',jobs:[],resultName:bounded(saved?.resultName,160),storageError:false,pickerItems:[],pickerLoading:false,pickerError:'',pickerQuery:'',pickerPurpose:'source',otherRuns:[],peekRun:null,railAll:false};
  state.referenceAsr=restoreReferenceAsr(saved?.referenceAsr);state.referenceTextVersion=Number.isSafeInteger(saved?.referenceTextVersion)?saved.referenceTextVersion:0;state.referenceChoice=COSY_PRESETS.includes(saved?.referenceChoice)?saved.referenceChoice:saved?.referenceChoice==='custom'?'custom':state.reference?.presetId||(state.reference?'custom':'auto');
  state.textSource=restoreTextSource(saved?.textSource);
  let host,controller,timer,splitters,sessionReady=false,epoch=0,polling=false,refreshing=false,workSession,pendingAsset=null,assetOpening=false,pickerRead=0,searchTimer,mediaKey='',resultKey='',historyKey='',modelKey='',sourceKey='',referenceKey='';
  let referenceEpoch=0,referencePolling=false,referenceOwned=false,referenceAutoPending=false,referenceAsrKey='',referencePresetKey='';
  let microphone=null,micState={status:'idle',supported:false,elapsedSeconds:0},micHandling=false,micEpoch=0;
  const micBusy=()=>micHandling||['requesting','recording','processing'].includes(micState.status);
  const current=()=>state.jobs.find(item=>item.id===state.selectedJobId)||null;
  const setup=()=>state.catalog?.setupStatus||state.catalog?.setup;
  const busy=()=>speakerPicker.isBusy()||state.submitting||state.uploading||state.settingUp||setup()?.status==='running'||state.saving||state.cancelling||micBusy()||state.jobs.some(active);
  const hasWork=()=>workSession?.hasCurrent()===true;
  const paintHome=createComposerHomePainter();
  const recentAudio=createComposerRecentAudio({kind:'voice',fetcher,onPreview:(id,preview,options)=>{if(host&&!hasWork())updateComposerRecentPreview(host,id,preview,options);}});
  const takePlayers=createVoiceTakePlayers({getRoot:()=>host,request:path=>request(path),labels:Object.fromEntries(Object.entries({waveform:'waveformLabel',preparing:'waveformPreparing',unavailable:'waveformUnavailable',seek:'waveformSeek',play:'playTake',pause:'pauseTake',mute:'mute',unmute:'unmute',playbackError:'playbackError'}).map(([key,value])=>[key,()=>tr(value)]))});
  const speakerPicker=createVoiceSpeakerPicker({fetcher,onSelect:id=>{
    const field=host?.querySelector('[data-voice-field=speaker]');if(!field||busy())return;
    field.value=id;field.dispatchEvent(new host.ownerDocument.defaultView.Event('change',{bubbles:true}));
  },onStateChange:()=>{const own=epoch;queueMicrotask(()=>{if(host&&own===epoch)paint();});}});
  const characterStage=createVoiceCharacterStage({request:(url,body)=>request(url,body),esc,toast,setLine:text=>{if(String(state.draft.text||'').trim())return;state.draft.text=text;const field=host?.querySelector('[data-voice-field=text]');if(field)field.value=text;},getDraft:()=>{state.draft.character||=restoreCharacterDraft();return state.draft;},onChange:save=>{if(!host)return;if(save)persist();paint();}});
  const currentWay=()=>state.draft.way==='character'?'character':'reader';
  const castWay=()=>state.mode==='tts'&&currentWay()==='character';
  const ttsRuntime=()=>{
    const entries=Array.isArray(state.catalog?.ttsModels)?state.catalog.ttsModels:object(state.catalog?.ttsModels)?Object.values(state.catalog.ttsModels):[];
    return entries.find(item=>item.modelId===state.draft.model||item.id===state.draft.model)||(state.draft.model===TTS_MODEL?state.catalog?.tts:state.draft.model===TTS_SMALL_MODEL?state.catalog?.tts06:state.catalog?.cosy);
  };
  const model=()=>state.mode==='tts'?ttsRuntime():state.draft.sttModel===WHISPER_MODEL?state.catalog?.whisper:state.catalog?.stt||state.catalog?.asr;
  const prerequisiteStates=new Set(['preparing','failed','missing','incomplete','unsupported','unknown']);
  const runtimePrerequisite=runtime=>runtime?.runtimeReady!==true&&runtime?.runtimePrerequisite?.id==='comfy-python'&&runtime.runtimePrerequisite.ready===false&&runtime.runtimePrerequisite.action==='openLauncher'?runtime.runtimePrerequisite:null;
  const canPrepareRuntime=runtime=>Boolean(runtime&&runtime.ready!==true&&runtime.runtimeReady!==true&&!runtimePrerequisite(runtime)&&runtime.canPrepareRuntime!==false);
  function preparationReason(runtime=model()) {
    const prerequisite=runtimePrerequisite(runtime);
    if(prerequisite)return tr('comfyPython_'+(prerequisiteStates.has(prerequisite.status)?prerequisite.status:'unknown'));
    if(runtime?.runtimeReady===true&&runtime?.modelReady===false)return tr('modelFilesMissing');
    if(runtime?.runtimeReady===false)return tr('runtimeMissingHelp');
    return runtime?.reason||tr('setup');
  }
  const textLimit=()=>Number(model()?.maxTextLength)||3000;
  const phase=job=>tr(({loading:'loading_model',decoding:'preparing'}[job?.phase]) || (job?.phase && ['loading_model','generating','transcribing','preparing','saving','normalizing'].includes(job.phase) ? job.phase : job?.status || 'ready'));
  const button=(action,label,{disabled=false,value='',icon='',className='',primary=false,attributes=''}={})=>icon ? renderComposerIconButton({icon,label,disabled,className,attributes:`data-voice-action="${action}"${value?` data-value="${esc(value)}"`:''} ${attributes}`}) : `<button type="button" class="button${primary?' primary':''} ${esc(className)}" data-voice-action="${action}"${value?` data-value="${esc(value)}"`:''} ${attributes}${disabled?' disabled':''}>${esc(label)}</button>`;
  const listen=createTranscribeStage({text:vs,esc,button});
  const option=(value,label,selected)=>`<option value="${esc(value)}"${value===selected?' selected':''}>${esc(label)}</option>`;
  const snapshot=()=>copy({mode:state.mode,draft:state.draft,textSource:state.textSource,source:state.source,reference:state.reference,referenceChoice:state.referenceChoice,referenceAsr:state.referenceAsr,referenceTextVersion:state.referenceTextVersion,transcript:state.transcript,transcriptEdited:state.transcriptEdited,transcripts:state.transcripts,jobIds:state.jobIds,selectedJobId:state.selectedJobId,resultName:state.resultName});
  const createSnapshot=mode=>({mode:mode||state.mode,draft:{...defaults(),model:state.draft.model,language:state.draft.language,speaker:state.draft.speaker,instruct:state.draft.instruct,seed:state.draft.seed,sttLanguage:state.draft.sttLanguage,sttModel:state.draft.sttModel,way:currentWay(),character:{...restoreCharacterDraft(),characterId:state.draft.character?.characterId||''}},textSource:null,source:null,reference:null,referenceChoice:'auto',transcript:'',transcriptEdited:false,transcripts:{},jobIds:[],selectedJobId:'',resultName:''});
  async function request(url,body,{method,signal=controller?.signal}={}) {
    const own=epoch,response=await fetcher(url,{signal,method:method||(body===undefined?'GET':'POST'),headers:body===undefined?{}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const data=await response.json();
    if(own!==epoch)throw new DOMException('Voice work changed.','AbortError');
    if(!response.ok){
      const detail=data.error,prerequisite=detail?.code==='voice-comfy-python-required'&&detail.action==='openLauncher'
        ? {id:'comfy-python',ready:false,status:prerequisiteStates.has(detail.prerequisite?.status)?detail.prerequisite.status:'unknown',action:'openLauncher'}:null;
      throw Object.assign(new Error(detail?.message||(typeof detail==='string'?detail:'')||tr('error')),{status:response.status,...(prerequisite?{code:'voice-comfy-python-required',action:'openLauncher',prerequisite}:{})});
    }
    return data;
  }
  function persist() {
    if(!hasWork())return;
    workSession.capture();
    if(workSession.isTransient())return;
    try{if(!storage?.setItem)throw Error('Storage unavailable');storage.setItem(STORAGE,JSON.stringify(snapshot()));state.storageError=false;}catch{state.storageError=true;}
  }
  async function applySnapshot(value) {
    takePlayers.dispose();
    speakerPicker.unmount();
    outputPicker.cancel?.();host?.querySelector('[data-voice-model-settings][open]')?.close();
    micEpoch++;micHandling=false;microphone?.cancel();
    stopReferenceAsr();
    epoch++;polling=refreshing=false;state.loading=state.submitting=state.uploading=state.saving=state.cancelling=false;
    state.peekRun=null;
    Object.assign(state,{mode:value?.mode==='stt'?'stt':'tts',draft:restoreVoiceDraft(value?.draft),source:restoreSource(value?.source),reference:restoreReference(value?.reference,value?.draft),transcript:bounded(value?.transcript,64000),transcriptEdited:value?.transcriptEdited===true,transcripts:object(value?.transcripts)?copy(value.transcripts):{},jobIds:Array.isArray(value?.jobIds)?value.jobIds.filter(validId).slice(0,256):[],selectedJobId:validId(value?.selectedJobId)?value.selectedJobId:'',resultName:bounded(value?.resultName,160),jobs:[],error:'',historyError:''});
    state.referenceAsr=restoreReferenceAsr(value?.referenceAsr);state.referenceTextVersion=Number.isSafeInteger(value?.referenceTextVersion)?value.referenceTextVersion:0;state.referenceChoice=COSY_PRESETS.includes(value?.referenceChoice)?value.referenceChoice:value?.referenceChoice==='custom'?'custom':state.reference?.presetId||(state.reference?'custom':'auto');
    state.textSource=restoreTextSource(value?.textSource);
    mediaKey=resultKey=historyKey=modelKey=sourceKey=referenceKey=referenceAsrKey=referencePresetKey='';
    if(host){speakerPicker.mount(host.querySelector('[data-voice-speaker-picker]'));syncInputs();paint();await Promise.allSettled([refresh(),poll(),pollReferenceAsr()]);}
  }
  workSession=createComposerWorkSession({kind:'voice',deferEmptyWork:true,saveSettingsOnlyDraft:false,onLastClose:()=>workSession.createWork({snapshot:createSnapshot('tts'),transient:true}),hasAuthoredContent:value=>Boolean(value.draft?.text?.trim()||value.draft?.character?.auditionId||value.source||value.referenceChoice==='custom'&&value.reference||value.jobIds?.length||value.transcript?.trim()),isAuthoringAction:target=>['mode','reuse','remove-source','remove-reference','reference-asr-apply','starter','way','peek-take'].includes(target.closest('[data-voice-action]')?.dataset.voiceAction),storage,store:workStore,hasLegacyWork:!!saved?.draft,getSnapshot:snapshot,applySnapshot,createSnapshot:()=>createSnapshot(),duplicateSnapshot:value=>({...value,referenceAsr:null,jobIds:[],selectedJobId:'',transcripts:{},transcript:value.transcript||'',transcriptEdited:!!value.transcript}),isBusy:busy,toast,onChange:()=>{paint();resumeAsset();}});

  function startMarkup() {
    const disabled=!workSession.canCreateWork();
    return renderComposerStart({kind:'voice',title:tr('title'),description:tr('description'),choices:[{label:tr('tts'),description:tr('ttsHelp'),icon:'volume-2',attributes:'data-voice-action="new-tts"',disabled},{label:tr('stt'),description:tr('sttHelp'),icon:'file-text',attributes:'data-voice-action="new-stt"',disabled}],openDisabled:disabled,statusHtml:workSession.getSaveStatus().phase==='loading'?esc(workText('loading')):'',contentHtml:workSession.renderRecent({items:recentAudio.project(workSession.getRecentItems()),icon:'volume-2',disabled})});
  }
  function dividerMarkup() {
    return `<div class="composer-region-divider panel-resize-gap"><div class="composer-region-resize" data-voice-region-resize="setup" role="separator" tabindex="0" aria-orientation="vertical" aria-label="${esc(tr('resizeSetup'))}" aria-controls="voice-setup-region"></div></div>`;
  }
  function stageHeading(key,kicker,attributes='') {
    return `<div class="studio-workarea-heading"><span class="studio-kicker studio-workarea-kicker">${esc(tr(kicker))}</span><h2 ${attributes}>${esc(tr(key))}</h2></div>`;
  }
  function modelSettingsOpen(open){
    const dialog=host?.querySelector('[data-voice-model-settings]');if(!dialog)return;
    if(open&&host.ownerDocument.documentElement.dataset.uiViewport==='wide'&&host.querySelector('.sd-voice-model')){host.ownerDocument.dispatchEvent(new CustomEvent('awiw:voice-model-line'));return;}
    if(open&&!dialog.open)dialog.showModal();else if(!open&&dialog.open)dialog.close();
    host.querySelector('[data-voice-action=model-settings]')?.setAttribute('aria-expanded',String(Boolean(open)));
  }
  const folderInvalid=value=>/^(?:[A-Za-z]:|[\\/])|(?:^|[\\/])\.{1,2}(?:[\\/]|$)|[\u0000-\u001f]/.test(value);
  function outputFolderView(){
    const root=state.catalog?.output?.root||state.catalog?.outputDirectory||'',folder=state.draft.folder,separator=root.includes('\\')?'\\':'/';
    const destination=root?root.replace(/[\\/]+$/,'')+(folder?separator+folder.replace(/[\\/]/g,separator):''):composerOutputText('automatic');
    return renderComposerOutputFolder({id:'voice-output-folder',value:folder,fieldAttributes:'data-voice-field="folder"',pathAttributes:'data-voice-output-path',browseAttributes:'data-voice-action="browse-output"',resetAttributes:'data-voice-action="reset-output"',canBrowse:Boolean(root)&&!busy()&&!state.saving,destination,help:tr('saveFolderHelp'),className:'cvoice-output-folder'});
  }
  function outputSettingsView(){
    return `<div data-voice-tts>${renderComposerOutputSettings({className:'cvoice-save-settings',format:`<div class="cvoice-fixed-format"><span>${esc(composerOutputText('format'))}</span><output aria-label="${esc(composerOutputText('format'))}">WAV</output></div>`,folder:outputFolderView()})}</div>`;
  }
  function paintOutputFolder(){
    const current=host?.querySelector('[data-voice-output-path]');if(!current)return;
    const template=host.ownerDocument.createElement('div');template.innerHTML=outputFolderView();const next=template.querySelector('[data-voice-output-path]');
    if(current.textContent!==next.textContent){current.textContent=next.textContent;current.title=next.title;}
    const locked=busy()||state.saving,field=host.querySelector('[data-voice-field=folder]');field.disabled=locked;field.setCustomValidity(folderInvalid(field.value)?composerOutputText('outsideRoot'):'');
    host.querySelector('[data-voice-action=browse-output]').disabled=locked||!(state.catalog?.output?.root||state.catalog?.outputDirectory);
    host.querySelector('[data-voice-action=reset-output]').disabled=locked||!state.draft.folder;
  }
  function setOutputFolder(value){
    if(busy()||state.saving||value===state.draft.folder)return;
    state.draft.folder=value;const field=host?.querySelector('[data-voice-field=folder]');if(field)field.value=value;
    state.error='';persist();workSession.capture({userEdit:true});paint();
  }
  // Stage-first frame: the script owns the stage, Generate floats below it, settings slide in from the right.
  let settingsDeck=null;
  const stageFrame=createStageFrame({kind:'voice',storage,sections:{model:'.cvoice-language-group',speaker:'.cvoice-speaker-group',delivery:'.cvoice-delivery-group',output:'.cvoice-save-settings'}});
  function paintStageRecipeChips(){
    const slot=host?.querySelector('[data-sf-recipe-slot]');if(!slot)return;
    const d=state.draft,tts=state.mode==='tts';
    if(castWay()){if(stageFrame.isOpen())stageFrame.close();const person=characterStage.who();paintStageRecipe(slot,renderStageRecipe({chips:[{plain:true,value:'FastH3',dot:'#ff9d5c',strong:true},{plain:true,label:person?vs('chipCharacter',{name:person.name}):vs('chipCharacterNone')},{plain:true,label:vs(d.character?.directionsBy==='default'?'chipDirectionsDefault':'chipDirectionsAi')},{plain:true,label:vs('chipCandidates')}],all:false,esc}));return;}
    const chips=tts?[
      {section:'model',value:ttsLabel(d.model),dot:'#5fd18a',strong:true},
      {section:'model',label:tr(d.language)},
      d.model!==COSY_MODEL?{section:'speaker',label:tr('speaker_'+d.speaker)}:null,
      d.instruct?.trim()?{section:'delivery',label:tr('instruct')}:null,
      {section:'output',label:'WAV'}
    ]:[{section:'',value:d.sttModel===WHISPER_MODEL?'Whisper · large-v3-turbo':'Qwen3-ASR · 0.6B',dot:'#5fd18a',strong:true},{section:'',label:tr(d.sttLanguage)},];
    paintStageRecipe(slot,renderStageRecipe({chips,allLabel:st('allSettings'),esc}));
  }
  function renderWorkbench() {
    const languages=LANGUAGES.map(value=>option(value,tr(value),state.draft.language)).join('');
    return `      <div class="cvoice-scroll" data-voice-body hidden><header class="studio-heading cvoice-studio-heading"><div><span class="studio-kicker">${esc(tr('studioKicker'))}</span><h1>${esc(tr('title'))}</h1></div><p>${esc(tr('description'))}</p></header><div class="cvoice-body">
        <aside class="cvoice-region cvoice-setup" id="voice-setup-region"><div class="cvoice-setup-scroll"><section class="cvoice-panel cvoice-setup-card"><header class="composer-panel-header cvoice-model-heading"><h2 data-voice-settings-heading>${esc(tr('voiceModel'))}</h2><span class="cvoice-readiness creation-model-readiness" data-voice-runtime-chip data-ready="false" role="status">${esc(tr('refreshing'))}</span>${button('model-settings',tr('modelSettings'),{icon:'sliders-horizontal',className:'cvoice-model-settings-toggle',attributes:'aria-haspopup="dialog" aria-expanded="false" aria-controls="voice-model-settings"'})}</header><div class="cvoice-panel-body">
          <div data-voice-model-notice></div>
          <div class="cvoice-stack" data-voice-tts><section class="cvoice-settings-group cvoice-language-group" aria-label="${esc(tr('modelLanguage'))}"><label class="field"><span class="sr-only">${esc(tr('speechModel'))}</span><select data-voice-field="model">${[TTS_MODEL,TTS_SMALL_MODEL,COSY_MODEL].map(value=>option(value,ttsLabel(value),state.draft.model)).join('')}</select></label><label class="field"><span class="sr-only">${esc(tr('language'))}</span><select data-voice-field="language">${languages}</select></label></section>
          <section class="cvoice-settings-group cvoice-speaker-group" aria-labelledby="voice-speaker-heading"><h3 id="voice-speaker-heading" class="cvoice-settings-heading" aria-label="${esc(tr('speaker'))}">${esc(tr('speaker'))}<span class="cvoice-inline-help" role="note" tabindex="0" title="${esc(tr('voiceHelp'))}" aria-label="${esc(tr('voiceHelp'))}">${renderIcon('circle-info',{size:14})}</span></h3><div data-voice-speaker-picker data-voice-preset></div><label class="field sr-only" data-voice-preset aria-hidden="true"><span class="sr-only">${esc(tr('speaker'))}</span><select data-voice-field="speaker" tabindex="-1">${VOICES.map(value=>option(value,tr('speaker_'+value),state.draft.speaker)).join('')}</select></label>
          <div class="cvoice-stack cvoice-reference" data-voice-reference hidden><label class="field"><span>${esc(tr('cosyVoice'))}</span><select data-voice-reference-preset></select></label><p class="cvoice-muted" data-voice-reference-preset-help></p><div data-voice-reference-custom><div class="cvoice-actions">${button('reference-upload',tr('upload'))}${button('reference-pick',tr('pickAsset'))}<input data-voice-reference-file type="file" accept="audio/*,.wav,.flac,.mp3,.m4a,.ogg,.opus,.aac" hidden></div><p class="cvoice-muted">${esc(tr('referenceHelp'))}</p><p class="cvoice-muted">${esc(tr('referenceGenderHelp'))}</p></div><div data-voice-reference-preview></div><div class="cvoice-reference-asr" data-voice-reference-asr aria-live="polite"></div><details data-voice-reference-script open><summary>${esc(tr('referenceScript'))}</summary><label class="field"><span>${esc(tr('referenceText'))}</span><textarea data-voice-field="referenceText" rows="3" maxlength="3000" placeholder="${esc(tr('referenceTextPlaceholder'))}">${esc(state.draft.referenceText)}</textarea><span>${esc(tr('referenceTextHelp'))}</span></label></details></div>
          </section><section class="cvoice-settings-group cvoice-delivery-group"><label class="field" data-voice-instruction><span>${esc(tr('instruct'))}<span class="cvoice-inline-help" role="note" tabindex="0" title="${esc(tr('instructHelp'))}" aria-label="${esc(tr('instructHelp'))}">${renderIcon('circle-info',{size:14})}</span></span><textarea aria-label="${esc(tr('instruct'))}" data-voice-field="instruct" rows="3" maxlength="500" placeholder="${esc(tr('instructPlaceholder'))}">${esc(state.draft.instruct)}</textarea></label></section></div>
          <div class="cvoice-stack" data-voice-stt hidden><label class="field"><span>${esc(tr('transcriptionModel'))}</span><select data-voice-field="sttModel">${option(ASR_MODEL,'Qwen3-ASR · 0.6B',state.draft.sttModel)}${option(WHISPER_MODEL,'Whisper · large-v3-turbo',state.draft.sttModel)}</select></label><div class="cvoice-microphone" data-voice-microphone><div class="cvoice-actions">${button('microphone-record',tr('microphoneRecord'))}${button('microphone-stop',tr('microphoneStop'))}${button('microphone-cancel',tr('microphoneCancel'))}</div><p class="cvoice-muted" data-voice-mic-status role="status"></p><p class="cvoice-muted">${esc(tr('microphoneHelp'))}</p><p class="cvoice-error" data-voice-mic-error role="alert"></p></div><div class="cvoice-actions">${button('upload',tr('upload'))}${button('pick',tr('pickAsset'))}<input data-voice-file type="file" accept="audio/*,.wav,.flac,.mp3,.m4a,.ogg,.opus,.aac" hidden></div><p class="cvoice-muted">${esc(tr('sourceHelp'))}</p><div data-voice-source></div><label class="field"><span>${esc(tr('language'))}</span><select data-voice-field="sttLanguage">${option('Auto',tr('Auto'),state.draft.sttLanguage)}${LANGUAGES.map(value=>option(value,tr(value),state.draft.sttLanguage)).join('')}</select></label></div>
        ${outputSettingsView()}</div></section></div></aside>${dividerMarkup()}<div class="cvoice-center">
        <div class="cvoice-region cvoice-editor"><section class="cvoice-panel cvoice-editor-card"><header class="composer-panel-header">${stageHeading(state.mode==='tts'?'writing':'transcript','studioWritingKicker','data-voice-writing-heading')}<span class="cvoice-muted" data-voice-count></span></header><div class="cvoice-panel-body">
          <label class="field cvoice-writing" data-voice-tts><span class="sr-only">${esc(tr('writing'))}</span><textarea data-voice-field="text" maxlength="${WRITING_LIMIT}" placeholder="${esc(tr('textPlaceholder'))}">${esc(state.draft.text)}</textarea></label><p class="cvoice-muted" data-voice-text-origin hidden></p>
          <label class="field cvoice-writing" data-voice-stt hidden><span class="sr-only">${esc(tr('transcript'))}</span><textarea data-voice-transcript maxlength="64000" placeholder="${esc(tr('transcriptPlaceholder'))}">${esc(state.transcript)}</textarea></label>
          <div class="cvoice-text-footer" data-voice-stt hidden><span class="cvoice-muted">${esc(tr('transcriptHelp'))}</span><div class="cvoice-actions">${button('read-transcript',tr('readTranscript'),{icon:'volume-2'})}${button('copy',tr('copy'),{icon:'copy'})}${button('restore-transcript',tr('originalTranscript'),{icon:'action-undo'})}</div></div><p class="cvoice-error" data-voice-error role="status"></p>
        </div></section></div>
        <aside class="cvoice-region cvoice-output" id="voice-result-region"><section class="cvoice-panel cvoice-result-card"><header class="composer-panel-header">${stageHeading(state.mode==='tts'?'takes':'result','studioOutputKicker','data-voice-output-heading')}<div class="cvoice-heading-actions">${button('library',tr('library'),{icon:'action-open-library'})}</div></header><div class="cvoice-panel-body"><div data-voice-result></div></div></section><section class="cvoice-panel cvoice-history-card"><header class="composer-panel-header"><h2 data-voice-history-heading>${esc(tr('history'))}</h2></header><div class="cvoice-panel-body"><div class="cvoice-history" data-voice-history></div><p class="cvoice-error" data-voice-history-error role="status"></p></div></section></aside></div>
      </div></div>
      ${renderComposerExecution({label:tr('title'),actions:`${workSession.renderSaveButton()}${button('cancel',tr('cancel'))}<button type="button" class="button primary" data-voice-action="generate" aria-describedby="voice-execution-status">${esc(tr('generate'))}</button>`,titleAttributes:'id="voice-execution-status"'})}
      <dialog id="voice-model-settings" class="cvoice-model-settings" data-voice-model-settings aria-labelledby="voice-model-settings-title"><header class="cvoice-dialog-header"><h2 id="voice-model-settings-title">${esc(tr('modelSettings'))}</h2><div class="cvoice-dialog-actions">${button('refresh',tr('refresh'),{icon:'action-refresh'})}${button('hub',tr('modelHub'),{icon:'box'})}${button('close-model-settings',tr('close'),{icon:'x'})}</div></header><div class="cvoice-dialog-body"><div class="cvoice-model" data-voice-model></div><p class="cvoice-muted" data-voice-tts-help data-voice-tts></p><div class="cvoice-runtime-settings"><label class="field" data-voice-tts><span>${esc(tr('seed'))}</span><input data-voice-field="seed" type="number" min="0" max="2147483647" step="1" value="${state.draft.seed}"></label></div></div><footer class="cvoice-dialog-footer">${button('close-model-settings',tr('settingsDone'),{primary:true})}</footer></dialog>
      <dialog class="cvoice-picker" data-voice-picker><header><h2>${esc(tr('pickerTitle'))}</h2>${button('close-picker',tr('close'),{icon:'x'})}</header><div class="cvoice-picker-body"><input data-voice-query type="search" placeholder="${esc(tr('pickerSearch'))}" aria-label="${esc(tr('pickerSearch'))}"><div class="cvoice-picker-list" data-voice-picker-list></div></div></dialog>
    `;
  }
  function render() {
    return `<section class="cvoice-workspace" data-writing-layout="v2" data-voice-workspace>${workSession.render({toolsHtml:`<button type="button" class="button sf-toggle" data-sf-toggle="voice" aria-expanded="false">${renderIcon('sliders-horizontal')}<span>${esc(st('settings'))}</span></button>`,modesHtml:`<div class="cvoice-modes" role="tablist" aria-label="${esc(workText('mode'))}"><button type="button" role="tab" data-voice-action="mode" data-value="tts" aria-selected="${state.mode==='tts'}">${esc(tr('tts'))}</button><button type="button" role="tab" data-voice-action="mode" data-value="stt" aria-selected="${state.mode==='stt'}">${esc(tr('stt'))}</button></div>`})}
      <div data-voice-start></div></section>`;
  }
  function ensureWorkbench() {
    if(!host||!hasWork()||host.querySelector('.cvoice-scroll'))return;
    host.querySelector('.cvoice-workspace').insertAdjacentHTML('beforeend',renderWorkbench());
    const columns=host.querySelector('.cvoice-body');
    const setup=columns.querySelector('.cvoice-setup');
    setup.dataset.sfDrawerPanel='';setup.querySelector('.cvoice-setup-scroll').dataset.sfDrawerScroll='';
    setup.insertAdjacentHTML('afterbegin',`<div class="sf-drawer-head"><h2>${esc(st('settings'))}</h2><button type="button" class="sf-drawer-close" data-sf-close aria-label="${esc(st('closeSettings'))}" title="${esc(st('closeSettings'))}">${renderIcon('x')}</button></div>`);
    columns.insertAdjacentHTML('afterbegin','<div class="sf-wash cvoice-wash" aria-hidden="true"></div>');
    columns.insertAdjacentHTML('beforeend','<div class="cvoice-dock" data-sf-composer><div class="cvoice-dock-top"><div class="cvoice-way-seg" role="radiogroup" aria-label="'+esc(vs('wayLabel'))+'">'+WAYS.map(id=>'<button type="button" role="radio" data-voice-action="way" data-value="'+id+'" aria-checked="'+(currentWay()===id)+'">'+esc(vs('seg_'+id))+'</button>').join('')+'</div><div data-sf-recipe-slot></div></div><div class="cvoice-script" data-voice-tts></div><div class="cvoice-script cvoice-listen-line" data-voice-stt data-listen-line hidden></div></div>');
    // The script is the request: it rides in the floating composer, like a prompt.
    const dock=columns.querySelector('.cvoice-dock');
    dock.querySelector('.cvoice-script').append(host.querySelector('.cvoice-writing[data-voice-tts]'),host.querySelector('[data-voice-text-origin]'));
    dock.append(host.querySelector('[data-composer-execution]'));
    stageFrame.mount(host.querySelector('.cvoice-workspace'));
    speakerPicker.mount(host.querySelector('[data-voice-speaker-picker]'));
    settingsDeck?.unmount();settingsDeck=mountVoiceSettingsDeck(host.querySelector('.cvoice-setup'));
    const remaining=()=>Math.max(260,logicalRect(columns).width-460-readPanelGeometry(columns).dividerWidth);
    splitters=bindComposerSplitters(columns,{key:'awiw.composer.voice.regions',storage,onResize:(options,value)=>{const frame=host?.querySelector('.cvoice-workspace');if(value===null)frame?.style.removeProperty(options.variable);else frame?.style.setProperty(options.variable,value+'px');},splitters:[{selector:'[data-voice-region-resize="setup"]',panel:'.cvoice-setup',variable:'--cvoice-setup-width',min:260,max:remaining,direction:-1,preservePreferredWidth:true}]});
    microphone=microphoneFactory({getWindow:()=>host?.ownerDocument.defaultView,maxSeconds:120,onState:value=>{micState=value;if(host?.querySelector('[data-voice-microphone]')){paint();if(value.status==='idle'&&value.stopReason&&!micHandling)void finishMicrophone().catch(fail);}}});micState=microphone.getState();
  }
  function clearWorkbench() {
    settingsDeck?.unmount();settingsDeck=null;
    stageFrame.unmount();
    takePlayers.dispose();
    speakerPicker.unmount();
    outputPicker.cancel?.();host?.querySelector('[data-voice-model-settings][open]')?.close();
    for(const node of host.querySelectorAll('.cvoice-scroll,[data-composer-execution],.cvoice-picker,.cvoice-model-settings'))node.remove();
    micEpoch++;microphone?.cancel();microphone=null;micState={status:'idle',supported:false,elapsedSeconds:0};
    splitters?.dispose();splitters=null;
    mediaKey=resultKey=historyKey=modelKey=sourceKey=referenceKey=referenceAsrKey=referencePresetKey='';
  }
  function syncInputs() {
    if(!host||!hasWork())return;ensureWorkbench();
    for(const field of host.querySelectorAll('[data-voice-field]'))field.value=state.draft[field.dataset.voiceField]??'';
    host.querySelector('[data-voice-transcript]').value=state.transcript;
  }
  function blocker() {
    if(castWay())return characterStage.blocker();
    if(speakerPicker.isBusy())return tr('speakerPreviewWorking');
    if(micBusy())return tr(micState.status==='requesting'?'microphoneRequesting':micState.status==='recording'?'microphoneRecording':'microphonePreparing',{time:Math.floor(micState.elapsedSeconds||0)});
    if(state.submitting)return tr('submitting');
    if(state.uploading)return tr('uploading');
    if(state.settingUp||setup()?.status==='running')return tr('installing');
    if(state.jobs.some(active))return phase(state.jobs.find(active));
    if(state.loading)return tr('refreshing');
    if(!model()?.ready)return preparationReason();
    const supportedLanguages=Array.isArray(model()?.languages)?model().languages.map(value=>typeof value==='string'?value:value.id):[];
    if(supportedLanguages.length&&!supportedLanguages.includes(state.mode==='tts'?state.draft.language:state.draft.sttLanguage)&&(state.mode!=='stt'||state.draft.sttLanguage!=='Auto'))return tr('unsupportedLanguage');
    if(state.mode==='tts') {
      if(!state.draft.text.trim())return tr('inputNeeded');
      if(state.draft.text.length>textLimit())return tr('textLimit',{count:textLimit()});
      if(!Number.isSafeInteger(state.draft.seed)||state.draft.seed<0||state.draft.seed>2147483647)return tr('seed');
      if(state.draft.model===COSY_MODEL&&!state.reference)return tr('referenceNeeded');
      if(state.draft.model===COSY_MODEL&&!state.draft.referenceText.trim())return tr(referenceActive(state.referenceAsr)?'referenceAsrRunning':'referenceTextNeeded');
    } else if(!state.source)return tr('sourceNeeded');
    return '';
  }
  function paint() {
    if(!host)return;
    workSession.paint();stageFrame.paint();paintStageRecipeChips();
    const currentWork=hasWork(),start=host.querySelector('[data-voice-start]');
    start.hidden=currentWork;
    if(!currentWork){stopReferenceAsr();if(host.querySelector('.cvoice-scroll'))clearWorkbench();paintHome(start,startMarkup());void recentAudio.load(workSession.getRecentItems());return;}
    ensureWorkbench();host.querySelector('[data-voice-body]').hidden=false;host.querySelector('[data-composer-execution]').hidden=false;
    host.querySelector('.cvoice-workspace').dataset.voiceMode=state.mode;
    recentAudio.cancel();paintHome(start,'');
    splitters?.refresh();
    for(const node of host.querySelectorAll('[data-voice-tts]'))node.hidden=state.mode!=='tts';
    for(const node of host.querySelectorAll('[data-voice-stt]'))node.hidden=state.mode!=='stt';
    for(const node of host.querySelectorAll('[data-voice-preset]'))node.hidden=state.draft.model===COSY_MODEL;
    host.querySelector('[data-voice-instruction]').hidden=state.draft.model!==TTS_MODEL;
    host.querySelector('[data-voice-field=instruct]').disabled=state.draft.model!==TTS_MODEL;
    host.querySelector('[data-voice-reference]').hidden=state.draft.model!==COSY_MODEL;
    host.querySelector('[data-voice-tts-help]').textContent=tr(state.draft.model===TTS_SMALL_MODEL?'smallTtsHelp':state.draft.model===COSY_MODEL?'cosyTtsHelp':'defaultTtsHelp');
    for(const node of host.querySelectorAll('[data-voice-action=mode]')){node.setAttribute('aria-selected',String(node.dataset.value===state.mode));node.disabled=busy();}
    host.querySelector('[data-voice-settings-heading]').textContent=tr('voiceModel');
    host.querySelector('[data-voice-writing-heading]').textContent=tr(state.mode==='tts'?'writing':'transcript');
    host.querySelector('[data-voice-output-heading]').textContent=tr(state.mode==='tts'?'takes':'result');
    const library=host.querySelector('[data-voice-action=library]');
    for(const name of ['aria-label','title','data-composer-tooltip'])library.setAttribute(name,state.mode==='stt'?workText('open'):tr('library'));
    host.querySelector('[data-voice-count]').textContent=tr('characters',{count:(state.mode==='tts'?state.draft.text:state.transcript).length});
    const origin=host.querySelector('[data-voice-text-origin]');origin.hidden=state.mode!=='tts'||!state.textSource;origin.textContent=state.textSource?tr(state.textSource.type==='prompt'?'fromPrompt':'fromTranscript',{name:state.textSource.title||tr('transcript')}):'';
    host.querySelector('[data-voice-error]').textContent=state.error || (state.storageError?tr('storageError'):'');
    host.querySelector('[data-voice-history-error]').textContent=state.historyError;
    host.querySelector('[data-voice-action=refresh]').disabled=state.loading||busy();
    host.querySelector('[data-voice-model-settings] [data-voice-action=hub]').disabled=state.loading||state.settingUp||setup()?.status==='running';
    host.querySelector('[data-voice-action=copy]').disabled=!state.transcript.trim();
    host.querySelector('[data-voice-action=read-transcript]').disabled=!state.transcript.trim()||busy();
    host.querySelector('[data-voice-action=restore-transcript]').disabled=state.mode!=='stt'||!current()?.result?.text||!state.transcriptEdited;
    for(const node of host.querySelectorAll('[data-voice-action=upload],[data-voice-action=pick],[data-voice-action=remove-source],[data-voice-action=reference-upload],[data-voice-action=reference-pick],[data-voice-action=remove-reference]'))node.disabled=busy();
    host.querySelector('[data-voice-field=sttModel]').disabled=busy();
    host.querySelector('[data-voice-field=model]').disabled=busy();
    const generating=state.jobs.find(active),reason=blocker(),generate=host.querySelector('[data-voice-action=generate]'),cancel=host.querySelector('[data-voice-action=cancel]');
    const cast=castWay(),casting=cast&&characterStage.auditioning();
    generate.disabled=!!reason||state.saving;generate.textContent=cast?characterStage.buttonLabel():tr(state.submitting?'submitting':state.mode==='tts'?'generate':'transcribe');
    cancel.hidden=cast?!casting:!generating;cancel.disabled=state.cancelling;
    const script=host.querySelector('[data-voice-field=text]'),placeholder=cast?characterStage.who()?vs('castLinePlaceholder',{name:characterStage.who().name}):vs('castLinePlaceholderNone'):tr('textPlaceholder');if(script.placeholder!==placeholder)script.placeholder=placeholder;
    for(const node of host.querySelectorAll('.cvoice-way-seg [data-voice-action=way]'))node.setAttribute('aria-checked',String(node.dataset.value===currentWay()));
    if(cast&&!characterStage.state.characters&&!characterStage.state.loading&&!characterStage.state.error)void characterStage.load();
    if(cast&&state.draft.character?.auditionId&&characterStage.state.audition?.id!==state.draft.character?.auditionId)void characterStage.poll();
    const started=Date.parse(generating?.startedAt||generating?.createdAt||'');
    const progress=generating?.progress,progressValue=typeof progress==='number'?progress:progress?.value,progressMax=typeof progress==='number'?1:progress?.max;
    const setupRun=setup(),installing=state.settingUp||setupRun?.status==='running';
    paintComposerExecution(host,{state:state.error?'failed':generating?generating.status:micBusy()||installing?'running':reason?'blocked':current()?.status==='complete'?'complete':'ready',active:!!generating||casting||state.submitting||installing||micBusy(),title:generating?phase(generating):reason||tr('ready'),detail:state.error||(installing?setupRun?.message:''),elapsedMs:Number.isFinite(started)&&generating?Date.now()-started:null,value:installing?setupRun?.progress:progressValue,max:installing?1:progressMax,progressLabel:tr(state.mode)});
    const listenTime=host.querySelector('[data-listen-time]');if(listenTime&&micState.status==='recording')listenTime.textContent=listenClock(micState.elapsedSeconds)+' / 2:00';
    paintListenLine();
    paintMicrophone();paintModel();paintOutputFolder();paintSource();paintReferencePresets();paintReference();paintReferenceAsr();paintResult();paintHistory();takePlayers.sync();
    speakerPicker.update({modelId:state.mode==='tts'?state.draft.model:'',speakers:ttsRuntime()?.voices||VOICES,selected:state.draft.speaker,ready:!state.loading&&ttsRuntime()?.ready===true,busy:busy()});
  }
  function microphoneError(code) {
    return tr(({UNSUPPORTED:'microphoneUnsupported',INSECURE_CONTEXT:'microphoneUnsupported',PERMISSION_DENIED:'microphoneDenied',DEVICE_NOT_FOUND:'microphoneMissing',DEVICE_UNAVAILABLE:'microphoneBusy',EMPTY_AUDIO:'microphoneEmpty'}[code])||'microphoneFailed');
  }
  function paintMicrophone() {
    const region=host?.querySelector('[data-voice-microphone]');if(!region)return;
    const capture=['requesting','recording','processing'].includes(micState.status),record=region.querySelector('[data-voice-action=microphone-record]'),stop=region.querySelector('[data-voice-action=microphone-stop]'),cancel=region.querySelector('[data-voice-action=microphone-cancel]');
    record.hidden=capture||micHandling;record.disabled=busy()||state.loading||!model()?.ready||!micState.supported;
    stop.hidden=micState.status!=='recording';stop.disabled=micHandling;
    cancel.hidden=!capture&&!micHandling;cancel.disabled=state.uploading;
    region.dataset.recording=String(micState.status==='recording');
    const status=region.querySelector('[data-voice-mic-status]');
    status.textContent=!micState.supported?tr('microphoneUnsupported'):capture||micHandling?tr(micState.status==='requesting'?'microphoneRequesting':micState.status==='recording'?'microphoneRecording':'microphonePreparing',{time:Math.floor(micState.elapsedSeconds||0)})+(micState.deviceLabel?' · '+micState.deviceLabel:''):tr('microphoneReady');
    region.querySelector('[data-voice-mic-error]').textContent=micState.error?microphoneError(micState.error.code):'';
  }
  async function startMicrophone() {
    if(!hasWork()||state.mode!=='stt'||busy()||state.loading||!model()?.ready||!microphone)return;
    const own=epoch,token=++micEpoch;state.error='';
    try{await microphone.start();}
    catch(error){if(error.name!=='AbortError'&&own===epoch&&token===micEpoch){micState=microphone?.getState()||micState;paint();}}
  }
  async function finishMicrophone() {
    if(!host||!microphone||micHandling||!hasWork()||state.mode!=='stt')return;
    const own=epoch,token=micEpoch;micHandling=true;paint();
    try{
      const captured=await microphone.stop();if(!captured||own!==epoch||token!==micEpoch||!host)return;
      const imported=await readFile(captured.file,'source',{fromMicrophone:true,micToken:token});
      if(!imported||own!==epoch||token!==micEpoch||!host)return;
      micHandling=false;paint();await generate();
    }catch(error){if(error.name!=='AbortError'&&own===epoch&&token===micEpoch){micState=microphone?.getState()||micState;if(!micState.error)state.error=microphoneError(error.code);}}
    finally{if(own===epoch&&token===micEpoch){micHandling=false;paint();}}
  }
  function paintModel() {
    const runtime=model(),name=state.mode==='tts'?ttsLabel(state.draft.model):state.draft.sttModel===WHISPER_MODEL?'Whisper · large-v3-turbo':'Qwen3-ASR · 0.6B';
    const setupRun=setup(),installing=state.settingUp||setupRun?.status==='running';
    const key=JSON.stringify([state.mode,state.draft.model,state.draft.sttModel,runtime,state.loading,setupRun,state.settingUp]);if(key===modelKey)return;modelKey=key;
    const environment=bounded(runtime?.environmentName,300),location=bounded(runtime?.modelPath||runtime?.modelRoot,2000),python=bounded(runtime?.pythonPath,2000);
    const prerequisite=runtimePrerequisite(runtime),statusRows=runtime&&typeof runtime.runtimeReady==='boolean'&&typeof runtime.modelReady==='boolean'
      ? `<p class="cvoice-muted" data-voice-runtime-readiness>${esc(tr('runtimeReadiness'))}: ${esc(tr(runtime.runtimeReady?'ready':'preparationNeeded'))}</p><p class="cvoice-muted" data-voice-model-readiness>${esc(tr('modelFilesReadiness'))}: ${esc(tr(runtime.modelReady?'ready':'modelFilesNeeded'))}</p>`:'';
    host.querySelector('[data-voice-model]').innerHTML=`${!runtime?.ready&&!state.loading?`<p class="cvoice-muted" role="status" data-voice-preparation-reason>${esc(preparationReason(runtime))}</p>`:''}${runtime?.runtimeReady===false&&runtime.modelReady===false&&!prerequisite?`<p class="cvoice-muted">${esc(tr('modelFilesMissing'))}</p>`:''}${installing?`<p class="cvoice-muted" role="status">${esc(setupRun?.message||tr('installing'))}</p>`:''}<section class="cvoice-runtime-details" data-voice-runtime-details><h3>${esc(tr('runtimeDetails'))}</h3><strong>${esc(name)}</strong>${statusRows}${environment?`<p class="cvoice-muted" data-voice-environment>${esc(tr('executionEnvironment'))}: ${esc(environment)}</p>`:''}<p class="cvoice-muted">${esc(tr('runtimeHelp'))}</p>${location||python?`<dl>${location?`<dt>${esc(tr('modelLocation'))}</dt><dd>${esc(location)}</dd>`:''}${python?`<dt>${esc(tr('runtimeLocation'))}</dt><dd>${esc(python)}</dd>`:''}</dl>`:''}</section><div class="cvoice-actions">${prerequisite?button('launcher',tr('openLauncher'),{disabled:state.loading||busy()}):canPrepareRuntime(runtime)?button('setup',tr(installing?'installing':'prepareRuntime'),{disabled:state.loading||busy()||installing}):''}</div>`;
    const chip=host.querySelector('[data-voice-runtime-chip]');chip.dataset.ready=String(!!runtime?.ready&&!state.loading);chip.textContent=state.loading?tr('refreshing'):runtime?.ready?'Ready':tr('setup');
    const notice=host.querySelector('[data-voice-model-notice]');
    notice.innerHTML=!runtime?.ready&&!state.loading?`<p class="cvoice-muted" role="status">${esc(preparationReason(runtime))}</p><div class="cvoice-actions">${prerequisite?button('launcher',tr('openLauncher')):canPrepareRuntime(runtime)?button('setup',tr(installing?'installing':'prepareRuntime'),{disabled:busy()||installing}):''}${button('hub',tr('modelHub'),{icon:'box',disabled:installing})}</div>`:'';notice.hidden=!notice.firstChild;
    const languages=Array.isArray(runtime?.languages)&&runtime.languages.length?runtime.languages:LANGUAGES;
    const normalized=languages.map(value=>typeof value==='string'?value:value.id).filter(Boolean);
    if(state.mode==='stt'&&!normalized.includes('Auto'))normalized.unshift('Auto');
    const field=host.querySelector(`[data-voice-field=${state.mode==='tts'?'language':'sttLanguage'}]`),selected=state.draft[state.mode==='tts'?'language':'sttLanguage'];
    const translated=value=>{const label=tr(value);return label.startsWith('composerVoice.')?value:label;};
    field.innerHTML=normalized.map(value=>option(value,translated(value),selected)).join('')+(!normalized.includes(selected)?option(selected,translated(selected)+' · '+tr('unsupportedLanguage'),selected):'');
    const voices=Array.isArray(ttsRuntime()?.voices)&&ttsRuntime().voices.length?ttsRuntime().voices:VOICES;
    const entries=voices.map(value=>{const id=typeof value==='string'?value:value.id,fallback=VOICE_META[id]||[];return {id,label:typeof value==='object'?value.label:'',gender:value.gender||fallback[0],nativeLanguage:value.nativeLanguage||fallback[1]};}).filter(value=>value.id);
    const voiceOption=value=>option(value.id,`${value.label||tr('speaker_'+value.id).split(' · ')[0]} · ${tr(value.gender||'voiceUnspecified')} · ${tr(value.nativeLanguage||'Auto')} ${tr('nativeLanguage')}`,state.draft.speaker);
    host.querySelector('[data-voice-field=speaker]').innerHTML=['female','male'].map(gender=>`<optgroup label="${esc(tr(gender))}">${entries.filter(value=>value.gender===gender).map(voiceOption).join('')}</optgroup>`).join('')+entries.filter(value=>!['male','female'].includes(value.gender)).map(voiceOption).join('')+(!entries.some(value=>value.id===state.draft.speaker)?option(state.draft.speaker,state.draft.speaker,state.draft.speaker):'');
  }
  function paintSource() {
    const key=JSON.stringify([state.source,!state.source&&state.uploading]);if(key===sourceKey)return;sourceKey=key;
    const source=state.source,url=safeVoiceMediaUrl(source?.url);
    host.querySelector('[data-voice-source]').innerHTML=source?`<div class="cvoice-source"><strong>${esc(source.name)}</strong>${url?`<audio controls preload="metadata" src="${esc(url)}"></audio>`:`<p class="cvoice-muted">${esc(tr('sourceMissing'))}</p>`}<div class="cvoice-actions">${button('remove-source',tr('removeSource'),{icon:'x',disabled:busy()})}</div></div>`:`<p class="cvoice-muted">${esc(tr(state.uploading?'uploading':'emptySource'))}</p>`;
  }
  function paintReference() {
    const key=JSON.stringify([state.reference,!state.reference&&state.uploading]);if(key===referenceKey)return;referenceKey=key;
    const source=state.reference,url=safeVoiceMediaUrl(source?.url);
    const attribution=source?.attribution,links=attribution?['sourceUrl','licenseUrl'].filter(key=>/^https:\/\//.test(attribution[key]||'')).map(key=>`<a href="${esc(attribution[key])}" target="_blank" rel="noopener noreferrer">${esc(tr(key==='licenseUrl'?'voiceLicense':'voiceSource'))}</a>`).join(' · '):'';
    host.querySelector('[data-voice-reference-preview]').innerHTML=source?`<div class="cvoice-source"><strong>${esc(source.presetLabel||source.name)}</strong>${url?`<audio controls preload="metadata" src="${esc(url)}" aria-label="${esc(tr(source.presetId?'previewVoice':'referenceAudio'))}"></audio>`:`<p class="cvoice-muted">${esc(tr('sourceMissing'))}</p>`}${source.presetId&&attribution?`<details class="cvoice-preset-attribution"><summary>${esc(tr('voiceAttribution'))}</summary><p class="cvoice-muted">${esc([attribution.dataset,attribution.creator,attribution.license].filter(Boolean).join(' · '))}</p>${attribution.modifications?`<p class="cvoice-muted">${esc(attribution.modifications)}</p>`:''}${links?`<p>${links}</p>`:''}</details>`:''}<div class="cvoice-actions">${button('remove-reference',tr('removeReference'),{icon:'x',disabled:busy()})}</div></div>`:`<p class="cvoice-muted">${esc(tr(state.uploading?'preparingVoice':'emptyReference'))}</p>`;
  }
  const voicePresets=()=>Array.isArray(state.catalog?.voicePresets)?state.catalog.voicePresets.filter(item=>COSY_PRESETS.includes(item.id)):[];
  function defaultVoicePreset() {
    const language=state.draft.language==='Korean'?'Korean':'English',gender=VOICE_META[state.draft.speaker]?.[0]||'female';
    return voicePresets().find(item=>item.ready&&item.language===language&&item.gender===gender)||voicePresets().find(item=>item.ready&&item.language===language);
  }
  async function ensureDefaultReference() {
    if(!host||!hasWork()||state.mode!=='tts'||state.draft.model!==COSY_MODEL||state.reference||state.loading||busy()||pendingAsset)return;
    const resume=COSY_PRESETS.includes(state.referenceChoice);
    if(!resume&&(state.referenceChoice!=='auto'||state.draft.referenceText.trim()))return;
    const preset=resume?voicePresets().find(item=>item.id===state.referenceChoice&&item.ready):defaultVoicePreset();if(preset)await chooseVoicePreset(preset.id,{automatic:!resume,preserveText:resume&&!!state.draft.referenceText.trim()});
  }
  async function chooseVoicePreset(id,{automatic=false,preserveText=false}={}) {
    const preset=voicePresets().find(item=>item.id===id);if(!preset?.ready||busy())return;
    if(automatic&&(state.reference||state.referenceChoice!=='auto'||state.draft.referenceText.trim()))return;
    const own=epoch,textVersion=state.referenceTextVersion,previousChoice=state.reference?.presetId||'custom';stopReferenceAsr({forget:true});state.referenceChoice=id;state.uploading=true;state.error='';persist();paint();
    try {
      const response=await request('/api/voice/sources',{presetId:id}),source=restoreSource(response.source||response);
      if(!source||source.presetId!==id||!source.referenceText?.trim())throw Error(tr('presetUnavailable'));
      state.reference=source;
      if(!preserveText&&textVersion===state.referenceTextVersion){state.draft.referenceText=source.referenceText;state.referenceTextVersion++;const field=host?.querySelector('[data-voice-field=referenceText]');if(field)field.value=state.draft.referenceText;}
      persist();
    }catch(error){if(error.name!=='AbortError'){state.referenceChoice=previousChoice;state.error=error.message;persist();}}
    finally{if(own===epoch){state.uploading=false;referenceKey='';paint();}}
  }
  function paintReferencePresets() {
    const presets=voicePresets(),selected=state.referenceChoice==='auto'?(state.reference?.presetId||(!state.draft.referenceText.trim()&&defaultVoicePreset()?.id)||'custom'):state.referenceChoice;
    const key=JSON.stringify([presets,selected,state.loading,busy(),state.reference?.presetId]);if(key===referencePresetKey)return;referencePresetKey=key;
    const select=host.querySelector('[data-voice-reference-preset]');
    select.innerHTML=presets.map(item=>`<option value="${esc(item.id)}"${item.id===selected?' selected':''}${!item.ready?' disabled':''}>${esc(`${tr(item.language)} · ${tr(item.gender)}${!item.ready?' · '+tr('presetUnavailable'):''}`)}</option>`).join('')+option('custom',tr('customVoice'),!COSY_PRESETS.includes(selected)?'custom':selected);
    if(COSY_PRESETS.includes(selected)&&!presets.some(item=>item.id===selected))select.insertAdjacentHTML('afterbegin',option(selected,state.reference?.presetLabel||selected,selected));
    select.disabled=state.loading||busy();
    const custom=selected==='custom'||selected==='auto'||!selected;
    host.querySelector('[data-voice-reference-custom]').hidden=!custom;
    host.querySelector('[data-voice-reference-preset-help]').textContent=tr(custom?'customVoiceHelp':'presetVoiceHelp');
    const script=host.querySelector('[data-voice-reference-script]'),presetId=state.reference?.presetId||'';
    if(script.dataset.presetId!==presetId){script.open=!presetId;script.dataset.presetId=presetId;}
    script.querySelector('summary').hidden=!presetId;
  }
  const asrRuntime=id=>id===WHISPER_MODEL?state.catalog?.whisper:state.catalog?.stt||state.catalog?.asr;
  const asrName=id=>id===WHISPER_MODEL?'Whisper large-v3-turbo':'Qwen3-ASR 0.6B';
  const referenceMatches=tracker=>!!tracker&&tracker.sourceId===state.reference?.id&&tracker.sourceRevision===(state.reference?.revision||'');
  const referenceActive=tracker=>active(tracker)||tracker?.status==='submitting';
  async function referenceRequest(url,body,method) {
    // Keep this request independent from the work's AbortController: a late POST
    // must still reveal its run ID so a changed work can cancel that helper.
    const response=await fetcher(url,{method:method||(body===undefined?'GET':'POST'),headers:body===undefined?{}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})}),data=await response.json();
    if(!response.ok)throw Error(data.error?.message||(typeof data.error==='string'?data.error:'')||tr('error'));
    return data;
  }
  const cancelReferenceRun=id=>{if(validId(id))void referenceRequest('/api/voice/runs/'+encodeURIComponent(id),{},'DELETE').catch(()=>{});};
  function stopReferenceAsr({forget=false}={}) {
    referenceEpoch++;referencePolling=false;referenceAutoPending=false;
    if(referenceOwned&&referenceActive(state.referenceAsr)){cancelReferenceRun(state.referenceAsr.runId);state.referenceAsr.status='cancelled';}
    referenceOwned=false;if(forget)state.referenceAsr=null;referenceAsrKey='';
  }
  function applyReferenceText() {
    const tracker=state.referenceAsr;
    if(!referenceMatches(tracker)||tracker.status!=='complete'||!tracker.recognizedText.trim()||tracker.recognizedText.length>3000)return;
    state.draft.referenceText=tracker.recognizedText;state.referenceTextVersion++;tracker.applied=true;
    const field=host?.querySelector('[data-voice-field=referenceText]');if(field)field.value=state.draft.referenceText;
    persist();paint();
  }
  function acceptReferenceRun(run,tracker) {
    if(run?.kind!=='stt'||run?.purpose!=='reference'||run.source?.id!==tracker.sourceId||(run.source?.revision||'')!==tracker.sourceRevision)throw Error(tr('referenceAsrChanged'));
    tracker.runId=run.id;tracker.status=run.status;tracker.phase=run.phase||run.status;tracker.progress=typeof run.progress==='number'?run.progress:null;
    tracker.error=typeof run.error==='string'?run.error:run.error?.message||'';
    if(run.status==='complete') {
      tracker.recognizedText=typeof run.result?.text==='string'?run.result.text:'';
      if(!tracker.recognizedText.trim())tracker.error=tr('referenceAsrEmpty');
      else if(tracker.recognizedText.length>3000)tracker.error=tr('referenceAsrLong');
      else if(!tracker.applied&&state.referenceTextVersion===tracker.textVersion&&state.draft.referenceText===tracker.initialText&&!tracker.initialText.trim())applyReferenceText();
    }
  }
  async function startReferenceAsr() {
    if(!host||!hasWork()||!state.reference||state.reference.presetId||busy())return;
    if(state.loading){referenceAutoPending=true;return;}
    stopReferenceAsr({forget:true});
    const preferred=state.draft.sttModel,selected=[preferred,preferred===WHISPER_MODEL?ASR_MODEL:WHISPER_MODEL].find(id=>asrRuntime(id)?.ready),own=referenceEpoch;
    const tracker=state.referenceAsr={runId:'',sourceId:state.reference.id,sourceRevision:state.reference.revision||'',modelId:selected||preferred,fallback:!!selected&&selected!==preferred,status:selected?'submitting':'unavailable',phase:'queued',progress:null,textVersion:state.referenceTextVersion,initialText:state.draft.referenceText,recognizedText:'',applied:false,error:''};
    persist();paint();if(!selected)return;
    referenceOwned=true;
    try {
      const response=await referenceRequest('/api/voice/runs',{kind:'stt',purpose:'reference',settings:{modelId:selected,language:'Auto'},sourceId:tracker.sourceId}),run=response.run||response;
      if(own!==referenceEpoch||!host||!referenceMatches(tracker)){cancelReferenceRun(run.id);return;}
      acceptReferenceRun(run,tracker);persist();paint();
    }catch(error){if(own===referenceEpoch&&host){tracker.status='failed';tracker.error=error.message;persist();paint();}}
  }
  async function pollReferenceAsr() {
    const tracker=state.referenceAsr;
    if(referencePolling||!host||!hasWork()||!tracker?.runId||!active(tracker)||!referenceMatches(tracker))return;
    referencePolling=true;const own=referenceEpoch;
    try {
      const response=await referenceRequest('/api/voice/runs/'+encodeURIComponent(tracker.runId));
      if(own!==referenceEpoch||!host||!referenceMatches(tracker))return;
      acceptReferenceRun(response.run||response,tracker);persist();paint();
    }catch(error){if(own===referenceEpoch&&host){tracker.status='failed';tracker.error=error.message;persist();paint();}}
    finally{if(own===referenceEpoch)referencePolling=false;}
  }
  function paintReferenceAsr() {
    const slot=host.querySelector('[data-voice-reference-asr]'),tracker=state.referenceAsr;
    const runtime=asrRuntime(tracker?.modelId||state.draft.sttModel),prerequisite=runtimePrerequisite(runtime);
    const key=JSON.stringify([state.reference?.id,tracker,runtime,busy(),state.loading,setup()?.status]);if(key===referenceAsrKey)return;referenceAsrKey=key;
    if(!state.reference||state.reference.presetId){slot.replaceChildren();return;}
    const running=referenceActive(tracker),missing=tracker?.status==='unavailable'&&runtime?.ready!==true,candidate=tracker?.status==='complete'&&tracker.recognizedText&&!tracker.applied;
    slot.innerHTML=`<p class="cvoice-muted">${esc(tr(running?'referenceAsrRunning':missing?'referenceAsrMissing':tracker?.applied?'referenceAsrApplied':candidate?'referenceAsrEdited':tracker?.status==='cancelled'?'referenceAsrCancelled':tracker?.status==='failed'?'referenceAsrFailed':'referenceAsrHelp'))}${tracker&&!missing?' · '+esc(asrName(tracker.modelId)):''}</p>${missing?`<p class="cvoice-muted">${esc(preparationReason(runtime))}</p>`:''}${tracker?.fallback?`<p class="cvoice-muted">${esc(tr('referenceAsrFallback',{model:asrName(tracker.modelId)}))}</p>`:''}${running?`<progress aria-label="${esc(tr('referenceAsrRunning'))}"${Number.isFinite(tracker.progress)?` max="1" value="${Math.max(0,Math.min(1,tracker.progress))}"`:''}></progress><p class="cvoice-muted">${esc(phase(tracker))}</p>`:''}${tracker?.error?`<p class="cvoice-error">${esc(tracker.error)}</p>`:''}${candidate?`<label class="field"><span>${esc(tr('referenceAsrCandidate'))}</span><textarea readonly rows="3" data-voice-reference-recognized>${esc(tracker.recognizedText)}</textarea></label>`:''}<div class="cvoice-actions">${running?button('reference-asr-cancel',tr('cancel')):button('reference-asr-retry',tr('referenceAsrRetry'),{disabled:busy()||state.loading||missing})}${candidate?button('reference-asr-apply',tr('referenceAsrApply'),{disabled:tracker.recognizedText.length>3000}):''}${missing?button('reference-asr-hub',tr('modelHub'),{disabled:state.loading||busy()})+(prerequisite?button('launcher',tr('openLauncher'),{disabled:state.loading||busy()}):canPrepareRuntime(runtime)?button('reference-asr-setup',tr('prepareRuntime'),{disabled:state.loading||busy()}):''):''}</div>`;
  }
  function takePlayer(job,url,{identity='',actions=''}={}){
    return `<div class="cvoice-take-player" data-voice-take-player="${esc(job.id)}" data-duration="${Number(job.result?.duration)||0}"><audio controls preload="metadata" src="${esc(url)}" aria-label="${esc(tr('playTake'))}"></audio><div class="cvoice-player-controls${identity?' cvoice-take-row':''}"><button type="button" class="button composer-icon-button cvoice-play" data-voice-play aria-label="${esc(tr('playTake'))}">${renderIcon('play',{size:16})}</button>${identity}<div data-voice-waveform></div><button type="button" class="button composer-icon-button cvoice-mute" data-voice-mute aria-label="${esc(tr('mute'))}">${renderIcon('volume-2',{size:16})}</button>${actions}</div><p class="cvoice-error" data-voice-playback-error role="status"></p></div>`;
  }
  function audioTake(job,url,selected=false){
    const ids=state.jobIds.filter(id=>state.jobs.some(item=>item.id===id&&item.kind==='tts')),number=Math.max(1,ids.length-ids.indexOf(job.id));
    const speaker=job.settings?.voice||job.settings?.speaker||'',translated=speaker?tr('speaker_'+speaker).split(' · ')[0]:'',voice=translated&&!translated.startsWith('composerVoice.')?translated:job.referenceSource?.presetLabel||job.referenceSource?.name||speaker;
    const saved=hasSavedResult(job),label=tr('takeTitle',{number}),identity=`<button type="button" class="cvoice-take-identity" data-voice-action="select" data-value="${esc(job.id)}" aria-pressed="${selected}" title="${esc(job.settings?.text||label)}"><strong>${esc(label)}${saved?`<span class="cvoice-take-saved" aria-label="${esc(tr('saved'))}" title="${esc(tr('saved'))}">${renderIcon('check',{size:12})}</span>`:''}</strong><small>${esc([voice,resultModel(job)].filter(Boolean).join(' · '))}</small></button>`;
    const details=`<details class="cvoice-take-details"><summary aria-label="${esc(tr('originalSettings'))}" title="${esc(tr('originalSettings'))}">${renderIcon('circle-info',{size:16})}</summary><div class="cvoice-take-details-panel">${selected&&!saved?`<label class="field cvoice-result-name"><span>${esc(tr('resultName'))}</span><input data-voice-result-name maxlength="160" value="${esc(state.resultName)}" placeholder="${esc(tr('resultNamePlaceholder'))}"></label>`:''}<p class="cvoice-muted">${esc(phase(job))}${job.result?.audioProcessing?.type==='loudness-normalization'?' · '+esc(tr(job.result.audioProcessing.status==='applied'?'volumeMatched':job.result.audioProcessing.status==='silence-preserved'?'volumeSilence':'volumePeakOnly')):''}</p><pre class="cvoice-settings-preview">${esc(JSON.stringify(job.settings||{},null,2))}</pre></div></details>`;
    const actions=`<div class="cvoice-take-actions">${saved?button('show-asset',tr('showAsset'),{icon:'action-open-library',value:job.id}):button('save-result',tr(state.saving?'saving':'saveAudio'),{icon:'save',value:job.id,disabled:state.saving})}${button('reuse',tr('reuse'),{icon:'action-reuse-settings',value:job.id,disabled:busy()})}${details}</div>`;
    return `<article class="cvoice-audio-take" data-selected="${selected}">${takePlayer(job,url,{identity,actions})}</article>`;
  }
  const speakerName=id=>{const value=tr('speaker_'+id);return value.startsWith('composerVoice.')?id:value.split(' · ')[0];};
  const takeNumber=job=>{const ids=state.jobIds.filter(id=>state.jobs.some(item=>item.id===id&&item.kind==='tts'));return Math.max(1,ids.length-ids.indexOf(job.id));};
  function takeVoice(job){
    const speaker=job.settings?.voice||job.settings?.speaker||'',cosy=ttsModel(job.settings?.modelId||job.settings?.model)===COSY_MODEL;
    return cosy?{id:'',name:job.referenceSource?.presetLabel||job.referenceSource?.name||tr('referenceAudio'),colors:CLONE_COLORS,meta:[]}:{id:speaker,name:speakerName(speaker),colors:VOICE_COLORS[speaker]||VOICE_COLORS.ryan,meta:VOICE_META[speaker]||[]};
  }
  const voiceColors=colors=>`--cvoice-c1:${colors[0]};--cvoice-c2:${colors[1]}`;
  function takeDetails(job,selected){
    const saved=hasSavedResult(job);
    return `<details class="cvoice-take-details"><summary aria-label="${esc(tr('originalSettings'))}" title="${esc(tr('originalSettings'))}">${renderIcon('circle-info',{size:16})}</summary><div class="cvoice-take-details-panel">${selected&&!saved?`<label class="field cvoice-result-name"><span>${esc(tr('resultName'))}</span><input data-voice-result-name maxlength="160" value="${esc(state.resultName)}" placeholder="${esc(tr('resultNamePlaceholder'))}"></label>`:''}<p class="cvoice-muted">${esc(phase(job))}${job.result?.audioProcessing?.type==='loudness-normalization'?' · '+esc(tr(job.result.audioProcessing.status==='applied'?'volumeMatched':job.result.audioProcessing.status==='silence-preserved'?'volumeSilence':'volumePeakOnly')):''}</p><pre class="cvoice-settings-preview">${esc(JSON.stringify(job.settings||{},null,2))}</pre></div></details>`;
  }
  // The chosen take owns the stage: who reads it, its waveform, and the script as subtitles.
  function heroTake(job,url,{peek=false}={}){
    const voice=takeVoice(job),saved=hasSavedResult(job),number=takeNumber(job),instruct=bounded(job.settings?.instruct,500).trim();
    const traits=[voice.meta[0]?tr(voice.meta[0]):'',voice.meta[1]?vs('nativeVoice',{language:tr(voice.meta[1])}):'',job.settings?.language?vs('readsIn',{language:tr(job.settings.language)}):''].filter(Boolean).join(' · ');
    const made=Date.parse(job.completedAt||job.updatedAt||job.createdAt||''),time=Number.isFinite(made)?new Date(made).toLocaleTimeString(getLocale()==='ko'?'ko-KR':'en-US',{hour:'2-digit',minute:'2-digit'}):'';
    const seconds=Number(job.result?.duration),file=(state.resultName.trim()||tr('takeTitle',{number})).replace(/[\\/:*?"<>|]+/g,' ')+'.wav';
    const acts=peek?`<div class="cvoice-acts">${renderComposerIconLink({icon:'download',label:vs('downloadWav'),href:url,download:file,className:'cvoice-download'})}${takeDetails(job,false)}</div>`:`<div class="cvoice-acts">${saved?button('show-asset',tr('showAsset'),{icon:'action-open-library',value:job.id}):button('save-result',tr(state.saving?'saving':'saveAudio'),{icon:'save',value:job.id,disabled:state.saving})}${renderComposerIconLink({icon:'download',label:vs('downloadWav'),href:url,download:file,className:'cvoice-download'})}${button('reuse',tr('reuse'),{icon:'action-reuse-settings',value:job.id,disabled:busy()})}<span class="cvoice-acts-rule" aria-hidden="true"></span>${button('library',tr('library'),{icon:'library-big'})}${takeDetails(job,true)}</div>`;
    return `<article class="cvoice-audio-take cvoice-hero" data-selected="true" style="${voiceColors(voice.colors)}"><div class="cvoice-hero-main"><header class="cvoice-who">${voiceMark(voice.id||voice.name,voice.colors,'cvoice-sig',7)}<div class="cvoice-who-text"><h2>${esc(voice.name)}</h2><p>${esc(traits)}${instruct?` · <q>${esc(instruct)}</q>`:''}</p></div><p class="cvoice-who-meta">${peek?'':`<b>${esc(tr('takeTitle',{number}))}</b>`}${saved?`<span class="cvoice-take-saved" aria-label="${esc(tr('saved'))}" title="${esc(tr('saved'))}">${renderIcon('check',{size:12})}</span>`:''}${peek?'':' · '}${esc(resultModel(job))}<br>WAV${time?' · '+esc(time):''}${Number.isFinite(seconds)&&seconds>0?' · '+esc(clock(seconds)):''}</p></header>${takePlayer(job,url)}<div class="cvoice-subs" data-voice-subs title="${esc(vs('subsEstimate'))}"><p data-sub="prev"></p><p data-sub="cur"></p><p data-sub="next"></p></div></div>${acts}</article>`;
  }
  // The line of light lives on the empty and making stages: it breathes, swells while a voice plays, and takes the voice's colour.
  let line=null,lineCanvas=null;
  function paintLine(){
    const canvas=host?.querySelector('[data-voice-result] [data-voice-line]')||null;
    if(canvas!==lineCanvas){line?.dispose();line=canvas?mountVoiceLightLine(canvas,{signal:controller?.signal}):null;lineCanvas=canvas;}
    if(state.mode==='stt'){
      const Window=host?.ownerDocument.defaultView;
      if(micState.status==='recording'&&line)listen.follow(microphone?.getStream?.(),Window,level=>line?.set({level:.1+level*.9,color:transcribeColor()}));
      else{listen.quiet();const job=current();line?.set({level:job&&job.kind==='stt'&&active(job)?.45:state.uploading||micState.status!=='idle'?.32:.12,color:transcribeColor()});}
      return;
    }
    if(!line)return;
    const job=current(),making=Boolean(job&&active(job)),playing=Boolean(speakerPicker.status().playing),way=state.wayHover||currentWay();
    const cand=castWay()?characterStage.state.playing:-1;
    if(castWay()){line.set({level:cand>=0||characterStage.state.ownPlaying?.85:characterStage.auditioning()?.4:characterStage.state.directing?.3:.12,color:cand>=0?CANDIDATE_COLORS[cand]:CHARACTER_COLOR});return;}
    line.set({level:playing?.85:making?.45:state.draft.text.trim()?.22:.1,color:making?takeVoice(job).colors[0]:way==='character'?CHARACTER_COLOR:readerColor()});
  }
  function makingTake(job){
    const voice=takeVoice(job);
    return `<div class="cvoice-making" data-voice-line-area style="${voiceColors(voice.colors)}"><canvas class="cvoice-line" data-voice-line aria-hidden="true"></canvas>${voiceMark(voice.id||voice.name,voice.colors,'cvoice-sig is-working',7)}<h2>${esc(phase(job))}</h2><p>${esc([voice.name,resultModel(job)].filter(Boolean).join(' · '))}</p></div>`;
  }
  // Before the first take: the room is quiet but for a line of light; choose how the voice is made, then write (or borrow) the words.
  const readerColor=()=>state.draft.model===COSY_MODEL?CLONE_COLORS[0]:(VOICE_COLORS[state.draft.speaker]||VOICE_COLORS.ryan)[0];
  function emptyStage(){
    const way=currentWay(),locked=busy(),cosy=state.draft.model===COSY_MODEL;
    const wayButton=id=>`<button type="button" role="radio" class="cvoice-way" data-voice-action="way" data-value="${id}" aria-checked="${way===id}" style="--cvoice-way:${id==='character'?CHARACTER_COLOR:readerColor()}"${locked?' disabled':''}><i>${esc(vs('way_'+id+'_kicker'))}</i><b>${esc(vs('way_'+id))}</b><span>${esc(vs('way_'+id+'_help'))}</span></button>`;
    const starters=state.draft.text.trim()?'':`<p class="cvoice-starters"><em>${esc(vs('startersLabel'))}</em>${STARTERS.map(id=>`<button type="button" class="cvoice-starter" data-voice-action="starter" data-value="${id}">${esc(vs('starter_'+id))}</button>`).join('')}</p>`;
    return `<div class="cvoice-hello" data-voice-line-area data-way="${way}"><canvas class="cvoice-line" data-voice-line aria-hidden="true"></canvas><header><span class="cvoice-hello-kicker">${esc(vs('helloKicker'))}</span><h2>${esc(vs('helloTitle'))}</h2><p>${esc(vs(way==='character'?'helloHelpCharacter':'helloHelp'))}</p></header><div class="cvoice-ways" role="radiogroup" aria-label="${esc(vs('wayLabel'))}">${wayButton('reader')}<span class="cvoice-ways-rule" aria-hidden="true"></span>${wayButton('character')}</div>${cosy&&way==='reader'?`<p class="cvoice-muted cvoice-cosy-note">${esc(vs('cosyNote'))}</p>`:''}${starters}</div>`;
  }
  function paintSubs(){
    const box=host?.querySelector('[data-voice-result] [data-voice-subs]');if(!box)return;
    const job=state.mode==='tts'&&state.peekRun||current(),list=voiceSentences(job?.settings?.text),audio=box.closest('.cvoice-hero')?.querySelector('audio');
    const duration=Number(audio?.duration)>0&&Number.isFinite(audio.duration)?audio.duration:Number(job?.result?.duration)||0;
    const index=voiceSentenceAt(list,duration>0?(Number(audio?.currentTime)||0)/duration:0);
    if(box.dataset.index===String(index)&&box.dataset.count===String(list.length))return;
    const moved=box.dataset.index!==undefined;box.dataset.index=String(index);box.dataset.count=String(list.length);
    for(const [name,value] of [['prev',list[index-1]],['cur',list[index]],['next',list[index+1]]])box.querySelector(`[data-sub=${name}]`).textContent=value||'';
    if(moved){box.classList.remove('is-step');void box.offsetWidth;box.classList.add('is-step');}
  }
  // Transcribe's stage: the room asks for a sound, then shows it, then the words taken down from it.
  function paintListen(job,slot){
    const stt=job?.kind==='stt'?job:null,running=Boolean(stt&&active(stt)),same=!state.source||!stt?.source?.id||stt.source.id===state.source.id;
    const complete=Boolean(stt&&stt.status==='complete'&&same),src=complete||running?stt.source||state.source:state.source;
    const capturing=micState.status!=='idle'&&micState.status!=='error';
    const stage=complete&&!capturing&&!state.uploading?'done':src&&!capturing&&!state.uploading?'source':'hello';
    const url=src?safeVoiceMediaUrl(src.url):'',failed=stt&&stt.status==='failed'&&same?(typeof stt.error==='string'?stt.error:stt.error?.message||tr('error')):'';
    const workspace=host.querySelector('.cvoice-workspace');if(workspace.dataset.sttStage!==stage)workspace.dataset.sttStage=stage;
    const micNote=micState.error?microphoneError(micState.error.code):!micState.supported?tr('microphoneUnsupported'):failed&&!src?failed:'';
    const saved=complete&&hasSavedResult(stt),key='stt:'+JSON.stringify([stage,micState.status,state.uploading,src?.id,url,stt?.id,stt?.status,running?phase(stt):'',failed,micNote,busy(),state.loading,!!model()?.ready,saved,stt?.saved?.workId,state.saving,getLocale()]);
    if(resultKey===key){listen.hydrate(slot,host.ownerDocument.defaultView);paintLine();return;}
    if(stage==='hello')slot.innerHTML=listen.hello({mic:micState.status,uploading:state.uploading,disabled:busy(),micDisabled:busy()||state.loading||!model()?.ready||!micState.supported,micNote});
    else if(stage==='source')slot.innerHTML=listen.source({source:src,url,running,phase:running?phase(stt):'',error:failed,disabled:busy()});
    else{
      const savedWork=Boolean(stt.saved?.workId),seconds=Number(stt.result?.duration);
      const details=`<details class="cvoice-take-details cvoice-listen-details"><summary aria-label="${esc(tr('originalSettings'))}" title="${esc(tr('originalSettings'))}">${renderIcon('circle-info',{size:16})}</summary><div class="cvoice-take-details-panel">${saved?'':`<label class="field cvoice-result-name"><span>${esc(tr('resultName'))}</span><input data-voice-result-name maxlength="160" value="${esc(state.resultName)}" placeholder="${esc(tr('resultNamePlaceholder'))}"></label>`}<p class="cvoice-muted">${esc([phase(stt),resultModel(stt),Number.isFinite(seconds)&&seconds>0?tr('duration',{seconds:Math.round(seconds*100)/100}):''].filter(Boolean).join(' · '))}</p><pre class="cvoice-settings-preview">${esc(JSON.stringify(stt.settings||{},null,2))}</pre></div></details>`;
      const actions=`${saved?button('show-asset',tr(savedWork?'showWork':'showAsset'),{icon:'action-open-library'}):button('save-result',tr(state.saving?'saving':'saveText'),{icon:'save',disabled:state.saving})}${button('reuse',tr('reuse'),{icon:'action-reuse-settings',disabled:busy()})}${details}`;
      slot.innerHTML=listen.done({name:src?.name||tr('stt'),url,actions});
    }
    resultKey=key;listen.hydrate(slot,host.ownerDocument.defaultView);paintLine();
  }
  // Transcribe's line in the composer: the sound to take down, as Video's starting image sits in its text line.
  let listenLineKey='';
  function paintListenLine(){
    const line=host?.querySelector('[data-listen-line]');if(!line||state.mode!=='stt')return;
    const recording=micState.status==='recording',capturing=micState.status!=='idle'&&micState.status!=='error',src=state.source;
    const key=JSON.stringify([recording,capturing,state.uploading,src?.id,src?.name,busy(),state.loading,!!model()?.ready,micState.supported,getLocale()]);
    if(key!==listenLineKey||!line.firstChild){
      listenLineKey=key;
      const small=(action,label,disabled)=>`<button type="button" class="cvoice-line-action" data-voice-action="${action}"${disabled?' disabled':''}>${esc(label)}</button>`;
      line.innerHTML=recording?`<span class="cvoice-line-rec"><i aria-hidden="true"></i>${esc(vs('listenRecording'))} <b data-listen-line-time>0:00</b></span>${small('microphone-stop',vs('listenStop'),false)}${small('microphone-cancel',vs('listenCancel'),false)}`
        :capturing||state.uploading?`<span class="cvoice-line-hint">${esc(vs(state.uploading?'listenUploading':micState.status==='requesting'?'listenOpening':'listenPreparing'))}</span>`
        :src?`<span class="cvoice-line-source" title="${esc(src.name)}">♪ <b>${esc(src.name)}</b>${button('remove-source',vs('listenRemove'),{icon:'x',disabled:busy()})}</span>${small('upload',vs('listenLineChange'),busy())}`
        :`<span class="cvoice-line-hint">${esc(vs('listenLineHint'))}</span>${small('microphone-record',vs('listenLineRecord'),busy()||state.loading||!model()?.ready||!micState.supported)}${small('upload',vs('listenLineFile'),busy())}${small('pick',vs('listenLineAsset'),busy())}`;
    }
    const time=line.querySelector('[data-listen-line-time]');if(time)time.textContent=listenClock(micState.elapsedSeconds);
  }
  function paintResult() {
    const job=current(),slot=host.querySelector('[data-voice-result]');
    const washJob=state.mode==='tts'?state.peekRun||job:null,wash=washJob&&washJob.kind!=='stt'?takeVoice(washJob).colors:state.draft.model===COSY_MODEL?CLONE_COLORS:VOICE_COLORS[state.draft.speaker]||VOICE_COLORS.ryan,center=host.querySelector('.cvoice-center');
    if(center){center.style.setProperty('--cvoice-w1',wash[0]);center.style.setProperty('--cvoice-w2',wash[1]);}
    if(state.peekRun&&state.mode==='tts'){
      const run=state.peekRun,url=safeVoiceMediaUrl(run.result?.url||`/api/voice/runs/${encodeURIComponent(run.id)}/file`),peekKey='peek:'+JSON.stringify([run.id,url,busy()]);
      if(resultKey!==peekKey){slot.innerHTML=`<div class="cvoice-peek"><div class="cvoice-peek-bar" role="status"><span>${esc(st('peekFrom'))}</span><button type="button" class="button primary" data-voice-action="peek-take"${busy()?' disabled':''}>${esc(st('peekTake'))}</button><button type="button" class="button" data-voice-action="peek-close">${esc(st('peekClose'))}</button></div>${heroTake(run,url,{peek:true})}</div>`;resultKey=peekKey;mediaKey=url;}
      paintSubs();return;
    }
    if(castWay()){const castKey='cast:'+characterStage.key()+getLocale();if(resultKey!==castKey){slot.innerHTML=characterStage.render();resultKey=castKey;characterStage.state.playing=-1;characterStage.state.ownPlaying=false;}paintLine();return;}
    if(state.mode==='stt'){paintListen(job,slot);return;}
    if(!job&&state.mode==='tts'){const emptyKey='hello:'+JSON.stringify([currentWay(),state.draft.model,!state.draft.text.trim(),busy(),getLocale()]);if(resultKey!==emptyKey){slot.innerHTML=emptyStage();resultKey=emptyKey;}paintLine();return;}
    if(!job){const emptyKey='empty:'+state.mode;if(resultKey!==emptyKey){slot.innerHTML=`<div class="cvoice-empty"><strong>${esc(tr(state.mode==='tts'?'emptyTakes':'emptyResult'))}</strong><p>${esc(tr(state.mode==='tts'?'emptyTakesHelp':'emptyResultHelp'))}</p></div>`;resultKey=emptyKey;}return;}
    const url=safeVoiceMediaUrl(job.result?.url || (job.kind==='tts'&&job.status==='complete'?`/api/voice/runs/${encodeURIComponent(job.id)}/file`:''));
    const structure=JSON.stringify([job.id,job.kind,job.status,job.kind==='tts'&&active(job)?job.phase:'',url,job.saved?.assetId,job.saved?.workId,job.result?.duration,job.result?.audioProcessing,job.error,state.saving]);
    if(structure!==resultKey){
      const audio=slot.querySelector('audio'),sameAudio=audio&&mediaKey===url;
      const saved=hasSavedResult(job),savedWork=Boolean(job.saved?.workId);
      slot.innerHTML=job.kind==='tts'&&job.status==='complete'&&url?heroTake(job,url):job.kind==='tts'&&active(job)?makingTake(job):`<div class="cvoice-result"><div class="cvoice-result-meta"><span class="cvoice-result-title">${esc(tr(job.kind))} · ${esc(phase(job))} · ${esc(resultModel(job))}</span>${Number.isFinite(job.result?.duration)?`<span class="cvoice-muted">${esc(tr('duration',{seconds:Math.round(job.result.duration*100)/100}))}</span>`:''}${job.result?.audioProcessing?.type==='loudness-normalization'?`<span class="cvoice-muted" data-voice-volume>${esc(tr(job.result.audioProcessing.status==='applied'?'volumeMatched':job.result.audioProcessing.status==='silence-preserved'?'volumeSilence':'volumePeakOnly'))}</span>`:''}${job.source?.name?`<span class="cvoice-muted">${esc(tr('filename',{name:job.source.name}))}</span>`:''}${saved?`<span class="cvoice-saved-tag">${esc(tr(savedWork?'savedWork':'saved'))}</span>`:''}</div><div data-voice-audio>${url?takePlayer(job,url):''}</div>${job.kind==='stt'&&job.result?.text?`<div class="cvoice-transcript-preview" data-voice-transcript-preview></div>`:''}${job.error?`<p class="cvoice-error">${esc(typeof job.error==='string'?job.error:job.error.message||tr('error'))}</p>`:''}${job.status==='complete'?`<div class="cvoice-result-actions">${saved?'':`<label class="field cvoice-result-name"><span class="sr-only">${esc(tr('resultName'))}</span><input data-voice-result-name maxlength="160" value="${esc(state.resultName)}" placeholder="${esc(tr('resultNamePlaceholder'))}"></label>` }<div class="cvoice-actions">${saved?'':button('save-result',tr(state.saving?'saving':job.kind==='tts'?'saveAudio':'saveText'),{disabled:state.saving})}${saved?button('show-asset',tr(savedWork?'showWork':'showAsset'),{icon:'action-open-library'}):''}${button('reuse',tr('reuse'),{icon:'action-reuse-settings',disabled:busy()})}</div></div>`:''}<details><summary>${esc(tr('originalSettings'))}</summary><pre class="cvoice-settings-preview">${esc(JSON.stringify(job.settings||{},null,2))}</pre></details></div>`;
      if(sameAudio)slot.querySelector('audio')?.replaceWith(audio);mediaKey=url;resultKey=structure;
    }
    const preview=slot.querySelector('[data-voice-transcript-preview]');if(preview)preview.textContent=state.transcripts[job.id]?.text??job.result.text;
    paintSubs();paintLine();
  }
  // Results from other works are listed only once their file is confirmed to still exist (a deleted file keeps its record).
  const otherAlive=new Map();
  function checkOtherFile(id,url){
    if(!url||otherAlive.has(id))return;otherAlive.set(id,'checking');
    fetcher(url,{headers:{Range:'bytes=0-0'}}).then(response=>{response.body?.cancel?.();return response.ok;},()=>false).then(alive=>{otherAlive.set(id,alive);if(host){historyKey='';paint();};});
  }
  function whenLabel(made){
    if(!Number.isFinite(made))return '';
    const now=Date.now(),day=new Date();day.setHours(0,0,0,0);const locale=getLocale()==='ko'?'ko-KR':'en-US';
    if(now-made<120000)return vs('justNow');
    if(made>=day.getTime())return new Date(made).toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    if(made>=day.getTime()-86400000)return vs('yesterday');
    return new Date(made).toLocaleDateString(locale,{month:'numeric',day:'numeric'});
  }
  // A row: the voice's mark, then what it is (this work: "Take n · voice"; elsewhere: the script's opening) and when.
  function railTake(job,other=false){
    const voice=takeVoice(job),seconds=Number(job.result?.duration),complete=job.status==='complete',made=Date.parse(job.createdAt||'');
    const length=Number.isFinite(seconds)&&seconds>0?clock(seconds):'';
    const title=other?bounded(String(job.settings?.text||'').replace(/\s+/g,' ').trim(),80)||voice.name:tr('takeTitle',{number:takeNumber(job)})+' · '+voice.name;
    const meta=complete?(other?[voice.name,length,whenLabel(made)]:[length,whenLabel(made)]):[phase(job)];
    return `<button type="button" class="cvoice-rail-take${other?' is-other':''}" data-voice-action="${other?'peek':'select'}" data-value="${esc(job.id)}" aria-pressed="${other?state.peekRun?.id===job.id:!state.peekRun&&job.id===state.selectedJobId}" data-status="${esc(job.status||'')}" title="${esc(bounded(job.settings?.text,200))}" style="${voiceColors(voice.colors)}">${voiceMark(voice.id||voice.name,voice.colors)}<span><b>${esc(title)}</b><small>${esc(meta.filter(Boolean).join(' · '))}</small></span></button>`;
  }
  function paintHistory() {
    const heading=host.querySelector('[data-voice-history-heading]');
    if(state.mode==='tts'){
      // This work's takes first (newest first), then a few recent results from other works; the rest on request.
      const mine=state.jobIds.map(id=>state.jobs.find(item=>item.id===id&&item.kind==='tts')).filter(Boolean),others=state.otherRuns.filter(run=>{checkOtherFile(run.id,safeVoiceMediaUrl(run.result?.url||`/api/voice/runs/${encodeURIComponent(run.id)}/file`));return otherAlive.get(run.id)===true;}),shown=state.railAll?others:others.slice(0,4);
      if(heading.textContent!==tr('takes'))heading.textContent=tr('takes');
      const key='rail:'+JSON.stringify([[...mine,...others].map(item=>[item.id,item.status,item.phase,item.result?.duration,item.settings?.voice||item.settings?.speaker,Math.floor((Date.now()-Date.parse(item.createdAt||''))/60000)>1]),state.selectedJobId,state.peekRun?.id,state.railAll,getLocale()]);
      if(key!==historyKey){historyKey=key;host.querySelector('[data-voice-history]').innerHTML=mine.map(item=>railTake(item)).join('')+(others.length?`<p class="cvoice-rail-label">${esc(vs('otherWorks'))}</p>${shown.map(item=>railTake(item,true)).join('')}${others.length>4?`<button type="button" class="cvoice-rail-more" data-voice-action="rail-more" aria-expanded="${state.railAll}">${esc(state.railAll?vs('railLess'):vs('railMore',{count:others.length}))}</button>`:''}`:'');}
      return;
    }
    heading.textContent=tr('history');
    const items=state.jobs.filter(item=>state.jobIds.includes(item.id)&&(state.mode!=='tts'||item.id!==state.selectedJobId));
    const key=JSON.stringify([items.map(item=>[item.id,item.kind,item.status,item.settings?.text?.slice(0,60),item.source?.name,item.saved]),state.selectedJobId,state.saving]);if(key===historyKey)return;historyKey=key;
    host.querySelector('[data-voice-history]').innerHTML=items.length?items.map(job=>{
      const url=job.kind==='tts'&&job.status==='complete'?safeVoiceMediaUrl(job.result?.url||`/api/voice/runs/${encodeURIComponent(job.id)}/file`):'';
      return url?audioTake(job,url):`<article class="cvoice-history-item"><button type="button" data-voice-action="select" data-value="${esc(job.id)}" aria-pressed="${job.id===state.selectedJobId}"><strong>${esc(job.kind==='tts'?bounded(job.settings?.text,70):job.source?.name||tr('stt'))}</strong><small>${esc(tr(job.kind))} · ${esc(phase(job))} · ${esc(resultModel(job))}</small></button></article>`;
    }).join(''):`<p class="cvoice-muted">${esc(tr('noHistory'))}</p>`;
  }
  async function refresh() {
    if(refreshing||!host||!hasWork())return;
    const own=epoch;refreshing=true;state.loading=true;paint();
    try{state.catalog=await request('/api/voice/catalog');state.error='';}
    catch(error){if(error.name!=='AbortError')state.error=error.message;}
    finally{if(own===epoch){refreshing=false;state.loading=false;paint();if(referenceAutoPending){referenceAutoPending=false;void startReferenceAsr();}void ensureDefaultReference();}}
  }
  function acceptRun(run,{select=false}={}) {
    if(!run?.id||!validId(run.id)||run.purpose==='reference')return;
    const index=state.jobs.findIndex(item=>item.id===run.id);if(index>=0)state.jobs[index]=run;else state.jobs.unshift(run);
    if(!state.jobIds.includes(run.id))state.jobIds.unshift(run.id);
    if(select||!state.selectedJobId)state.selectedJobId=run.id;
    if(run.id===state.selectedJobId&&run.kind==='stt'&&run.status==='complete'&&typeof run.result?.text==='string') {
      const edited=state.transcripts[run.id];
      state.transcript=bounded(edited?.text??run.result.text,64000);state.transcriptEdited=edited?.edited===true;
      const field=host?.querySelector('[data-voice-transcript]');if(field&&field.value!==state.transcript)field.value=state.transcript;
    }
  }
  async function poll() {
    if(polling||!host||!hasWork())return;
    const own=epoch;polling=true;
    try{
      const response=await request('/api/voice/runs'),runs=Array.isArray(response.items)?response.items:[];
      for(const run of runs)if(state.jobIds.includes(run.id))acceptRun(run);
      state.otherRuns=runs.filter(run=>validId(run?.id)&&!state.jobIds.includes(run.id)&&run.kind==='tts'&&run.purpose!=='reference'&&run.status==='complete').sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||''))).slice(0,24);
      if(state.peekRun&&!state.otherRuns.some(run=>run.id===state.peekRun.id))state.peekRun=null;
      const missing=state.jobIds.filter(id=>!runs.some(run=>run.id===id)&&!state.jobs.some(run=>run.id===id));
      for(const id of missing){try{const value=await request('/api/voice/runs/'+encodeURIComponent(id));acceptRun(value.run||value);}catch(error){if(error.name==='AbortError')throw error;}}
      state.historyError='';persist();
    }catch(error){if(error.name!=='AbortError')state.historyError=error.message;}
    finally{if(own===epoch){polling=false;paint();}}
  }
  async function generate() {
    if(!hasWork()||blocker()||busy())return;
    const kind=state.mode,cosy=state.draft.model===COSY_MODEL,settings=kind==='tts'?{modelId:state.draft.model,text:state.draft.text,language:state.draft.language,instruct:state.draft.model===TTS_MODEL?state.draft.instruct:'',seed:state.draft.seed,format:'wav',...(cosy?{referenceText:state.draft.referenceText}:{speaker:state.draft.speaker})}:{modelId:state.draft.sttModel,language:state.draft.sttLanguage};
    const own=epoch;state.submitting=true;state.error='';paint();
    try{const response=await request('/api/voice/runs',{kind,settings,...(kind==='stt'?{sourceId:state.source.id}:cosy?{referenceSourceId:state.reference.id}:{})});acceptRun(response.run||response,{select:true});if(kind==='stt'){state.transcript='';state.transcriptEdited=false;host.querySelector('[data-voice-transcript]').value='';}state.resultName='';persist();}
    catch(error){if(error.name!=='AbortError')state.error=error.message;}
    finally{if(own===epoch){state.submitting=false;paint();}}
  }
  async function uploadSource(body,purpose='source',{autoReferenceAsr=true,fromMicrophone=false}={}) {
    if(busy()&&!(fromMicrophone&&micHandling&&!state.uploading&&!state.submitting&&!state.jobs.some(active)))return;
    const own=epoch,previousReference=state.reference?.id,textVersion=state.referenceTextVersion;let imported=false;if(purpose==='reference')stopReferenceAsr({forget:true});state.uploading=true;state.error='';paint();
    try{const response=await request('/api/voice/sources',body);const source=restoreSource(response.source||response);if(!source)throw Error(tr('sourceMissing'));if(purpose==='reference'){state.reference=source;state.referenceChoice=source.presetId||'custom';state.mode='tts';if(autoReferenceAsr&&previousReference&&textVersion===state.referenceTextVersion){state.draft.referenceText='';state.referenceTextVersion++;const field=host?.querySelector('[data-voice-field=referenceText]');if(field)field.value='';}imported=true;}else{state.source=source;state.mode='stt';}persist();return source;}
    catch(error){if(error.name!=='AbortError')state.error=error.message;}
    finally{if(own===epoch){state.uploading=false;if(purpose==='reference')referenceKey='';else sourceKey='';paint();if(imported&&autoReferenceAsr)void startReferenceAsr();}}
  }
  async function readFile(file,purpose='source',options={}) {
    if(!file)return;
    const own=epoch;
    const FileReader=host.ownerDocument.defaultView.FileReader;
    const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);});
    if(own!==epoch||!host||options.fromMicrophone&&options.micToken!==micEpoch)return;
    return uploadSource({name:file.name,dataUrl},purpose,options);
  }
  async function saveResult(id) {
    const job=id?state.jobs.find(item=>item.id===id):current();if(!job||job.status!=='complete'||state.saving||hasSavedResult(job))return;
    if(job.kind==='tts'&&!host.querySelector('[data-voice-field=folder]').reportValidity())return;
    const own=epoch;state.saving=true;state.error='';paint();
    try{const response=await request('/api/voice/runs/'+encodeURIComponent(job.id)+'/save',{...(job.id===state.selectedJobId&&state.resultName.trim()?{name:state.resultName.trim()}:{}),...(job.kind==='stt'?{text:state.transcripts[job.id]?.text??job.result?.text??state.transcript}:{folder:state.draft.folder})});acceptRun(response.run||{...job,saved:response.work?{type:'voice-work',workId:response.work.workId||response.work.id,route:response.work.route,text:response.work.text,savedAt:response.work.savedAt}:{assetId:response.asset?.id||response.asset?.assetId,route:response.asset?.route}},{select:false});persist();toast(tr(job.kind==='tts'?'savedAudio':'savedText'),{kind:'success'});}
    catch(error){if(error.name!=='AbortError')state.error=error.message;}
    finally{if(own===epoch){state.saving=false;paint();}}
  }
  async function selectRun(id) {
    const job=state.jobs.find(item=>item.id===id);if(!job)return;
    state.peekRun=null;state.selectedJobId=id;state.mode=job.kind==='stt'?'stt':'tts';state.resultName='';acceptRun(job);persist();paint();
  }
  async function loadPicker() {
    const own=++pickerRead;state.pickerLoading=true;state.pickerError='';paintPicker();
    try{const response=await request('/api/gallery/images?mediaType=audio&limit=40'+(state.pickerQuery?'&q='+encodeURIComponent(state.pickerQuery):''));if(own===pickerRead)state.pickerItems=(response.items||[]).filter(item=>item.mediaType==='audio');}
    catch(error){if(own===pickerRead&&error.name!=='AbortError')state.pickerError=error.message;}
    finally{if(own===pickerRead){state.pickerLoading=false;paintPicker();}}
  }
  function paintPicker() {
    const slot=host?.querySelector('[data-voice-picker-list]');if(!slot)return;
    slot.innerHTML=state.pickerLoading?`<p class="cvoice-muted">${esc(tr('pickerLoading'))}</p>`:state.pickerError?`<p class="cvoice-error">${esc(state.pickerError)}</p>`:state.pickerItems.length?state.pickerItems.map(item=>`<article class="cvoice-picker-row"><strong>${esc(item.audio?.title||item.name||item.file)}</strong>${button('use-source',tr(state.pickerPurpose==='reference'?'useReference':'useAudio'),{value:item.id})}</article>`).join(''):`<p class="cvoice-muted">${esc(tr('pickerEmpty'))}</p>`;
  }
  function transcriptHandoff() {
    const run=current()?.kind==='stt'?current():null,source=run?.source||state.source;
    return {text:state.transcript,title:source?.name||tr('transcript'),textSource:{type:'transcript',id:run?.id||workSession.getActiveId(),view:'transcript',title:source?.name||tr('transcript')},source};
  }
  async function action(name,value) {
    if(name==='model-settings'){modelSettingsOpen(true);return;}
    if(name==='close-model-settings'){modelSettingsOpen(false);return;}
    if(name==='microphone-record')return startMicrophone();
    if(name==='microphone-stop')return finishMicrophone();
    if(name==='microphone-cancel'){if(state.uploading)return;micEpoch++;micHandling=false;microphone?.cancel();paint();return;}
    if(micBusy())return;
    if(name==='new-tts'||name==='new-stt')return workSession.createWork({snapshot:createSnapshot(name==='new-stt'?'stt':'tts'),transient:true});
    if(name==='launcher')return navigate('comfy','launcher?'+new URLSearchParams({returnTo:'composer/voice'}));
    if(name==='hub'){if(state.loading||state.settingUp||setup()?.status==='running')return;return navigate('comfy',`model-hub?intent=voice&environmentId=${encodeURIComponent(model()?.environmentId||'')}&bundle=${state.mode==='tts'?state.draft.model:state.draft.sttModel===WHISPER_MODEL?WHISPER_MODEL:'qwen3-asr-06b'}&returnTo=${encodeURIComponent('composer/voice')}`);}
    if(name==='library'){if(state.mode==='stt')return host.querySelector('[data-work-action=open]')?.click();return navigate('assets','music');}
    if(!hasWork())return;
    if(name==='browse-output'){
      const root=state.catalog?.output?.root||state.catalog?.outputDirectory;if(!root||busy()||state.mode!=='tts')return;
      const own=epoch,workId=workSession.getActiveId();
      const selected=await outputPicker.choose({initialPath:root,title:composerOutputText('chooseFolder'),signal:controller.signal});
      if(!selected||!host||own!==epoch||workId!==workSession.getActiveId()||state.mode!=='tts'||root!==(state.catalog?.output?.root||state.catalog?.outputDirectory))return;
      const relative=relativeOutputFolder(root,selected);if(relative===null)throw Error(composerOutputText('outsideRoot'));setOutputFolder(relative==='.'?'':relative);return;
    }
    if(name==='reset-output'){setOutputFolder('');return;}
    if(name==='read-transcript'&&!busy()&&state.transcript.trim()) {
      const handoff=transcriptHandoff();persist();
      return openAsset({kind:'tts',text:handoff.text,title:handoff.title,textSource:handoff.textSource});
    }
    if(name==='reference-asr-retry')return startReferenceAsr();
    if(name==='reference-asr-cancel'){if(!referenceOwned&&referenceActive(state.referenceAsr))cancelReferenceRun(state.referenceAsr.runId);stopReferenceAsr();if(state.referenceAsr)state.referenceAsr.status='cancelled';persist();paint();return;}
    if(name==='reference-asr-apply')return applyReferenceText();
    if(name==='reference-asr-hub'){const id=state.referenceAsr?.modelId||state.draft.sttModel;return navigate('comfy',`model-hub?intent=voice&environmentId=${encodeURIComponent(asrRuntime(id)?.environmentId||'')}&bundle=${id===WHISPER_MODEL?WHISPER_MODEL:'qwen3-asr-06b'}&returnTo=${encodeURIComponent('composer/voice')}`);}
    if(name==='reference-asr-setup'&&!busy()){if(!canPrepareRuntime(asrRuntime(state.referenceAsr?.modelId||state.draft.sttModel)))return;state.settingUp=true;paint();try{const response=await request('/api/voice/setup',{kind:'stt'});state.catalog={...state.catalog,setupStatus:response.setup};await refresh();}finally{state.settingUp=false;paint();}return;}
    if(name==='mode'&&!busy()){state.mode=value==='stt'?'stt':'tts';state.error='';modelKey='';persist();paint();void ensureDefaultReference();return;}
    if(name==='refresh')return Promise.allSettled([refresh(),poll()]);
    if(name==='setup'&&!busy()){if(!canPrepareRuntime(model()))return;state.settingUp=true;state.error='';paint();try{const response=await request('/api/voice/setup',{kind:state.mode,...(state.mode==='tts'?{modelId:state.draft.model}:{})});state.catalog={...state.catalog,setupStatus:response.setup};await refresh();}finally{state.settingUp=false;paint();}return;}
    if(name==='generate')return castWay()?characterStage.generate():generate();
    if(name==='cancel'&&castWay())return characterStage.cancel();
    if(name.startsWith('cast-'))return characterStage.action(name,value,host);
    if(name==='cancel'){const job=state.jobs.find(active);if(!job||state.cancelling)return;state.cancelling=true;paint();try{const value=await request('/api/voice/runs/'+encodeURIComponent(job.id),{}, {method:'DELETE'});acceptRun(value.run||value);persist();}finally{state.cancelling=false;paint();}return;}
    if((name==='upload'||name==='reference-upload')&&!busy()){host.querySelector(name==='reference-upload'?'[data-voice-reference-file]':'[data-voice-file]').click();return;}
    if((name==='pick'||name==='reference-pick')&&!busy()){state.pickerPurpose=name==='reference-pick'?'reference':'source';const dialog=host.querySelector('[data-voice-picker]');dialog.querySelector('h2').textContent=tr(state.pickerPurpose==='reference'?'referenceAudio':'pickerTitle');dialog.showModal();return loadPicker();}
    if(name==='close-picker'){pickerRead++;host.querySelector('[data-voice-picker]').close();return;}
    if(name==='use-source'&&!busy()){host.querySelector('[data-voice-picker]').close();return uploadSource({assetId:value},state.pickerPurpose);}
    if(name==='remove-source'&&!busy()){state.source=null;persist();paint();return;}
    if(name==='remove-reference'&&!busy()){stopReferenceAsr({forget:true});state.reference=null;state.referenceChoice='custom';state.draft.referenceText='';state.referenceTextVersion++;host.querySelector('[data-voice-field=referenceText]').value='';persist();paint();return;}
    if(name==='way'&&!busy()){if(!WAYS.includes(value)||currentWay()===value)return;state.draft.way=value;state.wayHover='';persist();paint();return;}
    if(name==='starter'){
      if(!STARTERS.includes(value)||state.draft.text.trim())return;
      const field=host.querySelector('[data-voice-field=text]');state.draft.text=vs('starterText_'+value);field.value=state.draft.text;state.error='';persist();paint();field.focus();return;
    }
    if(name==='peek'){const run=state.otherRuns.find(item=>item.id===value);if(!run)return;state.peekRun=run;paint();return;}
    if(name==='peek-close'){state.peekRun=null;paint();return;}
    if(name==='rail-more'){state.railAll=!state.railAll;paint();return;}
    if(name==='peek-take'&&state.peekRun&&!busy()){const id=state.peekRun.id;state.peekRun=null;return action('reuse',id);}
    if(name==='select')return selectRun(value);
    if(name==='save-result')return saveResult(value);
    if(name==='show-asset'){
      const job=value?state.jobs.find(item=>item.id===value):current();if(!hasSavedResult(job)||busy())return;
      if(job.saved.workId){persist();await workSession.recover();return workSession.openWork(job.saved.workId);}
      if(job.kind!=='tts')return toast(tr('legacyTranscript'),'info');
      const route=job.saved.route;if(typeof route==='string'&&/^#?assets\/music\?asset=/.test(route)){const [category,...rest]=route.replace(/^#/,'').split('/');return navigate(category,rest.join('/'));}return navigate('assets',`music?asset=${encodeURIComponent(job.saved.assetId)}`);
    }
    if(name==='reuse'&&!busy()){const job=value?state.jobs.find(item=>item.id===value)||state.otherRuns.find(item=>item.id===value):current();if(!job)return;state.mode=job.kind==='stt'?'stt':'tts';if(job.kind==='tts'){stopReferenceAsr({forget:true});state.draft=restoreVoiceDraft({...job.settings,...(ttsModel(job.settings?.modelId||job.settings?.model)!==TTS_MODEL?{instruct:state.draft.instruct}:{}),sttLanguage:state.draft.sttLanguage,sttModel:state.draft.sttModel,folder:state.draft.folder});state.reference=restoreReference(job.referenceSource||job.settings?.referenceSource,job.settings);state.referenceChoice=state.reference?.presetId||(state.reference?'custom':'auto');state.referenceTextVersion++;}else{state.draft.sttLanguage=job.settings?.language||'Auto';state.draft.sttModel=sttModel(job.settings?.modelId||job.settings?.model);state.source=restoreSource(job.source)||state.source;}state.error='';syncInputs();persist();paint();return;}
    if(name==='copy'){try{await host.ownerDocument.defaultView.navigator.clipboard.writeText(state.transcript);toast(tr('copied'),{kind:'success'});}catch{toast(tr('copyFailed'),{kind:'error'});host.querySelector('[data-voice-transcript]').select();}return;}
    if(name==='restore-transcript'){const job=current();if(job?.kind==='stt'&&typeof job.result?.text==='string'){state.transcript=job.result.text;state.transcriptEdited=false;delete state.transcripts[job.id];host.querySelector('[data-voice-transcript]').value=state.transcript;persist();paint();}return;}
  }
  function fail(error) {if(host&&error?.name!=='AbortError'){
    if(error?.code==='voice-comfy-python-required'&&error.action==='openLauncher'&&error.prerequisite){const runtime=model();if(runtime&&runtime.runtimeReady!==true){runtime.runtimePrerequisite=error.prerequisite;runtime.canPrepareRuntime=false;}}
    state.error=error?.code==='voice-comfy-python-required'?preparationReason():error.message||tr('error');paint();
  }}
  function mount(element,mountOptions={}) {
    unmount();mediaKey=resultKey=historyKey=modelKey=sourceKey=referenceKey=referenceAsrKey=referencePresetKey='';
    host=element;controller=new (host.ownerDocument.defaultView.AbortController)();
    host.innerHTML=render();const options={signal:controller.signal};
    host.addEventListener('close',event=>{if(event.target.matches('[data-voice-model-settings]'))host?.querySelector('[data-voice-action=model-settings]')?.setAttribute('aria-expanded','false');},{...options,capture:true});
    host.addEventListener('click',event=>{const node=event.target.closest?.('[data-voice-action]');if(node&&!node.disabled){event.preventDefault();void action(node.dataset.voiceAction,node.dataset.value).catch(fail);}},options);
    const changed=event=>{
      if(!hasWork())return;
      const field=event.target;
      if(field.matches('[data-voice-reference-preset]')){if(field.value==='custom'){stopReferenceAsr({forget:true});state.referenceChoice='custom';state.reference=null;state.draft.referenceText='';state.referenceTextVersion++;host.querySelector('[data-voice-field=referenceText]').value='';persist();paint();}else void chooseVoicePreset(field.value);}
      else if(field.matches('[data-voice-field]')){const key=field.dataset.voiceField;if(key==='text'&&event.type==='input')line?.pulse(.12);state.draft[key]=key==='seed'?Number(field.value):field.value;if(key==='referenceText')state.referenceTextVersion++;state.error='';persist();paint();if(key==='model'||key==='language')void ensureDefaultReference();}
      else if(field.matches('[data-voice-transcript]')){state.transcript=field.value;state.transcriptEdited=true;const job=current();if(job?.kind==='stt')state.transcripts[job.id]={text:state.transcript,edited:true};persist();paint();}
      else if(field.matches('[data-voice-result-name]')){state.resultName=field.value;persist();}
      else if(field.matches('[data-voice-query]')){state.pickerQuery=field.value;clearTimeout(searchTimer);searchTimer=setTimeout(()=>loadPicker(),250);}
    };
    host.addEventListener('input',changed,options);
    host.addEventListener('dragover',event=>{const zone=event.target.closest?.('[data-voice-drop]');if(!zone||state.mode!=='stt'||busy()||!event.dataTransfer?.types?.includes('Files'))return;event.preventDefault();zone.dataset.dropping='true';},options);
    host.addEventListener('dragleave',event=>{const zone=event.target.closest?.('[data-voice-drop]');if(zone&&!zone.contains(event.relatedTarget))delete zone.dataset.dropping;},options);
    host.addEventListener('drop',event=>{const zone=event.target.closest?.('[data-voice-drop]');if(!zone||state.mode!=='stt')return;event.preventDefault();delete zone.dataset.dropping;const file=event.dataTransfer?.files?.[0];if(file&&!busy())void readFile(file,'source').catch(fail);},options);
    host.addEventListener('pointerover',event=>{const way=event.target.closest?.('[data-voice-action=way]')?.dataset.value||'';if(way!==(state.wayHover||'')){state.wayHover=way;paintLine();}},options);
    host.addEventListener('change',event=>{if(event.target.matches('[data-voice-file],[data-voice-reference-file]')){void readFile(event.target.files?.[0],event.target.matches('[data-voice-reference-file]')?'reference':'source').catch(fail);event.target.value='';}else changed(event);},options);
    host.addEventListener('play',event=>{if(event.target.tagName==='AUDIO')for(const audio of host.querySelectorAll('audio'))if(audio!==event.target)audio.pause();},{...options,capture:true});
    host.addEventListener('scroll',()=>takePlayers.sync(),{...options,capture:true,passive:true});
    for(const name of ['play','pause','ended'])host.addEventListener(name,event=>{const node=event.target;if(node.matches?.('[data-cast-video]'))characterStage.state.playing=name==='play'?Number(node.dataset.castVideo):-1;else if(node.matches?.('[data-cast-own]'))characterStage.state.ownPlaying=name==='play';else return;node.closest('.cvoice-cand')?.toggleAttribute('data-playing',name==='play');paintLine();},{...options,capture:true});
    for(const name of ['timeupdate','seeked','loadedmetadata','ended'])host.addEventListener(name,event=>{if(event.target.closest?.('.cvoice-hero'))paintSubs();},{...options,capture:true});
    void workSession.mount(host,mountOptions).then(async()=>{if(host!==element)return;if(!pendingAsset&&!hasWork())await workSession.createWork({snapshot:createSnapshot('tts'),transient:true});if(host!==element)return;sessionReady=true;resumeAsset();if(hasWork())await Promise.allSettled([refresh(),poll(),pollReferenceAsr()]);});
    timer=setInterval(()=>{if(host&&!host.ownerDocument.hidden){void poll();if(castWay())void characterStage.poll();void pollReferenceAsr();if(setup()?.status==='running'||runtimePrerequisite(model())?.status==='preparing')void refresh();}},pollMs);
  }
  function unmount() {
    listen.quiet();
    settingsDeck?.unmount();settingsDeck=null;
    stageFrame.unmount();
    takePlayers.dispose();
    speakerPicker.unmount();
    outputPicker.cancel?.();host?.querySelector('[data-voice-model-settings][open]')?.close();
    recentAudio.cancel();
    micEpoch++;micHandling=false;microphone?.cancel();microphone=null;micState={status:'idle',supported:false,elapsedSeconds:0};
    if(host){stopReferenceAsr();persist();}
    workSession?.unmount();splitters?.dispose();splitters=null;epoch++;controller?.abort();clearInterval(timer);clearTimeout(searchTimer);pickerRead++;host=null;sessionReady=false;polling=refreshing=false;
  }
  function resumeAsset() {
    if(!pendingAsset||assetOpening||!host||!sessionReady||!workSession.canCreateWork())return;
    const pending=pendingAsset;assetOpening=true;
    const works=workSession.getState(),key=textSourceKey(pending.snapshot.textSource),candidates=key?works.items.filter(item=>!composerWorkIsDeleted(item)&&textSourceKey(item.snapshot.textSource)===key):[],existing=candidates.find(item=>item.id===works.activeId)||candidates.at(-1);
    const activate=existing?workSession.openWork(existing.id):workSession.createWork({snapshot:pending.snapshot,...(pending.title?{title:pending.title}:{})});
    void activate.then(async created=>{if(created&&pendingAsset===pending){pendingAsset=null;if(!existing&&pending.sourceAssetId)await uploadSource({assetId:pending.sourceAssetId});if(!existing&&pending.referenceAssetId)await uploadSource({assetId:pending.referenceAssetId},'reference',{autoReferenceAsr:!pending.snapshot.draft.referenceText.trim()});}}).catch(fail).finally(()=>{assetOpening=false;if(pendingAsset!==pending)resumeAsset();});
  }
  function openAsset(value) {
    if(!value||typeof value!=='object')return false;
    if(busy()){toast(workText('busy'));return false;}
    const mode=value.kind==='stt'||value.mode==='stt'?'stt':'tts',next=createSnapshot(mode),settings=value.settings||value.recipe?.settings||{},textImport=mode==='tts'&&typeof value.text==='string'&&!value.settings&&!value.recipe?.settings;
    next.draft=restoreVoiceDraft(mode==='tts'?(textImport?{...state.draft,text:value.text}:settings):{...state.draft,sttLanguage:settings.language||'Auto',sttModel:sttModel(settings.modelId||settings.model)});
    next.textSource=mode==='tts'?restoreTextSource(value.textSource,next.draft.text):null;
    next.source=mode==='stt'?restoreSource(value.source||settings.source):null;
    const reference=value.referenceSource||value.reference||settings.referenceSource||(mode==='tts'&&next.draft.model===COSY_MODEL?value.source:null);
    next.reference=textImport?restoreReference(state.reference,state.draft):restoreReference(reference,settings);if(textImport)next.referenceChoice=state.referenceChoice;
    if(mode==='stt'){next.transcript=bounded(value.text||value.transcript,64000);next.transcriptEdited=!!next.transcript;}
    else if(typeof value.text==='string'&&!next.draft.text)next.draft.text=bounded(value.text,WRITING_LIMIT);
    pendingAsset={snapshot:next,title:bounded(value.title||value.name,160),sourceAssetId:mode==='stt'?bounded(value.assetId||value.source?.assetId,160):'',referenceAssetId:mode==='tts'&&next.draft.model===COSY_MODEL&&!next.reference?bounded(reference?.assetId,160):''};navigate('composer','voice');resumeAsset();return true;
  }
  return {mount,unmount,openAsset};
}
