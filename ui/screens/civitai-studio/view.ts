// Civitai › Studio's pure rules (no DOM): the desk's labels and the words a letter shows before it is opened.
// From the old view (src/civitai-studio-view.js:22-48).
import { getLocale } from '../../../shared/i18n.js';
import { studioMarkdownImageIds } from '../../../shared/studio-markdown.js';
import type { DraftImage, DraftKind, DraftRow, DraftState } from '../../data/civitai-studio-types.ts';
import { tr } from './text.ts';

/** A desk shows a find field once it holds more than this many drafts (CHG-194). */
export const FIND_FROM = 12;
/** An imported draft file larger than this is refused before it is read (old T:270). */
export const IMPORT_LIMIT = 8 * 1024 * 1024;

export const thumbUrl = (galleryId: string) => `/api/gallery/images/${encodeURIComponent(galleryId)}/thumbnail`;
export const untitled = (title: string) => title || tr('untitled');

const STATE_KEY: Record<DraftState, string> = { local: 'stateLocal', uploading: 'stateUploading', creating: 'stateCreating', partial: 'statePartial', uncertain: 'stateUncertain', submitted: 'stateSubmitted' };
const stateLabel = (state: DraftState) => STATE_KEY[state] ? tr(STATE_KEY[state]) : state;

const locale = () => getLocale() === 'ko' ? 'ko-KR' : 'en-US';
/** "Dec 19" / "12월 19일" under an envelope. */
const shortDay = (value: string) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) : '';
/** The date on the DRAFT stamp: 2026.12.19 (today when the draft has none). */
export function stampDay(value: string) {
  const at = value && Number.isFinite(Date.parse(value)) ? new Date(value) : new Date();
  return `${at.getFullYear()}.${String(at.getMonth() + 1).padStart(2, '0')}.${String(at.getDate()).padStart(2, '0')}`;
}

/** A letter's body as plain words (pictures, links' addresses, headings' and lists' marks taken out). */
export function plain(content: string) {
  return String(content || '').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[#>\-*\d.\s]+/gm, '')
    .replace(/[*_`~]/g, '').replace(/\s+/g, ' ').trim();
}

/** The line under an envelope: its state, how many postcards (or "letter"), the day it last changed. */
export function deskMeta(row: DraftRow) {
  const count = row.kind === 'images' ? `${row.imageCount} ${tr(row.imageCount === 1 ? 'postcard' : 'postcardsCount')}` : tr('letter');
  return { state: stateLabel(row.state), count, day: shortDay(row.updatedAt) };
}

/** The drafts of one kind whose title holds the words (case ignored). */
export function shownDrafts(rows: DraftRow[], kind: DraftKind, query: string) {
  const words = query.toLocaleLowerCase();
  return rows.filter(row => row.kind === kind && (!words || untitled(row.title).toLocaleLowerCase().includes(words)));
}

/** A picture's width ÷ height for its card, kept between .42 and 2.4 (.75 when unknown). */
export const ratio = (image: DraftImage) => image.width && image.height && image.width > 0 && image.height > 0 ? Math.min(2.4, Math.max(.42, image.width / image.height)) : .75;

type Reference = { versionId?: unknown; name?: string; air?: string; hash?: string };
/** The models found in the picture (the server's projection; old src/civitai-studio-layout.js:5-8). */
export function references(image: DraftImage): Reference[] {
  const evidence = image.referenceEvidence as { version?: number; status?: string; references?: Reference[] } | undefined;
  return evidence?.version === 1 && ['current', 'unavailable'].includes(evidence.status || '') && Array.isArray(evidence.references) ? evidence.references : (image.references as Reference[] | undefined) || [];
}
/** Whether a postcard carries its stamps: none sent (missing), some found in the picture not identified (attention), or ready (old layout :11-15). */
export function readiness(image: DraftImage) {
  const id = (value: unknown) => Number.isSafeInteger(Number(value)) && Number(value) > 0;
  const resources = (image.resources || []).filter(row => row.included !== false && id(row.versionId));
  const unresolved = references(image).filter(row => !id(row.versionId));
  return { status: !resources.length ? 'missing' : unresolved.length ? 'attention' : 'ready', resources, unresolved } as const;
}

/** The saving line beside the tools (old TV:25). */
export function saveLabel(work: { saveError: string; saving: boolean; dirty: boolean; draft: { state: DraftState } | null }) {
  return work.saveError ? tr('couldNotSave') + work.saveError : work.saving ? tr('savingNow') : work.dirty ? tr('savingSoon') : work.draft?.state === 'local' ? tr('savedHere') : stateLabel(work.draft?.state || 'local');
}
/** A stamp's picture is shown only from the app's own Civitai picture store or model pictures (old resourceThumbnail). */
export const safePreview = (url: unknown): url is string => typeof url === 'string' && /^\/api\/(?:civitai\/media\/[a-f0-9]{64}|models\/[\w-]+\/(?:thumbnail|preview))$/.test(url);

/** A letter's counts: characters without spaces, its headings, its pictures and the minutes to read (700 characters a minute; old studioArticleStats). */
export function articleStats(content: string) {
  const text = String(content || ''), characters = text.replace(/\s/g, '').length;
  return { characters, headings: [...text.matchAll(/^(#{1,3})\s+(.+)$/gm)].length, images: studioMarkdownImageIds(text).length, minutes: text.trim() ? Math.max(1, Math.ceil(characters / 700)) : 0 };
}
/** Up to six #words written in the body that are not tags yet (old studioSuggestedTags). */
export function suggestedTags(content: string, tags: string[]) {
  const used = new Set(tags.map(value => value.toLowerCase())), words = [...String(content || '').matchAll(/(?:^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]{1,47})/gu)].map(row => row[1]);
  return [...new Set(words)].filter(value => !used.has(value.toLowerCase())).slice(0, 6);
}
/** A file's size as the old screen wrote it (KB under 1 MB). */
export const bytes = (n: number) => n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
