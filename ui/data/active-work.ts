// The work going on now, wherever it was started: one live value for the side menu's work line and the Records screen.
// Asked every 1.5 s while something runs and every 3 s otherwise; after failed reads it waits longer (30 s at most).
import { activityProgressPercent } from '../../shared/activity-progress.js';
import { createLive, readFrom, unread } from './live.ts';
import type { Entry } from './records.ts';

export type Work = {
  /** The one shown: it stays while it runs, then the next running one, then the first waiting one. */
  primary: Entry | null; percent: number | null;
  total: number; items: Entry[];
  /** The latest read failed or was not complete: what is shown is from `observedAt`. */
  stale: boolean; observedAt: number; misses: number;
  handover: Handover | null;
};
type Reply = { items: Entry[]; total: number; aiHandover?: Handover | null; availability?: { status?: string } };
const readWork = readFrom<Reply>('/api/activity/work?limit=8', 8000);

/** One AI took over from another that stopped, reached its limit or lost its login (backend/ai-brain.mjs). */
type Handover = { id: number; from: string; to: string; reason: 'quiet' | 'limit' | 'login' | 'failed'; at: string };
/** `null` until the first answer. */
export const activeWork = createLive<Work | null>({
  initial: null,
  async read(current, signal) {
    const { data } = await readWork(unread(), signal), stale = !data || data.availability?.status === 'partial';
    const known = data && (!stale || data.items.length || !current?.total) ? data : { items: current?.items ?? [], total: current?.total ?? 0 };
    const same = known.items.find(item => item.id === current?.primary?.id);
    const primary = (same?.status === 'running' ? same : known.items.find(item => item.status === 'running') ?? same ?? known.items[0]) ?? null;
    return { primary, percent: primary && activityProgressPercent(primary), total: known.total, items: known.items, handover: data?.aiHandover ?? current?.handover ?? null,
      stale: stale || primary?.observationStatus === 'disconnected', observedAt: stale ? current?.observedAt ?? 0 : Date.now(), misses: stale ? (current?.misses ?? 0) + 1 : 0 };
  },
  delay: value => Math.min(30_000, (value?.total ? 1500 : 3000) * 2 ** Math.min(value?.misses ?? 0, 4)),
  pauseWhenHidden: true,
});
