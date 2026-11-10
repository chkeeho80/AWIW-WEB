// A Google browser redirect is the sole exception to the app's cross-site
// request rejection. This is transport admission only: the YouTube owner must
// still verify its expiring, single-use state and browser-bound cookie.
export const GOOGLE_OAUTH_CALLBACK_PATH = '/api/auth/google/callback';
export function isYouTubeOAuthCallbackRequest(request) {
  const headers = request?.headers || {};
  if (request?.method !== 'GET' || headers.host !== '127.0.0.1:4173'
    || request?.socket?.localPort !== 4173 || typeof request.url !== 'string'
    || request.url.includes('#') || request.url.split('?')[0] !== GOOGLE_OAUTH_CALLBACK_PATH) return false;
  if (headers.origin !== undefined && headers.origin !== 'http://127.0.0.1:4173') return false;
  const mode = headers['sec-fetch-mode'], destination = headers['sec-fetch-dest'];
  if (mode !== undefined && mode !== 'navigate' || destination !== undefined && destination !== 'document') return false;
  return true;
}
