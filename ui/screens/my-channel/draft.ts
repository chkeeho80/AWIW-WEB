// The words and choices of one film while they are being changed, and what has to be sent for them. No document or server here.
import type { ChannelFilm, FilmDetail, Privacy } from '../../data/youtube.ts';

export type Draft = { title: string; description: string; tags: string[]; privacy: Privacy | 'scheduled'; /** As a date-and-time field gives it, in this PC's time. */ time: string; /** null: YouTube does not tell it of a film that is already there. */ ai: boolean | null; kids: boolean; category: string };
export type Step = { tool: 'awiw_youtube_video_upload' | 'awiw_youtube_video_update'; input: Record<string, unknown> };
export const CATEGORIES = ['10', '1', '24', '22', '23', '27'];

/** An instant as the value of a date-and-time field, and back. */
function fieldTime(iso: string | null | undefined) {
  const at = new Date(iso ?? '');
  return Number.isNaN(at.getTime()) ? '' : new Date(at.getTime() - at.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
const instant = (field: string) => { const at = new Date(field); return Number.isNaN(at.getTime()) ? null : at.toISOString(); };
export const tagsIn = (words: string) => [...new Set(words.split(',').map(tag => tag.trim()).filter(Boolean))];

export const draftOf = ({ snippet, status }: FilmDetail): Draft => ({ title: snippet.title ?? '', description: snippet.description ?? '', tags: snippet.tags ?? [],
  privacy: status.privacyStatus === 'private' && status.publishAt ? 'scheduled' : status.privacyStatus ?? 'private', time: fieldTime(status.publishAt),
  ai: status.containsSyntheticMedia ?? null, kids: (status.selfDeclaredMadeForKids ?? status.madeForKids) === true, category: snippet.categoryId ?? '' });
/** A film that is not on the channel yet: private, made with AI, in the category the last film was given. */
export const newDraft = (title: string, films: readonly ChannelFilm[]): Draft => ({ title: title.slice(0, 100), description: '', tags: [], privacy: 'private', time: '', ai: true, kids: false,
  category: films.find(film => film.categoryId)?.categoryId ?? '22' });

/** Why it cannot be sent yet. */
export function missing(draft: Draft, now = Date.now()): 'title' | 'signs' | 'long' | 'tags' | 'time' | null {
  if (!draft.title.trim()) return 'title';
  if (/[<>]/.test(draft.title + draft.description)) return 'signs';
  if (draft.title.trim().length > 100 || new TextEncoder().encode(draft.description).length > 5000) return 'long';
  // A tag with a space in it counts its quotation marks too.
  if (draft.tags.reduce((sum, tag) => sum + tag.length + (tag.includes(' ') ? 3 : 1), -1) > 500) return 'tags';
  if (draft.privacy === 'scheduled' && !(Date.parse(instant(draft.time) ?? '') > now)) return 'time';
  return null;
}

/** Who can see a film, its release time and its labels go to YouTube as one part, and what is left out of it may be lost there: with
 *  the AI label unknown it has to be said anew. */
export const lacksAi = (steps: readonly Step[], draft: Draft) => draft.ai === null && steps.some(({ input }) => 'privacyStatus' in input || 'madeForKids' in input || 'publishAt' in input);
/** What to send for a film of the channel, in order: YouTube takes a release time only by itself, and first, so the labels come last. */
export function changes(videoId: string, was: Draft, draft: Draft): Step[] {
  const words: Record<string, unknown> = {}, times: Step[] = [], step = (input: object): Step => ({ tool: 'awiw_youtube_video_update', input: { videoId, ...input } });
  if (draft.title.trim() !== was.title) words.title = draft.title.trim();
  if (draft.description !== was.description) words.description = draft.description;
  if (draft.tags.join('\n') !== was.tags.join('\n')) words.tags = draft.tags;
  if (draft.ai !== was.ai) words.syntheticMedia = draft.ai;
  if (draft.kids !== was.kids) words.madeForKids = draft.kids;
  if (draft.privacy === 'scheduled') { if (was.privacy !== 'scheduled' || draft.time !== was.time) times.push(step({ publishAt: instant(draft.time) })); }
  else {
    if (was.privacy === 'scheduled') times.push(step({ publishAt: null }));
    if (draft.privacy !== (was.privacy === 'scheduled' ? 'private' : was.privacy)) words.privacyStatus = draft.privacy;
  }
  return [...times, ...Object.keys(words).length ? [step(words)] : []];
}
export const upload = (assetId: string, channelId: string, draft: Draft): Step => ({ tool: 'awiw_youtube_video_upload', input: { assetId, channelId, title: draft.title.trim(), description: draft.description, tags: draft.tags,
  categoryId: draft.category, privacyStatus: draft.privacy === 'scheduled' ? 'private' : draft.privacy, ...(draft.privacy === 'scheduled' ? { publishAt: instant(draft.time) } : {}), madeForKids: draft.kids, syntheticMedia: draft.ai } });
