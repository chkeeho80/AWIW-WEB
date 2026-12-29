// Videos joined by hand: where each cut and each sound lies. The preview on the screen and the film made on the server both read it
// from here, so what is heard before is what is made.

/** Sounds are brought to one loudness first (LUFS), then set as loud as asked: this much of it for a song and for a bed. */
export const HEARD_AT = -14, LEVELS = Object.freeze({ own: 100, song: 30, bed: 50 }), SEAM_SECONDS = .5;
export const CAPTIONS = Object.freeze(['none', 'bottom', 'middle', 'top']), FADE = Object.freeze({ in: .4, out: 1.5 });
/** How dark the picture is (0 to 1) at a moment of a film that comes out of the dark and goes back into it, as its sounds do. */
export const darkAt = (t, seconds) => Math.min(1, Math.max(0, 1 - t / FADE.in, 1 - (seconds - t) / FADE.out));
export const levelOf = (settings, wire) => settings?.levels?.[wire.from] ?? LEVELS[wire.role];
/** Percent as decibels; nothing at all is silence. */
export const decibels = (percent, loud) => percent > 0 ? 20 * Math.log10(percent / 100) + (Number.isFinite(loud) ? HEARD_AT - loud : 0) : -90;

/** The cuts on one clock. `use`: the frames of each that are used, by the wire, else as its own card says. */
export function cutsOf(clips) {
  let at = 0; return clips.map(clip => { const fps = clip.fps || 24, all = clip.frames || 0, [a, b] = clip.wire.use || clip.use || [0, all], from = Math.min(a, Math.max(0, all - 1)), to = Math.min(b, all), cut = { ...clip, fps, all, a: from, b: Math.max(from, to), at, seconds: Math.max(0, to - from) / fps }; at += cut.seconds; return cut; });
}
export const lengthOf = cuts => cuts.reduce((sum, cut) => sum + cut.seconds, 0);
/** Where a sound lies: over the whole until it is moved, then from the cut it begins in, which it follows. A bed is played over and over. */
export function soundSpan({ wire, seconds = 10 }, cuts) {
  const all = lengthOf(cuts), loop = wire.role === 'bed', { put } = wire, cut = put && cuts.find(row => row.wire.from === put.id), at = put ? Math.min(Math.max(0, (cut?.at || 0) + put.off), Math.max(0, all - .5)) : 0;
  return { at, seconds: Math.max(0, Math.min(put ? put.len : loop ? all : seconds, all - at)), from: put?.from || 0, loop, whole: seconds };
}
/** Seconds of a sound that are used: the stretch chosen on its card, or all of it. */
export const heardSeconds = ({ use, seconds, fps = 24 }) => use ? (use[1] - use[0]) / fps : seconds;
