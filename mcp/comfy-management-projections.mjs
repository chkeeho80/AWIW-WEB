// Validate the bounded read contract, then select fields again so raw UI or
// future provider properties cannot disclose commands, paths or credentials.
const invalid = () => { throw Object.assign(new Error('The Comfy management summary is unsupported.'), { statusCode: 502 }); };
const controls = /[\p{Cc}\p{Cf}]/u;
const count = value => Number.isSafeInteger(value) && value >= 0;
const opaqueId = value => typeof value === 'string' && value.length <= 200 && !controls.test(value)
  && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const packageId = value => typeof value === 'string' && value.length <= 180 && !controls.test(value)
  && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,179}$/.test(value);
const label = (value, budget) => typeof value === 'string' && !controls.test(value)
  && Buffer.byteLength(JSON.stringify(value)) - 2 <= budget;
const date = value => value === null || typeof value === 'string' && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value;
const literalVersion = value => value === null || typeof value === 'string'
  && value.length <= 80 && !controls.test(value) && /^[A-Za-z0-9][A-Za-z0-9.+_-]{0,79}$/.test(value);
const gitRevision = value => value === null || typeof value === 'string' && value.length >= 40 && value.length <= 64
  && !controls.test(value) && /^[a-f0-9]{40,64}$/.test(value);
const digest = value => typeof value === 'string' && value.length === 64 && /^[a-f0-9]{64}$/.test(value);
const statuses = ['queued', 'running', 'complete', 'failed', 'canceled', 'interrupted', 'stopped'];
const kinds = ['launch', 'install', 'node-enable', 'node-disable', 'node-remove', 'node-restore', 'node-git-install',
  'node-local-install', 'node-dependencies', 'git-update', 'core-update', 'core-restore', 'nodes-update', 'node-version', 'node-registry-install', 'diagnostic', 'console'];
const fields = (value, keys) => Object.fromEntries(keys.map(key => [key, value[key]]));
const booleans = (value, keys) => keys.every(key => typeof value?.[key] === 'boolean');

function operation(value) {
  const runtime = value?.runtime, blocker = value?.blocker;
  if (!['stopped', 'starting', 'starting-slow', 'running', 'stopping', 'failed', 'interrupted'].includes(runtime?.state)
    || typeof runtime.owned !== 'boolean' || !booleans(value, ['canReview', 'canApply'])) invalid();
  if (blocker !== null) {
    const codes = { management: 'management_busy', console: 'console_busy', runtime: 'runtime_running' };
    if (!blocker || codes[blocker.kind] !== blocker.code) invalid();
  }
  if (value.canApply !== (blocker === null) || value.canReview !== (blocker === null || blocker.kind === 'runtime')) invalid();
  return { runtime: fields(runtime, ['state', 'owned']), blocker: blocker === null ? null : fields(blocker, ['kind', 'code']),
    ...fields(value, ['canReview', 'canApply']) };
}

function core(value) {
  if (value === null) return null;
  if (value?.id !== 'core' || value.name !== 'ComfyUI' || !literalVersion(value.version)
    || !gitRevision(value.revision) || !booleans(value, ['git', 'dirty'])) invalid();
  return { ...fields(value, ['id', 'name', 'version', 'revision', 'git', 'dirty']), update: update(value.update) };
}

function update(value) {
  if (value === null) return null;
  const reasons = ['local_changes', 'not_git', 'linked_directory', 'detached_head', 'non_official_core',
    'not_tracking_origin', 'local_ahead', 'diverged', 'version_unknown', 'update_available', 'up_to_date', 'check_failed'];
  if (!['available', 'current', 'ahead', 'diverged', 'unknown', 'excluded', 'failed'].includes(value?.state)
    || !['available', 'current', 'ahead', 'diverged', 'unknown'].includes(value.availability)
    || value.reasonCode !== null && !reasons.includes(value.reasonCode)
    || !literalVersion(value.latestVersion) || !booleans(value, ['canReview', 'hasError'])
    || value.hasError !== (value.state === 'failed')) invalid();
  return fields(value, ['state', 'availability', 'reasonCode', 'latestVersion', 'canReview', 'hasError']);
}

function node(value) {
  const id = value?.id, name = typeof id === 'string' && id.startsWith('.disabled/') ? id.slice(10) : id;
  if (typeof id !== 'string' || !id || id.length > 265 || !label(id, 1590)
    || !name || name === '.' || name === '..' || /[\\/]/.test(name) || !label(value.name, 96)
    || !['registry', 'git', 'local'].includes(value.sourceKind)
    || value.registryId !== null && !packageId(value.registryId)
    || !literalVersion(value.version) || !gitRevision(value.revision)
    || !booleans(value, ['disabled', 'linked', 'conflict', 'git', 'dirty', 'textTruncated'])) invalid();
  return { ...fields(value, ['id', 'name', 'disabled', 'linked', 'conflict', 'sourceKind', 'registryId',
    'version', 'revision', 'git', 'dirty', 'textTruncated']), update: update(value.update) };
}

function component(value) {
  if (!label(value?.name, 96) || !literalVersion(value.version)
    || !['installed', 'disabled'].includes(value.status)
    || !['node-update', 'inspect', 'preserved-runtime', 'requirements'].includes(value.updateMode)
    || typeof value.textTruncated !== 'boolean') invalid();
  return fields(value, ['name', 'version', 'status', 'updateMode', 'textTruncated']);
}

export function managementRead(value, input = {}) {
  if (value?.environmentId !== input.environmentId || !opaqueId(value.environmentId)
    || typeof value.installed !== 'boolean' || value.installed !== (value.core !== null)
    || !count(value.nodeCount) || value.nodeCount > 512 || value.offset !== (input.offset ?? 0)
    || value.limit !== (input.limit ?? 30) || !Array.isArray(value.nodes)
    || value.nodes.length !== Math.min(value.limit, Math.max(0, value.nodeCount - value.offset))
    || typeof value.nodesTruncated !== 'boolean' || !Array.isArray(value.components)
    || !count(value.componentCount) || value.components.length !== Math.min(value.componentCount, 100)
    || value.componentsTruncated !== (value.componentCount > 100)) invalid();
  const end = value.offset + value.nodes.length, hasMore = end < value.nodeCount;
  if (value.hasMore !== hasMore || value.nextOffset !== (hasMore ? end : null)) invalid();
  const nodes = value.nodes.map(node), components = value.components.map(component);
  if (new Set(nodes.map(item => item.id)).size !== nodes.length) invalid();
  let check = null;
  if (value.check !== null) {
    if (!date(value.check?.checkedAt) || !count(value.check.rowCount) || value.check.rowCount > 513) invalid();
    check = fields(value.check, ['checkedAt', 'rowCount']);
  }
  return { ...fields(value, ['environmentId', 'installed', 'nodeCount', 'offset', 'limit', 'nextOffset',
    'hasMore', 'nodesTruncated', 'componentCount', 'componentsTruncated']), core: core(value.core), nodes, components,
    check, operation: operation(value.operation) };
}

function job(value, environmentId) {
  const recovery = ['preparing', 'copying', 'ready', 'retained', 'restored', 'blocked', 'not-needed'];
  const stage = value?.stage;
  if (!opaqueId(value?.id) || value.environmentId !== environmentId || !kinds.includes(value.kind)
    || !statuses.includes(value.status) || !date(value.startedAt) || !date(value.finishedAt)
    || !booleans(value, ['canCancel', 'cancelRequested', 'hasError'])
    || value.recovery !== null && !recovery.includes(value.recovery)
    || stage !== null && !['backing-up-environment', 'installing-package', 'restoring', 'restoring-version'].includes(stage)
      && !(typeof stage === 'string' && stage.length <= 80 && !controls.test(stage) && /^updating-[0-9]+-of-[0-9]+$/.test(stage))) invalid();
  return fields(value, ['id', 'environmentId', 'kind', 'status', 'startedAt', 'finishedAt',
    'canCancel', 'cancelRequested', 'hasError', 'recovery', 'stage']);
}

export function managementRelease(value) {
  if (!opaqueId(value?.environmentId) || !literalVersion(value.installedVersion) || !literalVersion(value.latestVersion)
    || typeof value.updateAvailable !== 'boolean') invalid();
  return fields(value, ['environmentId', 'installedVersion', 'latestVersion', 'updateAvailable']);
}

export function managementJobs(value, input = {}) {
  if (value?.environmentId !== input.environmentId || !opaqueId(value.environmentId)
    || value.retainedLimit !== 40 || !Array.isArray(value.jobs) || value.jobs.length > 40) invalid();
  const jobs = value.jobs.map(item => job(item, input.environmentId));
  if (new Set(jobs.map(item => item.id)).size !== jobs.length || input.status && jobs.some(item => item.status !== input.status)) invalid();
  return { environmentId: value.environmentId, jobs, retainedLimit: 40, operation: operation(value.operation) };
}

export function managementJob(value, input = {}) {
  if (value?.environmentId !== input.environmentId || !opaqueId(value.environmentId) || value.retainedLimit !== 40) invalid();
  const result = job(value.job, input.environmentId);
  if (result.id !== input.jobId) invalid();
  return { environmentId: value.environmentId, job: result, retainedLimit: 40 };
}

export function managementJobLog(value, input = {}) {
  if (value?.environmentId !== input.environmentId || !opaqueId(value.environmentId) || value.jobId !== input.jobId
    || !opaqueId(value.jobId) || !statuses.includes(value.status) || !digest(value.revision)
    || input.revision !== undefined && value.revision !== input.revision
    || value.offset !== (input.offset ?? 0) || value.limit !== (input.limit ?? 8000)
    || !count(value.totalLength) || value.totalLength > 60000 || value.offset > value.totalLength
    || typeof value.text !== 'string' || value.text.length > value.limit + 1
    || value.offset + value.text.length > value.totalLength || value.retainedLimit !== 60000
    || typeof value.retainedMayBeTruncated !== 'boolean') invalid();
  if (value.text.length === value.limit + 1 && !/[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(value.text.slice(value.limit - 1))) invalid();
  const end = value.offset + value.text.length, hasMore = end < value.totalLength;
  if (value.hasMore !== hasMore || value.nextOffset !== (hasMore ? end : null)
    || value.complete !== (!hasMore && !['queued', 'running'].includes(value.status))
    || hasMore && value.text.length === 0) invalid();
  return fields(value, ['environmentId', 'jobId', 'status', 'revision', 'offset', 'limit', 'text', 'totalLength',
    'nextOffset', 'hasMore', 'complete', 'retainedLimit', 'retainedMayBeTruncated']);
}

function registryNode(value) {
  if (!packageId(value?.id) || !label(value.name, 200) || !label(value.description, 1024)
    || typeof value.textTruncated !== 'boolean') invalid();
  let publisher = null;
  if (value.publisher !== null) {
    if (!label(value.publisher?.id, 160) || !label(value.publisher.name, 160)) invalid();
    publisher = fields(value.publisher, ['id', 'name']);
  }
  return { ...fields(value, ['id', 'name', 'description', 'textTruncated']), publisher };
}

function registryVersion(value) {
  if (typeof value?.version !== 'string' || value.version.length > 100 || controls.test(value.version) || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(value.version)
    || value.status !== null && !label(value.status, 40) || !label(value.changelog, 2048)
    || !count(value.dependencyCount) || !booleans(value, ['deprecated', 'textTruncated'])) invalid();
  return fields(value, ['version', 'status', 'deprecated', 'changelog', 'dependencyCount', 'textTruncated']);
}

export function managementRegistrySearch(value, input = {}) {
  if (value?.environmentId !== input.environmentId || !opaqueId(value.environmentId) || value.query !== input.query
    || !Array.isArray(value.nodes) || value.nodes.length > 30 || typeof value.nodesTruncated !== 'boolean'
    || value.total !== null && (!count(value.total) || value.total < value.nodes.length
      || value.total > value.nodes.length && !value.nodesTruncated)) invalid();
  const nodes = value.nodes.map(registryNode);
  if (new Set(nodes.map(item => item.id)).size !== nodes.length) invalid();
  return { environmentId: value.environmentId, query: value.query, nodes, total: value.total, nodesTruncated: value.nodesTruncated };
}

export function managementRegistryPackage(value, input = {}) {
  if (value?.environmentId !== input.environmentId || !opaqueId(value.environmentId)
    || !Array.isArray(value.versions) || !count(value.versionCount)
    || value.versions.length !== Math.min(value.versionCount, 100) || value.versionsTruncated !== (value.versionCount > 100)
    || !Array.isArray(value.includedNodes) || !count(value.includedNodeCount)
    || value.includedNodes.length !== Math.min(value.includedNodeCount, 100)
    || value.includedNodesTruncated !== (value.includedNodeCount >= 100)
    || typeof value.includedNodesUnavailable !== 'boolean') invalid();
  const result = registryNode(value.package), versions = value.versions.map(registryVersion);
  if (result.id !== input.packageId || new Set(versions.map(item => item.version)).size !== versions.length) invalid();
  const selectedVersion = value.selectedVersion === null ? null : registryVersion(value.selectedVersion);
  if (input.version === undefined ? selectedVersion !== null : selectedVersion?.version !== input.version) invalid();
  const includedNodes = value.includedNodes.map(item => {
    if (!label(item?.name, 200) || !label(item.displayName, 200) || typeof item.textTruncated !== 'boolean') invalid();
    return fields(item, ['name', 'displayName', 'textTruncated']);
  });
  return { environmentId: value.environmentId, package: result, versions, selectedVersion, includedNodes,
    ...fields(value, ['versionCount', 'versionsTruncated', 'includedNodeCount', 'includedNodesTruncated', 'includedNodesUnavailable']) };
}
