import path from 'node:path';

const fail = () => { throw Object.assign(new Error('Unsupported Studio submission receipt.'), { statusCode: 502 }); };
const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : fail();
const integer = (value, max = Number.MAX_SAFE_INTEGER, min = 0) => Number.isSafeInteger(value) && value >= min && value <= max ? value : fail();
const boolean = value => typeof value === 'boolean' ? value : fail();
const pattern = (value, regex) => typeof value === 'string' && !/\s/.test(value) && regex.test(value) ? value : fail();
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const draftId = /^studio_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const assetId = /^attachment_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const galleryId = /^[A-Za-z0-9_-]{1,180}$/;
const digest = /^[a-f0-9]{64}$/;
const nonce = /^[a-f0-9]{48}$/;
const text = (value, bytes) => typeof value === 'string' && Buffer.byteLength(JSON.stringify(value)) - 2 <= bytes ? value : fail();
const basename = value => text(path.win32.basename(path.posix.basename(text(value, 8192))), 1530);
const timestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) ? value : fail();
const choice = (value, choices) => choices.includes(value) ? value : fail();
const array = (value, max) => Array.isArray(value) && value.length <= max ? value : fail();
function remote(value) {
  if (value == null) return null;
  const source = record(value), id = integer(source.id, Number.MAX_SAFE_INTEGER, 1);
  const match = typeof source.pageUrl === 'string' && /^https:\/\/civitai\.com\/(articles|posts)\/([1-9][0-9]*)$/.exec(source.pageUrl);
  if (!match || Number(match[2]) !== id || source.pageUrl !== `https://civitai.com/${match[1]}/${id}` || ![true, null].includes(source.unpublished)) fail();
  return { id, pageUrl: `https://civitai.com/${match[1]}/${id}`, unpublished: source.unpublished };
}
function identity(source, input) {
  const id = pattern(source.draftId, draftId), revision = integer(source.revision, Number.MAX_SAFE_INTEGER, 1);
  if (id !== input.draftId || input.revision !== undefined && revision !== input.revision) fail();
  return { draftId: id, revision };
}

export function studioSubmissionStatus(value, input) {
  const source = record(value), progress = record(source.progress), imagesRequired = integer(progress.imagesRequired, 100);
  const imagesUploaded = integer(progress.imagesUploaded, imagesRequired), attachmentsRequired = integer(progress.attachmentsRequired, 10);
  return { ...identity(source, input), state: choice(source.state, ['local', 'uploading', 'creating', 'partial', 'uncertain', 'submitted']),
    busy: boolean(source.busy), submissionId: source.submissionId == null ? null : pattern(source.submissionId, uuid),
    submissionStartedAt: source.submissionStartedAt == null ? null : timestamp(source.submissionStartedAt),
    remote: remote(source.remote), hasError: boolean(source.hasError),
    ...(typeof source.reason === 'string' && source.reason.length <= 600 ? { reason: source.reason } : {}),
    progress: { imagesRequired, imagesUploaded, imagesMetadataComplete: integer(progress.imagesMetadataComplete, imagesUploaded),
      attachmentsRequired, attachmentsUploaded: integer(progress.attachmentsUploaded, attachmentsRequired) },
    nextAction: choice(source.nextAction, ['review', 'wait', 'recover_identity', 'review_and_resume', 'complete', 'inspect_in_studio']) };
}

export function studioSubmissionReview(value, input) {
  const source = record(value), review = record(source.review), images = array(source.images, 100), attachments = array(source.attachments, 10);
  const imageCount = integer(review.imageCount, review.kind === 'images' ? 20 : 100), attachmentCount = integer(review.attachmentCount, 10);
  if (imageCount !== images.length || attachmentCount !== attachments.length || review.publish !== false || review.credentialBound !== true
    || review.destination !== 'Civitai unpublished draft') fail();
  const selectedImages = images.map(value => {
    const image = record(value), ids = array(image.resourceVersionIds, 20).map(value => integer(value, Number.MAX_SAFE_INTEGER, 1));
    if (new Set(ids).size !== ids.length) fail();
    return { galleryId: pattern(image.galleryId, galleryId), name: basename(image.name), size: integer(image.size, 50 * 1048576, 1), digest: pattern(image.digest, digest),
      positiveLength: integer(image.positiveLength, 32768), negativeLength: integer(image.negativeLength, 32768), hideMeta: boolean(image.hideMeta),
      resourceVersionIds: ids, hasGenerationMetadata: boolean(image.hasGenerationMetadata) };
  });
  const selectedAttachments = attachments.map(value => { const item = record(value);
    return { id: pattern(item.id, assetId), name: basename(item.name), mime: text(item.mime, 80), size: integer(item.size, 30 * 1048576, 1), digest: pattern(item.digest, digest) }; });
  if (new Set(selectedImages.map(image => image.galleryId)).size !== images.length || new Set(selectedAttachments.map(item => item.id)).size !== attachments.length) fail();
  return { review: { ...identity(review, input), nonce: pattern(review.nonce, nonce), expiresAt: timestamp(review.expiresAt),
    kind: choice(review.kind, ['article', 'images']), title: text(review.title, 1200), destination: 'Civitai unpublished draft', publish: false,
    payloadDigest: pattern(review.payloadDigest, digest), credentialBound: true, contentLength: integer(review.contentLength, 1048576),
    detailLength: integer(review.detailLength, 32768), imageCount, attachmentCount, existingRemote: remote(review.existingRemote) },
    images: selectedImages, attachments: selectedAttachments };
}
