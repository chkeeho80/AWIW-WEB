import { getLocale } from './i18n.js';
import { isMotionReduced } from './motion.js';

const activeStates = new Set(['preparing', 'ready', 'applying']);
const knownStates = new Set(['idle', 'checking', 'available', 'current', 'unsupported', 'error', 'preparing', 'ready', 'applying', 'succeeded', 'rolled-back', 'failed']);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Shared by the Settings page and the sidebar. Navigating between workspaces
// never starts another updater or resubmits an update whose response was lost.
export function createAppUpdates({ escapeHtml = escape, fetchImpl = (...args) => fetch(...args), locale = getLocale,
  onChange = () => {}, intervalMs = 2500, backgroundMs = 6 * 60 * 60 * 1000, requestTimeoutMs = 10000,
  reconnectTimeoutMs = 15 * 60 * 1000, uuid = () => crypto.randomUUID(), now = () => Date.now() } = {}) {
  const esc = value => escapeHtml(String(value ?? ''));
  const tr = (en, ko) => locale() === 'ko' ? ko : en;
  let root = null, snapshot = null, error = '', loading = false, applying = false, recovering = false;
  let disposed = false, started = false, timer, inFlight = null, reconnectUntil = 0, pendingRequest = null, rememberedFocus = '', lastCheckAttempt = null, recoveryExpired = false;
  const controllers = new Set();
  const busy = () => loading || applying || recovering || activeStates.has(snapshot?.status) || snapshot?.status === 'checking';
  const available = () => snapshot?.available === true && !!snapshot?.release;
  const savePending = value => {
    pendingRequest = value;
    try { if (value) sessionStorage.setItem('awiw.app-update-request', JSON.stringify(value)); else sessionStorage.removeItem('awiw.app-update-request'); } catch {}
  };
  try {
    const saved = JSON.parse(globalThis.sessionStorage?.getItem('awiw.app-update-request') || 'null');
    if (saved && typeof saved.requestId === 'string' && typeof saved.version === 'string' && Number.isFinite(saved.startedAt)) pendingRequest = saved;
  } catch {}

  function accept(value) {
    const next = value?.snapshot || value?.data || value;
    if (!next || !knownStates.has(next.status) || !next.current || typeof next.current.version !== 'string') {
      throw new Error(tr('Update status could not be read. Check the status before trying again.', '업데이트 상태를 읽을 수 없습니다. 다시 실행하기 전에 상태를 확인하세요.'));
    }
    snapshot = next;
    if (['succeeded', 'rolled-back', 'failed'].includes(next.status)) { recovering = false; applying = false; recoveryExpired = false; savePending(null); }
    else if (pendingRequest && !activeStates.has(next.status) && next.status !== 'checking') {
      // A fresh state can report that no request was accepted. Do not submit
      // the uncertain operation again automatically or silently choose an ID.
      recovering = false; applying = false;
    }
    onChange(snapshot);
    return next;
  }
  async function request(path, body) {
    const controller = new AbortController(); controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
    try {
      const response = await fetchImpl('/api/app/updates' + path, { cache: 'no-store', signal: controller.signal,
        ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) }) });
      let data; try { data = await response.json(); } catch { data = null; }
      if (!response.ok) throw Object.assign(new Error(data?.error?.message || tr('The update request could not be completed.', '업데이트 요청을 처리하지 못했습니다.')), { status: response.status, code: data?.error?.code });
      return data;
    } finally { clearTimeout(timeout); controllers.delete(controller); }
  }
  function statusLabel() {
    if (recovering) return tr('Reconnecting to AWIW…', 'AWIW에 다시 연결하는 중…');
    if (loading && !snapshot) return tr('Reading update status…', '업데이트 상태 확인 중…');
    if (loading) return tr('Checking for updates…', '새 버전 확인 중…');
    const labels = {
      idle: ['Ready to check', '확인 준비됨'], checking: ['Checking for updates…', '새 버전 확인 중…'],
      available: ['New version available', '새 버전이 있습니다'], current: ['You’re up to date', '최신 버전입니다'],
      unsupported: ['Update unavailable', '업데이트를 사용할 수 없음'], error: ['Could not check for updates', '업데이트 확인 불가'],
      preparing: ['Preparing update…', '업데이트 준비 중…'], ready: ['Preparing to restart…', '재시작 준비 중…'],
      applying: ['Updating AWIW…', 'AWIW 업데이트 중…'], succeeded: ['Update complete', '업데이트 완료'],
      'rolled-back': ['Previous version restored', '이전 버전으로 복구됨'], failed: ['Update needs attention', '업데이트 확인 필요'],
    };
    return tr(...(labels[snapshot?.status] || labels.idle));
  }
  function progressMarkup() {
    const operation = snapshot?.operation, progress = operation?.progress;
    let percent = Number.isFinite(progress?.percent) ? progress.percent : Number.isFinite(progress?.completed) && Number.isFinite(progress?.total) && progress.total > 0 ? progress.completed / progress.total * 100 : null;
    percent = percent === null ? null : Math.min(100, Math.max(0, percent));
    const phases = { download: ['Downloading update', '업데이트 다운로드 중'], downloading: ['Downloading update', '업데이트 다운로드 중'], verify: ['Verifying files', '파일 확인 중'], verifying: ['Verifying files', '파일 확인 중'], dependencies: ['Preparing app packages', '앱 실행 패키지 준비 중'], applying: ['Applying update', '업데이트 적용 중'], restarting: ['Restarting AWIW', 'AWIW 재시작 중'], rollback: ['Restoring previous version', '이전 버전 복구 중'], health: ['Checking the updated app', '업데이트한 앱 확인 중'] };
    Object.assign(phases, {
      'checking-source': ['Checking the installed files', '현재 설치 파일 확인 중'],
      'validating-archive': ['Verifying update files', '업데이트 파일 검증 중'],
      'preparing-dependencies': ['Preparing app packages', '앱 실행 패키지 준비 중'],
      'checking-startup': ['Testing the prepared version', '준비한 버전의 시작·종료 검사 중'],
      replacing: ['Applying update files', '업데이트 파일 적용 중'],
      starting: ['Checking the updated app', '새 버전 기동 확인 중'],
      restoring: ['Restoring connections and owned sessions', '기존 연결과 소유 세션 복구 중'],
      'rolling-back': ['Restoring the previous version', '이전 버전으로 복구 중'],
    });
    const phase = phases[operation?.phase];
    return `<div class="app-update-progress" role="status"><p>${phase ? tr(...phase) : statusLabel()}</p><div class="app-update-track" role="progressbar" aria-label="${esc(tr('Update progress', '업데이트 진행 상태'))}" ${percent === null ? '' : `aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(percent)}"`} data-indeterminate="${percent === null}"><span style="width:${percent === null ? 35 : percent}%"></span></div>${percent === null ? `<small>${tr('This stage does not provide a percentage.', '현재 단계는 진행률을 제공하지 않습니다.')}</small>` : `<small>${Math.floor(percent)}%</small>`}</div>`;
  }
  function render() {
    const release = snapshot?.release, blocked = Array.isArray(snapshot?.blockers) ? snapshot.blockers : [];
    const runtime = snapshot?.runtime, owned = runtime?.shutdownEffects?.ownedComfy || [];
    const canApply = available() && snapshot?.canApply === true && !busy() && !error && !(runtime?.activeTaskCount > 0);
    const date = release?.publishedAt && Number.isFinite(Date.parse(release.publishedAt)) ? new Date(release.publishedAt).toLocaleDateString(locale() === 'ko' ? 'ko-KR' : 'en-US') : '';
    const serverError = snapshot?.error?.message || '';
    return `<section class="settings-workspace settings-updates-workspace">
      <header class="studio-heading settings-studio-heading"><div><span class="studio-kicker">${tr('Settings / Updates', '설정 / 업데이트')}</span><h1>${tr('AWIW updates', 'AWIW 업데이트')}</h1></div><p>${tr('See what’s new and update when you’re ready.', '새로운 내용을 확인하고 원할 때 업데이트하세요.')}</p></header>
      <div class="app-update-regions">
        <section class="settings-region app-update-summary" aria-labelledby="app-update-version-title">
          <header class="settings-region-header"><div class="settings-region-heading"><h2 id="app-update-version-title">${tr('Your AWIW', '내 AWIW')}</h2><p>${tr('App updates, separate from ComfyUI and model updates', 'ComfyUI·모델 업데이트와 구분되는 앱 업데이트')}</p></div></header>
          <div class="settings-region-body" data-update-summary-scroll>
            <div class="app-update-version"><span class="muted">${tr('Installed version', '설치된 버전')}</span><strong>${esc(snapshot?.current?.version || '—')}</strong>${snapshot?.current?.channel ? `<small>${snapshot.current.channel === 'preview' ? tr('Preview', '프리뷰') : tr('Stable', '정식')}</small>` : ''}</div>
            <p class="app-update-state" data-update-status role="status">${esc(statusLabel())}</p>
            ${release ? `<div class="app-update-next"><span>${tr('Available version', '새 버전')}</span><strong>${esc(release.version)}</strong>${release.prerelease ? `<small>${tr('Preview release', '프리뷰 릴리즈')}</small>` : ''}${date ? `<small>${esc(date)}</small>` : ''}</div>` : ''}
            ${error || serverError ? `<p class="notice warning" role="alert">${esc(error || serverError)}</p>` : ''}
            ${snapshot?.operation?.recovery?.pending ? `<p class="notice warning" role="status">${tr('The app version was applied, but some connections or owned sessions still need recovery. Check their status before starting work.', '앱 버전은 적용됐지만 일부 연결이나 소유 세션 복구를 더 확인해야 합니다. 작업 전에 해당 상태를 확인해 주세요.')}</p>` : ''}
            ${blocked.length ? `<ul class="app-update-blockers">${blocked.map(item => `<li>${esc(item.message || item.code)}</li>`).join('')}</ul>` : ''}
            ${runtime?.activeTaskCount > 0 ? `<p class="notice">${tr('Active work is still running. Update after it finishes.', '진행 중인 작업이 있습니다. 작업이 끝난 뒤 업데이트할 수 있어요.')}</p>` : ''}
            ${busy() ? progressMarkup() : ''}
            <div class="app-update-safety"><h3>${tr('Your work stays here', '내 작업은 그대로')}</h3><p>${tr('Your assets, projects, models, settings and connections are kept. Save open edits before updating.', '자산·작품·모델·설정·연결은 보존합니다. 업데이트 전에 편집 중인 내용을 저장해 주세요.')}</p><p>${tr('Updating briefly restarts AWIW. The current page stays open while it reconnects.', '적용할 때 AWIW가 잠시 재시작됩니다. 현재 페이지에서 다시 연결되기를 기다립니다.')}</p>${owned.length ? `<p>${tr('AWIW’s own Comfy sessions will also restart:', 'AWIW에서 실행한 Comfy도 함께 재시작합니다:')} ${owned.map(item => esc(typeof item === 'string' ? item : item.name || 'ComfyUI')).join(', ')}</p>` : ''}</div>
          </div>
          <footer class="settings-form-actions app-update-actions"><button type="button" class="button" data-app-update="check" ${busy() ? 'disabled' : ''}>${tr('Check for updates', '업데이트 확인')}</button><button type="button" class="button primary" data-app-update="apply" ${canApply ? '' : 'disabled'}>${tr('Update and restart', '업데이트하고 다시 시작')}</button>${pendingRequest ? `<button type="button" class="button" data-app-update="refresh" ${loading || applying ? 'disabled' : ''}>${tr('Refresh update status', '진행 상태 새로고침')}</button>` : ''}${snapshot?.status === 'succeeded' ? `<button type="button" class="button" data-app-update="reload">${tr('Reload AWIW', 'AWIW 새로고침')}</button>` : ''}</footer>
        </section>
        <section class="settings-region app-update-notes" aria-labelledby="app-update-notes-title"><header class="settings-region-header"><div class="settings-region-heading"><h2 id="app-update-notes-title">${tr('Release notes', '릴리즈 노트')}</h2><p>${release ? esc(release.name || release.version) : tr('Changes in published AWIW releases', '배포된 AWIW 버전의 변경 내용')}</p></div></header><div class="settings-region-body" data-update-notes-scroll>${release?.notes ? `<div class="app-update-notes-copy">${esc(release.notes)}</div>` : `<div class="app-update-notes-empty"><h3>${tr('Everything in its time.', '새 소식은 이곳에서.')}</h3><p>${tr('When a release is available, its changes will appear here. You choose when to install it.', '새 버전이 있으면 변경 내용이 여기에 표시됩니다. 설치 시점은 직접 선택할 수 있어요.')}</p></div>`}</div></section>
      </div>
    </section>`;
  }
  function redraw() {
    if (!root?.isConnected) return;
    const active = root.ownerDocument.activeElement;
    const focused = root.contains(active) ? active?.dataset?.appUpdate : '';
    if (focused) rememberedFocus = focused;
    else if (active && active !== root.ownerDocument.body && active !== root) rememberedFocus = '';
    const scrolls = ['summary', 'notes'].map(name => [name, root.querySelector(`[data-update-${name}-scroll]`)?.scrollTop || 0]);
    root.innerHTML = render();
    for (const [name, value] of scrolls) { const element = root.querySelector(`[data-update-${name}-scroll]`); if (element) element.scrollTop = value; }
    if (rememberedFocus) root.querySelector(`[data-app-update="${rememberedFocus}"]`)?.focus();
  }
  function schedule() {
    clearTimeout(timer);
    if (disposed || !started) return;
    if (recoveryExpired) return;
    const delay = recovering || activeStates.has(snapshot?.status) || snapshot?.status === 'checking' ? intervalMs : root ? 15000 : backgroundMs;
    timer = setTimeout(() => void refresh(), delay);
  }
  function refresh() {
    if (disposed) return Promise.resolve();
    if (inFlight) return inFlight;
    if (loading) return Promise.resolve();
    inFlight = (async () => {
      loading = !snapshot; redraw();
      try {
        const result = await request(''); if (disposed) return; accept(result); error = '';
        if (pendingRequest && reconnectUntil && now() > reconnectUntil && activeStates.has(snapshot?.status)) {
          recoveryExpired = true;
          throw new Error(tr('Update completion has not been confirmed. Check the status; do not start another update while recovery is pending.', '업데이트 완료를 확인하지 못했습니다. 복구가 진행 중일 수 있으니 새 업데이트를 시작하지 말고 상태를 확인하세요.'));
        }
      } catch (reason) {
        if (!disposed && (!recovering || now() > reconnectUntil)) {
          if (pendingRequest && reconnectUntil && now() > reconnectUntil) recoveryExpired = true;
          error = reason.message || tr('AWIW is not responding. Check the status again.', 'AWIW가 응답하지 않습니다. 상태를 다시 확인하세요.'); recovering = false; applying = false;
        }
      } finally {
        loading = false; inFlight = null;
        if (!disposed) {
          redraw();
          const checkedAt = Date.parse(snapshot?.checkedAt);
          // An earlier failed check must not retry on every route/startup.
          // It can be checked again after the normal background interval.
          if (started && snapshot?.status === 'error' && lastCheckAttempt === null) lastCheckAttempt = now();
          const due = lastCheckAttempt === null || now() - lastCheckAttempt >= backgroundMs;
          const autoCheck = started && due && !busy() && (snapshot?.status === 'idle' && !snapshot.checkedAt || ['available', 'current'].includes(snapshot?.status) && Number.isFinite(checkedAt) && now() - checkedAt >= backgroundMs || snapshot?.status === 'error' && lastCheckAttempt !== null);
          if (autoCheck) void check(); else schedule();
        }
      }
    })();
    return inFlight;
  }
  async function check() {
    if (disposed || busy()) return;
    clearTimeout(timer); loading = true; error = ''; recoveryExpired = false; lastCheckAttempt = now(); redraw();
    try { const result = await request('/check', {}); if (!disposed) accept(result); }
    catch (reason) { if (!disposed) error = reason.message || tr('Updates could not be checked. Try again later.', '업데이트를 확인하지 못했습니다. 나중에 다시 확인하세요.'); }
    finally { loading = false; if (!disposed) { redraw(); schedule(); } }
  }
  async function applyUpdate() {
    if (!available() || snapshot.canApply !== true || busy() || error || snapshot.runtime?.activeTaskCount > 0) return;
    const release = snapshot.release;
    const same = pendingRequest && pendingRequest.releaseId === release.id && pendingRequest.version === release.version;
    const submission = same ? pendingRequest : { releaseId: release.id, version: release.version, requestId: uuid(), startedAt: now() };
    savePending(submission); applying = true; error = ''; recoveryExpired = false; reconnectUntil = now() + reconnectTimeoutMs; redraw();
    try { const result = await request('/apply', { releaseId: submission.releaseId, version: submission.version, requestId: submission.requestId }); if (!disposed) accept(result); }
    catch (reason) {
      if (disposed) return;
      if (reason.status) { error = reason.message; applying = false; }
      else { recovering = true; error = ''; }
    } finally {
      if (!disposed) { applying = false; redraw(); clearTimeout(timer); timer = setTimeout(() => void refresh(), intervalMs); }
    }
  }
  function mount(element) {
    unmount(); root = element; if (!root) return;
    root.innerHTML = render(); root.onclick = event => {
      const button = event.target.closest?.('[data-app-update]'); if (!button || button.disabled) return;
      if (button.dataset.appUpdate === 'check') return check();
      if (button.dataset.appUpdate === 'refresh') return refresh();
      if (button.dataset.appUpdate === 'apply') return applyUpdate();
      if (button.dataset.appUpdate === 'reload' && snapshot?.status === 'succeeded') root.ownerDocument.defaultView.location.reload();
    };
    void refresh();
  }
  function unmount() { if (root) root.onclick = null; root = null; rememberedFocus = ''; }
  function start() { if (started || disposed) return; started = true; if (pendingRequest) { recovering = true; reconnectUntil = now() + reconnectTimeoutMs; } void refresh(); }
  function dispose() { disposed = true; clearTimeout(timer); for (const controller of controllers) controller.abort(); controllers.clear(); unmount(); }
  return { render, mount, unmount, start, refresh, check, dispose, get snapshot() { return snapshot; } };
}

// Only the gear rotates. The badge has its own fixed box, and playback-rate
// changes preserve the rotation phase instead of jumping to a new keyframe.
export function createAppUpdateIndicator({ doc = document, locale = getLocale } = {}) {
  const win = doc.defaultView, media = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  let element = null, animation = null, frame = null, disposed = false, hovered = false, snapshot = null;
  let lastFrame = 0, rate = 0, targetRate = 0, phaseTime = 0;
  const tr = (en, ko) => locale() === 'ko' ? ko : en;
  const reduced = () => {
    // Match the rest of AWIW: the explicit app preference takes precedence.
    // Embedded browsers may advertise reduced motion even while the app's
    // checkbox is off; that must not silently disable this one icon.
    const preference = doc.documentElement?.dataset?.motion;
    if (preference === 'full' || preference === 'reduced') return preference === 'reduced';
    return isMotionReduced(doc) || media?.matches === true;
  };
  function ramp(time) {
    frame = null;
    if (disposed || !animation) return;
    const elapsed = lastFrame ? Math.min(80, time - lastFrame) : 16; lastFrame = time;
    rate += (targetRate - rate) * Math.min(1, elapsed / 110);
    if (Math.abs(targetRate - rate) < .01) rate = targetRate;
    animation.updatePlaybackRate?.(rate);
    if (!animation.updatePlaybackRate) animation.playbackRate = rate;
    if (rate !== targetRate) frame = win.requestAnimationFrame(ramp);
  }
  function motion() {
    if (!element) return;
    if (reduced()) { animation?.cancel(); animation = null; if (frame) win.cancelAnimationFrame(frame); frame = null; return; }
    const gear = element.querySelector(':scope > .icon');
    if (!animation && snapshot?.available && typeof gear?.animate === 'function') {
      animation = gear.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 10000, iterations: Infinity });
      animation.currentTime = phaseTime;
      animation.playbackRate = 0; rate = 0;
    }
    targetRate = snapshot?.available && !doc.hidden ? hovered ? 1.8 : 1 : 0;
    if (!frame && animation) { lastFrame = 0; frame = win.requestAnimationFrame(ramp); }
  }
  const enter = () => { hovered = true; motion(); }, leave = () => { hovered = false; motion(); };
  function bind() {
    const next = doc.querySelector('#utility-navigation [data-category="settings"]');
    if (element === next) return;
    element?.removeEventListener('pointerenter', enter); element?.removeEventListener('pointerleave', leave);
    if (Number.isFinite(animation?.currentTime)) phaseTime = animation.currentTime;
    animation?.cancel(); animation = null; if (frame) win.cancelAnimationFrame(frame); frame = null;
    element = next; hovered = false;
    element?.addEventListener('pointerenter', enter); element?.addEventListener('pointerleave', leave);
  }
  function refresh(next = snapshot) {
    snapshot = next; bind(); if (!element || disposed) return;
    const available = snapshot?.available === true;
    element.classList.toggle('has-app-update', available);
    element.setAttribute('aria-label', tr('Settings', '설정') + (available ? tr(' · AWIW update available', ' · AWIW 새 버전이 있습니다') : ''));
    element.setAttribute('title', element.getAttribute('aria-label'));
    let badge = element.querySelector('.app-update-badge');
    if (available && !badge) { badge = doc.createElement('span'); badge.className = 'app-update-badge'; badge.setAttribute('aria-hidden', 'true'); element.append(badge); }
    if (badge) { badge.hidden = !available; badge.textContent = tr('New version', '새 버전'); }
    motion();
  }
  const observer = new win.MutationObserver(() => motion());
  observer.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  media?.addEventListener?.('change', motion); doc.addEventListener('visibilitychange', motion);
  return { refresh, dispose() { disposed = true; observer.disconnect(); animation?.cancel(); if (frame) win.cancelAnimationFrame(frame); element?.removeEventListener('pointerenter', enter); element?.removeEventListener('pointerleave', leave); media?.removeEventListener?.('change', motion); doc.removeEventListener('visibilitychange', motion); } };
}
