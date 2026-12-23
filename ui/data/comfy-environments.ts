// The registered ComfyUI environments: the one list the whole app reads (the side menu and the ComfyUI shell subscribe,
// the make and edit screens take it with readEnvironments(); nothing else asks the server for it), the connection check, and changes to registrations. Which ComfyUI can take work is kept in
// shared/comfy-engine.js; the list says it there each time it is read.
import { appRequest } from '../../shared/app-request.js';
import { environmentForNewWork } from '../../shared/composer-execution-environment.js';
import { engineReady, engineState, engineStateOfRow, reportEngine, watchEngine } from '../../shared/comfy-engine.js';
import { createLive, failureOf, isAbort, keyed, type Failure } from './live.ts';
import type { EnvironmentList, EnvironmentRow, MigrationResult, MigrationReview } from './comfy-types.ts';

const environment = (id: string) => `/api/comfy/environments/${encodeURIComponent(id)}`;

export type EnvironmentListValue = EnvironmentList & { loaded: boolean; error: Failure | null };
/** No environment yet and the built-in installation is wanted but has no job: a new job appears in this list. */
const builtinDiscovering = ({ items, builtin }: EnvironmentList) =>
  !items.length && builtin?.required === true && builtin.status !== 'unsupported' && !builtin.jobId;

let shownId = '', reading = false;
/** The environment the person chose on a ComfyUI screen; '' follows the one new work uses. */
export function showEnvironment(id: string) {
  if (id === shownId) return;
  shownId = id; environmentList.set({ ...environmentList.get() });
}
/** The ComfyUI the side menu speaks of. */
export const environmentOnShow = (): EnvironmentRow | null => {
  const { items } = environmentList.get();
  return items.find(row => row.id === shownId) ?? environmentForNewWork(items);
};

/** Two answers that differ only in when they were measured are the same answer: screens are not drawn again for it. */
const facts = (list: EnvironmentList) => JSON.stringify([list.items, list.builtin], (key, value) => key === 'runtimeCheckedAt' ? undefined : value);

/** GET /api/comfy/environments. The side menu always watches it: every 5 s while ComfyUI answers,
 *  2 s while it starts, 3 s while the built-in installation is being looked for, 15 s while it is off. */
export const environmentList = createLive<EnvironmentListValue>({
  initial: { items: [], builtin: null, loaded: false, error: null },
  async read(current, signal) {
    try {
      const reply: EnvironmentList = await appRequest('/api/comfy/environments', { signal });
      reading = true;
      for (const row of reply.items) if (row.runtimeState) reportEngine(row.id, engineStateOfRow(row));
      reading = false;
      const next = { items: reply.items, builtin: reply.builtin ?? null, loaded: true, error: null };
      return current.loaded && !current.error && facts(current) === facts(next) ? current : next;
    } catch (error) {
      if (isAbort(error)) throw error;
      return { ...current, loaded: true, error: failureOf(error) };
    }
  },
  delay: value => {
    if (builtinDiscovering(value)) return 3000;
    const id = environmentOnShow()?.id;
    return id && engineState(id) === 'starting' ? 2000 : id && engineReady(id) ? 5000 : 15000;
  },
  pauseWhenHidden: true,
});
/** The list as the server has it now, for a screen that is about to choose or use a ComfyUI. */
export async function readEnvironments(signal?: AbortSignal): Promise<EnvironmentListValue> {
  const list = await environmentList.fresh(signal);
  if (list.error) throw Object.assign(new Error(list.error.message), { status: list.error.status, code: list.error.code });
  return list;
}
// A screen heard otherwise from the server: the list is read again now instead of at its next turn.
watchEngine((id: string, state: string) => {
  const row = environmentList.get().items.find(item => item.id === id);
  if (!reading && row?.runtimeState && engineStateOfRow(row) !== state) environmentList.nudge();
});

/** A check's answer replaces that row, so every screen that shows the list sees it at once. */
export function acceptEnvironmentRow(row: EnvironmentRow) {
  const value = environmentList.get();
  if (value.items.some(item => item.id === row.id)) environmentList.set({ ...value, items: value.items.map(item => item.id === row.id ? row : item) });
}

/** Asks the environment whether ComfyUI answers; the reply is its updated row (with `error` when it does not). */
export const checkEnvironment = (id: string): Promise<EnvironmentRow & { error?: string }> =>
  appRequest(`${environment(id)}/check`, { body: {} });

export type ConnectionValue = { row: (EnvironmentRow & { error?: string }) | null; error: Failure | null };
/** The workspace's connection: POST …/check every 10 s while the page is shown (old src/comfy-workspace.js 198, 249-251).
 *  The screen nudges it when the tab is shown again and when the ComfyUI process starts or stops. */
export const connectionOf = keyed(environmentId => createLive<ConnectionValue>({
  initial: { row: null, error: null },
  async read(current, signal) {
    try {
      const row: EnvironmentRow & { error?: string } = await appRequest(`${environment(environmentId)}/check`, { body: {}, signal });
      acceptEnvironmentRow(row);
      return { row, error: null };
    } catch (error) {
      if (isAbort(error)) throw error;
      return { ...current, error: failureOf(error) };
    }
  },
  delay: () => 10_000,
  pauseWhenHidden: true,
}));

export const setDefaultEnvironment = (id: string): Promise<unknown> =>
  appRequest('/api/execution/environments/default', { method: 'PUT', body: { adapterId: 'comfy', environmentId: id } });

/** Removes the registration only; files stay. */
export const removeEnvironment = (id: string): Promise<unknown> => appRequest(environment(id), { method: 'DELETE' });

export const reviewMigration = (sourceEnvironmentId: string, targetEnvironmentId: string): Promise<MigrationReview> =>
  appRequest('/api/comfy/migration/review', { body: { sourceEnvironmentId, targetEnvironmentId } });

export const applyMigration = (reviewId: string, items: { id: string; mode?: 'link' | 'copy' }[]): Promise<MigrationResult> =>
  appRequest('/api/comfy/migration/apply', { body: { reviewId, items } });

/** Tells a screen when an environment came, went, started or stopped. The list itself is read again and again. */
export function watchEnvironments(changed: () => void, signal: AbortSignal) {
  const facts = ({ items }: EnvironmentListValue) => JSON.stringify(items.map(row => [row.id, row.runtimeState, row.connection]));
  let known = environmentList.get().loaded ? facts(environmentList.get()) : undefined;
  const stop = environmentList.subscribe(list => {
    if (list.error) return;
    const next = facts(list), news = known !== undefined && next !== known;
    known = next;
    if (news) changed();
  });
  signal.addEventListener('abort', stop, { once: true });
}
