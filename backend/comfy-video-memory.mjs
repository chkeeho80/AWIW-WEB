const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// Release only the selected Comfy process's loaded models and caches. This is
// an idle-time request, not a GPU/device reset or an OS-wide memory operation.
export function createComfyVideoMemory({ getEnvironment, request, isBusy = () => false }) {
  const pending = new Map();
  async function release(environmentId) {
    const environment = getEnvironment(environmentId);
    if (pending.has(environmentId)) return pending.get(environmentId);
    const operation = (async () => {
      if (isBusy(environmentId)) return { requested: false, reason: 'busy' };
      const queue = await request(environment, 'queue');
      if (!Array.isArray(queue.queue_running) || !Array.isArray(queue.queue_pending)) throw fail(502, 'ComfyUI did not confirm that its queue is idle.');
      if (queue.queue_running.length || queue.queue_pending.length || isBusy(environmentId)) return { requested: false, reason: 'busy' };
      await request(environment, 'free', { method: 'POST', body: { unload_models: true, free_memory: true } });
      return { requested: true, reason: 'requested' };
    })();
    pending.set(environmentId, operation);
    try { return await operation; } finally { if (pending.get(environmentId) === operation) pending.delete(environmentId); }
  }
  return {
    release,
    async handle({ method, path }) {
      const match = path.match(/^\/api\/comfy\/environments\/([^/]+)\/(?:video\/)?memory\/release$/);
      if (!match) return null;
      if (method !== 'POST') throw fail(405, 'Use POST to release loaded models.');
      const data = await release(match[1]);
      return { status: data.requested ? 200 : 409, data };
    },
  };
}
