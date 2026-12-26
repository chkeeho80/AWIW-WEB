// Whether a newer ComfyUI than the installed one is out: a mark in the side menu, and the updates screen looks by itself
// when it knows less. The server asks the official release list at most every six hours; asking it here is cheap and also
// hears an update that just finished. Nothing is downloaded or installed by this.
import { createLive, keyed, readFrom, type Reading, unread } from './live.ts';

type ComfyRelease = { installed: string | null; latest: string | null; available: boolean };

export const comfyReleaseOf = keyed(environmentId => createLive<Reading<ComfyRelease>>({
  initial: unread(), read: readFrom(`/api/comfy/environments/${encodeURIComponent(environmentId)}/release`),
  delay: () => 30 * 60 * 1000, pauseWhenHidden: true,
}));

/** The version whose mark was answered by opening the updates screen (this browser). */
const SEEN = 'awiw.comfy-release-seen';
export const comfyReleaseSeen = () => { try { return localStorage.getItem(SEEN) ?? ''; } catch { return ''; } };
export function sawComfyRelease(environmentId: string, version: string) {
  try { localStorage.setItem(SEEN, version); } catch { /* the mark stays */ }
  const live = comfyReleaseOf(environmentId);
  live.set({ ...live.get() });
}
