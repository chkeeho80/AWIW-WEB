// The Node.js AWIW runs on, and a newer one of the same major when nodejs.org has it. Read when Settings is open, every
// 2.5 s while it is being got or AWIW is starting again with it. Looking by itself follows the same choice as AWIW's own
// updates (checkOnStart), at most once a day; changing waits for the press.
import { appRequest } from '../../shared/app-request.js';
import { appUpdates, checkOnStart } from './app-updates.ts';
import { createLive, failureOf, isAbort, unread, type Reading } from './live.ts';

export type NodeUpdates = { current: string; supported: boolean; status: 'idle' | 'checking' | 'preparing' | 'restarting'; canApply: boolean; activeTaskCount: number;
  latest: { version: string; date: string | null; security: boolean } | null; checkedAt: string | null; error: { code: string; message: string } | null;
  progress: { phase: string; received: number; total: number } | null; failed: { version: string; reason: string; at: string | null } | null };
/** `awaiting`: the version AWIW is starting again with, until it answers (ten minutes at most); `changed`: it answered with it. */
export type NodeReading = Reading<NodeUpdates> & { awaiting: { version: string; until: number } | null; changed: boolean; asked: number };

const DAY = 24 * 60 * 60 * 1000, WAIT = 10 * 60 * 1000;
const ask = (path = '', body?: object): Promise<NodeUpdates> => appRequest(`/api/app/node${path}`, { body, cache: 'no-store', signal: AbortSignal.timeout(30000) });

export const nodeUpdates = createLive<NodeReading>({
  initial: { ...unread<NodeUpdates>(), awaiting: null, changed: false, asked: 0 },
  async read(value, signal) {
    let data: NodeUpdates;
    try { data = await appRequest('/api/app/node', { cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) }); }
    catch (error) {
      if (isAbort(error)) throw error;
      if (value.awaiting && Date.now() < value.awaiting.until) return { ...value, data: value.data && { ...value.data, status: 'restarting' } };
      return { ...value, error: failureOf(error), awaiting: null };
    }
    if (data.supported && data.status === 'idle' && checkOnStart() && Date.now() - Math.max(value.asked, Date.parse(data.checkedAt ?? '') || 0) > DAY) setTimeout(() => void checkNode()); // once this reading is in place
    // Back at rest: either it runs the new Node now, or it says why not.
    if (data.status !== 'idle' || !value.awaiting) return { ...value, data, error: null };
    appUpdates.nudge(); // it could not be read while AWIW was closed
    return { ...value, data, error: null, awaiting: null, changed: data.current === value.awaiting.version };
  },
  delay: value => value.awaiting || value.data && value.data.status !== 'idle' ? 2500 : null,
});

async function send(path: string, body: object, before: Partial<NodeReading>) {
  nodeUpdates.set({ ...nodeUpdates.get(), error: null, ...before });
  try { nodeUpdates.set({ ...nodeUpdates.get(), data: await ask(path, body) }); }
  catch (error) { nodeUpdates.set({ ...nodeUpdates.get(), error: failureOf(error), awaiting: null }); nodeUpdates.nudge(); }
}
export function checkNode() {
  const { data } = nodeUpdates.get();
  return data && data.status === 'idle' ? send('/check', {}, { asked: Date.now(), data: { ...data, status: 'checking' } }) : Promise.resolve();
}
export function applyNode() {
  const { data } = nodeUpdates.get(), version = data?.latest?.version;
  return version && data.canApply ? send('/apply', { version }, { changed: false, awaiting: { version, until: Date.now() + WAIT } }) : Promise.resolve();
}
