import { getLocale } from './i18n.js';

export function createServerControls({ escapeHtml, fetchImpl = (...args) => fetch(...args), pollIntervalMs = 1000, pollTimeoutMs = 30000, requestTimeoutMs = 5000, onRestarted = () => {} } = {}) {
  const esc = value => escapeHtml ? escapeHtml(String(value ?? '')) : String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
  let root = null, epoch = 0, readSequence = 0, runtime = null, phase = 'loading', error = '', feedback = '', confirmingStop = false;
  let operation = null, pollTimer, deadlineTimer;
  const requests = new Set();
  const current = token => root?.isConnected && token === epoch;
  const waiting = () => phase === 'restarting' || phase === 'stopping';
  const working = () => phase === 'loading' || phase === 'submitting' || waiting();
  const tasks = () => Array.isArray(runtime?.activeTasks) ? runtime.activeTasks : [];
  const activeTaskCount = () => Math.max(tasks().length, Number.isSafeInteger(runtime?.activeTaskCount) ? runtime.activeTaskCount : 0);
  const taskTitle = task => (getLocale() === 'ko' ? task?.titleKo || task?.titleEn : task?.titleEn || task?.titleKo) || task?.name || task?.label || task?.type || tr('Active task', '진행 중인 작업');
  const controllable = () => phase === 'running' && runtime?.state === 'running' && activeTaskCount() === 0;
  const restartAvailable = () => runtime?.managed === true && runtime?.canRestart === true;
  const clearPolling = () => { clearTimeout(pollTimer); clearTimeout(deadlineTimer); pollTimer = deadlineTimer = undefined; operation = null; };

  async function request(url, body) {
    const controller = new AbortController(); requests.add(controller);
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, requestTimeoutMs);
    try {
      const response = await fetchImpl(url, { signal: controller.signal, cache: 'no-store', ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) }) });
      let data;
      try { data = await response.json(); } catch { data = null; }
      if (!response.ok) throw Object.assign(new Error(data?.error?.message || tr('The server could not handle this request.', '서버가 요청을 처리하지 못했습니다.')), { kind: 'http', status: response.status, data });
      if (!data || typeof data !== 'object') throw Object.assign(new Error(tr('The server returned an unreadable status. Refresh to try again.', '서버 상태를 읽을 수 없습니다. 상태를 새로고침해 주세요.')), { kind: 'protocol' });
      return data;
    } catch (reason) {
      if (reason.kind) throw reason;
      if (controller.signal.aborted && !timedOut) throw Object.assign(reason, { name: 'AbortError' });
      throw Object.assign(new Error(tr('The local server is not responding.', '로컬 서버가 응답하지 않습니다.')), { kind: timedOut ? 'timeout' : 'offline' });
    } finally { clearTimeout(timeout); requests.delete(controller); }
  }
  function validRuntime(value) {
    if (typeof value?.instanceId !== 'string' || !value.instanceId || typeof value.managed !== 'boolean' || typeof value.canRestart !== 'boolean' || !Array.isArray(value.activeTasks) || typeof value.state !== 'string') {
      throw Object.assign(new Error(tr('The server returned an unreadable status. Refresh to try again.', '서버 상태를 읽을 수 없습니다. 상태를 새로고침해 주세요.')), { kind: 'protocol' });
    }
    return value;
  }
  function stateLabel() {
    if (phase === 'loading') return tr('Checking server…', '서버 확인 중…');
    if (phase === 'submitting') return tr('Sending request…', '요청 전송 중…');
    if (phase === 'restarting') return tr('Restarting…', '재시작 중…');
    if (phase === 'stopping') return tr('Stopping…', '중지 중…');
    if (phase === 'stopped') return tr('Stopped', '중지됨');
    if (phase === 'offline') return tr('Server unavailable', '서버에 연결할 수 없음');
    if (phase === 'restart-timeout' || phase === 'stop-timeout') return tr('Completion not confirmed', '완료 확인 필요');
    if (phase === 'error') return tr('Status unavailable', '상태 확인 불가');
    if (runtime?.state === 'restarting') return tr('Restarting…', '재시작 중…');
    if (runtime?.state === 'stopping') return tr('Stopping…', '중지 중…');
    return runtime?.state === 'running' ? tr('Running', '실행 중') : tr('Server is shutting down', '서버 종료 중');
  }
  const runtimeFailure = value => value?.lastError ? tr('The server action could not be completed. Refresh the status before trying again.', '서버 작업을 완료하지 못했습니다. 다시 시도하기 전에 상태를 새로고침하세요.') : '';
  function conflictMessage(reason) {
    switch (reason.data?.error?.code) {
      case 'runtime_busy': return tr('Active work prevents server control. Refresh the status after it finishes.', '진행 중인 작업이 있어 서버를 제어할 수 없습니다. 작업이 끝난 후 상태를 새로고침하세요.');
      case 'runtime_restart_unavailable': return tr('Restart is available when AWIW is opened with the background launcher.', '백그라운드 실행 파일로 AWIW를 열면 재시작할 수 있습니다.');
      case 'runtime_stop_unavailable': return tr('Server control is unavailable for this session. Open AWIW with its launcher to enable controls.', '현재 실행에서는 서버를 제어할 수 없습니다. AWIW 실행 바로가기로 시작해 주세요.');
      case 'runtime_action_pending': return tr('A server action is already in progress. Refresh the status to check its progress.', '서버 작업이 이미 진행 중입니다. 상태를 새로고침해 진행 상황을 확인하세요.');
      default: return reason.message;
    }
  }
  function ownershipMarkup() {
    const owned = runtime?.shutdownEffects?.ownedComfy;
    return `<p>${tr('Comfy processes started by AWIW also stop. Comfy servers started separately keep running.', 'AWIW에서 실행한 Comfy 프로세스도 함께 중지됩니다. 별도로 실행한 Comfy 서버는 계속 실행됩니다.')}</p>${Array.isArray(owned) && owned.length ? `<p class="small muted">${tr('Comfy processes that will stop:', '함께 중지할 Comfy 프로세스:')} ${owned.map(item => esc(typeof item === 'string' ? item : item?.name || item?.environmentId || 'Comfy')).join(', ')}</p>` : ''}`;
  }
  function render() {
    const actionButton = (action, label, disabled, extra = '') => `<button type="button" class="button ${extra}" data-server-action="${action}" ${disabled ? 'disabled' : ''}>${label}</button>`;
    const unavailable = ['offline', 'stopped'].includes(phase);
    return `<section class="settings-region settings-server-region server-controls" data-server-state="${phase === 'running' ? runtime?.state || phase : phase}" aria-busy="${working()}" aria-labelledby="settings-server-title">
      <header class="settings-region-header"><div class="settings-region-heading"><h2 id="settings-server-title">${tr('Local server', '로컬 서버')}</h2><p>${tr('Status and controls for this AWIW session','현재 AWIW 실행 상태 및 제어')}</p></div><span class="settings-state ${phase === 'running' && runtime?.state === 'running' ? 'is-ready' : unavailable ? 'is-error' : ''}" data-server-status role="status">${stateLabel()}</span></header>
      ${error || feedback ? `<div class="settings-region-feedback">${error ? `<p class="notice warning" role="alert">${esc(error)}</p>` : ''}${feedback ? `<p class="notice" role="status">${esc(feedback)}</p>` : ''}</div>` : ''}
      <div class="settings-region-body" data-server-scroll>
        <div class="settings-section">
          <p class="settings-field-note muted">${tr('Control the server running AWIW on this PC.', '이 PC에서 AWIW를 실행하는 서버를 관리합니다.')}</p>
          ${activeTaskCount() && !unavailable ? `<div class="server-active-tasks" role="status"><p>${tr('Wait for active work to finish before restarting or stopping.', '진행 중인 작업이 끝난 후 재시작하거나 중지할 수 있습니다.')}</p><ul>${tasks().map(task => `<li>${esc(taskTitle(task))}</li>`).join('')}</ul></div>` : ''}
          ${runtime && !restartAvailable() && !unavailable ? `<p class="settings-field-note muted">${tr('Restart is available when AWIW is opened with the background launcher.', '백그라운드 실행 파일로 AWIW를 열면 재시작할 수 있습니다.')}</p>` : ''}
          ${unavailable ? `<p class="settings-field-note server-start-hint">${tr('Run AWIW again to start the server, then refresh the status here.', 'AWIW 실행 바로가기로 서버를 다시 시작한 다음 여기서 상태를 새로고침하세요.')}</p>` : ''}
        </div>
        ${confirmingStop ? `<div class="server-stop-review" role="group" aria-labelledby="server-stop-title" tabindex="-1" data-server-review><h3 id="server-stop-title">${tr('Stop the local server?', '로컬 서버를 중지할까요?')}</h3><p>${tr('AWIW will disconnect until you open the launcher again. Save any edits before continuing.', '실행 파일을 다시 열 때까지 AWIW 연결이 끊깁니다. 편집 중인 내용을 먼저 저장해 주세요.')}</p>${ownershipMarkup()}<div class="toolbar">${actionButton('cancel-stop', tr('Keep running', '계속 실행'), false)}${actionButton('confirm-stop', tr('Stop now', '지금 중지'), !controllable(), 'server-stop-button')}</div></div>` : ''}
        <div class="settings-section"><h3>${tr('Before server control', '서버를 제어하기 전에')}</h3><p class="settings-field-note muted server-draft-note">${tr('Restart keeps this page open. Save edits before controlling the server.', '재시작해도 현재 페이지는 그대로 유지됩니다. 서버를 제어하기 전에 편집 내용을 저장해 주세요.')}${restartAvailable() ? ' ' + tr('AWIW restarts its own Comfy sessions with the same settings; generation tasks are not restarted.', 'AWIW에서 실행한 Comfy는 같은 설정으로 다시 실행됩니다. 생성 작업은 다시 시작하지 않습니다.') : ''}</p></div>
      </div>
      <footer class="settings-form-actions server-control-actions"><div class="settings-action-buttons">${actionButton('refresh', tr('Refresh status', '상태 새로고침'), working())}${actionButton('restart', tr('Restart server', '서버 재시작'), !controllable() || !restartAvailable())}${actionButton('review-stop', tr('Stop server', '서버 중지'), !controllable() || runtime?.canStop === false, 'server-stop-button')}</div></footer>
    </section>`;
  }
  function redraw({ focusReview = false, restoreFocus = true } = {}) {
    if (!root?.isConnected) return;
    const focused = root.ownerDocument?.activeElement;
    const action = restoreFocus && root.contains?.(focused) ? focused?.dataset?.serverAction : null;
    const scrollTop = root.querySelector('[data-server-scroll]')?.scrollTop ?? 0;
    root.innerHTML = render();
    const body = root.querySelector('[data-server-scroll]'); if (body) body.scrollTop = scrollTop;
    if (focusReview) root.querySelector('[data-server-review]')?.focus();
    else if (action) root.querySelector(`[data-server-action="${action}"]`)?.focus();
  }
  async function refresh() {
    if (!root || working() && phase !== 'loading') return;
    const token = epoch, sequence = ++readSequence;
    phase = 'loading'; error = ''; confirmingStop = false; redraw();
    try {
      const result = validRuntime(await request('/api/app/runtime'));
      if (!current(token) || sequence !== readSequence) return;
      runtime = result; phase = 'running'; feedback = ''; error = runtimeFailure(result);
    } catch (reason) {
      if (!current(token) || sequence !== readSequence || reason.name === 'AbortError') return;
      phase = ['offline', 'timeout'].includes(reason.kind) ? 'offline' : 'error'; error = reason.message;
    } finally { if (current(token) && sequence === readSequence) redraw(); }
  }
  function timeoutOperation(token, expected) {
    if (!current(token) || operation !== expected) return;
    const action = expected.action;
    clearPolling(); for (const request of requests) request.abort();
    phase = `${action}-timeout`;
    error = action === 'restart' ? tr('Restart has not been confirmed. Refresh the status, or open the launcher if the server remains unavailable.', '재시작 완료를 확인하지 못했습니다. 상태를 새로고침하거나, 계속 연결할 수 없으면 실행 파일을 열어 주세요.') : tr('Stop completion has not been confirmed. Refresh the status to check again.', '중지 완료를 확인하지 못했습니다. 상태를 새로고침해 다시 확인하세요.');
    redraw();
  }
  async function poll(token, expected) {
    if (!current(token) || operation !== expected) return;
    try {
      const next = validRuntime(await request('/api/app/runtime'));
      if (!current(token) || operation !== expected) return;
      if (next.instanceId === expected.instanceId && next.state === 'running' && next.lastError) {
        clearPolling(); runtime = next; phase = 'running'; feedback = ''; error = runtimeFailure(next); redraw(); return;
      }
      if (expected.action === 'restart' && next.instanceId !== expected.instanceId && next.state === 'running') {
        clearPolling(); runtime = next; phase = 'running'; error = ''; feedback = tr('Server restarted. This page and your edits remain open.', '서버를 재시작했습니다. 현재 페이지와 편집 내용은 그대로 유지됩니다.'); redraw(); onRestarted(next); return;
      }
      if (expected.action === 'stop' && next.instanceId !== expected.instanceId) {
        clearPolling(); runtime = next; phase = 'running'; error = tr('A different server is now responding. Check its status before stopping it.', '다른 서버가 현재 응답하고 있습니다. 중지하기 전에 상태를 확인하세요.'); redraw(); return;
      }
    } catch (reason) {
      if (!current(token) || operation !== expected || reason.name === 'AbortError') return;
      if (expected.action === 'stop' && reason.kind === 'offline') {
        clearPolling(); phase = 'stopped'; runtime = null; error = ''; feedback = tr('The local server has stopped responding.', '로컬 서버 연결이 종료되었습니다.'); redraw(); return;
      }
      // Startup and shutdown may briefly return HTTP errors or no response.
    }
    if (current(token) && operation === expected) pollTimer = setTimeout(() => void poll(token, expected), pollIntervalMs);
  }
  async function control(action) {
    if (!controllable() || action === 'restart' && !restartAvailable() || action === 'stop' && (runtime.canStop === false || !confirmingStop)) return;
    const token = epoch, before = runtime.instanceId;
    phase = 'submitting'; confirmingStop = false; error = ''; feedback = ''; redraw();
    try {
      const result = await request(`/api/app/runtime/${action}`, {});
      if (!current(token)) return;
      if (result.accepted !== true || result.action !== action || result.instanceId !== before) throw Object.assign(new Error(tr('The server did not confirm this request. Refresh the status before trying again.', '서버가 요청을 확인하지 않았습니다. 다시 시도하기 전에 상태를 새로고침하세요.')), { kind: 'protocol' });
      phase = action === 'restart' ? 'restarting' : 'stopping';
      feedback = action === 'restart' ? tr('Waiting for the restarted server to reconnect…', '재시작한 서버가 다시 연결되기를 기다리는 중…') : tr('Waiting for the local server to stop…', '로컬 서버가 중지되기를 기다리는 중…');
      const expected = operation = { action, instanceId: before };
      deadlineTimer = setTimeout(() => timeoutOperation(token, expected), pollTimeoutMs);
      pollTimer = setTimeout(() => void poll(token, expected), pollIntervalMs);
    } catch (reason) {
      if (!current(token) || reason.name === 'AbortError') return;
      if (reason.status === 409) {
        phase = 'running'; error = conflictMessage(reason);
        if (Array.isArray(reason.data?.error?.activeTasks)) runtime = { ...runtime, activeTasks: reason.data.error.activeTasks };
        try {
          const latest = validRuntime(await request('/api/app/runtime'));
          if (!current(token)) return;
          runtime = latest;
          if (reason.data?.error?.code === 'runtime_restart_unavailable') runtime = { ...runtime, canRestart: false };
          if (reason.data?.error?.code === 'runtime_stop_unavailable') runtime = { ...runtime, canRestart: false, canStop: false };
        } catch (readError) {
          if (current(token)) { phase = ['offline', 'timeout'].includes(readError.kind) ? 'offline' : 'error'; error += ' ' + readError.message; }
        }
      } else {
        phase = ['offline', 'timeout'].includes(reason.kind) ? 'offline' : 'error';
        error = ['offline', 'timeout'].includes(reason.kind) ? tr('The request could not be confirmed because the server is unavailable. Refresh the status before trying again.', '서버에 연결할 수 없어 요청 처리 여부를 확인하지 못했습니다. 다시 시도하기 전에 상태를 새로고침하세요.') : reason.message;
      }
    } finally { if (current(token)) redraw(); }
  }
  function mount(element) {
    unmount(); root = element; runtime = null; phase = 'loading'; error = ''; feedback = ''; confirmingStop = false;
    if (!root) return;
    root.onclick = event => {
      const controlElement = event.target.closest?.('[data-server-action]');
      if (!controlElement || controlElement.disabled) return;
      const action = controlElement.dataset.serverAction;
      if (action === 'refresh') return refresh();
      if (action === 'restart') return control('restart');
      if (action === 'review-stop' && controllable()) { confirmingStop = true; redraw({ focusReview: true }); }
      if (action === 'cancel-stop') { confirmingStop = false; redraw(); root.querySelector('[data-server-action="review-stop"]')?.focus(); }
      if (action === 'confirm-stop') return control('stop');
    };
    root.onkeydown = event => { if (event.key === 'Escape' && confirmingStop) { event.preventDefault(); confirmingStop = false; redraw(); root.querySelector('[data-server-action="review-stop"]')?.focus(); } };
    return refresh();
  }
  function unmount() {
    epoch++; readSequence++; clearPolling();
    for (const request of requests) request.abort(); requests.clear();
    if (root) { root.onclick = null; root.onkeydown = null; }
    root = null;
  }
  return { render, mount, unmount, refresh };
}
