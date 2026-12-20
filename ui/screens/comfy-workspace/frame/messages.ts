// The one place that hears the canvases (design 2-5): a single `message` listener on the window, which keeps only
// messages from a canvas iframe of ours (its window and its origin) and hands each to the listeners of its channel.
// The channel modules (reload.ts, execution.ts, bridge.ts) take `channelTarget(channel)` as their event target, so
// their own source and request checks stay as they were. The five channels are the contract with
// resources/awiw-comfy-nodes/web/ and do not change: awiw-comfy-workflow-import, awiw-comfy-workflow, awiw-comfy-lora,
// awiw-comfy-execution (awiw-comfy-prompt went with decision 2).
type Listener = (event: MessageEvent) => void;
type Target = Pick<Window, 'addEventListener' | 'removeEventListener'>;

const canvases = new Set<HTMLIFrameElement>();
const listeners = new Map<string, Set<Listener>>();
let heard: Target | null = null;

const originOf = (frame: HTMLIFrameElement) => { try { return new URL(frame.dataset.source ?? '').origin; } catch { return ''; } };
/** A message counts only when it comes from one of the canvases, from the origin the canvas was opened at. */
const fromCanvas = (event: MessageEvent) => [...canvases].some(frame => event.source !== null && frame.contentWindow === event.source && originOf(frame) === event.origin);

function hear(event: MessageEvent) {
  const channel = (event.data as { channel?: unknown } | null)?.channel;
  if (typeof channel !== 'string' || !fromCanvas(event)) return;
  for (const listener of [...listeners.get(channel) ?? []]) listener(event);
}
function settle(window: Target) {
  const any = [...listeners.values()].some(set => set.size > 0);
  if (any && !heard) { heard = window; window.addEventListener('message', hear as EventListener); }
  if (!any && heard) { heard.removeEventListener('message', hear as EventListener); heard = null; }
}

/** The stage tells which iframes are canvases (made, forgotten). */
export const canvasMessages = {
  admit(frame: HTMLIFrameElement) { canvases.add(frame); },
  dismiss(frame: HTMLIFrameElement) { canvases.delete(frame); },
};

/** An event target for one channel: what it is given to listen to arrives through the one window listener above. */
export function channelTarget(channel: string, window: Target = globalThis.window): Target {
  return {
    addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
      if (type !== 'message') return;
      const set = listeners.get(channel) ?? new Set<Listener>();
      set.add(listener as Listener); listeners.set(channel, set); settle(window);
    },
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
      if (type !== 'message') return;
      listeners.get(channel)?.delete(listener as Listener); settle(window);
    },
  } as Target;
}
