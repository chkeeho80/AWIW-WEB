import { fail, imageLimit } from './civitai-studio-validation.mjs';
import { studioEditingFields, studioEditingArray, studioEditingGalleryId } from './civitai-studio-editing-input.mjs';

// Build only an ordering patch. Existing snapshots, resource edits and remote
// upload checkpoints remain owned by the library's normal update operation.
export function studioImageEditingPatch(draft, value) {
  const order = value.imageOrder !== undefined, remove = value.removeImageId !== undefined;
  if (!order && !remove) return value;
  if (order && remove) throw fail(400, 'Choose one Studio image collection action.');
  const fields = ['draftId', 'revision', order ? 'imageOrder' : 'removeImageId'];
  const input = studioEditingFields(value, fields, ['revision', order ? 'imageOrder' : 'removeImageId']);
  if (order) {
    const ids = studioEditingArray(input.imageOrder, imageLimit(draft));
    if (ids.some(id => !studioEditingGalleryId(id)) || ids.length !== draft.images.length
      || new Set(ids).size !== ids.length || ids.some(id => !draft.images.some(image => image.galleryId === id))) {
      throw fail(400, 'Reordering requires every attached image exactly once.');
    }
    return { revision: input.revision, images: ids.map(galleryId => ({ galleryId })) };
  }
  if (!studioEditingGalleryId(input.removeImageId)) throw fail(400, 'Choose one attached Gallery image ID.');
  if (!draft.images.some(image => image.galleryId === input.removeImageId)) throw fail(404, 'The Gallery image is not attached to this draft.');
  return { revision: input.revision, images: draft.images.filter(image => image.galleryId !== input.removeImageId).map(({ galleryId }) => ({ galleryId })) };
}
