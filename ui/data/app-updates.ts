// AWIW's own updates: one live value the shell (side menu mark) and the "New version" page both watch.
// Read every 6 hours in the background, every 15 s while the page shows it (watchUpdatesClosely), every 2.5 s while a
// check or an update runs or AWIW is reconnecting after one.
// An update's request id is kept in sessionStorage so a reload during the restart picks the same update up again; a
// request whose reply was lost is never sent again by itself.
import { keepChoice } from '../../shared/app-choices.js';
import { appRequest } from '../../shared/app-request.js';
import { closeWatchers, createLive, failureOf, isAbort, type Failure } from './live.ts';
import type { AppUpdates } from './settings-types.ts';

const ACTIVE = ['preparing', 'ready', 'applying'];
const KNOWN = ['idle', 'checking', 'available', 'current', 'unsupported', 'error', ...ACTIVE, 'succeeded', 'rolled-back', 'failed'];
const BACKGROUND = 6 * 60 * 60 * 1000, CLOSE = 15000, MOVING = 2500, RECONNECT = 15 * 60 * 1000, REQUEST_TIMEOUT = 10000;
const REQUEST_KEY = 'awiw.app-update-request', CHECK_ON_START_KEY = 'awiw.app-update-check-on-start';

type Pending = { releaseId: string; version: string; requestId: string; startedAt: number };
export type UpdatesValue = {
  data: AppUpdates | null; error: Failure | null;
  /** The update asked for and not yet finished (kept across a reload). */
  pending: Pending | null;
  /** Waiting for AWIW to answer again after asking for an update (15 minutes at most). */
  reconnectUntil: number;
  /** The 15 minutes passed without seeing the update finish: nothing more is asked by itself. */
  recoveryExpired: boolean;
  checking: boolean;
};

const storage = (kind: 'sessionStorage' | 'localStorage') => { try { return globalThis[kind] ?? null; } catch { return null; } };
function savedPending(): Pending | null {
  try {
    const saved = JSON.parse(storage('sessionStorage')?.getItem(REQUEST_KEY) || 'null');
    return saved && typeof saved.requestId === 'string' && typeof saved.version === 'string' && Number.isFinite(saved.startedAt) ? saved : null;
  } catch { return null; }
}
function keepPending(pending: Pending | null) {
  try { if (pending) storage('sessionStorage')?.setItem(REQUEST_KEY, JSON.stringify(pending)); else storage('sessionStorage')?.removeItem(REQUEST_KEY); } catch { /* the reload just will not pick it up */ }
}
/** "When AWIW starts: look for a new version" — the person's choice (not one the AI changes). */
export const checkOnStart = () => storage('localStorage')?.getItem(CHECK_ON_START_KEY) !== 'false';
export function setCheckOnStart(on: boolean) {
  try { keepChoice(storage('localStorage'), CHECK_ON_START_KEY, String(on)); return true; } catch { return false; }
}

const updateRunning = (data: AppUpdates | null) => ACTIVE.includes(data?.status ?? '') || data?.status === 'checking';
const request = (path: string, body?: object) => appRequest(`/api/app/updates${path}`, { body, cache: 'no-store', signal: AbortSignal.timeout(REQUEST_TIMEOUT) });

/** A reply the server sends in one of three wrappings; anything without a known state and version is not accepted. */
function snapshotOf(reply: unknown): AppUpdates {
  const value = reply as { snapshot?: AppUpdates; data?: AppUpdates } & AppUpdates;
  const next = value?.snapshot || value?.data || value;
  if (!next || !KNOWN.includes(next.status) || typeof next.current?.version !== 'string') throw Object.assign(new Error('Update status could not be read.'), { code: 'UPDATE_UNREADABLE' });
  return next;
}
/** A finished update forgets its request; a state that says nothing runs forgets the reconnect wait. */
function accept(value: UpdatesValue, data: AppUpdates, now: number): UpdatesValue {
  if (['succeeded', 'rolled-back', 'failed'].includes(data.status)) { keepPending(null); return { ...value, data, error: null, pending: null, reconnectUntil: 0, recoveryExpired: false }; }
  const settled = value.pending && !updateRunning(data);
  if (value.pending && value.reconnectUntil && now > value.reconnectUntil && ACTIVE.includes(data.status))
    return { ...value, data, error: { message: 'Update completion has not been confirmed.', status: null, code: 'UPDATE_RECOVERY_EXPIRED' }, reconnectUntil: 0, recoveryExpired: true };
  return { ...value, data, error: null, reconnectUntil: settled ? 0 : value.reconnectUntil };
}

const close = closeWatchers();
let lastCheckAttempt: number | null = null;
const pendingAtLoad = savedPending();

export const appUpdates = createLive<UpdatesValue>({
  initial: { data: null, error: null, pending: pendingAtLoad, reconnectUntil: pendingAtLoad ? Date.now() + RECONNECT : 0, recoveryExpired: false, checking: false },
  async read(current, signal) {
    let next: UpdatesValue;
    try { next = accept(current, snapshotOf(await appRequest('/api/app/updates', { cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT)]) })), Date.now()); }
    catch (error) {
      if (isAbort(error)) throw error;
      // While reconnecting after an update a failed read is expected; after 15 minutes it is reported.
      if (current.reconnectUntil && Date.now() <= current.reconnectUntil) return current;
      return { ...current, error: failureOf(error), reconnectUntil: 0, recoveryExpired: Boolean(current.pending && current.reconnectUntil) };
    }
    if (dueForCheck(next, Date.now())) queueMicrotask(() => void checkForUpdate());
    return next;
  },
  delay: value => value.recoveryExpired ? null : value.reconnectUntil || updateRunning(value.data) || value.checking ? MOVING : close.close() ? CLOSE : BACKGROUND,
});
/** The "New version" page is open: read every 15 s. */
export const watchUpdatesClosely = () => close.take(appUpdates);

/**
 * Checking by itself (the person chose "look when AWIW starts"): when never checked, when the last good check is six hours
 * old, or six hours after a failed one — never twice in a row after a failure, never while something runs.
 */
function dueForCheck(value: UpdatesValue, now: number) {
  const data = value.data;
  if (!data || !checkOnStart() || value.checking || value.reconnectUntil || updateRunning(data)) return false;
  if (data.status === 'error' && lastCheckAttempt === null) { lastCheckAttempt = now; return false; }
  if (lastCheckAttempt !== null && now - lastCheckAttempt < BACKGROUND) return false;
  const checkedAt = Date.parse(data.checkedAt ?? '');
  return data.status === 'idle' && !data.checkedAt || ['available', 'current'].includes(data.status) && Number.isFinite(checkedAt) && now - checkedAt >= BACKGROUND
    || data.status === 'error';
}

export async function checkForUpdate() {
  const value = appUpdates.get();
  if (value.checking || value.reconnectUntil || updateRunning(value.data)) return;
  lastCheckAttempt = Date.now();
  appUpdates.set({ ...value, checking: true, error: null, recoveryExpired: false });
  try { appUpdates.set({ ...accept(appUpdates.get(), snapshotOf(await request('/check', {})), Date.now()), checking: false }); }
  catch (error) { appUpdates.set({ ...appUpdates.get(), checking: false, error: failureOf(error) }); }
}

/** Applies the available release. The same release asked again keeps its request id (the server then knows it). */
export async function applyUpdate() {
  const value = appUpdates.get(), release = value.data?.release;
  if (!release || value.data?.available !== true || value.data.canApply !== true || updateRunning(value.data) || value.reconnectUntil || (value.data.runtime?.activeTaskCount ?? 0) > 0) return;
  const same = value.pending?.releaseId === release.id && value.pending.version === release.version;
  const pending = same ? value.pending! : { releaseId: release.id, version: release.version, requestId: crypto.randomUUID(), startedAt: Date.now() };
  keepPending(pending);
  appUpdates.set({ ...value, pending, error: null, recoveryExpired: false, reconnectUntil: Date.now() + RECONNECT });
  try { appUpdates.set(accept(appUpdates.get(), snapshotOf(await request('/apply', { releaseId: pending.releaseId, version: pending.version, requestId: pending.requestId })), Date.now())); }
  catch (error) {
    // A refusal (the server answered) ends it; a lost reply means AWIW may be restarting: keep waiting for it.
    if ((error as { status?: number }).status) appUpdates.set({ ...appUpdates.get(), error: failureOf(error), reconnectUntil: 0 });
  }
}

export const rereadUpdates = () => appUpdates.nudge();
