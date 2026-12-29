// Metadata supplies editable starting values, never an executable reconstruction
// of an unknown graph. Model filenames are checked against Comfy's live catalog.
import { relatedModelTarget } from './related-model.js';
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const text=value=>typeof value==='string'?value:'';
const normalized=value=>text(value).trim().replaceAll('\\','/').toLowerCase();
const stem=value=>normalized(value).split('/').at(-1).replace(/\.(safetensors|ckpt|pt|pth|bin|gguf)$/,'');
const kind=value=>text(value).toLowerCase().replace(/[^a-z0-9]/g,'');
const loraKind=value=>['lora','loras','locon','lycoris','loha'].includes(kind(value));
const baseKind=value=>['model','checkpoint','checkpoints','diffusion','diffusionmodel','diffusionmodels','unet'].includes(kind(value));
const usableName=value=>typeof value==='string'&&value.length>0&&value.length<=1024&&!/[\x00-\x1f]/.test(value)&&!/^([a-z]:|\/)/i.test(normalized(value))&&!normalized(value).split('/').some(part=>!part||part==='.'||part==='..');
const numeric=value=>typeof value==='number'?value:typeof value==='string'&&value.trim()!==''?Number(value):NaN;
const weight=value=>Number.isFinite(numeric(value))&&Math.abs(numeric(value))<=20?numeric(value):null;
const versionOf=value=>String(value?.modelVersionId||value?.versionId||text(value?.air).match(/@([0-9]+)(?:\.[^:]*)?$/)?.[1]||'');
const sameLora=(row,ref)=>{
  const versionId=versionOf(ref.relation?.reference)||versionOf(ref.relation?.remote);
  if(row.versionId&&versionId)return row.versionId===versionId;
  return stem(row.name)===stem(ref.relation?.reference?.name||ref.name)||stem(row.name)===stem(ref.name);
};

export function matchCatalogName(requested,choices=[]) {
  if(!usableName(requested))return '';
  const names=[...new Set(choices.filter(usableName))], name=normalized(requested);
  const exact=names.filter(value=>normalized(value)===name);
  if(exact.length)return exact.length===1?exact[0]:'';
  const basename=name.split('/').at(-1), hasExtension=/\.(safetensors|ckpt|pt|pth|bin|gguf)$/.test(basename);
  const matches=names.filter(value=>hasExtension?normalized(value).split('/').at(-1)===basename:stem(value)===basename);
  return matches.length===1?matches[0]:'';
}

function familyRecipe(value) {
  const family=text(value).trim().toLowerCase();
  if(/^(sd ?1[._ ]5|stable diffusion 1[._ ]5)$/.test(family))return 'sd15-checkpoint';
  if(/^(sdxl(?: 1\.0)?|pony|illustrious)$/.test(family))return 'sdxl-checkpoint';
  if(/^qwen[._ -]?image[._ -]?2[._ -]?1$/.test(family))return 'qwen-image-2.1';
  return '';
}
function parseObject(value) {
  if(typeof value==='string'&&value.length<=1_048_576){try{return JSON.parse(value);}catch{return null;}}
  return value;
}
function structuredLoras(raw) {
  const result=[];let budget=4096;
  const visit=(value,context=false,depth=0)=>{
    if(depth>10||--budget<0)return;
    value=parseObject(value);
    if(Array.isArray(value)){for(const item of value.slice(0,128))visit(item,context,depth+1);return;}
    if(!plain(value))return;
    const type=value.type||value.kind||value.folder;
    if(context&&(loraKind(type)||!type)){
      if(value.enabled!==false&&value.active!==false){
        const name=text(value.filename||value.fileName||value.lora_name||value.name);
        const model=weight(value.strength_model??value.strengthModel??value.weight??value.strength);
        const clip=weight(value.strength_clip??value.strengthClip??value.weight??value.strength);
        if(name)result.push({name,strengthModel:model,strengthClip:clip,versionId:versionOf(value),untyped:!type});
      }
    }
    for(const [key,item] of Object.entries(value).slice(0,256)){
      if(/resources|loras|metadata|parameters|civitai|generation_archive/i.test(key))visit(item,/resources|loras/i.test(key),depth+1);
    }
  };
  visit(raw);return result;
}

export function createMetadataWorkflowDraft(detail,{models=[]}={}) {
  const metadata=detail?.metadata||{}, original=detail?.originalMetadata||metadata;
  const notices=[{code:'metadataOnly'}], notice=(code,fields={})=>notices.push({code,...fields});
  const local=new Map(models.map(model=>[model.id,model]));
  const relations=Array.isArray(detail?.relations)&&detail.relations.length?detail.relations:
    (detail?.generationReferences||original.references||[]).map(reference=>({reference,candidates:[]}));
  const fileFor=relation=>{
    const accepted=(relation.candidates||[]).filter(candidate=>['exact','resource'].includes(candidate.confidence));
    const model=accepted.length===1?local.get(accepted[0].id):null;
    const available=model?.availability==='available';
    // A locally renamed file can be selected by its actual filename, but never
    // by the provider's display title or by a guessed absolute filesystem path.
    return {name:available&&usableName(model.file)?model.file:text(relation.reference?.name),model:available?model:null,relation};
  };
  const resolved=relations.map(fileFor);
  const isLora=item=>loraKind(item.relation.reference?.kind)||loraKind(item.relation.remote?.type)||kind(item.relation.reference?.kind)==='model'&&(loraKind(item.model?.kind)||loraKind(item.model?.group));
  const bases=resolved.filter(item=>baseKind(item.relation.reference?.kind)&&!isLora(item));
  const identity=item=>JSON.stringify([normalized(item.name),versionOf(item.relation.reference)||versionOf(item.relation.remote),item.relation.reference?.modelId||item.relation.remote?.modelId||'',item.relation.reference?.hash||'',item.relation.reference?.hashes||null]);
  const uniqueBases=bases.filter((item,index)=>!bases.slice(0,index).some(other=>identity(other)===identity(item)));
  const base=uniqueBases.length===1?uniqueBases[0]:null;
  if(!base)notice(uniqueBases.length?'multipleModels':'missingModel');
  let recipeId='';
  if(base){
    const declared=base.model?.baseConfidence==='declared'?base.model.base:'';
    const provider=base.model?.civitai?.status==='matched'?base.model.civitai.version?.baseModel:'';
    recipeId=familyRecipe(base.relation.remote?.baseModel||provider||declared);
    if(!recipeId&&/^krea2_turbo_(?:bf16|fp8[^/]*|int8[^/]*)$/i.test(stem(base.name)))recipeId='krea2-turbo';
    if(!recipeId&&['qwen_image_2.1_int8_convrot','qwen_image_2.1_bf16'].includes(stem(base.name)))recipeId='qwen-image-2.1';
  }
  if(!recipeId)notice('recipeUnknown');
  const params=new Map((metadata.parameters||[]).filter(plain).map(p=>[text(p.label).toLowerCase(),p.value]));
  const generation={};
  for(const [field,label,min,max,integer] of [['seed','seed',0,2**50,true],['steps','steps',1,1000,true],['cfg','cfg',0,100,false]]){
    const value=params.get(label), number=numeric(value);
    if(value===undefined){notice('missingSetting',{field});continue;}
    if(!Number.isFinite(number)||number<min||number>max||integer&&!Number.isSafeInteger(number))notice('invalidSetting',{field,value:String(value)});
    else generation[field]=number;
  }
  const {sampler,scheduler}=recordedSampling(text(params.get('sampler')),text(params.get('scheduler')));
  if(sampler)generation.sampler=sampler;
  else notice('missingSetting',{field:'sampler'});
  if(scheduler)generation.scheduler=scheduler;
  else notice('missingSetting',{field:'scheduler'});
  const size=text(params.get('size')).match(/^\s*(\d+)\s*[x×]\s*(\d+)\s*$/i);
  const validSize=values=>values.every(value=>Number.isSafeInteger(value)&&value>0&&value<=1_000_000);
  const sourceDimensions=[[detail?.width,detail?.height],[original.width,original.height],[metadata.width,metadata.height]].find(validSize);
  const generationDimensions=size?size.slice(1).map(Number):null;
  const dimensions=generationDimensions&&validSize(generationDimensions)?generationDimensions:sourceDimensions;
  const dimensionsOrigin=dimensions===generationDimensions?'generation':'image';
  if(dimensions&&dimensionsOrigin==='image')notice('sourceDimensions',{value:dimensions.join(' × ')});
  if(params.has('size')&&(!generationDimensions||!validSize(generationDimensions)))notice('invalidSetting',{field:'resolution',value:String(params.get('size'))});
  const denoise=params.get('denoise');
  if(denoise!==undefined&&numeric(denoise)!==1)notice('denoiseUnsupported',{value:String(denoise)});
  const clipSkip=params.get('clip skip');if(clipSkip!==undefined&&numeric(clipSkip)!==1)notice('clipSkipUnsupported',{value:String(clipSkip)});
  if(metadata.positive!==original.positive||metadata.negative!==original.negative)notice('localEdits');
  const loraRefs=resolved.filter(isLora);
  const structured=structuredLoras(original.raw||{}).filter(row=>!row.untyped||loraRefs.some(ref=>sameLora(row,ref))),tagWeights=[];
  const tagPattern=/<lora:([^:>]+)(?::([^:>]+))?(?::([^:>]+))?>/gi;
  for(const match of text(metadata.positive).matchAll(tagPattern))tagWeights.push({name:match[1],strengthModel:weight(match[2]),strengthClip:weight(match[3]??match[2])});
  for(const item of [...structured,...tagWeights])if(!loraRefs.some(ref=>sameLora(item,ref)))loraRefs.push({name:item.name,relation:{reference:{name:item.name,versionId:item.versionId}}});
  const loras=[];
  for(const item of loraRefs){
    if(loras.some(row=>normalized(row.name)===normalized(item.name))){notice('ambiguousLoraWeights',{name:item.name});const previous=loras.find(row=>normalized(row.name)===normalized(item.name));previous.strengthModel=null;previous.strengthClip=null;continue;}
    const sourceName=text(item.relation.reference?.name)||item.name;
    const matches=list=>list.filter(row=>sameLora(row,item));
    const candidates=matches(structured).length?matches(structured):matches(tagWeights);
    const weights=[...new Set(candidates.map(row=>JSON.stringify([row.strengthModel,row.strengthClip])))];
    let strengthModel=null,strengthClip=null;
    if(weights.length===1)[strengthModel,strengthClip]=JSON.parse(weights[0]);
    if(weights.length>1)notice('ambiguousLoraWeights',{name:sourceName});
    if(strengthModel===null||strengthClip===null)notice('loraWeightsMissing',{name:sourceName});
    // Keep zero-strength entries visible so an explicit Skip is reviewable.
    loras.push({sourceName,name:item.name,strengthModel,strengthClip});
    if(loras.length>64)throw new Error('This image references more than 64 LoRAs. Simplify the model list before creating a workflow.');
  }
  const prompt=text(metadata.positive).replace(tagPattern,''),negativePrompt=text(metadata.negative);
  if(!prompt)notice('missingPrompt');
  if(prompt.length>262144||negativePrompt.length>262144)throw new Error('The image prompt exceeds the workflow text limit.');
  const vaes=(original.references||[]).filter(ref=>kind(ref.kind)==='vae'&&ref.name);
  return {version:1,name:text(detail?.file||detail?.name).slice(0,160),source:{id:text(detail?.id),file:text(detail?.file)},
    prompt,negativePrompt,recipeId,modelName:base?.name||'',vaeName:vaes.length===1?vaes[0].name:'',
    ...(dimensions?{width:dimensions[0],height:dimensions[1],dimensionsOrigin}:{}),
    ...(sourceDimensions?{sourceWidth:sourceDimensions[0],sourceHeight:sourceDimensions[1]}:{}),generation,loras,notices};
}

/** The draft "open the recorded workflow" starts from: a picture's record and the local models its relations point to
 *  (the asset table and the ComfyUI workspace open the same draft from the same record). */
// How ComfyUI spells the sampler and scheduler a picture recorded. These are spelling aliases only, and a scheduler written
// into the sampler's name. Do not guess the closest installed sampler.
const samplers={'euler a':'euler_ancestral','dpm++ 2m':'dpmpp_2m','dpm++ 2m sde':'dpmpp_2m_sde','dpm++ 3m sde':'dpmpp_3m_sde','dpm++ sde':'dpmpp_sde','dpm++ 2s a':'dpmpp_2s_ancestral'};
export function recordedSampling(sampler,scheduler){
  const given=sampler.trim(),[,name,suffix='']=given.toLowerCase().match(/^(.+?)[ _](karras|exponential|sgm_uniform|simple|normal|beta57|beta|ddim_uniform|bong_tangent)$/)||[,given.toLowerCase()];
  return {sampler:samplers[name]||(suffix||/^(euler|ddim|heun|lms|lcm)$/.test(name)?name:given),
    scheduler:scheduler.trim().toLowerCase().replaceAll(' ','_')||suffix};
}

export function draftFromRecord(detail) {
  return createMetadataWorkflowDraft(detail,{models:[...new Set((detail?.relations||[]).map(relation=>relatedModelTarget(relation).local?.id).filter(Boolean))]});
}
