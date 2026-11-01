import { validateDownloadRouting, validateDownloadPath } from './download-routing.mjs';
import { CONTENT_RATING_LEVELS } from './civitai-content-ratings.mjs';
import { normalizeDownloadTransfer } from './download-transfer-settings.mjs';

const scalar = value => value === null || ['string', 'boolean'].includes(typeof value)
  || typeof value === 'number' && Number.isFinite(value);
const pick = (value, keys, limit = 100) => Object.fromEntries(keys.filter(key => scalar(value?.[key]))
  .map(key => [key, typeof value[key] === 'string' ? value[key].slice(0, limit) : value[key]]));

// Selected fields cross the Settings summary boundary; owner receipts may also
// contain provider notes, stored failures or other sections' private values.
export const settingsConnectionCheckSummary = value => pick(value, ['at', 'status', 'keyPresent']);
export function settingsCivitaiSummary(value) {
  return { ...pick(value, ['configured', 'source', 'mediaEnabled', 'preferredDomain']),
    lastCheck: value?.lastCheck ? settingsConnectionCheckSummary(value.lastCheck) : null };
}

export function settingsDownloadSummary(value) {
  const downloadRouting = validateDownloadRouting(value.downloadRouting);
  return { ...pick(value, ['downloadSourceId', 'showDownloadLocationNotice'], 200), downloadRouting,
    downloadTransfer: normalizeDownloadTransfer(value.downloadTransfer),
    downloadDefaultPath: validateDownloadPath(value.downloadDefaultPath),
    downloadFallbackPath: validateDownloadPath(value.downloadFallbackPath) };
}

export const settingsAssetNavigationSummary = value => pick(value, ['visibility', 'visible', 'activated']);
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
    general: { scope: 'browser', serverReadable: false, fields: ['theme', 'locale', 'reducedMotion'] } };
}
