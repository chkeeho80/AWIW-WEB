// Explicit job requests reconcile their chosen job immediately. Background
// observation rotates a bounded window so a large retained queue cannot fan
// out into thousands of native history requests every polling interval.
export function createComfyObservationWindow({ limit = 8 } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Use an observation window between 1 and 100 jobs.');
  const cursors = new Map();
  return Object.freeze({
    select(environmentId, jobs) {
      if (!Array.isArray(jobs)) throw new TypeError('Provide pending observation jobs.');
      if (!jobs.length) { cursors.delete(environmentId); return []; }
      const cursor = cursors.get(environmentId);
      const previous = cursor ? jobs.findIndex(job => job.promptId === cursor.after) : -1;
      const start = previous >= 0 ? (previous + 1) % jobs.length : (cursor?.next ?? 0) % jobs.length;
      const count = Math.min(limit, jobs.length), selected = Array.from({ length: count }, (_, index) => jobs[(start + index) % jobs.length]);
      cursors.set(environmentId, { after: selected.at(-1).promptId, next: (start + count) % jobs.length });
      return selected;
    },
  });
}
