// The answers of the Civitai Studio server (backend/civitai-studio-library.mjs and the routes of civitai-studio-http.mjs),
// as far as the screen reads them. Kept apart from civitai-types.ts because the studio's answers are many.

export type DraftKind = 'images' | 'article';
export type DraftState = 'local' | 'uploading' | 'creating' | 'partial' | 'uncertain' | 'submitted';

/** A picture or video of a draft as the list tells it: its shape, and whether Civitai already has its file. */
type PreviewImage = { galleryId: string; width?: number; height?: number; mediaType?: 'video'; duration?: number; sent?: boolean };
/** What the screen draws for a draft without opening it (library list(), only when no view is asked). */
export type DraftPreview = { images: PreviewImage[]; cover: { galleryId: string } | null; excerpt: string; tags: string[] };

/** What Civitai last said of a sent draft (GET published): when it was or will be published (null: still a draft), that it is
 * gone, the rating Civitai gave it, and what people pressed. */
export type Published = { remoteId: number; publishedAt: string | null; gone: boolean; rating: 'PG' | 'PG13' | 'R' | 'X' | 'XXX' | null; reactions: number; comments: number; checkedAt: string };

/** One row of GET /api/civitai/studio/drafts. */
export type DraftRow = {
  id: string; kind: DraftKind; title: string; revision: number; state: DraftState; error: string; updatedAt: string;
  imageCount: number; remote: unknown; preview?: DraftPreview; there?: Published;
};
export type DraftList = { items: DraftRow[] };

export type DraftResource = { versionId: number | null; weight?: number | null; name?: string; versionName?: string; type?: string; included?: boolean; [key: string]: unknown };
export type DraftImage = {
  galleryId: string; name: string; width?: number; height?: number; positive?: string; negative?: string; hideMeta?: boolean;
  meta?: Record<string, unknown>; resources: DraftResource[]; [key: string]: unknown;
};
type DraftAttachment = { id: string; name: string; mime: string; size: number; digest: string };

/** A whole draft (GET drafts/:id and the answer of every change to it). */
export type Draft = DraftRow & {
  detail: string; content: string; tags: string[]; rating: string; category: { id: number; name: string } | null; coverId: string;
  modelVersionId: number | null; images: DraftImage[]; attachments: DraftAttachment[]; previewHtml?: string; createdAt?: string;
  /** How its pictures go up: as JPG, and with their ComfyUI workflow (absent only on a sheet the server has not named yet). */
  sendJpg?: boolean; sendWorkflow?: boolean;
};

/** The changes the screen saves with POST drafts/:id (a part of the draft and the revision it was made on). */
export type DraftChange = Partial<Pick<Draft, 'title' | 'detail' | 'content' | 'tags' | 'rating' | 'category' | 'coverId' | 'modelVersionId' | 'images' | 'sendJpg' | 'sendWorkflow'>> & { revision: number; [key: string]: unknown };

export type DraftReview = { nonce: string; revision: number; title: string; publish: boolean; images: (DraftImage & { workflowNodes?: number; workflowGoes?: boolean })[]; attachments: DraftAttachment[]; tags: string[]; content?: string; [key: string]: unknown };
export type StudioTemplate = { id: string; name: string; nameKo?: string; content: string; contentKo?: string };
export type StudioCategory = { id: number; name: string };
export type ModelVersion = { id: number; modelId: number; name: string; modelName?: string; creator?: string; type?: string; baseModel?: string; thumbnailUrl?: string; favorite?: boolean; [key: string]: unknown };
export type ModelPage = { items: ModelVersion[]; nextCursor?: string | null; username?: string };
