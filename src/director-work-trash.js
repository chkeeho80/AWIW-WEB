const identifier = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const deletionReviewStatuses = new Set(['review', 'applying', 'completed', 'partial', 'failed', 'interrupted', 'stale']);
const opaque = value => typeof value === 'string' && value.length > 0 && value.length <= 2048 && !/[\u0000-\u001f\u007f]/.test(value);
const deletionError = () => Object.assign(new Error('The permanent deletion state was not confirmed. Read the saved state before taking further action.'), { code: 'director_work_permanent_delete_unconfirmed' });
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
