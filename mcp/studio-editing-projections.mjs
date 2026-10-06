import { studioDraftDetail } from './studio-projections.mjs';

const fail = () => { throw Object.assign(new Error('The Studio editing response is unsupported or exceeds its boundary.'), { statusCode: 502 }); };
const positive = value => Number.isSafeInteger(value) && value > 0;
const count = (value, maximum) => Number.isSafeInteger(value) && value >= 0 && value <= maximum;
const draftId = value => typeof value === 'string' && value.length === 43
  && /^studio_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);

export function studioPortableExport(value, input = {}) {
  const limit = input.limit ?? 8000, offset = input.offset ?? 0;
  const text = value?.text, omitted = value?.omitted;
  const extendedPair = typeof text === 'string' && text.length === limit + 1
    && text.charCodeAt(text.length - 2) >= 0xd800 && text.charCodeAt(text.length - 2) <= 0xdbff
    && text.charCodeAt(text.length - 1) >= 0xdc00 && text.charCodeAt(text.length - 1) <= 0xdfff;
  if (!draftId(value?.draftId) || value.draftId !== input.draftId || !positive(value.revision)
    || input.revision !== undefined && value.revision !== input.revision || value.format !== 'awiw-web-studio-v1'
    || !count(value.offset, 1048576) || value.offset !== offset || !count(value.nextOffset, 1048576)
    || !count(value.total, 1048576) || typeof text !== 'string' || !text.isWellFormed() || text.includes('\0')
    || text.length > limit && !extendedPair || Buffer.byteLength(text, 'utf8') > 48004
    || value.nextOffset !== offset + text.length || value.nextOffset > value.total || offset > value.total
    || value.hasMore !== (value.nextOffset < value.total) || value.hasMore && !text.length
    || omitted?.generationMetadata !== true || omitted?.media !== true || omitted?.attachments !== true || omitted?.remoteState !== true
    || value.importRequiresRegisteredGallery !== true) fail();
  return { draftId: value.draftId, revision: value.revision, format: 'awiw-web-studio-v1', offset, nextOffset: value.nextOffset,
    total: value.total, hasMore: value.hasMore, text,
    omitted: { generationMetadata: true, media: true, attachments: true, remoteState: true }, importRequiresRegisteredGallery: true };
}

export function studioEditedDraft(value, input = {}) {
  const row = value?.draft;
  if (!draftId(row?.id) || row.id !== input.draftId || row.revision !== input.revision + 1) fail();
  return studioDraftDetail(value);
}

export function studioImportedDraft(value, input = {}) {
  const row = value?.draft;
  if (!draftId(row?.id) || row.revision !== 2 || row.kind !== input.document.kind || row.state !== 'local'
    || row.category !== null || row.remote !== null || row.hasError !== false || row.attachmentCount !== 0
    || !Array.isArray(row.attachments) || row.attachments.length !== 0 || row.imageCount !== input.document.images.length) fail();
  return studioDraftDetail(value);
}
