// The server marks a finished job whose saved files were all deleted (outputsDeleted), and Create › Image, Video and Music leave
// it out. The job record itself stays. Returns the kept jobs and adds the left-out ids to `deleted`.
export function withoutDeletedOutputs(jobs, deleted = new Set()) {
  const kept = [];
  for (const job of jobs || []) {
    if (job?.outputsDeleted) deleted.add(job.promptId);
    else if (job) kept.push(job);
  }
  return kept;
}
