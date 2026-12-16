// The environment catalog and execution/workflow records share state.json.
// Snapshot at the head of one queue so a queued job save cannot republish an
// old environment array while a registration is being committed.
// snapshotOf: how a save captures the state. By default a deep copy; the database store passes one that turns the
// state into text (which cannot change afterwards), so no copies of the whole state are made.
export function createComfyStateCommit({ getState, saveSnapshot, initialCommitted, snapshotOf }) {
  const capture = snapshotOf || (value => structuredClone(value)), keep = snapshotOf ? value => value : value => structuredClone(value);
  let tail = Promise.resolve(), committed = keep(initialCommitted), pendingSave;
  const enqueue = operation => {
    const pending = tail.then(operation);
    tail = pending.catch(() => {});
    return pending;
  };
  const persist = async value => {
    await saveSnapshot(value);
    committed = keep(value);
  };
  function save() {
    // Progress can produce many writes while storage is busy. Consecutive
    // queued saves share the latest snapshot and outcome, as the underlying
    // atomic store did; an environment commit remains a separate boundary.
    if (pendingSave) return pendingSave.promise;
    const batch = { promise: null };
    pendingSave = batch;
    batch.promise = enqueue(() => {
      if (pendingSave === batch) pendingSave = null;
      return persist(capture(getState()));
    });
    return batch.promise;
  }
  function commitEnvironments(environments, { guard = () => {} } = {}) {
    const rows = structuredClone(environments);
    pendingSave = null;
    return enqueue(async () => {
      guard();
      const before = keep(committed);
      const candidate = capture({ ...getState(), environments: rows });
      await persist(candidate);
      try { guard(); }
      catch (cause) {
        try { await persist(before); }
        catch (error) { throw new AggregateError([cause, error], 'Environment registration changed during storage and its checkpoint could not be restored.', { cause }); }
        throw cause;
      }
      getState().environments = rows;
    });
  }
  return { save, commitEnvironments, flush: () => tail };
}
