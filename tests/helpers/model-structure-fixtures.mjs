export const lotusHeader = (channels = 4) => ({
  'class_embedding.linear_1.weight': { shape: [1280, 4] },
  'class_embedding.linear_2.weight': { shape: [1280, 1280] },
  'conv_in.weight': { shape: [320, channels, 3, 3] },
  'conv_out.weight': { shape: [4, 320, 3, 3] },
  'down_blocks.0.attentions.0.transformer_blocks.0.attn2.to_k.weight': { shape: [320, 1024] },
  'mid_block.attentions.0.transformer_blocks.0.attn2.to_k.weight': { shape: [1280, 1024] },
  'time_embedding.linear_1.weight': { shape: [1280, 320] },
  'time_embedding.linear_2.weight': { shape: [1280, 1280] },
});
export const upsamplerHeader = () => ({
  __metadata__: { config: JSON.stringify({ _class_name: 'LatentUpsampler', in_channels: 128, mid_channels: 1024, num_blocks_per_stage: 4, dims: 3, spatial_upsample: true, temporal_upsample: false }) },
  'initial_conv.weight': { shape: [1024, 128, 3, 3, 3] },
  'final_conv.weight': { shape: [128, 1024, 3, 3, 3] },
  'res_blocks.0.conv1.weight': { shape: [1024, 1024, 3, 3, 3] },
  'upsampler.0.weight': { shape: [4096, 1024, 3, 3] },
});
export const samHeader = (prefix = 'tracker.model.sam_mask_decoder') => ({
  'detector.geometry_encoder.boxes_direct_project.weight': { shape: [256, 4] },
  'detector.geometry_encoder.points_direct_project.weight': { shape: [256, 2] },
  'detector.segmentation_head.instance_seg_head.weight': { shape: [256, 256, 1, 1] },
  'detector.segmentation_head.semantic_seg_head.weight': { shape: [1, 256, 1, 1] },
  [`${prefix}.conv_s0.weight`]: { shape: [32, 256, 1, 1] },
  [`${prefix}.conv_s1.weight`]: { shape: [64, 256, 1, 1] },
});
