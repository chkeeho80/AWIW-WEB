const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const identity=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(value);
const text=(value,max=1024)=>typeof value==='string'&&value.length<=max&&!value.includes('\0')&&value.trim()?value:undefined;
const number=(value,{integer=false,min=0}={})=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&(!integer||Number.isSafeInteger(value))?value:undefined;
const first=(...values)=>values.find(value=>value!==undefined);
const aliases={steps:'steps',samplingsteps:'steps',cfg:'cfg',cfgscale:'cfg',guidance:'cfg',guidancescale:'cfg',seed:'seed',noiseseed:'seed',sampler:'sampler',samplername:'sampler',scheduler:'scheduler',schedulername:'scheduler',scheduletype:'scheduler',model:'model',modelname:'model',checkpoint:'model',checkpointname:'model',diffusionmodel:'model',unet:'model',recipe:'recipe',recipeid:'recipe',size:'size',resolution:'size',generationsize:'size',width:'width',height:'height',frames:'frames',framecount:'frames',videoframes:'frames',fps:'fps',framerate:'fps',duration:'duration',seconds:'duration',videoduration:'duration'};
const fieldKey=label=>aliases[String(label||'').toLowerCase().replace(/[\s_.·:-]/g,'')]||'';

// The detail API exposes this top-level receipt only after the saved file's
// signature/path still matches. It is distinct from arbitrary embedded JSON.
// Native registration writes version:1 and no status/kind; editing and voice
// receipts use other contracts and must not be presented as video generation.
function savedVideoReceipt(detail){
  const receipt=detail?.videoGeneration;
  return detail?.mediaType==='video'&&detail.availability==='available'&&plain(receipt)&&receipt.version===1&&receipt.kind===undefined
    &&(receipt.status===undefined||receipt.status==='complete')&&identity(receipt.environmentId)&&identity(receipt.promptId)
    &&Number.isSafeInteger(receipt.fileIndex)&&receipt.fileIndex>=0&&text(receipt.recipeId,100)&&plain(receipt.settings)?receipt:null;
}

/** A read-only display projection. Embedded metadata always stays authoritative. */
export function galleryGenerationDisplay(detail){
  const embedded=plain(detail?.originalMetadata)?detail.originalMetadata:plain(detail?.metadata)?detail.metadata:{};
  const receipt=savedVideoReceipt(detail);if(!receipt)return {embedded,recorded:null};
  const settings=receipt.settings,parameters=[],covered=new Set();
  for(const parameter of Array.isArray(embedded.parameters)?embedded.parameters:[]){
    if(!plain(parameter)||parameter.value===undefined||parameter.value===null||String(parameter.value).trim()==='')continue;
    const key=fieldKey(parameter.label);if(key)covered.add(key);
  }
  const add=(key,label,value)=>{if(!covered.has(key)&&value!==undefined)parameters.push({label,value:String(value)});};
  add('model','Model',first(text(settings.modelName),text(settings.model),text(settings.modelId),text(settings.models?.primary),text(settings.models?.diffusion),text(settings.models?.unet)));
  add('recipe','Recipe',receipt.recipeId);
  add('steps','Steps',number(settings.steps,{integer:true,min:1}));
  add('cfg','CFG',number(settings.cfg));
  add('seed','Seed',number(settings.seed,{integer:true}));
  add('sampler','Sampler',first(text(settings.sampler,100),text(settings.samplerName,100)));
  add('scheduler','Scheduler',first(text(settings.scheduler,100),text(settings.schedulerName,100)));
  const width=number(settings.width,{integer:true,min:1}),height=number(settings.height,{integer:true,min:1});
  if(!covered.has('size')){
    if(width!==undefined&&height!==undefined&&!covered.has('width')&&!covered.has('height'))add('size','Size',`${width} × ${height}`);
    else{add('width','Width',width);add('height','Height',height);}
  }
  add('frames','Frames',number(settings.frames,{integer:true,min:1}));
  add('fps','Frame rate',first(number(settings.fps,{min:Number.MIN_VALUE}),number(settings.frameRate,{min:Number.MIN_VALUE})));
  add('duration','Duration',first(number(settings.duration),number(settings.seconds)));
  const positive=!text(embedded.positive,262144)?text(settings.prompt,262144):undefined;
  const negative=!text(embedded.negative,262144)?text(settings.negativePrompt,262144):undefined;
  return {embedded,recorded:positive!==undefined||negative!==undefined||parameters.length?{...(positive!==undefined?{positive}:{}),...(negative!==undefined?{negative}:{}),parameters,source:'AWIW video generation record'}:null};
}
