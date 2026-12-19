// Requests to ComfyUI's AWIW extension and their replies (the workflow, import and LoRA channels): every request has
// its own id, a reply counts only from that canvas's window and origin and only for an open request, a time limit
// rejects with 'bridge-unavailable', a reconnect (the canvas loaded again) cancels what is open, and the same
// document's repeated "ready" is heard once. Ported as it was from src/comfy-node-bridge.js (2026-12-20, round 6).
// Error codes from the extension: stale-workflow, stale-target, stale-session, stale-text, workflow-loading,
// workflow-busy, no-workflow; ours: bridge-unavailable.
import { channelTarget } from './messages.ts';

const version = 1;
const aborted = () => new DOMException('The workspace changed.', 'AbortError');
const message = (value: string | (() => string)) => typeof value === 'function' ? value() : value;
type Target = Pick<Window, 'addEventListener' | 'removeEventListener'>;
type Options = { channel: string; eventTarget?: Target; timeoutMs?: number; unavailableMessage?: string | (() => string); failedMessage?: string | (() => string) };
type Open = { resolve(value: Record<string, unknown>): void; reject(error: unknown): void; timer: ReturnType<typeof setTimeout> };
export type BridgeError = Error & { code?: string };

export function createNodeBridge({ channel, eventTarget = channelTarget(channel), timeoutMs = 12000, unavailableMessage = 'The ComfyUI workspace is unavailable.', failedMessage = 'The request failed.' }: Options) {
  let frame: HTMLIFrameElement | null = null, origin = '', listener: ((event: MessageEvent) => void) | null = null;
  const requests = new Map<string, Open>();
  const unavailable = () => Object.assign(new Error(message(unavailableMessage)), { code: 'bridge-unavailable' });
  function cancel() { for (const item of requests.values()) { clearTimeout(item.timer); item.reject(aborted()); } requests.clear(); }
  function disconnect() { cancel(); if (listener) eventTarget.removeEventListener('message', listener as EventListener); listener = null; frame = null; origin = ''; }
  function connect(next: HTMLIFrameElement, onReady: () => void = () => {}) {
    disconnect(); frame = next; origin = new URL(next.dataset.source ?? '').origin;
    let readySession = '';
    listener = event => {
      if (event.source !== frame?.contentWindow || event.origin !== origin) return;
      const value = event.data;
      if (!value || value.channel !== channel || value.version !== version) return;
      if (value.type === 'ready' && typeof value.sessionId === 'string' && value.sessionId !== readySession) { readySession = value.sessionId; onReady(); return; }
      if (value.type !== 'result' || typeof value.requestId !== 'string') return;
      const item = requests.get(value.requestId); if (!item) return;
      requests.delete(value.requestId); clearTimeout(item.timer);
      if (value.ok === true && value.data && typeof value.data === 'object') item.resolve(value.data);
      else item.reject(Object.assign(new Error(value.error?.message || message(failedMessage)), { code: value.error?.code || 'failed' }));
    };
    eventTarget.addEventListener('message', listener as EventListener);
  }
  function request(type: string, payload: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const target = frame?.contentWindow;
    if (!target) return Promise.reject(unavailable());
    return new Promise((resolve, reject) => {
      const requestId = crypto.randomUUID(), timer = setTimeout(() => { requests.delete(requestId); reject(unavailable()); }, timeoutMs);
      requests.set(requestId, { resolve, reject, timer });
      try { target.postMessage({ ...payload, channel, version, type, requestId }, origin); } catch (error) { clearTimeout(timer); requests.delete(requestId); reject(error); }
    });
  }
  return { connect, disconnect, cancel, request };
}
