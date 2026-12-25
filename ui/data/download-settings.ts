// Download settings: how and where models are downloaded. Live, because the settings list shows the download method and
// "This AWIW" shows the data folder from the same value (before 2026-12-19 it read the whole settings for that alone).
import { appRequest } from '../../shared/app-request.js';
import { createLive, readFrom, unread, type Reading } from './live.ts';
import type { DownloadRouting, DownloadSettings, DownloadTransfer, ModelSource } from './settings-types.ts';

export const downloadSettings = createLive<Reading<DownloadSettings>>({
  initial: unread(), read: readFrom('/api/settings/downloads'), delay: () => 15000, pauseWhenHidden: true,
});

export type DownloadChanges = { downloadRouting?: DownloadRouting; downloadTransfer?: DownloadTransfer; showDownloadLocationNotice?: boolean };
/**
 * Saves only the changed sections. When the server says part of it was saved before a failure (`committed`), the stored
 * settings are read again so the screen matches them; the error still goes to the caller.
 */
export async function saveDownloads(changes: DownloadChanges) {
  try {
    const data: DownloadSettings = await appRequest('/api/settings/downloads', { body: changes, extra: reply => ({ committed: reply?.error?.committed === true }) });
    downloadSettings.set({ data: { ...downloadSettings.get().data, ...data }, error: null });
    return data;
  } catch (error) {
    if ((error as { committed?: boolean }).committed) downloadSettings.nudge();
    throw error;
  }
}

/** The registered model folders, for the folder window's shortcuts (read when the downloads page opens). */
export const readModelSources = async (signal?: AbortSignal): Promise<ModelSource[]> =>
  ((await appRequest('/api/model-sources', { signal })) as { items?: ModelSource[] }).items ?? [];
