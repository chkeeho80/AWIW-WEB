// The one check the server uses for "a JSON-like object": not null, not an array. Its prototype is not checked.
/** @param {unknown} value @returns {value is Record<string, unknown>} */
export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
// Stricter: also a plain prototype (Object.prototype or null), so class instances, Maps and Dates are refused.
/** @param {unknown} value @returns {value is Record<string, unknown>} */
export const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
/** Freezes the value and everything inside it, and returns it. @template T @param {T} value @returns {T} */
export function deepFreeze(value) {
  if (value && typeof value === 'object') { for (const child of Object.values(value)) deepFreeze(child); Object.freeze(value); }
  return value;
}
