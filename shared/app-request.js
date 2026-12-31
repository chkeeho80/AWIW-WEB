// The one way screens talk to the AWIW server.
// The server refuses any change (POST, PUT, DELETE) without the AWIW header and a JSON body,
// so every change request carries both here, even a DELETE that has nothing to say.
// Reads carry the header too: it marks the request as coming from the app's own screens.
import { getLocale } from './i18n.js';
import { tellOtherWindows } from './other-windows.js';

const CHANGES = new Set(['POST', 'PUT', 'DELETE']);
const UNREADABLE = { en: 'The local server returned an unreadable response.', ko: '로컬 서버의 응답을 읽을 수 없습니다.' };
const SILENT = { en: 'AWIW does not answer. It may be closed or starting again.', ko: '앱에서 답이 없어요. AWIW가 꺼졌거나 다시 켜지는 중일 수 있어요.' };
const korean = () => getLocale() === 'ko';
// The browser says "Failed to fetch" (a TypeError) when the app itself is not there.
const silent = error => error instanceof TypeError ? Object.assign(new Error(SILENT[korean() ? 'ko' : 'en'], { cause: error }), { code: 'APP_SILENT' }) : error;

export function appRequestInit(body, { method, signal, headers, cache, keepalive } = {}) {
  const verb = (method || (body === undefined ? 'GET' : 'POST')).toUpperCase(), change = CHANGES.has(verb);
  return {
    method: verb, ...(signal ? { signal } : {}), ...(cache ? { cache } : {}), ...(keepalive ? { keepalive } : {}),
    // The locale asks the server for its error messages in the language the screen is shown in.
    headers: { Accept: 'application/json', 'X-AWIW-Request': '1', 'X-AWIW-Locale': getLocale(), ...(change ? { 'Content-Type': 'application/json' } : {}), ...headers },
    ...(change ? { body: JSON.stringify(body === undefined ? {} : body) } : {}),
  };
}

// The server's own words for what went wrong, whichever shape it sent them in.
export const serverMessage = data => data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || data?.message || '';

export function appRequestError(response, data, fallback) {
  const detail = data?.error && typeof data.error === 'object' ? data.error : {};
  return Object.assign(new Error(serverMessage(data) || fallback || (korean() ? `요청 실패 (${response.status})` : `Request failed (${response.status})`)), {
    status: response.status, statusCode: response.status, code: detail.code || data?.code,
    messageCode: detail.messageCode, messageValues: detail.messageValues, details: detail.details, detail, data,
  });
}

// Reads the reply as JSON. A reply that is not JSON never becomes a raw "Unexpected token" message.
export async function readAppReply(response) {
  try { return { data: await response.json(), readable: true }; } catch { return { data: null, readable: false }; }
}

let readNotice = null;
/** `ask` shows the notice a model wants read first and answers whether it was: what was refused for want of it is then sent again. */
export const onNoticeNeeded = ask => { readNotice = ask; };

/**
 * Sends one request and returns the parsed reply, or throws an Error carrying status, code and the server's message.
 * isCurrent(reply): checked once the reply arrives; a screen that moved on gets an AbortError instead of stale data.
 * describe(reply): the message, when the screen words errors its own way.
 * extra(reply): more fields a screen reads from a failed reply.
 * (The JSDoc types are what TypeScript screens in ui/ see; keep them with the parameters.)
 * @param {string} url
 * @param {{ body?: unknown, method?: string, signal?: AbortSignal, headers?: Record<string, string>, cache?: RequestCache,
 *   keepalive?: boolean, fetcher?: (...args: any[]) => Promise<Response>, fallback?: string,
 *   isCurrent?: (reply: any) => boolean, describe?: (reply: any) => string, extra?: (reply: any) => object }} [options]
 * @returns {Promise<any>}
 */
export async function appRequest(url, { body, method, signal, headers, cache, keepalive, fetcher = (...args) => fetch(...args), fallback, isCurrent, describe, extra } = {}) {
  let response;
  try { response = await fetcher(url, appRequestInit(body, { method, signal, headers, cache, keepalive })); } catch (error) { throw silent(error); }
  // Read here, not through readAppReply: the same number of awaits as a plain fetch keeps replies in the order screens expect.
  let data = null, readable = true;
  try { data = await response.json(); } catch { readable = false; }
  if (isCurrent && !isCurrent(data)) throw new DOMException('The screen changed before the reply arrived.', 'AbortError');
  if (!response.ok) {
    const error = appRequestError(response, data, fallback);
    if (error.code === 'model_notice_required' && await readNotice?.()) return appRequest(url, { body, method, signal, headers, cache, keepalive, fetcher, fallback, isCurrent, describe, extra });
    const own = describe?.(data); if (own) error.message = own;
    throw Object.assign(error, extra?.(data) || {});
  }
  if (CHANGES.has((method || (body === undefined ? 'GET' : 'POST')).toUpperCase())) tellOtherWindows(url);
  if (!readable) throw Object.assign(new Error(UNREADABLE[korean() ? 'ko' : 'en']), { status: response.status, statusCode: response.status, code: 'UNREADABLE_REPLY' });
  return data;
}
