import {randomUUID} from 'node:crypto';
import {promises as fs} from 'node:fs';
import {fail} from './civitai-client.mjs';
import {civitaiFileSize} from './civitai-mcp-projections.mjs';
import {pathKey, inspectDownloadDirectory, assertDownloadDirectory, downloadRegistrationRoot} from './download-routing.mjs';

export const civitaiReviewError = (message, code = 'review-required') => Object.assign(fail(409, message), {code});
export function civitaiReviewedFile(version, file) {
  const sizeBytes = civitaiFileSize(file);
  if (!file || !/^[a-f0-9]{64}$/i.test(file.hashes?.SHA256 || '') || sizeBytes === null || version.files.filter(value => value.id === file.id).length !== 1) throw civitaiReviewError('The selected file needs an unambiguous provider identity, valid SHA256 and file size.', 'file-unverified');
  return {modelId: version.modelId, versionId: version.id, fileId: file.id, filename: file.name, sha256: file.hashes.SHA256.toUpperCase(), sizeBytes,
    type: file.type, format: file.format, precision: file.precision, size: file.size};
}
export function assertCivitaiReviewedFile(review, version, file) {
  const current = civitaiReviewedFile(version, file);
  for (const field of ['modelId', 'versionId', 'fileId', 'filename', 'sha256', 'sizeBytes', 'type', 'format', 'precision', 'size']) {
    if (review[field] !== current[field]) throw civitaiReviewError('The selected provider file changed. Review it again.', 'review-stale');
  }
}

// Reviews never create directories or jobs. The existing download owner retains
// staging, credentials, integrity checks, publication and cancellation.
export function createCivitaiDownloadReviews({loadVersion, requestForDestination, resolveDownload, routingFingerprint, listSources, findAccepted, accept, clock = Date.now}) {
  const reviews = new Map(), starts = new Map();
  async function clearTarget(plan) {
    const present = await fs.lstat(plan.path).catch(error => {if (error.code === 'ENOENT') return null; throw error;});
    if (present) throw civitaiReviewError('An existing destination file will not be overwritten.', 'destination-conflict');
  }
  async function review(input, {signal}) {
    const request = requestForDestination(input), version = await loadVersion(request.versionId, {signal}); signal.throwIfAborted();
    const {file, plan} = resolveDownload(request, version), identity = civitaiReviewedFile(version, file), fingerprint = routingFingerprint();
    const directory = await inspectDownloadDirectory(plan.directory); signal.throwIfAborted();
    downloadRegistrationRoot(plan, listSources()); await clearTarget(plan); await assertDownloadDirectory(directory); signal.throwIfAborted();
    if (fingerprint !== routingFingerprint()) throw civitaiReviewError('The download routing changed. Review again.', 'review-stale');
    for (const [key, value] of reviews) if (value.expiresAt <= clock()) reviews.delete(key);
    while (reviews.size >= 128) reviews.delete(reviews.keys().next().value);
    const reviewId = randomUUID(), expiresAt = clock() + 10 * 60 * 1000, destinationId = input.destinationId || 'automatic';
    const publicReview = {reviewId, expiresAt: new Date(expiresAt).toISOString(), requiresReview: true, privatePaths: true,
      modelId: identity.modelId, versionId: identity.versionId, fileId: identity.fileId, modelName: version.modelName.slice(0, 512), versionName: version.name.slice(0, 512),
      filename: identity.filename, sha256: identity.sha256, sizeBytes: identity.sizeBytes, destinationId, sourceId: plan.sourceId || null,
      rule: plan.rule, group: plan.group, family: plan.family, destination: plan.path, sourceUrl: `https://civitai.com/models/${identity.modelId}?modelVersionId=${identity.versionId}`};
    const record = {...identity, reviewId, destinationId, request, plan, directory, fingerprint, expiresAt, publicReview}; reviews.set(reviewId, record);
    return structuredClone(publicReview);
  }
  async function start(input, {signal}) {
    signal.throwIfAborted(); const accepted = findAccepted(input.reviewId); if (accepted) return accepted;
    const previous = starts.get(input.reviewId);
    if (previous) {const result = await previous; signal.throwIfAborted(); return result;}
    const task = (async () => {
      const reviewed = reviews.get(input.reviewId);
      if (!reviewed || reviewed.expiresAt <= clock()) throw civitaiReviewError('Review the selected Civitai file again before downloading.');
      const request = requestForDestination({versionId: reviewed.versionId, fileId: reviewed.fileId, destinationId: reviewed.destinationId});
      if (reviewed.fingerprint !== routingFingerprint()) throw civitaiReviewError('The download routing changed. Review again.', 'review-stale');
      const version = await loadVersion(request.versionId, {signal}); signal.throwIfAborted();
      const {file, plan} = resolveDownload(request, version); assertCivitaiReviewedFile(reviewed, version, file);
      if (pathKey(plan.path) !== pathKey(reviewed.plan.path) || reviewed.fingerprint !== routingFingerprint()) throw civitaiReviewError('The download routing changed. Review again.', 'review-stale');
      await assertDownloadDirectory(reviewed.directory); const currentDirectory = await inspectDownloadDirectory(plan.directory); signal.throwIfAborted();
      downloadRegistrationRoot(plan, listSources()); await clearTarget(plan); await assertDownloadDirectory(currentDirectory); await assertDownloadDirectory(reviewed.directory); signal.throwIfAborted();
      if (reviewed.fingerprint !== routingFingerprint()) throw civitaiReviewError('The download routing changed. Review again.', 'review-stale');
      if (reviewed.expiresAt <= clock()) throw civitaiReviewError('Review the selected Civitai file again before downloading.');
      // Existing ancestors retain their original review identity even when
      // inspection now finds directories which were absent during that review.
      const result = accept({...request, expectedDestination: plan.path}, reviewed);
      reviews.delete(input.reviewId); return result;
    })();
    starts.set(input.reviewId, task); try {return await task;} finally {if (starts.get(input.reviewId) === task) starts.delete(input.reviewId);}
  }
  return {review, start, read({reviewId}) {
    const value=reviews.get(reviewId);
    if(!value||value.expiresAt<=clock())throw civitaiReviewError('This Civitai download review expired.');
    return structuredClone(value.publicReview);
  }};
}
