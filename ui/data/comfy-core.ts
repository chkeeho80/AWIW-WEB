// ComfyUI's own version in one environment: what is installed, what is new, the version kept from before, and the change
// that runs or ended last (backend/comfy-core-care.mjs). A whole read when it is first shown, when a change ended and
// every ten minutes; in between only the change is asked, every second while one runs.
import { appRequest } from '../../shared/app-request.js';
import { createLive, failureOf, isAbort, keyed, readFrom, type Reading, unread } from './live.ts';
import type { CoreCare, CoreVersion, NodeCare } from './comfy-types.ts';

const route = (environmentId: string, path = '') => `/api/comfy/environments/${encodeURIComponent(environmentId)}/core${path}`;
const WHOLE_MS = 10 * 60_000;
type Answer = { care: CoreVersion['care']; making: boolean };

export const isCoreCare = (care: CoreCare | NodeCare | null | undefined): care is CoreCare => care?.action === 'core';

export const comfyCoreOf = keyed(environmentId => {
  const whole = readFrom<CoreVersion>(route(environmentId)); let readAt = 0;
  return createLive<Reading<CoreVersion>>({
    initial: unread(), delay: ({ data }) => data?.care && !data.care.finishedAt ? 1000 : 4000, pauseWhenHidden: true,
    async read(current, signal) {
      if (current.data && Date.now() - readAt < WHOLE_MS) try {
        const { care, making }: Answer = await appRequest(route(environmentId, '/care'), { signal }), was = current.data.care;
        const ended = care?.finishedAt && (care.id !== was?.id || !was.finishedAt);
        if (!ended) return JSON.stringify([care, making]) === JSON.stringify([was, current.data.making]) && !current.error ? current : { data: { ...current.data, care, making }, error: null };
      } catch (error) { if (isAbort(error)) throw error; return { ...current, error: failureOf(error) }; }
      const next = await whole(current, signal); if (!next.error) readAt = Date.now();
      return next;
    },
  });
});

async function post(environmentId: string, action: string, body: Record<string, unknown> = {}) {
  const reply = await appRequest(route(environmentId, `/${action}`), { body }), live = comfyCoreOf(environmentId), { data } = live.get();
  if ('installed' in reply) live.set({ data: reply, error: null });
  else if (data) live.set({ data: { ...data, care: reply.care }, error: null });
  live.nudge();
}
/** Takes ComfyUI to its new version, or puts the kept one back. */
export const changeCore = (environmentId: string, way: 'update' | 'back') => post(environmentId, 'change', { way });
export const cancelCore = (environmentId: string) => post(environmentId, 'cancel');
/** The result of the last change was seen. */
export const closeCore = (environmentId: string) => post(environmentId, 'close');
/** Asks the official release list now. */
export const checkCore = (environmentId: string) => post(environmentId, 'check');
/** Removes the copies nothing goes back to any more. */
export const clearCoreCopies = (environmentId: string) => post(environmentId, 'clear');
export const coreOutput = async (environmentId: string, signal?: AbortSignal): Promise<string> => (await appRequest(route(environmentId, '/output'), { signal })).output;
