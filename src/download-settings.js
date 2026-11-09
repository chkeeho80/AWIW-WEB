import { getLocale } from './i18n.js';
import { FAMILY_ORDER, FAMILY_DESCRIPTIONS } from './model-families.js';
import { DOWNLOAD_GROUPS, HUB_DOWNLOAD_ROLES } from './download-categories.js';
import { renderFolderBrowserEntry } from './folder-browser.js';
import { iconPath } from './icons.js';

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
  let preview = { source: 'civitai', group: 'loras', family: 'IL', role: 'loras' };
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
  const changedFields = () => {
    const changes = [];
    for (const key of ['default', ...DOWNLOAD_GROUPS.map(group => group.id), ...Object.entries(FAMILY_ORDER).flatMap(([group, families]) => families.filter(family => family !== 'OTHER').map(family => `${group}:${family}`)), ...HUB_DOWNLOAD_ROLES.map(role => 'hub:' + role.id)]) {
      const saved = key === 'default' ? baseline.defaultPath : key.startsWith('hub:') ? baseline.hub?.[key.slice(4)] || '' : key.includes(':') ? baseline.categories[key] || '' : baseline.kinds[key] || '';
      if (fieldValue(key).trim() !== saved.trim()) changes.push(fieldLabel(key));
    }
    for (const [key, en, ko] of [['engine','Engine','엔진'],['thresholdMiB','Threshold','전환 크기'],['connections','Connections','연결 수'],['aria2Path','aria2 path','aria2 경로']]) if (String(transferDraft[key]).trim() !== String(transferBaseline[key]).trim()) changes.push(tr(en, ko));
    if (noticeDraft !== noticeBaseline) changes.push(tr('Save-location notice', '저장 위치 안내'));
    return changes;
  };
  const customCount = group => group === 'hub' ? Object.values(draft.hub || {}).filter(path => path.trim()).length : Object.entries(draft.kinds).filter(([key, path]) => path.trim() && (!group || key === group)).length + Object.entries(draft.categories).filter(([key, path]) => path.trim() && (!group || key.startsWith(group + ':'))).length;
  const countText = group => { const count = customCount(group); return tr(`${count} custom folder${count === 1 ? '' : 's'}`, `사용자 지정 폴더 ${count}개`); };
  const defaultRoot = () => settings.downloadModelDefaults ? settings.downloadModelDefaults.root || '' : (!settings.downloadRouting?.defaultPath ? settings.downloadDefaultPath : '') || settings.downloadFallbackPath || '';
  const basePath = () => draft.defaultPath.trim() || defaultRoot();
  const defaultHint = () => defaultRoot() || (settings.downloadModelDefaults?.available===false ? tr('Check the model folder in Launcher','런처에서 모델 폴더를 확인하세요') : tr('Built-in ComfyUI model folder', '내장 ComfyUI 모델 폴더'));
  function fieldValue(key) {
    if (key === 'default') return draft.defaultPath;
    if (key.startsWith('hub:')) return draft.hub?.[key.slice(4)] || '';
    const split = key.indexOf(':');
    return split < 0 ? draft.kinds[key] || '' : draft.categories[key] || '';
  }
  function inheritedPath(key) {
    if (key === 'default') return defaultRoot();
    if (key.startsWith('hub:')) return '';
    const [group, family] = key.split(':'), folder = DOWNLOAD_GROUPS.find(item => item.id === group)?.folder;
    if (!folder) return '';
    const inheritedGroup = !draft.defaultPath.trim() && settings.downloadModelDefaults?.groups?.[group] || joinPath(basePath(), folder);
    const groupPath = draft.kinds[group]?.trim() || inheritedGroup;
    return family ? joinPath(groupPath, family) : inheritedGroup;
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
    return `<div class="download-path-field ${base ? 'download-base-field' : ''}${key.includes(':') && !key.startsWith('hub:') ? ' download-family-row' : ''}${value ? ' is-custom' : ' is-inherited'}" data-d-path-row="${esc(key)}"><label for="${id}">${esc(label)}</label><div class="download-path-controls"><input id="${id}" data-d-field="${esc(key)}" type="text" value="${esc(value)}" placeholder="${esc(key.startsWith('hub:') ? destinationText(key) : inherited || (base ? defaultHint() : tr('Inherit from the default folder', '기본 폴더에서 상속')))}" aria-describedby="${id}-help" autocomplete="off" spellcheck="false" ${busy || !loaded ? 'disabled' : ''}></div><div class="download-path-actions"><span class="download-inheritance" data-d-inheritance="${esc(key)}">${value ? tr('Custom','지정') : key.startsWith('hub:') ? tr('ComfyUI default','ComfyUI 따름') : tr('Inherited','상속')}</span><button type="button" class="button subtle download-path-browse" data-d-action="browse" data-value="${esc(key)}" title="${esc(tr(`Browse folders for ${label}`, `${label} 폴더 찾아보기`))}" aria-label="${esc(tr(`Browse folders for ${label}`, `${label} 폴더 찾아보기`))}" ${busy || !loaded ? 'disabled' : ''}><img class="icon" src="${iconPath('folder')}" alt=""></button><button type="button" class="button subtle download-reset" data-d-action="reset" data-value="${esc(key)}" title="${esc(tr(`Reset ${label} to inherited folder`, `${label} 상속 폴더로 재설정`))}" aria-label="${esc(tr(`Reset ${label} to inherited folder`, `${label} 상속 폴더로 재설정`))}" ${busy || !loaded || !value ? 'disabled' : ''}><img class="icon" src="${iconPath('rotate-ccw')}" alt=""></button></div><p id="${id}-help" class="download-path-help"><span>${tr('Destination:', '저장 위치:')}</span> <span data-d-effective="${esc(key)}">${esc(destinationText(key))}</span></p></div>`;
  }
  function familyMarkup(group) {
    return (FAMILY_ORDER[group] || []).filter(family => family !== 'OTHER')
      .map(family => pathField(`${group}:${family}`, `${family} · ${FAMILY_DESCRIPTIONS[family]}`)).join('');
  }
  function groupMarkup(group) {
    const label = group.id === 'other' ? tr('Other', '기타') : group.label;
    return `<section class="download-routing-group">${pathField(group.id, label)}${group.id === 'other' ? '' : `<details class="download-kind" data-d-disclosure="${group.id}" ${open.has(group.id) ? 'open' : ''}><summary><span>${tr('Family folders','계열별 폴더')} · ${esc(label)}</span><small data-d-count="${group.id}">${countText(group.id)}</small></summary><div class="download-kind-content">${open.has(group.id) ? familyMarkup(group.id) : ''}</div></details>`}</section>`;
  }
  function hubMarkup() {
    return `<section class="download-hub-roots"><div class="download-card-title"><h3>${tr('Model Hub component folders', '모델 허브 구성요소 폴더')}</h3><span>${tr('Blank uses the selected ComfyUI model folder','비워 두면 선택한 ComfyUI 모델 폴더')}</span></div><div class="download-hub-content">${HUB_DOWNLOAD_ROLES.map(role => pathField('hub:' + role.id, tr(role.label, role.ko))).join('')}</div></section>`;
  }
  const browserIcon = name => `<img class="icon" src="${iconPath(name==='chevron-right'?'chevron-right':'folder')}" width="16" height="16" alt="">`;
  function browserMarkup() {
    if (!browser) return '';
    const directory = browser.directory, entries = directory?.path ? directory.items || [] : directory?.roots || [];
    return `<dialog class="download-folder-dialog" data-d-browser aria-labelledby="download-folder-title"><div class="panel-title"><h2 id="download-folder-title">${tr('Choose a folder', '폴더 선택')}</h2><button type="button" class="button subtle" data-d-action="close-browser">${tr('Close', '닫기')}</button></div><p class="muted small">${esc(fieldLabel(browser.target))} · ${tr('Open a folder with ›, then use the current folder.', '›로 폴더를 연 다음 현재 폴더를 선택하세요.')}</p><form class="download-browse-form" data-d-form="browse"><label class="field"><span>${tr('Folder path', '폴더 경로')}</span><input data-d-browse-input value="${esc(browser.input)}" placeholder="${tr('Full folder path', '전체 폴더 경로')}" autocomplete="off" spellcheck="false"></label><button type="submit" class="button">${tr('Go', '이동')}</button></form><div class="toolbar"><button type="button" class="button subtle" data-d-action="browse-path" data-value="">${tr('Drives and home', '드라이브 및 홈')}</button>${directory?.parent ? `<button type="button" class="button subtle" data-d-action="browse-path" data-value="${esc(directory.parent)}">${tr('Parent folder', '상위 폴더')}</button>` : ''}</div>${sources.length ? `<label class="field download-registered"><span>${tr('Registered model folders', '등록된 모델 폴더')}</span><select data-d-source><option value="">${tr('Open a registered folder…', '등록된 폴더 열기…')}</option>${sources.map(source => `<option value="${esc(source.path)}">${esc(source.name || source.path)}${source.name ? ' · ' + esc(source.path) : ''}</option>`).join('')}</select></label>` : ''}${browser.error ? `<p class="notice warning" role="alert">${esc(browser.error)}</p>` : ''}<div class="folder-directory-list download-directory-list" aria-busy="${browser.loading}">${browser.loading ? `<p class="muted" role="status">${tr('Loading folders…', '폴더 불러오는 중…')}</p>` : entries.map(item => renderFolderBrowserEntry({ checkboxHtml: '', nameHtml: esc(item.name || item.path), browseAttributes: `data-d-action="browse-path" data-value="${esc(item.path)}"`, icon: browserIcon })).join('') || `<p class="muted">${tr('No subfolders.', '하위 폴더가 없습니다.')}</p>`}</div><div class="download-browser-footer"><p class="download-current-path">${esc(directory?.path || tr('Choose a drive or home folder.', '드라이브 또는 홈 폴더를 선택하세요.'))}</p><button type="button" class="button primary" data-d-action="use-folder" ${!directory?.path || browser.loading || browser.error ? 'disabled' : ''}>${tr('Use this folder', '이 폴더 사용')}</button></div></dialog>`;
  }
  function statusText() {
    const changes = changedFields();
    return busy ? tr('Saving…', '저장 중…') : loaded && changes.length ? `${tr('Unsaved changes', '저장하지 않은 변경 사항')} ${changes.length} · ${changes.slice(0, 3).join(', ')}${changes.length > 3 ? ` +${changes.length - 3}` : ''}` : '';
  }
  function noticeMarkup() {
    return `<label class="download-location-notice"><input id="download-location-notice" class="settings-switch" data-d-notice type="checkbox" aria-describedby="download-location-notice-help" ${noticeDraft ? 'checked' : ''} ${busy || !loaded ? 'disabled' : ''}><span>${tr('Show save-location notice before downloading', '다운로드 전에 저장 위치 안내 표시')}<small id="download-location-notice-help">${tr('Shows the destination and a link to change download folders.', '저장 위치와 다운로드 폴더를 변경할 수 있는 링크를 표시합니다.')}</small></span></label>`;
  }
  function transferHint() {
    if (transferDraft.engine === 'builtin') return tr('Use the built-in downloader for every file.', '모든 파일에 내장 다운로더를 사용합니다.');
    if (transferDraft.engine === 'aria2') return tr('Use aria2 with resume for every file. Downloads fail if aria2 is unavailable.', '모든 파일에 이어받기를 지원하는 aria2를 사용합니다. aria2를 찾지 못하면 다운로드가 시작되지 않습니다.');
    return tr(`Files below ${transferDraft.thresholdMiB || '…'} MiB use the built-in downloader; files at or above it use aria2 with resume. If aria2 is unavailable, the built-in downloader is used with a warning in the download job.`, `${transferDraft.thresholdMiB || '…'} MiB 미만은 내장 다운로더, 그 이상은 이어받기를 지원하는 aria2를 사용합니다. aria2를 찾지 못하면 내장 다운로더로 진행하며 다운로드 작업에 안내를 표시합니다.`);
  }
  function transferMarkup() {
    const disabled = busy || !loaded ? 'disabled' : '';
    const engines = [['auto', tr('Automatic', '자동'), tr('Recommended', '권장'), tr('Built-in below the threshold; aria2 for larger files.', '전환 크기 미만은 내장, 그 이상은 aria2')], ['builtin',tr('Built-in downloader','내장 다운로더'),' ',tr('Use the built-in downloader for every file.','모든 파일에 내장 다운로더')], ['aria2','aria2',' ',tr('Resume supported; must be installed.','이어받기 지원 · 설치되어 있어야 사용')]];
    return `<div class="download-transfer"><select id="download-transfer-engine" data-d-transfer="engine" aria-label="${tr('Engine','엔진')}" hidden ${disabled}>${engines.map(([key, label]) => `<option value="${key}" ${transferDraft.engine === key ? 'selected' : ''}>${label}</option>`).join('')}</select><div class="download-engine-choices" role="group" aria-label="${tr('Download engine','다운로드 엔진')}">${engines.map(([key,label,recommended,hint]) => `<button type="button" class="download-engine-choice" data-d-action="engine" data-value="${key}" aria-pressed="${transferDraft.engine === key}" ${disabled}><strong>${esc(label)}${recommended.trim() ? `<small>${esc(recommended)}</small>` : ''}</strong><span>${esc(hint)}</span></button>`).join('')}</div><div class="download-transfer-fields"><label class="download-transfer-threshold" for="download-transfer-threshold"><span>${tr('aria2 threshold','aria2 전환 크기')}</span><input id="download-transfer-threshold" data-d-transfer="thresholdMiB" type="number" min="1" max="1048576" step="1" value="${esc(transferDraft.thresholdMiB)}" aria-describedby="download-transfer-threshold-help" ${disabled || transferDraft.engine !== 'auto' ? 'disabled' : ''}><span>MiB</span></label><label class="download-transfer-connections" for="download-transfer-connections"><span>${tr('Connections per file','파일당 연결 수')}</span><input id="download-transfer-connections" data-d-transfer="connections" type="number" min="1" max="16" step="1" value="${esc(transferDraft.connections)}" ${disabled}><small>${tr('Max16','최대16')}</small></label><details class="download-transfer-advanced" data-d-disclosure="transfer" ${open.has('transfer') ? 'open' : ''}><summary>${tr('aria2 executable','aria2 실행 파일')}</summary><label class="field" for="download-transfer-path"><span>${tr('aria2 executable path (optional)', 'aria2 실행 파일 경로 (선택)')}</span><input id="download-transfer-path" data-d-transfer="aria2Path" type="text" value="${esc(transferDraft.aria2Path)}" placeholder="${tr('Automatic discovery of aria2c', 'aria2c 자동 검색')}" aria-describedby="download-transfer-path-help" autocomplete="off" spellcheck="false" ${disabled}><small id="download-transfer-path-help">${tr('Availability is checked when a download starts.','사용 가능 여부는 다운로드를 시작할 때 확인합니다.')}</small></label></details></div><p id="download-transfer-help" class="download-transfer-explanation" data-d-transfer-help>${esc(transferHint())}</p><span id="download-transfer-threshold-help" class="download-visually-hidden">${tr('2048 MiB = 2 GiB. Applies in Automatic mode.','2048 MiB = 2 GiB. 자동 모드에 적용됩니다.')}</span></div>`;
  }
  function previewDestination() {
    const family = preview.family === 'OTHER' ? '' : preview.family;
    if (preview.source === 'civitai') {
      const exact = family && draft.categories[`${preview.group}:${family}`]?.trim(), kind = draft.kinds[preview.group]?.trim();
      return { path: exact || (kind ? family ? joinPath(kind, family) : kind : inheritedPath(`${preview.group}${family ? ':' + family : ''}`)), rule: exact ? tr('Family folder override','계열별 지정 폴더') : kind ? tr('Type folder with inherited family code','유형별 지정 폴더 · 계열 코드 상속') : !draft.defaultPath.trim() && settings.downloadModelDefaults?.source === 'builtin-comfy' ? tr('Built-in ComfyUI · model type / family','내장 ComfyUI · 모델 유형 / 계열') : tr('Default folder, model type and family code','기본 폴더 · 모델 유형 · 계열 코드') };
    }
    const group = ({checkpoints:'checkpoints',diffusion_models:'diffusion',loras:'loras'})[preview.role], exact = group && family && draft.categories[`${group}:${family}`]?.trim(), kind = group && draft.kinds[group]?.trim(), role = draft.hub?.[preview.role]?.trim();
    return { path: exact || (kind && (family ? joinPath(kind, family) : kind)) || role || '', rule: exact ? tr('Family folder override','계열별 지정 폴더') : kind ? tr('Type folder with inherited family code','유형별 지정 폴더 · 계열 코드 상속') : role ? tr('Model Hub component override','모델 허브 구성요소 지정 폴더') : tr('Uses the selected ComfyUI environment’s configured loader folders. Check the exact destination in the download review.','선택한 ComfyUI 환경의 로더 폴더를 사용합니다. 정확한 경로는 다운로드 검토에서 확인하세요.') };
  }
  function previewMarkup() {
    const result = previewDestination(), disabled = busy || !loaded ? 'disabled' : '', group = preview.source === 'civitai' ? preview.group : ({checkpoints:'checkpoints',diffusion_models:'diffusion',loras:'loras'})[preview.role];
    const families = group && FAMILY_ORDER[group] || [];
    const needsSetup=preview.source==='civitai'&&settings.downloadModelDefaults?.available===false&&!draft.defaultPath.trim()&&!draft.kinds[preview.group]?.trim()&&!draft.categories[`${preview.group}:${preview.family}`]?.trim();
    return `<div class="download-preview-card"><div class="download-preview-selectors"><select data-d-preview="${preview.source === 'civitai' ? 'group' : 'role'}" aria-label="${tr('Preview model type','미리볼 모델 유형')}" ${disabled}>${(preview.source === 'civitai' ? DOWNLOAD_GROUPS : HUB_DOWNLOAD_ROLES).map(item => `<option value="${item.id}" ${(preview.source === 'civitai' ? preview.group : preview.role) === item.id ? 'selected' : ''}>${esc(item.ko ? tr(item.label,item.ko) : item.label)}</option>`).join('')}</select><select data-d-preview="family" aria-label="${tr('Preview model family','미리볼 모델 계열')}" ${disabled || !families.length ? 'disabled' : ''}>${(families.length ? families : ['OTHER']).map(family => `<option value="${family}" ${preview.family === family ? 'selected' : ''}>${esc(family === 'OTHER' ? tr('Any family','계열 미지정') : family)}</option>`).join('')}</select><select data-d-preview="source" aria-label="${tr('Download source','다운로드 출처')}" ${disabled}><option value="civitai" ${preview.source === 'civitai' ? 'selected' : ''}>Civitai</option><option value="hub" ${preview.source === 'hub' ? 'selected' : ''}>${tr('Model Hub','모델 허브')}</option></select></div><span class="download-preview-label">${tr('For this combination','이 조합으로 받으면')}</span><p class="download-preview-path" data-d-preview-path>${esc(result.path || (preview.source==='civitai'?defaultHint():tr('Selected ComfyUI model folder','선택한 ComfyUI 모델 폴더')))}</p><p class="download-preview-rule" data-d-preview-rule>${esc(result.rule)}</p><span class="download-preview-draft">${tr('Uses the settings shown here; save to apply.','이 화면의 설정 기준 · 저장하면 적용')}</span>${needsSetup?`<p class="download-model-default-note" role="status">${tr('Prepare built-in ComfyUI or choose a custom folder.','내장 ComfyUI를 준비하거나 저장 폴더를 직접 지정하세요.')} <a href="#comfy/launcher">${tr('Open Launcher','런처 열기')}</a></p>`:''}</div>`;
  }
  function render() {
    const waiting = loading || !loaded && !error;
    // A newly constructed owner can bind its already rendered loading controls.
    const initial = !root && !loaded && !error && !Object.keys(settings).length;
    return `<section class="settings-workspace settings-downloads-workspace download-settings" ${initial ? 'data-d-initial' : ''} aria-label="${tr('Downloads', '다운로드')}" aria-busy="${waiting || busy}">
      <header class="studio-heading settings-studio-heading"><div><span class="studio-kicker">${tr('Settings / Downloads','설정 / 다운로드')}</span><h1>${tr('Download settings','다운로드 설정')}</h1></div><p>${tr('Set the transfer engine and where new models are saved.','다운로드 엔진과 새 모델을 저장할 위치를 설정합니다.')}</p></header>
      <section class="settings-region settings-download-folders download-settings-layout" aria-labelledby="download-folders-title">
        <div class="settings-regions settings-downloads-regions" data-d-scroll="workspace"><main class="download-settings-main" data-d-scroll="folders">
          ${error || waiting ? `<div class="download-settings-state">${error ? `<p class="notice warning" role="alert">${esc(error)}</p>` : ''}${waiting ? `<p class="muted small" role="status">${tr('Loading download settings…', '다운로드 설정 불러오는 중…')}</p>` : ''}</div>` : ''}
          <section class="download-settings-card settings-download-engine" aria-labelledby="download-engine-title"><div class="download-card-title"><h2 id="download-engine-title">${tr('Download engine','다운로드 엔진')}</h2><span>${tr('Transfer and resume','파일 전송과 이어받기')}</span></div>${transferMarkup()}</section>
          <section class="download-settings-card download-destination-section"><div class="download-card-title"><h2 id="download-folders-title">${tr('Save locations','저장 위치')}</h2><span>${tr('Family override → type override → default folder','계열 지정 → 유형 지정 → 기본 폴더')}</span></div>${pathField('default', fieldLabel('default'), {base:true})}<div class="download-categories" aria-label="${tr('Category folders','분류별 폴더')}">${DOWNLOAD_GROUPS.map(groupMarkup).join('')}</div>${hubMarkup()}</section>
        </main><aside class="download-settings-preview" aria-label="${tr('Destination preview','저장 위치 미리보기')}"><h2>${tr('Where will it go?','어디로 갈까?')}</h2><div data-d-preview-host>${previewMarkup()}</div>${noticeMarkup()}<p class="download-safety-note">${tr('New custom folders connect to the selected ComfyUI when downloading. A running ComfyUI may need a restart to read them; it will not restart automatically. Saving does not move existing files.','새 지정 폴더는 받을 때 선택한 ComfyUI에 연결됩니다. 실행 중이면 새 경로를 읽기 위한 재시작이 필요할 수 있으며 자동으로 재시작하지 않습니다. 저장해도 기존 파일은 옮기지 않습니다.')}</p></aside></div>
        <footer class="settings-form-actions download-save-row"><div class="settings-action-status settings-action-copy"><span class="settings-form-status muted small" role="status" data-d-status>${statusText()}</span><span class="download-save-hint">${tr('Saves engine and folders together.', '엔진과 폴더 설정을 함께 저장합니다.')}</span></div><div class="settings-action-buttons">${!loading && !loaded ? `<button type="button" class="button" data-d-action="reload">${tr('Retry', '다시 시도')}</button>` : ''}<button type="button" class="button subtle" data-d-action="revert" ${busy || !loaded || !dirty() ? 'disabled' : ''}>${tr('Revert','되돌리기')}</button><button type="button" class="button primary" data-d-action="save" ${busy || !loaded || !dirty() ? 'disabled' : ''}>${busy ? tr('Saving…', '저장 중…') : tr('Save settings', '설정 저장')}</button></div></footer>
      </section>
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
    for (const node of root.querySelectorAll('[data-d-inheritance]')) node.textContent = fieldValue(node.dataset.dInheritance).trim() ? tr('Custom','지정') : node.dataset.dInheritance.startsWith('hub:') ? tr('ComfyUI default','ComfyUI 따름') : tr('Inherited','상속');
    for (const node of root.querySelectorAll('[data-d-path-row]')) { node.classList?.toggle('is-custom', !!fieldValue(node.dataset.dPathRow).trim()); node.classList?.toggle('is-inherited', !fieldValue(node.dataset.dPathRow).trim()); }
    const status = root.querySelector?.('[data-d-status]'), save = root.querySelector?.('[data-d-action="save"]'), revert = root.querySelector?.('[data-d-action="revert"]'), previewHost = root.querySelector?.('[data-d-preview-host]');
    if (status) status.textContent = statusText();
    if (save) save.disabled = busy || !loaded || !dirty();
    if (revert) revert.disabled = busy || !loaded || !dirty();
    if (previewHost) previewHost.innerHTML = previewMarkup();
    const transferHelp = root.querySelector?.('[data-d-transfer-help]'); if (transferHelp) transferHelp.textContent = transferHint();
  }
  async function load({ reuseMarkup = false } = {}) {
    const token = epoch, sequence = ++loadSequence; loading = true; loaded = false; error = '';
    if (reuseMarkup) bind(); else refresh();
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
      if (action === 'engine' && ['auto','builtin','aria2'].includes(value)) { transferDraft.engine = value; refresh(); return; }
      if (action === 'revert') { draft = structuredClone(baseline); transferDraft = structuredClone(transferBaseline); noticeDraft = noticeBaseline; error = ''; refresh(); return; }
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
      if (event.target.dataset.dPreview) {
        preview[event.target.dataset.dPreview] = event.target.value;
        const group = preview.source === 'civitai' ? preview.group : ({checkpoints:'checkpoints',diffusion_models:'diffusion',loras:'loras'})[preview.role];
        const families = FAMILY_ORDER[group] || ['OTHER'];
        if (!families.includes(preview.family)) preview.family = families[0];
        const host = root.querySelector?.('[data-d-preview-host]'); if (host) host.innerHTML = previewMarkup();
        return;
      }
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
      if (!detail.isConnected) return;
      const group = detail.dataset.dDisclosure;
      if (detail.open) {
        open.add(group);
        const content = detail.querySelector('.download-kind-content');
        if (content && !content.childElementCount) content.innerHTML = familyMarkup(group);
      } else open.delete(group);
    };
    const dialog = root.querySelector?.('[data-d-browser]');
    if (dialog) { dialog.oncancel = event => { event.preventDefault(); closeBrowser(); }; if (!dialog.open) dialog.showModal?.(); }
  }
  function mount(element) {
    const reuseMarkup = Boolean(element?.querySelector('[data-d-initial]'));
    unmount(); root = element; loaded = false; loading = false; busy = false; error = '';
    settings = {}; sources = []; draft = emptyRouting(); baseline = emptyRouting(); noticeDraft = noticeBaseline = true; open.clear();
    transferDraft = defaultTransfer(); transferBaseline = defaultTransfer();
    preview = { source:'civitai', group:'loras', family:'IL', role:'loras' };
    return load({ reuseMarkup });
  }
  function unmount() {
    epoch++; directorySequence++; loadSequence++; browser = null;
    for (const request of requests) request.abort(); requests.clear(); reads.clear();
    if (root) { root.onclick = null; root.oninput = null; root.onchange = null; root.onsubmit = null; }
    root = null;
  }
  return { render, mount, unmount };
}
