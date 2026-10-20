// Shared by the existing editor and its narrow MCP adapter. Keeping the
// numeric contract here prevents a protocol schema from inventing settings
// which the native editing service cannot execute.
export const IMAGE_EDIT_REGION_LIMITS = Object.freeze({
  maskExpansion: Object.freeze({ min: 0, max: 32, default: 3 }),
  feather: Object.freeze({ min: 0, max: 16, default: 1 }),
  contextPadding: Object.freeze({ min: 32, max: 512, default: null }),
});

export function normalizeEditRegionOptions(value = {}) {
  const result = Object.fromEntries(Object.entries(IMAGE_EDIT_REGION_LIMITS).map(([key, range]) => [key, value[key] === undefined ? range.default : value[key]]));
  if (Object.entries(IMAGE_EDIT_REGION_LIMITS).some(([key, range]) => key === 'contextPadding' && result[key] === null ? false
    : !Number.isInteger(result[key]) || result[key] < range.min || result[key] > range.max)) {
    throw Object.assign(new Error('Use selection expansion from 0 to 32 px, boundary softness from 0 to 16 px, and automatic context or 32 to 512 px.'), { statusCode: 400 });
  }
  return result;
}
