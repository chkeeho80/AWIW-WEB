import { getLocale } from './i18n.js';
import { createActivityView, TERMINAL, workspaceRoute, scopeConfig, escape } from './activity-view.js';

export function createActivity({ escapeHtml = escape, toast = () => {}, navigate = () => {}, openModel = () => {}, openMedia } = {}) {
  const e = escapeHtml, tr = (en, ko) => getLocale() === 'ko' ? ko : en;
  const fresh = () => ({ items: [], counts: {}, total: 0, nextCursor: null, visibleLimit: 50, scope:'', linkedId:'', sourceKind:'', sourceId:'', actorKind:'',clientId:'',routeKey:null, routeDefaults:null, domain: '', status: 'all', q: '', qDraft: '', from: '', to: '', selected: '', taskPeriod:'current', expandedTaskGroups:[], selecting:false, checked:[], loading: true, more: false, error: '', loaded: false });
  const states = { tasks: fresh(), history: fresh() }, details = new Map(), detailErrors = new Map(), actionErrors = new Map(), detailErrorVersions = new Map(), pending = new Set(), requests = new Set(), logStates = new Map(), reads = new Map();
  const expandedCategories = new Set(['assets', 'prompts', 'comfy', 'civitai', 'mcp']);
  let root = null, view = 'tasks', epoch = 0, listSequence = 0, detailSequence = 0, timer = null, reading = '', parts = new Map(), visibilityDocument = null;
  const state = () => states[view];
  function applyRoute(params, force = false) {
    const query = params instanceof URLSearchParams ? params : new URLSearchParams(typeof params === 'string' ? params.replace(/^.*\?/, '') : params || {});
    const routeFields=['domain','scope','id','sourceKind','sourceId','clientId','actorKind','status','taskPeriod'];
    const s=state(), explicit=routeFields.some(key=>query.has(key)), key=routeFields.map(key=>query.get(key)||'').join('|');
    if(!force&&s.routeKey===key)return false;
    const fields=['domain','scope','status','q','qDraft','from','to','sourceKind','sourceId','clientId','actorKind','taskPeriod'];
    if(explicit){
      if(!s.routeDefaults)s.routeDefaults=Object.fromEntries(fields.map(field=>[field,s[field]]));
      const scope=query.get('scope')||'';
      Object.assign(s,{domain:scopeConfig(scope)?.domain||query.get('domain')||'',scope,linkedId:query.get('id')||'',sourceKind:query.get('sourceKind')||'',sourceId:query.get('sourceId')||'',actorKind:query.get('actorKind')||'',clientId:query.get('clientId')||'',status:query.get('status')||'all',taskPeriod:query.get('taskPeriod')||'current',q:'',qDraft:'',from:'',to:'',selected:query.get('id')||'',checked:[],selecting:false});
      expandedCategories.add(s.domain);
    }else if(s.routeDefaults){
      Object.assign(s,s.routeDefaults);
      s.linkedId='';s.routeDefaults=null;
    }
    if(s.routeKey!==key||explicit&&force){s.items=[];s.nextCursor=null;s.visibleLimit=50;s.loaded=false;s.loading=true;s.error='';if(!explicit)s.selected='';}
    const changed=s.routeKey!==key||explicit&&force;s.routeKey=key;return changed;
  }
  async function api(url, body, kind) {
    if (kind) reads.get(kind)?.abort();
    const controller = new AbortController(); requests.add(controller);
    if (kind) reads.set(kind, controller);
    try {
      const response = await fetch(url, { signal: controller.signal, ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || tr('The request could not be completed.', '요청을 완료하지 못했습니다.'));
      return result;
    } finally { requests.delete(controller); if (reads.get(kind) === controller) reads.delete(kind); }
  }

  const viewParts = () => createActivityView({ state: state(), view, details, detailErrors, actionErrors, pending, reading, logStates, locale: getLocale(), expandedCategories }, { escapeHtml: e });
  function render(next = view, params) {
    view = next === 'history' ? 'history' : 'tasks'; applyRoute(params);
    return viewParts().render();
  }
  function rememberDetail() {
    const node = root?.querySelector('[data-ac-detail]'); if (!node) return;
    logStates.set(node.dataset.acDetail, { open: Boolean(node.querySelector('[data-ac-log]')?.open), scrollTop: node.scrollTop });
  }
  function repaint() {
    if (!root?.isConnected) return;
    const scroll = root.querySelector('[data-ac-scroll]'), position = scroll?.scrollTop || 0;
    const active = root.ownerDocument.activeElement, focusKey = root.contains(active) ? active.getAttribute('data-ac-key') : null;
    rememberDetail();
    const content = viewParts();
    root.querySelector('.activity-workspace')?.setAttribute('data-record-selected',String(Boolean(state().selected)));
    for (const [name, html] of Object.entries({ categories: content.categories(), 'header-tools':content.headerTools(),detail:content.selectedDetail(), summary: content.summary(), scope: content.scopeIndicator(), tools: content.tools(), error: state().error || state().actionError ? `<p class="activity-error" role="alert">${e(state().error || state().actionError)}</p>` : '', list: content.list(), footer: content.footer() })) {
      const element = root.querySelector(`[data-ac-part="${name}"]`);
      if (element && parts.get(name) !== html) { element.innerHTML = html; parts.set(name, html); }
    }
    if (scroll) scroll.scrollTop = position;
    const nextDetail = root.querySelector('[data-ac-detail]'); if (nextDetail) nextDetail.scrollTop = logStates.get(nextDetail.dataset.acDetail)?.scrollTop || 0;
    if (focusKey && !active.isConnected) [...root.querySelectorAll('[data-ac-key]')].find(node => node.dataset.acKey === focusKey)?.focus({ preventScroll: true });
    const status = root.querySelector('[data-ac-field="status"]'); if (status && status.value !== state().status) status.value = state().status;
    for (const control of root.querySelectorAll('.records-result-filters [data-ac-action="status"]')) {
      const id=control.dataset.acId, statuses=state().presentation?.statuses||[];
      control.setAttribute('aria-pressed',String(state().status===id));
      const count=id==='all'?statuses.reduce((sum,item)=>sum+item.count,0):statuses.find(item=>item.status===id)?.count||0;
      const label=control.querySelector('span');if(label)label.textContent=Number(count).toLocaleString(getLocale()==='ko'?'ko-KR':'en-US');
    }
    const period=root.querySelector('.records-period>summary');
    if(period?.firstChild?.nodeType===3)period.firstChild.textContent=state().from||state().to?[state().from,state().to].filter(Boolean).join(' – '):tr('All dates','전체 기간');
  }
  const visible = () => root && visibilityDocument?.visibilityState !== 'hidden';
  const validDates = () => !state().from || !state().to || state().from <= state().to;
  function schedule() {
    clearTimeout(timer); timer = null;
    if (visible() && validDates()) timer = setTimeout(() => { if (visible() && validDates()) load('refresh', { background: true }); }, Math.min(30000, (view === 'tasks' ? 2500 : 10000) * 2 ** Math.min(state().failures || 0, 4)));
  }
  function visibilityChanged() {
    clearTimeout(timer); timer = null;
    if (visible() && validDates() && !state().loading) load('refresh', { background: true });
  }
  async function load(mode = 'replace', { background = false } = {}) {
    clearTimeout(timer);
    if (!validDates()) {
      Object.assign(state(), { loading: false, more: false, error: tr('The end date must be on or after the start date.', '종료일은 시작일과 같거나 이후여야 합니다.') }); repaint(); return;
    }
    const s = state(), token = epoch, sequence = ++listSequence, current = () => root && token === epoch && sequence === listSequence && s === state();
    const approvals=root.ownerDocument.getElementById('mcp-operation-requests');
    s.approvalNotice=view==='tasks'&&approvals&&!approvals.hidden?approvals.textContent:'';
    // Polling keeps the existing controls steady; explicit reads retain loading feedback.
    s.loading = true; s.background = background && s.loaded; s.more = mode === 'more'; repaint();
    const requested = view === 'tasks' ? s.visibleLimit + (mode === 'more' ? 50 : 0) : 50;
    const query = new URLSearchParams({ view, domain: s.domain, status: s.status, q: s.q, limit: String(Math.min(500, requested)) });
    if(view==='tasks'&&s.taskPeriod!=='current')query.set('taskPeriod',s.taskPeriod);
    if(s.scope)query.set('scope',s.scope);
    if(s.linkedId)query.set('id',s.linkedId);
    if(s.sourceKind)query.set('sourceKind',s.sourceKind);
    if(s.sourceId)query.set('sourceId',s.sourceId);
    if(s.actorKind)query.set('actorKind',s.actorKind);
    if(s.clientId)query.set('clientId',s.clientId);
    if (s.from) query.set('from', new Date(s.from + 'T00:00:00').toISOString());
    if (s.to) query.set('to', new Date(s.to + 'T23:59:59.999').toISOString());
    if (view === 'history' && mode === 'more' && s.nextCursor) query.set('before', s.nextCursor);
    try {
      let result = await api('/api/activity?' + query, undefined, 'list');
      if (!current()) return;
      if (!Array.isArray(result.items)) throw new Error(tr('Activity records could not be read.', '활동 기록을 읽을 수 없습니다.'));
      if (view === 'tasks') {
        const cursors = new Set();
        while (result.nextCursor && result.items.length < requested && !cursors.has(result.nextCursor)) {
          cursors.add(result.nextCursor); query.set('before', result.nextCursor); query.set('limit', String(Math.min(500, requested - result.items.length)));
          const page = await api('/api/activity?' + query, undefined, 'list'); if (!current()) return;
          if (!Array.isArray(page.items)) throw new Error(tr('Activity records could not be read.', '활동 기록을 읽을 수 없습니다.'));
          result = { ...result, items: [...result.items, ...page.items], nextCursor: page.nextCursor };
        }
      }
      const retain = view === 'history' && (mode === 'more' || mode === 'refresh' && s.items.length > 50);
      const items = retain ? new Map(s.items.map(item => [item.id, item])) : new Map();
      for (const item of result.items) items.set(item.id, item);
      s.items = [...items.values()].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
      s.checked=s.checked.filter(id=>s.items.some(item=>item.id===id&&TERMINAL.has(item.status)));
      s.counts = result.counts || {}; s.total = result.total || 0; s.presentation = result.presentation || null;
      if (s.scope === 'folder-sync-failures' && s.presentation?.folders) {
        const folders = new Map(s.items.map(item => [item.id, item]));
        for (const folder of s.presentation.folders) if (folder.record) folders.set(folder.record.id, folder.record);
        s.items = [...folders.values()];
      }
      if (view === 'tasks') s.visibleLimit = requested;
      if (mode !== 'refresh' || !retain) s.nextCursor = result.nextCursor || null;
      s.loaded = true; s.error = ''; s.failures = 0;
      // A queued MCP reservation can acquire its native execution ID while
      // this exact Tasks link is open. Keep the selected task expanded.
      if(result.resolvedActivityId&&s.selected===s.linkedId)s.selected=result.resolvedActivityId;
      if (s.selected && !s.items.some(item => item.id === s.selected)) { s.selected = ''; detailSequence++; reading = ''; }
      const selected = s.items.find(item => item.id === s.selected);
      if (selected && details.get(selected.id)?.updatedAt !== selected.updatedAt && reading !== selected.id && (!detailErrors.has(selected.id) || detailErrorVersions.get(selected.id) !== selected.updatedAt)) read(selected.id);
    } catch (error) { if (current() && error.name !== 'AbortError') { s.error = error.message; s.failures = (s.failures || 0) + 1; } }
    finally { if (current()) { s.loading = false; s.background = false; s.more = false; repaint(); schedule(); } }
  }
  async function read(id) {
    const s = state(), token = epoch, sequence = ++detailSequence, version = s.items.find(item => item.id === id)?.updatedAt;
    reading = id; detailErrors.delete(id); detailErrorVersions.delete(id); repaint();
    try {
      const result = await api('/api/activity/' + encodeURIComponent(id), undefined, 'detail');
      if (root && token === epoch && sequence === detailSequence && s.selected === id) details.set(id, { ...(result.item || result), updatedAt: (result.item || result).updatedAt || version });
    } catch (error) { if (root && token === epoch && sequence === detailSequence && error.name !== 'AbortError') { detailErrors.set(id, error.message); detailErrorVersions.set(id, version); } }
    finally { if (root && token === epoch && sequence === detailSequence) { reading = ''; repaint(); } }
  }
  function changeFilters() {
    rememberDetail(); reads.get('detail')?.abort(); reads.get('list')?.abort();
    const s = state(); s.selected = ''; s.checked=[]; s.selecting=false; s.visibleLimit = 50; detailSequence++; listSequence++; clearTimeout(timer); reading = '';
    if (s.from && s.to && s.from > s.to) { s.loading = false; s.more = false; s.error = tr('The end date must be on or after the start date.', '종료일은 시작일과 같거나 이후여야 합니다.'); repaint(); return; }
    root.querySelector('[data-ac-scroll]').scrollTop = 0;
    load('replace');
  }
  async function mutate(id, url, body = {}) {
    if (pending.has(id) || pending.has('*') || id === '*' && pending.size) return;
    const token = epoch, s = state(); pending.add(id); actionErrors.delete(id); s.actionError = ''; repaint();
    try {
      await api(url, body);
      if (!root || token !== epoch) return;
      if(url==='/api/activity/dismiss-selected'){
        s.checked=[];
        toast(tr('Selected tasks were closed. Their history is kept.','선택한 작업을 닫았어요. 활동 기록은 보관돼요.'));
      }
      details.delete(id); detailErrors.delete(id); detailErrorVersions.delete(id); await load('replace');
    } catch (error) { if (root && token === epoch && error.name !== 'AbortError') { if (id === '*') s.actionError = error.message; else actionErrors.set(id, error.message); toast(error.message); } }
    finally { if (token === epoch) { pending.delete(id); if (root) repaint(); } }
  }
  function mount(element, next = 'tasks', params) {
    unmount(); root = element; view = next === 'history' ? 'history' : 'tasks';
    visibilityDocument = root.ownerDocument; visibilityDocument?.addEventListener('visibilitychange', visibilityChanged);
    const routeChanged=applyRoute(params,true);
    if (routeChanged||!root.querySelector('.activity-workspace')) root.innerHTML = render(view,params);
    root.onclick = event => {
      const control = event.target.closest('[data-ac-action]'); if (!control || control.disabled) return;
      const { acAction: action, acId: id } = control.dataset, s = state(), item = s.items.find(item => item.id === id);
      if (action === 'select') { rememberDetail(); reads.get('detail')?.abort(); s.selected = s.selected === id ? '' : id; detailSequence++; reading = ''; repaint(); if (s.selected && (!details.has(id) || details.get(id).updatedAt !== item?.updatedAt)) read(id); }
      else if (action === 'read') read(id);
      else if (action === 'status') { s.status = s.status === id ? 'all' : id; changeFilters(); }
      else if (action === 'toggle-category') {
        if (expandedCategories.has(id)) expandedCategories.delete(id); else expandedCategories.add(id);
        repaint();
      }
      else if (action === 'category' || action === 'scope') {
        const config = action === 'scope' ? scopeConfig(id) : null;
        if (action === 'scope' && !config || action === 'category' && !['', 'assets', 'prompts', 'comfy', 'civitai','mcp'].includes(id)) return;
        const domain = config?.domain || id, scope = config ? id : '';
        if (s.domain === domain && s.scope === scope && !s.linkedId && !s.sourceId && !s.sourceKind) return;
        Object.assign(s, { domain, scope, linkedId: '', sourceKind:'',sourceId:'',routeDefaults: null, routeKey: '||||', items: [], nextCursor: null, counts: {}, total: 0, loaded: false });
        // A category chosen in the browser replaces any record/scope deep link.
        // Keep ordinary filters in memory instead of remounting their inputs.
        const page = root.ownerDocument.defaultView;
        const route = view === 'history' ? 'activity/all' : 'tasks/all';
        if (page?.location.hash.startsWith(`#${route}?`)) page.history.replaceState(page.history.state, '', `#${route}`);
        expandedCategories.add(domain);
        changeFilters();
      }
      else if(action==='clear-scope'){s.routeDefaults=null;s.domain='';s.scope='';s.linkedId='';s.sourceKind='';s.sourceId='';s.clientId='';s.actorKind='';s.q='';s.qDraft='';s.status='all';s.from='';s.to='';navigate(view==='history'?'activity/all':'tasks/all');}
      else if(action==='client'&&/^[A-Za-z0-9._~-]{1,512}$/.test(control.dataset.acClient||''))navigate('activity/all?'+new URLSearchParams({scope:'mcp-calls',clientId:control.dataset.acClient}));
      else if(action==='actor') { s.actorKind=id||'';s.clientId=control.dataset.acClient||'';changeFilters(); }
      else if(action==='approvals') root.ownerDocument.getElementById('mcp-operation-requests')?.click();
      else if(action==='clear-dates') { s.from='';s.to='';for(const field of['from','to'])root.querySelector(`[data-ac-field="${field}"]`).value='';changeFilters(); }
      else if(action==='export') {
        const blob=new Blob([JSON.stringify({exportedAt:new Date().toISOString(),scope:s.scope,loadedRecords:s.items},null,2)],{type:'application/json'});
        const url=URL.createObjectURL(blob),link=root.ownerDocument.createElement('a');link.href=url;link.download='awiw-activity.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      }
      else if (action === 'switch-view') navigate(id === 'history' ? 'activity/all' : 'tasks/all');
      else if(action==='task-period'&&view==='tasks'&&['current','recent','earlier'].includes(id)&&!pending.size){
        s.taskPeriod=id;s.items=[];s.total=0;s.loaded=false;s.linkedId='';s.selected='';s.checked=[];s.selecting=false;s.expandedTaskGroups=[];s.visibleLimit=50;changeFilters();
      }
      else if(action==='task-group'&&view==='tasks'){
        const groups=new Set(s.expandedTaskGroups);if(groups.has(id))groups.delete(id);else groups.add(id);
        s.expandedTaskGroups=[...groups].slice(-200);repaint();
      }
      else if (action === 'refresh') load('refresh');
      else if (action === 'more' && s.nextCursor && (!s.loading || s.background)) load('more');
      else if(action==='toggle-selection'&&view==='tasks'&&!pending.size){s.selecting=!s.selecting;s.checked=[];repaint();}
      else if(action==='dismiss-selected'&&view==='tasks'&&s.checked.length&&!pending.size)mutate('*','/api/activity/dismiss-selected',{activityIds:[...s.checked]});
      else if(action==='scan-history'&&(item?.scanHistory||s.presentation?.folders?.some(folder=>folder.latestActivityId===id))){
        const source=item.scanHistory||s.presentation.folders.find(folder=>folder.latestActivityId===id);
        const query=new URLSearchParams({domain:'assets',sourceKind:source.sourceKind,sourceId:source.sourceId});
        navigate('activity/all?'+query);
      }
      else if (action === 'dismiss' && item && TERMINAL.has(item.status)) mutate(id, '/api/activity/' + encodeURIComponent(id) + '/dismiss');
      else if (action === 'dismiss-completed') mutate('*', '/api/activity/dismiss-completed');
      else if (action === 'open' && workspaceRoute(item)) {
        const route = String(workspaceRoute(item)).replace(/^#/, '');
        const match = route.match(/^assets\/models\?asset=([^&]+)/);
        const media=route.match(/^assets\/(images|videos|music)\?asset=([^&]+)/);
        if (match) openModel(decodeURIComponent(match[1]));
        else if(media&&openMedia)openMedia(decodeURIComponent(media[2]),{mediaType:item.route?.startsWith('#assets/gallery')?undefined:media[1]==='videos'?'video':media[1]==='music'?'audio':'image'});
        else navigate(route);
      } else if (action === 'control' && item) {
        const operation = (item.controls || []).find(entry => entry.action === control.dataset.acControl);
        if (operation?.method === 'POST' && String(operation.url).startsWith('/api/')) mutate(id, '/api/activity/' + encodeURIComponent(id) + '/control', { action: operation.action });
      }
    };
    root.oninput = event => { if (event.target.dataset.acField === 'q') state().qDraft = event.target.value; };
    root.onchange = event => {
      const s=state(),check=event.target.dataset.acCheck;
      if(check&&view==='tasks'&&s.selecting&&!pending.size){
        const ids=check==='all'?s.items.filter(item=>TERMINAL.has(item.status)).map(item=>item.id):s.items.filter(item=>item.id===check&&TERMINAL.has(item.status)).map(item=>item.id);
        s.checked=event.target.checked?[...new Set([...s.checked,...ids])].slice(0,100):s.checked.filter(id=>!ids.includes(id));repaint();return;
      }
      const field = event.target.dataset.acField; if (['status', 'from', 'to','actorKind','domain'].includes(field)) { s[field] = event.target.value; if(field==='domain')s.scope='';changeFilters(); }
    };
    root.onsubmit = event => { if (!event.target.matches('[data-ac-search]')) return; event.preventDefault(); state().q = state().qDraft.trim(); changeFilters(); };
    load('replace');
  }
  function unmount() {
    rememberDetail(); visibilityDocument?.removeEventListener('visibilitychange', visibilityChanged); visibilityDocument = null;
    epoch++; listSequence++; detailSequence++; clearTimeout(timer); timer = null;
    for (const request of requests) request.abort(); requests.clear(); reads.clear();
    if (root) { root.onclick = null; root.oninput = null; root.onchange = null; root.onsubmit = null; }
    root = null; reading = ''; pending.clear(); parts.clear();
  }
  return { render, mount, unmount };
}
