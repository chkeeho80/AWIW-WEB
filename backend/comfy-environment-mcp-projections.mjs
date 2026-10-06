import { isAbsolute, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
export const environmentIdentifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
export const environmentDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const environmentRequestId = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
export function environmentName(value) {
  if (typeof value !== 'string' || !value.isWellFormed() || !value.trim() || value.length > 120 || /[\p{Cc}\p{Cf}]/u.test(value))
    throw fail(400, 'Name the ComfyUI environment using up to 120 characters without control characters.');
  return value.trim();
}
export function environmentPort(value) {
  if (!Number.isInteger(value) || value < 1 || value > 65535)
    throw fail(400, 'Choose a local port between 1 and 65535.');
  return value;
}
export function environmentInput(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => typeof key !== 'string' || !fields.includes(key)
      || !Object.getOwnPropertyDescriptor(value, key).enumerable || !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value')))
    throw fail(400, 'Use supported ComfyUI environment fields.');
  // Preserve only data descriptors. Nested settings get their own schema
  // check before any snapshot; structuredClone would invoke nested getters.
  return Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(value)).map(([key, field]) => [key, field.value]));
}
export function localInstallationPath(value) {
  if (typeof value !== 'string' || !value.isWellFormed() || !value.trim() || value.length > 32768
    || !(process.platform === 'win32' ? /^[A-Za-z]:[\\/]/.test(value) : isAbsolute(value))
    || /^[\\/]{2}/.test(value) || /[\p{Cc}\p{Cf}]/u.test(value))
    throw fail(400, 'Choose an absolute local installation path without network, device or control characters.');
  return resolve(value);
}
export function environmentEndpoint(value) {
  let url;
  try { url = new URL(value); } catch { throw fail(502, 'The saved ComfyUI endpoint is invalid.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw fail(502, 'The saved ComfyUI endpoint is invalid.');
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw fail(502, 'The saved ComfyUI endpoint is invalid.');
  return { url, local: url.protocol === 'http:' && url.pathname === '/' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname),
    endpoint: { protocol: url.protocol.slice(0, -1), port } };
}
const safeText = (value, limit) => {
  if (typeof value !== 'string' || !value.isWellFormed()) return '';
  const text = value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, limit);
  return text.isWellFormed() ? text : text.slice(0, -1);
};
const bounded = (value, maximum) => {
  if (Buffer.byteLength(JSON.stringify(value)) > maximum) throw fail(502, 'The ComfyUI summary exceeds its supported byte limit.');
  return value;
};
const bytes = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const count = (value, max) => Number.isInteger(value) && value >= 0 ? Math.min(value, max) : 0;
const isoDate = value => typeof value === 'string' && value.length <= 40 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === (value.includes('.') ? value : value.replace(/Z$/, '.000Z'));
export function environmentSummary(environment, publicItem, revision, catalogRevision) {
  if (!environmentIdentifier(environment.id) || !environmentDigest(revision) || !environmentDigest(catalogRevision)
    || typeof environment.name !== 'string' || !environment.name.isWellFormed() || !environment.name.trim()
    || environment.name.length > 120 || environment.name.trim() !== environment.name || /[\p{Cc}\p{Cf}]/u.test(environment.name)
    || typeof environment.createdAt !== 'string' || !environment.createdAt.isWellFormed() || environment.createdAt.length > 40
    || environment.createdAt.trim() !== environment.createdAt || /[\p{Cc}\p{Cf}]/u.test(environment.createdAt))
    throw fail(502, 'The stored ComfyUI environment has unsupported summary data.');
  const { local, endpoint } = environmentEndpoint(environment.url);
  const connection = publicItem.connection ?? 'unchecked';
  if (!['unchecked', 'connected', 'disconnected'].includes(connection)
    || publicItem.checkedAt != null && !isoDate(publicItem.checkedAt))
    throw fail(502, 'The ComfyUI connection has unsupported summary data.');
  return bounded({ environmentId: environment.id, name: environment.name, revision, catalogRevision, local,
    hasRoot: Boolean(environment.root), hasPython: Boolean(environment.python), hasToken: Boolean(environment.token),
    connection, checkedAt: publicItem.checkedAt ?? null, hasError: Boolean(publicItem.error), websocket: Boolean(publicItem.websocket),
    createdAt: environment.createdAt, endpoint }, 4096);
}

const installationIssues = new Set(['linked-file-outside-installation', 'file-unreadable', 'python-not-found', 'multiple-python-environments',
  'version-file-truncated', 'external-paths-not-resolved', 'custom-nodes-outside-installation', 'custom-nodes-not-found',
  'custom-nodes-unreadable', 'custom-nodes-truncated', 'launch-settings-not-imported']);
const systemIssues = new Set(['storage-path-not-found', 'storage-scan-timeout', 'storage-unavailable', 'storage-not-directory',
  'gpu-unknown', 'gpu-scan-timeout', 'gpu-scan-incomplete', 'gpu-memory-unavailable', 'gpu-unified-memory']);
const issueCodes = (values, allowed) => [...new Set((Array.isArray(values) ? values : []).map(item => item?.code).filter(code => allowed.has(code)))].slice(0, 24);
export function installationSummary(value) {
  if (!value || !['portable', 'venv', 'manual'].includes(value.installationType))
    throw fail(502, 'Installation inspection returned unsupported summary data.');
  return { installationType: value.installationType, version: safeText(value.version, 100), hasPython: value.python?.exists === true,
    pythonSource: ['', 'explicit', 'portable', '.venv', 'venv'].includes(value.python?.source) ? value.python.source : '', candidateCount: count(value.python?.candidates?.length, 16),
    customNodeCount: count(value.customNodes?.total, 512), customNodesTruncated: Boolean(value.customNodes?.truncated),
    extraModelConfigCount: count(value.paths?.extraModelConfigs?.length, 2), scriptCount: count(value.launch?.scripts?.length, 8),
    issueCodes: issueCodes(value.issues, installationIssues) };
}
export const installationReviewDigest = (installation, identity) => createHash('sha256')
  .update(JSON.stringify({ installation, identity })).digest('hex');
export function systemSummary(value) {
  if (!value || !['win32', 'linux', 'darwin'].includes(value.platform))
    throw fail(502, 'System inspection returned unsupported summary data.');
  const result = { platform: value.platform, arch: safeText(value.arch, 40),
    cpu: { name: safeText(value.cpu?.name, 240), cores: count(value.cpu?.cores, 65536) },
    memory: { totalBytes: bytes(value.memory?.totalBytes) },
    gpus: (Array.isArray(value.gpus) ? value.gpus : []).slice(0, 16).map(gpu => ({
      name: safeText(gpu?.name, 240), vendor: ['nvidia', 'amd', 'intel', 'apple', 'unknown'].includes(gpu?.vendor) ? gpu.vendor : 'unknown',
      vramBytes: bytes(gpu?.vramBytes), driverVersion: safeText(gpu?.driverVersion, 240) || null,
    })),
    storage: value.storage ? { totalBytes: bytes(value.storage.totalBytes), freeBytes: bytes(value.storage.freeBytes) } : null,
    issueCodes: issueCodes(value.issues, systemIssues) };
  if (!result.arch || !result.cpu.name || result.gpus.some(gpu => !gpu.name)
    || result.storage?.totalBytes !== null && result.storage?.freeBytes !== null && result.storage?.freeBytes > result.storage?.totalBytes)
    throw fail(502, 'System inspection returned unsupported summary data.');
  return bounded(result, 65536);
}
