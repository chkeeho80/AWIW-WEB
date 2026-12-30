// What the Civitai server routes answer, as the new Civitai parts and screens read it. More types come with each screen.

/** A saved Curate feed (GET /api/civitai/curate/feeds items). The rules hold more than the creators; only these are read here. */
export type CurateFeed = {
  id: string; name: string; favorite?: boolean; revision?: number;
  rules?: { creators?: { username: string }[]; [rule: string]: unknown };
};
export type CurateFeedList = { items: CurateFeed[]; /** The saved file was damaged: the name it is kept under, and how many feeds could be read. */ unread?: { file: string; kept: number } };
/** A registered Civitai collection (GET /api/civitai/curate/collections items); only what Curate shows is read. */
export type CurateCollection = { id: number; name: string; creator?: string; type?: string | null; itemCount?: number | null; previewUrl?: string | null; previewStatus?: string };
export type CurateCollectionList = { items: CurateCollection[] };
/** One picture of a Curate page (featured, feed or collection); the rest of its details are read by "About this picture". */
export type CurateImage = { id: number; previewUrl?: string | null; username?: string; createdAt?: string; width?: number; height?: number; [detail: string]: unknown };
/** A page of pictures as the queries and the kept pages answer it. */
export type CuratePage = { items?: CurateImage[]; nextCursor?: string | number | null; partial?: boolean; syncId?: string; collection?: Partial<CurateCollection> & { id: number };
  enrichment?: { status?: string; pending?: number; completed?: number; failed?: number; total?: number; cacheError?: string | null };
  stale?: boolean; error?: string; statusCode?: number; errorStatus?: number; streamCount?: number; scannedCount?: number; filteredLocally?: boolean; ordering?: string; [about: string]: unknown };
/** A feed query as the server answers it: a background job (read again until done) or, from an older server, the page itself. */
export type CurateQueryJob = Omit<CuratePage, 'error'> & { jobId?: string; status?: string; progress?: { completed?: number; total?: number }; result?: CuratePage; error?: string | { message?: string } };
/** A picture's used models (POST /api/civitai/curate/resources): the references as recorded and what each matched. */
export type CurateRelation = {
  remote?: { modelId?: number; versionId?: number; name?: string; version?: string; type?: string; previewUrl?: string | null; previewStatus?: string; metadataOnly?: boolean } | null;
  attribution?: { source?: string; name?: string; versionName?: string; modelId?: number; versionId?: number; type?: string } | null;
  candidates?: { id: string; confidence: string; name?: string; previewSource?: string; previewUrl?: string }[]; error?: unknown;
};
export type CurateRelations = { references?: CurateReference[]; items?: CurateRelation[]; warnings?: unknown[] };
/** A model recorded on a picture (name, hash, model or version number). */
export type CurateReference = { name?: string; hash?: string; algorithm?: string; modelId?: number; versionId?: number; versionName?: string; type?: string };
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
  archivePending?: number; archived?: number; /** Posts left out because they could not be read. */ skipped?: number;
};
export type UpdatesCatalog = {
  items: UpdateItem[]; sources: UpdateSource[]; counts: Record<string, number>;
  facets: { tags: string[]; types: string[] }; observedAt?: string;
};
/** A post with its saved text; `warning` says Civitai could not be reached and the saved text is shown. */
export type UpdateDetail = { item: UpdateItem; warning?: string };

/** One file of a Civitai model version (GET /api/civitai/versions/:id); `ownedIds` are the library models with the same SHA256. */
export type CivitaiFile = {
  id: number; name?: string; type?: string; sizeKB?: number | string; format?: string; precision?: string;
  requirement?: 'required' | 'optional'; metadata?: { fp?: string; format?: string; precision?: string };
  hashes?: { SHA256?: string }; ownedIds?: string[]; ownedCopies?: { id: string; path?: string }[];
};
export type CivitaiVersion = { id: number; name: string; modelId?: number; modelName?: string; baseModel?: string; files?: CivitaiFile[] };
/** Where the server will save one file (POST /api/civitai/download/plan), with what was asked for it. */
export type DownloadPlan = {
  versionId: number; fileId: number; path: string; filename?: string; directory?: string;
  group?: string; family?: string; rule?: string; requestedSourceId: string; requestedDestinationPath: string;
};
/** The Civitai download settings the review reads (GET /api/civitai/settings). */
export type CivitaiDownloadSettings = { downloadDefaultPath?: string; showDownloadLocationNotice?: boolean };

/** A picture or film of a Civitai model as Search shows it (served through the app: /api/civitai/media/…). */
export type CivitaiMedia = {
  id?: number | string; type?: string; url?: string; previewUrl?: string; posterUrl?: string; videoUrl?: string;
  width?: number; height?: number; username?: string;
};
/** A version as the search answer and the version answer carry it for the Search screen. */
export type SearchVersion = CivitaiVersion & {
  creator?: string; type?: string; images?: CivitaiMedia[]; previewStatus?: string; metadataOnly?: boolean; triggerWords?: string[];
  description?: string; publishedAt?: string; air?: string; availability?: string;
};
/** One model of the search answer: its versions (newest first). */
export type SearchModel = { id: number | string; versions?: SearchVersion[] } & Partial<Omit<SearchVersion, 'id'>>;
/** GET /api/civitai/search: models, or (for a pasted address, hash or ID) the versions of the one model it names and the file. */
export type SearchAnswer = { items?: SearchModel[]; versions?: SearchVersion[]; fileId?: number | string; nextCursor?: string | number | null };
/** What a search asks for. */
export type SearchQuery = { q: string; type: string; username: string; sort: string; base?: string };
