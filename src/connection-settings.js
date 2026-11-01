import { getLocale } from './i18n.js';

export function createConnectionSettings({ escapeHtml, toast = () => {} } = {}) {
  const e = value => escapeHtml ? escapeHtml(String(value ?? '')) : String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
  let root = null, epoch = 0, sequence = 0, loaded = false, loading = false, busy = false;
  let settings = {}, error = '', keyDraft = '', returnTo = '', keySaved = false;
  const requests = new Set();
  const current = token => root && token === epoch;
  async function api(url, body) {
    const controller = new AbortController(); requests.add(controller);
    try {
      const response = await fetch(url, { signal: controller.signal, ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) }) });
      const result = await response.json();
      if (!response.ok) throw Object.assign(new Error(result.error?.message || tr('The request failed. Try again.', '요청에 실패했습니다. 다시 시도하세요.')), { committed: result.error?.committed === true });
      return result;
    } finally { requests.delete(controller); }
  }
  const button = (label, action, extra = '') => `<button type="button" class="button ${extra}" data-u-action="${action}" ${busy || !loaded ? 'disabled' : ''}>${e(label)}</button>`;
  function readReturnTarget(params) { returnTo = params?.get?.('returnTo') === 'assets/models' ? '#assets/models?civitai=sync' : ''; }
  function render(params) {
    if (params !== undefined) readReturnTarget(params);
    const s = settings;
    const source = s.source === 'environment' ? tr('Environment variable', '환경 변수') : s.source === 'local' ? tr('Saved on this PC', '이 PC에 저장됨') : '';
    const check = s.lastCheck;
    const checkLabel = check?.status === 'reachable' ? tr('Catalog reachable', '카탈로그 연결됨') : check?.status === 'error' ? tr('Connection failed', '연결 실패') : check?.status || '';
    let checkedAt = check?.at || '';
    if (checkedAt && Number.isFinite(Date.parse(checkedAt))) checkedAt = new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(checkedAt));
    return `<section class="settings-workspace settings-connections-workspace" aria-busy="${loading || busy}">
      <header class="studio-heading settings-studio-heading"><div><span class="studio-kicker">${tr('Settings / Civitai','설정 / Civitai')}</span><h1>${tr('Civitai connection','Civitai 연결')}</h1></div><p>${tr('Manage your key, website links, previews and connection checks.','API 키·방문 주소·미리보기·연결 상태를 관리합니다.')}</p></header>
      <div class="settings-regions settings-connections-regions" data-u-scroll="connections">
        <section class="settings-region settings-connection-key" aria-labelledby="settings-civitai-title">
          <header class="settings-region-header"><div class="settings-region-heading"><h2 id="settings-civitai-title">Civitai</h2><p>${tr('Your personal access key','개인 접근 키')}</p></div>${loaded ? `<span class="settings-state ${s.configured ? 'is-ready' : ''}">${s.configured ? tr('API key saved', 'API 키 저장됨') : tr('No API key', 'API 키 없음')}</span>` : ''}</header>
          ${keySaved ? `<div class="settings-region-feedback"><p data-u-key-saved role="status">${returnTo ? tr('API key saved. Access is not verified yet. Return to model folders and retry Civitai synchronization.', 'API 키를 저장했습니다. 접근 권한은 아직 확인하지 않았습니다. 모델 폴더로 돌아가 Civitai 동기화를 다시 시도하세요.') : tr('API key saved. Saving a key is separate from verifying access.', 'API 키를 저장했습니다. 키 저장과 접근 권한 확인은 별개입니다.')}</p></div>` : ''}
          <div class="settings-region-body" data-u-scroll="key">
            <div class="settings-section">
              <label class="field">${tr('Personal API key', '개인 API 키')}<input id="u-api-key" type="password" autocomplete="new-password" placeholder="${s.configured ? tr('Enter a replacement key', '교체할 키 입력') : tr('Enter API key', 'API 키 입력')}" ${busy || !loaded ? 'disabled' : ''}></label>
              ${source ? `<p class="settings-field-note muted">${tr('Current key source:', '현재 키 출처:')} ${e(source)}</p>` : ''}
              <p class="settings-field-note muted">${tr('Keys are used by the local backend and never returned to the browser after saving.', '키는 로컬 백엔드에서 사용하며, 저장한 키는 브라우저에 다시 반환하지 않습니다.')}</p>
            </div>
            <div class="settings-section">
              <h3>${tr('When a key is needed', '키가 필요한 경우')}</h3>
              <p class="settings-field-note muted">${tr('Public catalog browsing can work without a key. Your personal key provides access to protected resources and explicit draft submissions.', '공개 카탈로그는 키 없이도 조회할 수 있습니다. 개인 키는 권한이 필요한 리소스와 명시적인 초안 전송에 사용합니다.')}</p>
              <p class="settings-field-note muted">${tr('Sign in to Civitai and create a personal key under API Keys in your account settings, then paste it here.', 'Civitai에 로그인한 뒤 계정 설정의 API Keys에서 개인 키를 발급받아 여기에 입력하세요.')}</p>
              <a class="button" data-u-civitai-key-link href="https://civitai.com/user/account" target="_blank" rel="noopener noreferrer">${tr('Open Civitai API key settings', 'Civitai API 키 발급 페이지 열기')} ↗</a>
            </div>
            ${returnTo ? `<div class="settings-section"><h3>${tr('Continue in model folders', '모델 폴더에서 계속')}</h3><p class="settings-field-note muted">${tr('Saving a key does not start synchronization or verify access. Return to your model folders and retry Civitai synchronization yourself.', '키 저장만으로 동기화가 시작되거나 접근 권한이 확인되지는 않습니다. 모델 폴더로 돌아가 Civitai 동기화를 다시 시도하세요.')}</p><a class="button" data-u-civitai-return href="${returnTo}">${tr('Return to model folders', '모델 폴더로 돌아가기')}</a></div>` : ''}
          </div>
          <footer class="settings-form-actions">
            <div class="settings-action-status">${busy ? `<span role="status">${tr('Saving or checking…', '저장 또는 확인 중…')}</span>` : ''}</div>
            <div class="settings-action-buttons">${s.configured ? button(tr('Remove saved key', '저장된 키 제거'), 'remove-key') : ''}${button(tr('Save key', '키 저장'), 'save-key', 'primary')}</div>
          </footer>
        </section>
        <section class="settings-region settings-connection-status" aria-labelledby="settings-connection-title">
          <header class="settings-region-header"><div class="settings-region-heading"><h2 id="settings-connection-title">${tr('Connection & previews', '연결 및 미리보기')}</h2><p>${tr('Catalog access and remote media','카탈로그 접근 및 원격 미디어')}</p></div></header>
          ${error || loading ? `<div class="settings-region-feedback">${error ? `<p class="notice warning" role="alert">${e(error)}</p>` : ''}${loading ? `<p class="muted" role="status">${tr('Loading connection settings…', '연결 설정 불러오는 중…')}</p>` : ''}</div>` : ''}
          <div class="settings-region-body" data-u-scroll="status">
            <div class="settings-section">
              <label class="settings-row"><span>${tr('Civitai website', 'Civitai 방문 주소')}</span><select id="u-civitai-domain" ${busy || !loaded ? 'disabled' : ''}><option value="civitai.com" ${s.preferredDomain !== 'civitai.red' ? 'selected' : ''}>civitai.com</option><option value="civitai.red" ${s.preferredDomain === 'civitai.red' ? 'selected' : ''}>civitai.red</option></select></label>
              <p class="settings-field-note muted">${tr('Links in AWIW and connected AI chats open the selected website. This choice is shared across browsers on this PC; API requests and downloads keep their existing routes.', '앱과 연결된 AI 채팅의 Civitai 링크에 적용하며, 이 PC의 모든 브라우저에서 공유합니다. API 요청과 다운로드 경로는 바뀌지 않습니다.')}</p>
            </div>
            <div class="settings-section">
              <label class="settings-row"><span>${tr('Load Civitai previews', 'Civitai 미리보기 불러오기')}</span><input id="u-media" type="checkbox" ${s.mediaEnabled !== false ? 'checked' : ''} ${busy || !loaded ? 'disabled' : ''}></label>
              <p class="settings-field-note muted">${tr('Show remote images and videos when browsing Civitai.', 'Civitai를 탐색할 때 원격 이미지와 영상 미리보기를 표시합니다.')}</p>
            </div>
            <div class="settings-section settings-connection-check">
              <h3>${tr('Last connection check', '마지막 연결 확인')}</h3>
              ${check ? `<dl class="settings-facts"><div><dt>${tr('Result', '결과')}</dt><dd class="settings-state ${check.status === 'reachable' ? 'is-ready' : check.status === 'error' ? 'is-error' : ''}">${e(checkLabel)}</dd></div><div><dt>${tr('Checked', '확인 시각')}</dt><dd><time datetime="${e(check.at || '')}" title="${e(check.at || '')}">${e(checkedAt)}</time></dd></div></dl>${check.error || check.note ? `<p class="settings-field-note ${check.error ? 'settings-check-error' : 'muted'}">${e(check.error || check.note)}</p>` : ''}` : `<p class="settings-field-note muted">${tr('No connection check yet.', '아직 연결을 확인하지 않았습니다.')}</p>`}
              <p class="settings-field-note muted">${tr('Saving a key is separate from verifying access. Individual resources may require additional permission.', '키 저장과 접근 권한 확인은 별개입니다. 개별 리소스에는 추가 권한이 필요할 수 있습니다.')}</p>
            </div>
          </div>
          <footer class="settings-form-actions"><div class="settings-action-status">${!loading && !loaded ? `<button type="button" class="button" data-u-action="reload">${tr('Retry', '다시 시도')}</button>` : ''}</div><div class="settings-action-buttons">${button(tr('Check connection', '연결 확인'), 'check')}</div></footer>
        </section>
      </div>
    </section>`;
  }
  function refresh() {
    if (!root?.isConnected) return;
    const scroll = new Map([...root.querySelectorAll('[data-u-scroll]')].map(element => [element.dataset.uScroll, element.scrollTop]));
    root.innerHTML = render(); bind();
    // Keep unsaved input in the mounted control, outside persisted or rendered settings.
    const input = root.querySelector('#u-api-key'); if (input) input.value = keyDraft;
    for (const element of root.querySelectorAll('[data-u-scroll]')) if (scroll.has(element.dataset.uScroll)) element.scrollTop = scroll.get(element.dataset.uScroll);
  }
  async function load() {
    const token = epoch, request = ++sequence;
    loading = true; loaded = false; error = ''; keySaved = false; refresh();
    try {
      const result = await api('/api/settings/civitai');
      if (!current(token) || request !== sequence) return;
      settings = result; loaded = true;
    } catch (reason) { if (current(token) && request === sequence && reason.name !== 'AbortError') error = reason.message; }
    finally { if (current(token) && request === sequence) { loading = false; refresh(); } }
  }
  async function mutate(action, changes) {
    if (busy || !loaded) return;
    keyDraft = root.querySelector('#u-api-key')?.value ?? keyDraft;
    keySaved = false;
    if (action === 'save-key' && !keyDraft.trim()) { error = tr('Enter a key first.', '키를 먼저 입력하세요.'); refresh(); toast(error,{kind:'error'}); return; }
    const token = epoch; busy = true; error = ''; refresh();
    try {
      const result = await api(action === 'check' ? '/api/settings/civitai/check' : '/api/settings/civitai', action === 'save-key' ? { apiKey: keyDraft } : action === 'remove-key' ? { apiKey: '' } : changes || {});
      if (!current(token)) return;
      settings = action === 'check' ? { ...settings, lastCheck: result } : { ...settings, ...result };
      if (action === 'save-key') keySaved = true;
      if (action === 'domain') document.dispatchEvent(new CustomEvent('awiw:civitai-settings-changed', { detail: { preferredDomain: settings.preferredDomain } }));
      if (action === 'save-key' || action === 'remove-key') keyDraft = '';
      if (action === 'check') {
        if (result.status === 'reachable') toast(tr('Civitai connection verified.', 'Civitai 연결을 확인했습니다.'),{kind:'success'});
        else if (result.status === 'error') toast(result.error || result.note || tr('Civitai connection failed.', 'Civitai 연결에 실패했습니다.'),{kind:'error'});
      } else toast(action === 'save-key' ? tr('API key saved.', 'API 키를 저장했습니다.') : action === 'remove-key' ? tr('Saved API key removed.', '저장된 API 키를 제거했습니다.') : action === 'domain' ? tr('Civitai website preference saved.', 'Civitai 방문 주소를 저장했습니다.') : tr('Preview preference saved.', '미리보기 설정을 저장했습니다.'),{kind:'success'});
    } catch (reason) {
      if (!current(token) || reason.name === 'AbortError') return;
      error = reason.message;
      if (reason.committed) {
        if (action === 'save-key' || action === 'remove-key') keyDraft = '';
        try {
          const stored = await api('/api/settings/civitai');
          if (current(token)) settings = stored;
        } catch (readError) { if (current(token)) { loaded = false; error += ' ' + readError.message; } }
      }
      if (current(token)) toast(error,{kind:'error'});
    }
    finally { if (current(token)) { busy = false; refresh(); } }
  }
  function bind() {
    root.onclick = event => {
      const control = event.target.closest('[data-u-action]'); if (!control || control.disabled) return;
      const action = control.dataset.uAction;
      if (action === 'reload' && !loading) return load();
      if (['save-key', 'remove-key', 'check'].includes(action)) return mutate(action);
    };
    root.oninput = event => { if (event.target.id === 'u-api-key' && !busy && loaded) keyDraft = event.target.value; };
    root.onchange = event => {
      if (event.target.id === 'u-civitai-domain') return mutate('domain', { preferredDomain: event.target.value });
      if (event.target.id !== 'u-media') return;
      return mutate('media', { mediaEnabled: event.target.checked });
    };
  }
  function mount(element, params) {
    unmount(); root = element; settings = {}; error = ''; keyDraft = ''; keySaved = false; busy = false; loaded = false; loading = false; readReturnTarget(params);
    return load();
  }
  function unmount() {
    epoch++; sequence++;
    for (const request of requests) request.abort(); requests.clear();
    if (root) { root.onclick = null; root.oninput = null; root.onchange = null; }
    root = null; keyDraft = ''; keySaved = false; returnTo = '';
  }
  return { render, mount, unmount };
}
