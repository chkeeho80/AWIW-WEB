// The job history keeps the newest `window` jobs. Older ones stay while something still needs them: always-kept jobs
// (a director waiting, an MCP request in flight, a video project's take — known in memory) and every job a live or
// binned record names (works, canvas boards, characters, motion, voice, …; promptIdsInUse reads them). Works show
// their takes only through these records, so dropping a named one silently empties a work's results.
//
// Reading the records costs about half a second, so it is not done on every submission: a pass runs only when at
// least `slack` old jobs are not yet known to be held. The jobs found held are remembered and re-checked at every
// pass, so a work deleted for good lets its jobs go at the next pass. If the records cannot be read, the pass removes
// nothing.
export function createJobHistoryWindow({ getJobs, setJobs, alwaysKept, promptIdsInUse, save, onError = () => {}, window = 2000, slack = 100 }) {
  let running = null, held = new Set();
  const old = () => { const jobs = getJobs(), keep = alwaysKept(), edge = jobs.length - window; return jobs.filter((job, index) => index < edge && !keep(job)); };
  function trim() {
    if (running) return running;
    const first = old();
    if (first.filter(job => !held.has(job.promptId)).length < slack) return Promise.resolve({ dropped: 0, held: held.size });
    running = (async () => {
      let inUse;
      try { inUse = await promptIdsInUse(first.map(job => job.promptId).filter(Boolean)); }
      catch (error) { onError(error); return { dropped: 0, held: held.size, error }; }
      held = new Set(first.map(job => job.promptId).filter(id => inUse.has(id)));
      // Look again after the read: jobs may have been added or become always-kept meanwhile.
      const still = new Set(old()), drop = new Set(first.filter(job => still.has(job) && !inUse.has(job.promptId)));
      if (drop.size) { setJobs(getJobs().filter(job => !drop.has(job))); await save(); }
      return { dropped: drop.size, held: held.size };
    })().finally(() => { running = null; });
    return running;
  }
  return { trim, settled: () => running ? running.then(() => {}, () => {}) : Promise.resolve() };
}
