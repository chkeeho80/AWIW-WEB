// Civitai › Search: one search (GET /api/civitai/search) and the local context its downloads need (the registered model
// folders and the Civitai download settings, read together when the screen opens — the old search's hydrateContext).
// Each search is its own request: the screen holds its generation and cancels on leaving (as the old search screen did).
import { appRequest } from '../../shared/app-request.js';
import type { CivitaiDownloadSettings, SearchAnswer, SearchQuery } from './civitai-types.ts';
import { readModelSources } from './download-settings.ts';

export async function searchModels(query: SearchQuery | Pick<SearchQuery, 'q'>, cursor: string | number | null, signal: AbortSignal, fallback: string): Promise<SearchAnswer> {
  const params = new URLSearchParams({ ...query, ...(cursor ? { cursor: String(cursor) } : {}) });
  return appRequest('/api/civitai/search?' + params, { signal, fallback });
}
/** Both answers or the first failure. */
export async function readSearchContext(signal: AbortSignal, fallback: string) {
  const [sources, settings] = await Promise.all([readModelSources(signal),
    appRequest('/api/civitai/settings', { signal, fallback }) as Promise<CivitaiDownloadSettings>]);
  return { sources, settings };
}
