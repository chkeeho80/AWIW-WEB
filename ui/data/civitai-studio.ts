// Civitai Studio's drafts and what goes with them (backend/civitai-studio-http.mjs routes under /api/civitai/studio): the
// draft list the desk draws (one shared value, with a small preview of each draft so the desk asks once), a whole draft,
// the changes to one (save, pictures, cover, attachments, duplicate, remove), looking it over and sending it, the import
// and export files, the body templates, Civitai's categories, the stamps (model versions) and their pictures.
// "Durable" changes are not cancelled when the screen goes (old src/civitai-studio.js api(): the server may have them).
import { appRequest } from '../../shared/app-request.js';
import { createLive, readFrom, unread, type Reading } from './live.ts';
import type { Draft, DraftChange, DraftKind, DraftList, DraftReview, StampPage, StudioCategory, StudioTemplate } from './civitai-studio-types.ts';

const ROOT = '/api/civitai/studio';
const draftPath = (id: string, rest = '') => `${ROOT}/drafts/${encodeURIComponent(id)}${rest}`;

/** Every draft, newest first, each with its desk preview (GET drafts). Read when the desk watches; changes nudge it. */
export const draftList = createLive<Reading<DraftList>>({ initial: unread(), read: readFrom(`${ROOT}/drafts`), delay: () => null });
export const templateList = createLive<Reading<{ items: StudioTemplate[] }>>({ initial: unread(), read: readFrom(`${ROOT}/templates`), delay: () => null });
export const categoryList = createLive<Reading<{ items: StudioCategory[] }>>({ initial: unread(), read: readFrom(`${ROOT}/categories`), delay: () => null });

async function change<T>(url: string, body: object, method = 'POST', signal?: AbortSignal): Promise<T> {
  const answer: T = await appRequest(url, { method, body, signal });
  draftList.nudge();
  return answer;
}

/** A new empty envelope or letter, or one handed over with pictures (old T:192, T:180). */
export const createDraft = (request: { kind: DraftKind; title?: string; content?: string; imageIds?: string[] }) => change<Draft>(`${ROOT}/drafts`, request);
export const readDraft = (id: string, signal?: AbortSignal): Promise<Draft> => appRequest(draftPath(id), { signal });
/** Saves a change made on `revision` (a conflict answers 409 with the stored draft). The list is not read again for it: the
 * screen moves its own row (old T:152), so an autosave stays one request. */
export const saveDraft = (id: string, body: DraftChange): Promise<Draft> => appRequest(draftPath(id), { body });
export const removeDraft = (id: string) => change<{ removed: boolean }>(draftPath(id), {}, 'DELETE');
export const addDraftImages = (id: string, revision: number, imageIds: string[]) => change<Draft>(draftPath(id, '/images'), { revision, imageIds });
/** The letter's cover; an empty id takes it off. */
export const setDraftCover = (id: string, revision: number, imageId: string) => change<Draft>(draftPath(id, '/cover'), { revision, imageId });
export const addDraftAttachment = (id: string, revision: number, file: { name: string; base64: string }) => change<Draft>(draftPath(id, '/attachments'), { revision, ...file });
export const removeAttachment = (assetId: string) => change<Draft>(`${ROOT}/assets/${encodeURIComponent(assetId)}`, {}, 'DELETE');
export const duplicateDraft = (id: string) => change<Draft>(draftPath(id, '/duplicate'), {});
/** What would go to Civitai, with a fresh nonce for sending exactly this revision (nothing leaves the PC). */
export const reviewDraft = (id: string): Promise<DraftReview> => appRequest(draftPath(id, '/review'), { body: {} });
/** Sends the looked-over revision to Civitai as an unpublished draft. The screen reads the draft back and then the list (old T:247). */
export const submitDraft = (id: string, nonce: string, revision: number): Promise<Draft> => appRequest(draftPath(id, '/submit'), { body: { nonce, revision } });
/** Resumes a send that stopped halfway, with the remote draft Civitai already has. */
export const recoverDraft = (id: string, remoteId: number) => change<Draft>(draftPath(id, '/recover'), { remoteId });
export const exportDraft = (id: string): Promise<Record<string, unknown>> => appRequest(draftPath(id, '/export'));
export const importDraft = (document: unknown) => change<Draft>(`${ROOT}/import`, { document });

export async function saveTemplate(name: string, content: string) {
  const saved: StudioTemplate = await appRequest(`${ROOT}/templates`, { body: { name, content } });
  templateList.nudge();
  return saved;
}
/** Asks Civitai for its article categories again (the answer is the new list). */
export async function refreshCategories() {
  const list: { items: StudioCategory[] } = await appRequest(`${ROOT}/categories`, { body: {} });
  categoryList.set({ data: list, error: null });
  return list;
}

/** Model versions for the stamps: everything, chosen lately, starred, or one creator's (source), by words or address. */
export const findStampResources = (params: { source: string; q: string; cursor?: string }, signal?: AbortSignal): Promise<StampPage> =>
  appRequest(`${ROOT}/resources?${new URLSearchParams(params as Record<string, string>)}`, { signal });
export const setResourceSelected = (versionId: number) => appRequest(`${ROOT}/resources/${versionId}/selected`, { body: {} });
export const setResourceFavorite = (versionId: number, favorite: boolean) => appRequest(`${ROOT}/resources/${versionId}/favorite`, { body: { favorite } });
/** The cover pictures of the stamps' versions. */
export const resourcePreviews = (ids: number[], signal?: AbortSignal): Promise<Record<string, unknown>> =>
  appRequest(`${ROOT}/resource-previews?${new URLSearchParams({ ids: ids.join(',') })}`, { signal });
