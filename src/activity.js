import { getLocale } from './i18n.js';

const ACTIVE = new Set(['queued', 'running']);
const ATTENTION = new Set(['paused', 'failed', 'partial', 'interrupted']);
const TERMINAL = new Set(['complete', 'canceled', 'failed', 'partial', 'interrupted']);
const workspaceRoute = item => {
  if (item?.domain === 'prompts') {
    if (['prompt-saved', 'prompt-updated', 'prompt-removed'].includes(item.action)) return '#assets/prompts';
    if (item.action === 'radio-ai') return '#composer/radio';
    if (item.action === 'music-ai') return '#composer/music';
    return '#composer/prompt';
  }
  return item?.route?.replace(/^#assets\/gallery(?=\?|$)/, '#assets/images');
};
const domains = { assets: ['Assets', '자산'], comfy: ['Comfy', 'Comfy'], civitai: ['Civitai', 'Civitai'], prompts: ['Composer', 'Composer'] };
const scopes = {
  'model-files': { domain:'assets', label:['Model file history','모델 파일 기록'] },
  'comfy-updates': { domain:'comfy', label:['Comfy update history','Comfy 업데이트 기록'] },
  'comfy-nodes': { domain:'comfy', label:['Custom node history','커스텀 노드 기록'] },
  'comfy-runtime': { domain:'comfy', label:['Comfy session history','Comfy 실행 기록'] },
  'comfy-model-downloads': { domain:'comfy', label:['Model Hub downloads','모델 허브 다운로드 기록'] },
  'prompt-ai': { domain:'prompts', label:['Prompt AI history','프롬프트 AI 기록'] },
  'music-ai': { domain:'prompts', label:['Music AI history','음악 AI 기록'] },
  'radio-ai': { domain:'prompts', label:['Radio script AI history','라디오 대본 AI 기록'] },
  'civitai-downloads': { domain:'civitai', label:['Civitai download history','Civitai 다운로드 기록'] },
};
const scopeConfig=value=>Object.hasOwn(scopes,value)?scopes[value]:null;
const statuses = {
  queued: ['Queued', '대기 중'], running: ['Running', '진행 중'], paused: ['Paused', '일시 정지'],
  complete: ['Complete', '완료'], canceled: ['Canceled', '취소됨'], failed: ['Failed', '실패'],
  partial: ['Partially complete', '일부 완료'], interrupted: ['Interrupted', '중단됨'],
};
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

export function createActivity({ escapeHtml = escape, toast = () => {}, navigate = () => {}, openModel = () => {}, openMedia } = {}) {
  const e = escapeHtml, tr = (en, ko) => getLocale() === 'ko' ? ko : en;
  const fresh = () => ({ items: [], counts: {}, total: 0, nextCursor: null, visibleLimit: 50, scope:'', linkedId:'', routeKey:null, routeDefaults:null, domain: '', status: 'all', q: '', qDraft: '', from: '', to: '', selected: '', loading: true, more: false, error: '', loaded: false });
  const states = { tasks: fresh(), history: fresh() }, details = new Map(), detailErrors = new Map(), pending = new Set(), requests = new Set();
  let root = null, view = 'tasks', epoch = 0, listSequence = 0, detailSequence = 0, timer = null, reading = '', parts = new Map();
  const state = () => states[view];
  function applyRoute(params, force = false) {
    const query = params instanceof URLSearchParams ? params : new URLSearchParams(typeof params === 'string' ? params.replace(/^.*\?/, '') : params || {});
    const s=state(), explicit=['domain','scope','id'].some(key=>query.has(key)), key=[query.get('domain')||'',query.get('scope')||'',query.get('id')||''].join('|');
    if(!force&&s.routeKey===key)return false;
    const fields=['domain','status','q','qDraft','from','to'];
    if(explicit){
      if(!s.routeDefaults)s.routeDefaults=Object.fromEntries(fields.map(field=>[field,s[field]]));
      const scope=query.get('scope')||'';
      Object.assign(s,{domain:scopeConfig(scope)?.domain||query.get('domain')||'',scope,linkedId:query.get('id')||'',status:'all',q:'',qDraft:'',from:'',to:'',selected:query.get('id')||''});
    }else{
      if(s.routeDefaults)Object.assign(s,s.routeDefaults);
      s.scope='';s.linkedId='';s.routeDefaults=null;
    }
    if(s.routeKey!==key||explicit&&force){s.items=[];s.nextCursor=null;s.visibleLimit=50;s.loaded=false;s.loading=true;s.error='';if(!explicit)s.selected='';}
    const changed=s.routeKey!==key||explicit&&force;s.routeKey=key;return changed;
  }
  function scopeIndicator(){
    const s=state();if(!s.scope&&!s.linkedId)return '';
    const text=s.linkedId?tr('Selected activity record','선택한 활동 기록'):scopeConfig(s.scope)?tr(...scopeConfig(s.scope).label):tr('Unknown activity scope','알 수 없는 기록 범위');
    return `<div class="activity-tools"><p><strong>${e(text)}</strong></p><div>${button(tr('View all activity','전체 활동 보기'),'clear-scope')}</div></div>`;
  }

  const localized = (item, field) => item?.[field + (getLocale() === 'ko' ? 'Ko' : 'En')] || item?.[field + 'En'] || item?.[field + 'Ko'] || '';
  const title = item => localized(item, 'title') || tr('Background task', '백그라운드 작업');
  const label = status => statuses[status] ? tr(...statuses[status]) : tr('Unknown status', '알 수 없는 상태');
  const domain = value => domains[value] ? tr(...domains[value]) : tr('Other', '기타');
  const stamp = item => item.createdAt || item.startedAt;
  const date = (value, dayOnly = false) => {
    const parsed = new Date(value);
    if (!value || !Number.isFinite(parsed.getTime())) return tr('Time unavailable', '시간 정보 없음');
    return new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', dayOnly
      ? { year: 'numeric', month: 'short', day: 'numeric' }
      : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(parsed);
  };
  const button = (text, action, id = '', attributes = '') => `<button type="button" class="button" data-ac-action="${action}" data-ac-id="${e(id)}" data-ac-key="${e(action + ':' + id + (attributes.match(/data-ac-control="([^"]+)"/)?.[1] || ''))}" ${attributes}>${e(text)}</button>`;
  const number = value => Math.max(0, Number(value) || 0).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US');
  const count = key => number(state().counts[key]);
  const statusTone = status => ACTIVE.has(status) ? 'active' : status === 'failed' ? 'failed' : ATTENTION.has(status) ? 'attention' : status === 'complete' ? 'complete' : 'neutral';

  async function api(url, body) {
    const controller = new AbortController(); requests.add(controller);
    try {
      const response = await fetch(url, { signal: controller.signal, ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || tr('The request could not be completed.', '요청을 완료하지 못했습니다.'));
      return result;
    } finally { requests.delete(controller); }
  }

  function summary() {
    const s = state();
    if (view === 'history') return `<div class="activity-counts activity-history-summary"><p><strong>${e((s.scope||s.linkedId?tr('Activity', '활동 기록'):tr('All activity', '전체 활동')))}</strong><span>${count('history')}</span></p><button type="button" class="activity-history-link" data-ac-action="switch-view" data-ac-key="switch-view" data-ac-id="tasks">${e(tr('Current tasks', '현재 작업 보기'))}<span aria-hidden="true"> →</span></button></div>`;
    return `<div class="activity-counts" aria-label="${e(tr('Task summary', '작업 요약'))}">${[
      ['active', tr('In progress', '진행 중')], ['attention', tr('Needs attention', '확인 필요')], ['recent', tr('Recently completed', '최근 완료')],
    ].map(([key, text]) => `<button type="button" class="activity-count is-${key}" data-ac-action="status" data-ac-id="${key}" data-ac-key="status:${key}" aria-pressed="${s.status === key}"><strong>${count(key)}</strong><span>${e(text)}</span></button>`).join('')}<button type="button" class="activity-history-link" data-ac-action="switch-view" data-ac-key="switch-view" data-ac-id="${view === 'tasks' ? 'history' : 'tasks'}">${e(view === 'tasks' ? tr('View history', '활동 기록 보기') : tr('Current tasks', '현재 작업 보기'))}<span aria-hidden="true"> →</span></button></div>`;
  }
  function filters() {
    const s = state();
    const choices = [['all', tr('All statuses', '모든 상태')], ['active', tr('In progress', '진행 중')], ['attention', tr('Needs attention', '확인 필요')], ['paused', label('paused')], ['complete', label('complete')], ['canceled', label('canceled')], ['recent', view === 'history' ? tr('Finished in last 10 minutes', '최근 10분 내 종료') : tr('Recently completed', '최근 완료')]];
    return `<form class="activity-filters" data-ac-search><label class="activity-search"><span class="activity-sr-only">${e(tr('Search tasks and history', '작업 및 기록 검색'))}</span><input type="search" name="activity-search" data-ac-field="q" value="${e(s.qDraft)}" placeholder="${e(tr('Search task, file or folder', '작업·파일·폴더 검색'))}" autocomplete="off"><button type="submit" class="button">${e(tr('Search', '검색'))}</button></label><label><span>${e(tr('Category', '카테고리'))}</span><select data-ac-field="domain"><option value="">${e(tr('All categories', '모든 카테고리'))}</option>${Object.keys(domains).map(key => `<option value="${key}" ${s.domain === key ? 'selected' : ''}>${e(domain(key))}</option>`).join('')}</select></label><label><span>${e(tr('Status', '상태'))}</span><select data-ac-field="status">${choices.map(([key, text]) => `<option value="${key}" ${s.status === key ? 'selected' : ''}>${e(text)}</option>`).join('')}</select></label>${view === 'history' ? `<label class="activity-date"><span>${e(tr('From', '시작일'))}</span><input type="date" data-ac-field="from" value="${e(s.from)}"></label><label class="activity-date"><span>${e(tr('To', '종료일'))}</span><input type="date" data-ac-field="to" value="${e(s.to)}"></label>` : ''}</form>`;
  }
  function tools() {
    const s = state();
    return `<p>${e(s.loaded ? tr(`${number(s.total)} ${Number(s.total) === 1 ? 'record' : 'records'}`, `${number(s.total)}개 기록`) : tr('Loading tasks…', '작업 불러오는 중…'))}${view === 'tasks' ? `<span>${e(tr('Completed tasks leave this list after 10 minutes and remain in history.', '완료한 작업은 10분 후 이 목록에서 사라지며 활동 기록에 남습니다.'))}</span>` : ''}</p><div>${view === 'tasks' ? button(tr('Dismiss completed', '완료한 작업 닫기'), 'dismiss-completed', '', pending.has('*') || !Number(s.counts.recent) ? 'disabled' : '') : ''}${button(s.loading && !s.more ? tr('Refreshing…', '새로고침 중…') : tr('Refresh', '새로고침'), 'refresh', '', s.loading ? 'disabled' : '')}</div>`;
  }
  function progress(item) {
    const value = item.progress;
    if (!value || !Number.isFinite(Number(value.total)) || Number(value.total) <= 0) return '';
    const done = Math.max(0, Math.min(Number(value.total), Number(value.completed) || 0));
    const unit = ({ files: tr('files', '파일'), images: tr('images', '이미지'), models: tr('models', '모델'), stages: tr('stages', '단계'), candidates: tr('candidates', '후보') })[value.unit] || '';
    const amount = amount => { if (value.unit !== 'bytes') return number(amount); const scale = Math.min(4, Math.max(0, Math.floor(Math.log2(Math.max(1, amount)) / 10))); return `${(amount / 1024 ** scale).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { maximumFractionDigits: 1 })} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][scale]}`; };
    return `<div class="activity-progress"><progress value="${done}" max="${Number(value.total)}" aria-label="${e(title(item))}"></progress><span>${amount(done)} / ${amount(value.total)}${unit ? ' ' + e(unit) : ''}</span></div>`;
  }
  function detail(item) {
    const cached = details.get(item.id), info = cached?.detail;
    const actions = (item.controls || []).filter(control => control.method === 'POST' && String(control.url || '').startsWith('/api/'));
    return `<div id="activity-detail-${e(item.id)}" class="activity-detail" data-ac-detail="${e(item.id)}" role="region" aria-label="${e(title(item) + ' · ' + tr('Details', '상세정보'))}">${detailErrors.has(item.id) ? `<p class="activity-error" role="alert">${e(detailErrors.get(item.id))} ${button(tr('Try again', '다시 시도'), 'read', item.id)}</p>` : ''}${!info ? `<p class="activity-detail-loading" role="status">${e(reading === item.id ? tr('Loading details…', '상세정보 불러오는 중…') : tr('Details are unavailable.', '상세정보를 불러오지 못했습니다.'))}</p>` : `<dl class="activity-facts">${[[tr('Started', '시작'), item.startedAt || item.createdAt], ...(item.finishedAt ? [[tr('Finished', '종료'), item.finishedAt]] : [[tr('Updated', '갱신'), item.updatedAt]])].map(([text, time]) => `<div><dt>${e(text)}</dt><dd>${e(date(time))}</dd></div>`).join('')}${(info.facts || []).map(fact => `<div><dt>${e(localized(fact, 'label'))}</dt><dd>${e(localized(fact, 'value') || fact.value)}</dd></div>`).join('')}</dl>${(localized(info, 'message') || info.message) ? `<p class="activity-message">${e(localized(info, 'message') || info.message)}</p>` : ''}${info.errors?.length ? `<section class="activity-problems"><h3>${e(tr('What happened', '확인할 내용'))}</h3><ul>${info.errors.map(error => `<li>${error.target ? `<strong>${e(error.target)}</strong>` : ''}<span>${e(localized(error, 'message') || error.message)}</span></li>`).join('')}</ul></section>` : ''}${info.log ? `<details class="activity-log" data-ac-log><summary>${e(tr('View log', '로그 보기'))}</summary><pre>${e(Array.isArray(info.log) ? info.log.join('\n') : info.log)}</pre></details>` : ''}`}<div class="activity-detail-actions">${actions.map(control => button(localized(control, 'label') || tr('Continue', '계속'), 'control', item.id, `data-ac-control="${e(control.action)}" ${pending.has(item.id) ? 'disabled' : ''}`)).join('')}${workspaceRoute(item) ? button(tr('Open workspace', '관련 화면 열기'), 'open', item.id) : ''}${view === 'tasks' && TERMINAL.has(item.status) ? button(tr('Dismiss from tasks', '작업 목록에서 닫기'), 'dismiss', item.id, pending.has(item.id) ? 'disabled' : '') : ''}</div></div>`;
  }
  function row(item) {
    const selected = state().selected === item.id;
    return `<li class="activity-item ${selected ? 'is-expanded' : ''}" data-ac-item="${e(item.id)}"><button type="button" class="activity-row" data-ac-action="select" data-ac-id="${e(item.id)}" data-ac-key="select:${e(item.id)}" aria-expanded="${selected}" ${selected ? `aria-controls="activity-detail-${e(item.id)}"` : ''}><span class="activity-domain">${e(domain(item.domain))}</span><span class="activity-primary"><strong>${e(title(item))}</strong>${item.target ? `<small title="${e(item.target)}">${e(item.target)}</small>` : ''}${progress(item)}</span><span class="activity-state is-${statusTone(item.status)}">${e(label(item.status))}</span><time datetime="${e(stamp(item) || '')}">${e(date(stamp(item)))}</time><span class="activity-chevron" aria-hidden="true">${selected ? '−' : '+'}</span></button>${selected ? detail(item) : ''}</li>`;
  }
  function list() {
    const s = state();
    if (!s.items.length) return `<div class="activity-empty"><h2>${e(s.loading ? tr('Loading…', '불러오는 중…') : s.q || s.domain || s.status !== 'all' || s.from || s.to ? tr('No matching records', '조건에 맞는 기록이 없습니다') : view === 'tasks' ? tr('No tasks need your attention', '확인할 작업이 없습니다') : tr('No activity yet', '아직 활동 기록이 없습니다'))}</h2><p>${e(view === 'tasks' ? tr('New scans, downloads and background tasks will appear here.', '새 스캔·다운로드·백그라운드 작업이 여기에 표시됩니다.') : tr('Completed work is kept here so you can look back later.', '완료한 작업을 나중에도 확인할 수 있습니다.'))}</p></div>`;
    let lastDay = '';
    return `<ul class="activity-list">${s.items.map(item => {
      const day = date(item.createdAt, true), heading = day !== lastDay ? `<li class="activity-date-heading"><h2>${e(day)}</h2></li>` : ''; lastDay = day;
      return heading + row(item);
    }).join('')}</ul>`;
  }
  function footer() {
    const s = state();
    return s.nextCursor ? button(s.more ? tr('Loading…', '불러오는 중…') : tr('Load more', '더 보기'), 'more', '', s.loading ? 'disabled' : '') : '';
  }
  function render(next = view, params) {
    view = next === 'history' ? 'history' : 'tasks';applyRoute(params);
    return `<section class="activity-workspace" aria-label="${e(view === 'tasks' ? tr('Current tasks', '현재 작업') : tr('Activity history', '활동 기록'))}"><div class="activity-fixed"><div data-ac-part="summary">${summary()}</div><div data-ac-part="scope">${scopeIndicator()}</div>${filters()}<div class="activity-tools" data-ac-part="tools">${tools()}</div><div data-ac-part="error">${state().error ? `<p class="activity-error" role="alert">${e(state().error)}</p>` : ''}</div></div><div class="activity-scroll" data-ac-scroll tabindex="0" aria-label="${e(tr('Task list', '작업 목록'))}"><div data-ac-part="list">${list()}</div><div class="activity-more" data-ac-part="footer">${footer()}</div></div></section>`;
  }
  function repaint() {
    if (!root?.isConnected) return;
    const scroll = root.querySelector('[data-ac-scroll]'), position = scroll?.scrollTop || 0;
    const active = root.ownerDocument.activeElement, focusKey = root.contains(active) ? active.getAttribute('data-ac-key') : null;
    const detailNode = root.querySelector('[data-ac-detail]'), detailPosition = detailNode?.scrollTop || 0;
    const logOpen = root.querySelector('[data-ac-log]')?.open;
    for (const [name, html] of Object.entries({ summary: summary(), scope:scopeIndicator(), tools: tools(), error: state().error ? `<p class="activity-error" role="alert">${e(state().error)}</p>` : '', list: list(), footer: footer() })) {
      const element = root.querySelector(`[data-ac-part="${name}"]`);
      if (element && parts.get(name) !== html) { element.innerHTML = html; parts.set(name, html); }
    }
    if (scroll) scroll.scrollTop = position;
    const nextDetail = root.querySelector('[data-ac-detail]'); if (nextDetail && nextDetail.dataset.acDetail === detailNode?.dataset.acDetail) nextDetail.scrollTop = detailPosition;
    if (logOpen && nextDetail?.dataset.acDetail === detailNode?.dataset.acDetail && root.querySelector('[data-ac-log]')) root.querySelector('[data-ac-log]').open = true;
    if (focusKey && !active.isConnected) [...root.querySelectorAll('[data-ac-key]')].find(node => node.dataset.acKey === focusKey)?.focus({ preventScroll: true });
    const status = root.querySelector('[data-ac-field="status"]'); if (status && status.value !== state().status) status.value = state().status;
  }
  function schedule() { clearTimeout(timer); if (root) timer = setTimeout(() => load('refresh'), view === 'tasks' ? 2500 : 10000); }
  async function load(mode = 'replace') {
    clearTimeout(timer);
    const s = state(), token = epoch, sequence = ++listSequence, current = () => root && token === epoch && sequence === listSequence && s === state();
    s.loading = true; s.more = mode === 'more'; repaint();
    const requested = view === 'tasks' ? s.visibleLimit + (mode === 'more' ? 50 : 0) : 50;
    const query = new URLSearchParams({ view, domain: s.domain, status: s.status, q: s.q, limit: String(Math.min(500, requested)) });
    if(s.scope)query.set('scope',s.scope);
    if(s.linkedId)query.set('id',s.linkedId);
    if (s.from) query.set('from', new Date(s.from + 'T00:00:00').toISOString());
    if (s.to) query.set('to', new Date(s.to + 'T23:59:59.999').toISOString());
    if (view === 'history' && mode === 'more' && s.nextCursor) query.set('before', s.nextCursor);
    try {
      let result = await api('/api/activity?' + query);
      if (!current()) return;
      if (!Array.isArray(result.items)) throw new Error(tr('Activity records could not be read.', '활동 기록을 읽을 수 없습니다.'));
      if (view === 'tasks') {
        const cursors = new Set();
        while (result.nextCursor && result.items.length < requested && !cursors.has(result.nextCursor)) {
          cursors.add(result.nextCursor); query.set('before', result.nextCursor); query.set('limit', String(Math.min(500, requested - result.items.length)));
          const page = await api('/api/activity?' + query); if (!current()) return;
          if (!Array.isArray(page.items)) throw new Error(tr('Activity records could not be read.', '활동 기록을 읽을 수 없습니다.'));
          result = { ...result, items: [...result.items, ...page.items], nextCursor: page.nextCursor };
        }
      }
      const retain = view === 'history' && (mode === 'more' || mode === 'refresh' && s.items.length > 50);
      const items = retain ? new Map(s.items.map(item => [item.id, item])) : new Map();
      for (const item of result.items) items.set(item.id, item);
      s.items = [...items.values()].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
      s.counts = result.counts || {}; s.total = result.total || 0;
      if (view === 'tasks') s.visibleLimit = requested;
      if (mode !== 'refresh' || !retain) s.nextCursor = result.nextCursor || null;
      s.loaded = true; s.error = '';
      if (s.selected && !s.items.some(item => item.id === s.selected)) { s.selected = ''; detailSequence++; reading = ''; }
      const selected = s.items.find(item => item.id === s.selected);
      if (selected && details.get(selected.id)?.updatedAt !== selected.updatedAt && reading !== selected.id) read(selected.id);
    } catch (error) { if (current() && error.name !== 'AbortError') s.error = error.message; }
    finally { if (current()) { s.loading = false; s.more = false; repaint(); schedule(); } }
  }
  async function read(id) {
    const s = state(), token = epoch, sequence = ++detailSequence;
    reading = id; detailErrors.delete(id); repaint();
    try {
      const result = await api('/api/activity/' + encodeURIComponent(id));
      if (root && token === epoch && sequence === detailSequence && s.selected === id) details.set(id, result.item || result);
    } catch (error) { if (root && token === epoch && sequence === detailSequence && error.name !== 'AbortError') detailErrors.set(id, error.message); }
    finally { if (root && token === epoch && sequence === detailSequence) { reading = ''; repaint(); } }
  }
  function changeFilters() {
    const s = state(); s.selected = ''; s.visibleLimit = 50; detailSequence++; listSequence++; clearTimeout(timer); reading = '';
    if (s.from && s.to && s.from > s.to) { s.loading = false; s.more = false; s.error = tr('The end date must be on or after the start date.', '종료일은 시작일과 같거나 이후여야 합니다.'); repaint(); return; }
    root.querySelector('[data-ac-scroll]').scrollTop = 0;
    load('replace');
  }
  async function mutate(id, url, body = {}) {
    if (pending.has(id)) return;
    const token = epoch; pending.add(id); state().error = ''; repaint();
    try {
      await api(url, body);
      if (!root || token !== epoch) return;
      details.delete(id); await load('replace');
    } catch (error) { if (root && token === epoch && error.name !== 'AbortError') { state().error = error.message; toast(error.message); } }
    finally { if (token === epoch) { pending.delete(id); if (root) repaint(); } }
  }
  function mount(element, next = 'tasks', params) {
    unmount(); root = element; view = next === 'history' ? 'history' : 'tasks';
    const routeChanged=applyRoute(params,true);
    if (routeChanged||!root.querySelector('.activity-workspace')) root.innerHTML = render(view,params);
    root.onclick = event => {
      const control = event.target.closest('[data-ac-action]'); if (!control || control.disabled) return;
      const { acAction: action, acId: id } = control.dataset, s = state(), item = s.items.find(item => item.id === id);
      if (action === 'select') { s.selected = s.selected === id ? '' : id; detailSequence++; reading = ''; repaint(); if (s.selected && (!details.has(id) || details.get(id).updatedAt !== item?.updatedAt)) read(id); }
      else if (action === 'read') read(id);
      else if (action === 'status') { s.status = s.status === id ? 'all' : id; changeFilters(); }
      else if(action==='clear-scope'){s.routeDefaults=null;s.domain='';s.scope='';s.linkedId='';s.q='';s.qDraft='';s.status='all';s.from='';s.to='';navigate(view==='history'?'activity/all':'tasks/all');}
      else if (action === 'switch-view') navigate(id === 'history' ? 'activity/all' : 'tasks/all');
      else if (action === 'refresh') load('refresh');
      else if (action === 'more' && s.nextCursor && !s.loading) load('more');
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
        if (operation?.method === 'POST' && String(operation.url).startsWith('/api/')) mutate(id, operation.url, operation.body || {});
      }
    };
    root.oninput = event => { if (event.target.dataset.acField === 'q') state().qDraft = event.target.value; };
    root.onchange = event => { const field = event.target.dataset.acField; if (['domain', 'status', 'from', 'to'].includes(field)) { state()[field] = event.target.value;if(field==='domain'){state().scope='';state().linkedId='';} changeFilters(); } };
    root.onsubmit = event => { if (!event.target.matches('[data-ac-search]')) return; event.preventDefault(); state().q = state().qDraft.trim(); changeFilters(); };
    load('replace');
  }
  function unmount() {
    epoch++; listSequence++; detailSequence++; clearTimeout(timer); timer = null;
    for (const request of requests) request.abort(); requests.clear();
    if (root) { root.onclick = null; root.oninput = null; root.onchange = null; root.onsubmit = null; }
    root = null; reading = ''; pending.clear(); parts.clear();
  }
  return { render, mount, unmount };
}
