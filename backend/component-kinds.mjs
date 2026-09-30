export const COMPONENT_KINDS = Object.freeze([
  ['vae', 'VAE'], ['text-encoder', 'Text Encoder'], ['clip-vision', 'CLIP Vision'],
  ['controlnet', 'ControlNet'], ['upscaler', 'Upscaler'], ['embedding', 'Embedding'], ['adapter', 'Adapter'],
]);
export const COMPONENT_ROLES = Object.freeze({vae:'vae',text_encoders:'text-encoder',clip:'text-encoder',clip_vision:'clip-vision',controlnet:'controlnet',upscale_models:'upscaler',latent_upscale_models:'upscaler',embeddings:'embedding',ipadapter:'adapter',ip_adapter:'adapter',adapters:'adapter',t2i_adapter:'adapter'});
const names = {'vae':'vae','text encoder':'text-encoder','text_encoder':'text-encoder','text-encoder':'text-encoder','clip vision':'clip-vision','clip_vision':'clip-vision','controlnet':'controlnet','upscaler':'upscaler','embedding':'embedding','textualinversion':'embedding','textual inversion':'embedding','adapter':'adapter','ipadapter':'adapter'};

// Directory roles and inspected model types establish classification. A filename
// alone never turns a main generation model into an auxiliary component.
export function classifyComponent({kind='',group='',path:filename=''}={}) {
  if (['checkpoints','diffusion','loras'].includes(group)) return '';
  const typed=names[String(kind).toLowerCase()];
  if(typed)return typed;
  const segments=String(filename).replaceAll('\\','/').split('/').slice(0,-1);
  for(const segment of segments.reverse())if(COMPONENT_ROLES[segment.toLowerCase()])return COMPONENT_ROLES[segment.toLowerCase()];
  return '';
}
