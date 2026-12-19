// Changes to registered ComfyUI environments. The list itself is still read by the old shell
// (src/comfy-status.js → comfy-engine.js) and handed to the screens; it moves here when that shell is rebuilt.
import { appRequest } from '../../shared/app-request.js';
import type { EnvironmentRow, MigrationResult, MigrationReview } from './comfy-types.ts';

const environment = (id: string) => `/api/comfy/environments/${encodeURIComponent(id)}`;

/** Asks the environment whether ComfyUI answers; the reply is its updated row (with `error` when it does not). */
export const checkEnvironment = (id: string): Promise<EnvironmentRow & { error?: string }> =>
  appRequest(`${environment(id)}/check`, { body: {} });

export const setDefaultEnvironment = (id: string): Promise<unknown> =>
  appRequest('/api/execution/environments/default', { method: 'PUT', body: { adapterId: 'comfy', environmentId: id } });

/** Removes the registration only; files stay. */
export const removeEnvironment = (id: string): Promise<unknown> => appRequest(environment(id), { method: 'DELETE' });

export const reviewMigration = (sourceEnvironmentId: string, targetEnvironmentId: string): Promise<MigrationReview> =>
  appRequest('/api/comfy/migration/review', { body: { sourceEnvironmentId, targetEnvironmentId } });

export const applyMigration = (reviewId: string, items: { id: string; mode?: 'link' | 'copy' }[]): Promise<MigrationResult> =>
  appRequest('/api/comfy/migration/apply', { body: { reviewId, items } });
