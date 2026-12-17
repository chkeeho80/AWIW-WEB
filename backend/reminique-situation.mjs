import { keyOf } from './reminique-creation.mjs';
import { allowsWorkSignal } from './reminique-signals.mjs';

// Local observations only. A saved draft is never evidence of which result
// the user saw. Do not try to fill gaps from the most recent output.
export const editResultId=id=>typeof id==='string'&&/^evj_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const bounded=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max?n:undefined;
const token=value=>typeof value==='string'&&value.trim()&&value.length<=1024?value:undefined;
const count=list=>Array.isArray(list)?list.length:undefined;
const size=(width,height)=>positive(width)&&positive(height)&&width<=65536&&height<=65536?{width,height}:{};
const modelKey=(key,name)=>token(name)?keyOf(key,name):undefined;

function editor(key,w,state,displayed){
  const source=state.sources?.find(s=>s.id===w.sourceId);
  if(!source?.revision||!positive(w.revision))return;
  const job=displayed&&state.jobs?.find(j=>j.id===displayed);
  if(displayed&&(!editResultId(displayed)||!job?.result||job.status!=='succeeded'||
    job.workId!==w.id||!positive(job.workRevision)||job.workRevision>w.revision||
    job.sourceId!==source.id||job.sourceRevision!==source.revision||
    !['export','preview'].includes(job.mode)))return;
  const settings=job?job.settings:w.settings;
  if(!settings)return;
  const {canvas,color,letterbox,subtitles:sub,audio,upscale}=settings;
  const on=sub?.enabled===true;
  const point={
    basis:job?'displayed':'saved',revision:job?.workRevision??w.revision,
    source:keyOf(key,[source.id,source.revision]),
    ...(job?{savedRevision:w.revision,result:keyOf(key,job.id),mode:job.mode}:{}),
    ...size(job?job.result.width:canvas?.width??source.width,job?job.result.height:canvas?.height??source.height),
    brightness:bounded(color?.brightness,-0.5,0.5),
    bars:letterbox?.enabled?bounded(letterbox.size,0,0.45):0,
    subtitles:on,muted:audio?.muted===true,
    gainDb:audio?.muted?undefined:bounded(audio?.gainDb,-60,24),
    ...(upscale?.enabled?{model:modelKey(key,upscale.model)}:{}),
  };
  if(on){
    // Compare the rest of the composition independently of type size and
    // audio. Older snapshots lack this evidence and must not be upgraded.
    if(typeof sub.srt==='string'&&sub.srt.trim()){
      point.frame=keyOf(key,[canvas,settings.trim,settings.crop,letterbox,color,settings.colorTransform,
        settings.title?.enabled?settings.title:null,settings.watermark?.enabled?settings.watermark:null,
        upscale?.enabled?upscale:null,settings.output]);
      if(job?.mode==='preview')point.range=keyOf(key,[job.start,job.duration,job.result.sourceStart,job.result.duration]);
    }
    point.fontSize=bounded(sub.fontSize,8,256);
    point.outline=bounded(sub.outline,0,8);
    // One per-work equality check, never the caption text or a copy of an SRT.
    point.caption=keyOf(key,[sub.srt,sub.position,sub.margin,sub.font,sub.color]);
  }
  return point;
}

export function observeSituation(key,kind,w,state,displayed){
  if(displayed&&kind!=='edit')return;
  if(kind==='edit')return editor(key,w,state,displayed);
  const snap=w.snapshot,d=snap?.draft;
  let facts;
  if(kind==='image'&&d){
    const loras=Array.isArray(d.loras)&&d.loras.length<=64?d.loras:undefined;
    facts={...size(d.width,d.height),model:modelKey(key,d.modelName),loras:count(loras),
      steps:bounded(d.generation?.steps,1,10000),cfg:bounded(d.generation?.cfg,0,100),
      adapters:loras?.length&&loras.every(x=>token(x?.name))?keyOf(key,loras.map(x=>[x.name,x.strengthModel,x.strengthClip])):undefined};
  }else if(kind==='motion'&&d){
    facts={...size(d.width,d.height),seconds:bounded(d.seconds,0.01,86400),engine:modelKey(key,d.engine)};
  }else if(kind==='music'&&d){
    facts={model:modelKey(key,d.checkpoint),engine:modelKey(key,d.recipeId),
      bpm:snap.aceTempoAuto===true?undefined:bounded(d.bpm,1,999),steps:bounded(d.steps,1,10000)};
  }else if(kind==='voice'&&d){
    facts={model:modelKey(key,d.model),reference:!!snap.reference?.assetId,voiceRef:modelKey(key,snap.reference?.assetId)};
  }else if(kind==='video'){
    facts={clips:count(w.clips),timeline:count(w.timeline),scenes:count(w.scenes)};
  }else if(kind==='character'&&w.references){
    facts={references:Object.values(w.references).filter(r=>r?.assetId).length};
  }else if(kind==='canvas'){
    facts={cards:count(w.nodes?.filter(n=>n.kind==='video'||n.kind==='image'))};
  }
  if(facts&&Object.values(facts).some(x=>x!==undefined))return {basis:'saved',...facts};
}

export function permitsSituation(kind,omitted){
  if(omitted.has('medium')||!allowsWorkSignal(kind,omitted))return false;
  if(omitted.has('sound')&&['voice','music','edit','canvas','motion'].includes(kind))return false;
  if(['motion','edit'].includes(kind)&&(omitted.has('duration')||omitted.has('direction')))return false;
  return true;
}

// Only the local journal gets a small display projection. Comparison keys,
// asset membership and media identifiers never enter prompts or journal text.
export function situationSummary(point,omitted){
  if(!point||!permitsSituation(point.kind,omitted))return;
  const {kind,basis,mode}=point;
  const info={kind,basis};
  if(mode==='preview'||mode==='export')info.mode=mode;
  for(const name of ['revision','savedRevision','width','height','fontSize','outline','brightness','bars','gainDb',
    'steps','cfg','loras','seconds','bpm','clips','timeline','scenes','references','cards']){
    if(Number.isFinite(point[name]))info[name]=point[name];
  }
  for(const name of ['subtitles','muted','reference'])if(typeof point[name]==='boolean')info[name]=point[name];
  if(point.model)info.modelRecorded=true;
  return info;
}
