// What is being sent to YouTube. Each step is first asked for as an operation, shown in the review window with exactly what will be
// sent, and runs only when the owner approves it there. One at a time for the whole app window: it goes on when the page is left, and
// nothing is ever repeated by itself.
import { answerOperation, operationOf, requestYoutubeWrite, type Receipt, type YoutubeJob } from '../../data/youtube.ts';
import { failureOf } from '../../data/live.ts';
import type { Step } from './draft.ts';

/** asking: the request is on its way · review: waits for the owner · sending · done · stopped: refused, or closed without an answer and dropped ·
 *  failed: nothing was changed · unsure: YouTube's answer never came. */
type State = 'asking' | 'review' | 'sending' | 'done' | 'stopped' | 'failed' | 'unsure';
export type Sending = { /** The film's id on the channel, or the library video's. */ film: string; state: State; step: Step; left: Step[]; id: string; receipt: Receipt | null; job: YoutubeJob | null; code: string | null; answering: boolean };

let now: Sending | null = null, unwatch: (() => void) | undefined;
const watchers = new Set<(now: Sending | null) => void>();
const change = (next: Partial<Sending>) => { if (now) { now = { ...now, ...next }; for (const watch of [...watchers]) watch(now); } };
export const sending = { get: () => now, subscribe(watch: (now: Sending | null) => void) { watchers.add(watch); watch(now); return () => { watchers.delete(watch); }; } };
export const isBusy = () => now !== null && ['asking', 'review', 'sending'].includes(now.state);

export function send(film: string, steps: readonly Step[]) {
  const [step, ...left] = steps;
  if (isBusy() || !step) return;
  const id = crypto.randomUUID();
  now = { film, state: 'asking', step, left, id, receipt: null, job: null, code: null, answering: false };
  change({});
  unwatch?.();
  void requestYoutubeWrite(id, step.tool, step.input).then(() => follow(id), error => {
    const { code, status } = failureOf(error);
    // An answer says it was refused; without one it may be waiting, which its receipt tells.
    if (status) change({ state: 'failed', code }); else follow(id);
  });
}
function follow(id: string) {
  unwatch = operationOf(id).subscribe(({ data, error }) => {
    if (now?.id !== id) return;
    if (!data) { if (error) { unwatch?.(); change({ state: error.status === 404 ? 'failed' : 'unsure', code: error.code }); } return; }
    const { receipt, job } = data, status = job?.status ?? receipt.status;
    const state: State = ['complete', 'succeeded'].includes(status) || status === 'completed' && !receipt.result?.jobId ? 'done' : ['pending', 'requested'].includes(status) ? 'review'
      : ['denied', 'expired', 'canceled', 'cancelled'].includes(status) ? 'stopped' : status === 'failed' ? 'failed' : status === 'uncertain' ? 'unsure' : 'sending';
    const { film, left } = now;
    change({ state, receipt, job, code: job?.errorCode ?? null });
    if (state === 'done' && left.length) send(film, left);
  });
  operationOf(id).nudge();
}
export async function answer(decision: 'approve' | 'deny') {
  const receipt = now?.receipt;
  if (!now || now.answering || now.state !== 'review' || !receipt?.digest || !receipt.review) return;
  change({ answering: true });
  try { await answerOperation(now.id, decision, receipt.digest); change({ answering: false, state: decision === 'deny' ? 'stopped' : 'sending' }); }
  catch (error) { change({ answering: false, state: 'unsure', code: failureOf(error).code }); }
}
/** The page has said how it ended. */
export function forget() { if (isBusy()) return; unwatch?.(); now = null; for (const watch of [...watchers]) watch(null); }
