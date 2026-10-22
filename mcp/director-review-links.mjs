const reviewPath = /^#director\/film\?project=[A-Za-z0-9][A-Za-z0-9_-]{0,199}&delivery=[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const loopback = /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?\/?$/i;

// Use only the HTTP client's configured loopback origin. A media source URL,
// OAuth redirect, proxy Host or remote connector origin cannot select it.
export function directorReviewLinks(value, http) {
  const supplied = http.getLocalAppUrl?.();
  if (typeof supplied !== 'string' || !loopback.test(supplied)) return value;
  let base;
  try { base = new URL(supplied); } catch { return value; }
  if (base.port === '0') return value;
  const visit = item => {
    if (Array.isArray(item)) return item.map(visit);
    if (!item || typeof item !== 'object') return item;
    return Object.fromEntries(Object.entries(item).map(([key, field]) => [key,
      key === 'reviewUrl' && typeof field === 'string' && reviewPath.test(field)
        ? new URL('/' + field, base).href : visit(field)]));
  };
  return visit(value);
}
