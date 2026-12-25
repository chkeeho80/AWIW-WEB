// Civitai: the connection (key, last check, website, pictures), the content ratings and the user's Civitai name.
// The connection is live (the settings list shows it every 15 s); the name is read when the Civitai page opens.
// The website the person visits (civitai.com or civitai.red) is one shared value for the new Civitai screens' links: read when
// the first of them watches, set when Settings saves it (the old screens' links follow shared/civitai-visit-links.js).
// The content ratings are one shared value for every place that shows or changes them (the Civitai screens, the
// ratings window, Settings › Civitai): read when the first of them watches, again on refresh(), and set by a save.
import { appRequest } from '../../shared/app-request.js';
import { normalizeCivitaiVisitDomain } from '../../shared/civitai-visit-links.js';
import { createLive, isAbort, readFrom, unread, type Reading } from './live.ts';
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

/** The website Civitai links open on (GET /api/civitai/settings, the address the old links read); civitai.com until read. */
export const visitDomain = createLive<string>({
  initial: 'civitai.com', delay: () => null,
  async read(current, signal) {
    try { return normalizeCivitaiVisitDomain((await appRequest('/api/civitai/settings', { signal }))?.preferredDomain); }
    catch (error) { if (isAbort(error)) throw error; return current; }
  },
});

export const contentRatings = createLive<Reading<ContentRatings>>({
  initial: unread(), read: readFrom('/api/civitai/content-ratings'), delay: () => null,
});
export async function saveRatings(levels: RatingLevel[]) {
  const data: ContentRatings = await appRequest('/api/civitai/content-ratings', { body: { levels } });
  contentRatings.set({ data, error: null });
  return data;
}
export const readProfile = (signal?: AbortSignal): Promise<ResourceProfile> => appRequest('/api/civitai/studio/resource-profile', { signal });
export const saveProfile = (username: string): Promise<ResourceProfile> => appRequest('/api/civitai/studio/resource-profile', { body: { username } });
