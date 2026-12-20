// The registered ComfyUI environments: the one list every ComfyUI screen reads (the shell subscribes, the leaves get
// rows from it), the connection check, and changes to registrations. The side menu (src/comfy-status.js) still reads
// its own engine state; it moves when that part is rebuilt.
import { appRequest } from '../../shared/app-request.js';
import { createLive, failureOf, isAbort, keyed, type Failure } from './live.ts';
import type { EnvironmentList, EnvironmentRow, MigrationResult, MigrationReview } from './comfy-types.ts';

const environment = (id: string) => `/api/comfy/environments/${encodeURIComponent(id)}`;

export type EnvironmentListValue = EnvironmentList & { loaded: boolean; error: Failure | null };
/** No environment yet and the built-in installation is wanted but has no job: a new job appears in this list. */
const builtinDiscovering = ({ items, builtin }: EnvironmentList) =>
  !items.length && builtin?.required === true && builtin.status !== 'unsupported' && !builtin.jobId;

/** GET /api/comfy/environments: read on first watch, then only when nudged — every 3 s while the built-in installation
 *  is being looked for (the old shell's watch, src/comfy.js 200-214). */
export const environmentList = createLive<EnvironmentListValue>({
  initial: { items: [], builtin: null, loaded: false, error: null },
  async read(current, signal) {
    try {
      const reply: EnvironmentList = await appRequest('/api/comfy/environments', { signal });
      return { items: reply.items, builtin: reply.builtin ?? null, loaded: true, error: null };
    } catch (error) {
      if (isAbort(error)) throw error;
      return { ...current, loaded: true, error: failureOf(error) };
    }
  },
  delay: value => builtinDiscovering(value) ? 3000 : null,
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
