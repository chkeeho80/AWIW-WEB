import { createHash } from 'node:crypto';

export const launchPresetModes = Object.freeze({
  memory: Object.freeze(['automatic', 'normal_vram', 'high_vram', 'conserve_vram', 'no_vram', 'cpu', 'gpu_only', 'dynamic_off']),
  manager: Object.freeze(['disabled', 'enabled', 'background', 'legacy']),
  attention: Object.freeze(['automatic', 'sage', 'flash', 'pytorch', 'split', 'quad', 'ck']),
  previewMethod: Object.freeze(['default', 'auto', 'taesd', 'latent2rgb', 'none']),
});
export const launchPresetWarnings = Object.freeze([
  'The option catalog is unavailable. Only the default launch configuration can be used.',
  'The installed command-line option is supported; availability of optional Python packages is checked by ComfyUI at startup.',
]);

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}

// Bind edits to all retained private settings and choice state. The digest is an
// opaque comparison token, never a replacement for the owner's lock or state.
export function launchPresetRevision(environment, preferences) {
  const identity = Object.fromEntries(['id', 'name', 'url', 'root', 'python', 'kind', 'token', 'clientId', 'createdAt'].map(key => [key, environment[key] ?? '']));
  return createHash('sha256').update(JSON.stringify(canonical({ identity, preferences }))).digest('hex');
}

export function launchPresetCapabilities(value) {
  return {
    known: Boolean(value?.known),
    ...Object.fromEntries(Object.entries(launchPresetModes).map(([field, ids]) => [field, ids.map(id => {
      const mode = value?.[field]?.find(item => item.id === id);
      return { id, available: Boolean(mode?.available), missingCount: Math.min(2, Array.isArray(mode?.missing) ? mode.missing.length : 0),
        ...(field === 'attention' && id === 'sage' && typeof mode?.dependencyReady === 'boolean' ? {
          flagSupported: Boolean(mode.flagSupported), dependencyReady: mode.dependencyReady, reason: String(mode.reason || '').slice(0, 500),
        } : {}) };
    })])),
    disableSmartMemory: Boolean(value?.flags?.includes('--disable-smart-memory')),
    dependencyCheck: value?.dependencyCheck === 'sage-managed-receipt' ? 'sage-managed-receipt' : 'not-performed',
    ...(value?.dependencyCheck === 'sage-managed-receipt' && value?.accelerators?.sage ? { accelerators: { sage: {
      status: value.accelerators.sage.status, revision: value.accelerators.sage.revision, version: value.accelerators.sage.version,
      kernel: value.accelerators.sage.kernel, checkedAt: value.accelerators.sage.checkedAt, reason: value.accelerators.sage.reason,
      validation: value.accelerators.sage.validation ? {
        scope: value.accelerators.sage.validation.scope, cases: value.accelerators.sage.validation.cases,
        generationValidated: value.accelerators.sage.validation.generationValidated,
      } : null,
    } } } : {}),
  };
}

export function launchPresetDetail(environment, preferences, preset, capabilities, { fullConfiguration = false } = {}) {
  const config = preset.config || {};
  const name = preset.name ?? '', settings = {
    memory: config.memory ?? 'automatic', manager: config.manager ?? 'disabled', attention: config.attention ?? 'automatic',
    previewMethod: config.previewMethod ?? 'default',
    disableSmartMemory: config.disableSmartMemory ?? false,
  };
  if (typeof name !== 'string' || !name.isWellFormed() || !name.trim() || name.length > 100 || /[\p{Cc}\p{Cf}]/u.test(name)
    || Object.entries(launchPresetModes).some(([field, modes]) => !modes.includes(settings[field]))
    || typeof settings.disableSmartMemory !== 'boolean')
    throw Object.assign(new Error('The stored Launcher preset has unsupported named settings.'), { statusCode: 502 });
  return {
    environmentId: environment.id, presetId: preset.id, name,
    builtin: Boolean(preset.builtin), selected: preferences.selectedPresetId === preset.id,
    default: preferences.defaultPresetId === preset.id, revision: launchPresetRevision(environment, preferences),
    settings,
    ...(fullConfiguration ? { configuration: { ...settings,
      outputDirectory: config.outputDirectory || '', modelsDirectory: config.modelsDirectory || '',
      extraModelPathsConfigs: [...(config.extraModelPathsConfigs || [])], advancedArguments: config.advancedArguments || '' },
      execution: { root: environment.root || '', python: environment.python || '', argumentValidation: 'installed-cli-catalog', shell: false },
    } : {}),
    retained: {
      outputDirectory: Boolean(config.outputDirectory), modelsDirectory: Boolean(config.modelsDirectory),
      extraModelPathsConfigCount: Array.isArray(config.extraModelPathsConfigs) ? Math.min(24, config.extraModelPathsConfigs.length) : 0,
      advancedArguments: Boolean(config.advancedArguments),
    },
    capabilities: launchPresetCapabilities(capabilities),
  };
}
