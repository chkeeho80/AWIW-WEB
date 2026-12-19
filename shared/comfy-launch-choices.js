// The launch choices of a ComfyUI preset. One list for the server (validation, AI tools) and the launcher screen.
// The server's capability answer keeps this order; the screen shows it in this order too.
export const launchPresetModes = Object.freeze({
  memory: Object.freeze(['automatic', 'normal_vram', 'high_vram', 'conserve_vram', 'no_vram', 'cpu', 'gpu_only', 'dynamic_off']),
  manager: Object.freeze(['disabled', 'enabled', 'background', 'legacy']),
  attention: Object.freeze(['automatic', 'sage', 'flash', 'pytorch', 'split', 'quad', 'ck']),
  previewMethod: Object.freeze(['default', 'auto', 'taesd', 'latent2rgb', 'none']),
});
