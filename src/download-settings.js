import { getLocale } from './i18n.js';
import { FAMILY_ORDER, FAMILY_DESCRIPTIONS } from './model-families.js';
import { DOWNLOAD_GROUPS } from './download-categories.js';
import { renderFolderBrowserEntry } from './folder-browser.js';

const emptyRouting = () => ({ defaultPath: '', kinds: {}, categories: {} });
const normalizeRouting = value => ({
  defaultPath: typeof value?.defaultPath === 'string' ? value.defaultPath : '',
  kinds: Object.fromEntries(Object.entries(value?.kinds || {}).filter(([, path]) => typeof path === 'string' && path.trim()).map(([key, path]) => [key, path.trim()])),
  categories: Object.fromEntries(Object.entries(value?.categories || {}).filter(([, path]) => typeof path === 'string' && path.trim()).map(([key, path]) => [key, path.trim()])),
});
const joinPath = (base, ...parts) => base ? base.replace(/[\\/]+$/, '') + (base.includes('\\') ? '\\' : '/') + parts.join(base.includes('\\') ? '\\' : '/') : '';
const sameRouting = (a, b) => a.defaultPath.trim() === b.defaultPath.trim() && ['kinds', 'categories'].every(section => {
  const keys = new Set([...Object.keys(a[section]), ...Object.keys(b[section])]);
  return [...keys].every(key => (a[section][key] || '').trim() === (b[section][key] || '').trim());
});

export function createDownloadSettings({ escapeHtml, toast = () => {} } = {}) {
  const esc = value => escapeHtml ? escapeHtml(String(value ?? '')) : String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
  let root = null, epoch = 0, directorySequence = 0;
  let loaded = false, loading = false, busy = false, error = '', saved = false;
  let settings = {}, sources = [], draft = emptyRouting(), baseline = emptyRouting(), browser = null;
  let noticeDraft = true, noticeBaseline = true;
  const open = new Set();
  const api = async (url, body) => {
    const response = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || tr('The request failed. Try again.', '요청에 실패했습니다. 다시 시도하세요.'));
    return data;
  };
  const current = token => root && epoch === token;
  const dirty = () => !sameRouting(draft, baseline) || noticeDraft !== noticeBaseline;
  const customCount = group => Object.entries(draft.kinds).filter(([key, path]) => path.trim() && (!group || key === group)).length + Object.entries(draft.categories).filter(([key, path]) => path.trim() && (!group || key.startsWith(group + ':'))).length;
  const countText = group => { const count = customCount(group); return tr(`${count} custom folder${count === 1 ? '' : 's'}`, `사용자 지정 폴더 ${count}개`); };
  const basePath = () => draft.defaultPath.trim() || settings.downloadFallbackPath || (!settings.downloadRouting?.defaultPath ? settings.downloadDefaultPath : '') || '';
  const defaultHint = () => settings.downloadFallbackPath || settings.downloadDefaultPath || tr('Portable data folder / downloads', '이동식 데이터 폴더 / downloads');
  function fieldValue(key) {
    if (key === 'default') return draft.defaultPath;
    const split = key.indexOf(':');
    return split < 0 ? draft.kinds[key] || '' : draft.categories[key] || '';
  }
  function inheritedPath(key) {
    if (key === 'default') return settings.downloadFallbackPath || (!settings.downloadRouting?.defaultPath ? settings.downloadDefaultPath : '') || '';
    const [group, family] = key.split(':'), folder = DOWNLOAD_GROUPS.find(item => item.id === group)?.folder;
    if (!folder) return '';
    const groupPath = draft.kinds[group]?.trim() || joinPath(basePath(), folder);
    return family ? joinPath(groupPath, family) : joinPath(basePath(), folder);
  }
  const effectivePath = key => fieldValue(key).trim() || inheritedPath(key);
  function setField(key, value) {
    if (key === 'default') draft.defaultPath = value;
    else {
      const section = key.includes(':') ? draft.categories : draft.kinds;
      if (value) section[key] = value; else delete section[key];
    }
    saved = false;
  }
  const fieldLabel = key => {
    if (key === 'default') return tr('Default destination', '기본 저장 폴더');
    const [group, family] = key.split(':'), item = DOWNLOAD_GROUPS.find(item => item.id === group);
    return family ? `${family} · ${FAMILY_DESCRIPTIONS[family]}` : group === 'other' ? tr('Other', '기타') : item?.label || key;
  };
  function pathField(key, label, { base = false } = {}) {
    const value = fieldValue(key), inherited = inheritedPath(key), id = 'download-path-' + key.replace(':', '-');
    return `<div class="download-path-field ${base ? 'download-base-field' : ''}"><label for="${id}">${esc(label)}</label><div class="download-path-controls"><input id="${id}" data-d-field="${esc(key)}" type="text" value="${esc(value)}" placeholder="${esc(inherited || (base ? defaultHint() : tr('Inherit from the default folder', '기본 폴더에서 상속')))}" aria-describedby="${id}-help" autocomplete="off" spellcheck="false" ${busy || !loaded ? 'disabled' : ''}><button type="button" class="button" data-d-action="browse" data-value="${esc(key)}" aria-label="${esc(tr(`Browse folders for ${label}`, `${label} 폴더 찾아보기`))}" ${busy || !loaded ? 'disabled' : ''}>${tr('Browse', '찾아보기')}</button><button type="button" class="button subtle download-reset" data-d-action="reset" data-value="${esc(key)}" aria-label="${esc(tr(`Reset ${label} to inherited folder`, `${label} 상속 폴더로 재설정`))}" ${busy || !loaded || !value ? 'disabled' : ''}>${tr('Reset', '초기화')}</button></div><p id="${id}-help" class="download-path-help"><span>${tr('Destination:', '저장 위치:')}</span> <span data-d-effective="${esc(key)}">${esc(effectivePath(key) || defaultHint())}</span></p></div>`;
  }
  function groupMarkup(group) {
    const label = group.id === 'other' ? tr('Other', '기타') : group.label;
    const families = (FAMILY_ORDER[group.id] || []).filter(family => family !== 'OTHER');
    return `<details class="download-kind" data-d-disclosure="${group.id}" ${open.has(group.id) ? 'open' : ''}><summary><span>${esc(label)}</span><small data-d-count="${group.id}">${countText(group.id)}</small></summary><div class="download-kind-content">${pathField(group.id, tr(`${label} folder`, `${label} 폴더`))}${group.id === 'other' ? `<p class="muted small">${tr('Unrecognized types and families use this single Other folder.', '분류되지 않은 유형과 계열은 이 기타 폴더 하나에 저장됩니다.')}</p>` : `<p class="download-family-heading">${tr('Family folders', '계열별 폴더')}</p>${families.map(family => pathField(`${group.id}:${family}`, `${family} · ${FAMILY_DESCRIPTIONS[family]}`)).join('')}`}</div></details>`;
  }
  const browserIcon = name => name === 'chevron-right' ? '<span class="download-folder-arrow" aria-hidden="true">›</span>' : '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 7V5h7l2 2h9v13H3z"/></svg>';
  function browserMarkup() {
    if (!browser) return '';
    const directory = browser.directory, entries = directory?.path ? directory.items || [] : directory?.roots || [];
    return `<dialog class="download-folder-dialog" data-d-browser aria-labelledby="download-folder-title"><div class="panel-title"><h2 id="download-folder-title">${tr('Choose a folder', '폴더 선택')}</h2><button type="button" class="button subtle" data-d-action="close-browser">${tr('Close', '닫기')}</button></div><p class="muted small">${esc(fieldLabel(browser.target))} · ${tr('Open a folder with ›, then use the current folder.', '›로 폴더를 연 다음 현재 폴더를 선택하세요.')}</p><form class="download-browse-form" data-d-form="browse"><label class="field"><span>${tr('Folder path', '폴더 경로')}</span><input data-d-browse-input value="${esc(browser.input)}" placeholder="${tr('Full folder path', '전체 폴더 경로')}" autocomplete="off" spellcheck="false"></label><button type="submit" class="button">${tr('Go', '이동')}</button></form><div class="toolbar"><button type="button" class="button subtle" data-d-action="browse-path" data-value="">${tr('Drives and home', '드라이브 및 홈')}</button>${directory?.parent ? `<button type="button" class="button subtle" data-d-action="browse-path" data-value="${esc(directory.parent)}">${tr('Parent folder', '상위 폴더')}</button>` : ''}</div>${sources.length ? `<label class="field download-registered"><span>${tr('Registered model folders', '등록된 모델 폴더')}</span><select data-d-source><option value="">${tr('Open a registered folder…', '등록된 폴더 열기…')}</option>${sources.map(source => `<option value="${esc(source.path)}">${esc(source.name || source.path)}${source.name ? ' · ' + esc(source.path) : ''}</option>`).join('')}</select></label>` : ''}${browser.error ? `<p class="notice warning" role="alert">${esc(browser.error)}</p>` : ''}<div class="folder-directory-list download-directory-list" aria-busy="${browser.loading}">${browser.loading ? `<p class="muted" role="status">${tr('Loading folders…', '폴더 불러오는 중…')}</p>` : entries.map(item => renderFolderBrowserEntry({ checkboxHtml: '', nameHtml: esc(item.name || item.path), browseAttributes: `data-d-action="browse-path" data-value="${esc(item.path)}"`, icon: browserIcon })).join('') || `<p class="muted">${tr('No subfolders.', '하위 폴더가 없습니다.')}</p>`}</div><div class="download-browser-footer"><p class="download-current-path">${esc(directory?.path || tr('Choose a drive or home folder.', '드라이브 또는 홈 폴더를 선택하세요.'))}</p><button type="button" class="button primary" data-d-action="use-folder" ${!directory?.path || browser.loading || browser.error ? 'disabled' : ''}>${tr('Use this folder', '이 폴더 사용')}</button></div></dialog>`;
  }
  function statusText() {
    return busy ? tr('Saving…', '저장 중…') : saved ? tr('Download settings saved.', '다운로드 설정을 저장했습니다.') : loaded && dirty() ? tr('Unsaved changes', '저장하지 않은 변경 사항') : '';
  }
  function noticeMarkup() {
    return `<label class="settings-row download-location-notice"><span>${tr('Show save-location notice before downloading', '다운로드 전에 저장 위치 안내 표시')}<small id="download-location-notice-help">${tr('Shows the destination and a link to change download folders.', '저장 위치와 다운로드 폴더를 변경할 수 있는 링크를 표시합니다.')}</small></span><input id="download-location-notice" data-d-notice type="checkbox" aria-describedby="download-location-notice-help" ${noticeDraft ? 'checked' : ''} ${busy || !loaded ? 'disabled' : ''}></label>`;
  }
  function render() {
    return `<section class="panel settings-panel download-settings" aria-busy="${loading || busy}"><h2>${tr('Downloads', '다운로드')}</h2><p class="muted">${tr('Choose a base folder. Downloads are organized by model type and family automatically.', '기본 폴더를 선택하세요. 다운로드는 모델 유형과 계열에 따라 자동으로 정리됩니다.')}</p>${error ? `<p class="notice warning" role="alert">${esc(error)}</p>` : ''}${loading ? `<p class="muted" role="status">${tr('Loading download settings…', '다운로드 설정 불러오는 중…')}</p>` : ''}${pathField('default', fieldLabel('default'), { base: true })}<p class="download-default-hint muted small">${tr('Leave blank to use the portable data folder. You can enter any absolute path, including a new folder.', '비워 두면 이동식 데이터 폴더를 사용합니다. 새 폴더를 포함한 전체 경로를 직접 입력할 수 있습니다.')}</p><details class="download-categories" data-d-disclosure="categories" ${open.has('categories') ? 'open' : ''}><summary><span>${tr('Category folders', '분류별 폴더')}</span><small data-d-count="">${countText()}</small></summary><div class="download-category-content"><p class="muted small download-routing-help">${tr('A family override is used first, then its type folder, then the default folder. Inherited family folders keep their short code (for example, LoRA / KR2). Reset removes only that override.', '계열별 지정 폴더, 유형별 폴더, 기본 폴더 순서로 적용됩니다. 상속되는 계열 폴더에는 짧은 코드가 붙습니다(예: LoRA / KR2). 초기화하면 해당 지정 경로만 해제됩니다.')}</p>${DOWNLOAD_GROUPS.map(groupMarkup).join('')}</div></details>${noticeMarkup()}<div class="download-save-row"><button type="button" class="button primary" data-d-action="save" ${busy || !loaded || !dirty() ? 'disabled' : ''}>${busy ? tr('Saving…', '저장 중…') : tr('Save settings', '설정 저장')}</button><span class="muted small" role="status" data-d-status>${statusText()}</span>${!loading && !loaded ? `<button type="button" class="button" data-d-action="reload">${tr('Retry', '다시 시도')}</button>` : ''}</div><p class="download-safety-note muted small">${tr('Saving settings does not move existing files. New download folders are created when needed. Downloads are verified before entering the model library; existing files are never overwritten.', '설정을 저장해도 기존 파일은 이동하지 않습니다. 새 다운로드 폴더는 필요할 때 생성됩니다. 다운로드는 검증 후 모델 라이브러리에 추가되며 기존 파일을 덮어쓰지 않습니다.')}</p>${browserMarkup()}</section>`;
  }
  function refresh() {
    if (!root?.isConnected) return;
    root.innerHTML = render(); bind();
  }
  function updateDraftDisplay() {
    if (!root) return;
    for (const node of root.querySelectorAll('[data-d-count]')) node.textContent = countText(node.dataset.dCount || undefined);
    for (const node of root.querySelectorAll('[data-d-effective]')) node.textContent = effectivePath(node.dataset.dEffective) || defaultHint();
    for (const node of root.querySelectorAll('[data-d-field]')) node.placeholder = inheritedPath(node.dataset.dField) || defaultHint();
    for (const node of root.querySelectorAll('[data-d-action="reset"]')) node.disabled = busy || !loaded || !fieldValue(node.dataset.value);
    const status = root.querySelector?.('[data-d-status]'), save = root.querySelector?.('[data-d-action="save"]');
    if (status) status.textContent = statusText();
    if (save) save.disabled = busy || !loaded || !dirty();
  }
  async function load() {
    const token = epoch; loading = true; error = ''; refresh();
    const results = await Promise.allSettled([api('/api/civitai/settings'), api('/api/model-sources')]);
    if (!current(token)) return;
    loading = false;
    if (results[0].status === 'rejected') error = results[0].reason.message;
    else { settings = results[0].value; draft = normalizeRouting(settings.downloadRouting); baseline = structuredClone(draft); noticeDraft = noticeBaseline = settings.showDownloadLocationNotice !== false; loaded = true; }
    if (results[1].status === 'fulfilled') sources = (results[1].value.items || []).filter(source => typeof source.path === 'string');
    refresh();
  }
  async function browse(path) {
    if (!browser) return;
    const token = epoch, sequence = ++directorySequence, target = browser;
    browser.input = path; browser.loading = true; browser.error = ''; refresh();
    try {
      const directory = await api('/api/directories?path=' + encodeURIComponent(path));
      if (!current(token) || sequence !== directorySequence || browser !== target) return;
      browser.directory = directory; browser.input = directory.path || ''; browser.loading = false;
    } catch (reason) {
      if (!current(token) || sequence !== directorySequence || browser !== target) return;
      browser.error = reason.message; browser.loading = false; browser.directory = null;
    }
    refresh();
  }
  function closeBrowser() {
    const target = browser?.target;
    directorySequence++; browser = null; refresh();
    if (target) root?.querySelector?.(`[data-d-field="${target}"]`)?.focus?.();
  }
  async function save() {
    if (!loaded || busy || !dirty()) return;
    const token = epoch, routing = normalizeRouting(draft); routing.defaultPath = routing.defaultPath.trim();
    const changes = {};
    if (!sameRouting(draft, baseline)) changes.downloadRouting = routing;
    if (noticeDraft !== noticeBaseline) changes.showDownloadLocationNotice = noticeDraft;
    busy = true; error = ''; saved = false; refresh();
    try {
      const result = await api('/api/civitai/settings', changes);
      if (!current(token)) return;
      settings = { ...settings, ...changes, ...result }; draft = normalizeRouting(settings.downloadRouting || routing); baseline = structuredClone(draft);
      noticeDraft = noticeBaseline = settings.showDownloadLocationNotice !== false;
      saved = true; toast(tr('Download settings saved.', '다운로드 설정을 저장했습니다.'));
    } catch (reason) { if (current(token)) error = reason.message; }
    finally { if (current(token)) { busy = false; refresh(); } }
  }
  function bind() {
    root.onclick = event => {
      const button = event.target.closest('[data-d-action]'); if (!button || button.disabled) return;
      const { dAction: action, value } = button.dataset;
      if (action === 'close-browser') { closeBrowser(); return; }
      if (busy) return;
      if (action === 'save') return save();
      if (action === 'reload' && !loading) return load();
      if (!loaded) return;
      if (action === 'reset') { setField(value, ''); refresh(); }
      if (action === 'browse') { browser = { target: value, input: '', directory: null, loading: false, error: '' }; return browse(effectivePath(value)); }
      if (action === 'browse-path') return browse(value);
      if (action === 'use-folder' && browser?.directory?.path && !browser.loading && !browser.error) { setField(browser.target, browser.directory.path); closeBrowser(); }
    };
    root.oninput = event => {
      if (busy || !loaded) return;
      const { dataset, value } = event.target;
      if (dataset.dField) { setField(dataset.dField, value); updateDraftDisplay(); }
      if (Object.hasOwn(dataset, 'dBrowseInput') && browser) browser.input = value;
    };
    root.onchange = event => {
      if (busy || !loaded) return;
      if (Object.hasOwn(event.target.dataset, 'dNotice')) { noticeDraft = event.target.checked; saved = false; updateDraftDisplay(); return; }
      if (Object.hasOwn(event.target.dataset, 'dSource') && event.target.value) return browse(event.target.value);
      if (event.target.dataset.dField) { setField(event.target.dataset.dField, event.target.value); updateDraftDisplay(); }
    };
    root.onsubmit = event => {
      if (event.target.dataset.dForm !== 'browse') return;
      event.preventDefault(); if (browser && !busy) return browse(browser.input.trim());
    };
    for (const detail of root.querySelectorAll('[data-d-disclosure]')) detail.ontoggle = () => {
      if (detail.open) open.add(detail.dataset.dDisclosure); else open.delete(detail.dataset.dDisclosure);
    };
    const dialog = root.querySelector?.('[data-d-browser]');
    if (dialog) { dialog.oncancel = event => { event.preventDefault(); closeBrowser(); }; if (!dialog.open) dialog.showModal?.(); }
  }
  function mount(element) {
    unmount(); root = element; loaded = false; loading = false; busy = false; error = ''; saved = false;
    settings = {}; sources = []; draft = emptyRouting(); baseline = emptyRouting(); noticeDraft = noticeBaseline = true; open.clear();
    return load();
  }
  function unmount() {
    epoch++; directorySequence++; browser = null;
    if (root) { root.onclick = null; root.oninput = null; root.onchange = null; root.onsubmit = null; }
    root = null;
  }
  return { render, mount, unmount };
}
