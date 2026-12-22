export const COMPOSER_RECENT_LIMIT = 5;

export const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
export const stamp = item => Math.max(...[item?.updatedAt, item?.savedAt, item?.createdAt].map(value => Number.isFinite(Date.parse(value)) ? Date.parse(value) : 0));
const visible = item => item && identifier(item.id) && !item.purgedAt && !item.trashed && (!item.deletedAt || Date.parse(item.restoredAt || '') > Date.parse(item.deletedAt));

// A recent list is a view of saved records, never a separate store or a source
// of work activation. Keep caller-owned records and ordering untouched.
export function composerRecentItems(items = []) {
  const seen = new Set();
  return (Array.isArray(items) ? items : []).filter(item => visible(item) && !seen.has(item.id) && (seen.add(item.id), true)).map((item, index) => ({ item, index }))
    .sort((a, b) => stamp(b.item) - stamp(a.item) || a.index - b.index).slice(0, COMPOSER_RECENT_LIMIT).map(row => row.item);
}
