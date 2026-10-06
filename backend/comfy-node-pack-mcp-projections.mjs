const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });
export const nodePackIssueCodes = ['local-installation-required', 'nodes-missing', 'update-available', 'manual-review-required',
  'disabled-pack', 'runtime-running', 'runtime-unknown', 'peer-runtime-active', 'environment-busy', 'restart-required'];
const issues = new Set(nodePackIssueCodes);
const version = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9.+_-]{0,99}$/.test(value) ? value : null;
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
export const nodePackReviewId = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const invalid = () => { throw fail(502, 'AWIW node-pack returned unsupported summary data.', 'awiw-node-pack-summary-invalid'); };
export function nodePackInput(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => typeof key !== 'string' || !fields.includes(key)
      || !Object.getOwnPropertyDescriptor(value, key).enumerable || !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value')))
    throw fail(400, 'Use the supported AWIW node-pack request fields.', 'awiw-node-pack-invalid-request');
  return Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(value)).map(([key, field]) => [key, field.value]));
}
export function nodePackStatusSummary(value, environmentId) {
  if (!identifier(environmentId) || !value || !['unavailable', 'missing', 'installed', 'existing', 'update-available'].includes(value.state)
    || !['stopped', 'running', 'unknown'].includes(value.runtime) || ![true, false, null].includes(value.loaded)
    || ['canInstall', 'canUpdate', 'restartRequired'].some(key => typeof value[key] !== 'boolean')
    || !Array.isArray(value.issueCodes) || value.issueCodes.some(code => !issues.has(code))) invalid();
  const result = { environmentId, state: value.state, runtime: value.runtime, loaded: value.loaded,
    canInstall: value.canInstall, canUpdate: value.canUpdate, restartRequired: value.restartRequired,
    bundleVersion: version(value.bundleVersion), installedVersion: version(value.installedVersion), issueCodes: [...new Set(value.issueCodes)] };
  if (Object.hasOwn(value, 'installedNow')) result.installedNow = value.installedNow === true;
  if (Object.hasOwn(value, 'updatedNow')) {
    result.updatedNow = value.updatedNow === true; result.previousVersion = version(value.previousVersion);
    result.backupAvailable = Boolean(value.backupPath);
  }
  return result;
}
export function nodePackReviewSummary(value, environmentId) {
  const count = (field, maximum) => {
    if (!Array.isArray(value[field]) || value[field].length > maximum) invalid();
    return value[field].length;
  };
  if (!identifier(environmentId) || !value || !nodePackReviewId(value.reviewId) || !version(value.fromVersion) || !version(value.toVersion)
    || typeof value.expiresAt !== 'string' || value.expiresAt.length !== 24 || !Number.isFinite(Date.parse(value.expiresAt))
    || new Date(value.expiresAt).toISOString() !== value.expiresAt) invalid();
  return { environmentId, reviewId: value.reviewId, expiresAt: value.expiresAt, fromVersion: value.fromVersion, toVersion: value.toVersion,
    addedFileCount: count('addedFiles', 10000), changedFileCount: count('changedFiles', 10000), removedFileCount: count('removedFiles', 10000),
    preservedUserPromptCount: count('preservedFiles', 12000) };
}
// Filesystem and observer errors can contain private paths or prompt names.
// Only fixed codes and fixed messages cross the MCP adapter boundary.
export function nodePackMcpError(error) {
  const statusCode = [400, 404, 405, 409, 413, 500, 502, 503].includes(error?.statusCode) ? error.statusCode : 500;
  const fixed = {
    400: ['awiw-node-pack-invalid-request', 'Use a registered local environment and supported AWIW node-pack fields.'],
    404: ['awiw-node-pack-environment-not-found', 'The registered ComfyUI environment was not found.'],
    405: ['awiw-node-pack-method-not-allowed', 'Use GET for status or POST for an AWIW node-pack action.'],
    409: ['awiw-node-pack-operation-blocked', 'AWIW node-pack files or environment state changed or are protected. Stop ComfyUI, finish other actions and review again.'],
    413: ['awiw-node-pack-limit-exceeded', 'AWIW node-pack data exceeds its supported limit.'],
    500: ['awiw-node-pack-operation-failed', 'The AWIW node-pack operation failed. Inspect local diagnostics before retrying.'],
    502: ['awiw-node-pack-summary-invalid', 'AWIW node-pack returned unsupported summary data.'],
    503: ['awiw-node-pack-unavailable', 'AWIW node-pack services are unavailable. Try again after AWIW starts.'],
  };
  return fail(statusCode, fixed[statusCode][1], fixed[statusCode][0]);
}
