import { fail as appFail } from './app-error.mjs';
const fail = message => appFail(400, message);

// Allocate integer centiseconds so caps and redistribution preserve the exact
// timeline total. Every slot first receives its minimum; eligible beat weights
// share the remaining time until their current clip capacities are full.
function boundedWeightedDurations(beats, counts, min, max, total) {
  const durations = counts.map(count => count * min);
  let pending = total - durations.reduce((sum, seconds) => sum + seconds, 0);
  while (pending > 0) {
    const eligible = counts.map((count, index) => ({ index, room: count * max - durations[index], weight: beats[index].weight })).filter(item => item.room > 0);
    const eligibleWeight = eligible.reduce((sum, item) => sum + item.weight, 0), available = pending;
    for (const item of eligible) { const amount = Math.min(item.room, Math.floor(available * item.weight / eligibleWeight)); durations[item.index] += amount; pending -= amount; }
    if (pending === available) { durations[eligible[0].index]++; pending--; }
  }
  return durations;
}

function singleClipDurations(beats, min, max, total) {
  const durations = beats.map(() => min);
  let pending = total - beats.length * min;
  let eligible = beats.map((beat, index) => ({ index, weight: beat.weight }));
  while (pending > 0) {
    const weight = eligible.reduce((sum, item) => sum + item.weight, 0);
    const capped = eligible.filter(item => pending * item.weight >= (max - durations[item.index]) * weight);
    if (capped.length) {
      for (const item of capped) { pending -= max - durations[item.index]; durations[item.index] = max; }
      const cappedIds = new Set(capped.map(item => item.index));
      eligible = eligible.filter(item => !cappedIds.has(item.index));
      continue;
    }
    // Once no share reaches a cap, distribute the integer remainder by its
    // fractional share. Equal weights differ by at most one centisecond.
    const shares = eligible.map(item => ({ ...item, amount: Math.floor(pending * item.weight / weight), remainder: pending * item.weight % weight }));
    for (const item of shares) { durations[item.index] += item.amount; }
    pending -= shares.reduce((sum, item) => sum + item.amount, 0);
    shares.sort((a, b) => b.remainder - a.remainder || a.index - b.index);
    for (let index = 0; index < pending; index++) durations[shares[index].index]++;
    pending = 0;
  }
  return durations;
}

// Every causal beat survives. A feasible default uses one clip per beat, with
// weighted time redistributed at the profile cap instead of creating extra
// cuts solely because an unconstrained beat allocation exceeded that cap.
export function directorBeatScaffold(story, targetSeconds, { minSeconds = 4, maxSeconds = 15, maxShots = 96, shotCount = null } = {}) {
  const beats = story.beats, min = Math.ceil(minSeconds * 100), max = Math.floor(maxSeconds * 100), total = Math.round(targetSeconds * 100);
  if (!beats?.length || total < beats.length * min || min <= 0 || max < min) throw fail('The story has too many beats for this target duration. Shorten the story or increase its duration.');
  if (beats.some(beat => !Number.isFinite(beat.weight) || beat.weight <= 0)) throw fail('Each causal beat needs a finite positive weight before duration allocation.');
  const remaining = total - beats.length * min, weight = beats.reduce((sum, beat) => sum + beat.weight, 0);
  let before = 0;
  let durations = beats.map(beat => { const start = Math.round(remaining * before / weight); before += beat.weight; return min + Math.round(remaining * before / weight) - start; });
  let counts = durations.map(seconds => Math.ceil(seconds / max));
  const oneClipPerBeat = shotCount === null && beats.length <= maxShots && total <= beats.length * max;
  if (oneClipPerBeat) {
    counts = beats.map(() => 1);
    durations = singleClipDurations(beats, min, max, total);
  } else if (shotCount !== null && Number.isSafeInteger(shotCount) && shotCount >= beats.length && shotCount <= maxShots && total >= shotCount * min && total <= shotCount * max) {
    // Preserve the existing explicit-count allocation: the authored feasible
    // count owns capacities, even when it intentionally cuts within a beat.
    counts = beats.map(() => 1);
    while (counts.reduce((sum, count) => sum + count, 0) < shotCount) {
      const candidates = counts.map((count, index) => ({ index, score: durations[index] / count }));
      candidates.sort((a, b) => b.score - a.score); counts[candidates[0].index]++;
    }
    durations = boundedWeightedDurations(beats, counts, min, max, total);
  }
  const minimumCount = counts.reduce((sum, count) => sum + count, 0);
  const desired = shotCount ?? (oneClipPerBeat || story.continuity ? minimumCount : Math.min(maxShots, durations.reduce((sum, seconds, index) => sum + Math.max(counts[index], Math.min(Math.floor(seconds / min), Math.ceil(seconds / Math.min(1000, max)))), 0)));
  if (!Number.isSafeInteger(desired) || desired < minimumCount || desired > maxShots || desired > durations.reduce((sum, seconds) => sum + Math.floor(seconds / min), 0)) throw Object.assign(fail(`This video profile allows ${minSeconds}–${maxSeconds} seconds per shot and at most ${maxShots} shots (${Math.round(maxSeconds * maxShots * 100) / 100} seconds). The requested count cannot cover the causal beats. Split the film, increase its duration, or change its shot count.`), { code: 'director_duration_requires_split' });
  while (counts.reduce((sum, count) => sum + count, 0) < desired) {
    const choices = durations.map((seconds, index) => ({ index, score: seconds / counts[index] })).filter(({ index }) => counts[index] < Math.floor(durations[index] / min));
    choices.sort((a, b) => b.score - a.score); counts[choices[0].index]++;
  }
  let ordinal = 0;
  return beats.map((beat, index) => ({ id: 'scene_' + (index + 1), scene: index + 1, title: beat.title, description: beat.description, beat, seconds: durations[index] / 100,
    shots: Array.from({ length: counts[index] }, (_, item) => ({ id: 'shot_' + String(++ordinal).padStart(3, '0'), beatId: beat.id, ...(beat.groupId ? { groupId: beat.groupId } : {}),
      duration: (Math.round(durations[index] * (item + 1) / counts[index]) - Math.round(durations[index] * item / counts[index])) / 100 })) }));
}
