const identifier = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;

// Both work views use the existing revision-checked Director owner. Moving a
// work to Trash never calls any asset or media-file deletion endpoint.
export async function mutateDirectorWorkTrash({ request, id, revision, deleted } = {}) {
  if (typeof request !== 'function' || !identifier.test(id || '') || !Number.isSafeInteger(revision) || revision < 0 || typeof deleted !== 'boolean')
    throw new TypeError('Choose a saved work and its current revision.');
  const result = await request(`/api/director/projects/${encodeURIComponent(id)}/${deleted ? 'delete' : 'restore'}`, { revision });
  const project = result?.project || result;
  if (project?.id !== id || !Number.isSafeInteger(project.revision) || project.revision < revision
    || (deleted ? typeof project.deletedAt !== 'string' || !Number.isFinite(Date.parse(project.deletedAt)) : project.deletedAt !== null)) {
    const error = new Error('The work change was not confirmed. Refresh its saved state before trying again.');
    error.code = 'director_work_trash_unconfirmed';
    throw error;
  }
  return project;
}

const deletionReviewStatuses = new Set(['review', 'applying', 'completed', 'partial', 'failed', 'interrupted', 'stale']);
const deletionOperationStatuses = new Set(['applying', 'completed', 'partial', 'failed', 'interrupted']);
const deletionAssetStatuses = new Set(['review', 'applying', 'completed', 'partial', 'failed', 'interrupted', 'unconfirmed']);
const opaque = value => typeof value === 'string' && value.length > 0 && value.length <= 2048 && !/[\u0000-\u001f\u007f]/.test(value);
const deletionError = () => Object.assign(new Error('The permanent deletion state was not confirmed. Read the saved state before taking further action.'), { code: 'director_work_permanent_delete_unconfirmed' });
const target = (request, id, revision) => {
  if (typeof request !== 'function' || !identifier.test(id || '') || !Number.isSafeInteger(revision) || revision < 0) throw new TypeError('Choose a saved work and its current revision.');
};
const fileList = value => Array.isArray(value) && value.every(item => item && typeof item.name === 'string' && typeof item.role === 'string' && (item.assetId == null || identifier.test(item.assetId)));

export function validateDirectorWorkDeletionReview(value, { id, revision, deleteMaterials, reviewId, confirmable = false, now = Date.now() } = {}) {
  const review = value?.review || value;
  const expiresAt = typeof review?.expiresAt === 'number' ? review.expiresAt : Date.parse(review?.expiresAt);
  if (!review || !identifier.test(review.id || '') || review.workId !== id || review.revision !== revision
    || typeof deleteMaterials !== 'boolean' || review.deleteMaterials !== deleteMaterials || reviewId && review.id !== reviewId
    || !opaque(review.nonce) || !opaque(review.planDigest) || !Number.isFinite(expiresAt) || !Number.isFinite(new Date(expiresAt).getTime())
    || !deletionReviewStatuses.has(review.status) || !fileList(review.deleting) || !fileList(review.preserved)
    || confirmable && (review.status !== 'review' || expiresAt <= now)) throw deletionError();
  return { ...review, expiresAt: new Date(expiresAt).toISOString() };
}

// Reviews and status reads never delete files. Only the exact server-issued
// review, nonce and digest can be sent to the permanent confirmation owner.
export async function reviewDirectorWorkDeletion({ request, id, revision, deleteMaterials = true } = {}) {
  target(request, id, revision);
  if (typeof deleteMaterials !== 'boolean') throw new TypeError('Choose whether to delete this work’s intermediate materials.');
  const result = await request(`/api/director/projects/${encodeURIComponent(id)}/permanent-delete/review`, { revision, deleteMaterials });
  return validateDirectorWorkDeletionReview(result, { id, revision, deleteMaterials, confirmable: true });
}

export async function readDirectorWorkDeletion({ request, id, review } = {}) {
  target(request, id, review?.revision);
  validateDirectorWorkDeletionReview(review, { id, revision: review.revision, deleteMaterials: review.deleteMaterials });
  const result = await request(`/api/director/projects/${encodeURIComponent(id)}/permanent-delete/reviews/${encodeURIComponent(review.id)}`);
  return validateDeletionState(result, { id, review });
}

function validateDeletionState(result, { id, review }) {
  const current = validateDirectorWorkDeletionReview(result, { id, revision: review.revision, deleteMaterials: review.deleteMaterials, reviewId: review.id });
  if (current.nonce !== review.nonce || current.planDigest !== review.planDigest) throw deletionError();
  const operation = result?.operation;
  if (operation && (!identifier.test(operation.id || '') || operation.workId !== id || !deletionOperationStatuses.has(operation.status)
    || typeof operation.workDeleted !== 'boolean' || !fileList(operation.deletedAssets) || !fileList(operation.preservedAssets)
    || operation.workDeleted && operation.status !== 'completed')) throw deletionError();
  if (operation?.assetResults !== undefined) {
    const candidates = new Set(current.deleting.map(item => item.assetId)), seen = new Set();
    if (!Array.isArray(operation.assetResults) || operation.assetResults.some(item => {
      if (!item || !candidates.has(item.assetId) || seen.has(item.assetId) || !deletionAssetStatuses.has(item.status)
        || !['confirmed', 'not-confirmed', 'unconfirmed'].includes(item.fileRemoval) || typeof item.metadataRemoved !== 'boolean'
        || item.name !== undefined && typeof item.name !== 'string') return true;
      seen.add(item.assetId); return false;
    })) throw deletionError();
    return { review: current, operation: { ...operation, assetResults: operation.assetResults.map(item => ({ assetId: item.assetId,
      ...(item.name !== undefined ? { name: item.name } : {}), status: item.status, fileRemoval: item.fileRemoval, metadataRemoved: item.metadataRemoved })) } };
  }
  return { review: current, operation: operation || null };
}

export async function confirmDirectorWorkDeletion({ request, id, review } = {}) {
  target(request, id, review?.revision);
  validateDirectorWorkDeletionReview(review, { id, revision: review.revision, deleteMaterials: review.deleteMaterials, confirmable: true });
  const result = await request(`/api/director/projects/${encodeURIComponent(id)}/permanent-delete/confirm`, { reviewId: review.id, nonce: review.nonce, planDigest: review.planDigest });
  return validateDeletionState(result, { id, review });
}
