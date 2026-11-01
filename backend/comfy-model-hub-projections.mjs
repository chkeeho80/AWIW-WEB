import {validateHubSource, hubSourceUrl} from './comfy-model-hub-hf.mjs';
// MCP summary records are deliberately allowlisted. Local installation evidence
// stays useful without exporting paths or provider error text to an AI client.
const text = (value, max = 200) => typeof value === 'string' ? value.slice(0, max) : '';
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const array = (value, max) => Array.isArray(value) ? value.slice(0, max) : [];
const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value) ? value.toLowerCase() : null;
const sourceUrl = file => {
  try { if (!/^[a-f0-9]{40}$/i.test(file.revision)) return null; return hubSourceUrl(validateHubSource(file)); } catch { return null; }
};
export function hubCatalogContextSummary(environment, inventory) {
  return {environment: {id: text(environment.id, 160), name: text(environment.name)},
    inventory: {configSource: text(inventory.configSource, 80), presetName: text(inventory.presetName), hasWarnings: Boolean(inventory.warnings?.length)}};
}
export function hubBundleSummary(bundle) {
  const availability = bundle.availability || {};
  return { id: text(bundle.id, 160), name: text(bundle.name), family: text(bundle.family, 100), role: text(bundle.role, 80),
    purposes: array(bundle.purposes, 32).filter(value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value) && value !== 'all'),
    summary: text(bundle.summary, 1000), availabilityStatus: text(bundle.availabilityStatus, 40),
    ...(bundle.runtimeAvailability?{runtimeAvailability:{scope:'application',modelId:text(bundle.runtimeAvailability.modelId,160),status:text(bundle.runtimeAvailability.status,40),ready:bundle.runtimeAvailability.ready===true,modelReady:bundle.runtimeAvailability.modelReady===true,runtimeReady:bundle.runtimeAvailability.runtimeReady===true,inSelectedEnvironment:bundle.runtimeAvailability.inSelectedEnvironment===true,verification:text(bundle.runtimeAvailability.verification,40)}}:{}),
    availability: { requiredCount: count(availability.requiredCount), verifiedCount: count(availability.verifiedCount), foundCount: count(availability.foundCount),
      missingComponentIds: array(availability.missingComponentIds, 32).map(value => text(value, 160)),
      uncheckedComponentIds: array(availability.uncheckedComponentIds, 32).map(value => text(value, 160)) } };
}
export function hubBundleDetail(bundle) {
  return { ...hubBundleSummary(bundle), components: array(bundle.components, 32).map(component => ({
    id: text(component.id, 160), label: text(component.label), role: text(component.role, 80), required: component.required !== false,
    defaultVariantId: text(component.defaultVariantId, 160), preferredVariantId: component.preferredVariantId ? text(component.preferredVariantId, 160) : null,
    availabilityStatus: text(component.availabilityStatus, 40), availableVariantIds: array(component.availableVariantIds, 32).map(value => text(value, 160)),
    variants: array(component.variants, 32).map(variant => ({ id: text(variant.id, 160), label: text(variant.label), filename: text(variant.filename, 255),
      sha256: sha(variant.sha256), sizeBytes: count(variant.sizeBytes), status: text(variant.status, 40), remoteStatus: text(variant.remoteStatus, 40),
      presetCompatible: variant.presetCompatible !== false, gated: variant.gated === true, connectionAvailable:variant.connectionAvailable===true,
      destinationId: variant.destinationId ? text(variant.destinationId, 100) : null,
      destinations: array(variant.destinations, 32).map((destination, index) => ({ id: text(destination.id, 100), role: text(component.role, 80), label: `${text(component.role, 80)} folder ${index + 1}`, configured:destination.configured!==false, routingRule:text(destination.routingRule,40) })),
      evidence: { verifiedConfigured: variant.status === 'verified', verifiedOutsideConfigured: array(variant.matches, 60000).some(value => value.match === 'sha256' && !value.configured),
        filenamePresent: array(variant.matches, 60000).some(value => value.match === 'filename' && value.configured), candidateCount: count(variant.candidateCount), hasLocalIssues: Boolean(variant.localReason) } })) })) };
}
export function hubJobSummary(job) {
  return { id: text(job.id, 160), reviewId: text(job.reviewId, 36) || null, status: text(job.status, 40), environmentId: text(job.environmentId, 160),
    environmentName: text(job.environmentName), bundleId: text(job.bundleId, 160), title: text(job.title || job.bundleTitle),
    createdAt: text(job.createdAt, 40), updatedAt: text(job.updatedAt, 40), finishedAt: job.finishedAt ? text(job.finishedAt, 40) : null,
    currentFile: job.currentFile ? text(job.currentFile, 255) : null, completedBytes: count(job.completedBytes), totalBytes: count(job.totalBytes),
    hasError: Boolean(job.error), hasWarning: Boolean(job.warning), ...(job.loaderConnection?{loaderConnection:{status:text(job.loaderConnection.status,40),restartRequired:job.loaderConnection.restartRequired===true}}:{}), ...(['builtin','aria2'].includes(job.transfer?.engine)?{transfer:{engine:job.transfer.engine,resumed:job.transfer.resumed===true},resumeAvailable:job.resumeAvailable===true}:{}), files: array(job.files, 16).map(file => ({ componentId: text(file.componentId, 160), variantId: text(file.variantId, 160),
      role: text(file.role, 80), filename: text(file.filename, 255), sha256: sha(file.sha256), sizeBytes: count(file.sizeBytes), status: text(file.status, 40), completedBytes: count(file.completedBytes) })) };
}
export function hubReviewSummary(review) {
  return { reviewId: review.reviewId, expiresAt: review.expiresAt, environmentId: text(review.environmentId, 160), environmentName: text(review.environmentName),
    bundleId: text(review.bundleId, 160), downloadSize: count(review.downloadSize), hasWarnings: Boolean(review.warnings?.length), requiresReview: true, privatePaths: true,
    files: array(review.files, 16).map(file => ({ componentId: text(file.componentId, 160), variantId: text(file.variantId, 160), role: text(file.role, 80),
      filename: text(file.filename, 255), sha256: sha(file.sha256), sizeBytes: count(file.sizeBytes), status: text(file.status, 40),
      destinationId: text(file.destinationId, 100), destination: file.destination, configured:file.configured!==false, routingRule:text(file.routingRule,40), needsLoaderConnection:file.configured===false, sourceUrl: sourceUrl(file),
      repo: text(file.repo, 200), revision: text(file.revision, 40), remoteStatus: text(file.remoteStatus, 40), checkedAt: text(file.checkedAt, 40) })) };
}
export function hubPage(items, { offset = 0, limit = 30 } = {}) {
  return { items: items.slice(offset, offset + limit), total: items.length, offset, limit, hasMore: offset + limit < items.length };
}
