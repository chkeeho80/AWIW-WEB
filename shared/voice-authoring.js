import {getLocale,t} from './i18n.js';
import './locales/composer-voice.js';
import './locales/voice-stage.js';
import {restoreCharacterDraft} from './voice-audition.js';
import {dialOf,directionEnglish,directionWords,restoreDial,VOICE_STARTS} from './voice-direction.js';
const STORAGE = 'awiw.composer.voice.v1';
const TTS_MODEL = 'voxcpm2';
const ASR_MODEL = 'qwen3-asr-0.6b';
const WHISPER_MODEL = 'whisper-large-v3-turbo';
const WRITING_LIMIT = 262144;
const LANGUAGES = ['Korean','English','Chinese','Japanese','German','French','Russian','Portuguese','Spanish','Italian'];
const tr = (key, values) => t('composerVoice.' + key, values);
const copy = value => JSON.parse(JSON.stringify(value));
const bounded = (value, max, fallback = '') => typeof value === 'string' ? value.slice(0,max) : fallback;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const modelNames = {'qwen3-tts-custom-voice':'Qwen3-TTS 1.7B','qwen3-tts-0.6b-custom-voice':'Qwen3-TTS 0.6B','cosyvoice3-0.5b':'CosyVoice3 0.5B','qwen3-asr-0.6b':'Qwen3-ASR 0.6B','whisper-large-v3-turbo':'Whisper large-v3-turbo'};
// A model of the person's own goes by the name of its folder: voxcpm2:<folder>.
const speechName = id => id === TTS_MODEL ? 'VoxCPM2' : String(id||'').replace(/^voxcpm2:/,'');
const resultModel = job => modelNames[job?.settings?.modelId] || speechName(job?.settings?.modelId);
const active = value => ['queued','running'].includes(value?.status);
const hasSavedResult = job => Boolean(job?.saved?.workId || job?.saved?.assetId);
const sttModel = value => value === WHISPER_MODEL ? WHISPER_MODEL : ASR_MODEL;
const ttsModel = value => typeof value === 'string' && value.startsWith(TTS_MODEL+':') ? bounded(value,140) : TTS_MODEL;
const vs = (key, values) => t('voiceStage.' + key, values);
const clock = seconds => { const value = Math.max(0, Math.round(Number(seconds) || 0)); return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0'); };
export function whenLabel(made){
    if(!Number.isFinite(made))return '';
    const now=Date.now(),day=new Date();day.setHours(0,0,0,0);const locale=getLocale()==='ko'?'ko-KR':'en-US';
    if(now-made<120000)return vs('justNow');
    if(made>=day.getTime())return new Date(made).toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    if(made>=day.getTime()-86400000)return vs('yesterday');
    return new Date(made).toLocaleDateString(locale,{month:'numeric',day:'numeric'});
  }

const FIRST = 10;
const defaults = () => ({text:VOICE_STARTS[FIRST][getLocale() === 'ko' ? 'textKo' : 'textEn'],dial:{...VOICE_STARTS[FIRST].dial},start:FIRST,direction:'',directionAuthored:false,voiceOffer:'',english:null,asRecorded:true,seed:0,takes:0,format:'wav',folder:'',model:TTS_MODEL,lora:'',referenceText:'',sttLanguage:'Auto',sttModel:ASR_MODEL,way:'reader',character:restoreCharacterDraft()});
/** The line still is the example it came with, so nothing has been written yet. */
export const exampleLine = draft => draft.start >= 0 && [VOICE_STARTS[draft.start]?.textKo,VOICE_STARTS[draft.start]?.textEn].includes(draft.text);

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
  next.lora = bounded(value.lora,160);
  next.referenceText = bounded(value.referenceText,3000);
  next.takes = Number.isInteger(value.takes) && value.takes > 0 && value.takes <= 4 ? value.takes : 0;
  next.dial = restoreDial(value.dial);
  next.start = object(value.dial) && VOICE_STARTS[value.start] ? value.start : -1;
  if(object(value.dial)){
    next.direction = bounded(value.direction,1000);
    if(validId(value.voiceOffer))next.voiceOffer=value.voiceOffer;
    next.directionAuthored = !!next.direction && value.directionAuthored===true;
    next.asRecorded = value.asRecorded !== false;
    if(object(value.english) && value.english.of === next.direction.trim())next.english = {of:value.english.of,english:bounded(value.english.english,1000),...(object(value.english.look) ? {look:value.english.look} : {})};
  }else{
    // The settings of finished speech: what was sent goes back to the turned words it came from, or stays as written.
    const sent = bounded(value.direction,1000),chosen = validId(value.referenceSourceId),dial = sent && dialOf(sent,chosen);
    if(dial)next.dial = dial;
    else{
      next.direction = bounded(value.directionWords,1000) || sent || bounded(value.instruct || value.instruction,500);
      if(sent)next.english = {of:next.direction.trim(),english:sent};
    }
    next.asRecorded = !sent && !next.direction;
  }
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
  return {id:value.id,name:bounded(value.voice?.name||value.name,300),url:safeVoiceMediaUrl(value.url),...(validId(value.assetId) ? {assetId:value.assetId} : {}),...(typeof value.revision === 'string' ? {revision:bounded(value.revision,100)} : {}),...(value.referenceText ? {referenceText:bounded(value.referenceText,3000)} : {})};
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
const prerequisiteStates=new Set(['preparing','failed','missing','incomplete','unsupported','unknown']);
const runtimePrerequisite=runtime=>runtime?.runtimeReady!==true&&runtime?.runtimePrerequisite?.id==='comfy-python'&&runtime.runtimePrerequisite.ready===false&&runtime.runtimePrerequisite.action==='openLauncher'?runtime.runtimePrerequisite:null;
const canPrepareRuntime=runtime=>Boolean(runtime&&runtime.ready!==true&&runtime.runtimeReady!==true&&!runtimePrerequisite(runtime)&&runtime.canPrepareRuntime!==false);
function preparationReason(runtime) {
  const prerequisite=runtimePrerequisite(runtime);
  if(prerequisite)return tr('comfyPython_'+(prerequisiteStates.has(prerequisite.status)?prerequisite.status:'unknown'));
  if(runtime?.runtimeReady===true&&runtime?.modelReady===false)return tr('modelFilesMissing');
  if(runtime?.runtimeReady===false)return tr('runtimeMissingHelp');
  return runtime?.reason||tr('setup');
}
const folderInvalid=value=>/^(?:[A-Za-z]:|[\\/])|(?:^|[\\/])\.{1,2}(?:[\\/]|$)|[\u0000-\u001f]/.test(value);
function microphoneError(code) {
  return tr(({UNSUPPORTED:'microphoneUnsupported',INSECURE_CONTEXT:'microphoneUnsupported',PERMISSION_DENIED:'microphoneDenied',DEVICE_NOT_FOUND:'microphoneMissing',DEVICE_UNAVAILABLE:'microphoneBusy',EMPTY_AUDIO:'microphoneEmpty'}[code])||'microphoneFailed');
}
const asrName=id=>id===WHISPER_MODEL?'Whisper large-v3-turbo':'Qwen3-ASR 0.6B';
export function voiceRuntime(catalog,id){
  if(id===WHISPER_MODEL)return catalog?.whisper;
  if(id===ASR_MODEL)return catalog?.stt||catalog?.asr;
  return catalog?.ttsModels?.find(item=>item.modelId===id)||(id===TTS_MODEL?catalog?.tts:undefined);
}
/** What is said about the voice: in the person's own words, and the English that is sent (null while it is still to be put into English). */
export function voiceDirection({draft,reference}){
  const own=draft.direction.trim();
  if(own)return {words:own,english:draft.english?.of===own?draft.english.english:/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(own)?null:own};
  if(reference&&draft.asRecorded)return {words:'',english:''};
  return {words:directionWords(draft.dial,!!reference),english:directionEnglish(draft.dial,!!reference)};
}
export const voiceTakes=state=>state.draft.takes||(state.reference?2:4);
export function voicePayload(state){
  if(state.mode==='stt')return {kind:'stt',settings:{modelId:state.draft.sttModel,language:state.draft.sttLanguage},sourceId:state.source.id};
  const {draft,reference}=state,{words,english}=voiceDirection(state);
  return {kind:'tts',takes:voiceTakes(state),settings:{modelId:draft.model,...(draft.lora?{lora:draft.lora}:{}),text:draft.text.trim(),direction:english||'',...(words&&words!==english?{directionWords:words}:{}),seed:draft.seed,format:'wav',...(reference?{referenceText:draft.referenceText}:{})},...(reference?{referenceSourceId:reference.id}:{})};
}
export function voiceInputIssue(state,runtime){
  if(!runtime)return tr(state.mode==='tts'&&state.draft.model!==TTS_MODEL?'modelGone':'setup');
  if(!runtime.ready)return preparationReason(runtime);
  if(state.mode==='stt'){
    const languages=(runtime.languages||[]).map(value=>typeof value==='string'?value:value.id);
    if(languages.length&&state.draft.sttLanguage!=='Auto'&&!languages.includes(state.draft.sttLanguage))return tr('unsupportedLanguage');
    return state.source?'':tr('sourceNeeded');
  }
  const {draft}=state;
  if(!draft.text.trim())return tr('inputNeeded');
  if(draft.text.length>3000)return tr('textLimit',{count:3000});
  if(!Number.isSafeInteger(draft.seed)||draft.seed<0||draft.seed>2147483647)return tr('seed');
  if(draft.lora&&!runtime.loras?.some(item=>item.id===draft.lora))return tr('loraGone',{name:draft.lora});
  if(state.reference&&!draft.referenceText.trim()&&draft.asRecorded&&!draft.direction.trim())
    return tr(active(state.referenceAsr)||state.referenceAsr?.status==='submitting'?'referenceAsrRunning':'referenceTextNeeded');
  return '';
}
export function voiceAsset(value,state){
  const mode=value.kind==='stt'||value.mode==='stt'?'stt':'tts',next=freshVoice(state,mode),settings=value.settings||value.recipe?.settings,textImport=mode==='tts'&&typeof value.text==='string'&&!settings;
  // Words brought in from elsewhere are said by the voice that is already here.
  if(mode==='stt')Object.assign(next.draft,{sttLanguage:settings?.language||'Auto',sttModel:sttModel(settings?.modelId||settings?.model)});
  else next.draft=restoreVoiceDraft(textImport?{...state.draft,text:value.text,start:-1}:settings||{});
  if(mode==='tts'&&typeof value.text==='string'&&!next.draft.text)next.draft.text=bounded(value.text,WRITING_LIMIT);
  next.textSource=mode==='tts'?restoreTextSource(value.textSource,next.draft.text):null;
  next.source=mode==='stt'?restoreSource(value.source||settings?.source):null;
  const reference=value.referenceSource||value.reference||settings?.referenceSource;
  if(mode==='tts')next.reference=textImport?restoreReference(state.reference,state.draft):restoreReference(reference,settings);
  if(mode==='stt'){next.transcript=bounded(value.text||value.transcript,64000);next.transcriptEdited=!!next.transcript;}
  return {snapshot:next,title:bounded(value.title||value.name,160),sourceAssetId:mode==='stt'?bounded(value.assetId||value.source?.assetId,160):'',referenceAssetId:mode==='tts'&&!next.reference?bounded(reference?.assetId,160):''};
}
export function freshVoice(state,mode='tts'){
  const {model,lora,takes,sttLanguage,sttModel,way,character}=state.draft;
  return {mode:mode||state.mode,draft:{...defaults(),model,lora,takes,sttLanguage,sttModel,way:way||'reader',character:{...restoreCharacterDraft(),characterId:character?.characterId||''}},textSource:null,source:null,reference:null,transcript:'',transcriptEdited:false,transcripts:{},jobIds:[],selectedJobId:'',resultName:''};
}
export function voiceWork(saved){
  return {mode:saved?.mode==='stt'?'stt':'tts',draft:restoreVoiceDraft(saved?.draft),source:restoreSource(saved?.source),reference:restoreReference(saved?.reference,saved?.draft),
    transcript:bounded(saved?.transcript,64000),transcriptEdited:saved?.transcriptEdited===true,transcripts:object(saved?.transcripts)?copy(saved.transcripts):{},
    jobIds:Array.isArray(saved?.jobIds)?saved.jobIds.filter(validId).slice(0,256):[],selectedJobId:validId(saved?.selectedJobId)?saved.selectedJobId:'',resultName:bounded(saved?.resultName,160),
    referenceAsr:restoreReferenceAsr(saved?.referenceAsr),referenceTextVersion:Number.isSafeInteger(saved?.referenceTextVersion)?saved.referenceTextVersion:0,textSource:restoreTextSource(saved?.textSource)};
}

export {restoreReferenceAsr,restoreTextSource,STORAGE,TTS_MODEL,ASR_MODEL,WHISPER_MODEL,WRITING_LIMIT,LANGUAGES,tr,bounded,validId,resultModel,speechName,active,hasSavedResult,sttModel,vs,clock,restoreSource,restoreReference,textSourceKey,prerequisiteStates,runtimePrerequisite,canPrepareRuntime,preparationReason,folderInvalid,microphoneError,asrName};
export const phase=job=>tr(({loading:'loading_model',decoding:'preparing'}[job?.phase]) || (job?.phase && ['loading_model','generating','transcribing','preparing','saving','normalizing'].includes(job.phase) ? job.phase : job?.status || 'ready'));
