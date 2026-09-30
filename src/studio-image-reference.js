export const STUDIO_IMAGE_MIN_WIDTH = 32;
export const STUDIO_IMAGE_MAX_WIDTH = 4096;

export function studioImageWidth(value) {
  if (value === null || value === undefined || value === '') return null;
  if (!/^[0-9]+$/.test(String(value))) return null;
  const width = Number(value);
  return Number.isSafeInteger(width) && width >= STUDIO_IMAGE_MIN_WIDTH && width <= STUDIO_IMAGE_MAX_WIDTH ? width : null;
}

// Keep image identity and its per-occurrence display width in one bounded,
// version-compatible reference. Width never changes the underlying asset.
export function parseStudioImageReference(value) {
  const match = /^gallery:([a-zA-Z0-9_-]+)(?:#width=([0-9]+))?$/.exec(String(value || ''));
  if (!match) return null;
  const width = studioImageWidth(match[2]);
  return match[2] !== undefined && width === null ? null : { id: match[1], width };
}

export function formatStudioImageReference(id, value = null) {
  if (!/^[a-zA-Z0-9_-]+$/.test(String(id || ''))) return null;
  const width = studioImageWidth(value);
  if (value !== null && value !== undefined && value !== '' && width === null) return null;
  return `gallery:${id}${width === null ? '' : `#width=${width}`}`;
}
