// Songs, voices and sounds on a card made by hand: the models that make them and what each can be asked for. Read by the screen
// and the server alike.

import { ACE_MUSIC, ACE_REPAINT } from './music-engine-drafts.js';

/** `ends`: it ends a song itself, and the length is only the most it may take. Without it a song fills the length asked for. */
export const SONG_MODELS = Object.freeze({ usual: 'yue2', all: { yue2: { seconds: [30, 600], by: 10, steps: 32, ends: true }, [ACE_MUSIC.id]: { seconds: [10, 600], by: 5, steps: ACE_MUSIC.steps } } });
/** The model a card's new song is made by: one that says ACE-Step 1.5, which now only edits, means ACE Music. */
/** @type {(id?: string) => string} */
export const songRecipe = id => id === ACE_REPAINT.id ? ACE_MUSIC.id : id || SONG_MODELS.usual;
/** What that model can be asked for.
 * @returns {{ seconds: number[], by: number, steps: number, ends?: boolean }} */
export const songModel = id => SONG_MODELS.all[songRecipe(id)] || SONG_MODELS.all[SONG_MODELS.usual];
export const SOUND_MODEL = Object.freeze({ id: 'stable-audio-3-sfx', seconds: [1, 120], by: 1, steps: 8 });
/** A stretch of a song sung again, or more of it: this long at a time, and `lead` seconds of what is there are sung over so that it goes on. `whole`: the longest song that is carried on. */
export const REPAINT = Object.freeze({ recipe: ACE_REPAINT.id, seconds: [3, 90], lead: 4, more: 30, whole: 300 });
/** What speaks. A voice wired in, or one kept under a name, is what it sounds like; with neither, the direction alone makes a new voice. */
export const SPEECH = Object.freeze({ id: 'voxcpm2', name: 'VoxCPM2', most: 3000, directed: 1000 });
/** The language lyrics are written in, as the song model names it. */
export const songLanguage = lyrics => /[가-힣]/.test(lyrics || '') ? 'ko' : /[぀-ヿ]/.test(lyrics || '') ? 'ja' : /[一-鿿]/.test(lyrics || '') ? 'zh' : 'en';
/** Which of a song's measured lines each written one is; null for one that is not sung. */
export function linesIn(lines, texts) { let at = 0; return texts.map(text => lines[at]?.text === text.slice(0, 200) ? lines[at++] : null); }
/** A song brought in from outside, measured, with its lines as they are written on its card now. A line that was only put right keeps
 *  its time, one taken out goes, and lines written in the place of others share the time of those. null: so much is written
 *  otherwise that the words have to be placed in the song anew. (`words`: what stood on the card when it was measured.) */
export function songAs(song, lyrics) {
  const now = linesSaid(lyrics).map(line => line.slice(0, 200)), had = song.lines || []; if (!now.length) return song.words ? null : song;
  const were = song.words ? linesSaid(song.words).map(line => line.slice(0, 200)) : had.map(row => row.text); if (were.join('\n') === now.join('\n')) return song;
  const most = Array.from({ length: were.length + 1 }, () => new Uint16Array(now.length + 1));
  for (let i = were.length - 1; i >= 0; i -= 1) for (let j = now.length - 1; j >= 0; j -= 1) most[i][j] = were[i] === now[j] ? most[i + 1][j + 1] + 1 : Math.max(most[i + 1][j], most[i][j + 1]);
  if (most[0][0] * 2 < Math.max(were.length, now.length)) return null;
  // Which measured line each written one was: those of the words that are not sung have none.
  const rows = linesIn(had, were), lines = [];
  for (let i = 0, j = 0; i < were.length || j < now.length;) {
    if (i < were.length && j < now.length && were[i] === now[j]) { if (rows[i]) lines.push(rows[i]); i += 1; j += 1; continue; }
    const i0 = i, j0 = j; while ((i < were.length || j < now.length) && !(i < were.length && j < now.length && were[i] === now[j])) if (j >= now.length || i < were.length && most[i + 1][j] >= most[i][j + 1]) i += 1; else j += 1;
    const old = rows.slice(i0, i), texts = now.slice(j0, j); if (!texts.length) continue;
    if (old.length === texts.length) { old.forEach((row, n) => { if (row) lines.push({ ...row, text: texts[n] }); }); continue; }
    const sung = old.filter(Boolean); if (!sung.length) return null;
    const { from } = sung[0], long = sung.at(-1).to - from, all = texts.join('').length; let before = 0;
    for (const text of texts) { const start = from + long * before / all; before += text.length; lines.push({ from: Math.round(start * 100) / 100, to: Math.round((from + long * before / all) * 100) / 100, text, about: true }); }
  }
  return { ...song, words: lyrics, lines };
}
/** What is sung or said, line by line: a song's headings ("[Chorus]") and empty lines are not. */
export const linesSaid = (text, song = true) => song ? String(text || '').split('\n').map(line => line.trim()).filter(line => line && !/^\[[^\]]*\]$/.test(line)) : String(text || '').split(/(?<=[.!?。！？…])\s+|\n+/).map(line => line.trim()).filter(Boolean);
