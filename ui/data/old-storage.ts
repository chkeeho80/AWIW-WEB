// What features that are gone left in this browser. A browser cannot be reached from outside, so each clears its own when
// AWIW opens. When a feature that kept something here is removed, its names are added.
const NAMES = new Set([
  'awiw.theme', 'awiw.sidebar-collapsed', 'awiw.mv2', 'awiw.synavique.view.v1', 'awiw.director.canvas.ai', 'awiw.director.canvas.chat',
  'awiw.canvas.timelineLanes', 'awiw.canvas.timelineHeight', 'awiw.canvas.soundHeight',
  'awiw.composer.film.v1', 'awiw.composer.music-video.v1', 'awiw.composer.motion.v1', 'awiw.composer.video.v1', 'awiw.composer.works.ai-influencer.v1',
]);
const BEGINNINGS = ['awiw.prompts.', 'awiw.fc.backup.', 'awiw.director.canvas.takes.', 'awiw.director.canvas.unused.'];

export function clearOldStorage() {
  try {
    for (const key of Object.keys(localStorage)) if (NAMES.has(key) || BEGINNINGS.some(begin => key.startsWith(begin))) localStorage.removeItem(key);
  } catch { /* This browser keeps nothing. */ }
}
