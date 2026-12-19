import { validateDownloadRouting, validateDownloadPath } from './download-routing.mjs';
import { CONTENT_RATING_LEVELS } from './civitai-content-ratings.mjs';
import { normalizeDownloadTransfer } from './download-transfer-settings.mjs';

const scalar = value => value === null || ['string', 'boolean'].includes(typeof value)
  || typeof value === 'number' && Number.isFinite(value);
const pick = (value, keys, limit = 100) => Object.fromEntries(keys.filter(key => scalar(value?.[key]))
  .map(key => [key, typeof value[key] === 'string' ? value[key].slice(0, limit) : value[key]]));

// Selected fields cross the Settings summary boundary; owner receipts may also
// contain provider notes, stored failures or other sections' private values.
export const settingsConnectionCheckSummary = value => pick(value, ['at', 'status', 'keyPresent', 'username']);
export function settingsCivitaiSummary(value) {
  return { ...pick(value, ['configured', 'source', 'mediaEnabled', 'preferredDomain']),
    lastCheck: value?.lastCheck ? settingsConnectionCheckSummary(value.lastCheck) : null };
}

export function settingsDownloadSummary(value) {
  const downloadRouting = validateDownloadRouting(value.downloadRouting);
  return { ...pick(value, ['downloadSourceId', 'showDownloadLocationNotice'], 200), downloadRouting,
    downloadTransfer: normalizeDownloadTransfer(value.downloadTransfer),
    downloadDefaultPath: value.downloadDefaultPath === null ? null : validateDownloadPath(value.downloadDefaultPath),
    downloadFallbackPath: validateDownloadPath(value.downloadFallbackPath),
    ...(value.dataDirectory ? { dataDirectory: validateDownloadPath(value.dataDirectory) } : {}),
    ...(value.downloadModelDefaults ? { downloadModelDefaults: {
      source: 'builtin-comfy', root: value.downloadModelDefaults.root === null ? null : validateDownloadPath(value.downloadModelDefaults.root), registered: value.downloadModelDefaults.registered === true,
      available: value.downloadModelDefaults.available === true,
      reason: ['builtin-not-registered','model-directory-unavailable'].includes(value.downloadModelDefaults.reason) ? value.downloadModelDefaults.reason : null,
      ...(value.downloadModelDefaults.environment ? { environment: pick(value.downloadModelDefaults.environment, ['id', 'name'], 200) } : {}),
      groups: Object.fromEntries(['checkpoints','diffusion','loras','other'].filter(key=>value.downloadModelDefaults.groups?.[key]).map(key=>[key,validateDownloadPath(value.downloadModelDefaults.groups[key])])),
      hub: Object.fromEntries(['checkpoints','diffusion_models','loras','text_encoders','vae','vae_approx','clip_vision','controlnet','model_patches','upscale_models','latent_upscale_models','embeddings','ipadapter','tts','asr'].filter(key=>value.downloadModelDefaults.hub?.[key]).map(key=>[key,validateDownloadPath(value.downloadModelDefaults.hub[key])])),
    } } : {}) };
}

export const settingsAssetNavigationSummary = value => pick(value, ['visibility', 'visible', 'activated']);
/** null until the language is set once (the screen then hands over its browser's language). */
export const settingsLanguageSummary = value => ({ locale: ['en', 'ko'].includes(value?.locale) ? value.locale : null });
export function settingsContentRatingsSummary(value) {
  return { configured: value?.configured === true,
    levels: CONTENT_RATING_LEVELS.filter(level => Array.isArray(value?.levels) && value.levels.includes(level)),
    mask: Number.isInteger(value?.mask) && value.mask >= 0 && value.mask <= 31 ? value.mask : 0,
    revision: Number.isSafeInteger(value?.revision) && value.revision >= 0 ? value.revision : 0 };
}

export function settingsSummary(value) {
  return { scope: 'computer', civitai: settingsCivitaiSummary(value.civitai),
    downloads: { ...pick(value.downloads, ['downloadSourceId', 'showDownloadLocationNotice'], 200),
      ...(value.downloads?.downloadTransfer ? { transfer: { ...pick(value.downloads.downloadTransfer, ['engine', 'thresholdMiB', 'connections']), hasAria2Path: Boolean(value.downloads.downloadTransfer.aria2Path) } } : {}),
      routing: { hasDefaultPath: Boolean(value.downloads?.downloadRouting?.defaultPath),
        kindRules: Object.keys(value.downloads?.downloadRouting?.kinds ?? {}).length,
        categoryRules: Object.keys(value.downloads?.downloadRouting?.categories ?? {}).length,
        hubRules: Object.keys(value.downloads?.downloadRouting?.hub ?? {}).length } },
    assetNavigation: { scope: 'computer', ...settingsAssetNavigationSummary(value.assetNavigation) },
    language: { scope: 'computer', ...settingsLanguageSummary(value.language) },
    general: { scope: 'browser', serverReadable: false, fields: ['theme', 'reducedMotion'] } };
}
