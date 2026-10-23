import { getLocale } from './i18n.js';
import { createFolderPicker } from './folder-picker.js';

const API = '/api/synavique';
const PROVIDERS = ['codex', 'claude'];
const providerName = id => id === 'codex' ? 'Codex' : id === 'claude' ? 'Claude' : 'SYNAVIQUE';
const string = value => typeof value === 'string' ? value : '';
const lines = value => [...new Set(string(value).split(/\r?\n/).map(line => line.trim()).filter(Boolean))];
const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const normalizeSettings = value => ({
  projectPath: string(value?.projectPath),
  models: { codex: string(value?.models?.codex), claude: string(value?.models?.claude) },
  permissions: {
    mode: value?.permissions?.mode === 'work' ? 'work' : 'read', web: value?.permissions?.web !== false,
    allowedDirectories: Array.isArray(value?.permissions?.allowedDirectories) ? value.permissions.allowedDirectories.filter(item => typeof item === 'string') : [],
    commands: Array.isArray(value?.permissions?.commands) ? value.permissions.commands.filter(item => typeof item === 'string') : [],
    mcpTools: Array.isArray(value?.permissions?.mcpTools) ? value.permissions.mcpTools.filter(item => typeof item === 'string') : [],
  },
  commands: { codex: string(value?.commands?.codex), claude: string(value?.commands?.claude) },
});

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
function actionButton(action, text, className = '', title = '') {
  const button = node('button', `synavique-button ${className}`.trim(), text);
  button.type = 'button'; button.dataset.synAction = action;
  if (title) button.title = title;
  return button;
}
function field(label, input) {
  const wrapper = node('label', 'synavique-field');
  wrapper.append(node('span', '', label), input);
  return wrapper;
}
function input(type, name, placeholder = '') {
  const element = node('input'); element.type = type; element.name = name;
  element.autocomplete = 'off'; element.placeholder = placeholder;
  return element;
}
function area(name, rows, placeholder = '') {
  const element = node('textarea'); element.name = name; element.rows = rows;
  element.placeholder = placeholder; element.spellcheck = false;
  return element;
}
function formatDate(value, timeOnly = false) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', timeOnly
    ? { hour: '2-digit', minute: '2-digit' }
    : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
}

// The workspace controls only published CLI processes through the local backend.
// Account credentials and provider sign-in remain with the CLI.
export function createSynaviqueWorkspace({ icon, escapeHtml = escape, toast = () => {}, navigate = () => {} } = {}) {
  const picker = createFolderPicker({ esc: escapeHtml, ...(icon ? { icon } : {}) });
  const drafts = new Map(), settingDrafts = new Map(), messageNodes = new Map();
  let host, root, refs = {}, lifecycle = 0, requestController, events, stream;
  let rooms = [], selectedId = '', room = null, messages = [], running = false, health = null;
  let target = 'both', review = false, settingsOpen = false, roomsOpen = false;
  let loadingRooms = false, loadingRoom = false, checkingHealth = false, sending = false, saving = false, stopping = false;
  let roomError = '', healthError = '', listError = '', activity = '', streamState = '';
  let searchQuery = '', searchResults = [], searching = false, searchError = '', searchRevision = 0, roomRevision = 0, deltaRevision = 0;
  let searchTimer, refreshTimer, fallbackTimer, highlightTimer, roomRefreshPending = false, roomRefreshAgain = false;
  let nearBottom = true, highlightId = '', composition = false, focusAfterLoad = false;
  let searchController, healthController, healthRevision = 0, reconcileStreaming = false;
  const mounted = epoch => Boolean(root && lifecycle === epoch);
  const currentDraft = () => drafts.get(selectedId || '__new__') || '';
  const formDraft = () => settingDrafts.get(selectedId);
  const provider = id => health?.providers?.find(item => item.id === id);
  const providerReady = id => provider(id)?.installed === true && provider(id)?.authenticated === true
    && !/api|third.party|console|bedrock|vertex|foundry/i.test(string(provider(id)?.authMode));
  const requiredProviders = () => target === 'both' || review ? PROVIDERS : [target];
  const isReady = () => requiredProviders().every(providerReady);
  const busy = () => sending || saving || Boolean(running);
  function notify(message, kind = 'success') { toast(message, { kind }); }
  async function request(path, { method = 'GET', body, signal } = {}) {
    const response = await fetch(`${API}${path}`, {
      method, credentials: 'same-origin', signal: signal || requestController?.signal,
      headers: { 'X-AWIW-Request': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let data;
    try { data = await response.json(); } catch { throw new Error(tr('The local server returned an unreadable response.', '로컬 서버의 응답을 읽을 수 없습니다.')); }
    if (!response.ok) throw new Error(string(data?.error?.message) || string(data?.error) || string(data?.message) || `${tr('Request failed', '요청 실패')} (${response.status})`);
    return data;
  }
  function updateLayout() {
    if (!root) return;
    root.classList.toggle('synavique-settings-open', settingsOpen);
    root.classList.toggle('synavique-rooms-open', roomsOpen);
    refs.settings.hidden = !settingsOpen;
    refs.settingsToggle.setAttribute('aria-expanded', String(settingsOpen));
    refs.roomToggle.setAttribute('aria-expanded', String(roomsOpen));
  }
  function setError(message) { roomError = string(message); renderNotice(); }
  function renderNotice() {
    if (!refs.notice) return;
    refs.notice.hidden = !roomError;
    refs.noticeText.textContent = roomError;
  }
  function statusText(item) {
    if (!item) return checkingHealth ? tr('Checking…', '확인 중…') : tr('Not checked', '확인 전');
    if (!item.installed) return tr('CLI not found', 'CLI를 찾지 못함');
    if (!item.authenticated) return tr('Sign-in required in CLI', 'CLI에서 로그인 필요');
    const mode = string(item.authMode);
    if (/api|third.party|console/i.test(mode)) return tr('API/provider authentication', 'API·외부 제공자 인증');
    return /chatgpt|claude\.ai|subscription|oauth/i.test(mode) ? tr('Subscription sign-in', '구독 계정 로그인') : tr('Signed in', '로그인 확인됨');
  }
  function renderHealth() {
    if (!refs.health) return;
    refs.health.replaceChildren();
    for (const id of PROVIDERS) {
      const item = provider(id), card = node('div', 'synavique-provider');
      card.dataset.provider = id;
      card.classList.toggle('is-ready', providerReady(id));
      const indicator = node('span', 'synavique-status-dot'); indicator.setAttribute('aria-hidden', 'true');
      const copy = node('div', 'synavique-provider-copy');
      copy.append(node('strong', '', providerName(id)), node('span', '', statusText(item)));
      card.append(indicator, copy);
      if (item?.version) card.append(node('small', 'synavique-version', string(item.version)));
      card.title = [string(item?.commandPath), string(item?.message)].filter(Boolean).join('\n');
      refs.health.append(card);
    }
    refs.refreshHealth.disabled = checkingHealth;
    refs.healthMessage.textContent = healthError || tr('Uses your installed, signed-in CLI. Provider accounts stay in the CLI.', '설치하고 로그인한 CLI를 사용합니다. AI 서비스 계정은 각 CLI에서 관리합니다.');
    refs.healthMessage.classList.toggle('is-error', Boolean(healthError));
    renderComposer();
  }
  function renderRooms() {
    if (!refs.roomList) return;
    refs.roomList.replaceChildren();
    refs.newRoom.disabled = sending || loadingRooms;
    const queryActive = Boolean(searchQuery.trim());
    refs.roomList.setAttribute('aria-label', tr(queryActive ? 'Search results' : 'Conversations', queryActive ? '검색 결과' : '대화 목록'));
    refs.roomCount.textContent = queryActive ? tr('Search results', '검색 결과') : `${tr('Conversations', '대화')} ${rooms.length}`;
    if (loadingRooms || queryActive && searching) {
      const status = node('p', 'synavique-list-note', tr('Loading…', '불러오는 중…')); status.setAttribute('role', 'status'); refs.roomList.append(status); return;
    }
    if (listError || queryActive && searchError) {
      const error = node('p', 'synavique-list-note is-error', queryActive ? searchError : listError);
      error.setAttribute('role', 'alert'); refs.roomList.append(error, actionButton(queryActive ? 'search-again' : 'reload-rooms', tr('Retry', '다시 시도'))); return;
    }
    const rows = queryActive ? searchResults : [...rooms].sort((a, b) => (new Date(b.updatedAt).getTime() || 0) - (new Date(a.updatedAt).getTime() || 0));
    if (!rows.length) { refs.roomList.append(node('p', 'synavique-list-note', queryActive ? tr('No matching conversations.', '일치하는 대화가 없습니다.') : tr('Your conversations will appear here.', '시작한 대화가 여기에 저장됩니다.'))); return; }
    for (const item of rows) {
      const id = queryActive ? item.roomId : item.id;
      const button = actionButton('open-room', '', 'synavique-room'); button.dataset.roomId = id;
      if (queryActive) button.dataset.messageId = string(item.messageId);
      if (selectedId === id) button.setAttribute('aria-current', 'true');
      const title = queryActive ? item.roomTitle : item.title;
      const preview = queryActive ? item.content : typeof item.lastMessage === 'string' ? item.lastMessage : item.lastMessage?.content;
      button.append(node('strong', '', string(title) || tr('Untitled conversation', '제목 없는 대화')));
      if (preview) button.append(node('span', 'synavique-room-preview', string(preview).replace(/\s+/g, ' ').slice(0, 160)));
      const footer = node('span', 'synavique-room-date', formatDate(queryActive ? item.createdAt : item.updatedAt));
      if (queryActive && item.provider) footer.prepend(document.createTextNode(`${providerName(item.provider)} · `));
      button.append(footer); refs.roomList.append(button);
    }
  }
  function messageStatus(item) {
    return item.status === 'streaming' ? tr('Responding…', '응답 중…') : item.status === 'cancelled' ? tr('Stopped', '중지됨') : item.status === 'error' ? tr('Failed', '오류') : '';
  }
  function renderMessages({ forceBottom = false } = {}) {
    if (!refs.log) return;
    const scroll = refs.log.scrollTop, follow = forceBottom || nearBottom;
    refs.empty.hidden = messages.length > 0 || loadingRoom;
    refs.loadingRoom.hidden = !loadingRoom;
    const seen = new Set();
    for (const item of messages) {
      if (!item?.id) continue;
      seen.add(item.id);
      let record = messageNodes.get(item.id);
      if (!record) {
        const article = node('article', 'synavique-message'); article.tabIndex = -1;
        const heading = node('header', 'synavique-message-heading');
        const author = node('strong', 'synavique-message-author'), label = node('span', 'synavique-message-kind');
        const time = node('time', 'synavique-message-time'), copy = actionButton('copy-message', tr('Copy', '복사'), 'synavique-copy');
        copy.dataset.messageId = item.id;
        heading.append(author, label, time, copy);
        const body = node('div', 'synavique-message-content'), status = node('span', 'synavique-message-status');
        article.append(heading, body, status); refs.messageList.append(article);
        record = { article, author, label, time, body, status, copy }; messageNodes.set(item.id, record);
      }
      record.article.dataset.role = item.role;
      record.article.dataset.provider = item.provider || '';
      record.article.dataset.status = item.status || 'complete';
      record.article.classList.toggle('is-highlighted', highlightId === item.id);
      record.author.textContent = item.role === 'user' ? tr('You', '나') : item.role === 'system' ? 'SYNAVIQUE' : providerName(item.provider);
      record.label.textContent = item.kind === 'review' ? tr('Cross-review', '교차 검토') : item.kind === 'notice' ? tr('Notice', '안내') : '';
      record.time.textContent = formatDate(item.createdAt, true); record.time.dateTime = string(item.createdAt);
      if (record.body.textContent !== string(item.content)) record.body.textContent = string(item.content);
      record.status.textContent = messageStatus(item);
      record.copy.disabled = !item.content;
    }
    for (const [id, record] of messageNodes) if (!seen.has(id)) { record.article.remove(); messageNodes.delete(id); }
    if (follow) { refs.log.scrollTop = refs.log.scrollHeight; nearBottom = true; } else refs.log.scrollTop = scroll;
    refs.latest.hidden = nearBottom || !messages.length;
    renderHeading();
  }
  function renderHeading() {
    if (!refs.title) return;
    refs.title.textContent = string(room?.title) || tr('A shared conversation, different perspectives', '하나의 대화, 서로 다른 관점');
    const settings = normalizeSettings(room?.settings);
    refs.roomSubtitle.textContent = room ? (settings.projectPath || tr('No project folder selected', '프로젝트 폴더 미지정')) : tr('Choose an AI, or invite both to work through an idea.', '한 AI에게 묻거나, 둘을 불러 함께 아이디어를 발전시켜 보세요.');
    refs.roomSubtitle.title = settings.projectPath;
    refs.modeBadge.hidden = !room;
    refs.modeBadge.textContent = settings.permissions.mode === 'work' ? tr('Project edits allowed', '프로젝트 수정 허용') : tr('Read files & discuss', '파일 읽기·논의');
    refs.modeBadge.classList.toggle('is-work', settings.permissions.mode === 'work');
    refs.activity.textContent = activity || (running ? tr('The CLI is working…', 'CLI가 작업하고 있습니다…') : streamState);
    refs.activity.hidden = !refs.activity.textContent;
  }
  function renderComposer() {
    if (!refs.send) return;
    for (const button of refs.targets.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.target === target));
    refs.review.checked = review;
    refs.review.disabled = busy();
    for (const button of refs.targets.querySelectorAll('button')) button.disabled = busy();
    refs.send.disabled = busy() || loadingRoom || Boolean(selectedId && !room) || !currentDraft().trim() || !isReady();
    refs.send.textContent = sending ? tr('Sending…', '보내는 중…') : tr('Send', '보내기');
    refs.stop.hidden = !running; refs.stop.disabled = stopping;
    refs.stop.textContent = stopping ? tr('Stopping…', '중지 중…') : tr('Stop', '중지');
    refs.composer.setAttribute('aria-busy', String(busy()));
    let help = tr('Enter to send · Shift+Enter for a new line', 'Enter로 보내기 · Shift+Enter로 줄바꿈');
    if (saving) help = tr('Saving conversation settings…', '대화 설정을 저장하고 있습니다…');
    else if (!health && !healthError) help = tr('Checking CLI readiness…', 'CLI 준비 상태를 확인하고 있습니다…');
    else if (!isReady()) help = `${requiredProviders().filter(id => !providerReady(id)).map(providerName).join(', ')} · ${tr('Check installation and sign-in in the CLI, then refresh status.', 'CLI 설치·로그인 상태를 확인한 뒤 상태를 새로고침하세요.')}`;
    else if (review) help = tr('One additional review round follows the initial answer. Both CLIs use their own plan limits.', '첫 답변 뒤 상대 AI의 검토를 한 차례 이어갑니다. 두 CLI가 각각의 사용 한도를 사용합니다.');
    refs.composerHelp.textContent = help;
    refs.send.title = !isReady() ? help : '';
    refs.settingsSave.disabled = saving || Boolean(running) || !selectedId || !formDraft()?.dirty;
    refs.settingsSave.textContent = saving ? tr('Saving…', '저장 중…') : tr('Save settings', '설정 저장');
    refs.settingsBusy.hidden = !running;
    renderHeading();
  }
  function loadSettingsForm() {
    if (!refs.settingsForm) return;
    const draft = formDraft();
    const settings = normalizeSettings(draft?.settings || room?.settings);
    const form = refs.settingsForm;
    const set = (name, value) => { form.elements.namedItem(name).value = value; };
    set('title', draft?.title ?? string(room?.title)); set('note', draft?.note ?? string(room?.note));
    set('projectPath', settings.projectPath); set('mode', settings.permissions.mode);
    form.elements.namedItem('web').checked = settings.permissions.web;
    set('allowedDirectories', settings.permissions.allowedDirectories.join('\n'));
    set('allowedCommands', settings.permissions.commands.join('\n')); set('mcpTools', settings.permissions.mcpTools.join('\n'));
    for (const id of PROVIDERS) { set(`model-${id}`, settings.models[id]); set(`command-${id}`, settings.commands[id]); }
    refs.settingsFields.disabled = !room || saving;
    refs.settingsEmpty.hidden = Boolean(room);
    refs.settingsStatus.textContent = draft?.dirty ? tr('Unsaved changes', '저장하지 않은 변경 사항') : '';
    renderComposer();
  }
  function captureSettings() {
    if (!room) return;
    const form = refs.settingsForm;
    const value = name => string(form.elements.namedItem(name)?.value);
    settingDrafts.set(selectedId, { dirty: true, title: value('title'), note: value('note'), settings: {
      ...normalizeSettings(room.settings), projectPath: value('projectPath').trim(),
      models: { codex: value('model-codex').trim(), claude: value('model-claude').trim() },
      permissions: { mode: value('mode') === 'work' ? 'work' : 'read', web: form.elements.namedItem('web').checked,
        allowedDirectories: lines(value('allowedDirectories')), commands: lines(value('allowedCommands')), mcpTools: lines(value('mcpTools')) },
      commands: { codex: value('command-codex').trim(), claude: value('command-claude').trim() },
    } });
    refs.settingsStatus.textContent = tr('Unsaved changes', '저장하지 않은 변경 사항'); renderComposer();
  }
  async function refreshHealth() {
    if (!root) return;
    healthController?.abort(); const controller = healthController = new AbortController();
    const epoch = lifecycle, id = selectedId, revision = ++healthRevision;
    const current = () => mounted(epoch) && id === selectedId && revision === healthRevision;
    checkingHealth = true; healthError = ''; health = null; renderHealth();
    try {
      const data = await request(`/health?${id ? `roomId=${encodeURIComponent(id)}&` : ''}refresh=1`, { signal: controller.signal });
      if (current()) health = { ...data, providers: Array.isArray(data.providers) ? data.providers : [] };
    } catch (error) { if (current() && error.name !== 'AbortError') { healthError = error.message; health = null; } }
    finally { if (current()) { checkingHealth = false; renderHealth(); } }
  }
  async function refreshRooms({ initial = false } = {}) {
    if (!root) return;
    const epoch = lifecycle;
    if (initial) { loadingRooms = true; renderRooms(); }
    try {
      const data = await request('/rooms'); if (!mounted(epoch)) return;
      rooms = Array.isArray(data.rooms) ? data.rooms : []; listError = '';
      if (initial && !selectedId && rooms.length) await selectRoom(rooms[0].id);
      else if (initial && selectedId && rooms.some(item => item.id === selectedId)) await selectRoom(selectedId);
    } catch (error) { if (mounted(epoch) && error.name !== 'AbortError') listError = error.message; }
    finally { if (mounted(epoch)) { loadingRooms = false; renderRooms(); } }
  }
  function scheduleRefresh(reconcile = false) {
    reconcileStreaming ||= reconcile;
    clearTimeout(refreshTimer); refreshTimer = setTimeout(() => void refreshRoom(), 140);
  }
  async function refreshRoom() {
    if (!selectedId || !root) return;
    if (roomRefreshPending) { roomRefreshAgain = true; return; }
    const epoch = lifecycle, id = selectedId, revision = roomRevision, atDelta = deltaRevision, reconcile = reconcileStreaming;
    reconcileStreaming = false;
    roomRefreshPending = true;
    try {
      const data = await request(`/rooms/${encodeURIComponent(id)}`);
      if (!mounted(epoch) || selectedId !== id || revision !== roomRevision) return;
      room = data.room; running = data.running || false;
      if (atDelta === deltaRevision) {
        const saved = Array.isArray(data.messages) ? data.messages : [];
        // While a response streams, its text has one writer: the delta stream.
        // A concurrent snapshot can already contain a delta still in transit.
        // Final snapshots replace the stream with the authoritative saved text.
        messages = running && !reconcile ? saved.map(item => item.status === 'streaming'
          ? { ...item, content: messages.find(previous => previous.id === item.id)?.content || '' }
          : item) : saved;
      } else { roomRefreshAgain = true; reconcileStreaming ||= reconcile; }
      const index = rooms.findIndex(item => item.id === id);
      if (index >= 0) rooms[index] = { ...rooms[index], ...room };
      renderMessages(); renderRooms(); renderComposer();
    } catch (error) { if (mounted(epoch) && selectedId === id && error.name !== 'AbortError') setError(error.message); }
    finally {
      if (mounted(epoch) && revision === roomRevision) {
        roomRefreshPending = false;
        if (roomRefreshAgain) { roomRefreshAgain = false; scheduleRefresh(); }
      }
    }
  }
  function closeStream() {
    stream?.close(); stream = null; clearInterval(fallbackTimer); fallbackTimer = null;
    clearTimeout(refreshTimer); roomRefreshPending = false; roomRefreshAgain = false; reconcileStreaming = false;
  }
  function openStream(id) {
    closeStream();
    if (!root || !id) return;
    const epoch = lifecycle;
    const live = () => mounted(epoch) && id === selectedId;
    const fallback = () => { if (!fallbackTimer) fallbackTimer = setInterval(() => { if (live() && !document.hidden) void refreshRoom(); }, 4000); };
    if (typeof EventSource !== 'function') { streamState = tr('Live connection unavailable; refreshing saved messages.', '실시간 연결을 사용할 수 없어 저장된 대화를 주기적으로 확인합니다.'); fallback(); return; }
    stream = new EventSource(`${API}/rooms/${encodeURIComponent(id)}/events`);
    const source = stream;
    source.onopen = () => { if (live()) { streamState = ''; clearInterval(fallbackTimer); fallbackTimer = null; scheduleRefresh(true); renderHeading(); } };
    source.onerror = () => { if (live()) { streamState = tr('Reconnecting… Saved messages remain available.', '다시 연결 중… 저장된 대화는 유지됩니다.'); fallback(); renderHeading(); } };
    const listen = (name, callback) => source.addEventListener(name, event => {
      if (!live()) return;
      let data = {}; try { data = JSON.parse(event.data || '{}'); } catch { return; }
      callback(data);
    });
    listen('changed', () => { scheduleRefresh(); });
    listen('delta', data => {
      if (!string(data.messageId) || typeof data.text !== 'string') return;
      deltaRevision++;
      let item = messages.find(message => message.id === data.messageId);
      if (!item) {
        item = { id: data.messageId, roomId: id, role: 'assistant', provider: PROVIDERS.includes(data.provider) ? data.provider : null, kind: 'chat', content: '', status: 'streaming', createdAt: new Date().toISOString(), usage: null };
        messages.push(item);
      }
      item.content = typeof data.content === 'string' ? data.content : string(item.content) + data.text;
      item.status = 'streaming'; renderMessages();
    });
    listen('activity', data => { activity = `${data.provider ? `${providerName(data.provider)} · ` : ''}${string(data.message)}`; renderHeading(); });
    listen('running', data => { running = { id: data.runId, providers: data.providers || [] }; activity = ''; renderComposer(); });
    listen('done', () => { running = false; activity = ''; stopping = false; renderComposer(); scheduleRefresh(); void refreshRooms(); });
  }
  async function selectRoom(id, messageId = '') {
    if (!root || !id) return;
    const epoch = lifecycle, revision = ++roomRevision;
    closeStream(); selectedId = id; room = null; messages = []; running = false; loadingRoom = true;
    activity = ''; roomError = ''; streamState = ''; nearBottom = true; highlightId = messageId; deltaRevision = 0;
    void refreshHealth();
    refs.prompt.value = currentDraft(); resizePrompt();
    refs.settingsFields.disabled = true; refs.settingsEmpty.hidden = true;
    messageNodes.clear(); refs.messageList.replaceChildren(); renderNotice(); renderMessages(); renderRooms(); renderComposer();
    try {
      const data = await request(`/rooms/${encodeURIComponent(id)}`);
      if (!mounted(epoch) || revision !== roomRevision) return;
      room = data.room; messages = Array.isArray(data.messages) ? data.messages : []; running = data.running || false;
      loadingRoom = false; renderMessages({ forceBottom: !messageId }); loadSettingsForm(); renderComposer(); openStream(id);
      if (messageId) {
        const record = messageNodes.get(messageId);
        if (record) { nearBottom = false; record.article.scrollIntoView({ block: 'center', behavior: 'instant' }); record.article.focus({ preventScroll: true }); }
        clearTimeout(highlightTimer); highlightTimer = setTimeout(() => { highlightId = ''; messageNodes.get(messageId)?.article.classList.remove('is-highlighted'); }, 5000);
      }
      if (focusAfterLoad) { focusAfterLoad = false; refs.prompt.focus(); }
    } catch (error) { if (mounted(epoch) && revision === roomRevision && error.name !== 'AbortError') { loadingRoom = false; setError(error.message); renderMessages(); renderComposer(); } }
  }
  async function createRoom(title) {
    const data = await request('/rooms', { method: 'POST', body: title ? { title } : {} });
    if (!data?.room?.id) throw new Error(tr('The conversation could not be created.', '대화를 만들지 못했습니다.'));
    return data.room;
  }
  async function newRoom() {
    if (sending || !root) return;
    const epoch = lifecycle; sending = true; renderComposer(); refs.newRoom.disabled = true;
    try {
      const created = await createRoom(); if (!mounted(epoch)) return;
      rooms.unshift(created); searchQuery = ''; refs.search.value = ''; searchResults = [];
      focusAfterLoad = true; roomsOpen = false; updateLayout(); await selectRoom(created.id);
    } catch (error) { if (mounted(epoch) && error.name !== 'AbortError') setError(error.message); }
    finally { if (mounted(epoch)) { sending = false; renderComposer(); renderRooms(); } }
  }
  async function send() {
    const content = currentDraft().trim();
    if (!content || busy() || loadingRoom || selectedId && !room || !isReady()) return;
    if (formDraft()?.dirty) { setError(tr('Save or discard your settings changes before sending.', '변경한 설정을 저장하거나 되돌린 뒤 메시지를 보내세요.')); settingsOpen = true; updateLayout(); refs.settingsSave.focus(); return; }
    const epoch = lifecycle; sending = true; setError(''); renderComposer();
    let id = selectedId;
    try {
      if (!id) {
        const created = await createRoom(content.slice(0, 60)); if (!mounted(epoch)) return;
        rooms.unshift(created); id = created.id;
        drafts.set(id, currentDraft()); drafts.delete('__new__'); await selectRoom(id);
        if (!mounted(epoch)) return;
      }
      const data = await request(`/rooms/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { content, target, review } });
      if (!mounted(epoch)) return;
      drafts.delete(id);
      if (selectedId === id) {
        refs.prompt.value = ''; resizePrompt(); running = { id: data.runId, providers: requiredProviders() }; nearBottom = true;
        await refreshRoom(); refs.prompt.focus();
      }
      void refreshRooms();
    } catch (error) { if (mounted(epoch) && error.name !== 'AbortError') setError(error.message); }
    finally { if (mounted(epoch)) { sending = false; renderComposer(); renderRooms(); } }
  }
  async function stop() {
    if (!running || stopping || !selectedId) return;
    const epoch = lifecycle, id = selectedId; stopping = true; renderComposer();
    try {
      await request(`/rooms/${encodeURIComponent(id)}/stop`, { method: 'POST', body: {} });
      if (mounted(epoch) && selectedId === id) { activity = tr('Stop requested. Waiting for the CLI to finish…', '중지를 요청했습니다. CLI가 종료될 때까지 기다립니다…'); scheduleRefresh(); }
    } catch (error) { if (mounted(epoch) && selectedId === id && error.name !== 'AbortError') setError(error.message); }
    finally { if (mounted(epoch) && selectedId === id) { stopping = false; renderComposer(); } }
  }
  async function saveSettings() {
    const draft = formDraft(); if (!draft?.dirty || saving || running || !room) return;
    const epoch = lifecycle, id = selectedId; saving = true; renderComposer(); refs.settingsFields.disabled = true;
    try {
      const data = await request(`/rooms/${encodeURIComponent(id)}`, { method: 'PUT', body: { title: draft.title, note: draft.note, settings: draft.settings } });
      if (!mounted(epoch)) return;
      settingDrafts.delete(id);
      if (selectedId === id) {
        room = data.room; loadSettingsForm(); renderHeading(); setError('');
        void refreshHealth();
        refs.settingsStatus.textContent = data.sessionReset
          ? tr('Saved. A new native CLI session will use these settings; your conversation history is kept.', '저장했습니다. 다음 실행은 새 CLI 세션에 설정을 적용하며 대화 기록은 유지합니다.')
          : tr('Settings and notes saved.', '설정과 메모를 저장했습니다.');
      }
      notify(tr('Conversation settings saved.', '대화 설정을 저장했습니다.')); void refreshRooms();
    } catch (error) { if (mounted(epoch) && selectedId === id && error.name !== 'AbortError') { refs.settingsStatus.textContent = error.message; notify(error.message, 'error'); } }
    finally { if (mounted(epoch)) { saving = false; refs.settingsFields.disabled = !room; renderComposer(); } }
  }
  async function search() {
    searchController?.abort(); const controller = searchController = new AbortController();
    const epoch = lifecycle, revision = ++searchRevision, query = searchQuery.trim();
    if (!query) { searching = false; searchResults = []; searchError = ''; renderRooms(); return; }
    searching = true; searchError = ''; renderRooms();
    try {
      const data = await request(`/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
      if (mounted(epoch) && revision === searchRevision) searchResults = Array.isArray(data.results) ? data.results : [];
    } catch (error) { if (mounted(epoch) && revision === searchRevision && error.name !== 'AbortError') searchError = error.message; }
    finally { if (mounted(epoch) && revision === searchRevision) { searching = false; renderRooms(); } }
  }
  function resizePrompt() {
    if (!refs.prompt) return;
    refs.prompt.style.height = 'auto'; refs.prompt.style.height = `${Math.min(180, Math.max(58, refs.prompt.scrollHeight))}px`;
  }
  async function pickFolder() {
    if (!room || saving) return;
    const id = selectedId, epoch = lifecycle;
    const selected = await picker.choose({ initialPath: refs.settingsForm.elements.namedItem('projectPath').value, title: tr('Select project folder', '프로젝트 폴더 선택'), signal: events.signal });
    if (selected && mounted(epoch) && selectedId === id) { refs.settingsForm.elements.namedItem('projectPath').value = selected; captureSettings(); }
  }
  async function handleAction(button) {
    const action = button.dataset.synAction;
    if (action === 'new-room') return newRoom();
    if (action === 'open-room') { if (matchMedia('(max-width: 700px)').matches) roomsOpen = false; updateLayout(); return selectRoom(button.dataset.roomId, button.dataset.messageId); }
    if (action === 'refresh-health') return refreshHealth();
    if (action === 'reload-rooms') return refreshRooms({ initial: true });
    if (action === 'search-again') return search();
    if (action === 'retry-room') { if (selectedId) return selectRoom(selectedId); return refreshRooms({ initial: true }); }
    if (action === 'dismiss-error') { setError(''); return; }
    if (action === 'settings') { settingsOpen = !settingsOpen; updateLayout(); if (settingsOpen) refs.settingsHeading.focus(); return; }
    if (action === 'close-settings') { settingsOpen = false; updateLayout(); refs.settingsToggle.focus(); return; }
    if (action === 'rooms-toggle') { roomsOpen = !roomsOpen; updateLayout(); return; }
    if (action === 'target') { target = button.dataset.target; renderComposer(); return; }
    if (action === 'send') return send();
    if (action === 'stop') return stop();
    if (action === 'save-settings') return saveSettings();
    if (action === 'discard-settings') { settingDrafts.delete(selectedId); loadSettingsForm(); return; }
    if (action === 'pick-folder') return pickFolder();
    if (action === 'latest') { nearBottom = true; refs.log.scrollTop = refs.log.scrollHeight; refs.latest.hidden = true; return; }
    if (action === 'copy-message') {
      const item = messages.find(message => message.id === button.dataset.messageId);
      if (item?.content) try { await navigator.clipboard.writeText(item.content); notify(tr('Copied.', '복사했습니다.')); } catch { notify(tr('Could not copy. Select and copy the message text.', '복사하지 못했습니다. 메시지 내용을 선택해 복사하세요.'), 'error'); }
    }
  }
  function buildSettings() {
    const pane = node('aside', 'synavique-settings'); pane.id = 'synavique-settings'; pane.setAttribute('aria-label', tr('Conversation settings', '대화 설정'));
    const heading = node('header', 'synavique-pane-heading');
    refs.settingsHeading = node('h2', '', tr('Conversation settings', '대화 설정')); refs.settingsHeading.tabIndex = -1;
    const close = actionButton('close-settings', '×', 'synavique-icon-button', tr('Close settings', '설정 닫기')); close.setAttribute('aria-label', tr('Close settings', '설정 닫기'));
    heading.append(refs.settingsHeading, close); pane.append(heading);
    refs.settingsEmpty = node('p', 'synavique-settings-empty', tr('Create or select a conversation to configure its workspace.', '대화를 만들거나 선택하면 작업 공간을 설정할 수 있습니다.')); pane.append(refs.settingsEmpty);
    refs.settingsForm = node('form', 'synavique-settings-form');
    const fields = refs.settingsFields = node('fieldset', 'synavique-settings-fields');
    const title = input('text', 'title'); title.maxLength = 160;
    fields.append(field(tr('Conversation title', '대화 제목'), title));
    const path = input('text', 'projectPath', tr('Absolute project folder path', '프로젝트 폴더의 전체 경로')); path.spellcheck = false;
    const pathRow = node('div', 'synavique-path-row'); pathRow.append(path, actionButton('pick-folder', tr('Browse', '선택')));
    fields.append(field(tr('Project folder', '프로젝트 폴더'), pathRow));
    const permissionGroup = node('fieldset', 'synavique-permission-options'); permissionGroup.append(node('legend', '', tr('Work permissions', '작업 권한')));
    for (const [value, label, description] of [
      ['read', tr('Read files & discuss', '파일 읽기·논의'), tr('Inspect files and discuss changes.', '파일을 살펴보고 변경안을 논의합니다.')],
      ['work', tr('Allow project file edits', '프로젝트 파일 수정 허용'), tr('Allow the CLI to edit project files within its native policy.', 'CLI의 기본 정책 안에서 프로젝트 파일 수정을 허용합니다.')],
    ]) {
      const choice = node('label', 'synavique-permission-choice'), radio = input('radio', 'mode'); radio.value = value;
      const text = node('span'); text.append(node('strong', '', label), node('small', '', description)); choice.append(radio, text); permissionGroup.append(choice);
    }
    fields.append(permissionGroup);
    const web = node('label', 'synavique-check'), webInput = input('checkbox', 'web'); web.append(webInput, node('span', '', tr('Allow web search and page reading', '웹 검색·페이지 읽기 허용'))); fields.append(web);
    fields.append(node('p', 'synavique-field-help', tr('Codex uses its native sandbox and CLI tool policy. Claude uses the permission rules below; tool restrictions differ by provider.', 'Codex는 기본 샌드박스와 CLI 도구 정책을 사용합니다. Claude는 아래 허용 규칙을 사용하며, 제공자별 도구 제한 방식은 다릅니다.')));
    fields.append(field(tr('Additional folders · one per line', '추가 접근 폴더 · 한 줄에 하나'), area('allowedDirectories', 2, tr('Absolute folder paths', '폴더의 전체 경로'))));
    const claude = node('details', 'synavique-settings-details'); claude.append(node('summary', '', tr('Claude · command and MCP permissions', 'Claude · 명령·MCP 권한')));
    claude.append(node('p', 'synavique-field-help', tr('Applies to Claude only. Leave blank to avoid pre-approving additional commands or MCP tools. Existing CLI settings also affect tool approvals. Set up tool connections in the CLI.', 'Claude에만 적용됩니다. 비워 두면 추가 명령·MCP 도구를 미리 승인하지 않습니다. 기존 CLI 사용자 설정도 도구 승인에 영향을 줍니다. 도구 연결은 각 CLI에서 설정합니다.')));
    claude.append(field(tr('Allowed shell command patterns · one per line', '허용할 셸 명령 패턴 · 한 줄에 하나'), area('allowedCommands', 3, 'git status\ngit diff *')),
      field(tr('Allowed MCP tool names · one per line', '허용할 MCP 도구 이름 · 한 줄에 하나'), area('mcpTools', 3, 'mcp__server__tool')));
    fields.append(claude);
    const models = node('details', 'synavique-settings-details'); models.append(node('summary', '', tr('Models and CLI paths', '모델·CLI 경로')));
    models.append(node('p', 'synavique-field-help', tr('Optional. Empty values use each CLI’s default. Executable paths contain no additional command-line flags.', '선택 사항입니다. 비워 두면 각 CLI의 기본값을 사용합니다. 실행파일 경로에 추가 명령줄 옵션을 넣지 마세요.')));
    for (const id of PROVIDERS) models.append(field(`${providerName(id)} · ${tr('model', '모델')}`, input('text', `model-${id}`, tr('CLI default', 'CLI 기본값'))), field(`${providerName(id)} · ${tr('executable path', '실행파일 경로')}`, input('text', `command-${id}`, tr('Auto-detect', '자동 탐색'))));
    fields.append(models);
    fields.append(field(tr('Conversation notes', '대화 메모'), area('note', 5, tr('Keep decisions, goals, and constraints with this conversation.', '결정 사항·목표·제약을 이 대화에 함께 보관하세요.'))));
    fields.append(node('p', 'synavique-field-help', tr('Notes and messages are saved by the local AWIW server. Saving settings keeps the conversation history.', '메모와 메시지는 로컬 AWIW 서버에 저장됩니다. 설정을 저장해도 대화 기록은 유지합니다.')));
    refs.settingsForm.append(fields);
    const footer = node('footer', 'synavique-settings-footer');
    refs.settingsBusy = node('p', 'synavique-field-help', tr('Stop the current run before changing its settings.', '진행 중인 작업을 중지한 뒤 설정을 변경하세요.'));
    refs.settingsStatus = node('p', 'synavique-save-status'); refs.settingsStatus.setAttribute('role', 'status');
    const buttons = node('div', 'synavique-settings-buttons'); refs.settingsSave = actionButton('save-settings', tr('Save settings', '설정 저장'), 'is-primary');
    buttons.append(actionButton('discard-settings', tr('Discard changes', '변경 되돌리기')), refs.settingsSave);
    footer.append(refs.settingsBusy, refs.settingsStatus, buttons); refs.settingsForm.append(footer); pane.append(refs.settingsForm);
    return pane;
  }
  function build() {
    root = node('section', 'synavique'); root.setAttribute('aria-label', 'SYNAVIQUE');
    const header = node('header', 'synavique-header');
    const brand = node('div', 'synavique-brand');
    const wordmark = node('div', 'synavique-wordmark'); wordmark.append(node('h1', '', 'SYNAVIQUE'), node('span', 'synavique-prototype', tr('Prototype', '프로토타입')));
    brand.append(wordmark, node('p', '', tr('Think together. Keep the conversation.', '함께 생각하고, 대화를 이어가세요.')));
    const connection = node('div', 'synavique-connection'); refs.health = node('div', 'synavique-health');
    refs.refreshHealth = actionButton('refresh-health', tr('Refresh status', '상태 새로고침'), 'synavique-health-refresh');
    connection.append(refs.health, refs.refreshHealth); header.append(brand, connection);
    refs.healthMessage = node('p', 'synavique-connection-note'); refs.healthMessage.setAttribute('role', 'status');
    root.append(header, refs.healthMessage);
    const layout = node('div', 'synavique-layout');
    const sidebar = node('aside', 'synavique-rooms'); sidebar.id = 'synavique-rooms'; sidebar.setAttribute('aria-label', tr('Conversation list and search', '대화 목록·검색'));
    refs.newRoom = actionButton('new-room', `+ ${tr('New conversation', '새 대화')}`, 'is-primary synavique-new-room');
    refs.search = input('search', 'synavique-search', tr('Search all conversations', '전체 대화 검색')); refs.search.setAttribute('aria-label', tr('Search conversation history', '대화 기록 검색'));
    const searchBox = node('div', 'synavique-search'); searchBox.append(refs.search);
    const roomLabel = node('div', 'synavique-list-heading'); refs.roomCount = node('h2', '', tr('Conversations', '대화')); roomLabel.append(refs.roomCount);
    refs.roomList = node('nav', 'synavique-room-list'); sidebar.append(refs.newRoom, searchBox, roomLabel, refs.roomList);
    const chat = node('main', 'synavique-chat');
    const chatHeader = node('header', 'synavique-chat-heading');
    refs.roomToggle = actionButton('rooms-toggle', '☰', 'synavique-icon-button synavique-rooms-toggle', tr('Toggle conversations', '대화 목록 열기·닫기'));
    refs.roomToggle.setAttribute('aria-controls', 'synavique-rooms'); refs.roomToggle.setAttribute('aria-label', tr('Toggle conversations', '대화 목록 열기·닫기'));
    const titleBlock = node('div', 'synavique-chat-title'); refs.title = node('h2'); refs.roomSubtitle = node('p'); titleBlock.append(refs.title, refs.roomSubtitle);
    refs.modeBadge = node('span', 'synavique-mode-badge'); refs.settingsToggle = actionButton('settings', tr('Settings & notes', '설정·메모'), 'synavique-settings-toggle'); refs.settingsToggle.setAttribute('aria-controls', 'synavique-settings');
    chatHeader.append(refs.roomToggle, titleBlock, refs.modeBadge, refs.settingsToggle); chat.append(chatHeader);
    refs.notice = node('div', 'synavique-error'); refs.notice.setAttribute('role', 'alert'); refs.noticeText = node('span');
    refs.notice.append(refs.noticeText, actionButton('retry-room', tr('Reload', '다시 불러오기')), actionButton('dismiss-error', tr('Dismiss', '닫기'))); chat.append(refs.notice);
    refs.activity = node('p', 'synavique-activity'); refs.activity.setAttribute('role', 'status'); chat.append(refs.activity);
    const logWrap = node('div', 'synavique-log-wrap'); refs.log = node('div', 'synavique-log'); refs.log.tabIndex = 0; refs.log.setAttribute('role', 'log'); refs.log.setAttribute('aria-label', tr('Shared conversation messages', '공동 대화 메시지')); refs.log.setAttribute('aria-live', 'off');
    refs.loadingRoom = node('p', 'synavique-loading', tr('Loading conversation…', '대화를 불러오는 중…')); refs.loadingRoom.setAttribute('role', 'status');
    refs.empty = node('div', 'synavique-welcome');
    refs.empty.append(node('span', 'synavique-welcome-mark', 'S'), node('h3', '', tr('Bring two perspectives to one table.', '서로 다른 두 관점을 한자리에.')),
      node('p', '', tr('Ask Codex or Claude directly, invite both, or add one cross-review round to compare their reasoning.', 'Codex 또는 Claude에게 직접 묻고, 둘을 함께 초대하거나 한 차례 교차 검토로 생각을 발전시켜 보세요.')));
    const hints = node('div', 'synavique-welcome-hints'); hints.append(node('span', '', tr('Choose who answers below', '아래에서 답변할 AI 선택')), node('span', '', tr('Set a project folder when needed', '필요할 때 프로젝트 폴더 지정')), node('span', '', tr('Return to saved conversations anytime', '저장한 대화에서 계속 이어가기'))); refs.empty.append(hints);
    refs.messageList = node('div', 'synavique-messages'); refs.log.append(refs.loadingRoom, refs.empty, refs.messageList);
    refs.latest = actionButton('latest', `↓ ${tr('Latest messages', '최신 메시지')}`, 'synavique-latest'); logWrap.append(refs.log, refs.latest); chat.append(logWrap);
    refs.composer = node('form', 'synavique-composer');
    const toolbar = node('div', 'synavique-composer-toolbar'); refs.targets = node('div', 'synavique-targets'); refs.targets.setAttribute('role', 'group'); refs.targets.setAttribute('aria-label', tr('Who should answer?', '답변할 AI'));
    for (const id of ['codex', 'claude', 'both']) { const button = actionButton('target', id === 'both' ? tr('@Both', '@함께') : `@${providerName(id)}`, 'synavique-target'); button.dataset.target = id; refs.targets.append(button); }
    const reviewLabel = node('label', 'synavique-review synavique-check'); refs.review = input('checkbox', 'review'); reviewLabel.append(refs.review, node('span', '', tr('One cross-review round', '교차 검토 1회')));
    toolbar.append(refs.targets, reviewLabel); refs.composer.append(toolbar);
    refs.prompt = area('message', 2, tr('Ask a question or describe what you want to work through…', '질문이나 함께 해결하고 싶은 일을 적어주세요…')); refs.prompt.setAttribute('aria-label', tr('Message', '메시지')); refs.prompt.maxLength = 50000;
    refs.composer.append(refs.prompt);
    const footer = node('div', 'synavique-composer-footer'); refs.composerHelp = node('p', 'synavique-composer-help');
    const sendButtons = node('div', 'synavique-send-buttons'); refs.stop = actionButton('stop', tr('Stop', '중지'), 'is-stop'); refs.send = actionButton('send', tr('Send', '보내기'), 'is-primary'); refs.send.type = 'submit'; sendButtons.append(refs.stop, refs.send);
    footer.append(refs.composerHelp, sendButtons); refs.composer.append(footer); chat.append(refs.composer);
    refs.settings = buildSettings(); layout.append(sidebar, chat, refs.settings); root.append(layout); host.replaceChildren(root);
    refs.prompt.value = currentDraft(); updateLayout(); renderNotice(); renderHealth(); renderRooms(); renderMessages(); loadSettingsForm(); resizePrompt();
  }
  function mount(targetHost) {
    unmount(); host = targetHost; lifecycle++;
    events = new AbortController(); requestController = new AbortController();
    build(); const options = { signal: events.signal };
    root.addEventListener('click', event => {
      const button = event.target.closest?.('button[data-syn-action]');
      if (!button || button.disabled) return;
      // Use the same action for pointer, assistive, and automation clicks.
      // Prevent the submit button's additional native activation from sending twice.
      if (button === refs.send) event.preventDefault();
      void handleAction(button);
    }, options);
    root.addEventListener('submit', event => { event.preventDefault(); if (event.target === refs.composer) void send(); else if (event.target === refs.settingsForm) void saveSettings(); }, options);
    refs.prompt.addEventListener('input', () => { drafts.set(selectedId || '__new__', refs.prompt.value); resizePrompt(); renderComposer(); }, options);
    refs.prompt.addEventListener('compositionstart', () => { composition = true; }, options);
    refs.prompt.addEventListener('compositionend', () => { composition = false; }, options);
    refs.prompt.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !composition && event.keyCode !== 229) { event.preventDefault(); void send(); } }, options);
    refs.review.addEventListener('change', () => { review = refs.review.checked; renderComposer(); }, options);
    refs.settingsForm.addEventListener('input', captureSettings, options); refs.settingsForm.addEventListener('change', captureSettings, options);
    refs.search.addEventListener('input', () => { searchQuery = refs.search.value; clearTimeout(searchTimer); searchController?.abort(); searchRevision++; searching = Boolean(searchQuery.trim()); renderRooms(); searchTimer = setTimeout(() => void search(), 220); }, options);
    refs.log.addEventListener('scroll', () => { nearBottom = refs.log.scrollHeight - refs.log.scrollTop - refs.log.clientHeight < 90; refs.latest.hidden = nearBottom || !messages.length; }, { ...options, passive: true });
    root.addEventListener('keydown', event => { if (event.key === 'Escape' && settingsOpen) { settingsOpen = false; updateLayout(); refs.settingsToggle.focus(); } }, options);
    window.addEventListener('awiw:languagechange', () => { const nextHost = host; if (nextHost) mount(nextHost); }, options);
    void refreshHealth(); void refreshRooms({ initial: true });
  }
  function unmount() {
    lifecycle++; roomRevision++; searchRevision++;
    events?.abort(); requestController?.abort(); searchController?.abort(); healthController?.abort(); healthRevision++; picker.cancel(); closeStream();
    clearTimeout(searchTimer); clearTimeout(highlightTimer);
    loadingRooms = false; loadingRoom = false; checkingHealth = false; sending = false; saving = false; stopping = false; composition = false;
    messageNodes.clear(); host = null; root = null; refs = {};
  }
  // Navigation is supplied by the shell for future asset handoffs; this route
  // deliberately does not navigate to account settings or manage provider auth.
  void navigate;
  return { mount, unmount };
}
