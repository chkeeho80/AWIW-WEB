import { registerMessages, t } from '../shared/i18n.js';
import { engineDown, engineOfScreen, engineState, watchEngine } from './comfy-engine.js';
import { escapeHtml } from '../shared/html-escape.js';
import { appRequest } from '../shared/app-request.js';

registerMessages('comfyOffNotice', {
  en: { off: 'ComfyUI is off', on: 'Switch on', starting: 'Switching ComfyUI on…', seconds: '{seconds} s', failed: 'ComfyUI did not come on', slow: 'This is taking much longer than usual', launcher: 'Check in Launcher →' },
  ko: { off: 'ComfyUI가 꺼져 있어요', on: '켜기', starting: 'ComfyUI를 켜는 중…', seconds: '{seconds}초', failed: 'ComfyUI가 켜지지 않았어요', slow: '평소보다 훨씬 오래 걸려요', launcher: '런처에서 확인 →' },
});

const tr = key => t('comfyOffNotice.' + key);
const esc = escapeHtml;
// The screens whose composer needs ComfyUI running. Voice runs on its own. Edit › AI edit keeps its make
// button in the settings column, so there the line stands just above it instead of under a floating composer.
const ROUTES = /^#?(?:composer\/(?:image|video|motion|music|character-studio)|edit\/image)(?:[/?]|$)/;
const DOCKS = '.ci-v2-dock,.cv-prompt-dock-wrap,.cm-dock,.cmo-dock,.cs-stage-dock';
const EDIT_DOCK = '.image-editor-workspace .ie-generation-dock';
const SOURCES = { 'composer/image': 'image', 'composer/video': 'video', 'composer/motion': 'motion', 'composer/music': 'music', 'composer/character-studio': 'character', 'edit/image': 'edit-image' };
const POWER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v8M6.3 6.8a8 8 0 1 0 11.4 0"/></svg>';

// One line under the composer, centred on it, while the ComfyUI the screen makes with is off.
// It is the only off message: composers draw none of their own. It lives outside every composer
// so nothing a composer adds can run into it; it switches ComfyUI on with the setup chosen in
// Launcher and sends to Launcher only when that fails.
export function createComfyOffNotice({ doc = document, fetchImpl = globalThis.fetch, navigate = () => {}, refreshStatus = () => {} } = {}) {
  const root = doc.documentElement, win = doc.defaultView;
  let status = null, phase = 'off', began = 0, epoch = 0, watch = null, keeper = null, node = null, shownFor = '';
  const source = () => SOURCES[/^#?([a-z]+\/[a-z-]+)/.exec(win?.location.hash || '')?.[1] || ''] || '';
  // The ComfyUI this screen makes with (the shell's default until the screen says), shown while it cannot take work.
  const screenEngine = () => { const own = engineOfScreen(source()); return own !== null ? own : String(status?.environmentId || ''); };
  const environmentId = () => { const id = screenEngine(); return id && engineDown(id) ? id : ''; };
  const api = async (path, body, target = environmentId()) => {
    return appRequest('/api/comfy/environments/' + encodeURIComponent(target) + '/' + path, { body: body || undefined, cache: 'no-store', fetcher: fetchImpl, fallback: tr('failed') });
  };
  const shown = selector => [...(doc.querySelector('#main')?.querySelectorAll(selector) || [])].find(item => item.getClientRects().length);
  const dock = () => shown(DOCKS);
  // Before any work exists a screen shows its start page and no composer; the line then closes that page.
  const place = () => {
    const edit = shown(EDIT_DOCK); if (edit) return { host: edit.parentElement, before: edit, start: false, inline: true };
    const item = dock(); if (item) return { host: item.offsetParent || item.parentElement, start: false };
    const page = shown('[data-composer-start]'); return page ? { host: page, start: true } : null;
  };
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
    node.classList.toggle('is-start', target.start); node.classList.toggle('is-inline', !!target.inline);
    if (target.before ? node.nextElementSibling !== target.before : node.parentElement !== target.host) { target.host.insertBefore(node, target.before || null); paint(); }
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
        // Running is not yet answering: the shell's health read says ready, and the line goes then.
        if (state === 'running') { stopWatch(); refreshStatus(); }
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
    if (!environmentId()) { if (!watch) { epoch++; phase = 'off'; } shownFor = ''; keeper?.disconnect(); keeper = null; hide(); return; }
    if (!wasOff && !watch) { phase = engineState(environmentId()) === 'failed' ? 'failed' : 'off'; paint(); }
    // Composers draw themselves after a route change; keep the line attached while ComfyUI is off.
    if (!keeper && win?.MutationObserver) {
      // Follow the screen as it draws: the line re-attaches in the same frame the composer appears or redraws.
      let queued = false;
      keeper = new win.MutationObserver(() => { if (!queued) { queued = true; queueMicrotask(() => { queued = false; sync(); }); } });
      keeper.observe(doc.querySelector('#main') || doc.body, { childList: true, subtree: true });
    }
    sync();
  }
  function update(next) {
    const wasOff = Boolean(environmentId());
    status = next;
    settle(wasOff);
  }
  // Every change of state, from the shell's watch or a screen's server answer, reaches the line here.
  let shownState = '';
  const unwatch = watchEngine(() => {
    const id = environmentId(), state = engineState(screenEngine()), wasOff = shownState !== '' && shownState !== 'ready';
    if (id && state === 'starting' && phase !== 'starting') void noticeStarting(id);
    shownState = state; settle(wasOff);
  });
  const onRoute = () => { const wasOff = Boolean(environmentId()); settle(wasOff); };
  const language = () => paint();
  win?.addEventListener('hashchange', onRoute); win?.addEventListener('awiw:languagechange', language);
  return {
    update, sync,
    dispose() { epoch++; stopWatch(); keeper?.disconnect(); hide(); win?.removeEventListener('hashchange', onRoute); win?.removeEventListener('awiw:languagechange', language); unwatch(); },
  };
}
