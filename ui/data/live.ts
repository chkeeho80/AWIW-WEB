// One shared, self-refreshing value per server resource. However many parts of the screen watch it,
// the server is asked once per round; with no watcher left it stops asking.
//
// - A round runs `read` and stores what it returns. Rounds never overlap: a nudge during a round runs one more right after.
// - A read that hands back the value it was given changed nothing: the watchers are not told.
// - `delay(value)` says when the next round starts (ms), or null to wait for a nudge.
// - `set(value)` stores a value the screen already has (an action's answer). A round that started before it is
//   thrown away and read again, so an older reply never overwrites it.
// - refresh() reads again now unless a round is already on its way (a page that opens and wants the latest value,
//   without asking twice when its own subscribe just started a round).
// - `await fresh(signal)` gives the answer of a round that starts now, changed or not: what a screen uses in place of a
//   request of its own. Everyone who watches hears the same answer.
// - pauseWhenHidden: while the page is hidden a due round is skipped and tried again after the same delay, or as soon as
//   the page is shown again.
// - A setting saved in another window of AWIW: every value on show is read again at once.
import { appRequest } from '../../shared/app-request.js';
import { onSavedElsewhere } from '../../shared/other-windows.js';

type Live<T> = {
  get(): T;
  set(value: T): void;
  subscribe(watch: (value: T) => void): () => void;
  nudge(): void;
  refresh(): void;
  fresh(signal?: AbortSignal): Promise<T>;
};
type LiveOptions<T> = {
  initial: T;
  read(current: T, signal: AbortSignal): Promise<T>;
  delay(value: T): number | null;
  pauseWhenHidden?: boolean;
};

/** What a failed request leaves for the screen to show. */
export type Failure = { message: string; status: number | null; code: string | null };
export function failureOf(error: unknown): Failure {
  const value = error as { message?: unknown; status?: unknown; code?: unknown } | null;
  return {
    message: typeof value?.message === 'string' && value.message ? value.message : String(error),
    status: typeof value?.status === 'number' ? value.status : null,
    code: typeof value?.code === 'string' ? value.code : null,
  };
}
export const isAbort = (error: unknown) => (error as { name?: unknown } | null)?.name === 'AbortError';

/** A server value as last read: `data` stays from the last good read; `error` says the latest read failed. */
export type Reading<T> = { data: T | null; error: Failure | null };
export const unread = <T>(): Reading<T> => ({ data: null, error: null });
/** The `read` of a value that is one GET of `url`. */
export function readFrom<T>(url: string, timeoutMs?: number) {
  return async (current: Reading<T>, signal: AbortSignal): Promise<Reading<T>> => {
    try {
      const data: T = await appRequest(url, { signal: timeoutMs ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : signal });
      return { data, error: null };
    } catch (error) {
      if (isAbort(error)) throw error;
      return { ...current, error: failureOf(error) };
    }
  };
}

const onShow = new Set<{ nudge(): void }>();
onSavedElsewhere(() => { for (const live of [...onShow]) live.nudge(); });

export function createLive<T>({ initial, read, delay, pauseWhenHidden = false }: LiveOptions<T>): Live<T> {
  let value = initial, version = 0, running = false, again = false;
  let timer: ReturnType<typeof setTimeout> | undefined, controller: AbortController | null = null;
  const watchers = new Set<(value: T) => void>();
  /** Rounds begun so far, and who waits for the answer of a round begun later. */
  let rounds = 0;
  const waiting = new Set<{ from: number; done(value: T): void }>();
  const publish = () => { for (const watch of [...watchers]) watch(value); };
  const schedule = (ms: number | null) => {
    clearTimeout(timer); timer = undefined;
    if (ms !== null && watchers.size) timer = setTimeout(tick, ms);
  };
  function tick() {
    timer = undefined;
    if (pauseWhenHidden && globalThis.document?.hidden) { document.addEventListener?.('visibilitychange', shown, { once: true }); schedule(delay(value)); return; }
    void round();
  }
  const shown = () => { if (timer !== undefined) schedule(0); };
  async function round() {
    if (running) { again = true; return; }
    running = true; again = false;
    const mine = ++rounds;
    const started = version, signal = (controller = new AbortController()).signal;
    try {
      const next = await read(value, signal);
      if (signal.aborted) return;
      if (version !== started) { again = true; return; }
      if (next !== value) { value = next; version++; publish(); }
      for (const wait of [...waiting]) if (wait.from < mine) wait.done(value);
    } catch (error) {
      if (!isAbort(error)) throw error;
    } finally {
      // After the last watcher left, this round was cancelled and may no longer own the state.
      if (controller?.signal === signal) {
        running = false; controller = null;
        if (again) void round(); else schedule(delay(value));
      }
    }
  }
  const live: Live<T> = {
    get: () => value,
    set(next) { value = next; version++; publish(); if (!running) schedule(delay(value)); },
    subscribe(watch) {
      watchers.add(watch);
      if (watchers.size === 1) { onShow.add(live); clearTimeout(timer); void round(); }
      return () => {
        if (!watchers.delete(watch) || watchers.size) return;
        onShow.delete(live);
        clearTimeout(timer); timer = undefined; controller?.abort(); controller = null; running = false; again = false;
      };
    },
    nudge() { if (!watchers.size) return; clearTimeout(timer); timer = undefined; void round(); },
    refresh() { if (watchers.size && !running) { clearTimeout(timer); timer = undefined; void round(); } },
    fresh: signal => new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(signal.reason); return; }
      const wait = { from: rounds, done: (answer: T) => { leave(); resolve(answer); } };
      const cancel = () => { leave(); reject(signal!.reason); };
      const leave = () => { waiting.delete(wait); signal?.removeEventListener('abort', cancel); stop(); };
      waiting.add(wait); signal?.addEventListener('abort', cancel, { once: true });
      const stop = live.subscribe(() => {});
      if (rounds === wait.from) live.nudge();
    }),
  };
  return live;
}

/**
 * "Watch closely": a value most parts read now and then (every 15 s) is read faster while a part that shows it in
 * full holds one of these. `delay` asks `close()`; taking one asks the server at once.
 */
export function closeWatchers() {
  let count = 0;
  return {
    close: () => count > 0,
    take(live: { nudge(): void }) {
      count++; live.nudge();
      let held = true;
      return () => { if (held) { held = false; count--; } };
    },
  };
}

/** One live value per key (an environment, a job), made on first use. */
export function keyed<T>(make: (key: string) => Live<T>): (key: string) => Live<T> {
  const made = new Map<string, Live<T>>();
  return key => { let live = made.get(key); if (!live) made.set(key, live = make(key)); return live; };
}
