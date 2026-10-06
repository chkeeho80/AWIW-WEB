import { launchPresetDetail, launchPresetRevision, launchPresetModes, launchPresetWarnings } from './comfy-launcher-preset-projections.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);

function plain(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => typeof key !== 'string' || !fields.includes(key)
      || !Object.getOwnPropertyDescriptor(value, key).enumerable || !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value')))
    throw fail(400, 'Use supported Launcher preset fields.');
}

function patch(value) {
  plain(value, [...Object.keys(launchPresetModes), 'disableSmartMemory']);
  for (const [field, modes] of Object.entries(launchPresetModes))
    if (Object.hasOwn(value, field) && !modes.includes(value[field])) throw fail(400, 'Choose a supported named Launcher setting.');
  if (Object.hasOwn(value, 'disableSmartMemory') && typeof value.disableSmartMemory !== 'boolean')
    throw fail(400, 'Choose an explicit smart-memory boolean.');
  return value;
}

function request(action, body) {
  const common = ['environmentId', 'presetId', 'expectedRevision'];
  const fields = action === 'read' ? ['environmentId', 'presetId'] : action === 'preview' ? [...common, 'settings']
    : action === 'save' ? body.mode === 'create'
      ? ['environmentId', 'mode', 'basePresetId', 'expectedRevision', 'requestId', 'name', 'settings']
      : [...common, 'mode', 'name', 'settings'] : common;
  plain(body, fields);
  if (!identifier(body.environmentId)) throw fail(400, 'Choose a valid ComfyUI environment.');
  if (action !== 'save' || body.mode === 'update') {
    if (!identifier(body.presetId)) throw fail(400, 'Choose an exact saved Launcher preset.');
  }
  if (action !== 'read' && !digest(body.expectedRevision)) throw fail(400, 'Use the current Launcher preset revision.');
  if (action === 'save') {
    if (!['create', 'update'].includes(body.mode)) throw fail(400, 'Choose create or update for a Launcher preset.');
    if (body.mode === 'create' && (!identifier(body.basePresetId) || !uuid(body.requestId)))
      throw fail(400, 'Choose a saved base preset and a lowercase UUID request ID.');
    if (typeof body.name !== 'string' || !body.name.isWellFormed() || !body.name.trim() || body.name.length > 100 || /[\p{Cc}\p{Cf}]/u.test(body.name))
      throw fail(400, 'Name the preset using up to 100 characters without control characters.');
  }
  if (action === 'save' || action === 'preview') patch(body.settings);
}

// These actions are admitted by Runtime's original operation wrapper and run
// under its original environment lock. They never own another writer or store.
export function createComfyLauncherPresetActions({ preferences, presets, inspectCapabilities, validateOptions, updatePreset, locked, getEnvironment }) {
  function state(environment, body, action) {
    request(action, body);
    const prefs = structuredClone(preferences(environment.id));
    if (action !== 'read' && launchPresetRevision(environment, prefs) !== body.expectedRevision)
      throw fail(409, 'The Launcher settings changed. Read the preset again before editing.');
    const presetId = action === 'save' && body.mode === 'create' ? body.basePresetId : body.presetId;
    const item = presets(environment.id).find(preset => preset.id === presetId);
    if (!item) throw fail(404, 'The saved Launcher preset was not found.');
    const revision = launchPresetRevision(environment, prefs);
    const guard = () => {
      let current;
      try { current = getEnvironment(environment.id); } catch { /* Removed registrations invalidate the edit. */ }
      if (!current || launchPresetRevision(current, preferences(environment.id)) !== revision)
        throw fail(409, 'The Launcher environment or settings changed. Read the preset again before editing.');
    };
    return { prefs, preset: structuredClone(item), guard };
  }

  async function detail(environment, prefs, preset, guard) {
    const capabilities = await inspectCapabilities(environment);
    guard?.();
    return launchPresetDetail(environment, prefs, preset, capabilities);
  }

  function currentDetail(environment, id) {
    const prefs = structuredClone(preferences(environment.id)), item = presets(environment.id).find(preset => preset.id === id);
    if (!item) throw fail(404, 'The saved Launcher preset was not found.');
    const revision = launchPresetRevision(environment, prefs);
    const guard = () => {
      let current;
      try { current = getEnvironment(environment.id); } catch { /* Removed registrations invalidate the result. */ }
      if (!current || launchPresetRevision(current, preferences(environment.id)) !== revision)
        throw fail(409, 'The Launcher environment or settings changed. Read the preset again.');
    };
    return detail(environment, prefs, structuredClone(item), guard);
  }

  const readLaunchPreset = async (environment, body) => {
    const current = state(environment, body, 'read');
    return detail(environment, current.prefs, current.preset, current.guard);
  };
  const previewLaunchPreset = locked(async (environment, body) => {
    const current = state(environment, body, 'preview');
    const plan = await validateOptions(environment, { ...current.preset.config, ...body.settings });
    current.guard();
    if (plan.warnings.some(warning => !launchPresetWarnings.includes(warning)))
      throw fail(502, 'Launcher preview returned unsupported warning data.');
    return { ...launchPresetDetail(environment, current.prefs, { ...current.preset, config: plan.config }, plan.capabilities),
      valid: true, warnings: [...plan.warnings], warningsTruncated: false };
  });
  const saveLaunchPreset = locked(async (environment, body) => {
    const current = state(environment, body, 'save');
    if (body.mode === 'create' && presets(environment.id).some(item => item.id === body.requestId))
      throw fail(409, 'This Launcher request ID already belongs to a saved preset. Read that preset before repeating.');
    await updatePreset(environment, { action: 'save', ...(body.mode === 'update' ? { id: body.presetId } : {}),
      name: body.name.trim(), config: { ...current.preset.config, ...body.settings } },
    { createId: body.mode === 'create' ? body.requestId : undefined, bounded: true, guard: current.guard });
    return currentDetail(environment, body.mode === 'create' ? body.requestId : body.presetId);
  });
  function choice(action) {
    return locked(async (environment, body) => {
      const current = state(environment, body, action);
      await updatePreset(environment, { action, id: body.presetId }, { bounded: true, guard: current.guard });
      if (action !== 'delete') return currentDetail(environment, body.presetId);
      const prefs = structuredClone(preferences(environment.id));
      return { environmentId: environment.id, presetId: body.presetId, deleted: true,
        selectedPresetId: prefs.selectedPresetId, defaultPresetId: prefs.defaultPresetId,
        revision: launchPresetRevision(environment, prefs) };
    });
  }
  return { readLaunchPreset, previewLaunchPreset, saveLaunchPreset,
    selectLaunchPreset: choice('select'), defaultLaunchPreset: choice('default'), deleteLaunchPreset: choice('delete') };
}
