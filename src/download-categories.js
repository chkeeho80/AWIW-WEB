import { classifyModelFamily, FAMILY_ORDER } from './model-families.js';

export const DOWNLOAD_GROUPS = Object.freeze([
  Object.freeze({id:'checkpoints',folder:'Checkpoints',label:'Checkpoints'}),
  Object.freeze({id:'diffusion',folder:'Diffusion',label:'Diffusion'}),
  Object.freeze({id:'loras',folder:'LoRA',label:'LoRAs'}),
  Object.freeze({id:'other',folder:'Other',label:'Other'}),
]);

// Use the library's family vocabulary, with provider metadata as the evidence.
// No user folder names or filenames participate in routing a new download.
export function downloadCategory(version = {}, file = {}) {
  const normalize = value => String(value || '').toLowerCase().replace(/[\s_-]+/g,'');
  const type = normalize(version.type), fileType = normalize(file.type);
  const unknown = {group:'other',family:'OTHER'};
  if (fileType && !['model','prunedmodel','diffusionmodel','lora','locon','dora','checkpoint'].includes(fileType)) return unknown;
  let group;
  if (fileType === 'diffusionmodel') group = 'diffusion';
  else if (['lora','locon','dora'].includes(fileType) || ['lora','locon','dora'].includes(type)) group = 'loras';
  else if (['checkpoint','diffusionmodel','diffusion'].includes(type)) {
    const {family} = classifyModelFamily({group:'loras',path:'download',base:version.baseModel});
    group = fileType === 'diffusionmodel' || ['diffusionmodel','diffusion'].includes(type) || FAMILY_ORDER.diffusion.includes(family) && family !== 'OTHER' ? 'diffusion' : 'checkpoints';
  } else return unknown;
  const {family} = classifyModelFamily({group,path:'download',base:version.baseModel});
  return family === 'OTHER' ? unknown : {group,family};
}
