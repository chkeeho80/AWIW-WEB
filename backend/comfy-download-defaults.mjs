import path from 'node:path';
import { managedComfyPaths } from './comfy-managed-paths.mjs';
import { parseComfyArguments } from './comfy-runtime.mjs';
import { validateDownloadPath } from './download-routing.mjs';
import { HUB_DOWNLOAD_ROLES } from '../shared/download-categories.js';

// Civitai is not attached to a composition's selected execution environment.
// Its automatic destination is the managed installation; explicit saved and
// one-time destinations still take precedence in the shared download router.
export function comfyDownloadDefaults({ environment, launchConfig = {} } = {}, { appRoot } = {}) {
  const registered = Boolean(environment?.id), identity = { source: 'builtin-comfy', registered,
    ...(environment ? { environment: { id: environment.id, name: environment.name } } : {}) };
  try {
    const root = validateDownloadPath(environment?.root || managedComfyPaths(appRoot).root);
    const args = parseComfyArguments(launchConfig.advancedArguments);
    const bases = args.flatMap((arg, index) => arg === '--base-directory' ? [args[index + 1]] : arg.startsWith('--base-directory=') ? [arg.slice(17)] : []);
    if (bases.length > 1 || bases.some(value => !value || !path.isAbsolute(value))) throw new Error('Ambiguous model base.');
    const models = validateDownloadPath(launchConfig.modelsDirectory || path.join(bases[0] || root, 'models'));
    return { ...identity, root: models, available: registered, reason: registered ? null : 'builtin-not-registered',
      groups: { checkpoints: path.join(models, 'checkpoints'), diffusion: path.join(models, 'diffusion_models'), loras: path.join(models, 'loras'), other: path.join(models, 'other') },
      hub: Object.fromEntries(HUB_DOWNLOAD_ROLES.map(role => [role.id, path.join(models, role.id)])) };
  } catch {
    // A broken Launcher preset must not make unrelated key/media settings
    // unreadable or silently redirect a model into the old data fallback.
    return { ...identity, root: null, available: false, reason: 'model-directory-unavailable', groups: {}, hub: {} };
  }
}
