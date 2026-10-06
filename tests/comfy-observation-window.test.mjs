import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyObservationWindow } from '../backend/comfy-observation-window.mjs';

const rows = count => Array.from({ length: count }, (_, index) => ({ promptId: `job-${index}` }));
const ids = selected => selected.map(job => job.promptId);

test('background observation caps each environment at eight exact jobs and eventually visits a retained queue', () => {
  const window = createComfyObservationWindow(), jobs = rows(2000), seen = new Set();
  for (let tick = 0; tick < 250; tick++) {
    const selected = window.select('one', jobs); assert.equal(selected.length, 8);
    assert.equal(new Set(selected).size, 8); selected.forEach(job => seen.add(job.promptId));
  }
  assert.equal(seen.size, 2000); assert.deepEqual(ids(window.select('one', jobs)), ids(jobs.slice(0, 8)));
  assert.deepEqual(ids(window.select('two', jobs)), ids(jobs.slice(0, 8)), 'Another environment has its own cursor.');
});

test('pending rows can be inserted, removed and replaced without invalid or repeated jobs in one window', () => {
  const window = createComfyObservationWindow({ limit: 3 }), jobs = rows(5);
  assert.deepEqual(ids(window.select('one', jobs)), ['job-0', 'job-1', 'job-2']);
  jobs.unshift({ promptId: 'new-first' }); jobs.push({ promptId: 'new-last' });
  assert.deepEqual(ids(window.select('one', jobs)), ['job-3', 'job-4', 'new-last']);
  jobs.pop(); jobs.splice(1, 4);
  assert.deepEqual(ids(window.select('one', jobs)), ['new-first', 'job-4']);
  assert.deepEqual(window.select('one', []), []);
  assert.deepEqual(ids(window.select('one', rows(2))), ['job-0', 'job-1'], 'An empty pending queue resets its cursor.');
});

test('small windows wrap fairly, preserve owned row identity and reject invalid bounds', () => {
  const jobs = rows(5), window = createComfyObservationWindow({ limit: 2 });
  assert.deepEqual(ids(window.select('one', jobs)), ['job-0', 'job-1']);
  assert.deepEqual(ids(window.select('one', jobs)), ['job-2', 'job-3']);
  const wrapped = window.select('one', jobs); assert.deepEqual(ids(wrapped), ['job-4', 'job-0']);
  assert.equal(wrapped[0], jobs[4]); assert.equal(wrapped[1], jobs[0]);
  for (const limit of [0, -1, 1.5, 101, NaN]) assert.throws(() => createComfyObservationWindow({ limit }), RangeError);
  assert.throws(() => window.select('one', null), TypeError);
});
