import { managedComfyPaths } from './comfy-managed-paths.mjs';
import { canvasScope, madeByScope } from './made-by-scope.mjs';
import { OWNED_OUTPUT_FOLDERS } from '../shared/generation-output-folders.js';
// What a canvas makes is saved under its own folder of the managed output (2026-12-16), each canvas
// in one of its own (2026-12-24): Canvas/<the canvas>/<the usual place>.
// A picture then never enters the general Images list in the first place, instead of being taken out of it after a
// canvas claims it. A character's own pictures keep their Characters folder, tests keep theirs, and hidden working
// files (a folder starting with a dot) are left alone.
export const CANVAS_OUTPUT_FOLDER = OWNED_OUTPUT_FOLDERS.canvas;
const literal = name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const KEEP = new RegExp(`^(?:${[OWNED_OUTPUT_FOLDERS.canvas, OWNED_OUTPUT_FOLDERS.characters, OWNED_OUTPUT_FOLDERS.tests].map(literal).join('|')})(?:/|$)`, 'i');
const TESTS = new RegExp(`^${literal(OWNED_OUTPUT_FOLDERS.tests)}(?:[\\\\/]|$)`, 'i');
// Is this save folder (or prefix) under the tests' folder?
export const isTestOutput = folder => TESTS.test(String(folder || ''));

export function canvasOutputPrefix(prefix) {
  if (typeof prefix !== 'string' || !prefix.trim()) return prefix;
  const clean = prefix.replaceAll('\\', '/').replace(/^\/+/, '');
  if (!clean || clean.startsWith('.') || KEEP.test(clean)) return prefix;
  return [CANVAS_OUTPUT_FOLDER, canvasScope.getStore()?.folder, clean].filter(Boolean).join('/');
}
// The folder of one canvas: its name, to be known by, and a piece of its id, so that two canvases of one name stay apart.
// Written on the canvas when it first makes something: renaming the canvas does not split what it made.
export const canvasFolderName = board => [String(board.name || '').normalize('NFC').replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 32).trim(), String(board.id).replace(/[^A-Za-z0-9]/g, '').slice(0, 8)].filter(Boolean).join(' ');

// Every save node of a prompt (images, videos, sound) writes below the canvas folder. The prompt is changed in place.
export function moveCanvasOutputs(prompt) {
  let moved = 0;
  for (const node of Object.values(prompt || {})) {
    const inputs = node?.inputs; if (!inputs || typeof inputs.filename_prefix !== 'string') continue;
    const next = canvasOutputPrefix(inputs.filename_prefix); if (next !== inputs.filename_prefix) { inputs.filename_prefix = next; moved++; }
  }
  return moved;
}

// The general list leaves out the canvas folder of the managed output. It is told by the picture's folder, which the
// table's covering index already holds (LIKE ignores letter case for these letters).
export function canvasFolderExclusion(prefix = 'i.', output = managedComfyPaths().outputDirectory) {
  return { sql: `NOT ((${prefix}folder LIKE '${CANVAS_OUTPUT_FOLDER}' OR replace(${prefix}folder,char(92),'/') LIKE '${CANVAS_OUTPUT_FOLDER}/%') AND ${prefix}source_id IN(SELECT id FROM sources WHERE lower(path)=?))`, args: [String(output).toLowerCase()] };
}

// Is the generation running now a canvas's own (not a canvas test)? Then its results go under Canvas/.
export function isCanvasWork() { const who = madeByScope.getStore(); return who?.feature === 'canvas' && !who.test; }
// The save prefix the generation running now really writes to — what a save check must look at.
export function outputPrefixForThisWork(prefix) { return isCanvasWork() ? canvasOutputPrefix(prefix) : prefix; }
