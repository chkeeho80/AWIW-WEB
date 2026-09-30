export const UPDATE_NEW_WINDOW = 7 * 24 * 60 * 60 * 1000;

export function isNewUpdate(publishedAt, now = Date.now()) {
  const age = now - Date.parse(publishedAt);
  return Number.isFinite(age) && age >= 0 && age < UPDATE_NEW_WINDOW;
}

// Source/category already appears once above the title. Only keep useful topics.
const generic = new Set(['civitai', 'announcement', 'announcements', 'changelog', 'change log', 'article', 'articles', 'update', 'updates']);
const normalize = value => String(value || '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
export function updateTopics(item) {
  const seen = new Set([...generic, normalize(item.source), normalize(item.author)]);
  return [item.type, ...(item.tags || [])].filter(value => {
    const key = normalize(value);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function meaningfulUpdateLabel(value) {
  return Boolean(normalize(value)) && !generic.has(normalize(value));
}
