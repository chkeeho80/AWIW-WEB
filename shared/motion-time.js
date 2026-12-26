// How long a motion video takes to make: one rule for the server (a job carries its own figure) and for the screen
// (what is said before it starts).
export const FPS = 24;
export const CHUNK = 81;
const STEP = 76;

export function motionPieces(seconds) { const frames = Math.max(CHUNK, Math.round(seconds * FPS)); return Math.max(1, Math.ceil((frames - 7) / STEP)); }
export function motionFrames(seconds) { const pieces = motionPieces(seconds); return Math.min(Math.max(CHUNK, Math.round(seconds * FPS)), CHUNK + (pieces - 1) * STEP); }

const share = (row, whole) => row.width > 0 && row.height > 0 ? row.width * row.height / whole : 1;
// Measured on an RTX 5090. SCAIL-2 at 640x1120: 105 s for each 3.4 s piece, 520 s with 40 steps. H3 at 1344x736: 3 s took
// 2 min 12 s, 12 s took 13 min; the faster pace took about 78% of that; half the picture took about 70% of the time.
function measured(row) {
  const { engine, seconds, quality, pace } = row;
  if (engine !== 'swap') return 25 + motionPieces(seconds) * (quality === 'quality' ? 520 : 105) * share(row, 640 * 1120);
  const pieces = Math.max(1, Math.ceil(seconds / 15 - 1e-9)), each = seconds / pieces;
  return pieces * Math.max(120, each * 75 - 90) * (pace === 'fast' && each * FPS > 124 ? 0.78 : 1) * Math.sqrt(Math.min(1, share(row, 1344 * 736)));
}
/**
 * Seconds one takes on this computer. `past` holds finished runs, newest first, with the seconds each `took`: the last two
 * of the same way of making set the pace, and the quicker one counts, because a run is only ever held up, never hurried.
 */
export function expectedSeconds(row, past = []) {
  const like = past.filter(one => one.engine === row.engine && (row.engine === 'swap' || one.quality === row.quality) && one.took > 0).slice(0, 2);
  return Math.round(measured(row) * (like.length ? Math.min(...like.map(one => one.took / measured(one))) : 1));
}
