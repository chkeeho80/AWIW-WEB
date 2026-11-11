// Checks a finished take against what its shot asked for, using only what a
// face detector can measure: how many faces are visible, how large the face
// is in the frame, and whether it is the cast member's face. It cannot judge
// acting, action or sound; it catches the failures that make a cut impossible
// to use, so they are retaken before anyone has to look.
const TIGHT = { 'medium-close': 0.12, 'close-up': 0.18, 'extreme-close-up': 0.3 };
export const FILM_REVIEW = Object.freeze({ frames: [0.2, 0.5, 0.85], opening: 0.01, identity: 0.28, identityFace: 0.1, maxTakes: 3 });
// A face smaller than identityFace of the frame height is too small to tell
// whose it is, so wide shots are not judged on identity.
const median = values => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null; };

// frames: the detector's rows for sampled frames of the take, in time order.
// opening: the detector's row for the very first moment of the take.
export function judgeFilmTake({ shot, frames, frameHeight, cuts = null, opening = null }) {
  const expected = shot.castIds.length, issues = [], usable = frames.filter(row => ['ready', 'multiple-faces', 'face-not-detected', 'invalid-face'].includes(row.status));
  const jump = Array.isArray(cuts) && cuts.length > 0;
  if (!usable.length) return jump ? { status: 'flagged', issues: ['cut-inside'], measures: { cuts } } : { status: 'unchecked', issues: [], measures: {} };
  const most = count => count * 2 > usable.length, counts = usable.map(row => row.faceCount || 0);
  const single = usable.filter(row => row.faceCount === 1 && Array.isArray(row.faceSize)), sizes = single.map(row => row.faceSize[1] / frameHeight), matches = single.filter(row => row.faceSize[1] / frameHeight >= FILM_REVIEW.identityFace).map(row => row.cosine).filter(Number.isFinite);
  const measures = { faces: counts, ...(sizes.length ? { faceHeight: Number(median(sizes).toFixed(3)) } : {}), ...(matches.length ? { identity: Number(median(matches).toFixed(3)) } : {}) };
  if (jump) { issues.push('cut-inside'); measures.cuts = cuts.map(value => Number(value.toFixed(2))); }
  if (shot.framing === 'insert' && expected) { if (counts.some(count => count > 0)) issues.push('face-in-detail'); }
  else if (most(counts.filter(count => count > expected).length)) issues.push(expected ? 'extra-person' : 'unexpected-person');
  const minimum = TIGHT[shot.framing];
  if (minimum && expected === 1) {
    if (!most(single.length)) issues.push('face-not-clear');
    else if (median(sizes) < minimum) issues.push('framing-too-wide');
    else if (opening && !(opening.faceCount === 1 && Array.isArray(opening.faceSize) && opening.faceSize[1] / frameHeight >= minimum * 0.6)) issues.push('opens-wide');
  }
  if (shot.framing === 'insert' && expected && opening?.faceCount > 0 && !issues.includes('face-in-detail')) issues.push('face-in-detail');
  if (expected === 1 && matches.length && median(matches) < FILM_REVIEW.identity) issues.push('identity-mismatch');
  return { status: issues.length ? 'flagged' : 'passed', issues, measures };
}
export const FILM_REVIEW_TEXT = Object.freeze({
  'extra-person': 'More people are visible than the shot lists.', 'unexpected-person': 'A face is visible in a shot that lists no one.',
  'face-not-clear': 'The face is not clearly visible in this close shot.', 'framing-too-wide': 'The shot is wider than its framing; the face is too small in the frame.',
  'opens-wide': 'The take opens on a wider view before it reaches its close framing.',
  'cut-inside': 'The take jumps to a different picture partway through instead of being one continuous shot.', 'face-in-detail': 'A face or a whole person is visible in a detail shot of hands and objects.',
  'identity-mismatch': 'The face does not match the cast member\'s pictures.' });
