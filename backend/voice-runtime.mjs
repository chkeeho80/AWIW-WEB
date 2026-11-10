import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { normalizeVoiceAudio, publishVoiceAudio } from './voice-audio-level.mjs';

import { VOICE_TTS_MODEL, VOICE_TTS_SMALL_MODEL, VOICE_COSY_MODEL, VOICE_ASR_MODEL, VOICE_WHISPER_MODEL, VOICE_ALIGNER_MODEL, VOICE_MODEL_DEFINITIONS, voiceModelFiles } from './voice-model-catalog.mjs';
export { VOICE_TTS_MODEL, VOICE_TTS_SMALL_MODEL, VOICE_COSY_MODEL, VOICE_ASR_MODEL, VOICE_WHISPER_MODEL, VOICE_ALIGNER_MODEL, VOICE_MODEL_DEFINITIONS, voiceModelFiles } from './voice-model-catalog.mjs';
export const VOICE_TTS_LANGUAGES = ['Auto','Korean','English','Chinese','Japanese','German','French','Russian','Portuguese','Spanish','Italian'];
export const VOICE_ASR_LANGUAGES = ['Auto','Chinese','English','Cantonese','Arabic','German','French','Spanish','Portuguese','Indonesian','Italian','Korean','Russian','Thai','Vietnamese','Japanese','Turkish','Hindi','Malay','Dutch','Swedish','Danish','Finnish','Polish','Czech','Filipino','Persian','Greek','Hungarian','Macedonian','Romanian'];
export const VOICE_ALIGNER_LANGUAGES = ['Chinese','English','Cantonese','French','German','Italian','Japanese','Korean','Portuguese','Russian','Spanish'];
export const VOICE_SPEAKERS = ['vivian','serena','uncle_fu','dylan','eric','ryan','aiden','ono_anna','sohee'];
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
export const VOICE_COSY_LANGUAGES = ['Auto','Korean','English','Chinese','Japanese','German','French','Russian','Spanish','Italian'];
const modelNames = Object.fromEntries(VOICE_MODEL_DEFINITIONS.map(item => [item.kind,item.directory]));
const modelIds = Object.fromEntries(VOICE_MODEL_DEFINITIONS.map(item => [item.kind,item.modelId]));
const bundleIds = Object.fromEntries(VOICE_MODEL_DEFINITIONS.map(item => [item.kind,item.bundleId]));
const labels = Object.fromEntries(VOICE_MODEL_DEFINITIONS.map(item => [item.kind,item.label]));
const speechKind = kind => ['tts','tts06','cosy'].includes(kind);
const runtimeKind = kind => kind==='cosy'?'cosyvoice3':kind==='tts06'?'tts':['whisper','aligner'].includes(kind)?'asr':kind;
export const COSY_SOURCE_COMMIT = '074ca6dc9e80a2f424f1f74b48bdd7d3fea531cc';
export const COSY_MATCHA_COMMIT = 'dd9105b34bf2be2230f4aa1e4769fb586a3c824e';
const fail = (message,statusCode=400) => Object.assign(new Error(message),{statusCode});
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
  if(kind==='cosy'){
    // Cosy ships PyTorch/ONNX files, not a self-describing HF model. Require
    // its pinned, tested inference layout; this is not a claim of SHA verification.
    const manifest=await readJson(new URL('../resources/awiw-voice-runtime/cosy-model.json',import.meta.url));
    if(!manifest?.files?.length)return false;
    for(const file of manifest.files){try{if((await fs.stat(path.join(directory,file.path))).size!==file.sizeBytes)return false;}catch{return false;}}
    return await completeWeight(path.join(directory,'CosyVoice-BlankEN/model.safetensors'));
  }
  const config=await readJson(path.join(directory,'config.json'));
  const qwenTts=['tts','tts06'].includes(kind);
  if (qwenTts && (config?.model_type!=='qwen3_tts'||config.tts_model_type!=='custom_voice'||config.tts_model_size!==(kind==='tts06'?'0b6':'1b7'))) return false;
  if (kind==='asr' && (config?.model_type!=='qwen3_asr'||config.thinker_config?.text_config?.hidden_size!==1024||config.thinker_config?.model_type==='qwen3_forced_aligner')) return false;
  if (kind==='aligner' && (config?.model_type!=='qwen3_asr'||config.timestamp_token_id!==151705||config.timestamp_segment_time!==80||config.thinker_config?.model_type!=='qwen3_forced_aligner'||config.thinker_config?.classify_num!==5000)) return false;
  if (kind==='whisper' && (config?.model_type!=='whisper'||config.decoder_layers!==4||config.d_model!==1280)) return false;
  const required=['generation_config.json','preprocessor_config.json','tokenizer_config.json','vocab.json',...(qwenTts?['speech_tokenizer/config.json','speech_tokenizer/configuration.json','speech_tokenizer/preprocessor_config.json']:kind==='whisper'?['tokenizer.json','special_tokens_map.json','normalizer.json','added_tokens.json']:['chat_template.json'])];
  if (!(await Promise.all(required.map(name=>readJson(path.join(directory,name))))).every(item=>item&&typeof item==='object'&&!Array.isArray(item))) return false;
  if (!await exists(path.join(directory,'merges.txt')) || !(await fs.stat(path.join(directory,'merges.txt'))).size) return false;
  return await completeWeight(path.join(directory,'model.safetensors')) && (!qwenTts||await completeWeight(path.join(directory,'speech_tokenizer/model.safetensors')));
}

async function runtimeReady(python,kind) {
  if (!await exists(python)) return false;
  const site=await siteAt(path.dirname(path.dirname(python)));
  const search=[site];
  for(const link of ['awiw_gpu_runtime.pth','awiw_comfy_runtime.pth']){
    try { for(const value of (await fs.readFile(path.join(site,link),'utf8')).replace(/^\uFEFF/,'').split(/\r?\n/).map(value=>value.trim()).filter(Boolean))if(path.isAbsolute(value))search.push(value); } catch {}
  }
  const versions=kind==='cosy'?{'hyperpyyaml':'1.2.3','transformers':'4.51.3','onnxruntime':'1.31.0','diffusers':'0.29.0','openai_whisper':'20250625','conformer':'0.3.2','x_transformers':'2.11.24','inflect':'7.3.1','modelscope':'1.20.0','lightning':'2.2.4','pytorch_lightning':'2.2.4','hydra_core':'1.3.2','omegaconf':'2.3.0','numpy':'2.5.2','librosa':'1.0.0','soundfile':'0.14.0'}:['tts','tts06'].includes(kind)?{'qwen_tts':'0.1.1','transformers':'4.57.3','accelerate':'1.12.0'}:{'qwen_asr':'0.0.6','transformers':'4.57.6','accelerate':'1.12.0'};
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

// Only direct child processes, never a shell. Each model is released on exit.
function childRun(executable,args,{signal,onLine,timeoutMs=30*60*1000,env={}}={}) {
  return new Promise((resolve,reject)=>{
    if (signal?.aborted) return reject(Object.assign(new Error('Voice request cancelled.'),{name:'AbortError'}));
    const child=spawn(executable,args,{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,PYTHONNOUSERSITE:'1',PYTHONUTF8:'1',PYTHONUNBUFFERED:'1',...env}});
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

export function createVoiceRuntime({appRoot,dataDir,getModelRoots=()=>[],getComfySetupStatus=()=>null,runProcess=childRun}={}) {
  if (!appRoot || !dataDir) throw new TypeError('Voice runtime requires appRoot and dataDir.');
  const app=path.resolve(appRoot),data=path.resolve(dataDir),source=path.join(app,'resources/awiw-voice-runtime'),runtimeRoot=path.join(app,'runtimes/voice');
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
      const key=process.platform==='win32'?path.resolve(candidate).toLowerCase():path.resolve(candidate);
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
  async function runtimeCandidates(kind,registered) {
    const candidates=[pythonAt(path.join(runtimeRoot,runtimeKind(kind)))];
    if (['tts','tts06'].includes(kind)) for (const root of registered) {
      const comfy=path.basename(root).toLowerCase()==='models'?path.dirname(root):path.basename(path.dirname(root)).toLowerCase()==='models'?path.dirname(path.dirname(root)):null;
      if(comfy)candidates.push(pythonAt(path.join(comfy,'.awiw-radio/venv')));
    }
    return [...new Set(candidates)];
  }
  const cosySource=path.join(runtimeRoot,'cosyvoice3-source');
  async function gitHead(directory) {
    try{
      let git=path.join(directory,'.git');
      if((await fs.stat(git)).isFile()){
        const pointer=(await fs.readFile(git,'utf8')).trim();if(!pointer.startsWith('gitdir: '))return '';
        git=path.resolve(directory,pointer.slice(8));
        // A submodule's metadata must remain inside its app-managed source.
        if(!git.startsWith(cosySource+path.sep))return '';
      }
      return (await fs.readFile(path.join(git,'HEAD'),'utf8')).trim();
    }catch{return '';}
  }
  async function cosySourceReady() {
    const stamp=await readJson(path.join(runtimeRoot,'cosyvoice3/setup.json'));
    if(stamp?.version!==1||stamp.sourceCommit!==COSY_SOURCE_COMMIT||stamp.matchaCommit!==COSY_MATCHA_COMMIT)return false;
    if(await gitHead(cosySource)!==COSY_SOURCE_COMMIT||await gitHead(path.join(cosySource,'third_party/Matcha-TTS'))!==COSY_MATCHA_COMMIT)return false;
    for(const name of ['cosyvoice/cli/cosyvoice.py','cosyvoice/cli/frontend.py','cosyvoice/cli/model.py','cosyvoice/llm/llm.py','cosyvoice/flow/flow.py','third_party/Matcha-TTS/matcha/models/components/decoder.py'])if(!await exists(path.join(cosySource,name)))return false;
    return true;
  }
  async function inspect() {
    const registered=await roots(), prerequisite=await preparationPrerequisite(await comfyPython(registered)),result={};
    for (const kind of Object.keys(modelIds)) {
      const candidates=await runtimeCandidates(kind,registered);
      let pythonPath=''; for (const candidate of candidates) if(await runtimeReady(candidate,kind)&&(kind!=='cosy'||await cosySourceReady())){pythonPath=candidate;break;}
      const locations=await findModels(kind,registered),selected=locations[0],modelPath=selected?.modelPath||'',ready=!!pythonPath&&!!modelPath;
      const languages=kind==='cosy'?VOICE_COSY_LANGUAGES:kind==='aligner'?VOICE_ALIGNER_LANGUAGES:speechKind(kind)?VOICE_TTS_LANGUAGES:VOICE_ASR_LANGUAGES;
      result[kind]={id:modelIds[kind],label:labels[kind],ready,modelId:modelIds[kind],modelPath,pythonPath,runtimeReady:!!pythonPath,modelReady:!!modelPath,hardware:{selection:'auto',cpuSupported:true,cudaSupported:true},languages:[...languages],models:[{id:modelIds[kind],label:labels[kind],ready,modelReady:!!modelPath,runtimeReady:!!pythonPath}],...(speechKind(kind)?{voices:kind==='cosy'?[]:VOICE_SPEAKER_METADATA.map(item=>({...item})),supportsInstruction:kind==='tts',requiresReference:kind==='cosy',...(kind==='cosy'?{reference:{minSeconds:3,maxSeconds:30,maxBytes:32*1024*1024,requiresTranscript:true},sourcePath:cosySource}:{})}:{}),reason:!pythonPath?'Set up the local Voice runtime.':!modelPath?'Download the complete model in Model Hub.':''};
      const canPrepareRuntime=!pythonPath&&prerequisite.ready;
      Object.assign(result[kind],{bundleId:bundleIds[kind],modelRoot:selected?.modelRoot||'',modelFiles:selected?.files||[],locations,modelScope:{type:'registered-voice-models',roots:[...registered]},compatibility:!!modelPath?kind==='cosy'?'pinned-layout':'local-structure':'missing',
        canPrepareRuntime,...(!pythonPath?{runtimePrerequisite:{...prerequisite}}:{}),nextAction:ready?null:pythonPath?{action:'openModelHub',bundleId:bundleIds[kind]}:canPrepareRuntime?{action:'prepareVoiceRuntime'}:{action:'openLauncher'}});
      if(!pythonPath&&!prerequisite.ready)result[kind].reason=prerequisite.message;
    }
    result.stt=result.asr;
    result.ttsModels=['tts','tts06','cosy'].map(kind=>({...result[kind]}));
    result.tts.models=result.ttsModels.map(({id,label,ready,modelReady,runtimeReady,supportsInstruction,requiresReference})=>({id,label,ready,modelReady,runtimeReady,supportsInstruction,requiresReference}));
    return result;
  }
  async function setup(kind,{modelId,signal,onProgress}={}) {
    kind=kind==='stt'?'asr':kind;
    if(kind==='tts'&&modelId){kind=Object.keys(modelIds).find(key=>speechKind(key)&&modelIds[key]===modelId);if(!kind)throw fail('Choose a supported speech model.');}
    if(!['tts','tts06','cosy','asr','aligner'].includes(kind))throw fail('Choose speech, transcription or lyric alignment runtime setup.');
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
      await runProcess(pythonAt(target),['-m','pip','install','--disable-pip-version-check','-r',path.join(source,`requirements-${kind==='cosy'?'cosy':runtimeKind(kind)}.txt`)],{signal,timeoutMs:15*60*1000,onLine:line=>{if(line.trim())onProgress?.({phase:'installing',message:line.slice(0,500)});}});
      if(kind==='cosy'){
        onProgress?.({phase:'source',message:'Preparing the pinned official CosyVoice source'});
        // The source is app-managed and used only by the isolated child. Never
        // edit an existing Comfy/Qwen environment or load experimental code.
        const git=async(args)=>runProcess('git',args,{signal,timeoutMs:5*60*1000});
        if(!await exists(path.join(cosySource,'.git/HEAD')))await git(['clone','--no-checkout','https://github.com/QwenAudio/CosyVoice.git',cosySource]);
        await git(['-C',cosySource,'checkout','--detach',COSY_SOURCE_COMMIT]);
        await git(['-C',cosySource,'submodule','update','--init','third_party/Matcha-TTS']);
        const matcha=path.join(cosySource,'third_party/Matcha-TTS');
        await git(['-C',matcha,'checkout','--detach',COSY_MATCHA_COMMIT]);
        await fs.writeFile(path.join(target,'setup.json'),JSON.stringify({version:1,sourceCommit:COSY_SOURCE_COMMIT,matchaCommit:COSY_MATCHA_COMMIT,createdAt:new Date().toISOString()}),'utf8');
      }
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
    if(speechKind(kind)){
      if(typeof payload.outputPath!=='string'||!path.isAbsolute(payload.outputPath)||path.extname(payload.outputPath).toLowerCase()!=='.wav'||await exists(payload.outputPath))throw fail('Provide a new absolute WAV output path.');
      const languages=kind==='cosy'?VOICE_COSY_LANGUAGES:VOICE_TTS_LANGUAGES;
      if(!languages.includes(payload.language))throw fail('Choose a language supported by this speech model.');
      if(kind!=='tts'&&payload.instruction?.trim())throw fail('This speech model does not support voice directions.');
      if(kind==='cosy'&&payload.voice)throw fail('CosyVoice uses your reference recording rather than a preset voice.');
      if(kind!=='cosy'&&(payload.referencePath||payload.referenceText))throw fail('Qwen CustomVoice uses preset voices rather than a reference recording.');
      if(kind==='cosy'&&(typeof payload.referenceText!=='string'||!payload.referenceText.trim()||payload.referenceText.length>3000))throw fail('Provide the exact reference transcript within 3000 characters.');
    }
    const inventory=await inspect(),status=inventory[kind];if(!status.ready)throw fail(status.reason,409);
    if(payload.modelId && payload.modelId!==modelIds[kind] || payload.model && payload.model!==modelIds[kind])throw fail('Choose the supported Voice model.');
    await fs.mkdir(data,{recursive:true});const temporary=await fs.mkdtemp(path.join(data,'voice-runtime-'));
    try {
      let inputPath=payload.inputPath,referencePath=payload.referencePath;
      if(!speechKind(kind)){
        if(typeof inputPath!=='string'||!path.isAbsolute(inputPath)||!await exists(inputPath))throw fail('Choose a local audio file.');
        if((await fs.stat(inputPath)).size>128*1024*1024)throw fail('Use an audio file within 128 MiB.');
        const decoded=path.join(temporary,'input.wav');onProgress?.({phase:'decoding',message:'Preparing audio',progress:0.03});
        // Ordinary STT supports 600s. Automatic reference transcription uses
        // the same 3–30s reference contract as speech, before any model load.
        // The extra 0.1s makes the worker reject overlong sources instead of
        // accepting a silently truncated recording.
        const decodeLimit=kind==='aligner'?'180.1':payload.purpose==='reference'?'30.1':'600.1';
        if(kind==='aligner'&&(await fs.lstat(inputPath)).isSymbolicLink())throw fail('Choose a regular local audio file for lyric alignment.');
        await runProcess(ffmpegPath,['-nostdin','-hide_banner','-loglevel','error',...(kind==='aligner'?['-n','-protocol_whitelist','file,pipe']:[]),'-i',inputPath,'-vn','-ac','1','-ar','16000','-t',decodeLimit,'-c:a','pcm_s16le',decoded],{signal,timeoutMs:120000});inputPath=decoded;
      }
      if(kind==='cosy'){
        if(typeof referencePath!=='string'||!path.isAbsolute(referencePath)||!await exists(referencePath))throw fail('Choose a local reference recording.');
        if((await fs.stat(referencePath)).size>32*1024*1024)throw fail('Use a reference recording within 32 MiB.');
        const decoded=path.join(temporary,'reference.wav');onProgress?.({phase:'decoding',message:'Preparing reference recording',progress:0.03});
        // The worker validates 3–30 seconds before importing the models. A
        // 30.1s decode cap bounds memory while rejecting overlong references.
        await runProcess(ffmpegPath,['-nostdin','-hide_banner','-loglevel','error','-i',referencePath,'-vn','-ac','1','-ar','24000','-t','30.1','-c:a','pcm_s16le',decoded],{signal,timeoutMs:120000});referencePath=decoded;
      }
      const outputPath=path.join(temporary,'speech.wav'),requestPath=path.join(temporary,'request.json');
      await fs.writeFile(requestPath,JSON.stringify({...payload,operation:kind,model_path:status.modelPath,input_path:inputPath,reference_path:referencePath,source_path:kind==='cosy'?cosySource:undefined,output_path:outputPath,
        // Only the runtime's discovered, structurally verified installation
        // can be used for optional repair. Ignore any caller-supplied path.
        repair_model_path:kind==='aligner'&&inventory.whisper?.ready?inventory.whisper.modelPath:undefined}),'utf8');
      let result;
      await runProcess(status.pythonPath,['-u',path.join(source,'worker.py'),'--request',requestPath],{signal,env:{HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',MODELSCOPE_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1',...(payload.device==='cpu'?{CUDA_VISIBLE_DEVICES:'-1'}:{})},onLine:line=>{
        if(!line.trim())return;let event;try{event=JSON.parse(line);}catch{throw fail('Voice worker returned invalid progress.',502);}if(event.phase==='complete')result=event.result;else onProgress?.(event);
      }});
      if(!result||result.modelId!==modelIds[kind])throw fail('Voice worker did not return a complete result.',502);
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
    synthesize(payload,config){const settings={...(payload.settings??{}),...payload};const id=settings.modelId??settings.model??VOICE_TTS_MODEL,kind=Object.keys(modelIds).find(key=>speechKind(key)&&modelIds[key]===id);if(!kind)return Promise.reject(fail('Choose a supported speech model.'));return execute(kind,{...settings,modelId:id,voice:settings.voice??settings.speaker??(kind==='cosy'?'':'sohee'),instruction:settings.instruction??settings.instruct??'',language:settings.language??'Korean',seed:settings.seed??0},options(payload,config));},
    transcribe(payload,config){const settings={...(payload.settings??{}),...payload};return execute(settings.modelId===VOICE_WHISPER_MODEL||settings.model===VOICE_WHISPER_MODEL?'whisper':'asr',{...settings,language:settings.language??'Auto'},options(payload,config));},
    alignLyrics(payload,config){const settings={...(payload.settings??{}),...payload};return execute('aligner',{...settings,modelId:settings.modelId??VOICE_ALIGNER_MODEL,language:settings.language??'Korean'},options(payload,config));},
  };
}
