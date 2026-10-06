import { getLocale, registerMessages, t } from './i18n.js';

registerMessages('assetFolderSort', {
  en: { label: 'Sort', accessibleLabel: 'Sort folders', name: 'Name A–Z', 'name-desc': 'Name Z–A', 'count-desc': 'Most items', count: 'Fewest items', recent: 'Recently modified', oldest: 'Oldest modified', recentHelp: 'Most recent file modification in each folder and its subfolders', oldestHelp: 'Oldest file modification in each folder and its subfolders' },
  ko: { label: '정렬', accessibleLabel: '폴더 정렬', name: '이름 오름차순', 'name-desc': '이름 내림차순', 'count-desc': '항목 많은 순', count: '항목 적은 순', recent: '최근 수정 순', oldest: '오래된 수정 순', recentHelp: '폴더와 하위 폴더에 있는 파일의 가장 최근 수정 시각', oldestHelp: '폴더와 하위 폴더에 있는 파일의 가장 오래된 수정 시각' },
});

export const ASSET_FOLDER_SORTS = Object.freeze(['name', 'name-desc', 'count-desc', 'count', 'recent', 'oldest']);
export const normalizeAssetFolderSort = value => ASSET_FOLDER_SORTS.includes(value) ? value : 'name';
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

// Sort only this sibling set; callers keep the folder hierarchy and identity intact.
export function sortAssetFolders(items = [], { sort = 'name', locale = getLocale(), name = item => item.name || item.path || '', count = item => item.count, identity = item => item.fullPath || item.path || item.id || item.sourceId || '', latestModified = item => item.latestModified, oldestModified = item => item.oldestModified } = {}) {
  const mode = normalizeAssetFolderSort(sort), collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const nameOrder = (a, b) => collator.compare(String(name(a)), String(name(b)))
    || collator.compare(String(identity(a)), String(identity(b)))
    || String(identity(a)).localeCompare(String(identity(b)), 'en', { sensitivity: 'variant' });
  const itemCount = item => { const value = Number(count(item)); return Number.isFinite(value) ? Math.max(0, value) : 0; };
  const modified = item => { const value = (mode === 'oldest' ? oldestModified : latestModified)(item); const time = value ? Date.parse(value) : NaN; return Number.isFinite(time) ? time : null; };
  const modifiedOrder = (a, b) => {
    const first = modified(a), second = modified(b);
    if (first === null || second === null) return first === second ? nameOrder(a, b) : first === null ? 1 : -1;
    return (mode === 'oldest' ? first - second : second - first) || nameOrder(a, b);
  };
  return [...items].sort((a, b) => mode === 'name-desc' ? -nameOrder(a, b)
    : mode === 'count-desc' ? itemCount(b) - itemCount(a) || nameOrder(a, b)
      : mode === 'count' ? itemCount(a) - itemCount(b) || nameOrder(a, b)
        : ['recent', 'oldest'].includes(mode) ? modifiedOrder(a, b) : nameOrder(a, b));
}

export function renderAssetFolderSort({ key, value = 'name', escapeHtml = escapeText, label = t('assetFolderSort.label'), heading = false } = {}) {
  const selected = normalizeAssetFolderSort(value), esc = escapeHtml;
  return `<label class="asset-folder-sort"${heading ? ' data-asset-folder-heading' : ''}><span>${esc(label)}</span><select data-asset-folder-sort="${esc(key)}" aria-label="${esc(t('assetFolderSort.accessibleLabel'))}"${['recent', 'oldest'].includes(selected) ? ` title="${esc(t('assetFolderSort.' + selected + 'Help'))}"` : ''}>${ASSET_FOLDER_SORTS.map(mode => `<option value="${mode}"${mode === selected ? ' selected' : ''}>${esc(t('assetFolderSort.' + mode))}</option>`).join('')}</select></label>`;
}

// Presentation preferences never enter the library's search request or asset records.
export function createAssetFolderSort({ key, storage } = {}) {
  const storageKey = `awiw.asset-folder-sort.${key}`;
  let value = 'name';
  try { if (storage === undefined) storage = globalThis.localStorage; value = normalizeAssetFolderSort(storage?.getItem(storageKey)); } catch {}
  return {
    get value() { return value; },
    set(next) {
      value = normalizeAssetFolderSort(next);
      try { storage?.setItem(storageKey, value); } catch {}
      return value;
    },
    sort(items, options = {}) { return sortAssetFolders(items, { ...options, sort: value }); },
    render(options = {}) { return renderAssetFolderSort({ ...options, key, value }); },
  };
}
