// A person made for a scene: faces to choose from, bare to the shoulders, and one bare upper body in the build asked for. Nobody is
// kept among the characters; the card holds the pictures.
import { fail } from './app-error.mjs';
import { EDITORS, REDRAWER } from '../shared/canvas-direct.js';
import { PICTURE_RECIPE } from '../shared/model-choice.js';
import { bodyWords, BUILDS, FACE_SIZE, faceAndBody, faceWords } from '../shared/canvas-direct-person.js';

export function planFace(card, seed, at = 0) {
  const { build: _build, ...settings } = card.settings || {}; if (!settings.prompt?.trim()) throw fail(409, 'Write who this is first.', 'canvas_no_words');
  const words = faceWords(settings.prompt, at), own = { recipeId: PICTURE_RECIPE, ...settings, ...FACE_SIZE, generation: { ...settings.generation, seed } };
  return { way: 'image', words, settings: own, body: { ...own, prompt: words } };
}
/** The bare upper body of the face the card shows. */
export function planBody(take, build, face, seed) {
  if (!BUILDS.includes(build)) throw fail(400, 'Choose a build.'); const words = bodyWords(build);
  return { way: 'edit', words, english: false, parts: [{ as: 'base', name: '', item: face }], settings: take.settings,
    body: { engine: REDRAWER, operation: 'modify', seed, steps: EDITORS[REDRAWER].steps, replacementPrompt: words, outputSize: { ...FACE_SIZE } } };
}
/** The two pictures of a person that go into a scene: the face, and the build when there is one. `file` says how a kept picture is read. */
export function personPictures(card, take) {
  if (card.characterId) { const item = row => row && { kind: 'image', assetId: row.assetId, key: row.assetId }, { face, body } = faceAndBody(card.pictures); return { item: item(face), body: item(body) }; }
  if (!take) return {}; const item = row => ({ kind: 'image', promptId: row.promptId, index: row.index, key: `${row.promptId}:${row.index}` }), body = take.bodies?.[take.build];
  return { item: item(take), body: body && item(body) };
}
