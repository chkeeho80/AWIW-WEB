// The one check the server uses for "a JSON-like object": not null, not an array. Its prototype is not checked;
// files that also require a plain prototype keep their own stricter check.
/** @param {unknown} value @returns {value is Record<string, unknown>} */
export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
/** Freezes the value and everything inside it, and returns it. @template T @param {T} value @returns {T} */
export function deepFreeze(value) {
  if (value && typeof value === 'object') { for (const child of Object.values(value)) deepFreeze(child); Object.freeze(value); }
  return value;
}
