const prefix = 'Anythingwhatiwant_';
const loaders = new Set([`${prefix}ModelStudio`, `${prefix}LoRAStudio`, 'CheckpointLoaderSimple', 'UNETLoader',
  'CLIPLoader', 'DualCLIPLoader', 'VAELoader', 'LoraLoader', 'LoraLoaderModelOnly']);
const encoders = new Set([`${prefix}PromptEncoder`, 'CLIPTextEncode']);
const samplers = new Set([`${prefix}SamplerStudio`, 'KSampler', 'KSamplerAdvanced', 'SamplerCustom', 'SamplerCustomAdvanced']);
const decoders = new Set([`${prefix}VAEDecodeStudio`, 'VAEDecode', 'VAEDecodeTiled']);
const refiners = new Set([`${prefix}ImageRefiner`, `${prefix}ImageRefinerFinalize`]);
const savers = new Set([`${prefix}GenerationArchive`, 'SaveImage']);
const expandable = new Set([`${prefix}UpscaleStudio`, `${prefix}ImageRefiner`]);

function observedNode(job, nodeId) {
  const exact = job.prompt?.[nodeId];
  if (exact) return { nodeId, nodeType: typeof exact.class_type === 'string' ? exact.class_type : null };
  // Native GraphBuilder IDs are <parent>.<call>.<graph>.<child>. Modern
  // execution events already resolve display/parent IDs in the tracker; this
  // covers measured child progress when that event omits display metadata.
  for (const [parentId, entry] of Object.entries(job.prompt ?? {})) {
    if (!expandable.has(entry?.class_type) || !nodeId.startsWith(parentId + '.')) continue;
    if (/^\d+\.\d+\..+$/.test(nodeId.slice(parentId.length + 1))) return { nodeId: parentId, nodeType: entry.class_type };
  }
  return { nodeId, nodeType: null };
}

// The compiled workflow owns node identity. Step counts, cached node totals
// and elapsed time never establish that the base image or upscale has started.
export function imageJobStage(job = {}) {
  if (['queued', 'complete', 'failed', 'canceled'].includes(job.status)) return { id: job.status, nodeId: null, nodeType: null };
  if (job.progress?.status === 'disconnected') return { id: 'running', nodeId: null, nodeType: null };
  const node = job.progress?.node;
  const currentId = node?.id == null ? null : String(node.id);
  if (!currentId) return { id: 'preparing', nodeId: null, nodeType: null };
  const { nodeId, nodeType } = observedNode(job, currentId);
  let id = 'running';
  if (loaders.has(nodeType)) id = 'loading';
  else if (encoders.has(nodeType)) id = 'encoding';
  else if (samplers.has(nodeType)) id = Number.isFinite(node.value) && node.value > 0 && Number.isFinite(node.max) && node.max > 0 ? 'sampling' : 'preparing-sampling';
  else if (decoders.has(nodeType)) id = 'decoding';
  else if (refiners.has(nodeType)) id = 'polishing';
  else if (nodeType === `${prefix}UpscaleStudio`) id = 'upscaling';
  else if (savers.has(nodeType)) id = 'saving';
  return { id, nodeId, nodeType };
}
