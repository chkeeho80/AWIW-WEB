import { getLocale } from './i18n.js';
import { FAMILY_ORDER, FAMILY_DESCRIPTIONS } from './model-families.js';
import { DOWNLOAD_GROUPS, HUB_DOWNLOAD_ROLES } from './download-categories.js';
import { renderFolderBrowserEntry } from './folder-browser.js';

const emptyRouting = () => ({ defaultPath: '', kinds: {}, categories: {} });
const defaultTransfer = () => ({ engine: 'auto', thresholdMiB: 2048, aria2Path: '', connections: 4 });
const normalizeTransfer = value => ({ ...defaultTransfer(), ...value });
const sameTransfer = (a, b) => ['engine', 'thresholdMiB', 'connections'].every(key => a[key] === b[key]) && a.aria2Path.trim() === b.aria2Path.trim();
const normalizeRouting = value => ({
  defaultPath: typeof value?.defaultPath === 'string' ? value.defaultPath : '',
  kinds: Object.fromEntries(Object.entries(value?.kinds || {}).filter(([, path]) => typeof path === 'string' && path.trim()).map(([key, path]) => [key, path.trim()])),
  categories: Object.fromEntries(Object.entries(value?.categories || {}).filter(([, path]) => typeof path === 'string' && path.trim()).map(([key, path]) => [key, path.trim()])),
  ...(value?.hub && Object.keys(value.hub).length ? { hub: Object.fromEntries(Object.entries(value.hub).filter(([, path]) => typeof path === 'string' && path.trim()).map(([key, path]) => [key, path.trim()])) } : {}),
});
const joinPath = (base, ...parts) => base ? base.replace(/[\\/]+$/, '') + (base.includes('\\') ? '\\' : '/') + parts.join(base.includes('\\') ? '\\' : '/') : '';
const sameRouting = (a, b) => a.defaultPath.trim() === b.defaultPath.trim() && ['kinds', 'categories', 'hub'].every(section => {
  const left = a[section] || {}, right = b[section] || {};
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every(key => (left[key] || '').trim() === (right[key] || '').trim());
});

export function createDownloadSettings({ escapeHtml, toast = () => {} } = {}) {
  const esc = value => escapeHtml ? escapeHtml(String(value ?? '')) : String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
  let root = null, epoch = 0, directorySequence = 0, loadSequence = 0;
  let loaded = false, loading = false, busy = false, error = '';
  let settings = {}, sources = [], draft = emptyRouting(), baseline = emptyRouting(), browser = null;
  let noticeDraft = true, noticeBaseline = true;
  let transferDraft = defaultTransfer(), transferBaseline = defaultTransfer();
  const open = new Set();
  const requests = new Set(), reads = new Map();
  const api = async (url, body) => {
    const controller = new AbortController(); requests.add(controller);
    const kind = body === undefined ? url.split('?')[0] : null;
    if (kind) { reads.get(kind)?.abort(); reads.set(kind, controller); }
    try {
      const response = await fetch(url, { signal: controller.signal, ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) }) });
      const data = await response.json();
      if (!response.ok) throw Object.assign(new Error(data.error?.message || tr('The request failed. Try again.', '요청에 실패했습니다. 다시 시도하세요.')), { committed: data.error?.committed === true });
      return data;
    } finally { requests.delete(controller); if (reads.get(kind) === controller) reads.delete(kind); }
  };
  const current = token => root && epoch === token;
  const dirty = () => !sameRouting(draft, baseline) || noticeDraft !== noticeBaseline || !sameTransfer(transferDraft, transferBaseline);
  const customCount = group => group === 'hub' ? Object.values(draft.hub || {}).filter(path => path.trim()).length : Object.entries(draft.kinds).filter(([key, path]) => path.trim() && (!group || key === group)).length + Object.entries(draft.categories).filter(([key, path]) => path.trim() && (!group || key.startsWith(group + ':'))).length;
  const countText = group => { const count = customCount(group); return tr(`${count} custom folder${count === 1 ? '' : 's'}`, `사용자 지정 폴더 ${count}개`); };
  const basePath = () => draft.defaultPath.trim() || settings.downloadFallbackPath || (!settings.downloadRouting?.defaultPath ? settings.downloadDefaultPath : '') || '';
  const defaultHint = () => settings.downloadFallbackPath || settings.downloadDefaultPath || tr('Portable data folder / downloads', '이동식 데이터 폴더 / downloads');
  function fieldValue(key) {
    if (key === 'default') return draft.defaultPath;
    if (key.startsWith('hub:')) return draft.hub?.[key.slice(4)] || '';
    const split = key.indexOf(':');
    return split < 0 ? draft.kinds[key] || '' : draft.categories[key] || '';
  }
  function inheritedPath(key) {
    if (key === 'default') return settings.downloadFallbackPath || (!settings.downloadRouting?.defaultPath ? settings.downloadDefaultPath : '') || '';
    if (key.startsWith('hub:')) return '';
    const [group, family] = key.split(':'), folder = DOWNLOAD_GROUPS.find(item => item.id === group)?.folder;
    if (!folder) return '';
    const groupPath = draft.kinds[group]?.trim() || joinPath(basePath(), folder);
    return family ? joinPath(groupPath, family) : joinPath(basePath(), folder);
  }
  const effectivePath = key => fieldValue(key).trim() || inheritedPath(key);
  const destinationText = key => effectivePath(key) || (key.startsWith('hub:') ? tr('Selected ComfyUI model folder', '선택한 ComfyUI의 모델 폴더') : defaultHint());
  function setField(key, value) {
    if (key === 'default') draft.defaultPath = value;
    else if (key.startsWith('hub:')) {
      if (value) { draft.hub ||= {}; draft.hub[key.slice(4)] = value; }
      else if (draft.hub) { delete draft.hub[key.slice(4)]; if (!Object.keys(draft.hub).length) delete draft.hub; }
    }
    else {
      const section = key.includes(':') ? draft.categories : draft.kinds;
      if (value) section[key] = value; else delete section[key];
    }
  }
  const fieldLabel = key => {
    if (key === 'default') return tr('Default Civitai destination', 'Civitai 기본 저장 폴더');
    if (key.startsWith('hub:')) { const role = HUB_DOWNLOAD_ROLES.find(role => role.id === key.slice(4)); return role ? tr(role.label, role.ko) : key; }
    const [group, family] = key.split(':'), item = DOWNLOAD_GROUPS.find(item => item.id === group);
    return family ? `${family} · ${FAMILY_DESCRIPTIONS[family]}` : group === 'other' ? tr('Other', '기타') : item?.label || key;
  };
  function pathField(key, label, { base = false } = {}) {
    const value = fieldValue(key), inherited = inheritedPath(key), id = 'download-path-' + key.replace(':', '-');
    return `<div class="download-path-field ${base ? 'download-base-field' : ''}"><label for="${id}">${esc(label)}</label><div class="download-path-controls"><input id="${id}" data-d-field="${esc(key)}" type="text" value="${esc(value)}" placeholder="${esc(key.startsWith('hub:') ? destinationText(key) : inherited || (base ? defaultHint() : tr('Inherit from the default folder', '기본 폴더에서 상속')))}" aria-describedby="${id}-help" autocomplete="off" spellcheck="false" ${busy || !loaded ? 'disabled' : ''}><button type="button" class="button" data-d-action="browse" data-value="${esc(key)}" aria-label="${esc(tr(`Browse folders for ${label}`, `${label} 폴더 찾아보기`))}" ${busy || !loaded ? 'disabled' : ''}>${tr('Browse', '찾아보기')}</button><button type="button" class="button subtle download-reset" data-d-action="reset" data-value="${esc(key)}" aria-label="${esc(tr(`Reset ${label} to inherited folder`, `${label} 상속 폴더로 재설정`))}" ${busy || !loaded || !value ? 'disabled' : ''}>${tr('Reset', '초기화')}</button></div><p id="${id}-help" class="download-path-help"><span>${tr('Destination:', '저장 위치:')}</span> <span data-d-effective="${esc(key)}">${esc(destinationText(key))}</span></p></div>`;
  }
  function groupMarkup(group) {
    const label = group.id === 'other' ? tr('Other', '기타') : group.label;
    const families = (FAMILY_ORDER[group.id] || []).filter(family => family !== 'OTHER');
    return `<details class="download-kind" data-d-disclosure="${group.id}" ${open.has(group.id) ? 'open' : ''}><summary><span>${esc(label)}</span><small data-d-count="${group.id}">${countText(group.id)}</small></summary><div class="download-kind-content">${pathField(group.id, tr(`${label} folder`, `${label} 폴더`))}${group.id === 'other' ? `<p class="muted small">${tr('Unrecognized types and families use this single Other folder.', '분류되지 않은 유형과 계열은 이 기타 폴더 하나에 저장됩니다.')}</p>` : `<p class="download-family-heading">${tr('Family folders', '계열별 폴더')}</p>${families.map(family => pathField(`${group.id}:${family}`, `${family} · ${FAMILY_DESCRIPTIONS[family]}`)).join('')}`}</div></details>`;
  }
  function hubMarkup() {
    return `<details class="download-categories download-hub-roots settings-section" data-d-disclosure="hub" ${open.has('hub') ? 'open' : ''}><summary><span>${tr('Model Hub component folders', '모델 허브 구성요소 폴더')}</span><small data-d-count="hub">${countText('hub')}</small></summary><div class="download-category-content"><p class="muted small download-routing-help">${tr('Leave blank to use the selected ComfyUI environment’s configured model folders. Explicit family or type folders above take priority for main models and LoRAs. Encoders, VAEs, Voice and other components use their own roots below.', '비워 두면 선택한 ComfyUI 환경에 설정된 모델 폴더를 사용합니다. 본체와 LoRA는 위에서 직접 지정한 계열·유형 폴더가 우선하며, 인코더·VAE·보이스 등은 아래의 구성요소별 경로를 사용합니다.')}</p><div class="download-hub-content">${HUB_DOWNLOAD_ROLES.map(role => pathField('hub:' + role.id, tr(role.label, role.ko))).join('')}</div><p class="muted small download-routing-help">${tr('Package subfolders are kept together. New custom folders are connected to the selected ComfyUI environment when downloading. A running ComfyUI may need a restart before it sees them; AWIW will not restart it automatically.', '패키지의 하위 폴더 구조는 함께 유지됩니다. 새 지정 폴더는 다운로드할 때 선택한 ComfyUI에 연결됩니다. 실행 중이면 새 경로를 읽기 위한 재시작이 필요할 수 있으며, AWIW가 자동으로 재시작하지 않습니다.')}</p></div></details>`;
  }
  const browserIcon = name => name === 'chevron-right' ? '<span class="download-folder-arrow" aria-hidden="true">›</span>' : '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 7V5h7l2 2h9v13H3z"/></svg>';
  function browserMarkup() {
    if (!browser) return '';
    const directory = browser.directory, entries = directory?.path ? directory.items || [] : directory?.roots || [];
    return `<dialog class="download-folder-dialog" data-d-browser aria-labelledby="download-folder-title"><div class="panel-title"><h2 id="download-folder-title">${tr('Choose a folder', '폴더 선택')}</h2><button type="button" class="button subtle" data-d-action="close-browser">${tr('Close', '닫기')}</button></div><p class="muted small">${esc(fieldLabel(browser.target))} · ${tr('Open a folder with ›, then use the current folder.', '›로 폴더를 연 다음 현재 폴더를 선택하세요.')}</p><form class="download-browse-form" data-d-form="browse"><label class="field"><span>${tr('Folder path', '폴더 경로')}</span><input data-d-browse-input value="${esc(browser.input)}" placeholder="${tr('Full folder path', '전체 폴더 경로')}" autocomplete="off" spellcheck="false"></label><button type="submit" class="button">${tr('Go', '이동')}</button></form><div class="toolbar"><button type="button" class="button subtle" data-d-action="browse-path" data-value="">${tr('Drives and home', '드라이브 및 홈')}</button>${directory?.parent ? `<button type="button" class="button subtle" data-d-action="browse-path" data-value="${esc(directory.parent)}">${tr('Parent folder', '상위 폴더')}</button>` : ''}</div>${sources.length ? `<label class="field download-registered"><span>${tr('Registered model folders', '등록된 모델 폴더')}</span><select data-d-source><option value="">${tr('Open a registered folder…', '등록된 폴더 열기…')}</option>${sources.map(source => `<option value="${esc(source.path)}">${esc(source.name || source.path)}${source.name ? ' · ' + esc(source.path) : ''}</option>`).join('')}</select></label>` : ''}${browser.error ? `<p class="notice warning" role="alert">${esc(browser.error)}</p>` : ''}<div class="folder-directory-list download-directory-list" aria-busy="${browser.loading}">${browser.loading ? `<p class="muted" role="status">${tr('Loading folders…', '폴더 불러오는 중…')}</p>` : entries.map(item => renderFolderBrowserEntry({ checkboxHtml: '', nameHtml: esc(item.name || item.path), browseAttributes: `data-d-action="browse-path" data-value="${esc(item.path)}"`, icon: browserIcon })).join('') || `<p class="muted">${tr('No subfolders.', '하위 폴더가 없습니다.')}</p>`}</div><div class="download-browser-footer"><p class="download-current-path">${esc(directory?.path || tr('Choose a drive or home folder.', '드라이브 또는 홈 폴더를 선택하세요.'))}</p><button type="button" class="button primary" data-d-action="use-folder" ${!directory?.path || browser.loading || browser.error ? 'disabled' : ''}>${tr('Use this folder', '이 폴더 사용')}</button></div></dialog>`;
  }
  function statusText() {
    return busy ? tr('Saving…', '저장 중…') : loaded && dirty() ? tr('Unsaved changes', '저장하지 않은 변경 사항') : '';
  }
  function noticeMarkup() {
    return `<label class="download-location-notice"><input id="download-location-notice" data-d-notice type="checkbox" aria-describedby="download-location-notice-help" ${noticeDraft ? 'checked' : ''} ${busy || !loaded ? 'disabled' : ''}><span>${tr('Show save-location notice before downloading', '다운로드 전에 저장 위치 안내 표시')}<small id="download-location-notice-help">${tr('Shows the destination and a link to change download folders.', '저장 위치와 다운로드 폴더를 변경할 수 있는 링크를 표시합니다.')}</small></span></label>`;
  }
  function transferHint() {
    if (transferDraft.engine === 'builtin') return tr('Use the built-in downloader for every file.', '모든 파일에 내장 다운로더를 사용합니다.');
    if (transferDraft.engine === 'aria2') return tr('Use aria2 with resume for every file. Downloads fail if aria2 is unavailable.', '모든 파일에 이어받기를 지원하는 aria2를 사용합니다. aria2를 찾지 못하면 다운로드가 시작되지 않습니다.');
    return tr(`Files below ${transferDraft.thresholdMiB || '…'} MiB use the built-in downloader; files at or above it use aria2 with resume. If aria2 is unavailable, the built-in downloader is used with a warning in the download job.`, `${transferDraft.thresholdMiB || '…'} MiB 미만은 내장 다운로더, 그 이상은 이어받기를 지원하는 aria2를 사용합니다. aria2를 찾지 못하면 내장 다운로더로 진행하며 다운로드 작업에 안내를 표시합니다.`);
  }
  function transferMarkup() {
    const disabled = busy || !loaded ? 'disabled' : '';
    return `<div class="download-transfer settings-section"><div class="download-transfer-fields"><label class="field" for="download-transfer-engine"><span>${tr('Engine', '엔진')}</span><select id="download-transfer-engine" data-d-transfer="engine" aria-describedby="download-transfer-help" ${disabled}>${[['auto', tr('Automatic (recommended)', '자동 (권장)')], ['builtin', tr('Built-in', '내장')], ['aria2', 'aria2']].map(([key, label]) => `<option value="${key}" ${transferDraft.engine === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label class="field download-transfer-threshold" for="download-transfer-threshold"><span>${tr('aria2 threshold (MiB)', 'aria2 전환 크기 (MiB)')}</span><input id="download-transfer-threshold" data-d-transfer="thresholdMiB" type="number" min="1" max="1048576" step="1" value="${esc(transferDraft.thresholdMiB)}" aria-describedby="download-transfer-threshold-help" ${disabled || transferDraft.engine !== 'auto' ? 'disabled' : ''}><small id="download-transfer-threshold-help">${tr('2048 MiB = 2 GiB. Applies in Automatic mode.', '2048 MiB = 2 GiB. 자동 모드에 적용됩니다.')}</small></label></div><p id="download-transfer-help" class="muted small" data-d-transfer-help>${esc(transferHint())}</p><details class="download-transfer-advanced" data-d-disclosure="transfer" ${open.has('transfer') ? 'open' : ''}><summary>${tr('aria2 options', 'aria2 옵션')}</summary><label class="field" for="download-transfer-path"><span>${tr('aria2 executable path (optional)', 'aria2 실행 파일 경로 (선택)')}</span><input id="download-transfer-path" data-d-transfer="aria2Path" type="text" value="${esc(transferDraft.aria2Path)}" placeholder="${tr('Automatic discovery of aria2c', 'aria2c 자동 검색')}" aria-describedby="download-transfer-path-help" autocomplete="off" spellcheck="false" ${disabled}><small id="download-transfer-path-help">${tr('Leave blank to discover aria2c on this computer, or enter an absolute executable path. Availability is checked when a download starts.', '비워 두면 이 컴퓨터에서 aria2c를 검색합니다. 직접 지정하려면 실행 파일의 전체 경로를 입력하세요. 사용 가능 여부는 다운로드를 시작할 때 확인합니다.')}</small></label><label class="field download-transfer-connections" for="download-transfer-connections"><span>${tr('Connections per file', '파일당 연결 수')}</span><input id="download-transfer-connections" data-d-transfer="connections" type="number" min="1" max="16" step="1" value="${esc(transferDraft.connections)}" ${disabled}><small>${tr('Used by aria2. Default: 4; maximum: 16.', 'aria2에 적용됩니다. 기본 4개, 최대 16개입니다.')}</small></label></details></div>`;
  }
  function render() {
    return `<section class="settings-workspace settings-downloads-workspace download-settings" aria-label="${tr('Downloads', '다운로드')}" aria-busy="${loading || busy}">
      <header class="studio-heading settings-studio-heading"><div><span class="studio-kicker">${tr('Settings / Downloads','설정 / 다운로드')}</span><h1>${tr('Download settings','다운로드 설정')}</h1></div><p>${tr('Set the transfer engine and where new models are saved.','다운로드 엔진과 새 모델을 저장할 위치를 설정합니다.')}</p></header>
      <div class="settings-regions settings-downloads-regions" data-d-scroll="workspace">
        <section class="settings-region settings-download-engine" aria-labelledby="download-engine-title">
          <header class="settings-region-header"><div class="settings-region-heading"><h2 id="download-engine-title">${tr('Download engine', '다운로드 엔진')}</h2><p>${tr('Transfer and resume options','파일 전송 및 이어받기 설정')}</p></div></header>
          <div class="settings-region-body" data-d-scroll="engine">${transferMarkup()}</div>
        </section>
        <section class="settings-region settings-download-folders" aria-labelledby="download-folders-title">
          <header class="settings-region-header"><div class="settings-region-heading"><h2 id="download-folders-title">${tr('Download folders', '다운로드 폴더')}</h2><p>${tr('Default destination and category overrides','기본 저장 위치 및 분류별 지정 경로')}</p></div></header>
          ${error || loading ? `<div class="download-settings-state">${error ? `<p class="notice warning" role="alert">${esc(error)}</p>` : ''}${loading ? `<p class="muted small" role="status">${tr('Loading download settings…', '다운로드 설정 불러오는 중…')}</p>` : ''}</div>` : ''}
          <div class="settings-region-body" data-d-scroll="folders">
            <section class="settings-section download-destination-section"><p class="download-intro muted small">${tr('Civitai downloads use this base folder and are organized by model type and family. Model Hub uses the selected ComfyUI model folders unless you set an override below.', 'Civitai 다운로드는 이 기본 폴더 아래에 모델 유형과 계열별로 정리됩니다. 모델 허브는 아래에서 경로를 직접 지정하지 않으면 선택한 ComfyUI의 모델 폴더를 사용합니다.')}</p>${pathField('default', fieldLabel('default'), { base: true })}<p class="download-default-hint muted small">${tr('Leave blank to use downloads inside this installation’s data folder. A custom data location is followed automatically; the current destination is shown above. You can also enter an absolute folder path.', '비워 두면 이 설치 환경의 데이터 폴더 안 downloads를 사용합니다. 데이터 저장 위치를 따로 설정했다면 그 위치를 따르며, 현재 저장 위치는 위에 표시됩니다. 전체 폴더 경로를 직접 지정할 수도 있습니다.')}</p></section>
            <details class="download-categories settings-section" data-d-disclosure="categories" ${open.has('categories') ? 'open' : ''}><summary><span>${tr('Category folders', '분류별 폴더')}</span><small data-d-count="">${countText()}</small></summary><div class="download-category-content"><p class="muted small download-routing-help">${tr('Civitai uses a family override first, then its type folder, then the default folder. Explicit main-model and LoRA overrides also apply to Model Hub. Inherited family folders keep their short code (for example, LoRA / KR2). Reset removes only that override.', 'Civitai는 계열별 지정 폴더, 유형별 폴더, 기본 폴더 순서로 적용됩니다. 본체와 LoRA에 직접 지정한 계열·유형 폴더는 모델 허브에도 적용됩니다. 상속되는 계열 폴더에는 짧은 코드가 붙습니다(예: LoRA / KR2). 초기화하면 해당 지정 경로만 해제됩니다.')}</p>${DOWNLOAD_GROUPS.map(groupMarkup).join('')}</div></details>
            ${hubMarkup()}
            <section class="settings-section download-notice-section">${noticeMarkup()}<p class="download-safety-note muted small">${tr('Saving settings does not move existing files. New download folders are created when needed. Downloads are verified before entering the model library; existing files are never overwritten.', '설정을 저장해도 기존 파일은 이동하지 않습니다. 새 다운로드 폴더는 필요할 때 생성됩니다. 다운로드는 검증 후 모델 라이브러리에 추가되며 기존 파일을 덮어쓰지 않습니다.')}</p></section>
          </div>
          <footer class="settings-form-actions download-save-row"><div class="settings-action-status settings-action-copy"><span class="settings-form-status muted small" role="status" data-d-status>${statusText()}</span><span>${tr('Saves engine and folders together.', '엔진과 폴더 설정을 함께 저장합니다.')}</span></div><div class="settings-action-buttons">${!loading && !loaded ? `<button type="button" class="button" data-d-action="reload">${tr('Retry', '다시 시도')}</button>` : ''}<button type="button" class="button primary" data-d-action="save" ${busy || !loaded || !dirty() ? 'disabled' : ''}>${busy ? tr('Saving…', '저장 중…') : tr('Save settings', '설정 저장')}</button></div></footer>
        </section>
      </div>
      ${browserMarkup()}
    </section>`;
  }
  function refresh() {
    if (!root?.isConnected) return;
    const scrollPositions = [...root.querySelectorAll('[data-d-scroll]')].map(node => [node.dataset.dScroll, node.scrollTop]);
    root.innerHTML = render(); bind();
    for (const [region, position] of scrollPositions) {
      const node = root.querySelector(`[data-d-scroll="${region}"]`); if (node) node.scrollTop = position;
    }
  }
  function updateDraftDisplay() {
    if (!root) return;
    for (const node of root.querySelectorAll('[data-d-count]')) node.textContent = countText(node.dataset.dCount || undefined);
    for (const node of root.querySelectorAll('[data-d-effective]')) node.textContent = destinationText(node.dataset.dEffective);
    for (const node of root.querySelectorAll('[data-d-field]')) node.placeholder = node.dataset.dField.startsWith('hub:') ? destinationText(node.dataset.dField) : inheritedPath(node.dataset.dField) || defaultHint();
    for (const node of root.querySelectorAll('[data-d-action="reset"]')) node.disabled = busy || !loaded || !fieldValue(node.dataset.value);
    const status = root.querySelector?.('[data-d-status]'), save = root.querySelector?.('[data-d-action="save"]');
    if (status) status.textContent = statusText();
    if (save) save.disabled = busy || !loaded || !dirty();
    const transferHelp = root.querySelector?.('[data-d-transfer-help]'); if (transferHelp) transferHelp.textContent = transferHint();
  }
  async function load() {
    const token = epoch, sequence = ++loadSequence; loading = true; loaded = false; error = ''; refresh();
    // Registered folders are optional suggestions; their read must not block settings.
    api('/api/model-sources').then(result => {
      if (!current(token) || sequence !== loadSequence) return;
      sources = (result.items || []).filter(source => typeof source.path === 'string');
      if (browser) refresh();
    }).catch(() => {});
    try {
      const result = await api('/api/settings/downloads');
      if (!current(token) || sequence !== loadSequence) return;
      settings = result; draft = normalizeRouting(settings.downloadRouting); baseline = structuredClone(draft); noticeDraft = noticeBaseline = settings.showDownloadLocationNotice !== false; loaded = true;
      transferDraft = normalizeTransfer(settings.downloadTransfer); transferBaseline = structuredClone(transferDraft);
    } catch (reason) { if (current(token) && sequence === loadSequence && reason.name !== 'AbortError') error = reason.message; }
    finally { if (current(token) && sequence === loadSequence) { loading = false; refresh(); } }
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
    reads.get('/api/directories')?.abort();
    directorySequence++; browser = null; refresh();
    if (target) root?.querySelector?.(`[data-d-field="${target}"]`)?.focus?.();
  }
  async function save() {
    if (!loaded || busy || !dirty()) return;
    const token = epoch, routing = normalizeRouting(draft); routing.defaultPath = routing.defaultPath.trim();
    const changes = {};
    if (!sameRouting(draft, baseline)) changes.downloadRouting = routing;
    if (noticeDraft !== noticeBaseline) changes.showDownloadLocationNotice = noticeDraft;
    if (!sameTransfer(transferDraft, transferBaseline)) {
      if (!Number.isSafeInteger(transferDraft.thresholdMiB) || transferDraft.thresholdMiB < 1 || transferDraft.thresholdMiB > 1048576
        || !Number.isSafeInteger(transferDraft.connections) || transferDraft.connections < 1 || transferDraft.connections > 16) {
        error = tr('Enter a whole-number threshold from 1 to 1048576 MiB and 1 to 16 connections.', '전환 크기는 1~1048576 MiB, 연결 수는 1~16의 정수로 입력하세요.'); refresh(); toast(error,{kind:'error'}); return;
      }
      changes.downloadTransfer = { ...transferDraft, aria2Path: transferDraft.aria2Path.trim() };
    }
    busy = true; error = ''; refresh();
    try {
      const result = await api('/api/settings/downloads', changes);
      if (!current(token)) return;
      settings = { ...settings, ...changes, ...result }; draft = normalizeRouting(settings.downloadRouting || routing); baseline = structuredClone(draft);
      noticeDraft = noticeBaseline = settings.showDownloadLocationNotice !== false;
      transferDraft = normalizeTransfer(settings.downloadTransfer); transferBaseline = structuredClone(transferDraft);
      toast(tr('Download settings saved.', '다운로드 설정을 저장했습니다.'),{kind:'success'});
    } catch (reason) {
      if (!current(token) || reason.name === 'AbortError') return;
      error = reason.message;
      if (reason.committed) {
        try {
          const stored = await api('/api/settings/downloads');
          if (!current(token)) return;
          settings = stored; draft = normalizeRouting(settings.downloadRouting); baseline = structuredClone(draft);
          noticeDraft = noticeBaseline = settings.showDownloadLocationNotice !== false;
          transferDraft = normalizeTransfer(settings.downloadTransfer); transferBaseline = structuredClone(transferDraft);
        } catch (readError) { if (current(token)) { loaded = false; error += ' ' + readError.message; } }
      }
      if (current(token)) toast(error,{kind:'error'});
    }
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
      if (dataset.dTransfer && dataset.dTransfer !== 'engine') { transferDraft[dataset.dTransfer] = ['thresholdMiB', 'connections'].includes(dataset.dTransfer) ? value === '' ? '' : Number(value) : value; updateDraftDisplay(); }
      if (Object.hasOwn(dataset, 'dBrowseInput') && browser) browser.input = value;
    };
    root.onchange = event => {
      if (busy || !loaded) return;
      if (Object.hasOwn(event.target.dataset, 'dNotice')) { noticeDraft = event.target.checked; updateDraftDisplay(); return; }
      if (event.target.dataset.dTransfer === 'engine') { transferDraft.engine = event.target.value; refresh(); return; }
      if (event.target.dataset.dTransfer) {
        const key = event.target.dataset.dTransfer, value = event.target.value;
        transferDraft[key] = ['thresholdMiB', 'connections'].includes(key) ? value === '' ? '' : Number(value) : value;
        updateDraftDisplay(); return;
      }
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
    unmount(); root = element; loaded = false; loading = false; busy = false; error = '';
    settings = {}; sources = []; draft = emptyRouting(); baseline = emptyRouting(); noticeDraft = noticeBaseline = true; open.clear();
    transferDraft = defaultTransfer(); transferBaseline = defaultTransfer();
    return load();
  }
  function unmount() {
    epoch++; directorySequence++; loadSequence++; browser = null;
    for (const request of requests) request.abort(); requests.clear(); reads.clear();
    if (root) { root.onclick = null; root.oninput = null; root.onchange = null; root.onsubmit = null; }
    root = null;
  }
  return { render, mount, unmount };
}
