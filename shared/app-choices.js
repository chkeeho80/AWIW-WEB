// What the person chose for the app, whichever browser it is opened in. The server keeps them (backend/app-choices.mjs);
// each browser holds a copy under the same name, so a screen reads it at once. What belongs to one screen or one
// moment (text size, the work last open, a work's own copy) is not here and stays in the browser.
export const APP_CHOICES = Object.freeze([
  'awiw.reduce-motion', 'awiw.app-update-check-on-start', 'awiw.resources-gpu',
  'awiw.reminique.star', 'awiw.star.unseen', 'awiw.composer.image.reminique.pairs',
  'awiw.director.canvas.ai.v2', 'awiw.composer.music.writer.v1', 'awiw.composer.video.moves.writer.v1',
  'awiw.music.notebook', 'awiw.canvas.boardSort', 'awiw.library-canvas.order', 'awiw.assetDelete.records', 'awiw.assetPicker.size', 'awiw.remix.model',
]);
export const CHOSEN = 'awiw:chosen';

/** Keeps a choice: here at once, and by the server (ui/data/app-choices.ts hears it). Throws when this browser keeps nothing.
 *  @param {Storage|null|undefined} storage @param {string} key @param {string} value */
export function keepChoice(storage, key, value) {
  globalThis.window?.dispatchEvent?.(new CustomEvent(CHOSEN, { detail: { key, value } }));
  storage?.setItem(key, value);
}
