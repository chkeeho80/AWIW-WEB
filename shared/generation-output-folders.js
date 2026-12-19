// Where AWIW saves what it makes when no folder was chosen, inside ComfyUI's output folder.
// The server writes there and the Create screens show it, so both read this one file.
export const GENERATION_OUTPUT_FOLDERS = Object.freeze({ image: 'Images/Generated', edit: 'Images/Edits', video: 'Videos/Generated', music: 'Music/Generated', voice: 'Voice', influencer: 'AI Influencer' });
// Folders of the same output that belong to one feature as a whole. The feature writes there, and the library and the
// canvas save rule tell its files apart by the same name: a canvas's results, a character's pictures, a finished film,
// and what tests make.
export const OWNED_OUTPUT_FOLDERS = Object.freeze({ canvas: 'Canvas', characters: 'Characters', director: 'Director', tests: 'awiw-tests' });

/** The day's folder name in this computer's own time (not world time), as the save uses it. */
export function localDateFolder(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

/** The automatic folder of one kind and engine for a day: e.g. Videos/Generated/ltx-2/2026-12-16. */
export function datedOutputFolder(kind, engine, now = new Date()) {
  return `${GENERATION_OUTPUT_FOLDERS[kind]}/${engine}/${localDateFolder(now)}`;
}
