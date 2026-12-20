// Pure rules of Curate's places and feeds, as the old screen applied them (src/civitai-curate.js, main 79c4d029): the
// feed conditions (a blank feed, the summary words, counting and splitting), the query's reading gaps, when more pictures
// may be asked for, the featured pictures' details progress, the kept views of the places, the used models' rows, and
// the words of the empty wall. No DOM, no requests — tested with node --test (tests/ui-civitai-curate-rules.test.mjs).
import type { CurateImage, CuratePage, CurateReference, CurateRelation } from '../../data/civitai-types.ts';

type FeedRules = { creators: { username: string; userId?: number }[]; resources: FeedResource[]; baseModels: string[]; includeTerms: string[]; excludeTerms: string[]; sort: string; period: string };
export type FeedResource = { kind: 'model' | 'version'; modelId: number; modelVersionId: number; name: string; versionName: string; type: string; creator: string };
export type FeedDraft = { id?: string; name: string; rules: FeedRules; revision?: number; favorite?: boolean };
export type Applied = FeedDraft & { request: { feedId: string } | { rules: FeedRules } };

/** A new feed: no conditions, most reactions this week (old K:10). */
export const blankFeed = (): FeedDraft => ({ name: '', rules: { creators: [], resources: [], baseModels: [], includeTerms: [], excludeTerms: [], sort: 'Most Reactions', period: 'Week' } });
/** A saved feed as the conditions window edits it: every list present (a feed saved by the creator window holds only some). */
export function draftOf(feed: { id: string; name: string; rules?: Record<string, unknown>; revision?: number; favorite?: boolean } | undefined): FeedDraft {
  if (!feed) return blankFeed();
  const copy = structuredClone(feed) as FeedDraft, blank = blankFeed().rules;
  copy.rules = { ...blank, ...(copy.rules || {}) };
  for (const key of ['creators', 'resources', 'baseModels', 'includeTerms', 'excludeTerms'] as const) if (!Array.isArray(copy.rules[key])) (copy.rules[key] as unknown[]) = [];
  return copy;
}
/** The orders and time windows Civitai offers (old K:11). */
export const SORTS = ['Most Reactions', 'Most Comments', 'Most Collected', 'Newest', 'Oldest', 'Random'], PERIODS = ['AllTime', 'Year', 'Month', 'Week', 'Day'];
/** Prompt terms typed with commas or new lines (old K:54). */
export const splitTerms = (value: string) => value.split(/[,\n]+/).map(item => item.trim()).filter(Boolean);
/** How many conditions a feed has (the "Filters 3" word, old K:56). */
export const filterCount = (rules: FeedRules) => (['creators', 'resources', 'baseModels', 'includeTerms', 'excludeTerms'] as const).reduce((count, key) => count + rules[key].length, 0);
/** A Civitai user name compared as Civitai compares it (old K:73-74). */
const creatorKey = (value: unknown) => String(value || '').normalize('NFKC').toLowerCase().replaceAll('ß', 'ss').replaceAll('ς', 'σ');
export const creatorChosen = (rules: FeedRules, creator: { username: string; userId?: number }) => rules.creators.some(item => creator.userId && item.userId === creator.userId || creatorKey(item.username) === creatorKey(creator.username));
/** "Model · version" or the model's name (old K:55). */
export const resourceLabel = (resource: FeedResource) => resource.kind === 'version' ? `${resource.name || 'Model'} · ${resource.versionName || resource.modelVersionId}` : resource.name || `Model ${resource.modelId}`;
/** The groups of a feed's conditions for the summary line, in the words given (old K:61-71); empty when none. */
export function filterGroups(rules: FeedRules, words: { creators(n: number): string; models(n: number): string; bases(n: number): string; include(n: number): string; exclude(n: number): string }) {
  const groups: string[] = [];
  if (rules.creators.length) groups.push(words.creators(rules.creators.length));
  if (rules.resources.length) groups.push(words.models(rules.resources.length));
  if (rules.baseModels.length) groups.push(rules.baseModels.length === 1 ? rules.baseModels[0] : words.bases(rules.baseModels.length));
  if (rules.includeTerms.length) groups.push(words.include(rules.includeTerms.length));
  if (rules.excludeTerms.length) groups.push(words.exclude(rules.excludeTerms.length));
  return groups;
}
/** The shown pictures were asked with other conditions than the ones now being edited (old K:68). */
export const pendingChanges = (applied: { rules: FeedRules } | null, rules: FeedRules) => Boolean(applied) && JSON.stringify(applied!.rules) !== JSON.stringify(rules);

/** The wait before reading a running feed query again: 0.65 s, 0.1 s longer each time, at most 1 s (old K:561). */
export const pollGap = (polls: number) => Math.min(1000, 650 + polls * 100);
/** The featured details are read once a second, at most 600 times or 10 minutes a page, the last 5 pages (old K:401,421-422). */
export const SYNC_GAP = 1000, SYNC_POLLS = 600, SYNC_LIFE = 10 * 60_000, SYNC_PAGES = 5;
/** Kept views of the places while the app stays open (old K:36). */
const KEPT_VIEWS = 24;

/** More pictures may be asked for: a next page, nothing on its way, no query running, not a partial page, "about" closed (old K:149). */
export const canAskMore = (state: { cursor: unknown; busy: boolean; querying: boolean; partial: boolean; about: boolean }) => Boolean(state.cursor) && !state.busy && !state.querying && !state.partial && !state.about;

type Enrichment = NonNullable<CuratePage['enrichment']>;
/** The featured pictures' details so far: how many are done, failed and waiting (old K:380-387). */
export function enrichmentOf(images: CurateImage[], previous: Enrichment | undefined, cacheError: string | null): Enrichment {
  const count = (status: string) => images.filter(image => image.enrichmentStatus === status).length;
  const completed = count('complete'), failed = count('failed'), pending = count('pending');
  return { ...previous, total: images.length, completed, failed, pending, status: pending ? 'running' : failed ? 'partial' : 'complete', cacheError };
}

/** The views kept per place (pictures, where you stood, the page and its conditions), the 24 most recent (old K:35-38). */
export class KeptViews<T> {
  private views = new Map<string, T>();
  keep(key: string, view: T) { this.views.delete(key); while (this.views.size >= KEPT_VIEWS) this.views.delete(this.views.keys().next().value!); this.views.set(key, view); }
  get(key: string) { return this.views.get(key); }
  forget(key: string) { this.views.delete(key); }
  clear() { this.views.clear(); }
  get size() { return this.views.size; }
}

/** The models of a picture, one row per Civitai version: of two rows for the same version the one in the library stays (old K:100-108). */
export function relationRows(resources: CurateReference[], relations: CurateRelation[]) {
  const rows: { resource: CurateReference; index: number }[] = [], versions = new Map<string, number>();
  const owned = (row: { index: number }) => Boolean(relations[row.index]?.candidates?.some(item => ['exact', 'resource'].includes(item.confidence)));
  for (const [index, resource] of resources.entries()) {
    const remote = relations[index]?.remote, key = remote?.modelId && remote?.versionId ? `${remote.modelId}:${remote.versionId}` : null, row = { resource, index };
    if (key && versions.has(key)) { const previous = versions.get(key)!; if (owned(row) && !owned(rows[previous])) rows[previous] = row; continue; }
    if (key) versions.set(key, rows.length);
    rows.push(row);
  }
  return rows;
}
/** The words Search is given to find a recorded model: version:N, model:N, hash:algorithm:value or the hash (old K:98). */
export const resourceIdentity = (resource: { versionId?: number; modelId?: number; hash?: string; algorithm?: string } | null | undefined) =>
  resource?.versionId ? `version:${resource.versionId}` : resource?.modelId ? `model:${resource.modelId}` : resource?.hash ? (resource.algorithm ? `hash:${resource.algorithm}:${resource.hash}` : resource.hash) : '';
/** What "Find on Civitai" searches for a used model: the matched version, else what was recorded, else its name (old K:820-822). */
export function searchWordsFor(resource: CurateReference | undefined, relation: CurateRelation | undefined) {
  const remote = relation?.remote, query = resourceIdentity(remote?.versionId ? { versionId: remote.versionId } : resource) || resource?.name || '';
  return !remote && !resource?.modelId && !resource?.versionId && resource?.name ? resource.name : query;
}
/** A picture's generation settings: short values in a list, long or nested ones folded away (old K:124-127). */
export function splitMeta(meta: Record<string, unknown> | null | undefined) {
  const entries = Object.entries(meta || {}), simple = entries.filter(([, value]) => value == null || typeof value !== 'object' && String(value).length <= 200);
  return { simple, extra: entries.filter(row => !simple.includes(row)) };
}
/** Which words the empty wall says (old K:212-217). */
export function emptyKind(state: { result: CuratePage | null; cursor: unknown; mode: 'featured' | 'feed' | 'collection' }) {
  if (state.result) return state.result.nextCursor ? 'emptyBatch' : 'emptySource';
  return state.mode === 'featured' ? 'emptyFeatured' : state.mode === 'collection' ? 'emptyCollection' : 'emptyFeed';
}
/** A Civitai key is missing or refused (old K:33). */
export const needsKey = (error: unknown) => [401, 403].includes(Number((error as { statusCode?: unknown; errorStatus?: unknown } | null)?.statusCode || (error as { errorStatus?: unknown } | null)?.errorStatus));
