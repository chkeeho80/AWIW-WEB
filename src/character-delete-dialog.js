import { createReviewedWorkDeletionDialog } from './director-work-delete-dialog.js';
import { validateDirectorWorkDeletionReview } from './director-work-trash.js';
import './locales/character-delete.js';
import { appRequestInit } from '../shared/app-request.js';

const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const error = () => Object.assign(new Error('The Character deletion receipt could not be verified.'), { code: 'character_delete_unconfirmed' });
const route = characterId => '/api/character-studio/characters/' + encodeURIComponent(characterId) + '/permanent-delete';
function validateReview(value, snapshot, confirmable = false) {
  const review = value?.review || value;
  if (review?.characterId !== snapshot.id || typeof review?.deleteGeneratedFiles !== 'boolean') throw error();
  const normalized = validateDirectorWorkDeletionReview({ ...review, workId: review.characterId, deleteMaterials: review.deleteGeneratedFiles }, {
    id: snapshot.id, revision: snapshot.revision, deleteMaterials: snapshot.deleteMaterials,
    ...(snapshot.reviewId ? { reviewId: snapshot.reviewId } : {}), confirmable,
  });
  return { ...review, expiresAt: normalized.expiresAt };
}
function validateState(value, characterId, issued) {
  const review = validateReview(value, { id: characterId, revision: issued.revision, deleteMaterials: issued.deleteGeneratedFiles, reviewId: issued.id });
  if (review.nonce !== issued.nonce || review.planDigest !== issued.planDigest) throw error();
  const operation = value?.operation;
  if (!operation) return { review, operation: null };
  if (!id(operation.id) || operation.characterId !== characterId || !['applying','completed','partial','failed','interrupted'].includes(operation.status)
    || typeof operation.characterDeleted !== 'boolean' || !Array.isArray(operation.deletedAssets) || !Array.isArray(operation.preservedAssets)
    || operation.characterDeleted && operation.status !== 'completed') throw error();
  const candidates = new Set(review.deleting.map(row => row.assetId)), seen = new Set();
  if (!Array.isArray(operation.assetResults) || operation.assetResults.some(row => {
    if (!candidates.has(row.assetId) || seen.has(row.assetId) || typeof row.metadataRemoved !== 'boolean'
      || !['confirmed','not-confirmed','unconfirmed'].includes(row.fileRemoval)) return true;
    seen.add(row.assetId); return false;
  })) throw error();
  if (operation.characterDeleted && (operation.assetResults.length !== candidates.size
    || operation.assetResults.some(row => row.fileRemoval !== 'confirmed' || !row.metadataRemoved))) throw error();
  return { review, operation };
}

/** The same reviewed-deletion UI as Director; Character owns the exact scope. */
export function createCharacterDeletionDialog({ getRoot, fetcher = (...args) => fetch(...args), isCurrent, escapeHtml } = {}) {
  const request = async (path, body) => {
    const response = await fetcher(path, appRequestInit(body));
    const value = await response.json();
    if (!response.ok) throw Object.assign(error(), { code: value?.error?.code || 'character_delete_unconfirmed',
      // (The server's own words for why, in the screen's language: a Character still on a canvas names the canvas.)
      ...(typeof value?.error?.message === 'string' ? { detail: value.error.message } : {}) });
    return value;
  };
  return createReviewedWorkDeletionDialog({ getRoot, request, isCurrent, escapeHtml, namespace:'characterDelete',
    className:'character-delete-dialog', deletedField:'characterDeleted', leftNote:'keptLeft',
    extraReasons: { 'files-not-selected':'keepChoice', 'source-used-by-other-character':'keepOtherCharacter',
      'generated-or-owned-by-another-character':'keepOtherCharacter', 'asset-record-absent':'keepUnavailable' },
    reviewDeletion: async ({ request, id: characterId, revision, deleteMaterials }) => validateReview(
      await request(route(characterId) + '/review', { revision, deleteGeneratedFiles: deleteMaterials }),
      { id: characterId, revision, deleteMaterials }, true),
    confirmDeletion: async ({ request, id: characterId, review }) => validateState(await request(route(characterId) + '/confirm', {
      reviewId: review.id, nonce: review.nonce, planDigest: review.planDigest,
    }), characterId, review),
    readDeletion: async ({ request, id: characterId, review }) => validateState(await request(route(characterId) + '/reviews/' + encodeURIComponent(review.id)), characterId, review),
  });
}
