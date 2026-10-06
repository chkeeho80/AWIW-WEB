import * as z from 'zod/v4';
import { createHttpTool, environmentRoute, identifier, readonlyHints } from './tool-support.mjs';

const controls = /[\p{Cc}\p{Cf}]/u;
const exactId = identifier.refine(value => value.isWellFormed() && !controls.test(value), 'Use an exact registered environment ID.');
const reviewId = z.string().length(36).regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/)
  .refine(value => !controls.test(value));
const route = input => `${environmentRoute(input)}/node-pack/mcp`;
const invalid = () => { throw Object.assign(new Error('The AWIW node-pack summary is unsupported.'), { statusCode: 502 }); };
const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : invalid();
const choice = (value, options) => options.includes(value) ? value : invalid();
const boolean = value => typeof value === 'boolean' ? value : invalid();
const count = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max ? value : invalid();
const exact = (value, max, pattern) => typeof value === 'string' && value.length <= max && value.isWellFormed()
  && !controls.test(value) && pattern.test(value) ? value : invalid();
const version = value => value === null ? null : exact(value, 100, /^[A-Za-z0-9][A-Za-z0-9.+_-]{0,99}$/);
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value ? value : invalid();
const uuid = value => exact(value, 36, /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const issueCodes = ['local-installation-required', 'nodes-missing', 'update-available', 'manual-review-required', 'disabled-pack',
  'runtime-running', 'runtime-unknown', 'peer-runtime-active', 'environment-busy', 'restart-required'];

function identity(source, input) {
  const environmentId = exact(source.environmentId, 200, /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
  if (environmentId !== input.environmentId) invalid();
  return environmentId;
}

// The HTTP owner also projects these receipts. Whitelisting again here prevents
// a newer or incompatible owner from exposing private filenames or paths.
function statusSummary(value, input) {
  const source = record(value), environmentId = identity(source, input);
  const state = choice(source.state, ['unavailable', 'missing', 'existing', 'installed', 'update-available']);
  const runtime = choice(source.runtime, ['stopped', 'running', 'unknown']);
  const loaded = source.loaded === null ? null : boolean(source.loaded);
  const canInstall = boolean(source.canInstall), canUpdate = boolean(source.canUpdate), restartRequired = boolean(source.restartRequired);
  if (runtime === 'stopped' && loaded !== false || runtime === 'unknown' && loaded !== null
    || loaded === true && runtime !== 'running' || canInstall && (state !== 'missing' || runtime !== 'stopped')
    || canUpdate && (state !== 'update-available' || runtime !== 'stopped')
    || state === 'unavailable' && (runtime !== 'unknown' || loaded !== null || canInstall || canUpdate || restartRequired)) invalid();
  const codes = source.issueCodes;
  if (!Array.isArray(codes) || codes.length > issueCodes.length || new Set(codes).size !== codes.length
    || codes.some(code => !issueCodes.includes(code))) invalid();
  return { environmentId, state, runtime, loaded, canInstall, canUpdate, restartRequired,
    bundleVersion: version(source.bundleVersion), installedVersion: version(source.installedVersion), issueCodes: [...codes] };
}

function reviewSummary(value, input) {
  const source = record(value), result = { environmentId: identity(source, input), reviewId: uuid(source.reviewId),
    expiresAt: timestamp(source.expiresAt), fromVersion: version(source.fromVersion), toVersion: version(source.toVersion),
    addedFileCount: count(source.addedFileCount, 10000), changedFileCount: count(source.changedFileCount, 10000),
    removedFileCount: count(source.removedFileCount, 10000), preservedUserPromptCount: count(source.preservedUserPromptCount, 12000) };
  if (result.fromVersion === null || result.toVersion === null || result.addedFileCount + result.changedFileCount > 10000) invalid();
  return result;
}

function actionSummary(value, input, kind) {
  const source = record(value), result = statusSummary(source, input);
  if (result.state !== 'installed' || result.runtime !== 'stopped' || result.loaded !== false || result.canInstall || result.canUpdate) invalid();
  if (kind === 'install') return { ...result, installedNow: boolean(source.installedNow) };
  return { ...result, updatedNow: boolean(source.updatedNow), backupAvailable: boolean(source.backupAvailable),
    previousVersion: version(source.previousVersion) };
}

const writeHints = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const scope = 'Available only with the independent AWIW node-pack write scope, not runtime control or general Comfy maintenance. ';
const limits = 'Only the verified bundled AWIW pack in the selected registered local Comfy installation is eligible; no caller path, repository, download, shell command or Python execution is accepted. ComfyUI must be stopped and peer registrations must not be busy. ';
const uncertainty = 'Accepted file work can finish after a cancelled wait. After an uncertain reply read node_pack_status for this exact environment and inspect the app recovery state before deciding to retry. Never create a new review or automatically reapply an uncertain update. ';

export function createNodePackTools(http, { allowComfyNodePack = false } = {}) {
  const tool = (suffix, title, description, inputSchema, request, project, annotations = readonlyHints) => createHttpTool(http, {
    name: 'comfy_node_pack_' + suffix, title, description, inputSchema, request, project, annotations,
  });
  const environment = z.strictObject({ environmentId: exactId });
  const tools = [tool('status', 'Read AWIW node-pack readiness',
    'Inspect the verified bundled AWIW node pack and the selected registered local Comfy installation. May probe its stored loopback endpoint and query the live AWIW node schemas to distinguish files on disk from loaded nodes. Does not install, update, start ComfyUI or run a generation. Unknown runtime/loaded states do not establish readiness. Returns bounded versions, state and issue codes without private paths, filenames or raw errors.',
    environment, input => ({ path: route(input) }), statusSummary)];
  if (allowComfyNodePack === true) tools.push(
    tool('install', 'Install missing bundled AWIW nodes',
      'Install only when the AWIW destination is missing; an existing, disabled, modified or linked pack is never overwritten. A matching installed pack returns installedNow=false. ' + scope + limits + uncertainty,
      environment, input => ({ method: 'POST', path: route(input) + '/install', body: {} }),
      (value, input) => actionSummary(value, input, 'install'), { ...writeHints, idempotentHint: true }),
    tool('update_preview', 'Review a bundled AWIW node update',
      'Prepare a transient ten-minute review bound to the exact installed files, incoming bundle and registered environment. Returns added/changed/removed runtime-file counts and preserved user-prompt count; private prompt filenames remain omitted. Only 32 recent reviews are retained; server restart or changed files invalidates a review. This does not replace installed files or create a recovery backup. ' + scope + limits + uncertainty,
      environment, input => ({ method: 'POST', path: route(input) + '/update/preview', body: {} }), reviewSummary, writeHints),
    tool('update_apply', 'Apply a reviewed bundled AWIW node update',
      'Apply only the still-valid reviewId produced for this exact registered environment. Rechecks the installed files, bundle, environment identity and stopped runtime before replacement. Preserves supported private user prompts and keeps the old pack as a recovery backup; a failed partial destination is retained for inspection. The receipt is consumed and this operation is not replay-safe. No other custom nodes, models or generated outputs are changed. ' + scope + limits + uncertainty,
      z.strictObject({ environmentId: exactId, reviewId }),
      input => ({ method: 'POST', path: route(input) + '/update', body: { reviewId: input.reviewId } }),
      (value, input) => actionSummary(value, input, 'update'), { ...writeHints, destructiveHint: true }),
  );
  return tools;
}
