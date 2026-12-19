import * as z from 'zod/v4';
import { DOWNLOAD_GROUPS, HUB_DOWNLOAD_ROLES } from '../shared/download-categories.js';
import { FAMILY_ORDER } from '../shared/model-families.js';
import { createHttpTool } from './tool-support.mjs';

const levels = ['PG', 'PG13', 'R', 'X', 'XXX'];
const folder = z.string().max(4096);
const routingHelp = ' defaultPath is an explicit Civitai base-folder override. When empty, Civitai uses downloadModelDefaults from the built-in ComfyUI, including its native loader folders; the separate downloadFallbackPath is a legacy data-directory fallback, not the normal model destination. Automatic downloads require a registered built-in ComfyUI, while explicit folder choices remain available. Explicit main-model/LoRA kind and category overrides also apply to Model Hub. hub supplies optional canonical loader-role roots; blank Hub roles use that download\'s selected ComfyUI folders. Hub downloads preserve package layouts and connect reviewed external roots after saving files; a running ComfyUI may require a user-initiated restart.';
const kindKeys = DOWNLOAD_GROUPS.map(group => group.id);
const hubKeys = HUB_DOWNLOAD_ROLES.map(role => role.id);
const categoryKeys = Object.entries(FAMILY_ORDER).flatMap(([group, families]) =>
  families.filter(family => family !== 'OTHER').map(family => `${group}:${family}`));
const rules = keys => z.strictObject(Object.fromEntries(keys.map(key => [key, folder.optional()])));
const routing = z.strictObject({ defaultPath: folder.optional(), kinds: rules(kindKeys).optional(), categories: rules(categoryKeys).optional(), hub: rules(hubKeys).optional() });
const transfer = z.strictObject({ engine: z.enum(['auto', 'builtin', 'aria2']).optional(), thresholdMiB: z.number().int().min(1).max(1048576).optional(),
  aria2Path: folder.refine(value => !/[\x00-\x1f\x7f]/.test(value), 'Use a valid executable path.').optional(), connections: z.number().int().min(1).max(16).optional() });
const nonemptyPatch = shape => z.strictObject(shape).refine(value => Object.values(value).some(item => item !== undefined), 'Supply at least one settings field.');
const scalar = value => value === null || ['string', 'boolean'].includes(typeof value) || typeof value === 'number' && Number.isFinite(value);
const pick = (value, keys, limit = 100) => Object.fromEntries(keys.filter(key => scalar(value?.[key]))
  .map(key => [key, typeof value[key] === 'string' ? value[key].slice(0, limit) : value[key]]));
const connection = value => ({ ...pick(value, ['configured', 'source', 'mediaEnabled', 'preferredDomain']),
  lastCheck: value?.lastCheck ? pick(value.lastCheck, ['at', 'status', 'keyPresent']) : null });
const selectedRules = (value, keys) => Object.fromEntries(keys.filter(key => typeof value?.[key] === 'string')
  .map(key => [key, value[key].slice(0, 4096)]));
const downloads = value => ({ ...pick(value, ['showDownloadLocationNotice']),
  ...(value?.downloadTransfer ? { downloadTransfer: { ...pick(value.downloadTransfer, ['engine', 'thresholdMiB', 'connections']), ...pick(value.downloadTransfer, ['aria2Path'], 4096) } } : {}),
  ...pick(value, ['downloadDefaultPath', 'downloadFallbackPath', 'dataDirectory'], 4096),
  ...(value?.downloadModelDefaults ? { downloadModelDefaults: {
    ...pick(value.downloadModelDefaults, ['source', 'registered', 'available', 'reason']), ...pick(value.downloadModelDefaults, ['root'], 4096),
    ...(value.downloadModelDefaults.environment ? { environment: pick(value.downloadModelDefaults.environment, ['id', 'name'], 200) } : {}),
    groups: selectedRules(value.downloadModelDefaults.groups, kindKeys), hub: selectedRules(value.downloadModelDefaults.hub, hubKeys),
  } } : {}),
  downloadRouting: { ...pick(value?.downloadRouting, ['defaultPath'], 4096),
    kinds: selectedRules(value?.downloadRouting?.kinds, kindKeys), categories: selectedRules(value?.downloadRouting?.categories, categoryKeys),
    ...(Object.keys(value?.downloadRouting?.hub || {}).length ? { hub: selectedRules(value.downloadRouting.hub, hubKeys) } : {}) } });
const ratings = value => ({ ...pick(value, ['configured']),
  levels: Array.isArray(value?.levels) ? levels.filter(level => value.levels.includes(level)) : [],
  ...(Number.isInteger(value?.mask) && value.mask >= 0 && value.mask <= 31 ? { mask: value.mask } : {}),
  ...(Number.isSafeInteger(value?.revision) && value.revision >= 0 ? { revision: value.revision } : {}) });
const navigation = value => ({ ...( ['auto', 'show', 'hide'].includes(value?.visibility) ? { visibility: value.visibility } : {}),
  ...pick(value, ['visible', 'activated']) });
const language = value => ({ locale: ['en', 'ko'].includes(value?.locale) ? value.locale : null });
const saveHints = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export function createSettingsTools(http, { allowSettingsWrite = false } = {}) {
  const tool = (name, title, description, inputSchema, path, project, annotations) => createHttpTool(http, {
    name, title, description, inputSchema, project, annotations,
    request: input => ({ ...(annotations?.readOnlyHint === false ? { method: 'POST', body: input } : {}),
      path: `/api/settings/${path}`, query: { view: 'summary' } }),
  });
  const tools = [
    tool('settings_downloads_read', 'Read download settings',
      'Read computer-wide download routing, transfer policy, effective default/fallback paths and location-notice preference. Automatic defaults to built-in below 2048 MiB and aria2 at or above it, with a visible built-in fallback warning if aria2 is unavailable. Availability is checked at download time. This explicit read returns local folder and executable paths so the complete preferences can be preserved before replacement. Does not create directories, register sources or download files. Treat paths as private source data.' + routingHelp,
      z.strictObject({}), 'downloads', downloads),
    tool('settings_content_ratings_read', 'Read Civitai content ratings',
      'Read the configured Civitai browsing levels, combined mask and revision. This is a local preference read and does not fetch provider content or change browsing policy.',
      z.strictObject({}), 'content-ratings', ratings),
  ];
  if (allowSettingsWrite === true) tools.push(
    tool('settings_civitai_update', 'Update Civitai connection settings',
      'Save supplied computer-wide Civitai preferences using the existing encrypted credential store. preferredDomain selects civitai.com or civitai.red for user-facing website links, including chat results; it does not change API, media or download routes. Omitted fields stay unchanged. apiKey is write-only: empty text removes only the locally saved key; an environment key still takes precedence. Input credentials can be visible in the MCP client conversation, so use the app Settings screen when they should stay outside that context. Does not test connectivity. Reads and receipts never return the key. After a lost reply or saved-but-refresh-failed response, read settings_read before repeating.',
      nonemptyPatch({ apiKey: z.string().max(4096).refine(value => !/[\r\n]/.test(value), 'Use a single-line API key.').optional(), mediaEnabled: z.boolean().optional(), preferredDomain: z.enum(['civitai.com', 'civitai.red']).optional() }),
      'civitai', connection, { ...saveHints, destructiveHint: true, idempotentHint: false }),
    tool('settings_downloads_update', 'Update download settings',
      'Save supplied computer-wide download preferences. Omission preserves that section; supplied downloadRouting REPLACES the routing map and supplied downloadTransfer REPLACES the transfer policy with omitted inner fields reset to defaults (auto, 2048 MiB, blank aria2Path, 4 connections). Read settings_downloads_read and preserve wanted rules first. engine supports auto, builtin or aria2; explicit aria2 fails at download time if unavailable. aria2Path is blank for automatic executable discovery or an absolute executable path. An empty defaultPath uses the app fallback. Folder paths use owner validation including absolute paths and junction/traversal checks. Does not create folders, install software, move files, register sources or begin downloads. Legacy downloadSourceId is not accepted because explicit routing supersedes it. After an uncertain response read settings_downloads_read before repeating.',
      nonemptyPatch({ downloadRouting: routing.optional(), downloadTransfer: transfer.optional(), showDownloadLocationNotice: z.boolean().optional() }),
      'downloads', downloads, saveHints),
    tool('settings_content_ratings_update', 'Update Civitai content ratings',
      'Replace the local Civitai browsing-level selection with explicit PG/PG13/R/X/XXX choices. Reuses the existing policy revision and view refresh. Does not fetch content. Read settings_content_ratings_read after an uncertain response before repeating.',
      z.strictObject({ levels: z.array(z.enum(levels)).min(1).max(5) }), 'content-ratings', ratings, saveHints),
    tool('settings_language_update', 'Change the screen language',
      'Set the language AWIW screens are shown in: en (English) or ko (Korean). Open screens follow when the person comes back to the AWIW window. Changes menus and guidance only, never works or prompts. settings_read shows the current language; read it after an uncertain response before repeating.',
      z.strictObject({ locale: z.enum(['en', 'ko']) }), 'language', language, saveHints),
    tool('settings_asset_navigation_update', 'Update component navigation visibility',
      'Set the computer-wide Components navigation preference to auto, show or hide. Does not alter the owner-controlled activated state, delete assets, register folders, scan or hash files. Read settings_read after an uncertain response before repeating.',
      z.strictObject({ visibility: z.enum(['auto', 'show', 'hide']) }), 'asset-navigation', navigation, saveHints),
    tool('settings_civitai_check', 'Check Civitai catalog connectivity',
      'Explicitly contact the configured Civitai public catalog and record the latest connection check. Uses the existing key without returning it. With a saved key it also asks Civitai whose key it is: verified (with username) means Civitai accepted the key; invalid-key means Civitai refused it. Without a key, reachable means only that the catalog responded. A stale credential/check or cancellation must not overwrite newer state. After an uncertain reply read settings_read to inspect lastCheck before deciding to check again.',
      z.strictObject({}), 'civitai/check', value => pick(value, ['at', 'status', 'keyPresent', 'username']),
      { ...saveHints, idempotentHint: false, openWorldHint: true }),
  );
  return tools;
}
