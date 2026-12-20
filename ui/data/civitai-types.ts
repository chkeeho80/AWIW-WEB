// What the Civitai server routes answer, as the new Civitai parts and screens read it. More types come with each screen.

/** A saved Curate feed (GET /api/civitai/curate/feeds items). The rules hold more than the creators; only these are read here. */
export type CurateFeed = {
  id: string; name: string; favorite?: boolean; revision?: number;
  rules?: { creators?: { username: string }[]; [rule: string]: unknown };
};
export type CurateFeedList = { items: CurateFeed[] };
/** The answer of adding a creator: the feed as saved, and whether the creator was new to it. */
export type FeedCreatorAdded = { feed: CurateFeed; added: boolean };

/** One Civitai news post as the list (GET /api/civitai/updates) and a post (GET …/:source/:id) answer it. */
export type UpdateItem = {
  id: number | string; source: string; title: string; author?: string; type?: string; tags: string[]; sticky?: boolean;
  publishedAt: string; updatedAt: string; previewUrl: string | null; pagePath?: string;
  bodyCached?: boolean; bodyUpdatedAt?: string; bodyFetchedAt?: string; bodyStale?: boolean; bodyTruncated?: boolean;
  bodyExcerpt?: string; mediaHidden?: boolean; body?: string; bodyHtml?: string;
};
/** Where the news comes from and how its last fetch went. */
type UpdateSource = {
  id: string; status?: string; error?: string; stale?: boolean; count?: number;
  archivePending?: number; archived?: number;
};
export type UpdatesCatalog = {
  items: UpdateItem[]; sources: UpdateSource[]; counts: Record<string, number>;
  facets: { tags: string[]; types: string[] }; observedAt?: string;
};
/** A post with its saved text; `warning` says Civitai could not be reached and the saved text is shown. */
export type UpdateDetail = { item: UpdateItem; warning?: string };
