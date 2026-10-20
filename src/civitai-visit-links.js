export const CIVITAI_VISIT_DOMAINS = Object.freeze(['civitai.com', 'civitai.red']);
export const normalizeCivitaiVisitDomain = value => CIVITAI_VISIT_DOMAINS.includes(value) ? value : 'civitai.com';

// A visit preference changes human-facing pages, never the provider's API,
// upload, download or media endpoints. Keep the path, query and fragment intact.
const pagePath = /^\/(?:$|(?:models|images|posts|articles|user|collections|changelog)(?:\/|$))/;
export function civitaiVisitUrl(value, domain) {
  if (typeof value !== 'string' || !/^https:\/\/civitai\.(?:com|red)(?:\/|$)/.test(value)) return value;
  let url;
  try { url = new URL(value); } catch { return value; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port
    || !CIVITAI_VISIT_DOMAINS.includes(url.hostname) || !pagePath.test(url.pathname)) return value;
  // Replace the exact origin only: URL serialization must not rewrite the rest
  // of a signed or already-escaped page reference.
  return 'https://' + normalizeCivitaiVisitDomain(domain) + value.slice(url.origin.length);
}

const urlFields = new Set(['url', 'pageUrl', 'sourceUrl', 'externalUrl', 'href', 'postUrl', 'modelUrl', 'articleUrl', 'imageUrl']);
const authoredFields = new Set(['settings', 'generation', 'metadata', 'rawMeta', 'rawMetadata', 'prompt', 'negativePrompt', 'text', 'content', 'body', 'description', 'arguments', 'input']);
export function mapCivitaiVisitLinks(value, domain) {
  if (Array.isArray(value)) return value.map(item => mapCivitaiVisitLinks(item, domain));
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key,
    urlFields.has(key) && typeof child === 'string' ? civitaiVisitUrl(child, domain)
      : authoredFields.has(key) ? child : mapCivitaiVisitLinks(child, domain)]));
}

// All workspaces render their own anchors. Apply one visit policy to existing
// links and newly rendered links, so copy/open-in-new-tab work like normal links.
export function mountCivitaiVisitLinks({ root = document, fetchImpl = fetch, signal } = {}) {
  const doc = root.nodeType === 9 ? root : root.ownerDocument, win = doc.defaultView;
  let domain = 'civitai.com', request, generation = 0, closed = false;
  const apply = node => {
    if (!node?.querySelectorAll) return;
    const anchors = [...(node.matches?.('a[href]') ? [node] : []), ...node.querySelectorAll('a[href]')];
    for (const anchor of anchors) {
      const before = anchor.getAttribute('href'), after = civitaiVisitUrl(before, domain);
      if (after !== before) anchor.setAttribute('href', after);
    }
  };
  function accept(settings) {
    if (closed || !CIVITAI_VISIT_DOMAINS.includes(settings?.preferredDomain)) return;
    generation++; request?.abort(); domain = settings.preferredDomain; apply(root);
  }
  async function refresh() {
    if (closed) return;
    const current = ++generation; request?.abort(); request = new AbortController();
    try {
      const response = await fetchImpl('/api/civitai/settings', { headers: { Accept: 'application/json' }, cache: 'no-store', signal: request.signal });
      if (!response.ok) return;
      const value = await response.json();
      if (!closed && current === generation) accept(value);
    } catch { /* Retain the last known visit preference while offline. */ }
  }
  const observer = new win.MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') apply(record.target);
      else for (const node of record.addedNodes) apply(node);
    }
  });
  observer.observe(root.nodeType === 9 ? root.documentElement : root, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
  const changed = event => accept(event.detail), visible = () => { if (doc.visibilityState !== 'hidden') void refresh(); };
  doc.addEventListener('awiw:civitai-settings-changed', changed);
  doc.addEventListener('visibilitychange', visible);
  win.addEventListener('focus', visible); win.addEventListener('pageshow', visible);
  const close = () => { closed = true; generation++; request?.abort(); observer.disconnect();
    doc.removeEventListener('awiw:civitai-settings-changed', changed); doc.removeEventListener('visibilitychange', visible);
    win.removeEventListener('focus', visible); win.removeEventListener('pageshow', visible); signal?.removeEventListener('abort', close); };
  signal?.addEventListener('abort', close, { once: true });
  if (signal?.aborted) close(); else { apply(root); void refresh(); }
  return { refresh, accept, close, get domain() { return domain; } };
}
