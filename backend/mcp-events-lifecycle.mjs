import { lstat } from 'node:fs/promises';
import { createDeferredService } from './deferred-service.mjs';
import { createMcpEvents } from './mcp-events.mjs';
import { inspectTunnelPath, tunnelChildPath } from './mcp-tunnel-storage.mjs';

const unavailable = reason => Object.assign(new Error('The MCP event connection is unavailable. Other AWIW features remain available.'),
  { statusCode: 503, code: 'mcp_events_unavailable', reason, data: { reason } });

// Empty installations do not open an event store or invoke Windows protection.
// Existing bounded encrypted state is recovered at boot; a corrupt store stays
// isolated to Events rather than taking the application startup down with it.
export async function createLazyMcpEvents({ createImpl = createMcpEvents, ...options } = {}) {
  let closed = false, failed = false, closing;
  let deferred = createDeferredService({ load: async () => {
    if (failed) throw unavailable('storage_unavailable');
    try {
      const owner = await createImpl(options);
      if (!owner || ['protocol', 'notify', 'snapshot', 'close'].some(name => typeof owner[name] !== 'function')) {
        try { await owner?.close?.(); } catch { /* Preserve an isolated startup failure. */ }
        throw unavailable('storage_unavailable');
      }
      return owner;
    } catch { failed = true; throw unavailable('storage_unavailable'); }
  } });
  const assertOpen = () => { if (closed) throw unavailable('closed'); };
  async function ready() {
    assertOpen();
    if (failed) throw unavailable('storage_unavailable');
    const owner = await deferred.ready();
    // A close can arrive while the first owner is being initialized. Never
    // dispatch a protocol mutation after that shutdown boundary.
    assertOpen();
    return owner;
  }
  function idleSnapshot() {
    return { schemaVersion: 1, available: !failed, loaded: false, loading: deferred.loading,
      checkedAt: new Date().toISOString(), subscriptionCount: failed ? null : 0, eventCount: failed ? null : 0,
      subscriptions: [], events: [], receiptIsAiCompletion: false, filmModified: false,
      ...(failed ? { errorCode: 'mcp_events_unavailable', reason: 'storage_unavailable' } : {}) };
  }
  const result = {
    async protocol(...args) { return (await ready()).protocol(...args); },
    async notify(...args) {
      assertOpen();
      if (failed) return { eventIds: [], queued: 0, reason: 'event-storage-unavailable' };
      if (!deferred.loaded && !deferred.loading) return { eventIds: [], queued: 0, reason: 'no-event-subscriptions' };
      try { return await (await ready()).notify(...args); }
      catch (error) { if (closed) throw unavailable('closed'); if (failed) return { eventIds: [], queued: 0, reason: 'event-storage-unavailable' }; throw error; }
    },
    async snapshot() {
      assertOpen();
      if (!deferred.loaded || failed) return idleSnapshot();
      try { return { ...await deferred.snapshot(), loaded: true, loading: false }; }
      catch { failed = true; return idleSnapshot(); }
    },
    close() {
      return closing ??= (async () => {
        closed = true;
        try { await deferred.close(); } catch { /* The owner's cleanup must not fail unrelated application shutdown. */ }
        finally { deferred = undefined; }
      })();
    },
  };
  try {
    const file = tunnelChildPath(options.directory, 'mcp-events.dpapi.json');
    await inspectTunnelPath(file, { allowMissing: true });
    let info;
    try { info = await lstat(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (info) {
      if (!info.isFile() || info.nlink !== 1 || info.size > 2 * 1024 * 1024) throw unavailable('storage_unavailable');
      await ready();
    }
  } catch { failed = true; }
  return Object.freeze(result);
}
