import { classifyModelFamily, FAMILY_ORDER } from './model-families.js';

const loraTypes = new Set(['lora', 'locon', 'lycoris', 'dora']);
const modelFileTypes = new Set(['model', 'prunedmodel', 'diffusionmodel', 'unet', 'checkpoint', ...loraTypes]);

export const DOWNLOAD_GROUPS = Object.freeze([
  Object.freeze({id:'checkpoints',folder:'Checkpoints',label:'Checkpoints'}),
  Object.freeze({id:'diffusion',folder:'Diffusion',label:'Diffusion'}),
  Object.freeze({id:'loras',folder:'LoRA',label:'LoRAs'}),
  Object.freeze({id:'other',folder:'Other',label:'Other'}),
]);

// Loader roots are separate from semantic model families. Voice and ASR keep
// their catalog-owned package directories beneath these roots.
export const HUB_DOWNLOAD_ROLES = Object.freeze([
  ['checkpoints', 'Checkpoints', '체크포인트'],
  ['diffusion_models', 'Diffusion models', '확산 모델'],
  ['loras', 'LoRAs', 'LoRA'],
  ['text_encoders', 'Text encoders', '텍스트 인코더'],
  ['vae', 'VAEs', 'VAE'],
  ['vae_approx', 'Approximate VAEs', '미리보기 VAE'],
  ['clip_vision', 'CLIP Vision', 'CLIP Vision'],
  ['controlnet', 'ControlNet', 'ControlNet'],
  ['model_patches', 'Model patches', '모델 패치'],
  ['upscale_models', 'Upscalers', '업스케일러'],
  ['latent_upscale_models', 'Latent upscalers', '잠재 공간 업스케일러'],
  ['embeddings', 'Embeddings', '임베딩'],
  ['ipadapter', 'IP-Adapters', 'IP-Adapter'],
  ['tts', 'Voice models', '음성 생성 모델'],
  ['asr', 'Speech recognition models', '음성 인식 모델'],
].map(([id, label, ko]) => Object.freeze({ id, folder: id, label, ko })));

// Use the library's family vocabulary, with provider metadata as the evidence.
// No user folder names or filenames participate in routing a new download.
export function downloadCategory(version = {}, file = {}) {
  const normalize = value => String(value || '').toLowerCase().replace(/[\s_-]+/g,'');
  const type = normalize(version.type), fileType = normalize(file.type);
  const unknown = {group:'other',family:'OTHER'};
  if (fileType && !modelFileTypes.has(fileType)) return unknown;
  let group;
  if (['diffusionmodel','unet'].includes(fileType)) group = 'diffusion';
  else if (loraTypes.has(fileType) || loraTypes.has(type)) group = 'loras';
  else if (['checkpoint','diffusionmodel','diffusion','unet'].includes(type)) {
    const {family} = classifyModelFamily({group:'loras',path:'download',base:version.baseModel});
    group = ['diffusionmodel','diffusion','unet'].includes(type) || FAMILY_ORDER.diffusion.includes(family) && family !== 'OTHER' ? 'diffusion' : 'checkpoints';
  } else return unknown;
  const {family} = classifyModelFamily({group,path:'download',base:version.baseModel});
  // Family evidence cannot erase a known loader type. Unknown LoRA families
  // still use the LoRA root and its saved type override, never the Other root.
  return {group,family};
}
