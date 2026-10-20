// These structural facts come from a validated safetensors header, rather than
// its basename or free-form metadata. Keep evidence small enough for browsing
// DTOs and require the complete architecture signature before assigning use.
const lotusWeights = Object.freeze({
  'class_embedding.linear_1.weight': [1280, 4],
  'class_embedding.linear_2.weight': [1280, 1280],
  'conv_out.weight': [4, 320, 3, 3],
  'down_blocks.0.attentions.0.transformer_blocks.0.attn2.to_k.weight': [320, 1024],
  'mid_block.attentions.0.transformer_blocks.0.attn2.to_k.weight': [1280, 1024],
  'time_embedding.linear_1.weight': [1280, 320],
  'time_embedding.linear_2.weight': [1280, 1280],
});
const shapeMatches = (actual, expected) => Array.isArray(actual) && actual.length === expected.length && actual.every((value, index) => Number.isSafeInteger(value) && value === expected[index]);
const exactEvidence = (entries, expected) => {
  if (!Array.isArray(entries) || entries.length !== Object.keys(expected).length || entries.some(entry => !entry || typeof entry.key !== 'string')) return null;
  const byKey = new Map(entries.map(entry => [entry.key, entry]));
  return byKey.size === entries.length && Object.entries(expected).every(([key, shape]) => shapeMatches(byKey.get(key)?.shape, shape))
    ? Object.entries(expected).map(([key]) => ({ key, shape: [...byKey.get(key).shape] })) : null;
};
const lotusEvidence = entries => {
  if (!Array.isArray(entries) || entries.length !== 8 || entries.some(entry => !entry || typeof entry.key !== 'string')) return null;
  const byKey = new Map(entries.map(entry => [entry.key, entry]));
  if (byKey.size !== 8 || !Object.entries(lotusWeights).every(([key, shape]) => shapeMatches(byKey.get(key)?.shape, shape))) return null;
  const input = byKey.get('conv_in.weight')?.shape;
  if (!shapeMatches(input, [320, 4, 3, 3]) && !shapeMatches(input, [320, 8, 3, 3])) return null;
  return ['conv_in.weight', ...Object.keys(lotusWeights)].map(key => ({ key, shape: [...byKey.get(key).shape] }));
};
const upsamplerWeights = Object.freeze({
  'initial_conv.weight': [1024, 128, 3, 3, 3],
  'final_conv.weight': [128, 1024, 3, 3, 3],
  'res_blocks.0.conv1.weight': [1024, 1024, 3, 3, 3],
  'upsampler.0.weight': [4096, 1024, 3, 3],
});
const upsamplerConfig = value => {
  const expected = { _class_name: 'LatentUpsampler', in_channels: 128, mid_channels: 1024, num_blocks_per_stage: 4, dims: 3, spatial_upsample: true, temporal_upsample: false };
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.entries(expected).every(([key, item]) => value[key] === item)) return null;
  if (value.spatial_scale !== undefined && value.spatial_scale !== 2 || value.rational_resampler !== undefined && value.rational_resampler !== false) return null;
  return { ...expected, ...(value.spatial_scale !== undefined ? { spatial_scale: 2 } : {}), ...(value.rational_resampler !== undefined ? { rational_resampler: false } : {}) };
};
const samWeights = prefix => ({
  'detector.geometry_encoder.boxes_direct_project.weight': [256, 4],
  'detector.geometry_encoder.points_direct_project.weight': [256, 2],
  'detector.segmentation_head.instance_seg_head.weight': [256, 256, 1, 1],
  'detector.segmentation_head.semantic_seg_head.weight': [1, 256, 1, 1],
  [`${prefix}.conv_s0.weight`]: [32, 256, 1, 1],
  [`${prefix}.conv_s1.weight`]: [64, 256, 1, 1],
});
const samEvidence = entries => exactEvidence(entries, samWeights('tracker.model.sam_mask_decoder')) || exactEvidence(entries, samWeights('tracker.sam_mask_decoder'));
const tensors = (header, keys) => keys.map(key => ({ key, shape: header[key]?.shape }));

export function inspectModelStructure(header) {
  if (!header || typeof header !== 'object' || Array.isArray(header)) return null;
  const evidence = lotusEvidence(tensors(header, ['conv_in.weight', ...Object.keys(lotusWeights)]));
  // This signature identifies task-conditioned image processing. It cannot
  // prove depth versus normal prediction, a precise release, or loader support.
  if (evidence) return { version: 1, source: 'tensor', architecture: 'lotus-task-unet', purposes: ['image'], role: 'image-processing', evidence };
  let configuration;
  const serialized = header.__metadata__?.config;
  if (typeof serialized === 'string' && serialized.length < 4096) {
    try { configuration = upsamplerConfig(JSON.parse(serialized)); } catch { /* A malformed declaration proves nothing. */ }
  }
  const upscaleEvidence = exactEvidence(tensors(header, Object.keys(upsamplerWeights)), upsamplerWeights);
  if (configuration && upscaleEvidence) return { version: 1, source: 'metadata+tensor', architecture: 'video-latent-upsampler', purposes: ['video'], role: 'upscale', configuration, evidence: upscaleEvidence };
  for (const prefix of ['tracker.model.sam_mask_decoder', 'tracker.sam_mask_decoder']) {
    const selectionEvidence = samEvidence(tensors(header, Object.keys(samWeights(prefix))));
    if (selectionEvidence) return { version: 1, source: 'tensor', architecture: 'sam3-detector-tracker', purposes: ['image'], role: 'selection', evidence: selectionEvidence };
  }
  return null;
}

export function validModelStructure(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1 || !Array.isArray(value.purposes) || value.purposes.length !== 1) return null;
  if (value.source === 'tensor' && value.architecture === 'lotus-task-unet' && value.role === 'image-processing' && value.purposes[0] === 'image') {
    const evidence = lotusEvidence(value.evidence);
    if (evidence) return { version: 1, source: 'tensor', architecture: 'lotus-task-unet', purposes: ['image'], role: 'image-processing', evidence };
  }
  if (value.source === 'metadata+tensor' && value.architecture === 'video-latent-upsampler' && value.role === 'upscale' && value.purposes[0] === 'video') {
    const evidence = exactEvidence(value.evidence, upsamplerWeights), configuration = upsamplerConfig(value.configuration);
    if (evidence && configuration) return { version: 1, source: 'metadata+tensor', architecture: 'video-latent-upsampler', purposes: ['video'], role: 'upscale', configuration, evidence };
  }
  if (value.source === 'tensor' && value.architecture === 'sam3-detector-tracker' && value.role === 'selection' && value.purposes[0] === 'image') {
    const evidence = samEvidence(value.evidence);
    if (evidence) return { version: 1, source: 'tensor', architecture: 'sam3-detector-tracker', purposes: ['image'], role: 'selection', evidence };
  }
  return null;
}
