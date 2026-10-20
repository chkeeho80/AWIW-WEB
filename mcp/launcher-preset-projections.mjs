// Launcher detail is an explicit bounded view. Raw commands, private folders,
// script contents and future owner fields never pass through this adapter.
const invalid = () => { throw Object.assign(new Error('The Launcher preset summary is unsupported.'), { statusCode: 502 }); };
const controls = /[\p{Cc}\p{Cf}]/u;
const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : invalid();
const boolean = value => typeof value === 'boolean' ? value : invalid();
const integer = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max ? value : invalid();
const exact = (value, max, pattern) => typeof value === 'string' && value.length <= max && value.isWellFormed()
  && !controls.test(value) && pattern.test(value) ? value : invalid();
const identifier = value => exact(value, 200, /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const revision = value => exact(value, 64, /^[a-f0-9]{64}$/);
const label = value => typeof value === 'string' && value.length > 0 && value.length <= 100 && value.isWellFormed()
  && !controls.test(value) && value.trim() === value && Buffer.byteLength(JSON.stringify(value)) - 2 <= 800 ? value : invalid();
const choices = {
  memory: ['automatic', 'normal_vram', 'high_vram', 'conserve_vram', 'no_vram', 'cpu', 'gpu_only'],
  manager: ['disabled', 'enabled', 'background', 'legacy'],
  attention: ['automatic', 'sage', 'flash', 'pytorch', 'split', 'quad', 'ck'],
  previewMethod: ['default', 'auto', 'taesd', 'latent2rgb', 'none'],
};
const warnings = new Set([
  'The option catalog is unavailable. Only the default launch configuration can be used.',
  'The installed command-line option is supported; availability of optional Python packages is checked by ComfyUI at startup.',
]);

function settings(value) {
  const source = record(value), result = {};
  for (const [key, options] of Object.entries(choices)) result[key] = options.includes(source[key]) ? source[key] : invalid();
  return { ...result, disableSmartMemory: boolean(source.disableSmartMemory) };
}

function capabilities(value) {
  const source = record(value), result = { known: boolean(source.known) };
  const managedSage = source.dependencyCheck === 'sage-managed-receipt';
  if (!managedSage && source.dependencyCheck !== 'not-performed') invalid();
  for (const [key, ids] of Object.entries(choices)) {
    const rows = source[key];
    if (!Array.isArray(rows) || rows.length !== ids.length) invalid();
    result[key] = rows.map((value, index) => {
      const row = record(value), available = boolean(row.available), missingCount = integer(row.missingCount, 2);
      if (row.id !== ids[index]) invalid();
      if (managedSage && key === 'attention' && row.id === 'sage') {
        const flagSupported = boolean(row.flagSupported), dependencyReady = boolean(row.dependencyReady);
        if (flagSupported !== (missingCount === 0) || available !== (flagSupported && dependencyReady)) invalid();
        return { id: row.id, available, missingCount, flagSupported, dependencyReady };
      }
      if (available !== (missingCount === 0)) invalid();
      return { id: row.id, available, missingCount };
    });
  }
  if (managedSage) {
    const sage = record(record(source.accelerators).sage);
    const statuses = ['not-prepared', 'queued', 'running', 'ready', 'unsupported', 'failed', 'interrupted', 'deferred', 'unverified'];
    if (!statuses.includes(sage.status)) invalid();
    const optionalString = (value, max) => value == null ? null : exact(value, max, /^[^\r\n]*$/);
    const checkedAt = optionalString(sage.checkedAt, 40);
    if (checkedAt && !Number.isFinite(Date.parse(checkedAt))) invalid();
    let validation = null;
    if (sage.validation) {
      const proof = record(sage.validation);
      if (proof.scope !== 'gpu-kernel-and-sdpa-reference') invalid();
      validation = { scope: proof.scope, cases: integer(proof.cases, 8), generationValidated: boolean(proof.generationValidated) };
    }
    result.accelerators = { sage: { status: sage.status, revision: optionalString(sage.revision, 120),
      version: optionalString(sage.version, 100), kernel: optionalString(sage.kernel, 40), checkedAt, validation } };
  }
  return { ...result, disableSmartMemory: boolean(source.disableSmartMemory), dependencyCheck: source.dependencyCheck };
}

function identity(value, input) {
  const environmentId = identifier(value.environmentId), presetId = identifier(value.presetId), digest = revision(value.revision);
  const requested = input.mode === 'create' ? input.requestId : input.presetId;
  if (environmentId !== input.environmentId || requested !== undefined && presetId !== requested) invalid();
  return { environmentId, presetId, revision: digest };
}

export function launcherPreset(value, input = {}, action = 'get') {
  const source = record(value), ids = identity(source, input), retained = record(source.retained);
  const builtin = boolean(source.builtin);
  if (builtin !== (ids.presetId === 'default')) invalid();
  const result = { ...ids, name: label(source.name), builtin, selected: boolean(source.selected), default: boolean(source.default),
    settings: settings(source.settings), retained: { outputDirectory: boolean(retained.outputDirectory),
      modelsDirectory: boolean(retained.modelsDirectory), extraModelPathsConfigCount: integer(retained.extraModelPathsConfigCount, 24),
      advancedArguments: boolean(retained.advancedArguments) }, capabilities: capabilities(source.capabilities) };
  if (input.name !== undefined && result.name !== input.name.trim()) invalid();
  for (const [key, expected] of Object.entries(input.settings ?? {})) if (result.settings[key] !== expected) invalid();
  if (['save', 'select', 'default'].includes(action) && !result.selected || action === 'default' && !result.default
    || action === 'save' && result.builtin) invalid();
  return result;
}

export function launcherPresetPreview(value, input = {}) {
  const source = record(value), result = launcherPreset(source, input);
  if (result.revision !== input.expectedRevision || source.valid !== true || source.warningsTruncated !== false
    || !Array.isArray(source.warnings) || source.warnings.length > 8 || source.warnings.some(value => !warnings.has(value))) invalid();
  return { ...result, valid: true, warnings: [...source.warnings], warningsTruncated: false };
}

export function launcherPresetDeletion(value, input = {}) {
  const source = record(value), ids = identity(source, input);
  const selectedPresetId = identifier(source.selectedPresetId), defaultPresetId = identifier(source.defaultPresetId);
  if (source.deleted !== true || ids.presetId === 'default' || selectedPresetId === ids.presetId || defaultPresetId === ids.presetId) invalid();
  return { ...ids, deleted: true, selectedPresetId, defaultPresetId };
}
