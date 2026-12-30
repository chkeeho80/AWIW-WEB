import { readBounded, fail } from './civitai-client.mjs';
import { normalizeUpdate, stageUpdateMedia, updateProviderError, UPDATE_ARTICLE_AUTHORS } from './civitai-updates-library.mjs';

export function assertUpdatesActive(signal) {
  if (signal?.aborted) throw fail(499, 'The Updates operation was cancelled.');
}
// A caller can stop waiting without cancelling another reader of a shared
// cache task. Service-owned requests are cancelled separately on stop().
export function waitForUpdate(promise, signal, disposeLate) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    let cancelled = false;
    const abort = () => { cancelled = true; reject(fail(499, 'The Updates operation was cancelled.')); };
    if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(promise).then(value => {
      if (cancelled) { Promise.resolve().then(() => disposeLate?.(value)).catch(() => {}); return; }
      resolve(value);
    }, error => { if (!cancelled) reject(error); }).finally(() => signal.removeEventListener('abort', abort));
  });
}
export async function updateResponse(fetchImpl, url, options, signal) {
  assertUpdatesActive(signal);
  const response = await waitForUpdate(Promise.resolve().then(() => {
    assertUpdatesActive(signal); return fetchImpl(url, { ...options, signal });
  }), signal, response => response.body?.cancel());
  assertUpdatesActive(signal); return response;
}
export async function updateBytes(response, maximum, signal) {
  const bytes = await waitForUpdate(readBounded(response, maximum, { signal }), signal);
  assertUpdatesActive(signal); return bytes;
}
export function createUpdatesProvider({ fetchImpl, signal }) {
  async function request(route, referer = false) {
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
    let response;
    try {
      response = await updateResponse(fetchImpl, 'https://civitai.com' + route, { headers: {
        Accept: 'application/json', 'User-Agent': 'AWIW-WEB/0.3',
        ...(referer ? { Referer: 'https://civitai.com/changelog' } : {}) }, redirect: 'error' }, requestSignal);
    } catch {
      assertUpdatesActive(signal);
      throw fail(503, 'Civitai could not be reached. Saved updates remain available.');
    }
    if (!response.ok) {
      await waitForUpdate(response.body?.cancel(), requestSignal);
      throw fail(response.status === 429 ? 429 : 502, response.status === 429
        ? 'Civitai is rate limiting requests. Try again later.' : 'Civitai returned HTTP ' + response.status + '. Saved updates remain available.');
    }
    let bytes;
    try { bytes = await updateBytes(response, 8 * 1024 * 1024, requestSignal); }
    catch (error) { assertUpdatesActive(signal); if (requestSignal.aborted) throw fail(503, 'Civitai could not be reached. Saved updates remain available.'); throw error; }
    let value;
    try { value = JSON.parse(bytes.toString('utf8')); } catch { throw updateProviderError('the provider returned an unreadable response.'); }
    assertUpdatesActive(signal); return value;
  }
  async function feed(id) {
    const staged = stageUpdateMedia(); let skipped = 0;
    // One post in a form the app does not know is left out and counted; it does not hide the others. None readable is a failure.
    const readable = (rows, options) => {
      const items = []; let trouble;
      for (const raw of rows) try { items.push(normalizeUpdate(raw, id, { mediaUrl: staged.register, ...options })); } catch (error) { trouble = error; skipped++; }
      if (trouble && !items.length) throw trouble;
      return items;
    };
    if (id === 'articles') {
      const pages = await Promise.all(UPDATE_ARTICLE_AUTHORS.map(async expectedAuthor => {
        const page = await request('/api/v1/articles?' + new URLSearchParams({ limit: '30', username: expectedAuthor, sort: 'Newest' }));
        if (!Array.isArray(page?.items) || page.items.length > 30) throw updateProviderError('invalid articles page.');
        return readable(page.items, { expectedAuthor });
      }));
      const items = pages.flat();
      if (new Set(items.map(item => item.id)).size !== items.length) throw updateProviderError('duplicate article identities.');
      // Each account contributes its newest page. Provider cursors are not
      // interchangeable, and the bounded archive does not auto-page articles.
      return { items, skipped, media: [...staged.media.values()], nextCursor: null };
    }
    const items = []; let cursor = 0, nextCursor = null;
    for (let count = 0; count < 4; count++) {
      const input = { json: { limit: 30, sortDir: 'desc', ...(cursor ? { cursor } : {}) } };
      const raw = await request('/api/trpc/changelog.getInfinite?input=' + encodeURIComponent(JSON.stringify(input)), true), page = raw?.result?.data?.json;
      if (!Array.isArray(page?.items) || page.items.length > 150) throw updateProviderError('invalid changelog page.');
      const next = readable(page.items), stickies = page.items.filter(item => item?.sticky === true).length, plain = page.items.length - stickies;
      if (stickies > 120 || cursor && stickies || plain > 30) throw updateProviderError('invalid changelog page size.');
      if (new Set([...items, ...next].map(item => item.id)).size !== items.length + next.length) throw updateProviderError('duplicate changelog identities.');
      items.push(...next); nextCursor = page.nextCursor ?? null;
      if (nextCursor === null) break;
      if (!Number.isInteger(nextCursor) || nextCursor !== cursor + plain || nextCursor <= cursor || nextCursor > 1_000_000) throw updateProviderError('invalid changelog cursor.');
      cursor = nextCursor;
    }
    return { items: items.slice(0, 120), skipped, media: [...staged.media.values()], nextCursor };
  }
  async function article(id, source) {
    const staged = stageUpdateMedia(), raw = await request('/api/v1/articles/' + id);
    return { item: normalizeUpdate(raw, source, { body: true, mediaUrl: staged.register }), media: [...staged.media.values()] };
  }
  return { feed, article };
}
