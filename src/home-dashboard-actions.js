import { getLocale } from './i18n.js';

const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const message = (en, ko) => getLocale() === 'ko' ? ko : en;
const handoffKey = token => 'awiw.home.chat-draft.' + token;
const liveStates = new Set(['starting', 'starting-slow', 'running', 'stopping']);
function sessionStorageOrNull() { try { return globalThis.sessionStorage; } catch { return null; } }

// Handoff text stays in this tab's session storage, never in a URL or a saved
// conversation. SYNAVIQUE still owns creation, submission and approvals.
export function consumeHomeChatDraft(hash, storage = sessionStorageOrNull(), now = Date.now()) {
  const [path, search = ''] = String(hash || '').replace(/^#/, '').split('?');
  if (path !== 'synavique/chat') return null;
  const query = new URLSearchParams(search), token = query.get('homeDraft');
  if (!validId(token)) return null;
  try {
    const key = handoffKey(token), raw = storage?.getItem(key);
    if (!raw) return null;
    storage.removeItem(key);
    const draft = JSON.parse(raw);
    if (draft?.version !== 1 || typeof draft.text !== 'string' || !draft.text.trim() || draft.text.length > 2000
      || !['codex', 'claude', 'both'].includes(draft.target) || !Number.isFinite(draft.createdAt)
      || now - draft.createdAt < 0 || now - draft.createdAt > 30 * 60_000
      || draft.room && !validId(draft.room)) return null;
    return { text: draft.text, target: draft.target, room: draft.room || '' };
  } catch { return null; }
}

export function homeConversationId(hash) {
  const [path, search = ''] = String(hash || '').replace(/^#/, '').split('?');
  if (path !== 'synavique/chat') return '';
  const room = new URLSearchParams(search).get('room');
  return validId(room) ? room : '';
}

export function createHomeDashboardActions({ navigate = () => {}, fetcher = (...args) => fetch(...args),
  onRefresh = () => {}, onError = () => {}, storage = sessionStorageOrNull(),
  tokenFactory = () => globalThis.crypto.randomUUID() } = {}) {
  let disposed = false, busy = false;
  const controller = new AbortController();
  async function request(path, body) {
    const requestController = new AbortController(), abort = () => requestController.abort();
    let timedOut = false;
    controller.signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => { timedOut = true; abort(); }, 20_000);
    try {
      const response = await fetcher(path, { method: body === undefined ? 'GET' : 'POST', signal: requestController.signal,
        cache: 'no-store', headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const data = await response.json();
      if (disposed) throw new DOMException('Home closed.', 'AbortError');
      if (!response.ok) throw new Error(data.error?.message || message('The action could not be completed.', '작업을 완료하지 못했습니다.'));
      return data;
    } catch (error) {
      if (timedOut) throw new Error(message('The request timed out. Check Launcher before trying again.', '응답 시간이 초과되었습니다. 다시 시도하기 전에 런처 상태를 확인하세요.'));
      throw error;
    } finally { clearTimeout(timer); controller.signal.removeEventListener('abort', abort); }
  }
  async function executeEnvironment(action, environment) {
    if (disposed || busy || !['start', 'restart', 'stop'].includes(action) || !validId(environment?.id)) return false;
    busy = true;
    try {
      if (environment.type === 'remote') throw new Error(message('Manage this remote environment in Launcher.', '원격 환경은 런처에서 관리하세요.'));
      const base = '/api/comfy/environments/' + encodeURIComponent(environment.id);
      const [snapshot, app] = await Promise.all([request(base + '/runtime?view=summary'), request('/api/app/runtime')]);
      const runtime = snapshot.runtime || snapshot.data?.runtime;
      if (!runtime || typeof runtime.owned !== 'boolean' || typeof runtime.state !== 'string')
        throw new Error(message('The runtime state could not be confirmed. Refresh Home.', '실행 상태를 확인하지 못했습니다. 홈을 새로 불러오세요.'));
      // Stop/restart must never interrupt a generation, and a stale Home card
      // must not target a replacement process with the same environment ID.
      if (!Number.isInteger(app.activeTaskCount) || app.activeTaskCount > 0)
        throw new Error(message('Finish or stop active tasks before changing the environment.', '진행 중인 작업을 마치거나 중지한 뒤 실행 환경을 변경하세요.'));
      let body;
      if (action === 'start') {
        if (runtime?.owned || liveStates.has(runtime?.state)) throw new Error(message('This environment is already running.', '이미 실행 중인 환경입니다.'));
        const options = await request(base + '/launch-options?view=summary');
        const presetId = options.selectedPresetId || options.data?.selectedPresetId;
        if (!validId(presetId)) throw new Error(message('Choose a saved launch preset in Launcher.', '런처에서 저장된 실행 프리셋을 선택하세요.'));
        body = { presetId };
      } else {
        const expectedRunId = environment.runtime?.id || environment.ownedRunId;
        if (!runtime?.owned || !validId(runtime.id) || !validId(expectedRunId) || runtime.id !== expectedRunId)
          throw new Error(message('The launch session changed. Refresh Home and try again.', '실행 세션이 바뀌었습니다. 홈을 새로 불러온 뒤 다시 시도하세요.'));
        if (!liveStates.has(runtime.state) || runtime.state === 'stopping')
          throw new Error(message('This launch session is not ready for that action.', '현재 실행 세션에서는 이 작업을 할 수 없습니다.'));
        body = { runId: runtime.id };
      }
      const result = await request(base + '/runtime/' + action + '?view=summary', body);
      if (!disposed) await onRefresh(result);
      return true;
    } catch (error) {
      if (!disposed && error.name !== 'AbortError') onError(error.message);
      return false;
    } finally { busy = false; }
  }
  function openChatDraft(text, target = 'both', room = '') {
    if (disposed || typeof text !== 'string' || !text.trim() || text.length > 2000
      || !['codex', 'claude', 'both'].includes(target) || room && !validId(room)) return false;
    try {
      const token = tokenFactory();
      if (!validId(token) || !storage) throw new Error('storage');
      storage.setItem(handoffKey(token), JSON.stringify({ version: 1, text: text.trim(), target, room, createdAt: Date.now() }));
      navigate('synavique', 'chat?' + new URLSearchParams({ homeDraft: token, ...(room ? { room } : {}) }));
      return true;
    } catch {
      onError(message('The draft could not be transferred. Keep the text and open SYNAVIQUE.', '초안을 전달하지 못했습니다. 내용을 보존한 채 SYNAVIQUE를 열어주세요.'));
      return false;
    }
  }
  function openConversation(room) {
    if (disposed || !validId(typeof room === 'string' ? room : room?.id)) return false;
    navigate('synavique', 'chat?' + new URLSearchParams({ room: typeof room === 'string' ? room : room.id }));
    return true;
  }
  function dispose() { disposed = true; controller.abort(); }
  return { executeEnvironment, openChatDraft, openConversation, dispose, isBusy: () => busy };
}
