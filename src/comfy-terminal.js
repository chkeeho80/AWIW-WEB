import { t } from './i18n.js';
import './locales/comfy-terminal.js';
import {updateTerminalCommandRecords} from './comfy-terminal-records.js';

const tr = (key, values) => t(`comfyTerminal.${key}`, values);
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

export function createComfyTerminal({ api, esc = escape, icon = () => '', toast = () => {},getEnvironment=()=>null,getHeaderHost=()=>null }) {
  let host, environmentId = '', controller, timer, epoch = 0, revision = 0, refreshTask = null, refreshRequested = false, busy = false, snapshot = null, sessionId = '', cursor = null, output = '', follow = true, historyIndex = null, pendingInput = '';
  const views = new Map();

  let readError = '', lastReadAt = 0,headerSlot=null;
  const view = () => { if (!views.has(environmentId)) views.set(environmentId, { sessionId:'', drafts:new Map() }); return views.get(environmentId); };
  const selected = () => snapshot?.session?.id === sessionId ? snapshot.session : null;
  const endpoint = () => `/environments/${encodeURIComponent(environmentId)}/terminal`;
  const element = selector => host?.querySelector(selector);
  const button = (label, action) => {
    const symbol=({create:'plus',interrupt:'square',end:'x','delete-session':'trash-2',copy:'copy',save:'save'})[action];
    return `<button type="button" class="button" data-terminal-action="${action}" aria-label="${esc(label)}" title="${esc(label)}">${symbol?icon(symbol):''}<span>${esc(label)}</span></button>`;
  };
  function paint(){
    if(!host)return;if(!environmentId){host.innerHTML=`<p class="muted">${esc(tr('noEnvironment'))}</p>`;return;}
    host.innerHTML=`<section class="comfy-terminal ct-studio-frame" aria-label="${esc(tr('title'))}"><aside class="comfy-terminal-sessions"><header><h3>${esc(tr('sessions'))}</h3>${button(tr('newSession'),'create')}</header><select data-terminal-session class="ct-native-session" aria-label="${esc(tr('sessions'))}"></select><div class="comfy-terminal-session-list" data-terminal-session-list></div><footer><details class="comfy-terminal-removed" data-terminal-removed hidden><summary data-terminal-removed-summary></summary><div data-terminal-removed-list></div></details><small>${esc(tr('description'))}</small></footer></aside><section class="comfy-terminal-center"><header class="comfy-terminal-toolbar"><strong data-terminal-current-title></strong><strong data-terminal-single-session hidden></strong><code data-terminal-cwd></code><span class="status-pill" data-terminal-status></span><div class="comfy-terminal-session-actions"><label class="ct-follow"><input type="checkbox" data-terminal-follow checked>${esc(tr('follow'))}</label>${button(tr('copy'),'copy')}${button(tr('interrupt'),'interrupt')}${button(tr('end'),'end')}${button(tr('removeSession'),'delete-session')}</div></header><p class="comfy-terminal-notice muted small" data-terminal-notice hidden></p><div class="comfy-terminal-stage"><div class="comfy-terminal-session-divider" data-terminal-divider></div><div class="comfy-terminal-records" data-terminal-records hidden></div><details class="comfy-terminal-transcript" data-terminal-transcript open><summary>${esc(tr('fullTranscript'))}</summary><article class="comfy-terminal-transcript-block" data-terminal-block><header><span data-terminal-output-heading>${esc(tr('sessionOutput'))}</span><code data-terminal-current-command></code></header><pre class="comfy-terminal-output" data-terminal-output tabindex="0" role="log" aria-live="off" aria-label="${esc(tr('output'))}"></pre></article></details></div><footer class="comfy-terminal-composer"><p class="comfy-error" data-terminal-error role="status" hidden></p><div class="comfy-terminal-reply" data-terminal-reply-badge hidden><span>${esc(tr('replyMode'))}</span><small>${esc(tr('inputHelp'))}</small></div><form data-terminal-form><label class="field"><span data-terminal-input-label>${esc(tr('command'))}</span><input data-terminal-command autocomplete="off" spellcheck="false" aria-label="${esc(tr('command'))}"></label><button class="button primary" type="submit" data-terminal-submit>${esc(tr('run'))}</button></form><p class="muted small" data-terminal-input-help>${esc(tr('commandHelp'))}</p></footer></section><aside class="comfy-terminal-reuse-region"><div class="comfy-terminal-reuse-content" data-terminal-reuse><header><h3>${esc(tr('saved'))}</h3>${button(tr('save'),'save')}</header><div data-terminal-saved></div><section class="comfy-terminal-templates"><h3>${esc(tr('templates'))}</h3><div class="comfy-terminal-template-chips">${['python','pythonPath','pip','packages'].map(key=>`<button type="button" data-terminal-template-id="${key}">${esc(tr(key))}</button>`).join('')}</div><select class="ct-native-template" data-terminal-template aria-label="${esc(tr('templates'))}"><option value="">${esc(tr('chooseTemplate'))}</option>${['python','pythonPath','pip','packages'].map(key=>`<option value="${key}">${esc(tr(key))}</option>`).join('')}</select><p>${esc(tr('templateHelp'))}</p></section><section class="comfy-terminal-info"><h3>${esc(tr('sessionInfo'))}</h3><dl data-terminal-info></dl></section><details class="comfy-terminal-help"><summary>${esc(tr('about'))}</summary><p>${esc(tr('description'))}</p><p>${esc(tr('limitation'))}</p></details><p class="comfy-terminal-permissions">${esc(tr('userPermissions'))}</p></div></aside></section>`;
    update();
  }
  function error(message = '') { const target = element('[data-terminal-error]'); if (target) { target.textContent = message; target.hidden = !message; } }
  function update() {
    if (!host || !environmentId) return;
    const session = selected(), sessions = snapshot?.sessions || [], selector = element('[data-terminal-session]');
    if (selector) { const markup = sessions.map(item => `<option value="${esc(item.id)}" ${item.id === sessionId ? 'selected' : ''}>${esc(item.title)} · ${esc(tr(item.status))}</option>`).join('') || `<option>${esc(tr('noSession'))}</option>`; if(selector.terminalMarkup !== markup) { selector.innerHTML = markup; selector.terminalMarkup = markup; } selector.disabled = busy || !sessions.length; selector.hidden = sessions.length <= 1; selector.value = sessionId; }
    const single = element('[data-terminal-single-session]'); if (single) { single.hidden = sessions.length > 1; single.textContent = session?.title || tr('idle'); }
    const status = element('[data-terminal-status]'); if (status) { status.textContent = session ? tr(session.status) : tr(sessionId || !snapshot ? 'loading' : 'idle'); status.dataset.state = session?.status || 'idle'; }
    const title=element('[data-terminal-current-title]');if(title)title.textContent=session?.title||tr('idle');
    const list=element('[data-terminal-session-list]');if(list){const markup=sessions.map(item=>`<button type="button" class="comfy-terminal-session-row" data-terminal-select="${esc(item.id)}" data-state="${esc(item.status)}" aria-pressed="${item.id===sessionId}" ${busy?'disabled':''}><strong>${esc(item.title)}</strong><small>${esc(tr(item.status))}${item.currentCommand?' · '+esc(item.currentCommand):''}</small></button>`).join('')||`<p class="muted small">${esc(tr('noSession'))}</p>`;if(list.terminalMarkup!==markup){list.innerHTML=markup;list.terminalMarkup=markup;}}
    const environment=getEnvironment()||{},facts=[[tr('environment'),environment.name||environmentId],[tr('shell'),snapshot?.capabilities?.shell],[tr('workingFolder'),session?.cwd],[tr('pythonExecutable'),environment.python],[tr('started'),session?.createdAt?new Date(session.createdAt).toLocaleString():''],[tr('retainedCommands'),session?.history?String(session.history.length):'']],info=element('[data-terminal-info]');if(info)info.innerHTML=facts.filter(([,value])=>value!==null&&value!==undefined&&value!=='').map(([label,value])=>`<dt>${esc(label)}</dt><dd title="${esc(value)}">${esc(value)}</dd>`).join('');
    const divider=element('[data-terminal-divider]');if(divider)divider.textContent=[session?.createdAt?new Date(session.createdAt).toLocaleString():'',snapshot?.capabilities?.shell,session?.cwd].filter(Boolean).join(' · ');
    const command=element('[data-terminal-current-command]');if(command){command.textContent=session?.currentCommand||'';command.hidden=!session?.currentCommand;}
    const block=element('[data-terminal-block]');if(block)block.dataset.state=session?.status||'idle';
    const cwd = element('[data-terminal-cwd]'); if (cwd) { cwd.textContent = session?.cwd || ''; cwd.title = session?.cwd || ''; }
    const notice = element('[data-terminal-notice]'); if (notice) { notice.textContent = [!session && !sessionId && snapshot && tr('noSession'), session?.restartCount > 0 && tr('reset'), session?.retainedFrom > 0 && tr('truncated'), session?.status === 'ended' && tr('endedHelp')].filter(Boolean).join(' '); notice.hidden = !notice.textContent; }
    const pre = element('[data-terminal-output]');
    if (pre && pre.textContent !== output) { const position = pre.scrollTop; pre.textContent = output; pre.scrollTop = follow ? pre.scrollHeight : position; }
    const records=element('[data-terminal-records]'),position=records?.scrollTop||0,structured=updateTerminalCommandRecords(records,session,{tr,esc}),transcript=element('[data-terminal-transcript]');
    if(transcript){if(transcript.dataset.structured!==String(structured)){transcript.open=!structured;transcript.dataset.structured=String(structured);}const summary=transcript.querySelector?.('summary');if(summary)summary.hidden=!structured;}
    if(records)records.scrollTop=follow?records.scrollHeight:position;
    for (const [action, allowed] of [['create', Boolean(snapshot) && !sessions.some(item => item.canEnd)], ['interrupt', session?.canInterrupt], ['end', session?.canEnd], ['delete-session', session?.status === 'ended'], ['save', session?.canCommand], ['copy', Boolean(output)]]) {
      const control = element(`[data-terminal-action="${action}"]`); if (control) control.disabled = busy || !allowed;
    }
    const removal=element('[data-terminal-action="delete-session"]');if(removal)removal.title=tr(session?.status==='ended'?'removeSession':'endBeforeRemove');
    const removed = snapshot?.removedSessions || [], recovery = element('[data-terminal-removed]');
    if (recovery) recovery.hidden = !removed.length;
    const recoverySummary = element('[data-terminal-removed-summary]'); if (recoverySummary) recoverySummary.textContent = tr('removedSessions', { count:removed.length });
    const recoveryList = element('[data-terminal-removed-list]');
    if (recoveryList) { const markup = removed.map(item => `<div class="comfy-terminal-removed-row"><span>${esc(item.title)}</span><button type="button" class="button" data-terminal-restore="${esc(item.id)}" aria-label="${esc(tr('restoreSessionNamed', { name:item.title }))}" ${busy ? 'disabled' : ''}>${esc(tr('restoreSession'))}</button></div>`).join(''); if (recoveryList.terminalMarkup !== markup) { recoveryList.innerHTML = markup; recoveryList.terminalMarkup = markup; } }
    const input = element('[data-terminal-command]'), isReply = Boolean(session?.canInput), inputLabel = element('[data-terminal-input-label]'), help = element('[data-terminal-input-help]'), submit = element('[data-terminal-submit]');
    if (input) { input.disabled = busy || !(session?.canCommand || isReply); input.setAttribute('aria-label', tr(isReply ? 'input' : 'command')); }
    const badge=element('[data-terminal-reply-badge]');if(badge)badge.hidden=!isReply;const composer=element('.comfy-terminal-composer');if(composer)composer.dataset.mode=isReply?'reply':'command';
    for(const control of host.querySelectorAll?.('[data-terminal-template-id]')||[])control.disabled=busy||!session?.canCommand;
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
  function selectSession(id){
    if(busy||!snapshot?.sessions?.some(item=>item.id===id))return;
    rememberDraft();revision++;sessionId=id;view().sessionId=sessionId;output='';cursor=null;historyIndex=null;pendingInput='';readError='';error();restoreDraft();update();void refresh();
  }
  async function click(event) {
    const sessionChoice=event.target.closest('[data-terminal-select]');if(sessionChoice&&!sessionChoice.disabled){selectSession(sessionChoice.dataset.terminalSelect);return;}
    const diagnostic=event.target.closest('[data-terminal-template-id]');if(diagnostic&&!diagnostic.disabled){insert(template(diagnostic.dataset.terminalTemplateId));return;}
    const control = event.target.closest('[data-terminal-action], [data-terminal-use], [data-terminal-delete], [data-terminal-restore]'); if (!control || control.disabled) return;
    const input = element('[data-terminal-command]');
    if (control.dataset.terminalUse) { const command = snapshot?.savedCommands.find(item => item.id === control.dataset.terminalUse); if (command) insert(command.command); return; }
    if (control.dataset.terminalDelete) { await action('delete-command', { id: control.dataset.terminalDelete }); return; }
    if (control.dataset.terminalRestore) { if (snapshot?.removedSessions?.some(item => item.id === control.dataset.terminalRestore)) await action('restore-session', { sessionId:control.dataset.terminalRestore }); return; }
    const name = control.dataset.terminalAction;
    if(name==='about'){const help=element('.comfy-terminal-help');if(help){help.open=!help.open;help.scrollIntoView?.({block:'nearest'});}return;}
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
    if (!event.target.matches('[data-terminal-command]') || !selected()?.canCommand || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const history = selected()?.history || []; if (!history.length) return; event.preventDefault();
    if (historyIndex == null) { pendingInput = event.target.value; historyIndex = history.length; }
    historyIndex = Math.max(0, Math.min(history.length, historyIndex + (event.key === 'ArrowUp' ? -1 : 1)));
    event.target.value = historyIndex === history.length ? pendingInput : history[historyIndex];
  }
  function change(event) {
    if (event.target.matches('[data-terminal-follow]')) { follow = event.target.checked; if (follow) { for(const node of [element('[data-terminal-output]'),element('[data-terminal-records]')])if(node)node.scrollTop=node.scrollHeight; } }
    if (event.target.matches('[data-terminal-session]')) {
      selectSession(event.target.value);
    }
    if (event.target.matches('[data-terminal-template]')) { const command = template(event.target.value); if (command) insert(command); event.target.value = ''; }
  }
  function mount(nextHost, options = {}) {
    if (host === nextHost && environmentId === (options.environmentId || '')) { update(); return; }
    unmount(); host = nextHost; environmentId = options.environmentId || ''; controller = new AbortController(); snapshot = null; sessionId = environmentId ? view().sessionId : ''; cursor = null; output = ''; follow = true; historyIndex = null; pendingInput = ''; readError = ''; lastReadAt = 0;
    if (environmentId && typeof document !== 'undefined') document.body?.classList.add('comfy-console-page');
    paint(); if (environmentId) restoreDraft(); for (const [name, handler] of [['click', click], ['submit', submit], ['keydown', keydown], ['change', change]]) host.addEventListener(name, handler, { signal: controller.signal });
    headerSlot=getHeaderHost();if(headerSlot){headerSlot.innerHTML=`<button type="button" class="button" data-terminal-action="about">${esc(tr('about'))}</button>`;headerSlot.addEventListener('click',click,{signal:controller.signal});}
    host.addEventListener('scroll', event => { const pre = event.target; if (!pre.matches?.('[data-terminal-output],[data-terminal-records]')) return; if (pre.scrollHeight - pre.clientHeight - pre.scrollTop > 32) { follow = false; const checkbox = element('[data-terminal-follow]'); if (checkbox) checkbox.checked = false; } }, { capture: true, signal: controller.signal });
    document.addEventListener?.('visibilitychange', () => { if (!document.hidden) void refresh(); }, { signal:controller.signal });
    void refresh(); timer = setInterval(() => void refresh({ background:true }), 650);
  }
  function unmount() { rememberDraft(); epoch++; controller?.abort(); headerSlot?.replaceChildren();headerSlot=null; clearInterval(timer); timer = null; host = null; environmentId = ''; refreshTask = null; refreshRequested = false; busy = false; if (typeof document !== 'undefined') document.body?.classList.remove('comfy-console-page'); }
  return { mount, unmount, refresh };
}
