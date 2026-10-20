import test from 'node:test';
import assert from 'node:assert/strict';
import { directorReviewedTakeFrameIndices } from '../backend/director-take-sampling.mjs';

const windows = [0, 2, 5, 8, 10].slice(0, -1).map((startSeconds, index) => ({
  startSeconds, endSeconds: [2, 5, 8, 10][index],
}));
const display = (start = 0) => {
  const first = start * 24, last = first + 239;
  return { start, end: start + 10, fps: 24, first, last,
    indices: Array.from({ length: 6 }, (_, index) => Math.round(first + (last - first) * index / 5)) };
};
const coverage = (view, indices, segments) => segments.map(window => indices.filter(index => {
  const time = index / view.fps - view.start;
  return time >= window.startSeconds && time <= window.endSeconds;
}).length);

test('six actual frames cover every approved 10-second window before comparing timed changes', () => {
  const view = display(), before = structuredClone(view);
  assert.equal(coverage(view, view.indices, windows)[3], 1, 'uniform sampling misses the before/after evidence for 8–10 seconds');
  const indices = directorReviewedTakeFrameIndices(view, windows);
  assert.deepEqual(indices, [0, 48, 84, 120, 192, 239]);
  assert.ok(coverage(view, indices, windows).every(count => count >= 2));
  assert.deepEqual(view, before);
});

test('nonzero displayed trims retain exact source frame indices and local Plan timing', () => {
  const view = display(2), indices = directorReviewedTakeFrameIndices(view, windows);
  assert.deepEqual(indices, [48, 96, 132, 168, 240, 287]);
  assert.ok(coverage(view, indices, windows).every(count => count >= 2));
  assert.equal(indices[0] / view.fps, 2); assert.equal(indices.at(-1) / view.fps, 287 / 24);
});

test('fractional window boundaries select only six real chronological frames without fabricated timestamps', () => {
  const view = { start: 0, end: 4, fps: 24, first: 0, last: 95, indices: [0, 19, 38, 57, 76, 95] };
  const segments = [0, 0.8, 2, 3.2].map((startSeconds, index) => ({ startSeconds, endSeconds: [0.8, 2, 3.2, 4][index] }));
  const indices = directorReviewedTakeFrameIndices(view, segments);
  assert.equal(indices.length, 6); assert.equal(new Set(indices).size, 6);
  assert.equal(indices[0], 0); assert.equal(indices.at(-1), 95);
  assert.ok(indices.every((value, index) => Number.isInteger(value) && (!index || value > indices[index - 1])));
  assert.ok(coverage(view, indices, segments).filter(count => count >= 2).length
    >= coverage(view, view.indices, segments).filter(count => count >= 2).length);
});

test('unverified, malformed or mismatched timing retains the existing media sampling', () => {
  const view = display();
  for (const segments of [undefined, [], windows.slice(0, 3), windows.map((window, index) => ({ ...window,
    startSeconds: index === 1 ? 1 : window.startSeconds })), windows.map(window => ({
      startSeconds: window.startSeconds * 2, endSeconds: window.endSeconds * 2 }))])
    assert.equal(directorReviewedTakeFrameIndices(view, segments), view.indices);
});
