const loaders = new Set(['CheckpointLoaderSimple', 'UNETLoader', 'CLIPLoader', 'DualCLIPLoader', 'VAELoader']);
const samplers = new Set(['KSampler', 'KSamplerAdvanced', 'SamplerCustom', 'SamplerCustomAdvanced']);
const decoders = new Set(['VAEDecodeAudio', 'VAEDecodeAudioTiled']);
const savers = new Set(['SaveAudio', 'SaveAudioAdvanced', 'SaveAudioMP3', 'SaveAudioWAV']);
const encoders = new Set(['AWIWACEStep15RepaintTextEncode', 'VAEEncodeAudio']);
const knownTypes = new Set([...loaders, ...samplers, ...decoders, ...savers, ...encoders, 'YuE2GenerateABC', 'YuE2GenerateMusic', 'AceMusicFlashGenerateABC', 'TextEncodeAceMusicFlash']);
const labels = new Map([
  ['YuE2 checkpoint', 'CheckpointLoaderSimple'], ['Load Checkpoint', 'CheckpointLoaderSimple'],
  ['YuE2 Generate ABC', 'YuE2GenerateABC'], ['Plan melody and chords', 'YuE2GenerateABC'],
  ['YuE2 Generate Music', 'YuE2GenerateMusic'], ['Generate music tokens', 'YuE2GenerateMusic'],
  ['ACE-Step 1.5 Turbo checkpoint', 'CheckpointLoaderSimple'],
  ['ACE Music V1 Flash checkpoint', 'CheckpointLoaderSimple'],
  ['ACE Music Flash Generate ABC', 'AceMusicFlashGenerateABC'], ['ACE Music Flash Generate Music', 'TextEncodeAceMusicFlash'],
  ['Synthesize audio', 'KSampler'], ['VAE Decode Audio', 'VAEDecodeAudio'],
  ['VAE Decode Audio (Tiled)', 'VAEDecodeAudioTiled'], ['Decode audio in tiles', 'VAEDecodeAudioTiled'],
  ['Save Audio (Advanced)', 'SaveAudioAdvanced'], ['Save FLAC audio', 'SaveAudio'],
  ['Save MP3 audio', 'SaveAudioMP3'], ['Save WAV audio', 'SaveAudioWAV'],
]);

// Report only the currently observed node. Cached node counts, total elapsed
// time, and a sampler entering execution do not establish sampling progress.
export function musicJobStage(job = {}) {
  if (['queued', 'complete', 'failed', 'canceled'].includes(job.status)) return { id: job.status, nodeId: null, nodeType: null };
  if (job.progress?.status === 'disconnected') return { id: 'running', nodeId: null, nodeType: null };
  const node = job.progress?.node, nodeId = node?.id == null ? null : String(node.id);
  const type = nodeId && job.prompt?.[nodeId]?.class_type;
  const nodeType = typeof type === 'string' ? type
    : nodeId && typeof node?.label === 'string' ? knownTypes.has(node.label) ? node.label : labels.get(node.label) ?? null : null;
  let id = nodeId ? 'running' : 'preparing';
  if (loaders.has(nodeType)) id = 'loading';
  else if (nodeType === 'YuE2GenerateABC' || nodeType === 'AceMusicFlashGenerateABC') id = 'planning';
  else if (nodeType === 'YuE2GenerateMusic' || nodeType === 'TextEncodeAceMusicFlash') id = 'music-tokens';
  else if (encoders.has(nodeType) || nodeType === 'AWIWACEStep15EditBridge') id = 'encoding';
  else if (samplers.has(nodeType)) id = Number.isFinite(node.value) && node.value > 0 && Number.isFinite(node.max) && node.max > 0 ? 'sampling' : 'preparing-sampling';
  else if (decoders.has(nodeType) || nodeType === 'AWIWACEStep15SpliceAudio') id = 'decoding';
  else if (savers.has(nodeType)) id = 'saving';
  return { id, nodeId, nodeType };
}
