// Actual ComfyUI captures. Missing files fall back to the source-derived diagram.
// Internal finalizers have no public node panel to document with a screenshot.
export const NODE_GUIDE_IMAGES = Object.freeze(Object.fromEntries([
  'GenerationArchive', 'ModelStudio', 'NumberSlider', 'PromptCardLibrary',
  'PromptCleanup', 'PromptGenerator', 'PromptCombiner', 'ImagePreview',
  'ResolutionStudio', 'SamplerStudio', 'ImageRefiner', 'SeedMemory',
  'SystemPromptLibrary', 'EmptyLatentStudio', 'LoRAStudio', 'PromptEncoder',
  'AnyValueToText', 'MultilineText', 'VAEDecodeStudio', 'UpscaleStudio', 'NodePocket',
].map(id => [id, `/public/assets/node-guide/${id}.webp`])));
