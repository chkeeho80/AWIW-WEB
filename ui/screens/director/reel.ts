// What a video or a sound is made of, read once from the file itself: a strip of its frames, and how loud it is all along.
import { fileBytes } from '../../data/director-board.ts';
import type { Shown } from '../../data/director-types.ts';

export type Heard = { seconds: number; peaks: number[] };
export type Film = { seconds: number; strip: string; size: [number, number] };
const CELLS = 26, TALL = 100, WIDE = 74, BINS = 900, MOST = 24;
const heard = new Map<string, Promise<Heard | null>>(), films = new Map<string, Promise<Film | null>>();
const once = <T>(kept: Map<string, Promise<T | null>>, key: string, read: () => Promise<T>) => {
  if (!kept.has(key)) { kept.set(key, read().catch(() => { kept.delete(key); return null; })); if (kept.size > MOST) kept.delete(kept.keys().next().value!); }
  return kept.get(key)!;
};
const seekTo = (video: HTMLVideoElement, time: number) => new Promise<void>(done => { video.addEventListener('seeked', () => done(), { once: true }); video.currentTime = time; });
async function opened(url: string) {
  const video = Object.assign(document.createElement('video'), { muted: true, preload: 'auto', src: url });
  await new Promise((done, failed) => { video.onloadeddata = done; video.onerror = failed; });
  return video;
}
/** How loud a sound is all along, quietest 0 to loudest 1; null where there is none. */
export const soundOf = (shown: Shown) => once(heard, shown.key, async () => {
  const bytes = await fileBytes(shown.url), sound = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(bytes), data = sound.getChannelData(0);
  const raw = Array.from({ length: BINS }, (_, at) => { let sum = 0, count = 0; for (let i = Math.floor(at / BINS * data.length), end = Math.floor((at + 1) / BINS * data.length); i < end; i += 4) { sum += data[i] ** 2; count += 1; } return Math.sqrt(sum / Math.max(1, count)); });
  const top = Math.max(...raw) || 1;
  return { seconds: sound.duration, peaks: raw.map(value => value / top) };
});
/** A video's frames side by side in one picture. */
export const filmOf = (shown: Shown) => once(films, shown.key, async () => {
  const video = await opened(shown.url), canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!; canvas.width = CELLS * WIDE; canvas.height = TALL;
  const tall = WIDE / video.videoWidth * video.videoHeight, wide = Math.max(WIDE, TALL / tall * WIDE), high = wide / video.videoWidth * video.videoHeight;
  for (let at = 0; at < CELLS; at += 1) {
    await seekTo(video, (at + .5) / CELLS * video.duration);
    pen.save(); pen.beginPath(); pen.rect(at * WIDE, 0, WIDE, TALL); pen.clip(); pen.drawImage(video, at * WIDE - (wide - WIDE) / 2, (TALL - high) * .4, wide, high); pen.restore();
  }
  return { seconds: video.duration, strip: canvas.toDataURL('image/jpeg', .8), size: [video.videoWidth, video.videoHeight] as [number, number] };
});
/** One frame of a video as a picture file, at the video's full size. */
export async function frameOf(shown: Shown, time: number, name: string) {
  const video = await opened(shown.url); await seekTo(video, time);
  const canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight; canvas.getContext('2d')!.drawImage(video, 0, 0);
  return new File([await new Promise<Blob>(done => canvas.toBlob(blob => done(blob!), 'image/png'))], name, { type: 'image/png' });
}
