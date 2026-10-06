// Services are registered only after successful creation. The same cleanup
// order then applies to a partial startup and to a fully running application.
export function createServiceLifecycle({ order = [] } = {}) {
  const resources = new Map();
  const starting = new Set();
  let closing;

  function register(name, cleanup) {
    if (closing) throw new Error('Cannot register a service during shutdown.');
    if (resources.has(name)) throw new Error(`Service already registered: ${name}`);
    if (typeof cleanup !== 'function') throw new TypeError(`A cleanup function is required for ${name}.`);
    resources.set(name, cleanup);
  }

  async function start(name, factory) {
    if (closing) throw new Error('Cannot start a service during shutdown.');
    if (resources.has(name)) throw new Error(`Service already registered: ${name}`);
    resources.set(name, null);
    const creating = Promise.resolve().then(factory);
    starting.add(creating);
    try {
      const service = await creating;
      resources.set(name, () => service.close());
      return service;
    } catch (error) {
      resources.delete(name);
      throw error;
    } finally { starting.delete(creating); }
  }

  function close() {
    if (closing) return closing;
    // Promise deferral publishes the shared shutdown promise before calling
    // any cleanup, including a synchronous cleanup callback.
    closing = Promise.resolve().then(async () => {
      await Promise.allSettled([...starting]);
      const names = [...new Set([...order, ...[...resources.keys()].reverse()])];
      const errors = [];
      for (const name of names) {
        const cleanup = resources.get(name);
        if (!cleanup) continue;
        try { await cleanup(); }
        catch (cause) { errors.push(new Error(`Failed to close ${name}.`, { cause })); }
      }
      if (errors.length) throw new AggregateError(errors, 'One or more services could not be closed.');
    });
    return closing;
  }

  async function rollback(cause) {
    try { await close(); }
    catch (error) {
      throw new AggregateError([cause, ...error.errors], 'Application startup failed and cleanup also failed.', { cause });
    }
    throw cause;
  }

  return { register, start, close, rollback, get closing() { return Boolean(closing); } };
}
