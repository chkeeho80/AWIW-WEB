import {sharedLiveFetch} from './shared-live-fetch.js';
import { registerMessages, t } from '../shared/i18n.js';
import { iconPath } from './icons.js';
import { newComposerEnvironment } from '../shared/composer-execution-environment.js';
import { builtinPreparationHint, readBuiltinPreparation } from './comfy-preparation.js';
import { engineState, engineStateOfRow, publishEnvironments, reportEngine, watchEngine } from './comfy-engine.js';

registerMessages('comfyStatus', {
  en: { title: 'ComfyUI', online: 'Online', offline: 'Offline', unknown: 'No registered environment', checking: 'Checking connection', stale: 'Waiting to refresh', unavailable: 'Status unavailable', open: 'Open ComfyUI Launcher · {status}' },
  ko: { title: 'ComfyUI', online: '연결됨', offline: '연결 끊김', unknown: '등록된 환경 없음', checking: '연결 확인 중', stale: '상태 갱신 대기', unavailable: '상태 확인 불가', open: 'ComfyUI 런처 열기 · {status}' },
});

const mounted = new WeakMap();
const tr = key => t('comfyStatus.' + key);

// The shell mounts one observer. Route changes never start or own a poller.
export function createComfyStatus({ element, environmentId = '', fetchImpl = globalThis.fetch, intervalMs = 5000, offlineIntervalMs = 15000, maxIntervalMs = 60000, timeoutMs = 8000, autoDiscover = true, fast = () => false, startingIntervalMs = 2000, onChange = () => {} } = {}) {
  if (!element?.ownerDocument) throw new TypeError('ComfyUI status needs a sidebar element.');
  mounted.get(element)?.dispose();
  const doc = element.ownerDocument, win = doc.defaultView;
  let selected = String(environmentId || ''), environmentName = '', status = 'unknown', reason = selected ? 'checking' : 'unknown', checkedAt = null, preparation = null;
  let followRuntime = autoDiscover && !selected;
  let discovering = followRuntime, disposed = false, revision = 0, failures = 0, timer = null, request = null, published = '';
  element.classList.add('comfy-status');
  element.innerHTML = `<a class="comfy-status-link" href="#comfy/launcher"><span class="comfy-status-icon" style="--comfy-status-icon:url('${iconPath('plug-zap')}')" aria-hidden="true"></span><span class="comfy-status-copy"><strong data-comfy-status-title></strong><small data-comfy-status-text role="status" aria-live="polite"></small></span></a>`;
  const link = element.querySelector('a'), title = element.querySelector('[data-comfy-status-title]'), text = element.querySelector('[data-comfy-status-text]');
  const snapshot = () => ({ environmentId: selected, environmentName, status, checkedAt, ...(preparation ? { preparation: { ...preparation } } : {}) });
  function paint(notify = true) {
    if (disposed) return;
    const setup = status === 'unknown' && preparation ? builtinPreparationHint(preparation) : null;
    const label = setup?.title || tr(status === 'unknown' ? reason : status);
    element.dataset.state = status; element.dataset.environmentId = selected;
    element.dataset.preparation = preparation?.status || '';
    title.textContent = tr('title'); text.textContent = label;
    const description = t('comfyStatus.open', { status: [environmentName, label, setup?.stage].filter(Boolean).join(' · ') });
    link.setAttribute('aria-label', description); link.setAttribute('title', description);
    const signature = JSON.stringify(snapshot());
    if (notify && signature !== published) { published = signature; try { onChange(snapshot()); } catch { /* A shell observer cannot stop status polling. */ } }
  }
  function cancelRequest() {
    const previous = request; request = null;
    if (previous) { clearTimeout(previous.deadline); previous.controller.abort(); }
  }
  function schedule() {
    clearTimeout(timer); timer = null;
    if (disposed || doc.hidden || !selected && !discovering) return;
    // A starting engine is watched closely; a make screen waiting on a stopped one hears it come on within seconds.
    const delay = engineState(selected) === 'starting' ? startingIntervalMs : status === 'online' || fast() ? intervalMs
      : Math.min(maxIntervalMs, offlineIntervalMs * 2 ** Math.min(Math.max(0, failures - 1), 5));
    timer = setTimeout(() => { timer = null; void refresh(); }, delay); timer?.unref?.();
  }
  async function readJson(path, controller) {
    const response = await sharedLiveFetch(fetchImpl,path, { method: 'GET', signal: controller.signal, cache: 'no-store' });
    if (!response.ok) throw Object.assign(new Error('ComfyUI status unavailable'), { status: response.status });
    return response.json();
  }
  async function probe(record) {
    const current = () => !disposed && !doc.hidden && revision === record.revision && request === record && !record.controller.signal.aborted;
    if (followRuntime || !selected && discovering) {
      const data = await readJson('/api/comfy/environments', record.controller);
      if (!current()) return;
      if (!Array.isArray(data?.items)) throw new Error('Invalid environment list');
      publishEnvironments(data);
      const rows = data.items.filter(item => typeof item?.id === 'string' && item.id);
      const choice = newComposerEnvironment(rows);
      const first = rows.find(item => item.id === choice.environmentId);
      if (!first) { selected = ''; environmentName = ''; checkedAt = null; preparation = readBuiltinPreparation(data.builtin); status = 'unknown'; reason = 'unknown'; failures = 0; discovering = followRuntime; paint(); return; }
      preparation = null; selected = first.id; environmentName = String(first.name || ''); discovering = false;
      // The common catalog already contains a fresh, bounded endpoint health
      // observation. Follow it on every poll rather than pinning the shell to
      // whichever saved default happened to exist when the app was mounted.
      if (['ready', 'offline'].includes(first.runtimeState) && typeof first.runtimeCheckedAt === 'string' && Number.isFinite(Date.parse(first.runtimeCheckedAt))) {
        status = first.runtimeState === 'ready' ? 'online' : 'offline'; checkedAt = first.runtimeCheckedAt; reason = status; failures = status === 'online' ? 0 : failures + 1; paint(); return;
      }
      reason = 'checking'; paint();
    }
    if (!selected || !current()) return;
    const id = selected, data = await readJson(`/api/comfy/environments/${encodeURIComponent(id)}/health`, record.controller);
    if (!current() || selected !== id) return;
    if (data?.environmentId !== id || !['online', 'offline'].includes(data.status) || typeof data.checkedAt !== 'string' || !Number.isFinite(Date.parse(data.checkedAt))) throw new Error('Invalid health observation');
    reportEngine(id, engineStateOfRow(data));
    status = data.status; checkedAt = data.checkedAt; reason = status; failures = status === 'online' ? 0 : failures + 1; paint();
  }
  function refresh() {
    if (disposed || doc.hidden || !selected && !discovering) return Promise.resolve(snapshot());
    if (request) return request.promise;
    clearTimeout(timer); timer = null;
    const EventController = win?.AbortController || globalThis.AbortController;
    const record = { controller: new EventController(), revision, deadline: null, promise: null }; request = record;
    const aborted = new Promise((_, reject) => record.controller.signal.addEventListener('abort', () => reject(new Error('Status request aborted')), { once: true }));
    record.deadline = setTimeout(() => record.controller.abort(), timeoutMs); record.deadline?.unref?.();
    // The timeout also releases a fetch implementation that ignores abort.
    record.promise = Promise.race([probe(record), aborted]).catch(error => {
      if (disposed || doc.hidden || revision !== record.revision || request !== record) return;
      preparation = null; status = 'unknown'; reason = error.status === 404 ? 'unknown' : 'unavailable'; checkedAt = null; failures++; paint();
    }).finally(() => {
      clearTimeout(record.deadline);
      if (request === record) { request = null; schedule(); }
    }).then(snapshot);
    return record.promise;
  }
  function setEnvironment(id, name = '', { followDefault = false } = {}) {
    if (disposed) return Promise.resolve(snapshot());
    const next = String(id || ''), nextFollowRuntime = Boolean(followDefault && autoDiscover);
    if (!next) {
      revision++; cancelRequest(); clearTimeout(timer); timer = null; discovering = Boolean(followDefault && autoDiscover); followRuntime = discovering;
      selected = ''; environmentName = ''; preparation = null; status = 'unknown'; reason = 'unknown'; checkedAt = null; failures = 0; paint();
      return discovering ? refresh() : Promise.resolve(snapshot());
    }
    if (next === selected) {
      if (followRuntime !== nextFollowRuntime) {
        revision++; cancelRequest(); clearTimeout(timer); timer = null; followRuntime = nextFollowRuntime; discovering = false;
        preparation = null; status = 'unknown'; reason = 'checking'; checkedAt = null; failures = 0;
      }
      if (name && environmentName !== name) environmentName = String(name);
      paint();return refresh();
    }
    revision++; cancelRequest(); clearTimeout(timer); timer = null; discovering = false;
    followRuntime = nextFollowRuntime;
    preparation = null; selected = next; environmentName = String(name || ''); status = 'unknown'; reason = next ? 'checking' : 'unknown'; checkedAt = null; failures = 0; paint();
    return refresh();
  }
  function visibility() {
    revision++; cancelRequest(); clearTimeout(timer); timer = null;
    if (selected) { status = 'unknown'; reason = doc.hidden ? 'stale' : 'checking'; checkedAt = null; paint(); }
    if (!doc.hidden) void refresh();
  }
  const language = () => paint(false);
  const control = { setEnvironment, refresh, getEnvironment: () => selected, getStatus: snapshot,
    dispose() {
      if (disposed) return;
      disposed = true; revision++; clearTimeout(timer); timer = null; cancelRequest();
      unwatch(); doc.removeEventListener('visibilitychange', visibility); win?.removeEventListener('awiw:languagechange', language);
      if (mounted.get(element) === control) mounted.delete(element);
    },
  };
  // A screen that heard otherwise from the server: read again now instead of at the next turn.
  const unwatch = watchEngine((id, state) => { if (id === selected && (state === 'ready') !== (status === 'online') && !request) void refresh(); });
  mounted.set(element, control); doc.addEventListener('visibilitychange', visibility); win?.addEventListener('awiw:languagechange', language);
  paint(false); void refresh();
  return control;
}
