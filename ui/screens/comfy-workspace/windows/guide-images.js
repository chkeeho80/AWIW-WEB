// Actual ComfyUI captures. Missing files fall back to the source-derived diagram.
// Internal finalizers have no public node panel to document with a screenshot.
export const NODE_GUIDE_IMAGES = Object.freeze(Object.fromEntries([
  'GenerationArchive', 'ModelStudio', 'ImagePreview', 'ResolutionStudio', 'SamplerStudio', 'SeedMemory',
  'EmptyLatentStudio', 'LoRAStudio', 'PromptEncoder', 'VAEDecodeStudio', 'UpscaleStudio',
].map(id => [id, `/public/assets/node-guide/${id}.webp`])));
