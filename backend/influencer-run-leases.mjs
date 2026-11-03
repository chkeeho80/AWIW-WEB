import { createHash, randomBytes, randomUUID } from 'node:crypto';

const tokenPattern = /^[a-f0-9]{64}$/;
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const fail = (code, message, statusCode = 403) => Object.assign(new Error(message), { code, statusCode });
const unavailable = () => fail('INFLUENCER_RUN_LEASE_INVALID', 'This AI creation run is no longer active.');
const capacity = () => fail('INFLUENCER_RUN_LEASE_CAPACITY', 'The AI creation run has too many outstanding calls.', 503);

// A lease supplies provenance only. Native approval, capability checks and the
// original API owner still decide whether a request may execute.
export function createInfluencerRunLeases({ instanceId } = {}) {
  if (!identifier(instanceId)) throw new TypeError('Bind run leases to the current server instance.');
  const leases = new Map();
  let closed = false, outstanding = 0;
  const current = async state => {
    if (closed || !state.open || state.signal?.aborted) return false;
    try { return await state.isActive() === true && !closed && state.open && !state.signal?.aborted; }
    catch { return false; }
  };
  const revoke = state => {
    if (!state.open) return;
    state.open = false;
    leases.delete(state.token);
    state.signal?.removeEventListener('abort', state.abort);
  };
  return {
    async issue({ workId, roomId, runId, provider, executionMode, isActive, signal, beginCall, finishCall, failCall } = {}) {
      if (closed) throw unavailable();
      if (![workId, roomId, runId].every(identifier) || !['codex', 'claude'].includes(provider)
        || !['production', 'read-only'].includes(executionMode) || typeof isActive !== 'function'
        || signal !== undefined && !(signal instanceof AbortSignal)
        || [beginCall, finishCall, failCall].some(callback => callback !== undefined && typeof callback !== 'function')) {
        throw new TypeError('Bind the lease to one owned work, room, run and provider.');
      }
      if (leases.size >= 128) throw capacity();
      const binding = Object.freeze({ instanceId, workKind: 'ai-influencer', workId, roomId, runId, provider, executionMode });
      const state = { token: randomBytes(32).toString('hex'), open: true, isActive, signal, binding, beginCall, finishCall, failCall };
      state.abort = () => revoke(state);
      leases.set(state.token, state);
      signal?.addEventListener('abort', state.abort, { once: true });
      if (!await current(state)) { revoke(state); throw unavailable(); }
      return Object.freeze({ token: state.token, close: () => revoke(state) });
    },
    async begin(token, request) {
      const state = typeof token === 'string' && tokenPattern.test(token) ? leases.get(token) : null;
      if (!state || !await current(state)) {
        if (state) revoke(state);
        throw unavailable();
      }
      if (outstanding >= 1024) throw capacity();
      // Capture the exact HTTP request before any asynchronous owner callback;
      // a caller's later mutation cannot rewrite the accepted call's identity.
      let captured, requestDigest;
      try {
        captured = structuredClone(request);
        if (!captured || typeof captured !== 'object' || Array.isArray(captured)
          || !['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(captured.method)
          || typeof captured.path !== 'string' || !captured.path.startsWith('/api/')) throw new TypeError();
        requestDigest = createHash('sha256').update(JSON.stringify(captured)).digest('hex');
      } catch { throw fail('INFLUENCER_RUN_LEASE_REQUEST', 'Use one exact API request for run admission.', 400); }
      const callId = randomUUID(), context = Object.freeze({ callId, requestDigest });
      outstanding++;
      let admission;
      try { admission = await state.beginCall?.(state.binding, structuredClone(captured), context); }
      catch (error) { outstanding--; throw error; }
      let completion;
      const complete = (kind, value) => {
        // STOP revokes future admission; an accepted ticket remains attached to
        // its original run and can record its original result exactly once.
        completion ??= Promise.resolve().then(() => {
          const callback = kind === 'finish' ? state.finishCall : state.failCall;
          return callback?.(state.binding, structuredClone(captured), value, Object.freeze({ ...context, admission }));
        }).finally(() => { outstanding--; });
        return completion;
      };
      return Object.freeze({ callId, binding: state.binding, requestDigest, get request() { return structuredClone(captured); },
        finish: result => complete('finish', result), fail: error => complete('fail', error) });
    },
    close() {
      closed = true;
      for (const state of leases.values()) revoke(state);
    },
  };
}
