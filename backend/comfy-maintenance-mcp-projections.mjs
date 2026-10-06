import { redactSensitiveText } from './sensitive-text.mjs';
import { comfyManagementJobSummary, comfyManagementOperationSummary } from './comfy-management-mcp-projections.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const invalid = () => { throw fail(502, 'The maintenance service returned an invalid summary.'); };
const controls = /[\p{Cc}\p{Cf}]/u;
const kinds = new Set(['core-update', 'nodes-update', 'node-enable', 'node-disable', 'node-remove', 'node-restore', 'node-dependencies', 'node-registry-install']);
const states = ['available', 'current', 'ahead', 'diverged', 'unknown', 'excluded', 'failed'];
const version = value => typeof value === 'string' && value.length <= 80 && !controls.test(value) && /^[A-Za-z0-9][A-Za-z0-9.+_-]*$/.test(value) ? value : null;
const revision = value => typeof value === 'string' && value.length >= 40 && value.length <= 64 && !controls.test(value) && /^[a-f0-9]+$/.test(value) ? value : null;
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
function id(value, max = 200) {
  if (typeof value !== 'string' || !value || value.length > max || controls.test(value) || !value.isWellFormed()) invalid();
  return value;
}
function targetId(value) {
  id(value, 265);
  const name = value.startsWith('.disabled/') ? value.slice(10) : value;
  if (!name || name === '.' || name === '..' || /[\\/:]/.test(name)) invalid();
  return value;
}
function warning(value) {
  if (typeof value !== 'string') invalid();
  const clean = redactSensitiveText(value).toWellFormed().replace(/\bBasic\s+\S+/gi, 'Basic [redacted]')
    .replace(/https?:\/\/\S+/gi, '[URL]').replace(/\b[A-Za-z]:[\\/][^\s,;)]*/g, '[path]')
    .replace(/(^|\s)\/(?:[^\s/]+\/)+[^\s,;)]*/g, '$1[path]').replace(/[\p{Cc}\p{Cf}]/gu, ' ');
  let text = '', bytes = 0;
  for (const char of clean) {
    const size = Buffer.byteLength(JSON.stringify(char)) - 2;
    if (bytes + size > 768) break;
    bytes += size; text += char;
  }
  return { text, truncated: text !== clean };
}
export function comfyMaintenanceReviewSummary(plan, environmentId, { reviewDigest, selected = [], operation } = {}) {
  if (!plan || plan.environmentId !== environmentId || !kinds.has(plan.kind) || !Number.isFinite(plan.expiresAt)
    || typeof reviewDigest !== 'string' || reviewDigest.length !== 64 || !/^[a-f0-9]+$/.test(reviewDigest) || controls.test(reviewDigest)) invalid();
  let targets;
  if (plan.targets) targets = plan.targets.map(item => ({ id: targetId(item.id),
    installedVersion: version(item.installedVersion), latestVersion: version(item.latestVersion),
    installedRevision: revision(item.installedRevision || item.head), latestRevision: revision(item.latestRevision || item.commit) }));
  else if (selected.length) targets = selected.map(item => ({ id: targetId(item.id), installedVersion: version(item.version), latestVersion: null,
    installedRevision: revision(item.head), latestRevision: null }));
  else targets = [{ id: targetId(plan.nodeId || (plan.kind === 'node-dependencies' ? 'core' : plan.name)), installedVersion: null,
    latestVersion: plan.kind === 'node-registry-install' ? version(plan.version) : null, installedRevision: null, latestRevision: null }];
  if (!targets.length || targets.length > 32 || new Set(targets.map(item => item.id)).size !== targets.length) invalid();
  const sourceWarnings = plan.warnings || [];
  if (!Array.isArray(sourceWarnings)) invalid();
  const warnings = sourceWarnings.slice(0, 32).map(warning), warningsTruncated = sourceWarnings.length > 32 || warnings.some(item => item.truncated);
  return { environmentId: id(environmentId), planId: id(plan.id), reviewDigest, kind: plan.kind, state: 'reviewed',
    expiresAt: new Date(plan.expiresAt).toISOString(), reviewComplete: !warningsTruncated, targets,
    intent: { sourceChanges: plan.kind !== 'node-dependencies', dependencyChanges: plan.kind === 'node-dependencies' || plan.requiresEnvironment === true,
      runInstallScript: plan.runInstallScript === true || plan.targets?.some(item => item.runInstallScript === true) === true,
      restartRequired: true, sourceRecoveryCount: plan.targets?.length || (['node-remove', 'node-registry-install'].includes(plan.kind) ? 1 : 0),
      backupBytes: count(plan.backupBytes), backupFiles: count(plan.backupFiles), preservedRuntimeCount: plan.preservedPackages?.length || 0,
      registryPackageId: plan.kind === 'node-registry-install' ? id(plan.nodeId, 180) : null,
      registryVersion: plan.kind === 'node-registry-install' ? plan.version : null,
      archiveSha256: plan.kind === 'node-registry-install' ? plan.archiveSha256 : null,
      archiveBytes: count(plan.archiveBytes), unpackedBytes: count(plan.unpackedBytes),
      dependencyCount: plan.dependencies?.length || 0,
      requirementFileCount: (plan.requirements?.length || 0) + (plan.dependencyFiles?.length || 0) + (plan.targets || []).reduce((sum, item) => sum + (item.dependencyFiles?.length || 0), 0),
      manifestCount: (plan.manifests?.length || 0) + (plan.targets || []).reduce((sum, item) => sum + (item.manifests?.length || 0), 0) },
    warnings: warnings.map(item => item.text), warningsTruncated,
    operation: comfyManagementOperationSummary(operation || plan.operation), job: null, receiptRetainedLimit: 100 };
}
export function comfyMaintenanceReceiptSummary(job, environmentId, { replayed = false } = {}) {
  if (!job?.maintenance || !kinds.has(job.kind) || job.maintenance.review?.kind !== job.kind || job.maintenance.review?.planId !== job.planId
    || job.maintenance.review?.reviewDigest !== job.maintenance.reviewDigest || job.maintenance.review?.environmentId !== environmentId) invalid();
  comfyMaintenanceReviewResponse({ ...job.maintenance.review, state: 'accepted', job }, environmentId);
  return { environmentId: id(environmentId), planId: id(job.planId), reviewDigest: job.maintenance.reviewDigest,
    job: comfyManagementJobSummary(job, environmentId), receiptRetainedLimit: 100, replayed, cancelRequested: job.cancelRequested === true };
}
export function comfyMaintenanceCheckSummary(value, environmentId, operation) {
  if (!value || !Array.isArray(value.rows) || value.rows.length > 513 || !Number.isFinite(Date.parse(value.checkedAt))) invalid();
  const stateCounts = Object.fromEntries(states.map(state => [state, 0]));
  for (const row of value.rows) {
    id(row.id, 265);
    if (!states.includes(row.state)) invalid();
    stateCounts[row.state]++;
  }
  return { environmentId: id(environmentId), checkedAt: new Date(value.checkedAt).toISOString(), rowCount: value.rows.length,
    stateCounts, hasErrors: stateCounts.failed > 0, rowsTruncated: value.rows.length >= 513,
    operation: comfyManagementOperationSummary(operation) };
}
// Pending reviews and persisted accepted receipts use the same bounded shape.
export function comfyMaintenanceReviewResponse(value, environmentId) {
  if (!value || value.environmentId !== environmentId || !kinds.has(value.kind)
    || !['reviewed', 'accepted'].includes(value.state) || !Array.isArray(value.targets) || value.targets.length > 32
    || !Array.isArray(value.warnings) || value.warnings.length > 32 || value.receiptRetainedLimit !== 100
    || typeof value.reviewComplete !== 'boolean' || typeof value.warningsTruncated !== 'boolean'
    || value.warningsTruncated && value.reviewComplete || (value.state === 'accepted') !== Boolean(value.job)
    || !Number.isFinite(Date.parse(value.expiresAt)) || typeof value.reviewDigest !== 'string' || controls.test(value.reviewDigest)
    || !/^[a-f0-9]{64}$/.test(value.reviewDigest) || typeof value.planId !== 'string' || controls.test(value.planId)
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value.planId)) invalid();
  if (value.job && value.job.kind !== value.kind) invalid();
  const intent = value.intent;
  if (!intent || ['sourceChanges', 'dependencyChanges', 'runInstallScript', 'restartRequired'].some(key => typeof intent[key] !== 'boolean')
    || ['sourceRecoveryCount', 'backupBytes', 'backupFiles', 'preservedRuntimeCount', 'archiveBytes', 'unpackedBytes', 'dependencyCount', 'requirementFileCount', 'manifestCount'].some(key => !Number.isSafeInteger(intent[key]) || intent[key] < 0)
    || intent.sourceRecoveryCount > 32 || intent.preservedRuntimeCount > 3 || intent.archiveBytes > 128 * 1024 ** 2 || intent.unpackedBytes > 512 * 1024 ** 2
    || intent.dependencyCount > 1000 || intent.requirementFileCount > 1024 || intent.manifestCount > 32000) invalid();
  if (value.kind === 'node-registry-install') {
    if (typeof intent.registryPackageId !== 'string' || intent.registryPackageId.length > 180 || controls.test(intent.registryPackageId) || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(intent.registryPackageId)
      || typeof intent.registryVersion !== 'string' || intent.registryVersion.length > 100 || controls.test(intent.registryVersion) || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(intent.registryVersion)
      || typeof intent.archiveSha256 !== 'string' || controls.test(intent.archiveSha256) || !/^[a-f0-9]{64}$/.test(intent.archiveSha256)) invalid();
  } else if (intent.registryPackageId !== null || intent.registryVersion !== null || intent.archiveSha256 !== null || intent.archiveBytes !== 0 || intent.unpackedBytes !== 0) invalid();
  const targets = value.targets.map(item => ({ id: targetId(item.id), installedVersion: version(item.installedVersion), latestVersion: version(item.latestVersion),
    installedRevision: revision(item.installedRevision), latestRevision: revision(item.latestRevision) }));
  if (!targets.length || new Set(targets.map(item => item.id)).size !== targets.length) invalid();
  const warnings = value.warnings.map(warning);
  if (warnings.some(item => item.truncated)) invalid();
  return { environmentId: id(environmentId), planId: value.planId, reviewDigest: value.reviewDigest, kind: value.kind,
    state: value.state, expiresAt: new Date(value.expiresAt).toISOString(), reviewComplete: value.reviewComplete, targets,
    intent: { sourceChanges: intent.sourceChanges, dependencyChanges: intent.dependencyChanges, runInstallScript: intent.runInstallScript,
      restartRequired: intent.restartRequired, sourceRecoveryCount: intent.sourceRecoveryCount, backupBytes: intent.backupBytes,
      backupFiles: intent.backupFiles, preservedRuntimeCount: intent.preservedRuntimeCount,
      registryPackageId: intent.registryPackageId, registryVersion: intent.registryVersion,
      archiveSha256: intent.archiveSha256, archiveBytes: intent.archiveBytes, unpackedBytes: intent.unpackedBytes,
      dependencyCount: intent.dependencyCount, requirementFileCount: intent.requirementFileCount, manifestCount: intent.manifestCount },
    warnings: warnings.map(item => item.text), warningsTruncated: value.warningsTruncated,
    operation: comfyManagementOperationSummary(value.operation), job: value.job ? comfyManagementJobSummary({ ...value.job,
      error: value.job.hasError === true ? '[retained error]' : value.job.error }, environmentId) : null,
    receiptRetainedLimit: 100 };
}
