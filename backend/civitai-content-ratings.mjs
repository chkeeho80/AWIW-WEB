export const CONTENT_RATING_LEVELS = Object.freeze(['PG', 'PG13', 'R', 'X', 'XXX']);
export const CONTENT_RATING_BITS = Object.freeze({ PG: 1, PG13: 2, R: 4, X: 8, XXX: 16 });
// Civitai's models/collections REST switch maps false to PG only (not PG+PG13).
// Widen the provider query for any other choice, then project exact image bits.
export const requiresExpandedCatalog = mask => Boolean(mask & 30);
const error = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const unknown = () => ({ mask: 0, known: false, blocked: false, level: null });

function ratingValue(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 && value <= 0x7fffffff && (value <= 63 || value & 32) ? value : 0;
  if (typeof value !== 'string') return 0;
  // Public REST's legacy labels collapse both X and XXX into "X". Preserve
  // that ambiguity; selecting X alone must not accidentally include XXX.
  return ({ PG: 1, PG13: 2, 'PG-13': 2, R: 4, XXX: 16, NONE: 1, SOFT: 2, MATURE: 4, X: 24, BLOCKED: 32 })[value.trim().toUpperCase()] || 0;
}
function normalized(mask) {
  if (mask & 32) return { mask, known: true, blocked: true, level: 'Blocked' };
  return { mask, known: true, blocked: false, level: CONTENT_RATING_LEVELS.find(level => CONTENT_RATING_BITS[level] === mask) || null };
}

export function normalizeMediaRating(raw) {
  if (!raw || typeof raw !== 'object') return unknown();
  const direct = [ratingValue(raw.browsingLevel), ratingValue(raw.nsfwLevel), ratingValue(raw.nsfw)];
  const canonical = raw.contentRating;
  if (direct.some(mask => mask & 32) || canonical?.blocked === true || Number.isSafeInteger(canonical?.mask) && canonical.mask & 32) return normalized(direct.find(mask => mask & 32) || 32);
  const value = direct.find(Boolean);
  if (value) return normalized(value);
  if (canonical?.known === true && Number.isInteger(canonical.mask) && canonical.mask > 0 && canonical.mask <= 63) return normalized(canonical.mask);
  return unknown();
}

export function mediaAllowed(raw, selectedMask) {
  if (!Number.isInteger(selectedMask) || selectedMask < 1 || selectedMask > 31) return false;
  const rating = normalizeMediaRating(raw);
  if (rating.blocked) return false;
  if (!rating.known) return selectedMask === 31;
  return (rating.mask & selectedMask) === rating.mask;
}

export function normalizeContentRatingLevels(levels) {
  if (!Array.isArray(levels) || !levels.length || levels.length > CONTENT_RATING_LEVELS.length || levels.some(level => typeof level !== 'string' || !Object.hasOwn(CONTENT_RATING_BITS, level))) {
    throw error(400, 'Choose at least one supported content rating: PG, PG13, R, X or XXX.');
  }
  const selected = CONTENT_RATING_LEVELS.filter(level => levels.includes(level));
  return { levels: selected, mask: selected.reduce((mask, level) => mask | CONTENT_RATING_BITS[level], 0) };
}

export function requireContentRatings(prefs) {
  if (!prefs?.configured || !Number.isInteger(prefs.mask) || prefs.mask < 1 || prefs.mask > 31) {
    throw error(428, 'Choose which Civitai content ratings to show before browsing.');
  }
  return prefs;
}

export function filterVersionForBrowsing(version, prefs) {
  requireContentRatings(prefs);
  if (!version) return version;
  const original = Array.isArray(version.images) ? version.images : [];
  const images = original.filter(image => mediaAllowed(image, prefs.mask)).map(image => ({ ...image, contentRating: normalizeMediaRating(image) }));
  const unknownCount = original.filter(image => !normalizeMediaRating(image).known).length;
  return {
    ...version,
    images,
    previewStatus: images.length ? 'available' : !original.length ? 'unavailable' : unknownCount ? 'unrated' : 'filtered',
    previewHiddenCount: original.length - images.length,
    previewUnknownCount: unknownCount,
    contentRatingsRevision: prefs.revision,
  };
}
