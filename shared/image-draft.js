import { datedOutputFolder } from './generation-output-folders.js';
import { localDateKey } from './local-day.js';
import { blendOf } from './model-blend.js';

export function imageOutputDestination(root, subfolder, template, fallback) {
  const automatic = template ? template.replace('%date:yyyy-MM-dd%',localDateKey(Date.now())) : datedOutputFolder('image','…');
  const relative = subfolder === '.' ? '' : subfolder || automatic;
  if (!root) return fallback + (relative ? ' / ' + relative : '');
  const separator = root.includes('\\') ? '\\' : '/';
  return root.replace(/[\\/]+$/,'') + (relative ? separator + relative.replaceAll('/',separator) : '');
}

export const defaults = () => ({recipeId:'', prompt:'', negativePrompt:'', width:1024, height:1024, modelName:'', clipName1:'', clipName2:'', vaeName:'', generation:{seed:0,steps:8,cfg:1,sampler:'euler',scheduler:'simple'}, loras:[], output:{format:'png',quality:95,pngCompression:4,embedWorkflow:true,subfolder:''}, includeRefiner:false,refiner:{mode:'polish',strength:0.55},includeUpscale:false,upscale:{target:'4k',tileSize:0,tileOverlap:128}});
export const manualTileSize=value=>Number.isInteger(value)&&value>=64&&value<=4096&&value%64===0;
export const imageFileTarget = (environmentId, job, file) => ({
  environmentId, promptId: job.promptId, fileIndex: Number.isInteger(file.index) ? file.index : job.files.indexOf(file)
});
export const imageOutputFiles=job=>(job?.files||[]).filter(file=>/\.(?:png|jpe?g|webp|avif)$/i.test(file.filename)&&file.type==='output'&&typeof file.url==='string'&&file.url.startsWith('/api/comfy/'));

function ownedImagePreview(job, environmentId, preview) {
  if (job?.progress?.status === 'disconnected' || !preview || preview.environmentId !== environmentId
    || preview.promptId !== job.promptId || typeof preview.revision !== 'string' || typeof preview.url !== 'string') return null;
  const expected = `/api/comfy/environments/${encodeURIComponent(environmentId)}/preview?${new URLSearchParams({ promptId: job.promptId, revision: preview.revision })}`;
  return preview.url === expected ? preview : null;
}
export function imageJobPreview(job, environmentId) {
  return job?.status === 'running' ? ownedImagePreview(job, environmentId, job.preview) : null;
}
export function imageJobBasePreview(job, environmentId) {
  if (!['running','complete'].includes(job?.status) || imageOutputFiles(job).length || job.basePreview?.kind !== 'base') return null;
  return ownedImagePreview(job, environmentId, job.basePreview);
}
export function restoreImageDraft(value) {
  const base = defaults();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return base;
  for (const key of ['recipeId','prompt','negativePrompt','modelName','clipName1','clipName2','vaeName']) if (typeof value[key] === 'string') base[key] = value[key].slice(0, key.includes('rompt') ? 262144 : 1024);
  for (const key of ['width','height']) if (Number.isInteger(value[key])) base[key] = value[key];
  for (const key of ['includeRefiner','includeUpscale']) if (typeof value[key] === 'boolean') base[key] = value[key];
  for (const group of ['generation','output','refiner','upscale']) if (value[group] && typeof value[group] === 'object') for (const key of Object.keys(base[group])) if (typeof value[group][key] === typeof base[group][key]) base[group][key] = value[group][key];
  if (Array.isArray(value.loras)) base.loras=value.loras.filter(row=>row&&typeof row.name==='string').slice(0,64).map(row=>({name:row.name,strengthModel:Number.isFinite(row.strengthModel)?row.strengthModel:1,strengthClip:Number.isFinite(row.strengthClip)?row.strengthClip:1}));
  // The text a model with its own prompt form was sent, and for which words and size: the same words give the same picture again.
  if(typeof value.modelPrompt?.of==='string'&&typeof value.modelPrompt.text==='string')base.modelPrompt={of:value.modelPrompt.of.slice(0,262200),text:value.modelPrompt.text.slice(0,262144)};
  const blend=blendOf({blend:value.blend,modelName:base.modelName});
  return blend?{...base,blend,...(value.fromCell===true?{fromCell:true}:{})}:base;
}
export const authoredCreation=value=>Boolean(value.draft?.prompt?.trim()||value.draft?.negativePrompt?.trim()||value.draft?.loras?.length||value.materials?.length||value.jobIds?.length||value.fix?.root);
export function hasLegacyImage(saved){
  const legacyDraft=restoreImageDraft(saved?.draft),baseDraft=defaults();
  return Boolean(legacyDraft.prompt.trim()||legacyDraft.negativePrompt.trim()||legacyDraft.modelName||legacyDraft.clipName1||legacyDraft.clipName2||legacyDraft.vaeName||legacyDraft.loras.length||legacyDraft.includeUpscale||legacyDraft.includeRefiner||legacyDraft.width!==baseDraft.width||legacyDraft.height!==baseDraft.height||['generation','output','refiner','upscale'].some(key=>JSON.stringify(legacyDraft[key])!==JSON.stringify(baseDraft[key]))||saved?.editor?.source||saved?.editor?.job||saved?.editor?.uncertain||saved?.editor?.replacementPrompt?.trim()||saved?.editor?.scenePrompt?.trim()||saved?.pendingImage||saved?.characterEdit||saved?.selectedId||saved?.jobIds?.length||saved?.imageUncertain);
}
export const modelKeys=['modelName','clipName1','clipName2','vaeName'];
export function chooseImageRecipe(draft,recipes,id){
    const previous=recipes?.find(item=>item.id===draft.recipeId),r=recipes?.find(item=>item.id===id);
    const normalized=name=>String(name).replaceAll('\\','/');
    const previousRequired=new Set((previous?.requiredLoras||[]).map(row=>normalized(row.name)));
    const nextRequired=new Set((r?.requiredLoras||[]).map(row=>normalized(row.name)));
    // Selecting a different recipe replaces only the recipe-bound accelerator.
    // User styles remain; reopening saved work never calls this conversion.
    if(previous?.id!==id)draft.loras=draft.loras.filter(row=>!previousRequired.has(normalized(row.name)));
    if(r?.requiredLoras?.length)draft.loras=[...r.requiredLoras.map(row=>({...row})),...draft.loras.filter(row=>!nextRequired.has(normalized(row.name)))];
    draft.recipeId=id;delete draft.blend;delete draft.fromCell;
    if(r){const d=r.defaults||{};draft.width=d.width||1024;draft.height=d.height||1024;Object.assign(draft.generation,d);delete draft.generation.width;delete draft.generation.height;for(const key of modelKeys)draft[key]=r.modelFields?.[key]?.selected||'';}
}


export const starterIdeas=[['ideaPortrait','A man in his thirties reading by a rainy cafe window at dusk, warm lamp light, cinematic photo'],['ideaPlace','A quiet seaside town street at golden hour, soft film grain, wide shot'],['ideaStill','A ceramic coffee cup on a worn wooden table, morning window light, minimal still life'],['ideaCharacter','Full-body character sheet of a young man in a rain jacket, front, side and back views, plain grey background']];
export function chooseImageShape(draft,recipe,value){
  const base=recipe?.defaults?.width||1024;
  const long=base===512?768:1536;
  [draft.width,draft.height]=value==='portrait'?[base,long]:value==='landscape'?[long,base]:[base,base];
}
export function imageModelFields(r,tr){
    if(r?.modelFields&&typeof r.modelFields==='object')return modelKeys.filter(key=>r.modelFields[key]).map(key=>({key,...r.modelFields[key]}));
    return r?.modelSelection?[{key:'modelName',kind:'checkpoint',label:tr('model'),choices:r.modelChoices||[],selected:''},{key:'vaeName',label:tr('vae'),choices:r.vaeChoices||[],selected:'',optional:true}]:[];
  }
export function imageModelStatus(draft,r,preserveModelSelection,tr){
  const fields=imageModelFields(r,tr);
  const unavailableModelSelection=fields.some(field=>draft[field.key]&&Array.isArray(field.choices)&&!field.choices.some(name=>String(name).replaceAll('\\','/')===draft[field.key].replaceAll('\\','/')));
  const incompleteSavedModels=preserveModelSelection&&fields.some(field=>!field.optional&&field.type!=='embedded'&&!draft[field.key]);
  return {unavailableModelSelection,incompleteSavedModels,
    missing:unavailableModelSelection||incompleteSavedModels||r?.setupRequired===true&&fields.some(field=>!draft[field.key])};
}
