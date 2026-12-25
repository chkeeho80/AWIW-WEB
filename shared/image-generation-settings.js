import {blendChosen,blendOf} from './model-blend.js';

const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const text=(value,max=1024)=>typeof value==='string'&&value.length<=max;

// Only AWIW's saved image authoring record can restore a generation recipe.
// Generic prompts, model references and arbitrary Comfy graphs are not inferred.
export function imageGenerationSettings(record){
  if(!object(record)||record.version!==1||record.kind!=='image'||!object(record.settings))return null;
  const value=record.settings,g=value.generation;
  if(!text(value.recipeId)||!value.recipeId.trim()||!text(value.prompt,262144)||!text(value.negativePrompt,262144)
    ||!['modelName','clipName1','clipName2','vaeName'].every(key=>text(value[key]))||!value.modelName.trim()
    ||!['width','height'].every(key=>Number.isSafeInteger(value[key])&&value[key]>0)
    ||!object(g)||!Number.isSafeInteger(g.seed)||g.seed<0||!Number.isSafeInteger(g.steps)||g.steps<1
    ||!Number.isFinite(g.cfg)||g.cfg<0||!text(g.sampler)||!g.sampler||!text(g.scheduler)||!g.scheduler)return null;
  if(['includeRefiner','includeUpscale'].some(key=>value[key]!==undefined&&typeof value[key]!=='boolean'))return null;
  if(value.loras!==undefined&&(!Array.isArray(value.loras)||value.loras.length>64||value.loras.some(row=>!object(row)||!text(row.name)
    ||!Number.isFinite(row.strengthModel)||!Number.isFinite(row.strengthClip))))return null;
  if(value.blend!==undefined&&!blendChosen(blendOf(value)))return null;
  if(value.fromCell!==undefined&&(typeof value.fromCell!=='boolean'||value.fromCell&&!value.blend))return null;
  const groups={output:{format:'string',quality:'number',pngCompression:'number',embedWorkflow:'boolean',subfolder:'string'},
    refiner:{mode:'string',strength:'number'},upscale:{target:'string',tileSize:'number',tileOverlap:'number'}};
  for(const [key,fields]of Object.entries(groups)){
    if(value[key]===undefined)continue;
    if(!object(value[key])||Object.entries(fields).some(([field,type])=>value[key][field]!==undefined
      &&(typeof value[key][field]!==type||type==='number'&&!Number.isFinite(value[key][field]))))return null;
  }
  // Active processing and output controls must be recorded, never supplied by
  // today's form defaults when opening an older or incomplete metadata record.
  for(const key of ['output',...(value.includeRefiner===true?['refiner']:[]),...(value.includeUpscale===true?['upscale']:[])]){
    if(!object(value[key])||Object.entries(groups[key]).some(([field,type])=>typeof value[key][field]!==type))return null;
  }
  try{return structuredClone(value);}catch{return null;}
}
