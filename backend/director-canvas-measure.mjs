// What the app measures in what was made, so that a judgement does not rest on an AI's eye alone: whose mouth moves while
// each line is said. (An AI shown six small moments passed a video in which the second half of Leo's line was said and
// acted by Jihu. Measured on that video: in the line's second half Jihu's mouth moved three times as much as Leo's; on
// the take made again, Leo's moved most in both halves.)
import { spawn } from 'node:child_process';
import sharp from 'sharp';

// Every face the face runtime found, as boxes with the eyes and the two mouth corners: { x, y, w, h, eyes: [[x,y],[x,y]],
// mouth: [[x,y],[x,y]] } in the picture's own pixels.
export const facesOf = rows => (rows || []).map(row => ({ x: row[0], y: row[1], w: row[2], h: row[3], eyes: [[row[4], row[5]], [row[6], row[7]]], mouth: [[row[10], row[11]], [row[12], row[13]]] }));

// Gray frames of a video, `fps` a second, `width` x `height` pixels: { width, height, fps, frames: [Uint8Array] }.
export function grayFrames(ffmpegPath, input, { fps = 10, width = 360, height, signal } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-i', input, '-vf', `fps=${fps},scale=${width}:${height},format=gray`, '-f', 'rawvideo', '-'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], signal });
    const parts = []; let size = 0; child.stdout.on('data', chunk => { size += chunk.length; if (size < 400 * 1024 * 1024) parts.push(chunk); });
    child.on('error', reject);
    child.on('close', code => { if (code !== 0) { reject(new Error('Frames could not be read.')); return; }
      const all = Buffer.concat(parts), one = width * height, frames = []; for (let at = 0; at + one <= all.length; at += one) frames.push(all.subarray(at, at + one)); resolve({ width, height, fps, frames }); });
  });
}

const clampBox = (box, width, height) => { const x0 = Math.max(0, Math.round(box.x0)), y0 = Math.max(0, Math.round(box.y0)), x1 = Math.min(width, Math.round(box.x1)), y1 = Math.min(height, Math.round(box.y1)); return x1 - x0 >= 2 && y1 - y0 >= 2 ? { x0, y0, x1, y1 } : null; };
const change = (a, b, box, width) => { let sum = 0, n = 0; for (let y = box.y0; y < box.y1; y += 1) for (let x = box.x0; x < box.x1; x += 1) { const k = y * width + x; sum += Math.abs(a[k] - b[k]); n += 1; } return n ? sum / n : 0; };

// How much each face's mouth moves from frame to frame, beyond what the whole head moves (a nod moves the mouth too):
// the change in a box round the mouth corners less the change in a band across the eyes. One row of values per face.
// A face may be one box for the whole video, or a track — [{ t, face }] found every so often (people who walk move in the
// frame, and a box kept from the first moment ends up on the background or on the other one): each frame then uses the
// box found nearest in time, and a moment where the face was not found counts no motion.
export function mouthMotion(video, faces, size) {
  const sx = video.width / size[0], sy = video.height / size[1], fps = video.fps || 10;
  const regionOf = face => { if (!face) return null; const [l, r] = face.mouth, cx = (l[0] + r[0]) / 2, cy = (l[1] + r[1]) / 2, span = Math.max(Math.abs(r[0] - l[0]), face.w * 0.3), eyeY = (face.eyes[0][1] + face.eyes[1][1]) / 2;
    return { mouth: clampBox({ x0: (cx - span * 0.8) * sx, x1: (cx + span * 0.8) * sx, y0: (cy - face.h * 0.12) * sy, y1: (cy + face.h * 0.22) * sy }, video.width, video.height),
      eyes: clampBox({ x0: face.x * sx, x1: (face.x + face.w) * sx, y0: (eyeY - face.h * 0.1) * sy, y1: (eyeY + face.h * 0.1) * sy }, video.width, video.height) }; };
  return faces.map(face => { const track = Array.isArray(face) ? face.map(row => ({ t: row.t, region: regionOf(row.face) })) : null, still = track ? null : regionOf(face);
    const at = time => { if (!track) return still; let best = null; for (const row of track) if (!best || Math.abs(row.t - time) < Math.abs(best.t - time)) best = row; return best?.region || null; };
    return video.frames.map((frame, index) => { const region = at(index / fps); if (!index || !region?.mouth || !region?.eyes) return 0; const before = video.frames[index - 1];
      return Math.max(0, change(frame, before, region.mouth, video.width) - 0.7 * change(frame, before, region.eyes, video.width)); }); });
}

// The people's faces followed through a video: from where each was at the first moment, at every later moment the face
// found nearest to where that person last was (two people never take the same face; a face that jumped further than
// its own width is not theirs). moments: [{ t, faces }] in time order; start: one face per person. Returns one track per person.
export function trackFaces(start, moments) {
  const centre = face => [face.x + face.w / 2, face.y + face.h / 2], last = start.map(centre), tracks = start.map(face => [{ t: 0, face }]);
  for (const moment of moments) { const pairs = [];
    for (const [who, [px, py]] of last.entries()) for (const [which, face] of (moment.faces || []).entries()) { const [cx, cy] = centre(face), far = Math.hypot(cx - px, cy - py); if (far <= Math.max(face.w, start[who].w)) pairs.push({ who, which, far }); }
    pairs.sort((a, b) => a.far - b.far); const took = new Set(), got = new Map();
    for (const pair of pairs) if (!got.has(pair.who) && !took.has(pair.which)) { got.set(pair.who, moment.faces[pair.which]); took.add(pair.which); }
    for (const who of start.keys()) { const face = got.get(who) || null; tracks[who].push({ t: moment.t, face }); if (face) last[who] = centre(face); } }
  return tracks;
}

// Whose mouth moves while each line is said, in its first and its second half: [{ line, from, to, halves: [[share of each
// face], [..]] }]. A half where no mouth clearly moves is left out of the judgement (null).
export function linesSpoken(motion, fps, timed) {
  const sum = (row, from, to) => { let total = 0; for (let index = Math.max(1, Math.floor(from * fps)); index < Math.min(row.length, Math.ceil(to * fps)); index += 1) total += row[index]; return total; };
  return timed.map((line, index) => { const middle = (line.from + line.to) / 2;
    const halves = [[line.from, middle], [middle, line.to]].map(([from, to]) => { const moved = motion.map(row => sum(row, from, to)), all = moved.reduce((a, b) => a + b, 0); return all > 0.5 * Math.max(0.2, to - from) * fps ? moved.map(value => Math.round(value / all * 100) / 100) : null; });
    return { line: index, from: Math.round(line.from * 100) / 100, to: Math.round(line.to * 100) / 100, halves }; });
}

// Who said each line by those shares, against who was meant to: a half in which another mouth moved at least twice as much
// as the speaker's (and most of all) is said by someone else. The rows come back with "by" (whose mouth moved most) and ok.
export function speakersHeld(rows, meant) {
  return rows.map((row, index) => { const want = meant[index]; const by = row.halves.map(half => half ? half.indexOf(Math.max(...half)) : null);
    const wrong = row.halves.some((half, part) => half && Number.isInteger(want) && by[part] !== want && half[by[part]] >= 2 * (half[want] || 0) && half[by[part]] >= 0.6);
    return { ...row, meant: want, by, ok: !wrong }; });
}

// Where a silent face's mouth moves, from its smoothed motion (fps values a second): the single movements (a grin coming,
// a breath) as [from, to, peak], and where repeated small movements like syllables begin — three peaks or more within a
// second — which is where a face starts to talk. A grin is one rise; speech goes up and down.
export function mouthTimeline(smooth, fps = 10, bar = 1.5) {
  const moves = []; let start = null, peak = 0;
  smooth.forEach((value, index) => { if (value > bar) { if (start === null) { start = index; peak = 0; } peak = Math.max(peak, value); } else if (start !== null) { moves.push([start / fps, index / fps, Math.round(peak * 10) / 10]); start = null; } });
  if (start !== null) moves.push([start / fps, smooth.length / fps, Math.round(peak * 10) / 10]);
  const peaks = smooth.map((value, index) => index > 0 && index + 1 < smooth.length && value > bar && value >= smooth[index - 1] && value > smooth[index + 1] ? index : -1).filter(index => index >= 0);
  let talkFrom = null; for (const [at, index] of peaks.entries()) { if (index < fps) continue; const within = peaks.slice(at).filter(other => other - index <= fps); if (within.length >= 3) { talkFrom = Math.round(index / fps * 10) / 10; break; } }
  return { moves: moves.map(([from, to, top]) => [Math.round(from * 10) / 10, Math.round(to * 10) / 10, top]), talkFrom };
}
