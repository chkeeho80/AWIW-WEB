// The captions of a film joined on a canvas, written in one of the looks of Edit video (shared/caption-looks.js).
import { copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAPTION_LOOKS, captionBreak, captionLookOwn, captionRoom } from '../shared/caption-looks.js';
import { captionDocument, LOOK_FONT_FILES } from './edit-video-captions.mjs';
import { readVideoEditFontInfo } from './edit-video-media.mjs';
import { runFfmpeg } from './director-canvas-join.mjs';

/** Burns captions [{ from, to, text }] into a whole film in one of the looks; `at` is top, middle or bottom. */
export async function burnCaptions({ ffmpegPath, work, input, output, captions, look, at, width, height, seconds, signal }) {
  const own = captionLookOwn(look, { width, height }), file = LOOK_FONT_FILES[CAPTION_LOOKS[look].font], font = fileURLToPath(new URL('../resources/fonts/mv-subtitles/faces/' + file, import.meta.url)), face = await readVideoEditFontInfo(font), subs = { look, color: own.color, fontSize: own.fontSize, position: { x: .5, y: { top: .16, middle: .53, bottom: .88 }[at] ?? .88 } };
  const cues = captions.map(({ from, to, text }) => ({ start: from, end: to, text: captionBreak(text, captionRoom(subs, width)) })), said = captionDocument(cues, subs, { name: file, ...face }, { width, height }, 0, seconds); if (!said) return false;
  await copyFile(font, join(work, file)); await writeFile(join(work, 'said.ass'), said, 'utf8');
  await runFfmpeg(ffmpegPath, ['-i', input, '-vf', 'subtitles=filename=said.ass:charenc=UTF-8:fontsdir=.', '-map', '0:v', '-map', '0:a?', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', output], { cwd: work, signal, failed: 'The captions could not be written into the video.' });
  return true;
}
