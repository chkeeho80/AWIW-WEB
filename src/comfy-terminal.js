import { t } from './i18n.js';
import './locales/comfy-terminal.js';
import { createComfyRegionPanel } from './comfy-region-panel.js';

const tr = (key, values) => t(`comfyTerminal.${key}`, values);
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

export function createComfyTerminal({ api, esc = escape, icon = () => '', toast = () => {} }) {
  let host, environmentId = '', controller, timer, epoch = 0, revision = 0, refreshTask = null, refreshRequested = false, busy = false, snapshot = null, sessionId = '', cursor = null, output = '', follow = true, historyIndex = null, pendingInput = '';
  const views = new Map();
  const reuseRegion = createComfyRegionPanel({ key:'console-saved', label:()=>tr('saved'), defaultWidth:300, min:240, max:480, maxRatio:.5, direction:'right', collapsed:true });
  let readError = '', lastReadAt = 0;
  const view = () => { if (!views.has(environmentId)) views.set(environmentId, { sessionId:'', drafts:new Map() }); return views.get(environmentId); };
  const selected = () => snapshot?.session?.id === sessionId ? snapshot.session : null;
  const endpoint = () => `/environments/${encodeURIComponent(environmentId)}/terminal`;
  const element = selector => host?.querySelector(selector);
  const button = (label, action) => {
    const symbol=({create:'plus',interrupt:'square',end:'x','delete-session':'trash-2',copy:'copy',save:'save'})[action];
    return `<button type="button" class="button" data-terminal-action="${action}">${symbol?icon(symbol):''}<span>${esc(label)}</span></button>`;
  };
  function paint() {
    if (!host) return;
    if (!environmentId) { host.innerHTML = `<p class="muted">${esc(tr('noEnvironment'))}</p>`; return; }
    host.innerHTML = `<section class="comfy-terminal" aria-label="${esc(tr('title'))}">
      <header class="comfy-terminal-toolbar">
        <label class="field comfy-terminal-session"><span>${esc(tr('sessions'))}</span><select data-terminal-session aria-label="${esc(tr('sessions'))}"></select><strong data-terminal-single-session></strong></label>
        <span class="status-pill" data-terminal-status></span>
        <div class="comfy-terminal-location"><span>${esc(tr('workingFolder'))}</span><code data-terminal-cwd></code></div>
        <div class="comfy-terminal-session-actions" role="group" aria-label="${esc(tr('sessionActions'))}">${button(tr('newSession'), 'create')}${button(tr('interrupt'), 'interrupt')}${button(tr('end'), 'end')}${button(tr('removeSession'), 'delete-session')}</div>
      </header>
      <details class="comfy-terminal-removed" data-terminal-removed hidden><summary data-terminal-removed-summary></summary><div data-terminal-removed-list></div></details>
      <p class="comfy-terminal-notice muted small" data-terminal-notice hidden></p>
      <div class="comfy-terminal-body" ${reuseRegion.layoutAttributes()}>
        <div class="comfy-terminal-stage">
          <div class="comfy-terminal-output-tools"><strong>${esc(tr('output'))}</strong><label><input type="checkbox" data-terminal-follow checked> ${esc(tr('follow'))}</label>${button(tr('copy'), 'copy')}<button type="button" class="button" data-terminal-action="reuse" aria-expanded="${!reuseRegion.isCollapsed()}" aria-controls="comfy-terminal-reuse">${esc(tr('saved'))}</button></div>
          <pre class="comfy-terminal-output" data-terminal-output tabindex="0" role="log" aria-live="off" aria-label="${esc(tr('output'))}"></pre>
        </div>
        ${reuseRegion.render({id:'comfy-terminal-reuse',className:'comfy-terminal-reuse-region',headerToggleAttributes:'data-terminal-action="close-reuse"',contentAttributes:`data-terminal-reuse aria-label="${esc(tr('saved'))}"`,content:`<div class="comfy-terminal-reuse-content"><div class="comfy-terminal-templates"><label class="field"><span>${esc(tr('templates'))}</span><select data-terminal-template><option value="">${esc(tr('chooseTemplate'))}</option>${['python', 'pythonPath', 'pip', 'packages'].map(key => `<option value="${key}">${esc(tr(key))}</option>`).join('')}</select></label><p class="muted small">${esc(tr('templateHelp'))}</p></div><div data-terminal-saved></div><details class="comfy-terminal-help"><summary>${esc(tr('about'))}</summary><p>${esc(tr('description'))}</p><p>${esc(tr('limitation'))}</p></details></div>`})}
      </div>
      <footer class="comfy-terminal-composer"><p class="comfy-error" data-terminal-error role="status" hidden></p><form data-terminal-form><label class="field"><span data-terminal-input-label>${esc(tr('command'))}</span><input data-terminal-command autocomplete="off" spellcheck="false" aria-label="${esc(tr('command'))}"></label><div class="comfy-terminal-input-actions"><button class="button primary" type="submit" data-terminal-submit>${esc(tr('run'))}</button>${button(tr('save'), 'save')}</div></form><p class="muted small" data-terminal-input-help>${esc(tr('commandHelp'))}</p></footer>
    </section>`;
    reuseRegion.restore(host);
    update();
  }
  function error(message = '') { const target = element('[data-terminal-error]'); if (target) { target.textContent = message; target.hidden = !message; } }
  function update() {
    if (!host || !environmentId) return;
    const session = selected(), sessions = snapshot?.sessions || [], selector = element('[data-terminal-session]');
    if (selector) { const markup = sessions.map(item => `<option value="${esc(item.id)}" ${item.id === sessionId ? 'selected' : ''}>${esc(item.title)} · ${esc(tr(item.status))}</option>`).join('') || `<option>${esc(tr('noSession'))}</option>`; if(selector.terminalMarkup !== markup) { selector.innerHTML = markup; selector.terminalMarkup = markup; } selector.disabled = busy || !sessions.length; selector.hidden = sessions.length <= 1; selector.value = sessionId; }
    const single = element('[data-terminal-single-session]'); if (single) { single.hidden = sessions.length > 1; single.textContent = sessions[0]?.title || tr('idle'); }
    const status = element('[data-terminal-status]'); if (status) { status.textContent = session ? tr(session.status) : tr(sessionId || !snapshot ? 'loading' : 'idle'); status.dataset.state = session?.status || 'idle'; }
    const cwd = element('[data-terminal-cwd]'); if (cwd) { cwd.textContent = session?.cwd || ''; cwd.title = session?.cwd || ''; }
    const notice = element('[data-terminal-notice]'); if (notice) { notice.textContent = [!session && !sessionId && snapshot && tr('noSession'), session?.restartCount > 0 && tr('reset'), session?.retainedFrom > 0 && tr('truncated'), session?.status === 'ended' && tr('endedHelp'), session && session.status !== 'ended' && tr('endBeforeRemove')].filter(Boolean).join(' '); notice.hidden = !notice.textContent; }
    const pre = element('[data-terminal-output]');
    if (pre && pre.textContent !== output) { const position = pre.scrollTop; pre.textContent = output; pre.scrollTop = follow ? pre.scrollHeight : position; }
    for (const [action, allowed] of [['create', Boolean(snapshot) && !sessions.some(item => item.canEnd)], ['interrupt', session?.canInterrupt], ['end', session?.canEnd], ['delete-session', session?.status === 'ended'], ['save', session?.canCommand], ['copy', Boolean(output)]]) {
      const control = element(`[data-terminal-action="${action}"]`); if (control) control.disabled = busy || !allowed;
    }
    const removed = snapshot?.removedSessions || [], recovery = element('[data-terminal-removed]');
    if (recovery) recovery.hidden = !removed.length;
    const recoverySummary = element('[data-terminal-removed-summary]'); if (recoverySummary) recoverySummary.textContent = tr('removedSessions', { count:removed.length });
    const recoveryList = element('[data-terminal-removed-list]');
    if (recoveryList) { const markup = removed.map(item => `<div class="comfy-terminal-removed-row"><span>${esc(item.title)}</span><button type="button" class="button" data-terminal-restore="${esc(item.id)}" aria-label="${esc(tr('restoreSessionNamed', { name:item.title }))}" ${busy ? 'disabled' : ''}>${esc(tr('restoreSession'))}</button></div>`).join(''); if (recoveryList.terminalMarkup !== markup) { recoveryList.innerHTML = markup; recoveryList.terminalMarkup = markup; } }
    const input = element('[data-terminal-command]'), isReply = Boolean(session?.canInput), inputLabel = element('[data-terminal-input-label]'), help = element('[data-terminal-input-help]'), submit = element('[data-terminal-submit]');
    if (input) { input.disabled = busy || !(session?.canCommand || isReply); input.setAttribute('aria-label', tr(isReply ? 'input' : 'command')); }
    if (inputLabel) inputLabel.textContent = tr(isReply ? 'input' : 'command');
    if (help) help.textContent = tr(isReply ? 'inputHelp' : 'commandHelp');
    if (submit) { submit.textContent = tr(isReply ? 'sendInput' : 'run'); submit.disabled = busy || !(session?.canCommand || isReply); }
    const saved = element('[data-terminal-saved]'); if (saved) { const markup = (snapshot?.savedCommands || []).map(item => `<div class="comfy-terminal-saved-row"><button type="button" class="button subtle" data-terminal-use="${esc(item.id)}" title="${esc(item.command)}" ${busy || !session?.canCommand ? 'disabled' : ''}>${esc(item.name)}</button><button type="button" class="button subtle" data-terminal-delete="${esc(item.id)}" aria-label="${esc(tr('remove'))}" ${busy ? 'disabled' : ''}>${icon('x') || '×'}</button></div>`).join('') || `<p class="muted small">${esc(tr('noSaved'))}</p>`; if(saved.terminalMarkup !== markup) { saved.innerHTML = markup; saved.terminalMarkup = markup; } }
    const templates = element('[data-terminal-template]'); if (templates) templates.disabled = busy || !session?.canCommand;
  }
  function rememberDraft() {
    if (!environmentId || !sessionId) return;
    view().sessionId = sessionId;
    const input = element('[data-terminal-command]'); if (input) view().drafts.set(sessionId, input.value);
  }
  function restoreDraft() { const input = element('[data-terminal-command]'); if (input) input.value = view().drafts.get(sessionId) || ''; }
  function accept(next) {
    const incoming = next.session;
    if (incoming?.id !== sessionId) { rememberDraft(); sessionId = incoming?.id || ''; output = ''; cursor = null; historyIndex = null; pendingInput = ''; restoreDraft(); }
    if (incoming) {
      output = incoming.outputIsDelta && cursor === incoming.outputStart ? output + incoming.output : incoming.output;
      output = output.slice(-(next.capabilities?.transcriptLimit || 131072)); cursor = incoming.outputEnd;
    } else { output = ''; cursor = null; }
    snapshot = next; view().sessionId = sessionId; update();
  }
  function refresh({ background = false } = {}) {
    if (!host || !environmentId || background && document.hidden) return Promise.resolve();
    if (background && !['starting', 'running', 'interrupting'].includes(selected()?.status) && Date.now() - lastReadAt < 3000) return Promise.resolve();
    refreshRequested = true;
    if (busy) return Promise.resolve();
    if (refreshTask) return refreshTask;
    const currentEpoch = epoch;
    const task = (async () => {
      while (currentEpoch === epoch && host && refreshRequested && !busy) {
        refreshRequested = false;
        const currentRevision = revision, requestedId = sessionId;
        const query = new URLSearchParams(); if (requestedId) query.set('sessionId', requestedId); if (cursor != null) query.set('after', String(cursor));
        lastReadAt = Date.now();
        try {
          const next = await api(endpoint() + (query.size ? '?' + query : ''));
          if (currentEpoch !== epoch || currentRevision !== revision || busy) continue;
          accept(next); if (readError) { readError = ''; error(); }
        } catch (caught) {
          if (currentEpoch !== epoch || currentRevision !== revision || busy || caught.name === 'AbortError') continue;
          // A session removed from another page cannot leave this console stuck
          // retrying its inaccessible transcript. Ask for the normal selection.
          if (requestedId && (caught.statusCode === 404 || caught.status === 404)) {
            rememberDraft(); sessionId = ''; cursor = null; output = ''; revision++; refreshRequested = true; restoreDraft(); update();
          } else { readError = caught.message || tr('error'); error(readError); }
        }
      }
    })().finally(() => {
      if (currentEpoch === epoch && refreshTask === task) { refreshTask = null; if (refreshRequested && !busy) void refresh(); }
    });
    refreshTask = task; return task;
  }
  async function action(name, extra = {}) {
    if (busy || !environmentId) return;
    busy = true; revision++; readError = ''; error(); update(); const currentEpoch = epoch;
    try { const next = await api(endpoint(), { action: name, ...(sessionId ? { sessionId } : {}), ...extra }); if (currentEpoch !== epoch) return; accept(next); return true; }
    catch (caught) { if (currentEpoch === epoch && caught.name !== 'AbortError') error(caught.message || tr('error')); return false; }
    finally { if (currentEpoch === epoch) { busy = false; update(); if (refreshRequested) void refresh(); } }
  }
  function insert(command) { const input = element('[data-terminal-command]'); if (input && selected()?.canCommand && !busy) { input.value = command; historyIndex = null; input.focus(); } }
  function template(name) {
    const windows = snapshot?.capabilities.shell === 'cmd.exe';
    const python = windows ? '"%AWIW_PYTHON%"' : '"$AWIW_PYTHON"';
    return { python: `${python} --version`, pythonPath: `${python} -c "import sys; print(sys.executable)"`, pip: `${python} -m pip --version`, packages: `${python} -m pip list` }[name];
  }
  function showReuse(open) {
    const panel = element('[data-terminal-reuse]'), toggle = element('[data-terminal-action="reuse"]');
    if (!panel) return;
    reuseRegion.setCollapsed(!open);
    panel.hidden = !open; toggle?.setAttribute('aria-expanded', String(open));
    const template = element('[data-terminal-template]');
    const focus = open ? (template?.disabled ? element('[data-terminal-action="close-reuse"]') : template) : toggle;
    focus?.focus();
  }
  async function click(event) {
    const control = event.target.closest('[data-terminal-action], [data-terminal-use], [data-terminal-delete], [data-terminal-restore]'); if (!control || control.disabled) return;
    const input = element('[data-terminal-command]');
    if (control.dataset.terminalUse) { const command = snapshot?.savedCommands.find(item => item.id === control.dataset.terminalUse); if (command) insert(command.command); return; }
    if (control.dataset.terminalDelete) { await action('delete-command', { id: control.dataset.terminalDelete }); return; }
    if (control.dataset.terminalRestore) { if (snapshot?.removedSessions?.some(item => item.id === control.dataset.terminalRestore)) await action('restore-session', { sessionId:control.dataset.terminalRestore }); return; }
    const name = control.dataset.terminalAction;
    if (name === 'reuse' || name === 'close-reuse') { event.preventDefault?.(); showReuse(name === 'reuse' && element('[data-terminal-reuse]')?.hidden); return; }
    if (name === 'copy') { try { await navigator.clipboard.writeText(output); toast(tr('copied'), {kind:'success'}); } catch (caught) { const message=caught.message||tr('error'); error(message); toast(message, {kind:'error'}); } return; }
    if (name === 'save') { if (input?.value.trim()) await action('save-command', { command: input.value }); return; }
    if (name === 'delete-session' && selected()?.status !== 'ended') return;
    await action(name);
  }
  async function submit(event) {
    if (!event.target.matches('[data-terminal-form]')) return; event.preventDefault();
    const input = element('[data-terminal-command]'), value = input?.value ?? '', reply = selected()?.canInput;
    if (!reply && !value.trim()) return;
    if (busy || !(reply || selected()?.canCommand)) return;
    const currentEpoch = epoch;
    input.value = ''; historyIndex = null; pendingInput = ''; rememberDraft();
    const ok = await action(reply ? 'input' : 'command', reply ? { text: value } : { command: value });
    if (currentEpoch !== epoch) return;
    if (ok === false && input) input.value = value;
    input?.focus();
  }
  function keydown(event) {
    if (event.key === 'Escape' && event.target.closest?.('[data-terminal-reuse]')) { event.preventDefault(); showReuse(false); return; }
    if (!event.target.matches('[data-terminal-command]') || !selected()?.canCommand || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const history = selected()?.history || []; if (!history.length) return; event.preventDefault();
    if (historyIndex == null) { pendingInput = event.target.value; historyIndex = history.length; }
    historyIndex = Math.max(0, Math.min(history.length, historyIndex + (event.key === 'ArrowUp' ? -1 : 1)));
    event.target.value = historyIndex === history.length ? pendingInput : history[historyIndex];
  }
  function change(event) {
    if (event.target.matches('[data-terminal-follow]')) { follow = event.target.checked; if (follow) { const pre = element('[data-terminal-output]'); if (pre) pre.scrollTop = pre.scrollHeight; } }
    if (event.target.matches('[data-terminal-session]')) {
      if (busy || !snapshot?.sessions?.some(item => item.id === event.target.value)) return;
      rememberDraft(); revision++; sessionId = event.target.value; view().sessionId = sessionId;
      output = ''; cursor = null; historyIndex = null; pendingInput = ''; readError = ''; error(); restoreDraft(); update(); void refresh();
    }
    if (event.target.matches('[data-terminal-template]')) { const command = template(event.target.value); if (command) insert(command); event.target.value = ''; }
  }
  function mount(nextHost, options = {}) {
    if (host === nextHost && environmentId === (options.environmentId || '')) { update(); return; }
    unmount(); host = nextHost; environmentId = options.environmentId || ''; controller = new AbortController(); snapshot = null; sessionId = environmentId ? view().sessionId : ''; cursor = null; output = ''; follow = true; historyIndex = null; pendingInput = ''; readError = ''; lastReadAt = 0;
    if (environmentId && typeof document !== 'undefined') document.body?.classList.add('comfy-console-page');
    paint(); if (environmentId) restoreDraft(); for (const [name, handler] of [['click', click], ['submit', submit], ['keydown', keydown], ['change', change]]) host.addEventListener(name, handler, { signal: controller.signal });
    reuseRegion.mount(host, {signal:controller.signal});
    host.addEventListener('click', event => {
      if (!event.target.closest?.('.comfy-terminal-reuse-region [data-comfy-region-toggle]')) return;
      element('[data-terminal-action="reuse"]')?.setAttribute('aria-expanded',String(!element('[data-terminal-reuse]')?.hidden));
    }, {signal:controller.signal});
    host.addEventListener('scroll', event => { const pre = event.target; if (!pre.matches?.('[data-terminal-output]')) return; if (pre.scrollHeight - pre.clientHeight - pre.scrollTop > 32) { follow = false; const checkbox = element('[data-terminal-follow]'); if (checkbox) checkbox.checked = false; } }, { capture: true, signal: controller.signal });
    document.addEventListener?.('visibilitychange', () => { if (!document.hidden) void refresh(); }, { signal:controller.signal });
    void refresh(); timer = setInterval(() => void refresh({ background:true }), 650);
  }
  function unmount() { rememberDraft(); epoch++; controller?.abort(); reuseRegion.dispose(); clearInterval(timer); timer = null; host = null; environmentId = ''; refreshTask = null; refreshRequested = false; busy = false; if (typeof document !== 'undefined') document.body?.classList.remove('comfy-console-page'); }
  return { mount, unmount, refresh };
}
