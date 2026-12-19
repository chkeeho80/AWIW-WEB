// The console of one ComfyUI environment: its sessions, the selected session's output and saved commands.
// One poll per environment (old src/comfy-terminal.js 94-124): every 0.65 s while the selected session works, every 3 s
// otherwise, skipped while the page is hidden. Only new output is asked for (`after` = the cursor) and added to what
// was read. A session removed elsewhere (404) falls back to the server's own choice.
import { appRequest } from '../../shared/app-request.js';
import { createLive, failureOf, isAbort, keyed, type Failure } from './live.ts';
import type { TerminalReply, TerminalSession } from './comfy-types.ts';

export type TerminalValue = {
  reply: TerminalReply | null;
  /** The session asked for ('' = the server picks: the newest live one, else the newest). */
  sessionId: string;
  /** Everything read of that session's transcript, at most the server's limit. */
  output: string;
  cursor: number | null;
  error: Failure | null;
};
const WORKING = ['starting', 'running', 'interrupting'];
const route = (environmentId: string) => `/api/comfy/environments/${encodeURIComponent(environmentId)}/terminal`;

/** The session `value` shows, when the last reply holds it. */
export const selectedSession = (value: TerminalValue): TerminalSession | null =>
  value.reply?.session && value.reply.session.id === value.sessionId ? value.reply.session : null;

/** A reply joined to what was read before: new output is added when it continues at the cursor; another session starts over. */
function mergeTerminal(current: TerminalValue, reply: TerminalReply): TerminalValue {
  const incoming = reply.session;
  const same = Boolean(incoming) && incoming?.id === current.sessionId;
  let output = same ? current.output : '', cursor = same ? current.cursor : null;
  if (incoming) {
    output = incoming.outputIsDelta && cursor === incoming.outputStart ? output + incoming.output : incoming.output;
    output = output.slice(-(reply.capabilities?.transcriptLimit || 131072));
    cursor = incoming.outputEnd;
  } else { output = ''; cursor = null; }
  return { reply, sessionId: incoming?.id ?? '', output, cursor, error: null };
}

async function readTerminal(environmentId: string, current: TerminalValue, signal: AbortSignal): Promise<TerminalValue> {
  const query = new URLSearchParams();
  if (current.sessionId) query.set('sessionId', current.sessionId);
  if (current.sessionId && current.cursor != null) query.set('after', String(current.cursor));
  try {
    return mergeTerminal(current, await appRequest(route(environmentId) + (query.size ? `?${query}` : ''), { signal }));
  } catch (error) {
    if (isAbort(error)) throw error;
    const failure = failureOf(error);
    if (current.sessionId && failure.status === 404) return readTerminal(environmentId, { ...current, sessionId: '', output: '', cursor: null }, signal);
    return { ...current, error: failure };
  }
}

export const terminalOf = keyed(environmentId => createLive<TerminalValue>({
  initial: { reply: null, sessionId: '', output: '', cursor: null, error: null },
  read: (current, signal) => readTerminal(environmentId, current, signal),
  delay: value => WORKING.includes(selectedSession(value)?.status ?? '') ? 650 : 3000,
  pauseWhenHidden: true,
}));

/** Shows another session: its transcript is read from the start. */
export function showSession(environmentId: string, sessionId: string) {
  const live = terminalOf(environmentId);
  live.set({ ...live.get(), sessionId, output: '', cursor: null, error: null });
  live.nudge();
}

type TerminalAction =
  | { action: 'create' | 'interrupt' | 'end' | 'delete-session' }
  | { action: 'restore-session'; sessionId: string }
  | { action: 'command'; command: string } | { action: 'input'; text: string }
  | { action: 'save-command'; command: string } | { action: 'delete-command'; id: string };

/** Sends one action for the selected session; the answer (the new snapshot) is stored at once. Failures throw. */
export async function terminalAction(environmentId: string, request: TerminalAction) {
  const live = terminalOf(environmentId), current = live.get();
  const body = { ...(current.sessionId ? { sessionId: current.sessionId } : {}), ...request };
  const reply: TerminalReply = await appRequest(route(environmentId), { body });
  live.set(mergeTerminal(live.get(), reply));
  live.nudge();
}
