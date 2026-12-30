// Civitai › Studio's pure rules (no DOM): what a post is called and holds, when it changed, whether a picture's models are
// known, an article's counts.
import { civitaiVisitUrl } from '../../../shared/civitai-visit-links.js';
import { getLocale } from '../../../shared/i18n.js';
import { studioMarkdownImageIds } from '../../../shared/studio-markdown.js';
import type { Draft, DraftImage, DraftKind, DraftPreview, DraftResource, DraftRow, DraftState, Published } from '../../data/civitai-studio-types.ts';
import { tr } from './text.ts';

/** A post holds this many pictures and videos; a picture this many models. */
export const POST_LIMIT = 20;
export const MODEL_LIMIT = 20;
/** The find field shows once there are more posts than this. */
export const FIND_FROM = 12;
/** An imported post file larger than this is refused before it is read. */
export const IMPORT_LIMIT = 8 * 1024 * 1024;

export const thumbUrl = (galleryId: string) => `/api/gallery/images/${encodeURIComponent(galleryId)}/thumbnail`;
export const fileUrl = (galleryId: string) => `/api/gallery/images/${encodeURIComponent(galleryId)}/file`;
export const untitled = (title: string) => title || tr('untitled');
export const clock = (seconds: unknown) => { const s = Math.max(0, Math.round(Number(seconds) || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
/** Width ÷ height, kept between .42 and 2.4 (.75 when unknown). */
export const ratio = (image: { width?: number; height?: number }) => image.width && image.height && image.width > 0 && image.height > 0 ? Math.min(2.4, Math.max(.42, image.width / image.height)) : .75;

type Sent = { id?: unknown };
export const remoteId = (draft: { remote: unknown }) => { const id = Number((draft.remote as Sent | null)?.id); return Number.isSafeInteger(id) && id > 0 ? id : 0; };
/** Where a sent post or article is, on the Civitai site chosen in Settings. */
export const remoteUrl = (draft: { kind: DraftKind; remote: unknown }, domain: string) => civitaiVisitUrl(`https://civitai.com/${draft.kind === 'article' ? 'articles' : 'posts'}/${remoteId(draft)}`, domain);
export const modelUrl = (modelId: number, versionId: number, domain: string) => civitaiVisitUrl(`https://civitai.com/models/${modelId}?modelVersionId=${versionId}`, domain);

/** How a post stands: written here, on its way, stopped on the way, its answer unknown, on Civitai, or (an article) changed since. */
type Standing = 'local' | 'going' | 'stopped' | 'unsure' | 'sent' | 'changed';
const STANDING: Record<DraftState, Standing> = { local: 'local', uploading: 'going', creating: 'going', partial: 'stopped', uncertain: 'unsure', submitted: 'sent' };
export const standing = (draft: { state: DraftState; kind: DraftKind; remote: unknown }): Standing => draft.state === 'local' && remoteId(draft) ? draft.kind === 'article' ? 'changed' : 'sent' : STANDING[draft.state] || 'local';

const RATED = { PG: 'PG', PG13: 'PG-13', R: 'R', X: 'X', XXX: 'XXX' };
export const isPublic = (there?: Published) => !!there?.publishedAt && !there.gone && Date.parse(there.publishedAt) <= Date.now();
/** How a sent post stands on Civitai, and under a published one its rating there and what people pressed; the day it was sent until Civitai has answered. */
export function thereNow(row: { updatedAt: string; there?: Published }) {
  const there = row.there, open = isPublic(there);
  return { words: !there ? tr('sentOn', { day: day(row.updatedAt) }) : there.gone ? tr('goneThere') : there.publishedAt ? tr(open ? 'publicSince' : 'publicFrom', { day: day(there.publishedAt) }) : tr('stillDraft'),
    marks: open ? [there!.rating ? RATED[there!.rating] : '', there!.reactions ? tr(there!.reactions === 1 ? 'oneReaction' : 'reactions', { n: there!.reactions }) : '', there!.comments ? tr(there!.comments === 1 ? 'oneComment' : 'comments', { n: there!.comments }) : ''].filter(Boolean).join(' · ') : '' };
}

/** "20 pictures · 1 video". */
export function counts(images: { mediaType?: unknown; [key: string]: unknown }[]) {
  const videos = images.filter(image => image.mediaType === 'video').length, pictures = images.length - videos;
  return [pictures ? tr(pictures === 1 ? 'onePicture' : 'pictures', { n: pictures }) : '', videos ? tr(videos === 1 ? 'oneVideo' : 'videos', { n: videos }) : ''].filter(Boolean).join(' · ') || tr('noPictures');
}
/** "Dec 19" / "12월 19일", with the year when it is another one. */
export function day(value: string) {
  const at = new Date(value);
  if (!Number.isFinite(at.getTime())) return '';
  return at.toLocaleDateString(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { month: 'short', day: 'numeric', ...(at.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
}

/** An article's body as plain words (pictures, links' addresses, headings' and lists' marks taken out). */
export function plain(content: string) {
  return String(content || '').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[#>\-*\d.\s]+/gm, '')
    .replace(/[*_`~]/g, '').replace(/\s+/g, ' ').trim();
}
/** The list's row for a draft that has just been saved. */
export const previewOf = (draft: Draft): DraftPreview => ({
  images: draft.kind === 'images' ? draft.images.map(image => ({ galleryId: image.galleryId, width: image.width, height: image.height, ...(image.mediaType === 'video' ? { mediaType: 'video' as const, duration: Number(image.duration) } : {}), ...(hasGone(image) ? { sent: true } : {}) })) : [],
  cover: draft.coverId ? { galleryId: draft.coverId } : null, excerpt: draft.kind === 'article' ? draft.content.slice(0, 600) : '', tags: draft.tags.slice(0, 6),
});
/** Civitai has this picture's file already (the server's record of the upload). */
export const hasGone = (image: DraftImage) => !!(image.upload as { digest?: string } | null)?.digest;

/** Civitai has this post, or may have it: a copy of it that is sent stands there twice. (One that arrived whole is copied on purpose.) */
export const mayBeThere = (draft: Draft) => standing(draft) === 'unsure' || standing(draft) === 'stopped' && !!remoteId(draft);

/** The drafts of one kind whose title holds the words (case ignored); those written here first, then those Civitai has. */
export function shownDrafts(rows: DraftRow[], kind: DraftKind, query: string) {
  const words = query.trim().toLocaleLowerCase(), found = rows.filter(row => row.kind === kind && (!words || untitled(row.title).toLocaleLowerCase().includes(words)));
  return kind === 'article' ? found : [...found.filter(row => standing(row) !== 'sent'), ...found.filter(row => standing(row) === 'sent')];
}

const known = (value: unknown) => Number.isSafeInteger(Number(value)) && Number(value) > 0;
type Reference = { versionId?: unknown; name?: string; air?: string; hash?: string };
/** The models written in the picture itself (the server's projection). */
function references(image: DraftImage): Reference[] {
  const evidence = image.referenceEvidence as { version?: number; status?: string; references?: Reference[] } | undefined;
  return evidence?.version === 1 && ['current', 'unavailable'].includes(evidence.status || '') && Array.isArray(evidence.references) ? evidence.references : (image.references as Reference[] | undefined) || [];
}
/** The models that go with a picture. */
export const carried = (image: DraftImage) => (image.resources || []).filter(row => row.included !== false && known(row.versionId));
/** The models written in the picture that Civitai does not know, by name. Every model the person put in by hand answers one of them. */
export function unknownModels(image: DraftImage) {
  const found = references(image), named = new Set(found.filter(row => known(row.versionId)).map(row => Number(row.versionId)));
  const added = (image.resources || []).filter(row => known(row.versionId) && !named.has(Number(row.versionId))).length;
  return found.filter(row => !known(row.versionId)).slice(added).map(row => row.name || row.air || row.hash || tr('unnamed'));
}
export const modelName = (row: DraftResource) => row.name || tr('versionNumbered', { n: row.versionId ?? '—' });
export const isLora = (row: { type?: string }) => /^(lora|locon|dora|lycoris)$/i.test(row.type || '');
export const kindOf = (type?: string) => /^(checkpoint|diffusion)$/i.test(type || '') ? tr('kindModel') : isLora({ type }) ? 'LoRA' : type || '';
/** Every model of a post once, with how many of its pictures carry it. */
export function modelsOf(images: DraftImage[]) {
  const all = new Map<number, { row: DraftResource; n: number }>();
  for (const image of images) for (const row of carried(image)) { const id = Number(row.versionId), one = all.get(id); if (one) one.n++; else all.set(id, { row, n: 1 }); }
  return [...all.values()];
}
/** A model's picture is shown only from the app's own store of Civitai pictures or model pictures. */
export const safePreview = (url: unknown): url is string => typeof url === 'string' && /^\/api\/(?:civitai\/media\/[a-f0-9]{64}|models\/[\w-]+\/(?:thumbnail|preview))$/.test(url);

/** An article's counts: characters without spaces, its headings, its pictures and the minutes to read (700 characters a minute). */
export function articleStats(content: string) {
  const text = String(content || ''), characters = text.replace(/\s/g, '').length;
  return { characters, headings: [...text.matchAll(/^(#{1,3})\s+(.+)$/gm)].length, images: studioMarkdownImageIds(text).length, minutes: text.trim() ? Math.max(1, Math.ceil(characters / 700)) : 0 };
}
/** Up to six #words written in the body that are not tags yet. */
export function suggestedTags(content: string, tags: string[]) {
  const used = new Set(tags.map(value => value.toLowerCase())), words = [...String(content || '').matchAll(/(?:^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]{1,47})/gu)].map(row => row[1]);
  return [...new Set(words)].filter(value => !used.has(value.toLowerCase())).slice(0, 6);
}
/** A file's size (KB under 1 MB). */
export const bytes = (n: number) => n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
