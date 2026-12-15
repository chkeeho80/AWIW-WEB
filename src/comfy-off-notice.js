import { registerMessages, t } from './i18n.js';

registerMessages('comfyOffNotice', {
  en: { off: 'ComfyUI is off', on: 'Switch on', starting: 'Switching ComfyUI on…', seconds: '{seconds} s', failed: 'ComfyUI did not come on', slow: 'This is taking much longer than usual', launcher: 'Check in Launcher →' },
  ko: { off: 'ComfyUI가 꺼져 있어요', on: '켜기', starting: 'ComfyUI를 켜는 중…', seconds: '{seconds}초', failed: 'ComfyUI가 켜지지 않았어요', slow: '평소보다 훨씬 오래 걸려요', launcher: '런처에서 확인 →' },
});

const tr = key => t('comfyOffNotice.' + key);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
// The make screens whose composer needs ComfyUI running. Voice runs on its own.
const ROUTES = /^#?composer\/(?:image|video|motion|music|character-studio)(?:[/?]|$)/;
const DOCKS = '.ci-v2-dock,.cv-prompt-dock-wrap,.cm-dock,.cmo-dock,.cs-stage-dock';
const SOURCES = { image: 'image', video: 'video', motion: 'motion', music: 'music', 'character-studio': 'character' };
const REPORT = 'awiw:comfy-environment', ONLINE = 'awiw:comfy-online';
const events = () => typeof globalThis.dispatchEvent === 'function' && typeof globalThis.CustomEvent === 'function';

// A composer says whether the ComfyUI it makes with is off, the moment its own read tells it.
// The line follows that report, so it shows for whichever ComfyUI the screen uses and never waits.
export function reportComfyEnvironment(source, environmentId, offline) {
  if (events()) globalThis.dispatchEvent(new CustomEvent(REPORT, { detail: { source, environmentId: String(environmentId || ''), offline: Boolean(offline) } }));
}
// Called with the ComfyUI id once it is on again, so a screen can read its catalog at once.
export function onComfyOnline(handler) {
  if (!events()) return () => {};
  const listener = event => handler(String(event.detail?.environmentId || ''));
  globalThis.addEventListener(ONLINE, listener);
  return () => globalThis.removeEventListener(ONLINE, listener);
}
const POWER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v8M6.3 6.8a8 8 0 1 0 11.4 0"/></svg>';

// One line under the composer, centred on it, while the ComfyUI the screen makes with is off.
// It is the only off message: composers draw none of their own. It lives outside every composer
// so nothing a composer adds can run into it; it switches ComfyUI on with the setup chosen in
// Launcher and sends to Launcher only when that fails.
export function createComfyOffNotice({ doc = document, fetchImpl = globalThis.fetch, navigate = () => {}, refreshStatus = () => {} } = {}) {
  const root = doc.documentElement, win = doc.defaultView;
  let status = null, phase = 'off', began = 0, epoch = 0, watch = null, keeper = null, node = null, shownFor = '';
  const reports = new Map();
  const source = () => SOURCES[/^#?composer\/([a-z-]+)/.exec(win?.location.hash || '')?.[1] || ''] || '';
  // The screen's own report wins; until it has one, the shell's watch of the default ComfyUI stands in.
  const environmentId = () => {
    const report = reports.get(source());
    if (report) return report.offline ? report.environmentId : '';
    return status?.status === 'offline' ? String(status.environmentId || '') : '';
  };
  // Said once per coming-on, whether the line's own watch or the shell's notices it first.
  let announced = { id: '', at: 0 };
  const announce = id => {
    if (!id || !events() || (announced.id === id && Date.now() - announced.at < 10000)) return;
    announced = { id, at: Date.now() };
    // Screens not open just now still hold their last 'off'; it no longer stands.
    for (const report of reports.values()) if (report.environmentId === id) report.offline = false;
    globalThis.dispatchEvent(new CustomEvent(ONLINE, { detail: { environmentId: id } }));
  };
  const api = async (path, body, target = environmentId()) => {
    const response = await fetchImpl('/api/comfy/environments/' + encodeURIComponent(target) + '/' + path, { method: body ? 'POST' : 'GET', cache: 'no-store', headers: body ? { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' } : {}, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error?.message || tr('failed'));
    return data;
  };
  const shown = selector => [...(doc.querySelector('#main')?.querySelectorAll(selector) || [])].find(item => item.getClientRects().length);
  const dock = () => shown(DOCKS);
  // Before any work exists a screen shows its start page and no composer; the line then closes that page.
  const place = () => { const item = dock(); if (item) return { host: item.offsetParent || item.parentElement, start: false }; const page = shown('[data-composer-start]'); return page ? { host: page, start: true } : null; };
  function stopWatch() { clearInterval(watch); watch = null; }
  function paint() {
    if (!node) return;
    node.dataset.phase = phase;
    const seconds = Math.max(0, Math.round((Date.now() - began) / 1000));
    node.innerHTML = phase === 'starting'
      ? `<i aria-hidden="true"></i><span role="status">${esc(tr('starting'))}</span><em>${esc(tr('seconds').replace('{seconds}', seconds))}</em>`
      : phase === 'failed' || phase === 'slow'
        ? `<i aria-hidden="true"></i><span role="status">${esc(tr(phase))}</span><span class="comfy-off-sep" aria-hidden="true"></span><button type="button" data-comfy-off="launcher">${esc(tr('launcher'))}</button>`
        : `<i aria-hidden="true"></i><span role="status">${esc(tr('off'))}</span><span class="comfy-off-sep" aria-hidden="true"></span><button type="button" data-comfy-off="start">${POWER}${esc(tr('on'))}</button>`;
  }
  // The composer steps up while the line shows and back down after; the CSS holds the end place.
  const still = () => win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches && root.dataset.motion !== 'full';
  const glide = (from, to) => { const item = dock(); if (item?.animate && !still()) item.animate([{ translate: from }, { translate: to }], { duration: 500, easing: 'cubic-bezier(.2,.8,.2,1)' }); };
  function hide() {
    node?.remove();
    if (root.dataset.comfyOffNotice) { delete root.dataset.comfyOffNotice; glide('0 -42px', '0 0'); }
  }
  function sync() {
    const id = environmentId(), here = id && ROUTES.test(win?.location.hash || ''), target = here ? place() : null;
    if (!here) { hide(); return; }
    // A screen redrawing its composer has no place for a moment: keep the lift and wait for it.
    if (!target) return;
    if (!node) {
      node = doc.createElement('div'); node.className = 'comfy-off-notice';
      node.addEventListener('click', event => {
        const action = event.target.closest('[data-comfy-off]')?.dataset.comfyOff;
        if (action === 'start') void start(); else if (action === 'launcher') navigate('comfy', 'launcher');
      });
    }
    node.classList.toggle('is-start', target.start);
    if (node.parentElement !== target.host) { target.host.appendChild(node); paint(); }
    if (!root.dataset.comfyOffNotice) { root.dataset.comfyOffNotice = 'true'; glide('0 0', '0 -42px'); }
    if (shownFor !== id) { shownFor = id; void noticeStarting(id); }
  }
  // ComfyUI may already be coming on, from Launcher or with the app.
  async function noticeStarting(id) {
    try {
      const snapshot = await api('runtime'); const state = snapshot?.runtime?.state;
      if (environmentId() === id && phase === 'off' && (state === 'starting' || state === 'starting-slow')) begin(Date.parse(snapshot.runtime.startedAt) || Date.now(), id);
    } catch { /* the line stays as it is */ }
  }
  function begin(at = Date.now(), id = environmentId()) {
    const own = ++epoch; phase = 'starting'; began = at; paint(); stopWatch();
    let busy = false;
    watch = setInterval(async () => {
      if (own !== epoch) { clearInterval(watch); return; }
      if (busy) return; busy = true;
      try {
        paint();
        let snapshot = null; try { snapshot = await api('runtime', undefined, id); } catch { /* the next look tries again */ }
        if (own !== epoch) return;
        const state = snapshot?.runtime?.state, seconds = (Date.now() - began) / 1000;
        if (state === 'running') { stopWatch(); refreshStatus(); announce(id); }
        else if (state === 'failed' || (state === 'stopped' && seconds > 4)) { stopWatch(); phase = 'failed'; paint(); }
        else if (seconds > 300) { stopWatch(); phase = 'slow'; paint(); }
      } finally { busy = false; }
    }, 1000);
  }
  async function start() {
    const id = environmentId();
    if (phase === 'starting' || !id) return;
    const own = ++epoch; phase = 'starting'; began = Date.now(); paint();
    try {
      const options = await api('launch-options', undefined, id);
      const plan = await api('launch-options/preview', { config: options.config }, id);
      if (own !== epoch) return;
      await api('runtime/start', { config: plan.config, presetId: options.selectedPresetId }, id);
      if (own === epoch) begin(began, id);
    } catch { if (own === epoch) { stopWatch(); phase = 'failed'; paint(); } }
  }
  function settle(wasOff) {
    if (!environmentId()) { if (!watch) { epoch++; phase = 'off'; } shownFor = ''; clearInterval(keeper); keeper = null; hide(); return; }
    if (!wasOff && !watch) { phase = 'off'; paint(); }
    // Composers draw themselves after a route change; keep the line attached while ComfyUI is off.
    if (!keeper) keeper = setInterval(sync, 200);
    sync();
  }
  function update(next) {
    const wasOff = Boolean(environmentId()), before = status;
    status = next;
    if (before?.status === 'offline' && next?.status === 'online') announce(String(next.environmentId || ''));
    settle(wasOff);
  }
  const onReport = event => {
    const detail = event.detail || {}; if (!detail.source) return;
    const wasOff = Boolean(environmentId());
    reports.set(detail.source, { environmentId: String(detail.environmentId || ''), offline: Boolean(detail.offline && detail.environmentId) });
    settle(wasOff);
  };
  const onRoute = () => { const wasOff = Boolean(environmentId()); settle(wasOff); setTimeout(sync, 400); };
  const language = () => paint();
  win?.addEventListener('hashchange', onRoute); win?.addEventListener('awiw:languagechange', language); win?.addEventListener(REPORT, onReport);
  return {
    update, sync,
    dispose() { epoch++; stopWatch(); clearInterval(keeper); hide(); win?.removeEventListener('hashchange', onRoute); win?.removeEventListener('awiw:languagechange', language); win?.removeEventListener(REPORT, onReport); },
  };
}
