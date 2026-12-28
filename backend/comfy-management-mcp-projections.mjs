import { createHash } from 'node:crypto';
import { redactSensitiveText } from './sensitive-text.mjs';
import { fail } from './app-error.mjs';

const invalid = () => { throw fail(502, 'The management service returned an invalid summary.'); };
const controls = /[\p{Cc}\p{Cf}]/u;
const registryIdPattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,179}$/;
const statuses = new Set(['queued', 'running', 'complete', 'failed', 'canceled', 'interrupted', 'stopped']);
const kinds = new Set(['launch', 'install', 'node-enable', 'node-disable', 'node-remove', 'node-restore',
  'node-git-install', 'node-local-install', 'node-dependencies', 'git-update', 'core-update', 'core-restore',
  'nodes-update', 'node-version', 'node-registry-install', 'diagnostic', 'console']);
const updateStates = new Set(['available', 'current', 'ahead', 'diverged', 'unknown', 'excluded', 'failed']);
const availabilityStates = new Set(['available', 'current', 'ahead', 'diverged', 'unknown']);
const reasons = new Set(['local_changes', 'not_git', 'git_metadata_invalid', 'git_unavailable', 'git_inspection_failed', 'linked_directory', 'detached_head', 'non_official_core',
  'not_tracking_origin', 'local_ahead', 'diverged', 'version_unknown', 'update_available', 'up_to_date', 'check_failed', 'registry_version']);

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value;
}

function exactId(value, maximum = 200) {
  if (typeof value !== 'string' || !value || value.length > maximum || controls.test(value)) invalid();
  return value;
}

function opaqueId(value) {
  exactId(value);
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value)) invalid();
  return value;
}

function nodeId(value) {
  exactId(value, 265);
  const name = value.startsWith('.disabled/') ? value.slice(10) : value;
  if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) invalid();
  return value;
}

function registryId(value) {
  exactId(value, 180);
  if (!registryIdPattern.test(value)) invalid();
  return value;
}

function scrub(value) {
  return redactSensitiveText(value)
    .replace(/(\bhttps?:\/\/)[^/\s@]+@/gi, '$1[redacted]@')
    .replace(/\bBasic\s+\S+/gi, 'Basic [redacted]');
}

// Budgets count the bytes JSON actually sends, including escaped code units.
// Labels may be shortened; IDs and version selectors are never shortened.
function text(value, budget) {
  const original = typeof value === 'string' ? value : '';
  const clean = scrub(original).replace(/[\p{Cc}\p{Cf}]/gu, ' ');
  let output = '', bytes = 0;
  for (const character of clean) {
    const cost = Buffer.byteLength(JSON.stringify(character)) - 2;
    if (bytes + cost > budget) break;
    output += character;
    bytes += cost;
  }
  return { value: output, truncated: output !== original };
}

function version(value) {
  return typeof value === 'string' && value.length <= 80 && /^[A-Za-z0-9][A-Za-z0-9.+_-]*$/.test(value)
    && !controls.test(value) ? value : null;
}

function revision(value) {
  return typeof value === 'string' && value.length >= 40 && value.length <= 64
    && !controls.test(value) && /^[a-f0-9]+$/.test(value) ? value : null;
}

function date(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) invalid();
  return new Date(value).toISOString();
}

function count(value) {
  if (!Number.isSafeInteger(value) || value < 0) invalid();
  return value;
}

export function comfyManagementOperationSummary(value) {
  const source = object(value), runtime = object(source.runtime);
  if (!['stopped', 'starting', 'starting-slow', 'running', 'stopping', 'failed', 'interrupted'].includes(runtime.state)) invalid();
  let blocker = null;
  if (source.blocker) {
    const item = object(source.blocker), codes = { management: 'management_busy', console: 'console_busy', runtime: 'runtime_running' };
    // Browser update readiness distinguishes safe managed stopping from work
    // that must finish first. Preserve the bounded MCP contract: these exact
    // stop-update reasons are still an unavailable running-runtime prerequisite.
    // Unknown kinds/codes remain invalid instead of silently widening the API.
    const runtimeUpdateReasons = new Set(['runtime_unowned', 'runtime_transition', 'runtime_changed', 'update_readiness_unavailable']);
    const normalized = item.kind === 'runtime' && runtimeUpdateReasons.has(item.code)
      || item.kind === 'generation' && item.code === 'generation_busy'
      ? { kind: 'runtime', code: 'runtime_running' } : { kind: item.kind, code: item.code };
    if (codes[normalized.kind] !== normalized.code) invalid();
    blocker = normalized;
  }
  return { runtime: { state: runtime.state, owned: runtime.owned === true }, blocker,
    canReview: source.canReview === true, canApply: source.canApply === true };
}

function updateSummary(value) {
  if (!value) return null;
  const item = object(value);
  if (!updateStates.has(item.state) || !availabilityStates.has(item.availability)) invalid();
  return { state: item.state, availability: item.availability,
    reasonCode: reasons.has(item.reasonCode) ? item.reasonCode : null,
    latestVersion: version(item.latestVersion), canReview: item.canReview === true,
    hasError: item.state === 'failed' };
}

export function comfyManagementInventorySummary(value, environmentId, { offset = 0, limit = 30 } = {}) {
  const source = object(value);
  if (!Array.isArray(source.nodes) || source.nodes.length > 512) invalid();
  const components = source.components ?? [];
  if (!Array.isArray(components)) invalid();
  const rows = source.check?.rows ?? [];
  if (!Array.isArray(rows) || rows.length > 513) invalid();
  const updates = new Map(rows.map(item => [item.id, item]));
  const core = source.core ? { id: 'core', name: 'ComfyUI', version: version(source.core.version),
    revision: revision(source.core.head), git: source.core.git === true, dirty: source.core.dirty === true,
    update: updateSummary(updates.get('core')) } : null;
  const nodes = source.nodes.slice(offset, offset + limit).map(value => {
    const item = object(value), name = text(item.name, 96);
    if (!['registry', 'git', 'local'].includes(item.sourceKind)) invalid();
    return { id: nodeId(item.id), name: name.value, disabled: item.disabled === true,
      linked: item.linked === true, conflict: item.conflict === true, sourceKind: item.sourceKind,
      registryId: typeof item.registryId === 'string' && registryIdPattern.test(item.registryId)
        && !controls.test(item.registryId) ? item.registryId : null,
      version: version(item.version), revision: revision(item.head), git: item.git === true,
      dirty: item.dirty === true, update: updateSummary(updates.get(item.id)), textTruncated: name.truncated };
  });
  const projectedComponents = components.slice(0, 100).map(value => {
    const item = object(value), name = text(item.name, 96);
    if (!['installed', 'disabled'].includes(item.status)
      || !['node-update', 'inspect', 'preserved-runtime', 'requirements'].includes(item.updateMode)) invalid();
    return { name: name.value, version: version(item.version), status: item.status,
      updateMode: item.updateMode, textTruncated: name.truncated };
  });
  const hasMore = offset + nodes.length < source.nodes.length;
  return { environmentId: opaqueId(environmentId), installed: core !== null, core, nodes,
    nodeCount: source.nodes.length, offset, limit, nextOffset: hasMore ? offset + nodes.length : null,
    hasMore, nodesTruncated: source.truncated === true,
    components: projectedComponents, componentCount: components.length, componentsTruncated: components.length > 100,
    check: source.check ? { checkedAt: date(source.check.checkedAt), rowCount: rows.length } : null,
    operation: comfyManagementOperationSummary(source.operation) };
}

export function comfyManagementJobSummary(value, environmentId) {
  const source = object(value);
  if (source.environmentId !== environmentId || !statuses.has(source.status) || !kinds.has(source.kind)) invalid();
  const recovery = ['preparing', 'copying', 'ready', 'retained', 'restored', 'blocked', 'not-needed'].includes(source.recovery)
    ? source.recovery : null;
  const stage = ['backing-up-environment', 'installing-package', 'restoring', 'restoring-version'].includes(source.stage)
    || typeof source.stage === 'string' && /^updating-[0-9]+-of-[0-9]+$/.test(source.stage)
      && source.stage.length <= 80 && !controls.test(source.stage) ? source.stage : null;
  return { id: opaqueId(source.id), environmentId: opaqueId(environmentId), kind: source.kind,
    status: source.status, startedAt: date(source.startedAt), finishedAt: date(source.finishedAt),
    canCancel: source.canCancel === true && ['running', 'queued'].includes(source.status), cancelRequested: source.cancelRequested === true,
    hasError: Boolean(source.error), recovery, stage };
}

export function comfyManagementJobsSummary(value, environmentId, status) {
  const source = object(value);
  if (!Array.isArray(source.jobs) || source.jobs.length > 40) invalid();
  const all = source.jobs.map(item => comfyManagementJobSummary(item, environmentId));
  if (new Set(all.map(item => item.id)).size !== all.length) invalid();
  return { environmentId: opaqueId(environmentId), jobs: status ? all.filter(item => item.status === status) : all,
    retainedLimit: 40, operation: comfyManagementOperationSummary(source.operation) };
}

export function comfyManagementJobLogSummary(job, environmentId, { offset = 0, limit = 8000, revision: pin } = {}) {
  const summary = comfyManagementJobSummary(job, environmentId);
  if (typeof job.output !== 'string' || job.output.length > 60000) invalid();
  const redacted = scrub(job.output).toWellFormed();
  let retainedStart = Math.max(0, redacted.length - 60000);
  if (retainedStart > 0 && /[\uD800-\uDBFF]/.test(redacted[retainedStart - 1])
    && /[\uDC00-\uDFFF]/.test(redacted[retainedStart])) retainedStart++;
  const output = redacted.slice(retainedStart), digest = createHash('sha256').update(output).digest('hex');
  if (pin && pin !== digest) throw fail(409, 'The retained job log changed. Read it again from offset zero.');
  if (offset > output.length) throw fail(409, 'The retained job log changed or this offset is no longer available.');
  const splitPair = at => at > 0 && at < output.length
    && /[\uD800-\uDBFF]/.test(output[at - 1]) && /[\uDC00-\uDFFF]/.test(output[at]);
  if (splitPair(offset)) throw fail(409, 'Choose the next offset returned by the previous log page.');
  let end = Math.min(output.length, offset + limit);
  if (splitPair(end)) end++;
  const hasMore = end < output.length;
  return { environmentId: summary.environmentId, jobId: summary.id, status: summary.status, revision: digest,
    offset, limit, text: output.slice(offset, end), totalLength: output.length,
    nextOffset: hasMore ? end : null, hasMore, complete: !hasMore && !['queued', 'running'].includes(summary.status),
    retainedLimit: 60000, retainedMayBeTruncated: job.output.length >= 60000 || retainedStart > 0 };
}

function registryNodeSummary(value) {
  const source = object(value), name = text(source.name, 200), description = text(source.description, 1024);
  let publisher = null, publisherTruncated = false;
  if (typeof source.publisher === 'string') {
    const id = text(source.publisher, 160);
    publisher = { id: id.value, name: '' };
    publisherTruncated = id.truncated;
  } else if (source.publisher !== undefined && source.publisher !== null) {
    const item = object(source.publisher), id = text(item.id, 160), name = text(item.name, 160);
    publisher = { id: id.value, name: name.value };
    publisherTruncated = id.truncated || name.truncated;
  }
  return { id: registryId(source.id), name: name.value, description: description.value, publisher,
    textTruncated: name.truncated || description.truncated || publisherTruncated };
}

function registryVersionSummary(value) {
  const source = object(value);
  if (typeof source.version !== 'string' || source.version.length > 100
    || controls.test(source.version) || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(source.version)) invalid();
  const status = text(source.status, 40), changelog = text(source.changelog, 2048);
  if (source.dependencies !== undefined && !Array.isArray(source.dependencies)) invalid();
  return { version: source.version, status: source.status === undefined || source.status === null ? null : status.value,
    deprecated: source.deprecated === true, changelog: changelog.value,
    dependencyCount: source.dependencies?.length ?? 0, textTruncated: status.truncated || changelog.truncated };
}

export function comfyRegistrySearchSummary(value, environmentId, query) {
  const source = object(value);
  if (!Array.isArray(source.nodes)) invalid();
  const nodes = source.nodes.slice(0, 30).map(registryNodeSummary);
  if (new Set(nodes.map(item => item.id)).size !== nodes.length) invalid();
  const total = source.total === undefined || source.total === null ? null : count(source.total);
  if (total !== null && total < source.nodes.length) invalid();
  return { environmentId: opaqueId(environmentId), query, nodes, total,
    nodesTruncated: source.nodes.length > 30 || total !== null && total > nodes.length };
}

export function comfyRegistryPackageSummary(value, environmentId, packageId, selectedVersion) {
  const source = object(value), node = registryNodeSummary(source.node);
  if (node.id !== packageId) invalid();
  const versions = source.versions ?? [], included = source.includedNodes ?? [];
  if (!Array.isArray(versions) || !Array.isArray(included)) invalid();
  const selected = source.version ? registryVersionSummary(source.version) : null;
  if (selectedVersion ? selected?.version !== selectedVersion : selected !== null) invalid();
  const projectedVersions = versions.slice(0, 100).map(registryVersionSummary);
  if (new Set(projectedVersions.map(item => item.version)).size !== projectedVersions.length) invalid();
  const includedNodes = included.slice(0, 100).map(value => {
    const item = object(value), name = text(item.name ?? item.comfy_node_name ?? item.id, 200),
      displayName = text(item.display_name ?? item.name ?? item.comfy_node_name ?? item.id, 200);
    return { name: name.value, displayName: displayName.value, textTruncated: name.truncated || displayName.truncated };
  });
  return { environmentId: opaqueId(environmentId), package: node, versions: projectedVersions,
    versionCount: versions.length, versionsTruncated: versions.length > 100, selectedVersion: selected,
    includedNodes, includedNodeCount: included.length, includedNodesTruncated: included.length >= 100,
    includedNodesUnavailable: source.includedNodesUnavailable === true };
}
