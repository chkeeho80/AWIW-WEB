import { createWorkbenchRegionPanel } from './workbench-region-panel.js';

/** Keep Comfy presentation preferences separate from other workbenches. */
export function createComfyRegionPanel(options) {
  return createWorkbenchRegionPanel({ ...options, prefix: 'comfy', storagePrefix: 'awiw.comfy-region' });
}
