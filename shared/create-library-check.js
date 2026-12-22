// Results from other works are listed in Create's left list only while their file is still in the Library.
// A ComfyUI result address cannot tell: it keeps answering from AWIW's download copy after the asset was
// deleted. So the Library is asked for the saved file.
//
// Checks asked in the same moment go out together as one indexed lookup. The server accepts only the file
// where a ComfyUI saved it (its output folder, at exactly the recorded folder and name), never a same-name
// copy elsewhere such as a backup folder, and not a file rewritten after its job finished (a newer picture
// that took the same name). An unanswered check counts as not found.
const batches = new WeakMap();

function lookUp(fetcher, rows) {
  const query = new URLSearchParams();
  for (const { file, finished } of rows) {
    query.append('f', (file.subfolder ? file.subfolder.replace(/\\/g, '/') + '/' : '') + file.filename);
    query.append('t', finished ? String(finished) : '');
  }
  return Promise.resolve().then(() => fetcher('/api/gallery/results-present?' + query))
    .then(response => response?.ok ? response.json() : null, () => null)
    .then(data => {
      const present = Array.isArray(data?.present) ? data.present : [];
      for (const [at, row] of rows.entries()) row.resolve(present[at] === true);
    });
}

// finishedAt: when the job that made the file finished (ISO text or ms); a file written later is not its result.
export function libraryHasResult(fetcher, file, finishedAt) {
  if (!file?.filename || (file.type && file.type !== 'output')) return Promise.resolve(false);
  const finished = typeof finishedAt === 'number' ? finishedAt : Date.parse(finishedAt || '');
  return new Promise(resolve => {
    let rows = batches.get(fetcher);
    if (!rows) {
      rows = [];batches.set(fetcher, rows);
      queueMicrotask(() => {
        batches.delete(fetcher);
        for (let at = 0; at < rows.length; at += 48) void lookUp(fetcher, rows.slice(at, at + 48));
      });
    }
    rows.push({ file, finished: Number.isFinite(finished) && finished > 0 ? finished : 0, resolve });
  });
}

// A work's own result list follows the same rule for its own results: the server marks a finished job whose
// saved files were all deleted (outputsDeleted), and Create › Image, Video and Music leave it out. The job record
// itself stays. Returns the kept jobs and adds the left-out ids to `deleted`.
export function withoutDeletedOutputs(jobs, deleted = new Set()) {
  const kept = [];
  for (const job of jobs || []) {
    if (job?.outputsDeleted) deleted.add(job.promptId);
    else if (job) kept.push(job);
  }
  return kept;
}
