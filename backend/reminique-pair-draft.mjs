import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { resolveHubModelPaths } from './comfy-model-hub-paths.mjs';
import { fileSignature as revision } from './file-paths.mjs';
import { newComposerEnvironment } from '../shared/composer-execution-environment.js';

const recipes = new Map(Object.entries({
  checkpoints: {SD15:'sd15-checkpoint',XL:'sdxl-checkpoint',IL:'sdxl-checkpoint',PONY:'sdxl-checkpoint',NAI:'sdxl-checkpoint'},
  diffusion: {F1D:'flux1-dev',F3K:'flux3-image-klein',KR2:'krea2-turbo',QWEN:'qwen-image',QWEN21:'qwen-image-2.1',
    ANI:'anima-base-v1',ZIB:'z-image-base',ZIT:'z-image-turbo',MOSS:'moss-image-sft'},
}));
const usable = model=>model?.availability==='available' && model.refreshState==='current' && model.domain==='visual'
  && typeof model.fileRevision==='string' && !!model.fileRevision;
const normalize = value=>value.replaceAll('\\','/');
const key = value=>process.platform==='win32' ? normalize(value).toLowerCase() : normalize(value);
const safe = value=>typeof value==='string' && value.length>0 && value.length<=1024 && !/[:\x00-\x1f\x7f]/.test(value)
  && !normalize(value).split('/').some(part=>!part || part==='.' || part==='..');
const unavailable = status=>({status});

// Only the digest goes to the UI. Resolve the recommendation again on click,
// including its source revision, current permission scope and both live files.
export const pairRecipeId=base=>recipes.get(base.group)?.[base.family];

function uniqueChoice(choices,name) {
  if (!safe(name) || !Array.isArray(choices)) return;
  const matches=choices.filter(item=>safe(item) && key(item)===key(name));
  return matches.length===1 ? matches[0] : undefined;
}

// Resolve only relative names exposed by the live image loader. A same-named
// file in another configured root makes the mapping ambiguous.
async function baseChoice(base,folders,choices) {
  if (!Array.isArray(folders) || !folders.length) return;
  const names=new Set();
  for (const folder of folders) {
    const name=uniqueChoice(choices,path.relative(folder.path,base.path));
    if (name) names.add(name);
  }
  if (names.size!==1) return;
  const [name]=names;
  let found=false;
  for (const folder of folders) {
    const candidate=path.resolve(folder.path,...normalize(name).split('/'));
    const info=await lstat(candidate).catch(error=>{ if (error.code!=='ENOENT') throw error; });
    if (!info) continue;
    if (!info.isFile() || key(candidate)!==key(path.resolve(base.path)) || key(await realpath(candidate))!==key(candidate)) return;
    found=true;
  }
  return found ? name : undefined;
}

async function unchanged(library,selected) {
  const {model,signature}=library.getFileActionModel(selected.id);
  if (!usable(model) || model.fileRevision!==selected.fileRevision || model.family!==selected.family ||
      model.group!==selected.group || model.path!==selected.path || !path.isAbsolute(model.path)) return false;
  const info=await lstat(model.path,{bigint:true});
  return info.isFile() && revision(info)===signature && key(await realpath(model.path))===key(path.resolve(model.path));
}

function settingsFor(recipe,modelName) {
  const fields=recipe.modelFields, d=recipe.defaults;
  if (!d || !Number.isInteger(d.width) || !Number.isInteger(d.height) || !Number.isInteger(d.steps) ||
      !Number.isFinite(d.cfg) || !d.sampler || !d.scheduler) return;
  const settings={recipeId:recipe.id,modelName,width:d.width,height:d.height,
    generation:{steps:d.steps,cfg:d.cfg,sampler:d.sampler,scheduler:d.scheduler,seed:0},loras:[]};
  for (const field of ['clipName1','clipName2','vaeName']) {
    const spec=fields[field];
    if (!spec || spec.type==='embedded') continue;
    const name=uniqueChoice(spec.choices,spec.selected);
    if (!name && !spec.optional) return;
    if (name) settings[field]=name;
  }
  for (const row of recipe.requiredLoras||[]) {
    if (!safe(row.name) || !Number.isFinite(row.strengthModel) || !Number.isFinite(row.strengthClip)) return;
    settings.loras.push({name:row.name,strengthModel:row.strengthModel,strengthClip:row.strengthClip});
  }
  return settings;
}

// No workflow preparation, submission, file transfer or environment startup.
export async function preparePairDraft({comfy,library},pair,signal,resolvePaths=resolveHubModelPaths) {
  const {base,recipeId,used}=pair;
  const stack=used.loras.map(row=>row.model);
  async function filesCurrent() {
    for (const model of [base,...stack]) {
      signal?.throwIfAborted();
      if (!await unchanged(library,model)) return false;
    }
    return true;
  }
  let issue='environment';
  try {
    const environments=async()=>{
      const {data}=await comfy.handle({method:'GET',path:'/api/comfy/environments',query:new URLSearchParams()});
      const current=newComposerEnvironment(data.items);
      return data.items.some(row=>row.id===current.environmentId && row.runtimeState==='ready') ? current : null;
    };
    const environment=await environments();
    if (!environment) return unavailable(issue);
    const {environmentId:id}=environment;
    const context=await comfy.getModelHubEnvironment(id);
    if (context.environment.id!==id) return unavailable(issue);
    signal?.throwIfAborted();
    issue='paths';
    const {folders}=await resolvePaths(context,{signal});
    issue='changed';
    if (!await filesCurrent()) return unavailable(issue);
    issue='catalog';
    const catalog=await comfy.images.catalog(id);
    signal?.throwIfAborted();
    const recipe=catalog.recipes.find(row=>row.id===recipeId && row.available);
    if (!recipe) return unavailable(issue);
    issue='base';
    const role=base.group==='checkpoints'?'checkpoints':'diffusion_models';
    const modelName=await baseChoice(base,folders[role],recipe.modelFields?.modelName?.choices);
    if (!modelName) return unavailable(issue);
    issue='lora';
    const names=[];
    for (const model of stack) {
      const mapped=await comfy.execution.prepareLoraTransfer(id,{modelId:model.id,fileRevision:model.fileRevision});
      signal?.throwIfAborted();
      if (!mapped?.verified || mapped.modelId!==model.id || mapped.fileRevision!==model.fileRevision || mapped.environmentId!==id) return unavailable(issue);
      const name=uniqueChoice(catalog.options.loras,mapped.lora?.name);
      if (!name || names.some(previous=>key(previous)===key(name))) return unavailable(issue);
      names.push(name);
    }
    const settings=settingsFor(recipe,modelName);
    if (!settings) return unavailable('components');
    // What an earlier picture recorded, as far as this engine can take it.
    const {steps,cfg,sampler,scheduler}=used.generation,g=settings.generation;
    if (Number.isInteger(steps) && steps>0 && steps<=200) g.steps=steps;
    if (Number.isFinite(cfg) && cfg>=0 && cfg<=30) g.cfg=cfg;
    if (catalog.options.samplers?.includes(sampler)) g.sampler=sampler;
    if (catalog.options.schedulers?.includes(scheduler)) g.scheduler=scheduler;
    for (const [i,row] of used.loras.entries()) {
      const strengths={strengthModel:row.strengthModel,strengthClip:row.strengthClip};
      const placed=settings.loras.find(item=>key(item.name)===key(names[i]));
      if (!placed) settings.loras.push({name:names[i],...strengths});
      else if (!recipe.requiredLoras?.some(item=>key(item.name)===key(names[i]))) Object.assign(placed,strengths);
    }
    issue='changed';
    if (JSON.stringify(environment)!==JSON.stringify(await environments()) || !await filesCurrent()) return unavailable(issue);
    signal?.throwIfAborted();
    return {status:'ready',environment,settings};
  } catch {
    signal?.throwIfAborted();
    return unavailable(issue);
  }
}
