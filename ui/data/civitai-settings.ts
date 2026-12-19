// Civitai: the connection (key, last check, website, pictures), the content ratings and the user's Civitai name.
// The connection is live (the globe shows it every 15 s); ratings and name are read when the Civitai page opens.
import { appRequest } from '../../shared/app-request.js';
import { createLive, readFrom, unread, type Reading } from './live.ts';
import type { CivitaiCheck, CivitaiSettings, ContentRatings, RatingLevel, ResourceProfile } from './settings-types.ts';

export const civitaiSettings = createLive<Reading<CivitaiSettings>>({
  initial: unread(), read: readFrom('/api/settings/civitai'), delay: () => 15000, pauseWhenHidden: true,
});

/** Saves what is given; `apiKey: ''` removes the key saved on this PC (an environment key still wins). */
export async function saveCivitai(change: Partial<Pick<CivitaiSettings, 'mediaEnabled' | 'preferredDomain'>> & { apiKey?: string }) {
  const data: CivitaiSettings = await appRequest('/api/settings/civitai', { body: change });
  civitaiSettings.set({ data, error: null });
  return data;
}
/** Asks Civitai whose key it is; the result becomes the connection's last check. */
export async function checkCivitai() {
  const check: CivitaiCheck = await appRequest('/api/settings/civitai/check', { body: {} });
  civitaiSettings.nudge();
  return check;
}

export const readRatings = (signal?: AbortSignal): Promise<ContentRatings> => appRequest('/api/civitai/content-ratings', { signal });
export const saveRatings = (levels: RatingLevel[]): Promise<ContentRatings> => appRequest('/api/civitai/content-ratings', { body: { levels } });
export const readProfile = (signal?: AbortSignal): Promise<ResourceProfile> => appRequest('/api/civitai/studio/resource-profile', { signal });
export const saveProfile = (username: string): Promise<ResourceProfile> => appRequest('/api/civitai/studio/resource-profile', { body: { username } });
