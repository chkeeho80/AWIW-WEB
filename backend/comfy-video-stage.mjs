const loaders = new Set(['UNETLoader', 'CheckpointLoaderSimple', 'CLIPLoader', 'DualCLIPLoader', 'VAELoader', 'LoraLoader', 'LoraLoaderModelOnly']);
const samplers = new Set(['KSampler', 'KSamplerAdvanced', 'SamplerCustom', 'SamplerCustomAdvanced', 'H3RelayGenerateShot']);
const decoders = new Set(['VAEDecode', 'VAEDecodeTiled', 'LTXVAudioVAEDecode', 'VAEDecodeAudio']);

// Classify the currently observed node, not elapsed time or guessed load speed.
// Weights can transfer to the GPU inside a sampler before it reports a step.
export function videoJobStage(job = {}) {
  if (['queued', 'complete', 'failed', 'canceled'].includes(job.status)) return { id: job.status, nodeId: null, nodeType: null };
  const node = job.progress?.node, nodeId = node?.id == null ? null : String(node.id);
  const type = nodeId && job.prompt?.[nodeId]?.class_type;
  const nodeType = typeof type === 'string' ? type : null;
  if (job.progress?.status === 'disconnected') return { id: 'running', nodeId: null, nodeType: null };
  let id = nodeId ? 'running' : 'preparing';
  if (loaders.has(nodeType)) id = 'loading';
  else if (['CLIPTextEncode', 'MiniMaxH3ImageToVideo', 'MiniMaxH3ReferenceToVideo', 'MiniMaxH3AddGuide', 'H3RelayInternalChainContext', 'AWIWH3RelayAcceptedVideoContext'].includes(nodeType)) id = 'encoding';
  else if (samplers.has(nodeType)) id = Number.isFinite(node.value) && node.value > 0 && Number.isFinite(node.max) && node.max > 0 ? 'sampling' : 'preparing-sampling';
  else if (decoders.has(nodeType)) id = 'decoding';
  else if (nodeType === 'SaveVideo' || nodeType === 'CreateVideo') id = 'saving';
  return { id, nodeId, nodeType };
}
