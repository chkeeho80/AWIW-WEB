// A feature owner is created by its first real consumer, never by a task-list
// poll. Keep lifecycle ownership here so unused stores also stay unopened at
// shutdown. Concurrent HTTP, MCP and internal consumers share one attempt.
export function createDeferredService({ load, matches = () => false, onLoaded = () => {},
  idle = {}, objects = [], isClosing = () => false } = {}) {
  let instance, pending, closed = false, closing;
  const unavailable = () => Object.assign(new Error('This workspace is stopping. Reopen AWIW before using it.'),
    { statusCode: 503, code: 'workspace_stopping' });
  function ready() {
    if (closed) return Promise.reject(unavailable());
    if (instance) return Promise.resolve(instance);
    if (isClosing()) return Promise.reject(unavailable());
    if (!pending) {
      pending = Promise.resolve().then(load).then(async service => {
        instance = service;
        // Import existing display history only after its owner has validated
        // the store. An Activity observer must not invalidate a ready owner.
        try { await onLoaded(service); } catch { /* best effort observation */ }
        return service;
      }).finally(() => { pending = null; });
    }
    return pending;
  }
  const at = (value, path) => path.reduce((current, key) => current?.[key], value);
  const proxies = new Map();
  function proxy(path = []) {
    const id = path.join('.');
    if (proxies.has(id)) return proxies.get(id);
    const value = new Proxy({}, { get(_target, key) {
      if (key === 'then' || typeof key === 'symbol') return undefined;
      if (!path.length) {
        if (key === 'ready') return ready;
        if (key === 'loaded') return Boolean(instance);
        if (key === 'loading') return Boolean(pending);
        if (key === 'close') return () => closing ||= (async () => {
          closed = true;
          try { await pending; } catch { /* failed owners own partial rollback */ }
          await instance?.close();
        })();
        if (key === 'stop') return async () => { if (pending) await pending; await instance?.stop?.(); };
        if (key === 'handle') return async request => {
          if (!matches(request.path)) return null;
          return (await ready()).handle(request);
        };
      }
      const full = [...path, key], name = full.join('.');
      if (objects.includes(name)) return proxy(full);
      const owner = at(instance, path);
      if (owner) {
        const member = owner[key];
        return typeof member === 'function' ? (...args) => {
          if (closed) throw unavailable();
          return member.apply(owner, args);
        } : member;
      }
      if (Object.hasOwn(idle, name)) return idle[name];
      return async (...args) => {
        const owner = at(await ready(), path), member = owner?.[key];
        if (typeof member !== 'function') throw new TypeError('This workspace operation is unavailable.');
        return member.apply(owner, args);
      };
    } });
    proxies.set(id, value);
    return value;
  }
  return proxy();
}
