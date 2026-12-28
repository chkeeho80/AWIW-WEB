// The small picture in front of a model: a model is told by its picture faster than by its name. The pictures come from what the
// app already keeps of Civitai, asked for together once a drawing needs them. A model without one shows its first letter.
import { html, nothing } from 'lit';
import { resourcePreviews } from '../../data/civitai-studio.ts';
import type { DraftResource } from '../../data/civitai-studio-types.ts';
import { safePreview } from './view.ts';

const TOGETHER = 50;
const kept = new Map<number, string | null>(), wanted = new Set<number>();
let waiting = false, round = 0, tell = () => {};

/** `changed` is called when pictures came. */
export function watchCovers(changed: () => void) { tell = changed; return () => { tell = () => {}; }; }
export const keepCover = (id: number, url: string | null | undefined) => { kept.set(id, url || null); };
/** Other content ratings were chosen: which pictures may be shown is asked again. */
export function forgetCovers() { round++; kept.clear(); tell(); }

async function ask() {
  waiting = false;
  const ids = [...wanted].slice(0, TOGETHER), mine = round;
  for (const id of ids) wanted.delete(id);
  const found = await resourcePreviews(ids).catch(() => ({ items: [] }));
  if (mine === round) { for (const item of found.items) kept.set(item.id, item.thumbnailUrl); }
  tell();
}
/** The picture could not be read. One already replaced by another says nothing about the new one. */
function gone(id: number, url: string) { if (kept.get(id) === url) { kept.set(id, null); tell(); } }
export function cover(row: DraftResource) {
  const id = Number(row.versionId), url = kept.get(id);
  // Until the answer comes it counts as having none, so a second drawing does not ask again.
  if (url === undefined && id > 0) { kept.set(id, null); wanted.add(id); if (!waiting) { waiting = true; queueMicrotask(() => { void ask(); }); } }
  return html`<span class="sd-face" aria-hidden="true">${[...row.name || '#'][0]}${safePreview(url) ? html`<img src=${url} alt="" loading="lazy" @error=${() => gone(id, url)}>` : nothing}</span>`;
}
