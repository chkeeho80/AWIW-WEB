// How the camera moves in a clip of Create › Video. "en" is what the model reads inside the three moves
// (backend/video-moves.mjs), "alone" the same when the person only wrote a line; "word" reads on in the composer.
export const VIDEO_CAMERAS = Object.freeze({
  fixed: { en: 'The camera never moves.', ko: '움직이지 않는다', alone: 'The camera never moves.', word: ['가만히 두고', 'held still'] },
  closer: { en: 'The camera slowly moves closer to the person.', ko: '천천히 다가간다', alone: 'The camera slowly moves closer.', word: ['천천히 다가가며', 'slowly moving closer'] },
  follow: { en: 'The camera slowly turns to follow where the person looks.', ko: '시선을 따라 천천히 돈다', alone: 'The camera slowly turns to follow where the person looks.', word: ['시선을 따라 돌며', 'following the gaze'] },
  around: { en: 'The camera slowly moves sideways around the person.', ko: '옆으로 천천히 돌아 나간다', alone: 'The camera slowly moves sideways around the subject.', word: ['옆으로 돌아 나가며', 'circling sideways'] },
});

/** What is sent: the person's words and, when they chose one, the camera after them. */
export function withCamera(prompt, camera) {
  const words = String(prompt || '').trimEnd(), move = VIDEO_CAMERAS[camera]?.alone;
  return move && words ? words + (/[.!?。…"”]$/.test(words) ? ' ' : '. ') + move : words;
}
/** What a saved video work sends, from the screen and from an AI alike. Split into moves, the camera is already in the text. */
export function videoWorkPrompt({ draft, moves, camera } = {}) {
  const prompt = draft?.prompt || '';
  return moves?.plan && moves.plan.prompt === prompt ? prompt : withCamera(prompt, camera);
}
/** The same read back from a sent prompt, so the settings of a take used again show the camera as a word. */
export function splitCamera(prompt) {
  const words = String(prompt || ''), camera = Object.keys(VIDEO_CAMERAS).find(id => words.endsWith(' ' + VIDEO_CAMERAS[id].alone)) || '';
  return { prompt: camera ? words.slice(0, -VIDEO_CAMERAS[camera].alone.length).trimEnd() : words, camera };
}
