import { fail as appFail } from './app-error.mjs';
export const GALLERY_TAG_LIMIT = 50;
export const GALLERY_TAG_LENGTH = 80;

const failure = message => appFail(400, message);
// Line separators and malformed surrogate code points cannot form a tag label.
// Format characters such as emoji joiners remain valid.
const invalidCharacters = /[\p{Cc}\p{Cs}\u2028\u2029]/u;

export function normalizeGalleryTag(value, { strict = false } = {}) {
  if (typeof value !== 'string' || invalidCharacters.test(value)) {
    if (strict) throw failure('Tags must be text without control characters.');
    return '';
  }
  const label = value.normalize('NFKC').trim();
  if (Array.from(label).length > GALLERY_TAG_LENGTH) {
    if (strict) throw failure(`Each tag is limited to ${GALLERY_TAG_LENGTH} characters.`);
    return '';
  }
  return label;
}

export const galleryTagKey = label => label.normalize('NFKC').toLowerCase();

export function normalizeGalleryTags(values, { strict = false } = {}) {
  if (!Array.isArray(values)) {
    if (strict) throw failure('Tags must be a list of text labels.');
    return [];
  }
  if (strict && values.length > GALLERY_TAG_LIMIT) throw failure(`Choose at most ${GALLERY_TAG_LIMIT} tags.`);
  const labels = [], seen = new Set();
  for (const value of values) {
    const label = normalizeGalleryTag(value, { strict });
    if (!label) continue;
    const key = galleryTagKey(label);
    if (!seen.has(key)) { seen.add(key); labels.push(label); }
  }
  return labels;
}
