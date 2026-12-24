import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createVoiceSpeaker } from './voice-speaker.mjs';
import ffmpegPath from 'ffmpeg-static';
import { normalizeVoiceAudio, publishVoiceAudio } from './voice-audio-level.mjs';

import { VOICE_TTS_MODEL, VOICE_ASR_MODEL, VOICE_WHISPER_MODEL, VOICE_ALIGNER_MODEL, VOICE_MODEL_DEFINITIONS, voiceModelFiles } from './voice-model-catalog.mjs';
import { fail as appFail } from './app-error.mjs';
import { pathKey } from './file-paths.mjs';
export { VOICE_TTS_MODEL, VOICE_ASR_MODEL, VOICE_WHISPER_MODEL, VOICE_ALIGNER_MODEL, VOICE_MODEL_DEFINITIONS, voiceModelFiles } from './voice-model-catalog.mjs';
// Reminique's own voice choices still read these two; nothing else in the app does.
export const VOICE_TTS_LANGUAGES = ['Auto','Korean','English','Chinese','Japanese','German','French','Russian','Portuguese','Spanish','Italian'];
export const VOICE_ASR_LANGUAGES = ['Auto','Chinese','English','Cantonese','Arabic','German','French','Spanish','Portuguese','Indonesian','Italian','Korean','Russian','Thai','Vietnamese','Japanese','Turkish','Hindi','Malay','Dutch','Swedish','Danish','Finnish','Polish','Czech','Filipino','Persian','Greek','Hungarian','Macedonian','Romanian'];
export const VOICE_ALIGNER_LANGUAGES = ['Chinese','English','Cantonese','French','German','Italian','Japanese','Korean','Portuguese','Russian','Spanish'];
// Official CustomVoice speaker table; these describe the preset, not a
// restriction on output language. Every preset supports the model's languages.
// https://github.com/QwenLM/Qwen3-TTS#custom-voice-generate
export const VOICE_SPEAKER_METADATA = Object.freeze([
  {id:'vivian',label:'Vivian',gender:'female',nativeLanguage:'Chinese'},
  {id:'serena',label:'Serena',gender:'female',nativeLanguage:'Chinese'},
  {id:'uncle_fu',label:'Uncle Fu',gender:'male',nativeLanguage:'Chinese'},
  {id:'dylan',label:'Dylan',gender:'male',nativeLanguage:'Chinese',nativeDialect:'Beijing'},
  {id:'eric',label:'Eric',gender:'male',nativeLanguage:'Chinese',nativeDialect:'Sichuan'},
  {id:'ryan',label:'Ryan',gender:'male',nativeLanguage:'English'},
  {id:'aiden',label:'Aiden',gender:'male',nativeLanguage:'English'},
  {id:'ono_anna',label:'Ono Anna',gender:'female',nativeLanguage:'Japanese'},
  {id:'sohee',label:'Sohee',gender:'female',nativeLanguage:'Korean'},
].map(item=>Object.freeze(item)));
const modelNames = Object.fromEntries(VOICE_MODEL_DEFINITIONS.map(item => [item.kind,item.directory]));
const modelIds = Object.fromEntries(VOICE_MODEL_DEFINITIONS.map(item => [item.kind,item.modelId]));
const bundleIds = Object.fromEntries(VOICE_MODEL_DEFINITIONS.map(item => [item.kind,item.bundleId]));
const labels = Object.fromEntries(VOICE_MODEL_DEFINITIONS.map(item => [item.kind,item.label]));
// How long a recording a voice may be taken from.
export const VOICE_REFERENCE_SECONDS = Object.freeze([1,60]);
const speechKind = kind => kind==='tts';
const runtimeKind = kind => kind==='tts'?'voxcpm':['whisper','aligner'].includes(kind)?'asr':kind;
const fail = (message,statusCode=400) => appFail(statusCode, message);
const prerequisiteCode = 'voice-comfy-python-required';
const comfyPreparationStatuses = new Set(['not-prepared','queued','running','complete','failed','canceled','interrupted','registration-missing','unsupported']);
const prerequisiteMessages = {
  preparing: 'The built-in ComfyUI environment is being prepared. Wait for its Python runtime, then prepare Voice.',
  failed: 'ComfyUI preparation needs attention before Voice can be prepared. Open Launcher to review or retry it.',
  missing: 'Voice needs the local ComfyUI Python runtime first. Open Launcher to prepare the built-in environment.',
  incomplete: 'ComfyUI preparation is recorded as complete, but a local Python runtime was not found. Open Launcher to check the installation.',
  unsupported: 'Automatic ComfyUI preparation is unavailable on this platform. Open Launcher to connect a compatible local Python environment.',
  unknown: 'A local ComfyUI Python runtime is needed before preparing Voice. Open Launcher to check its preparation status.',
};
const exists = async name => { try { return (await fs.stat(name)).isFile(); } catch { return false; } };
const readJson = async name => { try { return JSON.parse(await fs.readFile(name,'utf8')); } catch { return null; } };
const pythonAt = directory => path.join(directory,process.platform==='win32'?'Scripts/python.exe':'bin/python');
const siteAt = async directory => {
  if (process.platform==='win32') return path.join(directory,'Lib/site-packages');
  let children=[]; try { children=await fs.readdir(path.join(directory,'lib')); } catch {}
  return path.join(directory,'lib',children.find(name=>/^python\d+\.\d+$/.test(name))??'python3.13','site-packages');
};

async function completeWeight(filename) {
  let handle;
  try {
    const size=(await fs.stat(filename)).size;
    handle=await fs.open(filename,'r');
    const lengthBuffer=Buffer.alloc(8); await handle.read(lengthBuffer,0,8,0);
    const length=Number(lengthBuffer.readBigUInt64LE());
    if (!Number.isSafeInteger(length)||length<2||length>64*1024*1024||length+8>=size) return false;
    const buffer=Buffer.alloc(length); await handle.read(buffer,0,length,8);
    const header=JSON.parse(buffer.toString('utf8'));
    const offsets=Object.entries(header).filter(([name,value])=>name!=='__metadata__'&&value&&typeof value==='object').map(([,value])=>value.data_offsets);
    return !!offsets.length && offsets.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(Number.isSafeInteger)&&pair[0]>=0&&pair[0]<pair[1]&&pair[1]<=size-length-8) && Math.max(...offsets.map(pair=>pair[1]))===size-length-8;
  } catch { return false; } finally { await handle?.close(); }
}

export async function inspectVoiceModel(directory,kind) {
  if(!Object.hasOwn(modelIds,kind))return false;
  const config=await readJson(path.join(directory,'config.json'));
  if(kind==='tts'){
    if(String(config?.architecture||'').toLowerCase()!=='voxcpm2')return false;
    for(const name of ['tokenizer.json','tokenizer_config.json','special_tokens_map.json'])if(!await readJson(path.join(directory,name)))return false;
    const decoder=await fs.stat(path.join(directory,'audiovae.pth')).catch(()=>null);
    return !!decoder?.isFile()&&decoder.size>0&&await completeWeight(path.join(directory,'model.safetensors'));
  }
  if (kind==='asr' && (config?.model_type!=='qwen3_asr'||config.thinker_config?.text_config?.hidden_size!==1024||config.thinker_config?.model_type==='qwen3_forced_aligner')) return false;
  if (kind==='aligner' && (config?.model_type!=='qwen3_asr'||config.timestamp_token_id!==151705||config.timestamp_segment_time!==80||config.thinker_config?.model_type!=='qwen3_forced_aligner'||config.thinker_config?.classify_num!==5000)) return false;
  if (kind==='whisper' && (config?.model_type!=='whisper'||config.decoder_layers!==4||config.d_model!==1280)) return false;
  const required=['generation_config.json','preprocessor_config.json','tokenizer_config.json','vocab.json',...(kind==='whisper'?['tokenizer.json','special_tokens_map.json','normalizer.json','added_tokens.json']:['chat_template.json'])];
  if (!(await Promise.all(required.map(name=>readJson(path.join(directory,name))))).every(item=>item&&typeof item==='object'&&!Array.isArray(item))) return false;
  if (!await exists(path.join(directory,'merges.txt')) || !(await fs.stat(path.join(directory,'merges.txt'))).size) return false;
  return completeWeight(path.join(directory,'model.safetensors'));
}

const VOXCPM = '2.0.3';
async function runtimeReady(python,kind) {
  if (!await exists(python)) return false;
  const site=await siteAt(path.dirname(path.dirname(python)));
  const search=[site];
  for(const link of ['awiw_gpu_runtime.pth','awiw_comfy_runtime.pth']){
    try { for(const value of (await fs.readFile(path.join(site,link),'utf8')).replace(/^\uFEFF/,'').split(/\r?\n/).map(value=>value.trim()).filter(Boolean))if(path.isAbsolute(value))search.push(value); } catch {}
  }
  const versions=kind==='tts'?{'voxcpm':VOXCPM,'transformers':'4.57.6','librosa':'0.11.0','soundfile':'0.14.0'}:{'qwen_asr':'0.0.6','transformers':'4.57.6','accelerate':'1.12.0'};
  const inventories=await Promise.all(search.map(async folder=>{try{return await fs.readdir(folder);}catch{return [];}}));
  for (const [name,version] of Object.entries(versions)) {
    let found=false;
    for(let index=0;index<search.length;index++){
      // Follow Python's local-first module search order. Reusing a matching
      // base dependency is valid; a shadowing incompatible local copy is not.
      const packages=inventories[index].filter(entry=>entry.toLowerCase().startsWith(name.toLowerCase()+'-')&&entry.endsWith('.dist-info'));
      if(!packages.length)continue;
      const matching=packages.find(entry=>entry.toLowerCase()===`${name}-${version}.dist-info`.toLowerCase());
      found=!!matching&&await exists(path.join(search[index],matching,'METADATA'));break;
    }
    if(!found)return false;
  }
  if(kind==='aligner'){
    // The aligner shares ASR's environment but additionally needs its actual
    // class and Korean dictionary. Version metadata alone is insufficient.
    let implementation='';
    for(const candidate of search)if(await exists(path.join(candidate,'qwen_asr/__init__.py'))){implementation=candidate;break;}
    if(!implementation)return false;
    try{
      const api=await fs.readFile(path.join(implementation,'qwen_asr/__init__.py'),'utf8');
      const engine=await fs.readFile(path.join(implementation,'qwen_asr/inference/qwen3_forced_aligner.py'),'utf8');
      const dictionary=path.join(implementation,'qwen_asr/inference/assets/korean_dict_jieba.dict');
      if(!api.includes('Qwen3ForcedAligner')||!engine.includes('class Qwen3ForcedAligner')||!await exists(dictionary)||!(await fs.stat(dictionary)).size)return false;
      for(const module of ['soynlp/tokenizer/__init__.py','nagisa/__init__.py'])if(!await Promise.any(search.map(async folder=>{if(!await exists(path.join(folder,module)))throw new Error('missing');return true;})).catch(()=>false))return false;
    }catch{return false;}
  }
  for(const candidate of search)if(await exists(path.join(candidate,'torch/__init__.py')))return true;
  return false;
}

const pythonEnv = {PYTHONNOUSERSITE:'1',PYTHONUTF8:'1',PYTHONUNBUFFERED:'1'};
const offlineEnv = {HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',MODELSCOPE_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1'};
// Only direct child processes, never a shell. Each model is released on exit.
function childRun(executable,args,{signal,onLine,timeoutMs=30*60*1000,env={}}={}) {
  return new Promise((resolve,reject)=>{
    if (signal?.aborted) return reject(Object.assign(new Error('Voice request cancelled.'),{name:'AbortError'}));
    const child=spawn(executable,args,{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,...pythonEnv,...env}});
    child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
    let buffer='',stderr='',settled=false,stopped=null;
    const stop=reason=>{ stopped=reason; child.kill(); };
    const abort=()=>stop(Object.assign(new Error('Voice request cancelled.'),{name:'AbortError'}));
    const timer=setTimeout(()=>stop(fail('Voice processing timed out. Try shorter text or audio.',408)),timeoutMs);
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)abort();
    const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);error?reject(error):resolve();};
    child.stdout.on('data',chunk=>{
      buffer+=chunk.toString('utf8');
      if (buffer.length>1024*1024) return stop(fail('Voice worker returned an oversized response.',502));
      for (;;) { const end=buffer.indexOf('\n');if(end<0)break;const line=buffer.slice(0,end);buffer=buffer.slice(end+1);try{onLine?.(line);}catch(error){stop(error);} }
    });
    child.stderr.on('data',chunk=>{stderr=(stderr+chunk.toString('utf8')).slice(-12000);});
    child.on('error',finish);
    child.on('close',code=>{if(buffer.trim()){try{onLine?.(buffer);}catch(error){stopped??=error;}}finish(stopped??(code===0?null:fail(`Voice worker failed: ${stderr.trim().slice(-4000)||`exit ${code}`}`,502)));});
  });
}

export function createVoiceRuntime({appRoot,dataDir,getModelRoots=()=>[],getComfySetupStatus=()=>null,runProcess=childRun,speaker=null}={}) {
  if (!appRoot || !dataDir) throw new TypeError('Voice runtime requires appRoot and dataDir.');
  const app=path.resolve(appRoot),data=path.resolve(dataDir),source=path.join(app,'resources/awiw-voice-runtime'),runtimeRoot=path.join(app,'runtimes/voice');
  speaker??=createVoiceSpeaker({worker:path.join(source,'worker.py'),env:{...pythonEnv,...offlineEnv}});
  let settingUp=false;
  async function roots() {
    const provided=await getModelRoots();
    const values=Array.isArray(provided)?provided:[];
    return [...new Set([path.join(app,'runtimes/native/ComfyUI/models'),...values.map(item=>typeof item==='string'?item:item?.path??item?.root).filter(item=>typeof item==='string'&&path.isAbsolute(item))].map(item=>path.resolve(item)))];
  }
  async function comfyPython(registered) {
    for(const root of registered){
      const parent=path.basename(root).toLowerCase()==='models'?path.dirname(root):null;
      if(parent){const candidate=pythonAt(path.join(parent,'venv'));if(await exists(candidate))return candidate;}
    }
    return '';
  }
  async function preparationPrerequisite(basePython) {
    if(basePython)return {id:'comfy-python',required:true,ready:true,status:'ready',code:'',action:'prepareVoiceRuntime',message:''};
    let value;try{value=await getComfySetupStatus();}catch{/* Status reads must not prevent inventory inspection. */}
    const supplied=value?.builtin||value,managedStatus=comfyPreparationStatuses.has(supplied?.status)?supplied.status:'unknown';
    const status=['queued','running'].includes(managedStatus)?'preparing':['failed','canceled','interrupted','registration-missing'].includes(managedStatus)?'failed'
      :managedStatus==='not-prepared'?'missing':managedStatus==='complete'?'incomplete':managedStatus==='unsupported'?'unsupported':'unknown';
    return {id:'comfy-python',required:true,ready:false,status,managedStatus,code:prerequisiteCode,action:'openLauncher',message:prerequisiteMessages[status]};
  }
  const prerequisiteFailure = prerequisite => Object.assign(fail(prerequisite.message,409),{code:prerequisiteCode,action:'openLauncher',prerequisite:{...prerequisite}});
  async function findModels(kind,registered) {
    const folderKind=speechKind(kind)?'tts':'asr';
    const found=[],visited=new Set();
    const check=async(candidate,root)=>{
      const key=pathKey(candidate);
      if(visited.has(key))return;visited.add(key);
      if(!await inspectVoiceModel(candidate,kind))return;
      const modelPath=path.resolve(candidate),files=[];
      for(const relativePath of voiceModelFiles(kind)){
        const filename=path.join(modelPath,...relativePath.split('/')),info=await fs.stat(filename);
        files.push({relativePath,path:filename,sizeBytes:info.size});
      }
      found.push({modelPath,modelRoot:path.dirname(modelPath),registeredRoot:root,compatible:true,files});
    };
    for (const root of registered) {
      const candidates=[path.join(root,folderKind,modelNames[kind]),path.join(root,modelNames[kind]),root];
      for (const candidate of candidates)await check(candidate,root);
      const folder=path.basename(root).toLowerCase()===folderKind?root:path.join(root,folderKind);
      const queue=[{folder,depth:0}];let checked=0;
      while(queue.length&&checked<100){
        const item=queue.shift();let entries=[];try{entries=await fs.readdir(item.folder,{withFileTypes:true});}catch{}
        for(const entry of entries){if(!entry.isDirectory()||entry.name.startsWith('.'))continue;const candidate=path.join(item.folder,entry.name);checked++;await check(candidate,root);if(item.depth<2)queue.push({folder:candidate,depth:item.depth+1});}
      }
    }
    return found;
  }
  // Every Voice kind runs only in its app-managed environment under runtimes/voice.
  // The retired Radio runtime inside another ComfyUI folder is no longer borrowed.
  async function runtimeCandidates(kind) {
    return [pythonAt(path.join(runtimeRoot,runtimeKind(kind)))];
  }
  // Voice LoRAs made from the speech model: folders beside it holding lora_weights.
  async function findLoras(registered) {
    const found=new Map();
    for(const root of registered){
      const folder=path.basename(root).toLowerCase()==='tts'?root:path.join(root,'tts');
      let entries=[];try{entries=await fs.readdir(folder,{withFileTypes:true});}catch{}
      for(const entry of entries){
        const lora=path.join(folder,entry.name);
        if(!entry.isDirectory()||found.has(entry.name))continue;
        for(const name of ['lora_weights.safetensors','lora_weights.ckpt'])if(await exists(path.join(lora,name))){found.set(entry.name,{id:entry.name,label:entry.name,path:lora});break;}
      }
    }
    return [...found.values()];
  }
  async function inspect() {
    const registered=await roots(), prerequisite=await preparationPrerequisite(await comfyPython(registered)),result={};
    for (const kind of Object.keys(modelIds)) {
      const candidates=await runtimeCandidates(kind);
      let pythonPath=''; for (const candidate of candidates) if(await runtimeReady(candidate,kind)){pythonPath=candidate;break;}
      const locations=await findModels(kind,registered),selected=locations[0],modelPath=selected?.modelPath||'',ready=!!pythonPath&&!!modelPath;
      const languages=kind==='aligner'?VOICE_ALIGNER_LANGUAGES:kind==='tts'?null:VOICE_ASR_LANGUAGES;
      result[kind]={id:modelIds[kind],label:labels[kind],ready,modelId:modelIds[kind],modelPath,pythonPath,runtimeReady:!!pythonPath,modelReady:!!modelPath,hardware:{selection:'auto',cpuSupported:true,cudaSupported:true},...(languages?{languages:[...languages]}:{}),models:[{id:modelIds[kind],label:labels[kind],ready,modelReady:!!modelPath,runtimeReady:!!pythonPath}],...(speechKind(kind)?{supportsDirection:true,supportsReference:true,reference:{minSeconds:VOICE_REFERENCE_SECONDS[0],maxSeconds:VOICE_REFERENCE_SECONDS[1],maxBytes:32*1024*1024},loras:await findLoras(registered)}:{}),reason:!pythonPath?'Set up the local Voice runtime.':!modelPath?'Download the complete model in Model Hub.':''};
      const canPrepareRuntime=!pythonPath&&prerequisite.ready;
      Object.assign(result[kind],{bundleId:bundleIds[kind],modelRoot:selected?.modelRoot||'',modelFiles:selected?.files||[],locations,modelScope:{type:'registered-voice-models',roots:[...registered]},compatibility:modelPath?'local-structure':'missing',
        canPrepareRuntime,...(!pythonPath?{runtimePrerequisite:{...prerequisite}}:{}),nextAction:ready?null:pythonPath?{action:'openModelHub',bundleId:bundleIds[kind]}:canPrepareRuntime?{action:'prepareVoiceRuntime'}:{action:'openLauncher'}});
      if(!pythonPath&&!prerequisite.ready)result[kind].reason=prerequisite.message;
    }
    result.stt=result.asr;
    // The first is the app's own; every other folder made from the same model is a choice under its folder name.
    const own=path.basename(result.tts.modelPath).toLowerCase(),named=new Set([own]);
    result.ttsModels=[{...result.tts}];
    for(const location of result.tts.locations){
      const name=path.basename(location.modelPath);if(named.has(name.toLowerCase()))continue;named.add(name.toLowerCase());
      result.ttsModels.push({...result.tts,id:`${VOICE_TTS_MODEL}:${name}`,modelId:`${VOICE_TTS_MODEL}:${name}`,label:name,modelPath:location.modelPath,modelRoot:location.modelRoot,modelFiles:location.files,locations:[location]});
    }
    result.tts.models=result.ttsModels.map(({modelId,label,ready,modelReady,runtimeReady})=>({id:modelId,label,ready,modelReady,runtimeReady}));
    return result;
  }
  async function setup(kind,{modelId,signal,onProgress}={}) {
    kind=kind==='stt'?'asr':kind;
    if(kind==='tts'&&modelId&&!String(modelId).startsWith(VOICE_TTS_MODEL))throw fail('Choose a supported speech model.');
    if(!['tts','asr','aligner'].includes(kind))throw fail('Choose speech, transcription or lyric alignment runtime setup.');
    if(settingUp)throw fail('A Voice runtime setup is already running.',409);
    settingUp=true;
    try {
      const current=(await inspect())[kind];
      if(current.runtimeReady)return current;
      const registered=await roots(),basePython=await comfyPython(registered);
      if(!basePython)throw prerequisiteFailure(current.runtimePrerequisite?.ready===false?current.runtimePrerequisite:await preparationPrerequisite(basePython));
      const target=path.join(runtimeRoot,runtimeKind(kind));await fs.mkdir(runtimeRoot,{recursive:true});
      onProgress?.({phase:'creating',message:'Creating isolated Voice environment'});
      await runProcess(basePython,['-m','venv',target],{signal,timeoutMs:120000});
      const site=await siteAt(target);await fs.mkdir(site,{recursive:true});
      await fs.writeFile(path.join(site,'awiw_gpu_runtime.pth'),await siteAt(path.dirname(path.dirname(basePython)))+'\n','utf8');
      onProgress?.({phase:'installing',message:'Installing Voice dependencies'});
      await runProcess(pythonAt(target),['-m','pip','install','--disable-pip-version-check','-r',path.join(source,`requirements-${kind==='tts'?'vox':runtimeKind(kind)}.txt`)],{signal,timeoutMs:15*60*1000,onLine:line=>{if(line.trim())onProgress?.({phase:'installing',message:line.slice(0,500)});}});
      // Its own list also asks for a web demo, training and a denoiser, none of which the app uses.
      if(kind==='tts')await runProcess(pythonAt(target),['-m','pip','install','--disable-pip-version-check','--no-deps',`voxcpm==${VOXCPM}`],{signal,timeoutMs:5*60*1000});
      const after=(await inspect())[kind];if(!after.runtimeReady)throw fail('Voice runtime setup did not complete.',502);
      onProgress?.({phase:'complete',message:'Voice runtime ready',progress:1});return after;
    } finally {settingUp=false;}
  }
  async function execute(kind,payload,{signal,onProgress}={}) {
    if(kind==='aligner'){
      signal?.throwIfAborted();
      if(typeof payload.text!=='string'||!payload.text.trim()||payload.text.length>30000||!payload.text.isWellFormed()||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(payload.text))throw fail('Provide the exact recorded lyrics within 30000 characters.');
      if(!VOICE_ALIGNER_LANGUAGES.includes(payload.language))throw fail('Choose an explicit language supported by lyric alignment.');
      if(!['auto','cpu'].includes(payload.device??'auto'))throw fail('Choose automatic hardware selection or CPU.');
    }
    if(speechKind(kind)&&(typeof payload.outputPath!=='string'||!path.isAbsolute(payload.outputPath)||path.extname(payload.outputPath).toLowerCase()!=='.wav'||await exists(payload.outputPath)))throw fail('Provide a new absolute WAV output path.');
    const inventory=await inspect(),status=speechKind(kind)?inventory.ttsModels.find(item=>item.modelId===payload.modelId):inventory[kind];
    if(!status)throw fail('The chosen speech model is no longer in the models folder. Choose another.',409);
    if(!status.ready)throw fail(status.reason,409);
    if(payload.modelId && payload.modelId!==status.modelId || payload.model && payload.model!==status.modelId)throw fail('Choose the supported Voice model.');
    const lora=payload.lora&&status.loras?.find(item=>item.id===payload.lora);
    if(payload.lora&&!lora)throw fail('The chosen voice LoRA is no longer in the models folder. Choose another or go without one.',409);
    await fs.mkdir(data,{recursive:true});const temporary=await fs.mkdtemp(path.join(data,'voice-runtime-'));
    try {
      let inputPath=payload.inputPath,referencePath=payload.referencePath;
      if(!speechKind(kind)){
        if(typeof inputPath!=='string'||!path.isAbsolute(inputPath)||!await exists(inputPath))throw fail('Choose a local audio file.');
        if((await fs.stat(inputPath)).size>128*1024*1024)throw fail('Use an audio file within 128 MiB.');
        const decoded=path.join(temporary,'input.wav');onProgress?.({phase:'decoding',message:'Preparing audio',progress:0.03});
        // Ordinary STT supports 600s. Automatic reference transcription uses
        // the same reference contract as speech, before any model load.
        // The extra 0.1s makes the worker reject overlong sources instead of
        // accepting a silently truncated recording.
        const decodeLimit=kind==='aligner'?'180.1':payload.purpose==='reference'?String(VOICE_REFERENCE_SECONDS[1]+.1):'600.1';
        if(kind==='aligner'&&(await fs.lstat(inputPath)).isSymbolicLink())throw fail('Choose a regular local audio file for lyric alignment.');
        await runProcess(ffmpegPath,['-nostdin','-hide_banner','-loglevel','error',...(kind==='aligner'?['-n','-protocol_whitelist','file,pipe']:[]),'-i',inputPath,'-vn','-ac','1','-ar','16000','-t',decodeLimit,'-c:a','pcm_s16le',decoded],{signal,timeoutMs:120000});inputPath=decoded;
      }
      if(speechKind(kind)&&referencePath){
        if(typeof referencePath!=='string'||!path.isAbsolute(referencePath)||!await exists(referencePath))throw fail('Choose a local reference recording.');
        if((await fs.stat(referencePath)).size>32*1024*1024)throw fail('Use a reference recording within 32 MiB.');
        const decoded=path.join(temporary,'reference.wav');onProgress?.({phase:'decoding',message:'Preparing reference recording',progress:0.03});
        // Cut just past the longest allowed, so the worker refuses a longer one instead of quietly taking its beginning.
        await runProcess(ffmpegPath,['-nostdin','-hide_banner','-loglevel','error','-i',referencePath,'-vn','-ac','1','-ar','24000','-t',String(VOICE_REFERENCE_SECONDS[1]+.1),'-c:a','pcm_s16le',decoded],{signal,timeoutMs:120000});referencePath=decoded;
      }
      const outputPath=path.join(temporary,'speech.wav');
      let result;
      if(speechKind(kind)){
        result=await speaker.speak({python:status.pythonPath,modelPath:status.modelPath,loraPath:lora?.path||'',device:payload.device||'auto'},
          {modelId:status.modelId,text:payload.text,direction:payload.direction||'',seed:payload.seed,referenceText:payload.referenceText||'',reference_path:referencePath||'',output_path:outputPath},{signal,onProgress});
      }else{
        const requestPath=path.join(temporary,'request.json');
        await fs.writeFile(requestPath,JSON.stringify({...payload,operation:kind,model_path:status.modelPath,input_path:inputPath,
          // Only the runtime's discovered, structurally verified installation
          // can be used for optional repair. Ignore any caller-supplied path.
          repair_model_path:kind==='aligner'&&inventory.whisper?.ready?inventory.whisper.modelPath:undefined}),'utf8');
        await runProcess(status.pythonPath,['-u',path.join(source,'worker.py'),'--request',requestPath],{signal,env:{...offlineEnv,...(payload.device==='cpu'?{CUDA_VISIBLE_DEVICES:'-1'}:{})},onLine:line=>{
          if(!line.trim())return;let event;try{event=JSON.parse(line);}catch{throw fail('Voice worker returned invalid progress.',502);}if(event.phase==='complete')result=event.result;else onProgress?.(event);
        }});
      }
      if(!result||result.modelId!==status.modelId)throw fail('Voice worker did not return a complete result.',502);
      if(kind==='aligner'){
        signal?.throwIfAborted();
        if(result.timingBasis!=='forced-alignment'||result.alignmentVersion!=='qwen3-forced-aligner-v1'||!Number.isFinite(result.duration)||result.duration<=0||result.duration>180
          ||!Array.isArray(result.words)||!result.words.length||result.words.length>20000||result.words.some(word=>!word||typeof word.text!=='string'||!word.text.trim()||word.text.length>500||!word.text.isWellFormed()
            ||!Number.isFinite(word.start)||!Number.isFinite(word.end)||word.start<0||word.end<word.start||word.end>result.duration+.08))throw fail('The lyric aligner returned invalid timestamps.',502);
      }
      if(speechKind(kind)){
        const balanced=path.join(temporary,'speech-balanced.wav');
        const audioProcessing=await normalizeVoiceAudio(outputPath,{outputPath:balanced,signal,onProgress});
        await publishVoiceAudio(balanced,payload.outputPath,{signal});
        Object.assign(result,{outputPath:payload.outputPath,audioProcessing,duration:audioProcessing.duration,sampleRate:audioProcessing.sampleRate,samples:audioProcessing.samples});
      }
      onProgress?.({phase:'complete',message:speechKind(kind)?'Speech ready':kind==='aligner'?'Lyric timing ready':'Transcription ready',progress:1});return result;
    } finally {
      const resolved=path.resolve(temporary);if(path.dirname(resolved)===data&&path.basename(resolved).startsWith('voice-runtime-'))await fs.rm(resolved,{recursive:true,force:true});
    }
  }
  const options=(payload,config)=>({...config,signal:config?.signal??payload.signal,onProgress:config?.onProgress??payload.onProgress});
  return {inspect,setup,
    synthesize(payload,config){const settings={...(payload.settings??{}),...payload};return execute('tts',{...settings,modelId:settings.modelId??VOICE_TTS_MODEL,seed:settings.seed??0},options(payload,config));},
    close:()=>speaker.close(),
    transcribe(payload,config){const settings={...(payload.settings??{}),...payload};return execute(settings.modelId===VOICE_WHISPER_MODEL||settings.model===VOICE_WHISPER_MODEL?'whisper':'asr',{...settings,language:settings.language??'Auto'},options(payload,config));},
    alignLyrics(payload,config){const settings={...(payload.settings??{}),...payload};return execute('aligner',{...settings,modelId:settings.modelId??VOICE_ALIGNER_MODEL,language:settings.language??'Korean'},options(payload,config));},
  };
}
