export const COMPONENT_KINDS = Object.freeze([
  ['vae', 'VAE'], ['text-encoder', 'Text Encoder'], ['clip-vision', 'CLIP Vision'],
  ['controlnet', 'ControlNet'], ['model-patch', 'Model Patch'], ['upscaler', 'Upscaler'], ['embedding', 'Embedding'], ['adapter', 'Adapter'],
]);
export const COMPONENT_ROLES = Object.freeze({vae:'vae',vae_approx:'vae',text_encoders:'text-encoder',clip:'text-encoder',clip_vision:'clip-vision',controlnet:'controlnet',model_patches:'model-patch',upscale_models:'upscaler',latent_upscale_models:'upscaler',embeddings:'embedding',ipadapter:'adapter',ip_adapter:'adapter',adapters:'adapter',t2i_adapter:'adapter'});
const names = {'vae':'vae','text encoder':'text-encoder','text_encoder':'text-encoder','text-encoder':'text-encoder','clip vision':'clip-vision','clip_vision':'clip-vision','controlnet':'controlnet','model patch':'model-patch','model_patch':'model-patch','model-patch':'model-patch','model_patches':'model-patch','upscaler':'upscaler','embedding':'embedding','textualinversion':'embedding','textual inversion':'embedding','adapter':'adapter','ipadapter':'adapter'};

// Directory roles and inspected model types establish classification. A filename
// alone never turns a main generation model into an auxiliary component.
export function classifyComponent({kind='',group='',path:filename=''}={}) {
  if (['checkpoints','diffusion','loras'].includes(group)) return '';
  const segments=String(filename).replaceAll('\\','/').split('/').slice(0,-1);
  const role=segments.reverse().map(segment=>COMPONENT_ROLES[segment.toLowerCase()]).find(Boolean);
  // A native model patch can provide ControlNet behavior without using the
  // ControlNet loader. Its configured folder keeps that distinction explicit.
  if(role==='model-patch')return role;
  const typed=names[String(kind).toLowerCase()];
  if(typed)return typed;
  return role||'';
}

// A component's recorded base names the model line it was made for. These are
// the model families in the library that load with it; an unknown or
// unlisted base pairs with nothing rather than with a guess.
const PAIRED_FAMILIES = [
  [/^flux1/, ['F1D', 'F1K', 'F1S']], [/^flux2/, ['F2D', 'F2K']], [/^flux3/, ['F3K']],
  [/^(sdxl|stablediffusionxl)/, ['XL', 'IL', 'PONY', 'NAI']], [/^(sd15|stablediffusion15)/, ['SD15']],
  [/^qwenimage21/, ['QWEN21']], [/^qwenimage/, ['QWEN']], [/^wan(video)?/, ['WAN']], [/^ltx/, ['LTX']],
  [/^minimaxh3/, ['H3']], [/^ernie/, ['ERN']], [/^zimage/, ['ZIB', 'ZIT']], [/^chroma/, ['CHR']],
  [/^anima/, ['ANI']], [/^krea2/, ['KR2']], [/^moss/, ['MOSS']], [/^ideogram4/, ['ID4']],
];
export function pairedModelFamilies(base = '') {
  const key = String(base || '').toLowerCase().replace(/[\s._/-]+/g, '');
  if (!key || key === 'unknown') return [];
  return PAIRED_FAMILIES.find(([pattern]) => pattern.test(key))?.[1] || [];
}
