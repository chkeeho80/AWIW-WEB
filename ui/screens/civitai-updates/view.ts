// What the Updates screen works out without drawing (old src/civitai-updates-view.js, src/civitai-update-labels.js and the
// visit mark of src/civitai-updates.js:110-121): which posts are new, the words above each title, the month lists, the
// shortened excerpts, the topics worth showing and when "new" next goes out.
import type { UpdateItem, UpdatesCatalog } from '../../data/civitai-types.ts';

/** A post is new for 7 days after it was posted, counted from the last visit on an earlier day when there is one. */
const NEW_WINDOW = 7 * 24 * 60 * 60 * 1000;
export const identity = (item: Pick<UpdateItem, 'source' | 'id'>) => `${item.source}:${item.id}`;

export function isFresh(item: UpdateItem | undefined, now: number, since: number) {
  const published = Date.parse(item?.publishedAt ?? '');
  return Number.isFinite(published) && published <= now && published > (since || now - NEW_WINDOW);
}

/**
 * The visit mark kept in localStorage 'awiw.civitai.updates.visit' as {day, since, last}: every visit on the same day shares
 * one mark (the last visit on an earlier day), so reopening the app does not make today's news old. Answers the mark and
 * what to store; 0 means "the last 7 days".
 */
export function visitMark(stored: { day?: unknown; since?: unknown; last?: unknown } | null, now: number) {
  const day = new Date(now).toDateString(), last = Number(stored?.last), kept = Number(stored?.since);
  const since = stored?.day === day ? (Number.isFinite(kept) && kept > 0 && kept <= now ? kept : 0) : (Number.isFinite(last) && last > 0 && last <= now ? last : 0);
  return { since, store: { day, since, last: now } };
}

/** The next moment a post's "new" mark changes (posted, or 7 days later), or null when none is ahead. */
export function nextBoundary(items: readonly UpdateItem[], now: number) {
  const ahead = items.flatMap(item => [Date.parse(item.publishedAt), Date.parse(item.publishedAt) + NEW_WINDOW]).filter(value => Number.isFinite(value) && value > now);
  return ahead.length ? Math.min(2147483647, Math.max(1, Math.min(...ahead) - now)) : null;
}

// The source and kind already show once above the title; only topics that say more are kept.
const GENERIC = new Set(['civitai', 'announcement', 'announcements', 'changelog', 'change log', 'article', 'articles', 'update', 'updates']);
const normalize = (value: unknown) => String(value || '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
export const meaningfulLabel = (value: string) => Boolean(normalize(value)) && !GENERIC.has(normalize(value));
/** The post's kind and tags under its text, without the source, the author or a repeat. */
export function postTopics(item: UpdateItem) {
  const seen = new Set([...GENERIC, normalize(item.source), normalize(item.author)]);
  return [item.type, ...(item.tags || [])].filter((value): value is string => {
    const key = normalize(value);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The front page's excerpt: 420 letters for the large first post, 220 for the rest, cut at a word with "…". */
export function excerptOf(item: UpdateItem, hero: boolean) {
  const whole = String(item.bodyExcerpt || '').replace(/\s+/g, ' ').trim(), limit = hero ? 420 : 220;
  const cut = whole.length > limit ? whole.slice(0, limit) : whole;
  return cut && (cut !== whole || !/[.!?…。)\]"'”’]$/.test(cut)) ? cut.replace(/\s+\S*$/, '') + '…' : cut;
}

/** Posts seen before, in groups by month (pinned posts under their own word), in the list's order. */
export function monthGroups(items: readonly UpdateItem[], monthOf: (item: UpdateItem) => string) {
  const groups: { key: string; items: UpdateItem[] }[] = [];
  for (const item of items) { const key = monthOf(item); if (groups.at(-1)?.key !== key) groups.push({ key, items: [] }); groups.at(-1)!.items.push(item); }
  return groups;
}

export const SOURCES = ['all', 'announcement', 'justmaier', 'civitaiofficial', 'changelog'] as const;
export const sourceCount = (catalog: UpdatesCatalog, source: string) =>
  source === 'all' ? Object.values(catalog.counts).reduce((sum, value) => sum + (Number(value) || 0), 0) : catalog.counts[source] || 0;

/** A rating change hides the pictures already on screen until the list and the post are read again. */
export function withoutMedia(item: UpdateItem): UpdateItem {
  return { ...item, previewUrl: null, bodyHtml: item.bodyHtml?.replace(/<img\b[^>]*>/gi, '') };
}
