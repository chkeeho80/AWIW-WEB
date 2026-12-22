// Small pictures of a video, evenly over its length, made in the page from the video itself and kept while the app is open.
export const THUMBS = 14;
const TALL = 108, PATIENCE = 20000;
const kept = new Map<string, string[]>();

export const thumbsOf = (url: string) => kept.get(url) || [];
/** Makes them one after another; `drawn` hears of each. A video already seen is not read again. */
export function makeThumbs(url: string, drawn: () => void) {
  if (kept.has(url)) return Promise.resolve();
  const list: string[] = [], video = document.createElement('video'), canvas = document.createElement('canvas');
  kept.set(url, list);
  return new Promise<void>(resolve => {
    let at = 0;
    const done = () => { clearTimeout(timer); video.removeAttribute('src'); video.load(); resolve(); }, timer = setTimeout(done, PATIENCE);
    const next = () => { if (at < THUMBS) video.currentTime = Math.max(0, Math.min(video.duration - .01, video.duration * (at + .5) / THUMBS)); else done(); };
    video.addEventListener('loadeddata', () => { canvas.height = TALL; canvas.width = Math.round(TALL * (video.videoWidth / video.videoHeight || 16 / 9)); next(); }, { once: true });
    video.addEventListener('seeked', () => { canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height); list[at++] = canvas.toDataURL('image/jpeg', .72); drawn(); next(); });
    video.addEventListener('error', () => { kept.delete(url); done(); }, { once: true });
    video.muted = true; video.preload = 'auto'; video.playsInline = true; video.src = url;
  });
}
