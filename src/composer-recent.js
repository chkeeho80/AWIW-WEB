import { renderIcon } from './icons.js';
import { getLocale } from './i18n.js';
import { workEscape, workText } from './composer-workbar.js';
import { composerStartText } from './composer-start.js';

const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const stamp = item => Math.max(...[item?.updatedAt, item?.savedAt, item?.createdAt].map(value => Number.isFinite(Date.parse(value)) ? Date.parse(value) : 0));
const visible = item => item && identifier(item.id) && !item.purgedAt && !item.trashed && (!item.deletedAt || Date.parse(item.restoredAt || '') > Date.parse(item.deletedAt));

// A recent list is a view of saved records, never a separate store or a source
// of work activation. Keep caller-owned records and ordering untouched.
export function composerRecentItems(items = []) {
  const seen = new Set();
  return (Array.isArray(items) ? items : []).filter(item => visible(item) && !seen.has(item.id) && (seen.add(item.id), true)).map((item, index) => ({ item, index }))
    .sort((a, b) => stamp(b.item) - stamp(a.item) || a.index - b.index).slice(0, 10).map(row => row.item);
}

export function composerRecentThumbnail(item) {
  if (identifier(item?.thumbnailAssetId)) return '/api/gallery/images/' + encodeURIComponent(item.thumbnailAssetId) + '/thumbnail';
  // Work documents cannot supply remote URLs, arbitrary API routes, data URLs
  // or filesystem paths to a landing-page image element.
  return typeof item?.thumbnailUrl === 'string' && /^\/api\/gallery\/images\/[A-Za-z0-9_-]{1,200}\/thumbnail$/.test(item.thumbnailUrl) ? item.thumbnailUrl : '';
}

export function renderComposerRecentWorks({ items = [], attributesFor = item => `data-work-action="choose" data-work-id="${workEscape(item.id)}"`, kind = '', icon = 'file-text', disabled = false } = {}) {
  const rows = composerRecentItems(items);
  if (!rows.length) return '';
  return `<section class="composer-recent" data-composer-recent="${workEscape(kind)}" aria-label="${workEscape(composerStartText('recent'))}"><h3>${workEscape(composerStartText('recent'))}</h3><div class="composer-recent-grid">${rows.map(item => {
    const title = String(item.title || item.name || workText('untitled')), thumbnail = composerRecentThumbnail(item), time = stamp(item), date = time ? new Date(time).toLocaleDateString(getLocale()) : '', off = typeof disabled === 'function' ? disabled(item) : disabled;
    return `<button type="button" class="composer-recent-card" ${attributesFor(item) || ''} aria-label="${workEscape(title)}"${off ? ' disabled' : ''}><span class="composer-recent-thumbnail"><span class="composer-recent-placeholder" aria-hidden="true">${renderIcon(icon, { size: 26 })}</span>${thumbnail ? `<img data-composer-recent-image src="${workEscape(thumbnail)}" alt="" loading="lazy" decoding="async">` : ''}</span><span class="composer-recent-copy"><strong title="${workEscape(title)}">${workEscape(title)}</strong>${date ? `<time datetime="${new Date(time).toISOString()}">${workEscape(date)}</time>` : ''}</span></button>`;
  }).join('')}</div></section>`;
}

export function bindComposerRecentImages(root, { signal } = {}) {
  const fallback = event => {
    if (event.target?.matches?.('[data-composer-recent-image]') && root.contains(event.target)) event.target.hidden = true;
  };
  root.addEventListener('error', fallback, { capture: true, ...(signal ? { signal } : {}) });
  return () => root.removeEventListener('error', fallback, true);
}
export const bindComposerRecentThumbnails = bindComposerRecentImages;
