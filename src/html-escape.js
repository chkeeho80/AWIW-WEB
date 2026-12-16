// The one HTML escape for the app's screens: every text put into innerHTML or an attribute goes through it.
// Missing values (null, undefined) become empty text, never the words "null" or "undefined".
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ENTITIES[character]);
