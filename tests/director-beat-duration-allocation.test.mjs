import test from 'node:test';
import assert from 'node:assert/strict';
import { directorBeatScaffold } from '../backend/director-beat-allocation.mjs';
import { directorBeatScaffold as storyScaffold, directorStoryFingerprint } from '../backend/director-story.mjs';

function story(weights, continuity = true) {
  return { title: 'Complete causal events', script: 'Every supplied action remains unchanged.', endingPrompt: 'The final supplied result remains unchanged.',
    beats: weights.map((weight, index) => ({ id: 'beat_' + index, title: 'Event ' + index, weight, description: 'Complete authored action ' + index + '.',
      cause: 'Complete prior cause ' + index + '.', result: 'Complete required result ' + index + '.', characterIds: ['actor'], locationId: 'room',
      groupId: 'world', referenceIds: ['original-reference'] })),
    ...(continuity ? { continuity: { objective: 'Complete all the supplied events.', groups: [{ id: 'world', locationId: 'room', props: [] }] } } : {}) };
}
const slots = scaffold => scaffold.flatMap(scene => scene.shots);
const centiseconds = scaffold => slots(scaffold).map(shot => Math.round(shot.duration * 100));

test('Native26 weights retain four complete causal beats in four 15-second clips instead of six forced within-beat cuts', () => {
  const source = story([3, 2, 2, 3]);
  source.beats.forEach((beat, index) => beat.description = [
    'The young man steps forward, pulling the drapery aside to reveal the table.',
    'He lifts a brass ashtray slightly, balancing on one foot.',
    'The drapes sway slightly, then settle.',
    'He lets the drapery fall, smoothing it with his hand.',
  ][index]);
  const complete = structuredClone(source), completeFingerprint = directorStoryFingerprint(source);
  const scaffold = directorBeatScaffold(source, 60);
  assert.equal(storyScaffold, directorBeatScaffold);
  assert.deepEqual(scaffold.map(scene => scene.shots.length), [1, 1, 1, 1]);
  assert.deepEqual(slots(scaffold).map(shot => shot.duration), [15, 15, 15, 15]);
  assert.deepEqual(slots(scaffold).map(shot => shot.beatId), source.beats.map(beat => beat.id));
  assert.deepEqual(slots(scaffold).map(shot => shot.groupId), ['world', 'world', 'world', 'world']);
  assert.deepEqual(slots(scaffold).map(shot => shot.id), ['shot_001', 'shot_002', 'shot_003', 'shot_004']);
  scaffold.forEach((scene, index) => { assert.equal(scene.beat, source.beats[index]); assert.equal(scene.description, complete.beats[index].description); });
  assert.deepEqual(source, complete); assert.equal(directorStoryFingerprint(source), completeFingerprint);
});

test('default weighted time caps long beats and redistributes their excess without adding clips or flattening uncapped weights', () => {
  const scaffold = directorBeatScaffold(story([3, 2, 2, 3]), 55);
  assert.deepEqual(slots(scaffold).map(shot => shot.duration), [15, 12.5, 12.5, 15]);
  const multipleCaps = directorBeatScaffold(story([8, 4, 2, 1]), 50);
  assert.deepEqual(slots(multipleCaps).map(shot => shot.duration), [15, 15, 12, 8]);
  assert.equal(centiseconds(multipleCaps).reduce((sum, value) => sum + value, 0), 5000);
  assert.equal(slots(multipleCaps).length, 4);
});

test('integer weighted remainder allocation respects native minimums and keeps equal shares within one centisecond', () => {
  const minimum = directorBeatScaffold(story([8, 1, 1]), 12);
  assert.deepEqual(centiseconds(minimum), [400, 400, 400]);
  const one = directorBeatScaffold(story([8, 1, 1]), 12.01);
  assert.deepEqual(centiseconds(one), [401, 400, 400]);
  const two = directorBeatScaffold(story([1, 1, 1]), 12.02);
  assert.deepEqual(centiseconds(two), [401, 401, 400]);
  const thirds = directorBeatScaffold(story([1, 1, 1]), 20);
  assert.deepEqual(centiseconds(thirds), [667, 667, 666]);
  assert.deepEqual(slots(directorBeatScaffold(story([8]), 4.01)).map(shot => shot.duration), [4.01]);
});

test('fractional profile limits and dense feasible beat counts conserve every centisecond and causal identity', () => {
  const limits = { minSeconds: 4.2, maxSeconds: 14.75, maxShots: 96 };
  for (const weights of [[1, 8], [8, 1, 2], [3, 2, 2, 3], [8, 1, 8, 1, 4, 2]]) {
    const source = story(weights), before = structuredClone(source), low = weights.length * 420, high = weights.length * 1475;
    for (const total of [low, low + 1, Math.round((low + high) / 2), high - 1, high]) {
      const scaffold = directorBeatScaffold(source, total / 100, limits), durations = centiseconds(scaffold);
      assert.equal(durations.length, weights.length);
      assert.ok(durations.every(value => value >= 420 && value <= 1475));
      assert.equal(durations.reduce((sum, value) => sum + value, 0), total);
      assert.deepEqual(slots(scaffold).map(shot => shot.beatId), source.beats.map(beat => beat.id));
      assert.deepEqual(source, before);
    }
  }
});

test('explicit authored shot counts keep their prior multi-clip capacities and exact weighted timing', () => {
  const source = story([3, 2, 2, 3]);
  const six = directorBeatScaffold(source, 60, { shotCount: 6 });
  assert.deepEqual(six.map(scene => scene.shots.length), [2, 1, 1, 2]);
  assert.deepEqual(slots(six).map(shot => shot.duration), [9.4, 9.4, 11.2, 11.2, 9.4, 9.4]);
  assert.equal(centiseconds(six).reduce((sum, value) => sum + value, 0), 6000);
  const four = directorBeatScaffold(source, 60, { shotCount: 4 });
  assert.deepEqual(slots(four).map(shot => shot.duration), [15, 15, 15, 15]);
  const three = directorBeatScaffold(story([1, 1]), 12, { shotCount: 3 });
  assert.deepEqual(three.map(scene => scene.shots.length), [2, 1]);
  assert.deepEqual(slots(three).map(shot => shot.duration), [4, 4, 4]);
});

test('infeasible one-clip totals preserve existing weighted splitting and never delete a beat or shorten the target', () => {
  const scaffold = directorBeatScaffold(story([3, 2, 2, 3]), 60.01);
  assert.deepEqual(scaffold.map(scene => scene.shots.length), [2, 1, 1, 2]);
  assert.deepEqual(slots(scaffold).map(shot => shot.duration), [8.6, 8.6, 12.81, 12.8, 8.6, 8.6]);
  assert.equal(centiseconds(scaffold).reduce((sum, value) => sum + value, 0), 6001);
  assert.deepEqual(slots(directorBeatScaffold(story([1]), 30)).map(shot => shot.duration), [15, 15]);
  const legacy = directorBeatScaffold(story([1, 1], false), 40);
  assert.deepEqual(legacy.map(scene => scene.shots.length), [2, 2]);
  assert.deepEqual(slots(legacy).map(shot => shot.duration), [10, 10, 10, 10]);
  assert.deepEqual(slots(directorBeatScaffold(story([1, 1], false), 30)).map(shot => shot.duration), [15, 15]);
});

test('incompatible totals, shot counts or malformed weights still fail without changing source facts', () => {
  const source = story([3, 2, 2, 3]), before = structuredClone(source);
  for (const [total, limits] of [[15.99, {}], [60, { shotCount: 3 }], [60, { shotCount: 16 }], [60, { maxShots: 3 }], [60.01, { shotCount: 4 }]]) {
    assert.throws(() => directorBeatScaffold(source, total, limits), error => error.statusCode === 400);
    assert.deepEqual(source, before);
  }
  for (const weight of [0, -1, NaN, Infinity, undefined]) {
    assert.throws(() => directorBeatScaffold(story([weight]), 15), /finite positive weight/);
  }
});
