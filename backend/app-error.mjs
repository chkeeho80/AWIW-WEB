// The one way the server makes an error that a request answers with: the HTTP status, the message, and, when the
// caller has one, a stable code that screens and AI tools can act on.
/** @param {number} statusCode @param {string} message @param {string} [code] */
export function fail(statusCode, message, code) {
  return Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
}
