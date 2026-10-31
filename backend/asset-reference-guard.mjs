// A process-local critical section around saved references and reviewed work
// deletion. It stores no assets, decisions or history and runs no background work.
export function createAssetReferenceGuard() {
  let writers = 0, deleting = false;
  const busy = () => Object.assign(new Error('Saved references are changing or permanent work deletion is in progress. Wait for it to finish and refresh the current state.'),
    { statusCode: 409, code: 'director_work_delete_reference_busy' });
  return {
    async write(task) {
      if (deleting) throw busy();
      writers++;
      try { return await task(); } finally { writers--; }
    },
    beginDeletion() {
      if (deleting || writers) throw busy();
      deleting = true; let released = false;
      return () => { if (!released) { released = true; deleting = false; } };
    },
  };
}
