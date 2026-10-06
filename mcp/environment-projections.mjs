// This adapter builds bounded public receipts from exact fields. Private paths,
// credentials, script contents and future owner fields never pass through it.
const invalid = () => { throw Object.assign(new Error('The Comfy environment summary is unsupported.'), { statusCode: 502 }); };
const controls = /[\p{Cc}\p{Cf}]/u;
const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : invalid();
const boolean = value => typeof value === 'boolean' ? value : invalid();
const integer = (value, max = Number.MAX_SAFE_INTEGER, min = 0) => Number.isSafeInteger(value) && value >= min && value <= max ? value : invalid();
const text = (value, max, { empty = false } = {}) => typeof value === 'string' && value.length <= max
  && value.isWellFormed() && !controls.test(value) && value.trim() === value && (empty || Boolean(value))
  && Buffer.byteLength(JSON.stringify(value)) - 2 <= max * 8 ? value : invalid();
const exact = (value, max, pattern) => { const result = text(value, max); return pattern.test(result) ? result : invalid(); };
const identifier = value => exact(value, 200, /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const digest = value => exact(value, 64, /^[a-f0-9]{64}$/);
const uuid = value => exact(value, 36, /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const choice = (value, options) => options.includes(value) ? value : invalid();
const nullableBytes = value => value === null ? null : integer(value);
const nullableText = (value, max) => value === null ? null : text(value, max);
const timestamp = value => {
  const result = exact(value, 40, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/);
  const normalized = result.includes('.') ? result : result.replace(/Z$/, '.000Z');
  return Number.isFinite(Date.parse(result)) && new Date(result).toISOString() === normalized ? result : invalid();
};
const bounded = (value, maximum) => Buffer.byteLength(JSON.stringify(value)) <= maximum ? value : invalid();
const installationIssues = ['linked-file-outside-installation', 'file-unreadable', 'python-not-found', 'multiple-python-environments',
  'version-file-truncated', 'external-paths-not-resolved', 'custom-nodes-outside-installation', 'custom-nodes-not-found',
  'custom-nodes-unreadable', 'custom-nodes-truncated', 'launch-settings-not-imported'];
const systemIssues = ['storage-path-not-found', 'storage-scan-timeout', 'storage-unavailable', 'storage-not-directory',
  'gpu-unknown', 'gpu-scan-timeout', 'gpu-scan-incomplete', 'gpu-memory-unavailable', 'gpu-unified-memory'];
function issueCodes(value, allowed) {
  if (!Array.isArray(value) || value.length > 24 || value.some(code => !allowed.includes(code)) || new Set(value).size !== value.length) invalid();
  return [...value];
}

export function environmentDetail(value, input = {}, action = 'get') {
  const source = record(value), endpoint = record(source.endpoint);
  const environmentId = identifier(source.environmentId), requested = input.mode === 'create' ? input.requestId : input.environmentId;
  if (requested !== undefined && environmentId !== requested) invalid();
  const result = { environmentId, name: text(source.name, 120), revision: digest(source.revision), catalogRevision: digest(source.catalogRevision),
    local: boolean(source.local), hasRoot: boolean(source.hasRoot), hasPython: boolean(source.hasPython), hasToken: boolean(source.hasToken),
    connection: choice(source.connection, ['unchecked', 'connected', 'disconnected']), checkedAt: source.checkedAt === null ? null : timestamp(source.checkedAt),
    hasError: boolean(source.hasError), websocket: boolean(source.websocket), createdAt: text(source.createdAt, 40, { empty: true }),
    endpoint: { protocol: choice(endpoint.protocol, ['http', 'https']), port: integer(endpoint.port, 65535, 1) } };
  const expectedName = action === 'register' ? input.name : action === 'update' ? input.settings?.name : undefined;
  const expectedPort = action === 'register' ? input.port : action === 'update' ? input.settings?.port : undefined;
  if (expectedName !== undefined && result.name !== expectedName.trim() || expectedPort !== undefined && result.endpoint.port !== expectedPort) invalid();
  if (action === 'check' && result.revision !== input.expectedRevision) invalid();
  if (action === 'register' && (!result.local || !result.hasRoot || !result.hasPython || input.mode === 'create' && result.hasToken || result.endpoint.protocol !== 'http')) invalid();
  if (action === 'update' && expectedPort !== undefined && !result.local) invalid();
  return bounded(result, 4096);
}

export function environmentRemoval(value, input = {}) {
  const source = record(value), environmentId = identifier(source.environmentId);
  if (environmentId !== input.environmentId || source.removed !== true) invalid();
  return bounded({ environmentId, removed: true, catalogRevision: digest(source.catalogRevision) }, 1024);
}

export function setupInspection(value) {
  const source = record(value), installation = record(source.installation);
  return bounded({ reviewId: uuid(source.reviewId), reviewDigest: digest(source.reviewDigest), expiresAt: timestamp(source.expiresAt),
    catalogRevision: digest(source.catalogRevision), installation: {
      installationType: choice(installation.installationType, ['portable', 'venv', 'manual']),
      version: text(installation.version, 100, { empty: true }), hasPython: boolean(installation.hasPython),
      pythonSource: choice(installation.pythonSource, ['', 'explicit', 'portable', '.venv', 'venv']),
      candidateCount: integer(installation.candidateCount, 16), customNodeCount: integer(installation.customNodeCount, 512),
      customNodesTruncated: boolean(installation.customNodesTruncated), extraModelConfigCount: integer(installation.extraModelConfigCount, 2),
      scriptCount: integer(installation.scriptCount, 8), issueCodes: issueCodes(installation.issueCodes, installationIssues),
    } }, 4096);
}

export function setupSystem(value) {
  const source = record(value), cpu = record(source.cpu), memory = record(source.memory);
  if (!Array.isArray(source.gpus) || source.gpus.length > 16) invalid();
  const storage = source.storage === null ? null : record(source.storage);
  const result = { platform: choice(source.platform, ['win32', 'linux', 'darwin']), arch: text(source.arch, 40),
    cpu: { name: text(cpu.name, 240), cores: integer(cpu.cores, 65536) }, memory: { totalBytes: nullableBytes(memory.totalBytes) },
    gpus: source.gpus.map(value => { const gpu = record(value); return {
      name: text(gpu.name, 240), vendor: choice(gpu.vendor, ['nvidia', 'amd', 'intel', 'apple', 'unknown']),
      vramBytes: nullableBytes(gpu.vramBytes), driverVersion: nullableText(gpu.driverVersion, 240),
    }; }), storage: storage && { totalBytes: nullableBytes(storage.totalBytes), freeBytes: nullableBytes(storage.freeBytes) },
    issueCodes: issueCodes(source.issueCodes, systemIssues) };
  if (result.storage?.totalBytes !== null && result.storage?.freeBytes !== null && result.storage?.freeBytes > result.storage?.totalBytes) invalid();
  return bounded(result, 65536);
}
