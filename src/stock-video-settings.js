import { getLocale } from './i18n.js';

// Settings › Stock videos: the keys Create › Motion uses to search stock sites for a movement to follow.
// A key is checked with the site before it is kept, kept sealed by the app, and never shown again.
export function createStockVideoSettings({ escapeHtml, toast = () => {}, fetchImpl = (...args) => fetch(...args) } = {}) {
  const esc = value => escapeHtml(String(value ?? ''));
  const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
  let root = null, sites = [], env = '', busy = '', error = '', loaded = false, epoch = 0;
  const base = () => `/api/comfy/environments/${encodeURIComponent(env)}/motion/stock`;
  async function api(url, options = {}) {
    const response = await fetchImpl(url, { ...options, headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1', ...(options.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error?.message || tr('The request failed.', '요청에 실패했어요.'));
    return data;
  }
  function row(site) {
    const state = site.manual ? tr('No API', 'API 없음') : site.business ? tr('Business plan only', '사업자 요금제 전용') : site.configured ? tr('Connected', '연결됨') : tr('No key', '키 없음');
    const ready = site.configured && !site.manual;
    const controls = site.manual ? `<p class="settings-field-note">${tr('Download on the site, then choose the file with "This computer" in Motion.', '사이트에서 받은 뒤 동작 따라하기의 "내 컴퓨터"에서 고르세요.')} <a href="${esc(site.home)}" target="_blank" rel="noopener noreferrer">${tr('Open site', '사이트 열기')}</a></p>`
      : site.business ? `<p class="settings-field-note">${tr('This site gives keys only with a business plan, so it is not connected yet.', '이 사이트는 사업자 요금제에서만 키를 줘서 아직 연결하지 않았어요.')}</p>`
      : site.keySource === 'environment' ? `<p class="settings-field-note">${tr('Managed by an environment variable.', '환경 변수에서 관리합니다.')}</p>`
      : `<div class="stock-key-row"><input class="input" type="password" autocomplete="off" spellcheck="false" placeholder="${esc(site.configured ? tr('Enter a new key to replace it', '바꾸려면 새 키를 넣으세요') : 'API key')}" data-stock-key="${esc(site.id)}" ${busy ? 'disabled' : ''}>
          <button type="button" class="button primary" data-stock-save="${esc(site.id)}" ${busy ? 'disabled' : ''}>${busy === site.id ? tr('Checking…', '확인하는 중…') : tr('Save key', '키 저장')}</button>
          ${site.configured ? `<button type="button" class="button" data-stock-remove="${esc(site.id)}" ${busy ? 'disabled' : ''}>${tr('Remove', '지우기')}</button>` : ''}
          <a class="button" href="${esc(site.keyUrl)}" target="_blank" rel="noopener noreferrer">${tr('Get a key', '키 받는 곳')}</a></div>`;
    return `<section class="stock-site"><div class="stock-site-head"><h3>${esc(site.label)}</h3><span class="settings-state ${ready ? 'is-ready' : ''}">${esc(state)}</span></div>
      <p class="settings-field-note muted">${esc(site.license)}</p>${controls}</section>`;
  }
  function render() {
    const body = !loaded ? `<p class="settings-field-note">${tr('Loading…', '불러오는 중…')}</p>`
      : !env ? `<p class="settings-field-note">${tr('Add a ComfyUI environment first. Motion runs there.', '먼저 ComfyUI 환경을 추가하세요. 동작 따라하기는 거기서 돌아가요.')}</p>`
      : sites.map(row).join('');
    // (A key stays on this computer; it is the same for every ComfyUI environment.)
    return `<section class="settings-workspace stock-settings"><header class="settings-region-header"><h2>${tr('Stock videos', '스톡 영상')}</h2></header>
      <p class="settings-field-note">${tr('Keys for searching free stock videos in Create › Motion. A key is checked with the site before it is saved, and it is never shown again.', '동작 따라하기에서 무료 스톡 영상을 찾을 때 쓰는 키예요. 저장하기 전에 사이트에서 확인하고, 저장한 키는 다시 보여 주지 않아요.')}</p>
      ${error ? `<p class="settings-field-note is-error" role="alert">${esc(error)}</p>` : ''}${body}
      <p class="settings-field-note muted">${tr('Videos you import keep their site, uploader, page and license in Assets.', '가져온 영상은 출처·올린 사람·원본 페이지·라이선스와 함께 자산에 저장돼요.')}</p></section>`;
  }
  const paint = () => { if (root) root.innerHTML = render(); };
  async function save(id, key) {
    busy = id; error = ''; paint();
    try { sites = (await api(`${base()}/keys/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ key }) })).items || sites;
      toast(key ? tr('Key saved', '키를 저장했어요') : tr('Key removed', '키를 지웠어요')); }
    catch (failure) { error = failure.message; }
    busy = ''; paint();
  }
  async function mount(element) {
    unmount(); root = element; loaded = false; const own = ++epoch; paint();
    root.onclick = event => {
      const saveButton = event.target.closest('[data-stock-save]'), remove = event.target.closest('[data-stock-remove]');
      if (saveButton) { const id = saveButton.dataset.stockSave, value = root.querySelector(`[data-stock-key="${CSS.escape(id)}"]`)?.value.trim() || '';
        if (!value) { error = tr('Enter a key first.', '먼저 키를 넣으세요.'); paint(); return; } void save(id, value); }
      if (remove) void save(remove.dataset.stockRemove, '');
    };
    root.onkeydown = event => { if (event.key === 'Enter' && event.target.matches('[data-stock-key]')) root.querySelector(`[data-stock-save="${CSS.escape(event.target.dataset.stockKey)}"]`)?.click(); };
    try {
      const envs = await api('/api/comfy/environments'); if (own !== epoch) return;
      const items = envs.items || [];
      env = (items.find(item => item.defaultForNewWork) || items[0])?.id || '';
      if (env) sites = (await api(`${base()}/sites`)).items || [];
    } catch (failure) { error = failure.message; }
    if (own !== epoch) return; loaded = true; paint();
  }
  function unmount() { epoch++; if (root) { root.onclick = null; root.onkeydown = null; } root = null; }
  return { render, mount, unmount };
}
