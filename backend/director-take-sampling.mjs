// Choose actual media frames near approved timing boundaries. These are
// observations to compare, never generated evidence or approval of a window.
export function directorReviewedTakeFrameIndices(display, segments) {
  const fallback = display.indices;
  if (!Array.isArray(segments) || segments.length !== 4) return fallback;
  const { first, last, fps, start, end } = display;
  const duration = end - start, epsilon = 1e-7;
  if (segments.some((window, index) => !Number.isFinite(window.startSeconds) || !Number.isFinite(window.endSeconds)
    || window.endSeconds <= window.startSeconds || Math.abs(window.startSeconds - (index ? segments[index - 1].endSeconds : 0)) > epsilon)
    || Math.abs(segments.at(-1).endSeconds - duration) > 1 / fps + epsilon) return fallback;
  const clamp = index => Math.min(last, Math.max(first, index));
  const candidates = new Set(fallback);
  for (const window of segments) for (const time of [window.startSeconds, window.endSeconds,
    (window.startSeconds + window.endSeconds) / 2]) {
    const frame = (start + time) * fps;
    candidates.add(clamp(Math.floor(frame + epsilon)));
    candidates.add(clamp(Math.ceil(frame - epsilon)));
  }
  candidates.delete(first); candidates.delete(last);
  const middle = [...candidates].sort((a, b) => a - b);
  const score = indices => {
    const times = indices.map(index => index / fps - start);
    let covered = 0, span = 0, boundaryDistance = 0;
    for (const window of segments) {
      const inside = times.filter(time => time >= window.startSeconds - epsilon && time <= window.endSeconds + epsilon);
      if (inside.length >= 2) {
        covered++;
        span += (inside.at(-1) - inside[0]) / (window.endSeconds - window.startSeconds);
      }
      for (const boundary of [window.startSeconds, window.endSeconds])
        boundaryDistance += Math.min(...times.map(time => Math.abs(time - boundary)));
    }
    const gaps = times.slice(1).reduce((total, time, index) => total + (time - times[index]) ** 2, 0);
    return [covered, span, -boundaryDistance, -gaps];
  };
  const better = (left, right) => {
    for (let index = 0; index < left.length; index++) {
      if (Math.abs(left[index] - right[index]) > epsilon) return left[index] > right[index];
    }
    return false;
  };
  let selected = fallback, selectedScore = score(fallback);
  const choose = (from, picked) => {
    if (picked.length === 4) {
      const indices = [first, ...picked, last], current = score(indices);
      if (better(current, selectedScore)) { selected = indices; selectedScore = current; }
      return;
    }
    for (let index = from; index <= middle.length - (4 - picked.length); index++)
      choose(index + 1, [...picked, middle[index]]);
  };
  choose(0, []);
  return selected;
}
