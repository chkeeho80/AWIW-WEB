import { fail } from './civitai-studio-validation.mjs';
import { studioDraftDetail, studioCategoriesSummary } from './civitai-studio-mcp-projections.mjs';
import {
  studioEditingFields, studioEditingArray, studioEditingDraftId, studioEditingGalleryId,
  studioEditingRevision, studioEditingQuery, studioPortablePage, studioEditingError,
} from './civitai-studio-editing-input.mjs';
import { validateStudioPortableDocument, studioPortableExportPage } from './civitai-studio-portable.mjs';

const ROOT = '/api/civitai/studio';

export function createStudioEditingHttpHandler(operations) {
  return async function handle({ method, path, body = {}, query, signal }) {
    const match = /^\/api\/civitai\/studio\/drafts\/([^/]+)\/(export|images\/reorder|images\/[^/]+)$/.exec(path);
    if (!match && path !== ROOT + '/import' && !(path === ROOT + '/categories' && method === 'POST')) return null;
    try {
      let draftId;
      if (match) {
        try { draftId = decodeURIComponent(match[1]); }
        catch { throw fail(400, 'Use a valid Studio draft ID.'); }
        if (!studioEditingDraftId(draftId)) throw fail(400, 'Use a valid Studio draft ID.');
      }
      const options = { signal };
      if (match?.[2] === 'export' && method === 'GET') {
        studioEditingFields(body, []);
        const page = studioPortablePage(query);
        const exported = await operations.exportDraft({ draftId, portable: true, ...(page.revision === undefined ? {} : { revision: page.revision }) }, options);
        return { data: studioPortableExportPage(exported, page) };
      }
      studioEditingQuery(query, ['view']);
      if (match?.[2] === 'images/reorder' && method === 'POST') {
        const input = studioEditingFields(body, ['revision', 'imageIds'], ['revision', 'imageIds']);
        studioEditingRevision(input.revision);
        const imageOrder = studioEditingArray(input.imageIds, 100);
        if (imageOrder.some(id => !studioEditingGalleryId(id)) || new Set(imageOrder).size !== imageOrder.length) {
          throw fail(400, 'Use distinct Gallery IDs in the complete ordering.');
        }
        return { data: { draft: studioDraftDetail(await operations.saveDraft({ draftId, revision: input.revision, imageOrder }, options)) } };
      }
      if (match?.[2].startsWith('images/') && method === 'DELETE') {
        const input = studioEditingFields(body, ['revision'], ['revision']);
        studioEditingRevision(input.revision);
        let removeImageId;
        try { removeImageId = decodeURIComponent(match[2].slice('images/'.length)); }
        catch { throw fail(400, 'Use a valid Gallery image ID.'); }
        if (!studioEditingGalleryId(removeImageId)) throw fail(400, 'Use a valid Gallery image ID.');
        return { data: { draft: studioDraftDetail(await operations.saveDraft({ draftId, revision: input.revision, removeImageId }, options)) } };
      }
      if (path === ROOT + '/import' && method === 'POST') {
        const input = studioEditingFields(body, ['document'], ['document']);
        const document = validateStudioPortableDocument(input.document);
        return { status: 201, data: { draft: studioDraftDetail(await operations.importDraft({ portable: true, document }, options)) } };
      }
      if (path === ROOT + '/categories' && method === 'POST') {
        studioEditingFields(body, []);
        return { data: studioCategoriesSummary(await operations.refreshCategories({}, options)) };
      }
      throw fail(405, 'Use a supported Studio editing method.');
    } catch (error) {
      throw studioEditingError(error);
    }
  };
}
