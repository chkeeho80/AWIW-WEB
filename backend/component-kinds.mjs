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
