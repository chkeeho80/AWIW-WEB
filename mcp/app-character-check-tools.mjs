import * as z from 'zod/v4';
import { createHttpTool, readonlyHints } from './tool-support.mjs';

// Character › face checks and deleting a character for good: the same owners as the Character screen.
// Face scores compare saved pictures with the character's chosen face on this PC (no picture leaves it); the back
// view check asks the signed-in Synavique AI, as the screen's automatic reference picking does.
const base = '/api/character-studio', enc = encodeURIComponent;
const characterId = z.uuid(), assetId = z.string().regex(/^image_[a-f0-9-]{36}$/), hex = z.string().regex(/^[a-f0-9]{64}$/);
const ids = max => z.array(assetId).min(1).max(max);
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const effect = (action, summary, confirmation = 'none') => ({ domain: 'character', action, confirmation, summary });

export function createAppCharacterCheckTools(http) {
  const tool = (name, title, description, shape, request, annotations, appEffect) => createHttpTool(http, { name: 'character_' + name, title, description, inputSchema: z.strictObject(shape), request, annotations, appEffect });
  return [
    tool('face_scores', 'Read face similarity of a character\'s pictures', 'Read how close each saved picture of one character is to its chosen face (cosine score, faces found), plus whether the local face model is ready. Scores at or above about 0.6 are the same person for front views; profile and back views score lower by nature.',
      { characterId }, input => ({ path: `${base}/face-similarity`, query: { characterId: input.characterId } }), readonlyHints, effect('face-scores', 'Read face similarity scores.')),
    tool('face_prepare', 'Prepare face similarity', 'Install the local face comparison model the first time, as the screen does before showing scores. Downloads the model once.',
      {}, () => ({ method: 'POST', path: `${base}/face-similarity/prepare`, body: {} }), { ...write, openWorldHint: true }, effect('face-prepare', 'Prepare the face comparison model.', 'required')),
    tool('face_analyze', 'Score all pictures of a character', 'Start scoring every saved picture of one character against its chosen face; read character_face_scores for the result.',
      { characterId }, input => ({ method: 'POST', path: `${base}/face-similarity/analyze`, body: { characterId: input.characterId } }), write, effect('face-analyze', 'Score the character\'s pictures.')),
    tool('face_score', 'Score chosen pictures against a character', 'Score up to eight saved pictures (for example new tries of a reference view) against one character\'s chosen face and return each score. This is how the screen picks the best try automatically; approve the best with character_reference_approve.',
      { characterId, assetIds: ids(8) }, input => ({ method: 'POST', path: `${base}/face-similarity/score`, body: input }), write, effect('face-score', 'Score pictures against the character face.')),
    tool('body_compare', 'Compare body outlines', 'Compare the body proportions (shoulder to head) of up to eight saved pictures with one base view, as the screen does for full-body tries.',
      { baseAssetId: assetId, assetIds: ids(8) }, input => ({ method: 'POST', path: `${base}/face-similarity/body`, body: input }), write, effect('body-compare', 'Compare body outlines.')),
    tool('back_judge', 'Check back view tries', 'Ask the signed-in Synavique AI whether up to four back view tries really show the back of the same person turned from the base view; returns the best try. Face scores cannot judge back views.',
      { characterId, role: z.enum(['back', 'fullbodyBack']), baseAssetId: assetId, assetIds: ids(4), provider: z.enum(['claude', 'codex']).optional() },
      input => ({ method: 'POST', path: `${base}/face-similarity/back-judge`, body: input }), { ...write, idempotentHint: false, openWorldHint: true }, effect('back-judge', 'Check back view tries.')),
    tool('delete_review', 'Review deleting a character for good', 'Prepare a ten-minute review of deleting one character permanently, as the Delete for good dialog does. The character must be in the trash first (character_lifecycle trash). With deleteGeneratedFiles true it also lists the generated pictures only this character uses; pictures other work uses are kept. Nothing is deleted yet.',
      { characterId, revision: z.number().int().min(0), deleteGeneratedFiles: z.boolean() },
      input => ({ method: 'POST', path: `${base}/characters/${enc(input.characterId)}/permanent-delete/review`, body: { revision: input.revision, deleteGeneratedFiles: input.deleteGeneratedFiles } }), { ...write, idempotentHint: false }, effect('delete-review', 'Review deleting a character for good.')),
    tool('deletion_kept', 'Read what a character deletion kept', 'After a character was deleted for good: the pictures its deletion kept that are still in the library, each with the reason (for example used-by-another-saved-work) and the saved works or characters that use it now, with the address that opens them. A deleted character with kept pictures stays in the trash until they go; delete them with asset_delete_review and asset_delete_apply if the person wants them gone too.',
      { characterId: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/) }, input => ({ method: 'GET', path: `${base}/characters/${enc(input.characterId)}/permanent-delete/kept` }), readonlyHints, effect('deletion-kept', 'Read what a character deletion kept.')),
    tool('delete_confirm', 'Delete a character for good', 'Delete one character permanently with the reviewId, nonce and planDigest of its review (and the listed generated files when the review included them). This cannot be undone; the person approves it in the app.',
      { characterId, reviewId: z.uuid(), nonce: hex, planDigest: hex },
      input => ({ method: 'POST', path: `${base}/characters/${enc(input.characterId)}/permanent-delete/confirm`, body: { reviewId: input.reviewId, nonce: input.nonce, planDigest: input.planDigest } }),
      { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }, effect('delete-confirm', 'Delete a character for good.', 'required')),
  ];
}
