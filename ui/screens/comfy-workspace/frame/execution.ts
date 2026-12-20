// The run report from ComfyUI's AWIW extension (channel awiw-comfy-execution, version 1): subscribe, a heartbeat every
// 5 s, "disconnected" after 15 s of silence, subscribe again when the extension says ready or the canvas reloads.
// The contract with resources/awiw-comfy-nodes/web/ExecutionProgress/execution_monitor.js does not change.
// Moved from src/comfy-execution.js (2026-12-20, round 5); the bar draws what this reports.
import { validSnapshot, type Snapshot } from '../view.ts';

const CHANNEL = 'awiw-comfy-execution', VERSION = 1, HEARTBEAT_MS = 5000, STALE_MS = 15000;
const LOOPBACK = ['127.0.0.1', 'localhost', '[::1]'];
const empty: Snapshot = { status: 'disconnected', promptId: null, startedAt: null, endedAt: null, completed: 0, total: null, percent: null, node: null, queueRemaining: null };

export type RunReport = { snapshot: Snapshot | null; frozenAt: number | null };

export function watchExecution(onChange: (report: RunReport) => void, eventTarget: Pick<Window, 'addEventListener' | 'removeEventListener'> = window) {
  let frame: HTMLIFrameElement | null = null, origin = '', subscriptionId = '', snapshot: Snapshot | null = null;
  let receivedAt = 0, subscribedAt = 0, frozenAt: number | null = null;
  let heartbeat: ReturnType<typeof setInterval> | undefined, frameEvents: AbortController | null = null;
  const publish = () => onChange({ snapshot, frozenAt });
  function send(type: string) {
    if (!frame?.contentWindow || !origin || !subscriptionId) return false;
    try { frame.contentWindow.postMessage({ channel: CHANNEL, version: VERSION, type, subscriptionId }, origin); return true; } catch { return false; }
  }
  function disconnected() {
    if (snapshot?.status === 'disconnected') return;
    frozenAt = Date.now(); snapshot = { ...(snapshot ?? empty), status: 'disconnected' }; publish();
  }
  function subscribe(rotate = false) {
    if (rotate) { send('unsubscribe'); subscriptionId = crypto.randomUUID(); snapshot = null; receivedAt = 0; subscribedAt = Date.now(); frozenAt = null; publish(); }
    if (!send('subscribe')) disconnected();
  }
  const listener = (event: MessageEvent) => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== origin) return;
    const message = event.data;
    if (!message || message.channel !== CHANNEL || message.version !== VERSION) return;
    if (message.type === 'ready') { subscribe(); return; }
    if (message.type !== 'snapshot' || message.subscriptionId !== subscriptionId || !validSnapshot(message.snapshot)) return;
    const incoming: Snapshot = message.snapshot, previous = snapshot;
    snapshot = { status: incoming.status, promptId: incoming.promptId, startedAt: incoming.startedAt, endedAt: incoming.endedAt, completed: incoming.completed,
      total: incoming.total, percent: incoming.percent, queueRemaining: incoming.queueRemaining,
      node: incoming.node ? { id: incoming.node.id, label: incoming.node.label, value: incoming.node.value, max: incoming.node.max, percent: incoming.node.percent } : null };
    receivedAt = Date.now();
    if (snapshot.status === 'running') frozenAt = null;
    else if (frozenAt === null || previous?.status === 'running' || previous?.promptId !== snapshot.promptId || previous?.startedAt !== snapshot.startedAt) frozenAt = receivedAt;
    publish();
  };
  function detach() {
    send('unsubscribe');
    clearInterval(heartbeat); heartbeat = undefined; frameEvents?.abort(); frameEvents = null;
    if (frame) eventTarget.removeEventListener('message', listener as EventListener);
    frame = null; origin = ''; subscriptionId = ''; snapshot = null; receivedAt = 0; subscribedAt = 0; frozenAt = null;
  }
  return {
    /** The canvas to follow (null: none, or it is reloading). */
    setFrame(next: HTMLIFrameElement | null) {
      if (next === frame) return;
      detach(); publish();
      if (!next) return;
      try {
        const url = new URL(next.dataset.source || next.src);
        if (url.protocol !== 'http:' || !LOOPBACK.includes(url.hostname) || url.username || url.password) return;
        origin = url.origin;
      } catch { return; }
      frame = next; frameEvents = new AbortController();
      eventTarget.addEventListener('message', listener as EventListener);
      frame.addEventListener('load', () => subscribe(true), { signal: frameEvents.signal });
      subscribe(true);
      heartbeat = setInterval(() => {
        if (Date.now() - (receivedAt || subscribedAt) >= STALE_MS) disconnected();
        if (!send('subscribe')) disconnected();
      }, HEARTBEAT_MS);
    },
    stop: detach,
  };
}
