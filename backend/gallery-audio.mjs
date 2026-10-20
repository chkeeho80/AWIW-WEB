import sharp from 'sharp';
import { normalizeRadioSettings } from './comfy-radio-workflow.mjs';
export { AUDIO_FORMATS, isAudio } from './gallery-media-types.mjs';

export const AUDIO_MIME={'.flac':'audio/flac','.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg','.oga':'audio/ogg','.opus':'audio/ogg','.m4a':'audio/mp4','.aac':'audio/aac'};

// Only explicit native Music inputs are a generation recipe. A track title or
// artist tag is descriptive metadata, never an instruction for generation.
export function musicSettingsFromGraph(graph,workflow){
  const archived=workflow?.extra?.awiw_composer;
  if(archived?.kind==='radio')return null;
  if(archived?.kind==='music'&&archived.version===1&&typeof archived.settings?.style==='string'&&typeof archived.settings?.lyrics==='string'){
    const result={},source=archived.settings,recipeId=source.recipeId??archived.recipeId;
    if(['yue2','ace-step-1.5'].includes(recipeId))result.recipeId=recipeId;
    for(const [name,max]of [['style',10000],['lyrics',50000],['checkpoint',1400],['folder',180],['keyscale',80],['timesignature',8],['language',16]])if(typeof source[name]==='string')result[name]=source[name].slice(0,max);
    for(const name of ['seed','steps','maxDuration','bpm'])if(Number.isFinite(source[name]))result[name]=source[name];
    if(['full','melody','off'].includes(source.planning))result.planning=source.planning;
    if(['flac','mp3','wav'].includes(source.format))result.format=source.format;
    if(recipeId==='ace-step-1.5' && source.taskType==='repaint'
      && typeof source.sourceAssetId==='string' && /^[A-Za-z0-9_-]{1,200}$/.test(source.sourceAssetId)
      && typeof source.sourceRevision==='string' && /^[A-Za-z0-9_-]{1,200}$/.test(source.sourceRevision)
      && Number.isFinite(source.repaintingStart) && Number.isFinite(source.repaintingEnd) && source.repaintingStart>=0
      && source.repaintingEnd>source.repaintingStart && source.repaintingEnd<=source.maxDuration
      && source.repaintingEnd-source.repaintingStart>=3 && source.repaintingEnd-source.repaintingStart<=90){
      Object.assign(result,{taskType:'repaint',sourceAssetId:source.sourceAssetId,sourceRevision:source.sourceRevision,
        repaintingStart:source.repaintingStart,repaintingEnd:source.repaintingEnd});
    }else if(source.taskType==='text2music')result.taskType='text2music';
    return result;
  }
  if(!graph||typeof graph!=='object'||Array.isArray(graph))return null;
  if(Object.values(graph).some(node=>node?.class_type==='AWIWRadioSpeech'))return null;
  const nodes=Object.values(graph),music=nodes.find(node=>node?.class_type==='YuE2GenerateMusic')?.inputs;
  if(!music||typeof music.style!=='string'||typeof music.lyrics!=='string')return null;
  const checkpoint=nodes.find(node=>node?.class_type==='CheckpointLoaderSimple')?.inputs?.ckpt_name;
  const sample=nodes.find(node=>node?.class_type==='KSampler')?.inputs;
  const plan=music.abc===''?'off':String(music.mode||'').toLowerCase();
  return {style:music.style.slice(0,10000),lyrics:music.lyrics.slice(0,50000),
    ...(typeof checkpoint==='string'?{checkpoint}:{}),
    ...(Number.isFinite(music.seed)?{seed:music.seed}:{}),
    ...(Number.isFinite(music.max_duration)?{maxDuration:music.max_duration}:{}),
    ...(Number.isFinite(sample?.steps)?{steps:sample.steps}:{}),
    ...(['full','melody','off'].includes(plan)?{planning:plan}:{})};
}

// Older audio caches retained the complete embedded workflow but extracted only
// YuE fields. Repair reuse settings from that evidence without reopening media
// or changing its original graph, generation history or library-wide revision.
export function normalizeCachedMusicSettings(metadata){
  if(!metadata||typeof metadata!=='object')return metadata;
  const settings=musicSettingsFromGraph(metadata.promptGraph,metadata.workflow);
  if(!settings)return metadata;
  const previous=metadata.music?.settings||{},next={...(['flac','mp3','wav'].includes(previous.format)?{format:previous.format}:{}),...settings};
  if(JSON.stringify(previous)===JSON.stringify(next))return metadata;
  return {...metadata,music:{...metadata.music,settings:next}};
}

const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const audioSaveFormats={SaveAudio:'flac',SaveAudioWAV:'wav',SaveAudioMP3:'mp3'};
function radioSettings(value){
  if(!object(value)||typeof value.model!=='string'||!value.model||value.model.length>500||/[<>:"|?*\x00-\x1f]/.test(value.model)||value.model.startsWith('[')||value.model.replaceAll('\\','/').split('/').some(part=>!part||part==='.'||part==='..'))return null;
  if(!['Korean','English'].includes(value.language)||!Number.isSafeInteger(value.seed)||value.seed<0||!['flac','wav','mp3'].includes(value.format))return null;
  try{
    // The archive is evidence of settings, never evidence of installed models.
    // Reuse the generation contract without querying files or connected nodes.
    const result=normalizeRadioSettings(value,{ready:true,models:[value.model],languages:['Korean','English'],formats:['flac','wav','mp3'],defaults:{folder:'',background:null},backgroundSupported:true});
    if(value.background!=null){
      const {revision,filename}=value.background;
      if(revision!==undefined){if(typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision))return null;result.background.revision=revision;}
      if(filename!==undefined){if(typeof filename!=='string'||!filename||filename.length>255||/[\\/:\x00-\x1f]/.test(filename)||['.','..'].includes(filename))return null;result.background.filename=filename;}
    }
    return result;
  }catch{return null;}
}

// A Radio recipe is explicit archived dialogue, or an actual local speech node
// connected to a native audio saver. Audio titles and arbitrary comments never
// become a script; native LoadAudio paths cannot identify a registered asset.
export function radioSettingsFromGraph(graph,workflow){
  const archived=workflow?.extra?.awiw_composer;
  if(archived!==undefined&&archived!==null){
    if(!object(archived)||archived.version!==1||archived.kind!=='radio')return null;
    return radioSettings(archived.settings);
  }
  if(!object(graph)||Object.keys(graph).length>4096)return null;
  const entries=Object.entries(graph),speech=entries.filter(([,node])=>node?.class_type==='AWIWRadioSpeech');
  if(speech.length!==1)return null;
  const [speechId,speechNode]=speech[0],inputs=speechNode.inputs;
  if(!object(inputs)||typeof inputs.script_json!=='string'||inputs.script_json.length>64000)return null;
  const hasSpeechSource=(link,seen=new Set())=>{
    if(!Array.isArray(link)||link.length!==2||link[1]!==0||typeof link[0]!=='string'||seen.has(link[0]))return false;
    if(link[0]===speechId)return true;
    seen.add(link[0]);const node=Object.hasOwn(graph,link[0])?graph[link[0]]:null;
    return node?.class_type==='AWIWRadioMix'&&hasSpeechSource(node.inputs?.audio,seen);
  };
  const savers=entries.map(([,node])=>node).filter(node=>hasSpeechSource(node?.inputs?.audio));
  const formats=savers.map(node=>node.class_type==='SaveAudioAdvanced'?node.inputs?.format:audioSaveFormats[node.class_type]).filter(format=>['flac','wav','mp3'].includes(format));
  if(new Set(formats).size!==1)return null;
  let script;try{script=JSON.parse(inputs.script_json);}catch{return null;}
  if(!object(script)||Object.keys(script).some(name=>!['cast','lines'].includes(name)))return null;
  // Asset identity/provenance cannot be recovered safely from a loader path.
  return radioSettings({model:inputs.model,language:inputs.language,seed:inputs.seed,cast:script.cast,lines:script.lines,format:formats[0],folder:'',background:null});
}

let artwork;
export function audioThumbnail(){
  // A neutral audio emblem, not an invented cover or generated waveform.
  artwork??=sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect width="256" height="256" rx="24" fill="#27332f"/><g fill="none" stroke="#9ed8c3" stroke-width="8" stroke-linecap="round"><path d="M76 119v18m26-40v62m26-83v104m26-78v52m26-34v16"/></g></svg>')).webp().toBuffer();
  return artwork;
}
