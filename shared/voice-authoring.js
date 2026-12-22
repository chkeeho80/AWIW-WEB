import {getLocale,t} from './i18n.js';
import './locales/composer-voice.js';
import './locales/voice-stage.js';
import {restoreCharacterDraft} from './voice-audition.js';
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
const STARTERS = ['ad','docu','game','intro','book'];
// Two ways to make a voice: the audio model reads the words at once; the video model finds a character's own voice.
const WAYS = ['reader','character'];
const clock = seconds => { const value = Math.max(0, Math.round(Number(seconds) || 0)); return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0'); };
// Subtitles follow the written script. Without word timings the current line is
// estimated from each sentence's share of the characters; the stage says so.
export function whenLabel(made){
    if(!Number.isFinite(made))return '';
    const now=Date.now(),day=new Date();day.setHours(0,0,0,0);const locale=getLocale()==='ko'?'ko-KR':'en-US';
    if(now-made<120000)return vs('justNow');
    if(made>=day.getTime())return new Date(made).toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    if(made>=day.getTime()-86400000)return vs('yesterday');
    return new Date(made).toLocaleDateString(locale,{month:'numeric',day:'numeric'});
  }

// Each voice gets its own bar signature (heights from its id), drawn in its own colours.
export function voiceBars(id,count=5){
  let hash=2166136261;for(const char of String(id||'voice'))hash=Math.imul(hash^char.charCodeAt(0),16777619);
  const out=[];for(let index=0;index<count;index++){hash=Math.imul(hash^(hash>>>13),2654435761);out.push(.3+((hash>>>0)%71)/100);}
  const top=Math.max(...out);return out.map(value=>Math.round(value/top*100)/100);
}
export function takeIdentity(job){
    const speaker=job.settings?.voice||job.settings?.speaker||'',cosy=ttsModel(job.settings?.modelId||job.settings?.model)===COSY_MODEL;
    return cosy?{id:'',name:job.referenceSource?.presetLabel||job.referenceSource?.name||tr('referenceAudio'),meta:[]}:{id:speaker,name:speakerName(speaker),meta:VOICE_META[speaker]||[]};
  }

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
export function safeVoiceSpeakerPreviewUrl(value){
  return typeof value==='string'&&/^\/api\/voice\/(?:previews|presets)\/[A-Za-z0-9_-]{1,100}\/file$/.test(value)?value:'';
}
export function checkedVoicePreview(value,modelId,voice){
    if(!value||!validId(value.id)||value.modelId!==modelId||value.voice!==voice||!['queued','running','complete','failed','cancelled'].includes(value.status))throw Error(tr('speakerPreviewFailed'));
    return {...value,url:safeVoiceSpeakerPreviewUrl(value.url)};
  }
export function voicePreviewDelay(signal,pollMs=1000){
    return new Promise(resolve=>{const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve(!signal.aborted);},timer=setTimeout(done,Math.max(100,pollMs));signal.addEventListener('abort',done,{once:true});if(signal.aborted)done();});
  }
export function voiceSpeakers(state){
  const result=[],seen=new Set();
  for(const value of state.speakers||[]){
    const item=typeof value==='string'?{id:value}:value;if(!item||!validId(item.id)||seen.has(item.id))continue;
    seen.add(item.id);const fallback=VOICE_META[item.id]||[],preview=item.preview&&typeof item.preview==='object'?item.preview:{};
    const name=tr('speaker_'+item.id);result.push({id:item.id,label:typeof item.label==='string'&&item.label?item.label:name.startsWith('composerVoice.')?item.id:name.split(' · ')[0],gender:['male','female'].includes(item.gender)?item.gender:fallback[0]||'',nativeLanguage:item.nativeLanguage||fallback[1]||'',preview:{...preview,url:safeVoiceSpeakerPreviewUrl(preview.url),canGenerate:preview.canGenerate===undefined?state.ready:preview.canGenerate===true}});
  }
  if(validId(state.selected)&&!seen.has(state.selected))result.push({id:state.selected,label:state.selected,gender:'',nativeLanguage:'',unavailable:true,preview:{status:'missing',canGenerate:false,url:''}});
  return result;
}
const speakerName=id=>{const value=tr('speaker_'+id);return value.startsWith('composerVoice.')?id:value.split(' · ')[0];};
const asrName=id=>id===WHISPER_MODEL?'Whisper large-v3-turbo':'Qwen3-ASR 0.6B';
export function voiceRuntime(catalog,id){
  if(id===WHISPER_MODEL)return catalog?.whisper;
  if(id===ASR_MODEL)return catalog?.stt||catalog?.asr;
  const rows=Object.values(catalog?.ttsModels||{});
  return rows.find(item=>item.modelId===id||item.id===id)||(id===TTS_MODEL?catalog?.tts:id===TTS_SMALL_MODEL?catalog?.tts06:catalog?.cosy);
}
export function voicePayload(state){
    const kind=state.mode,cosy=state.draft.model===COSY_MODEL,settings=kind==='tts'?{modelId:state.draft.model,text:state.draft.text,language:state.draft.language,instruct:state.draft.model===TTS_MODEL?state.draft.instruct:'',seed:state.draft.seed,format:'wav',...(cosy?{referenceText:state.draft.referenceText}:{speaker:state.draft.speaker})}:{modelId:state.draft.sttModel,language:state.draft.sttLanguage};
  return {kind,settings,...(kind==='stt'?{sourceId:state.source.id}:cosy?{referenceSourceId:state.reference.id}:{})};
}
export function voiceInputIssue(state,runtime){
    if(!runtime?.ready)return preparationReason(runtime);
    const supportedLanguages=Array.isArray(runtime?.languages)?runtime.languages.map(value=>typeof value==='string'?value:value.id):[];
    if(supportedLanguages.length&&!supportedLanguages.includes(state.mode==='tts'?state.draft.language:state.draft.sttLanguage)&&(state.mode!=='stt'||state.draft.sttLanguage!=='Auto'))return tr('unsupportedLanguage');
    if(state.mode==='tts') {
      if(!state.draft.text.trim())return tr('inputNeeded');
      if(state.draft.text.length>(Number(runtime?.maxTextLength)||3000))return tr('textLimit',{count:(Number(runtime?.maxTextLength)||3000)});
      if(!Number.isSafeInteger(state.draft.seed)||state.draft.seed<0||state.draft.seed>2147483647)return tr('seed');
      if(state.draft.model===COSY_MODEL&&!state.reference)return tr('referenceNeeded');
      if(state.draft.model===COSY_MODEL&&!state.draft.referenceText.trim())return tr((active(state.referenceAsr)||state.referenceAsr?.status==='submitting')?'referenceAsrRunning':'referenceTextNeeded');
    } else if(!state.source)return tr('sourceNeeded');
    return '';
}
export function voiceAsset(value,state){
    const mode=value.kind==='stt'||value.mode==='stt'?'stt':'tts',next=freshVoice(state,mode),settings=value.settings||value.recipe?.settings||{},textImport=mode==='tts'&&typeof value.text==='string'&&!value.settings&&!value.recipe?.settings;
    next.draft=restoreVoiceDraft(mode==='tts'?(textImport?{...state.draft,text:value.text}:settings):{...state.draft,sttLanguage:settings.language||'Auto',sttModel:sttModel(settings.modelId||settings.model)});
    next.textSource=mode==='tts'?restoreTextSource(value.textSource,next.draft.text):null;
    next.source=mode==='stt'?restoreSource(value.source||settings.source):null;
    const reference=value.referenceSource||value.reference||settings.referenceSource||(mode==='tts'&&next.draft.model===COSY_MODEL?value.source:null);
    next.reference=textImport?restoreReference(state.reference,state.draft):restoreReference(reference,settings);if(textImport)next.referenceChoice=state.referenceChoice;
    if(mode==='stt'){next.transcript=bounded(value.text||value.transcript,64000);next.transcriptEdited=!!next.transcript;}
    else if(typeof value.text==='string'&&!next.draft.text)next.draft.text=bounded(value.text,WRITING_LIMIT);
    return {snapshot:next,title:bounded(value.title||value.name,160),sourceAssetId:mode==='stt'?bounded(value.assetId||value.source?.assetId,160):'',referenceAssetId:mode==='tts'&&next.draft.model===COSY_MODEL&&!next.reference?bounded(reference?.assetId,160):''};
}
export function freshVoice(state,mode='tts'){
  return ({mode:mode||state.mode,draft:{...defaults(),model:state.draft.model,language:state.draft.language,speaker:state.draft.speaker,instruct:state.draft.instruct,seed:state.draft.seed,sttLanguage:state.draft.sttLanguage,sttModel:state.draft.sttModel,way:state.draft.way||'reader',character:{...restoreCharacterDraft(),characterId:state.draft.character?.characterId||''}},textSource:null,source:null,reference:null,referenceChoice:'auto',transcript:'',transcriptEdited:false,transcripts:{},jobIds:[],selectedJobId:'',resultName:''});
}
export function voiceWork(value){
  const saved=value;
  const state={mode:saved?.mode==='stt'?'stt':'tts',draft:restoreVoiceDraft(saved?.draft),source:restoreSource(saved?.source),reference:restoreReference(saved?.reference,saved?.draft),transcript:bounded(saved?.transcript,64000),transcriptEdited:saved?.transcriptEdited===true,transcripts:object(saved?.transcripts)?copy(saved.transcripts):{},jobIds:Array.isArray(saved?.jobIds)?saved.jobIds.filter(validId).slice(0,256):[],selectedJobId:validId(saved?.selectedJobId)?saved.selectedJobId:'',resultName:bounded(saved?.resultName,160)};
  state.referenceAsr=restoreReferenceAsr(saved?.referenceAsr);state.referenceTextVersion=Number.isSafeInteger(saved?.referenceTextVersion)?saved.referenceTextVersion:0;state.referenceChoice=COSY_PRESETS.includes(saved?.referenceChoice)?saved.referenceChoice:saved?.referenceChoice==='custom'?'custom':state.reference?.presetId||(state.reference?'custom':'auto');
  state.textSource=restoreTextSource(saved?.textSource);
  return state;
}

export {STORAGE,TTS_MODEL,TTS_SMALL_MODEL,COSY_MODEL,COSY_PRESETS,ASR_MODEL,WHISPER_MODEL,WRITING_LIMIT,VOICES,VOICE_META,LANGUAGES,tr,copy,bounded,object,validId,resultModel,active,hasSavedResult,sttModel,ttsModel,ttsLabel,vs,STARTERS,WAYS,clock,restoreSource,restoreReference,restoreReferenceAsr,restoreTextSource,textSourceKey,prerequisiteStates,runtimePrerequisite,canPrepareRuntime,preparationReason,folderInvalid,microphoneError,speakerName,asrName};
export const phase=job=>tr(({loading:'loading_model',decoding:'preparing'}[job?.phase]) || (job?.phase && ['loading_model','generating','transcribing','preparing','saving','normalizing'].includes(job.phase) ? job.phase : job?.status || 'ready'));
