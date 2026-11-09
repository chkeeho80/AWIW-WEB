import { performance } from 'node:perf_hooks';

const stages = new Set(['gallery.scanBatch', 'gallery.progressWrite', 'gallery.progressActivity',
  'gallery.searchStep', 'gallery.presenceStep', 'gallery.relationStep',
  'activity.capture', 'activity.observe', 'activity.providerScan', 'activity.providerSync', 'activity.providerComfy']);

// Process-local numeric diagnostics only. No file names, content, IDs or disk
// writes. The hot path retains at most 64 slow synchronous sections.
export function createRuntimeLatencyProbe({ clock = () => performance.now(),
  eventLoop = previous => performance.eventLoopUtilization(previous), thresholdMs = 20, capacity = 64 } = {}) {
  const counters = new Map(), slow = [];
  function measure(stage, read) {
    if (!stages.has(stage)) return read();
    const started = clock();
    try { return read(); }
    finally {
      const finished = clock(), ms = Math.max(0, finished - started), row = counters.get(stage) || { calls: 0, ms: 0 };
      row.calls++; row.ms += ms; counters.set(stage, row);
      if (ms >= thresholdMs) { slow.push({ stage, ms, at: finished }); if (slow.length > capacity) slow.splice(0, slow.length - capacity); }
    }
  }
  function snapshot() { return { at: clock(), counters: Object.fromEntries([...counters].map(([key, value]) => [key, { ...value }])), eventLoop: eventLoop() }; }
  function since(before) {
    const after = snapshot(), sections = {};
    for (const [stage, value] of Object.entries(after.counters)) {
      const calls = value.calls - (before?.counters?.[stage]?.calls || 0), ms = value.ms - (before?.counters?.[stage]?.ms || 0);
      if (calls) sections[stage] = { calls, ms };
    }
    const loop = eventLoop(before?.eventLoop);
    return { elapsedMs: Math.max(0, after.at - (before?.at ?? after.at)),
      eventLoop: { activeMs: loop.active, idleMs: loop.idle, utilization: loop.utilization }, sections,
      slow: slow.filter(row => row.at >= (before?.at ?? 0)).map(({ at, ...row }) => ({ ...row, agoMs: Math.max(0, after.at - at) })) };
  }
  return { measure, snapshot, since };
}

const probe = createRuntimeLatencyProbe();
export const measureRuntimeSync = (stage, read) => probe.measure(stage, read);
export const runtimeLatencySnapshot = () => probe.snapshot();
export const runtimeLatencySince = before => probe.since(before);
