import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

// A bounded, process-local diagnostic buffer for Director only. Not an audit,
// approval, perception receipt, or durable workflow state. Never takes bodies.
const storage = new AsyncLocalStorage();
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const stages = new Set(['http-request', 'http-handler', 'http-response-finish', 'mcp-callback',
  'validation', 'edit-compose', 'render-compile', 'render-execute', 'media-probe',
  'media-measure', 'evidence-prepare', 'evidence-read', 'save', 'protected-execute']);
const linkPatterns = { callId: UUID, httpRequestId: UUID, requestId: UUID, operationId: UUID,
  renderId: UUID, projectId: /^director_[a-f0-9-]{36}$/, transportId: /^[a-f0-9]{64}$/ };
function safeLinks(value) {
  const result = {};
  for (const [key, pattern] of Object.entries(linkPatterns))
    if (typeof value?.[key] === 'string' && pattern.test(value[key])) result[key] = value[key];
  return result;
}

export function createDirectorTimingRecorder({ limit = 20_000, wall = Date.now,
  mono = () => performance.now(), sink } = {}) {
  const capacity = Number.isSafeInteger(limit) && limit > 0 && limit <= 20_000 ? limit : 20_000;
  const processId = randomUUID(), records = new Array(capacity);
  let count = 0, cursor = 0, dropped = 0, failures = 0, sequence = 0;
  function emit(record) {
    try {
      const item = { schemaVersion: 1, processId, sequence: ++sequence, ...record };
      records[cursor] = item; cursor = (cursor + 1) % capacity;
      if (count < capacity) count++; else dropped++;
      // The production recorder has no external sink; this seam exercises
      // failure isolation without putting file/network I/O in a request.
      if (sink) sink(structuredClone(item));
    } catch { failures++; }
  }
  function start(stage, links = {}, parentSpanId) {
    if (!stages.has(stage)) return () => {};
    try {
      const spanId = randomUUID(), started = mono(), at = new Date(wall()).toISOString();
      if (!Number.isFinite(started)) return () => {};
      const safe = safeLinks(links);
      const base = { stage, spanId, ...(UUID.test(parentSpanId || '') ? { parentSpanId } : {}), ...safe };
      emit({ ...base, event: 'start', at, monoMs: started });
      let ended = false;
      const end = success => {
        if (ended) return;
        ended = true;
        try {
          const finished = mono();
          if (!Number.isFinite(finished) || finished < started) { failures++; return; }
          emit({ ...base, ...safeLinks(end.links), event: 'end', at: new Date(wall()).toISOString(),
            monoMs: finished, elapsedMs: finished - started, success: success === true });
        } catch { failures++; }
      };
      end.spanId = spanId;
      return end;
    } catch { failures++; return () => {}; }
  }
  return { start, snapshot() {
    const items = Array.from({ length: count }, (_, index) => records[(cursor - count + index + capacity) % capacity]);
    return structuredClone({ schemaVersion: 1, processId, checkedAt: new Date(wall()).toISOString(),
      capacity, dropped, failures, sequence, items });
  } };
}

const recorder = createDirectorTimingRecorder();
export function directorTimingContext() { return safeLinks(storage.getStore()?.links); }
export function directorTimingLinks(links) {
  const current = storage.getStore();
  if (current) Object.assign(current.links, safeLinks(links));
}
export function directorTimingStart(stage, links = {}) {
  const current = storage.getStore();
  // Owner spans outside a timed Director request are deliberately not recorded.
  if (!current) return () => {};
  const end = recorder.start(stage, { ...current.links, ...safeLinks(links) }, current.spanId);
  end.links = current.links;
  return end;
}
export function directorTimingRun(stage, links, fn) {
  const current = storage.getStore();
  if (!current && !['http-request', 'mcp-callback'].includes(stage)) return fn();
  const context = { links: { ...current?.links, ...safeLinks(links) } };
  const end = recorder.start(stage, context.links, current?.spanId);
  context.spanId = end.spanId; end.links = context.links;
  return storage.run(context, () => {
    try {
      const result = fn();
      if (result && typeof result.then === 'function') return result.then(value => { end(value?.isError !== true); return value; }, error => { end(false); throw error; });
      end(result?.isError !== true); return result;
    } catch (error) { end(false); throw error; }
  });
}
export function directorTimingSnapshot() { return recorder.snapshot(); }

// Headers are correlation hints only. No auth, ownership or approval uses them.
export function directorTimingHttpObserver(request, response) {
  const path = String(request.url || '').split('?')[0];
  if (!path.startsWith('/api/director/mcp/') && !(path.startsWith('/api/mcp/operations/')
    && UUID.test(request.headers?.['x-awiw-timing-call'] || ''))) return undefined;
  if (path === '/api/director/mcp/timing') return undefined;
  const links = safeLinks({ callId: request.headers?.['x-awiw-timing-call'],
    httpRequestId: UUID.test(request.headers?.['x-awiw-timing-request'] || '') ? request.headers['x-awiw-timing-request'] : randomUUID(),
    transportId: request.headers?.['x-awiw-timing-transport'],
    projectId: /^\/api\/director\/mcp\/projects\/(director_[a-f0-9-]{36})(?:\/|$)/.exec(path)?.[1] });
  let handlerEnd, responseEnd, rootEnd, rootDone = false, handlerDone = false, responseDone = false;
  let handlerSuccess = false, responseSuccess = false;
  const maybeFinish = () => { if (handlerDone && responseDone && !rootDone) { rootDone = true; rootEnd?.(handlerSuccess && responseSuccess); } };
  return {
    run(fn) {
      const context = { links };
      rootEnd = recorder.start('http-request', links);
      rootEnd.links = links; context.spanId = rootEnd.spanId;
      return storage.run(context, () => {
        handlerEnd = directorTimingStart('http-handler');
        responseEnd = directorTimingStart('http-response-finish');
        return fn();
      });
    },
    handlerEnd(success) { handlerEnd?.(success); handlerDone = true; handlerSuccess = success; maybeFinish(); },
    responseEnd(success) { responseEnd?.(success); responseDone = true; responseSuccess = success; maybeFinish(); },
  };
}
