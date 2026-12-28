import { managementJob } from './comfy-management-projections.mjs';

// Check identity and completeness before selecting fields. Future owner fields
// must not expose paths, commands, provider addresses or raw process errors.
const invalid = () => { throw Object.assign(new Error('The Comfy maintenance summary is unsupported.'), { statusCode: 502 }); };
const controls = /[\p{Cc}\p{Cf}]/u;
const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : invalid();
const fields = (value, keys) => Object.fromEntries(keys.map(key => [key, value[key]]));
const integer = (value, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= 0 && value <= max ? value : invalid();
const boolean = value => typeof value === 'boolean' ? value : invalid();
const exact = (value, max, pattern) => typeof value === 'string' && value.length <= max && value.isWellFormed()
  && !controls.test(value) && pattern.test(value) ? value : invalid();
const opaqueId = value => exact(value, 200, /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const uuid = value => exact(value, 36, /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const digest = value => exact(value, 64, /^[a-f0-9]{64}$/);
const packageId = value => exact(value, 180, /^[A-Za-z0-9][A-Za-z0-9_.-]{0,179}$/);
const semver = value => exact(value, 100, /^[0-9]+\.[0-9]+\.[0-9]+$/);
const version = value => value === null ? null : exact(value, 80, /^[A-Za-z0-9][A-Za-z0-9.+_-]{0,79}$/);
const revision = value => value === null ? null : exact(value, 64, /^[a-f0-9]{40,64}$/);
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value ? value : invalid();
const choice = (value, options) => options.includes(value) ? value : invalid();
const text = (value, budget) => typeof value === 'string' && value.isWellFormed() && !controls.test(value)
  && Buffer.byteLength(JSON.stringify(value)) - 2 <= budget ? value : invalid();
const kinds = ['core-update', 'nodes-update', 'node-enable', 'node-disable', 'node-remove', 'node-restore', 'node-dependencies', 'node-registry-install'];

function nodeId(value) {
  if (typeof value !== 'string' || !value || value.length > 265 || !value.isWellFormed() || controls.test(value)) invalid();
  const name = value.startsWith('.disabled/') ? value.slice(10) : value;
  if (!name || name === '.' || name === '..' || /[\\/:]/.test(name)) invalid();
  return value;
}

function identity(value, input) {
  const environmentId = opaqueId(value.environmentId), planId = uuid(value.planId), reviewDigest = digest(value.reviewDigest);
  if (environmentId !== input.environmentId || input.planId !== undefined && planId !== input.planId
    || input.reviewDigest !== undefined && reviewDigest !== input.reviewDigest || value.receiptRetainedLimit !== 100) invalid();
  return { environmentId, planId, reviewDigest, receiptRetainedLimit: 100 };
}

function operation(value) {
  const source = record(value), runtime = record(source.runtime);
  const state = choice(runtime.state, ['stopped', 'starting', 'starting-slow', 'running', 'stopping', 'failed', 'interrupted']);
  const owned = boolean(runtime.owned), canReview = boolean(source.canReview), canApply = boolean(source.canApply);
  let blocker = null;
  if (source.blocker !== null) {
    const item = record(source.blocker), codes = { management: 'management_busy', console: 'console_busy', runtime: 'runtime_running' };
    if (codes[item.kind] !== item.code) invalid();
    blocker = fields(item, ['kind', 'code']);
  }
  if (canApply !== (blocker === null) || canReview !== (blocker === null || blocker.kind === 'runtime')) invalid();
  return { runtime: { state, owned }, blocker, canReview, canApply };
}

function boundJob(value, environmentId, expectedJobId) {
  const source = record(value), jobId = opaqueId(source.id);
  if (expectedJobId !== undefined && jobId !== expectedJobId || !kinds.includes(source.kind)) invalid();
  return managementJob({ environmentId, job: source, retainedLimit: 40 }, { environmentId, jobId }).job;
}

function intent(value) {
  const source = record(value);
  const result = Object.fromEntries(['sourceChanges', 'dependencyChanges', 'runInstallScript', 'restartRequired']
    .map(key => [key, boolean(source[key])]));
  Object.assign(result, { sourceRecoveryCount: integer(source.sourceRecoveryCount, 32), backupBytes: integer(source.backupBytes),
    backupFiles: integer(source.backupFiles), preservedRuntimeCount: integer(source.preservedRuntimeCount, 3),
    registryPackageId: source.registryPackageId === null ? null : packageId(source.registryPackageId),
    registryVersion: source.registryVersion === null ? null : semver(source.registryVersion),
    archiveSha256: source.archiveSha256 === null ? null : digest(source.archiveSha256),
    archiveBytes: integer(source.archiveBytes, 128 * 1024 ** 2), unpackedBytes: integer(source.unpackedBytes, 512 * 1024 ** 2),
    dependencyCount: integer(source.dependencyCount, 1000), requirementFileCount: integer(source.requirementFileCount, 1024),
    manifestCount: integer(source.manifestCount, 32000) });
  if ((result.registryPackageId === null) !== (result.registryVersion === null)) invalid();
  return result;
}

function target(value) {
  const source = record(value);
  return { id: nodeId(source.id), installedVersion: version(source.installedVersion), latestVersion: version(source.latestVersion),
    installedRevision: revision(source.installedRevision), latestRevision: revision(source.latestRevision) };
}

function selectedTargets(targets, reviewedIntent, kind, input) {
  if (kind === 'core-update' && (targets.length !== 1 || targets[0].id !== 'core')) invalid();
  if (kind === 'node-dependencies' && (targets.length !== 1 || input.kind !== undefined && targets[0].id !== (input.nodeId ?? 'core'))) invalid();
  if (['node-enable', 'node-disable', 'node-remove', 'node-restore'].includes(kind) && targets.length !== 1) invalid();
  if (['node-enable', 'node-disable', 'node-remove'].includes(kind) && input.kind !== undefined && targets[0].id !== input.nodeId) invalid();
  if (kind === 'nodes-update' && input.kind !== undefined
    && (targets.length !== input.nodeIds.length || targets.some(item => !input.nodeIds.includes(item.id)))) invalid();
  if (kind === 'node-registry-install') {
    if (targets.length !== 1 || reviewedIntent.registryPackageId === null || reviewedIntent.archiveSha256 === null
      || targets[0].id !== reviewedIntent.registryPackageId
      || input.kind !== undefined && (reviewedIntent.registryPackageId !== input.packageId || reviewedIntent.registryVersion !== input.version)) invalid();
  } else if (reviewedIntent.registryPackageId !== null || reviewedIntent.archiveSha256 !== null
    || reviewedIntent.archiveBytes !== 0 || reviewedIntent.unpackedBytes !== 0 || reviewedIntent.dependencyCount !== 0) invalid();
  if (input.kind !== undefined && reviewedIntent.runInstallScript && input.runInstallScript !== true) invalid();
}

export function maintenanceReview(value, input = {}) {
  const source = record(value), identityFields = identity(source, input), kind = choice(source.kind, kinds);
  if (input.kind !== undefined && kind !== input.kind || !Array.isArray(source.targets) || !source.targets.length || source.targets.length > 32
    || !Array.isArray(source.warnings) || source.warnings.length > 32) invalid();
  const targets = source.targets.map(target), reviewedIntent = intent(source.intent);
  if (new Set(targets.map(item => item.id)).size !== targets.length) invalid();
  selectedTargets(targets, reviewedIntent, kind, input);
  const warnings = source.warnings.map(value => text(value, 768)), warningsTruncated = boolean(source.warningsTruncated);
  const reviewComplete = boolean(source.reviewComplete);
  if (warningsTruncated && reviewComplete) invalid();
  const state = choice(source.state, ['reviewed', 'accepted']);
  const job = source.job === null ? null : boundJob(source.job, identityFields.environmentId);
  if ((state === 'accepted') !== (job !== null) || job !== null && job.kind !== kind) invalid();
  return { ...identityFields, kind, state, expiresAt: timestamp(source.expiresAt), reviewComplete,
    targets, intent: reviewedIntent, warnings, warningsTruncated, operation: operation(source.operation), job };
}

export function maintenanceAction(value, input = {}) {
  const source = record(value), identityFields = identity(source, input), job = boundJob(source.job, identityFields.environmentId, input.jobId);
  const cancelRequested = boolean(source.cancelRequested);
  if (cancelRequested !== job.cancelRequested) invalid();
  return { ...identityFields, job, replayed: boolean(source.replayed), cancelRequested };
}

export function maintenanceUpdateCheck(value, input = {}) {
  const source = record(value), environmentId = opaqueId(source.environmentId), rowCount = integer(source.rowCount, 513);
  if (environmentId !== input.environmentId) invalid();
  const counts = record(source.stateCounts), stateCounts = Object.fromEntries(['available', 'current', 'ahead', 'diverged', 'unknown', 'excluded', 'failed']
    .map(state => [state, integer(counts[state], 513)]));
  const hasErrors = boolean(source.hasErrors), rowsTruncated = boolean(source.rowsTruncated);
  if (Object.values(stateCounts).reduce((sum, count) => sum + count, 0) !== rowCount
    || hasErrors !== (stateCounts.failed > 0) || rowsTruncated !== (rowCount === 513)) invalid();
  return { environmentId, checkedAt: timestamp(source.checkedAt), rowCount, stateCounts, hasErrors, rowsTruncated,
    operation: operation(source.operation) };
}

/** ComfyUI's own version (…/core) without addresses, output or raw errors; an accepted change answers with its state alone. */
export function coreVersion(value, input = {}) {
  const source = record(value), plain = item => typeof item === 'string' && item ? text(item, 200) : null, whole = item => Number.isFinite(item) && item >= 0 ? Math.round(item) : null;
  const care = source.care === null || source.care === undefined ? null : record(source.care);
  const change = care && (care.action !== 'core' ? { action: 'custom-nodes', step: plain(care.step), finished: Boolean(care.finishedAt) } : {
    action: care.way === 'back' ? 'back' : 'update', from: plain(care.from), to: plain(care.to), step: plain(care.step), finished: Boolean(care.finishedAt), canCancel: care.cancelable === true,
    outcome: plain(care.outcome), failedAt: plain(care.failedAt), startedAgain: typeof care.started === 'boolean' ? care.started : null,
    packsNotUp: (Array.isArray(care.lacking) ? care.lacking : []).slice(0, 200).map(pack => ({ name: plain(pack.name), workflows: Array.isArray(pack.flows) ? pack.flows.length : 0 })) });
  if (!('installed' in source)) return { environmentId: input.environmentId, change };
  return { environmentId: input.environmentId, installed: plain(source.installed), latest: plain(source.latest), updateAvailable: source.available === true, latestUnread: Boolean(source.unread),
    previous: source.previous ? { version: plain(source.previous.version), packsChangedSince: (source.previous.since || []).slice(0, 200).map(plain) } : null, usualSeconds: whole(source.typicalSeconds), change };
}
