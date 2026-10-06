export function videoPromptFixtureSchemas() {
  return {
    PrimitiveStringMultiline: { python_module: 'comfy_extras.nodes_primitive', input: { required: { value: ['STRING', { default: '', multiline: true }] } }, output: ['STRING'] },
    CLIPLoader: { python_module: 'nodes', input: { required: {
      clip_name: [['gemma_3_12B_it_fp8_scaled.safetensors', 'gemma_3_12B_it.safetensors', 'gemma4_e4b_it_fp8_scaled.safetensors', 'qwen3_8b.safetensors']],
      type: [['stable_diffusion', 'ltxv']],
    }, optional: { device: [['default', 'cpu']] } }, output: ['CLIP'] },
    LoadImage: { python_module: 'nodes', input: { required: { image: [['existing.png'], { image_upload: true }] } }, output: ['IMAGE', 'MASK'] },
    TextGenerateLTX2Prompt: { python_module: 'comfy_extras.nodes_textgen', input: { required: {
      clip: ['CLIP', {}], prompt: ['STRING', { default: '', multiline: true }], max_length: ['INT', { default: 512, min: 1, max: 32768 }],
      sampling_mode: ['COMFY_DYNAMICCOMBO_V3', { options: [{ key: 'on', inputs: { required: {
        temperature: ['FLOAT', { default: .7, min: .01, max: 2 }], top_k: ['INT', { default: 64, min: 0, max: 1000 }],
        top_p: ['FLOAT', { default: .95, min: 0, max: 1 }], min_p: ['FLOAT', { default: .05, min: 0, max: 1 }],
        repetition_penalty: ['FLOAT', { default: 1.05, min: 0, max: 5 }], seed: ['INT', { default: 0, min: 0 }],
      }, optional: { presence_penalty: ['FLOAT', { default: 0, min: 0, max: 5 }] } } }, { key: 'off', inputs: { required: {} } }] }],
    }, optional: {
      image: ['IMAGE', {}], video: ['IMAGE', {}], audio: ['AUDIO', {}], thinking: ['BOOLEAN', { default: false }],
      use_default_template: ['BOOLEAN', { default: true }], mtp: ['COMBO', { default: 'auto', options: ['auto', 'off', '2', '3', '4', '5'] }],
      system_prompt: ['STRING', { forceInput: true }],
    } }, output: ['STRING', 'STRING'], output_name: ['generated_text', 'thinking'], output_node: false },
    PreviewAny: { python_module: 'comfy_extras.nodes_preview_any', input: { required: { source: ['*', {}] } }, output: ['STRING'], output_node: true },
  };
}
export const videoPromptFixtureSettings = (overrides = {}) => ({ model: 'gemma_3_12B_it_fp8_scaled.safetensors', intent: '바람이 불면서 천천히 오른쪽을 바라보게 해줘.', prompt: 'A woman stands by the window.', sourceId: 'source-1', seed: 123, maxLength: 512, durationSeconds: 6, includeAudio: false, ...overrides });
