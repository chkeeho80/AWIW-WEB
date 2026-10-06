import { fail, MiB, imageLimit } from './civitai-studio-validation.mjs';
import { studioTextPage } from './civitai-studio-mcp-projections.mjs';
import {
  studioEditingFields, studioEditingArray, studioEditingText, studioEditingGalleryId,
  studioEditingPositive, studioEditingRevision,
} from './civitai-studio-editing-input.mjs';

export const STUDIO_PORTABLE_FORMAT = 'awiw-web-studio-v1';
const documentFields = ['format', 'kind', 'title', 'detail', 'content', 'tags', 'rating', 'images', 'coverId', 'category', 'modelVersionId'];
const imageFields = ['galleryId', 'positive', 'negative', 'hideMeta', 'resources'];
const resourceFields = ['versionId', 'type', 'weight', 'included', 'name', 'versionName'];

function resource(value) {
  const item = studioEditingFields(value, resourceFields, resourceFields);
  if (!studioEditingPositive(item.versionId) || typeof item.included !== 'boolean'
    || item.weight !== null && (typeof item.weight !== 'number' || !Number.isFinite(item.weight) || Math.abs(item.weight) > 100)) {
    throw fail(400, 'Use typed portable Studio resource fields.');
  }
  for (const [key, maximum] of [['type', 64], ['name', 512], ['versionName', 512]]) {
    studioEditingText(item[key], maximum, { label: true });
  }
  return item;
}

function image(value) {
  const item = studioEditingFields(value, imageFields, imageFields);
  if (!studioEditingGalleryId(item.galleryId) || typeof item.hideMeta !== 'boolean') {
    throw fail(400, 'Use typed portable Studio image fields.');
  }
  studioEditingText(item.positive, 32_768);
  studioEditingText(item.negative, 32_768);
  item.resources = studioEditingArray(item.resources, 20).map(resource);
  if (new Set(item.resources.map(value => value.versionId)).size !== item.resources.length) {
    throw fail(400, 'Choose distinct portable Studio resources.');
  }
  return item;
}

export function validateStudioPortableDocument(value) {
  const document = studioEditingFields(value, documentFields, documentFields);
  if (document.format !== STUDIO_PORTABLE_FORMAT || !['article', 'images'].includes(document.kind)
    || !['PG', 'PG13', 'R', 'X', 'XXX'].includes(document.rating)) {
    throw fail(400, 'Use a supported portable Studio document.');
  }
  studioEditingText(document.title, document.kind === 'article' ? 100 : 200, { label: true });
  studioEditingText(document.detail, 32_768);
  studioEditingText(document.content, MiB);
  document.tags = studioEditingArray(document.tags, document.kind === 'article' ? 100 : 5);
  for (const tag of document.tags) studioEditingText(tag, 128, { label: true });
  document.images = studioEditingArray(document.images, imageLimit(document)).map(image);
  if (new Set(document.images.map(item => item.galleryId)).size !== document.images.length) {
    throw fail(400, 'Choose distinct portable Studio Gallery images.');
  }
  if (document.coverId !== '' && (!studioEditingGalleryId(document.coverId)
    || !document.images.some(item => item.galleryId === document.coverId))) {
    throw fail(400, 'The portable cover must reference an attached image.');
  }
  if (document.category !== null) {
    document.category = studioEditingFields(document.category, ['id', 'name'], ['id', 'name']);
    if (!studioEditingPositive(document.category.id)) throw fail(400, 'Use a positive portable category ID.');
    studioEditingText(document.category.name, 100, { label: true });
    if (!document.category.name.trim()) throw fail(400, 'Name the portable Studio category.');
  }
  if (document.modelVersionId !== null && !studioEditingPositive(document.modelVersionId)) {
    throw fail(400, 'Use a positive portable model version ID.');
  }
  if (Buffer.byteLength(JSON.stringify(document), 'utf8') > MiB) {
    throw fail(400, 'Portable Studio documents must fit within one MiB of UTF-8 JSON.');
  }
  return document;
}

export function studioPortableExport(draft, { revision } = {}) {
  if (revision !== undefined && studioEditingRevision(revision) !== draft.revision) {
    throw fail(409, 'This draft changed. Reload before exporting.');
  }
  let document;
  try {
    document = validateStudioPortableDocument({
      format: STUDIO_PORTABLE_FORMAT, kind: draft.kind, title: draft.title,
      detail: draft.detail, content: draft.content, tags: draft.tags, rating: draft.rating,
      images: draft.images.map(({ galleryId, positive, negative, hideMeta, resources }) => ({
        galleryId, positive, negative, hideMeta,
        resources: resources.map(({ versionId, type, weight, included, name, versionName }) => ({ versionId, type, weight, included, name, versionName })),
      })),
      coverId: draft.coverId, category: draft.category, modelVersionId: draft.modelVersionId,
    });
  } catch {
    throw fail(502, 'The saved draft cannot be exported within the portable Studio boundary.');
  }
  return { draftId: draft.id, revision: draft.revision, document };
}

export function studioPortableExportPage(result, { offset, limit }) {
  const source = JSON.stringify(result.document);
  if (Buffer.byteLength(source, 'utf8') > MiB) throw fail(502, 'The portable document exceeds one MiB.');
  return {
    draftId: result.draftId, revision: result.revision, format: STUDIO_PORTABLE_FORMAT,
    ...studioTextPage(source, { offset, limit, maximum: MiB }),
    omitted: { generationMetadata: true, media: true, attachments: true, remoteState: true },
    importRequiresRegisteredGallery: true,
  };
}
