import {recordActor,recordResult,recordTabs} from './records-presentation.js';
const ACTIVE = new Set(['queued', 'running']);
const ATTENTION = new Set(['paused', 'failed', 'partial', 'interrupted']);
export const TERMINAL = new Set(['complete', 'canceled', 'failed', 'partial', 'interrupted']);
export const workspaceRoute = item => {
  if (item?.domain === 'prompts') {
    if (['prompt-saved', 'prompt-updated', 'prompt-removed'].includes(item.action)) return '#assets/prompts';
    if (item.action === 'radio-ai') return '#director/radio';
    if (item.action === 'music-ai') return '#composer/music';
    if (item.action === 'director-ai') return '#director/film';
    if (item.action === 'image-remix') return '#composer/image';
    return '#composer/prompt';
  }
  return item?.route?.replace(/^#assets\/gallery(?=\?|$)/, '#assets/images').replace(/^#composer\/radio(?=\?|$)/, '#director/radio');
};
const domains = { assets: ['Assets', '자산'], comfy: ['Comfy', 'Comfy'], civitai: ['Civitai', 'Civitai'], prompts: ['Composer', '컴포저'], mcp: ['External AI', '외부 AI'] };
const scopes = {
  'mcp-calls': { domain:'mcp', label:['MCP execution history','MCP 실행 기록'] },
  'folder-sync-failures': {domain:'assets',label:['Folder sync issues','폴더 동기화 실패']},
  'model-files': { domain:'assets', label:['Model file history','모델 파일 기록'] },
  'comfy-updates': { domain:'comfy', label:['Comfy update history','Comfy 업데이트 기록'] },
  'comfy-nodes': { domain:'comfy', label:['Custom node history','커스텀 노드 기록'] },
  'comfy-runtime': { domain:'comfy', label:['Comfy session history','Comfy 실행 기록'] },
  'comfy-model-downloads': { domain:'comfy', label:['Model Hub downloads','모델 허브 다운로드 기록'] },
  'prompt-ai': { domain:'prompts', label:['Prompt AI history','프롬프트 AI 기록'] },
  'music-ai': { domain:'prompts', label:['Music AI history','음악 AI 기록'] },
  'radio-ai': { domain:'prompts', label:['Radio script AI history','라디오 대본 AI 기록'] },
  'director-ai': { domain:'prompts', label:['Director planning history','디렉터 계획 기록'] },
  'civitai-downloads': { domain:'civitai', label:['Civitai download history','Civitai 다운로드 기록'] },
};
const scopeLabels = {
  'mcp-calls': ['MCP calls', 'MCP 호출'],
  'folder-sync-failures': ['Folder sync issues','폴더 동기화 실패'],
  'model-files': ['Model files', '모델 파일'],
  'comfy-updates': ['Updates', '업데이트'],
  'comfy-nodes': ['Custom nodes', '커스텀 노드'],
  'comfy-runtime': ['Sessions', '실행 환경'],
  'comfy-model-downloads': ['Model downloads', '모델 다운로드'],
  'prompt-ai': ['Prompt AI', '프롬프트 AI'],
  'music-ai': ['Music AI', '음악 AI'],
  'radio-ai': ['Radio script AI', '라디오 대본 AI'],
  'director-ai': ['Director AI', '디렉터 AI'],
  'civitai-downloads': ['Downloads', '다운로드'],
};
export const scopeConfig=value=>Object.hasOwn(scopes,value)?scopes[value]:null;
const statuses = {
  queued: ['Queued', '대기 중'], running: ['Running', '진행 중'], paused: ['Paused', '일시 정지'],
  complete: ['Complete', '완료'], canceled: ['Canceled', '취소됨'], failed: ['Failed', '실패'],
  partial: ['Partially complete', '일부 완료'], interrupted: ['Interrupted', '중단됨'],
};
const categoryPaths = {
  all: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
  assets: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  prompts: '<path d="m3 18 11-11 4 4L7 22l-4-4ZM13 8l4 4M5 3v4M3 5h4M19 3v4M17 5h4M20 17v4M18 19h4"/>',
  comfy: '<path d="M9 3h6v6H9zM3 15h6v6H3zM15 15h6v6h-6zM12 9v3M6 15v-3h12v3"/>',
  civitai: '<circle cx="12" cy="12" r="9"/><path d="m16 8-2 6-6 2 2-6 6-2Z"/>',
  mcp: '<path d="M9 7H6a4 4 0 0 0 0 8h3m6-8h3a4 4 0 0 1 0 8h-3M8 11h8m-8 2h8"/>',
};
const categoryIcon = key => `<svg class="activity-category-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${categoryPaths[key] || categoryPaths.all}</svg>`;
export const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

export function createActivityView({ state: snapshot, view, details, detailErrors, actionErrors, pending, reading, logStates, locale, expandedCategories }, { escapeHtml = escape } = {}) {
  const e = escapeHtml, tr = (en, ko) => locale === 'ko' ? ko : en;
  const state = () => snapshot;
  function scopeIndicator(){
    const s=state();if(!s.linkedId&&!s.sourceId&&!s.clientId)return '';
    const text=s.clientId?tr('Client','클라이언트')+' · '+s.clientId:s.sourceId?tr('Scan history for this folder','이 폴더의 스캔 기록'):tr('Selected activity record','선택한 활동 기록');
    return `<div class="activity-linked-record"><span>${e(text)}</span>${button(tr('View all activity','전체 활동 보기'),'clear-scope')}</div>`;
  }

  const localized = (item, field) => item?.[field + (locale === 'ko' ? 'Ko' : 'En')] || item?.[field + 'En'] || item?.[field + 'Ko'] || '';
  const title = item => localized(item, 'title') || tr('Background task', '백그라운드 작업');
  const label = status => statuses[status] ? tr(...statuses[status]) : tr('Unknown status', '알 수 없는 상태');
  const domain = value => domains[value] ? tr(...domains[value]) : tr('Other', '기타');
  const isDownload = item => item?.domain === 'civitai' && item.action === 'download' || item?.domain === 'comfy' && item.action === 'model-download';
  const canResume = item => isDownload(item) && ['failed', 'canceled', 'interrupted'].includes(item.status) && item.resumeAvailable === true;
  const retryHelp = item => canResume(item)
    ? tr('Retry checks the source and resumes saved data when available.', '다시 시도하면 배포 정보를 확인하고 저장된 부분이 유효할 때 이어받아요.')
    : tr('Retry restarts incomplete files; completed files are kept.', '미완료 파일은 처음부터 다시 받아요. 완료된 파일은 보관해요.');
  function downloadTransfer(item) {
    if (!isDownload(item)) return '';
    const engine = item.transfer?.engine === 'aria2' ? 'aria2' : item.transfer?.engine === 'builtin' ? tr('Built-in downloader', '기본 다운로더') : '';
    const resumed = item.transfer?.engine === 'aria2' && item.transfer.resumed === true ? ACTIVE.has(item.status) ? tr('Resuming saved data', '저장된 부분 이어받는 중') : tr('Saved data resumed', '저장된 부분 이어받음') : '';
    const parts = [engine, resumed, ...(canResume(item) ? [tr('Resume available', '이어받기 가능')] : [])].filter(Boolean);
    return parts.length ? `<small class="activity-download-transfer"${['failed', 'canceled', 'interrupted'].includes(item.status) ? ` title="${e(retryHelp(item))}"` : ''}>${e(parts.join(' · '))}</small>` : '';
  }
  const stamp = item => item.createdAt || item.startedAt;
  const date = (value, dayOnly = false) => {
    const parsed = new Date(value);
    if (!value || !Number.isFinite(parsed.getTime())) return tr('Time unavailable', '시간 정보 없음');
    return new Intl.DateTimeFormat(locale === 'ko' ? 'ko-KR' : 'en-US', dayOnly
      ? { year: 'numeric', month: 'short', day: 'numeric' }
      : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(parsed);
  };
  const button = (text, action, id = '', attributes = '') => {
    const item = state().items.find(item => item.id === id), retry = action === 'control' && attributes.includes('data-ac-control="retry"') && isDownload(item);
    return `<button type="button" class="button" data-ac-action="${action}" data-ac-id="${e(id)}" data-ac-key="${e(action + ':' + id + (attributes.match(/data-ac-control="([^"]+)"/)?.[1] || ''))}" ${attributes}${retry ? ` title="${e(retryHelp(item))}"` : ''}>${e(text)}</button>`;
  };
  const number = value => Math.max(0, Number(value) || 0).toLocaleString(locale === 'ko' ? 'ko-KR' : 'en-US');
  const count = key => number(state().counts[key]);
  const statusTone = status => ACTIVE.has(status) ? 'active' : status === 'failed' ? 'failed' : ATTENTION.has(status) ? 'attention' : status === 'complete' ? 'complete' : 'neutral';

  function categories() {
    const s = state();
    const choice = (text, action, id, selected, child = false) => `<button type="button" class="activity-category-button${child ? ' is-child' : ''}" data-ac-action="${action}" data-ac-id="${e(id)}" data-ac-key="${action}:${e(id)}"${selected ? ' aria-current="page"' : ''}>${child ? '' : categoryIcon(id || 'all')}<span>${e(text)}</span></button>`;
    return `<nav class="activity-category-tree" aria-label="${e(tr('Categories', '카테고리'))}">${choice(tr('All categories', '모든 카테고리'), 'category', '', !s.domain && !s.scope)}${['assets', 'prompts', 'comfy', 'civitai', 'mcp'].map(key => {
      const open = expandedCategories.has(key), childrenId = `activity-category-${key}`;
      const children = Object.entries(scopes).filter(([, config]) => config.domain === key);
      return `<div class="activity-category-group${s.domain === key ? ' is-current-group' : ''}" data-domain="${key}"><div class="activity-category-row"><button type="button" class="activity-category-disclosure" data-ac-action="toggle-category" data-ac-id="${key}" data-ac-key="toggle-category:${key}" aria-expanded="${open}" aria-controls="${childrenId}" aria-label="${e((open ? tr('Collapse', '접기') : tr('Expand', '펼치기')) + ' · ' + domain(key))}"><svg class="activity-category-chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 6 6 6-6 6"/></svg></button>${choice(domain(key), 'category', key, s.domain === key && !s.scope)}</div><div id="${childrenId}" class="activity-category-children"${open ? '' : ' hidden'}>${children.map(([scope]) => choice(tr(...scopeLabels[scope]), 'scope', scope, s.scope === scope, true)).join('')}</div></div>`;
    }).join('')}</nav>`;
  }

  function summary() {
    const s = state();
    const context = scopeConfig(s.scope) ? tr(...scopeConfig(s.scope).label) : s.domain ? domain(s.domain) : view === 'history' ? tr('All activity', '전체 활동') : tr('All tasks', '모든 작업');
    if (view === 'history') return `<div class="activity-counts activity-history-summary"><p><strong>${e(context)}</strong><span>${count('history')}</span></p><button type="button" class="activity-history-link" data-ac-action="switch-view" data-ac-key="switch-view" data-ac-id="tasks">${e(tr('Current tasks', '현재 작업 보기'))}<span aria-hidden="true"> →</span></button></div>`;
    return `<div class="activity-counts" aria-label="${e(tr('Task summary', '작업 요약'))}"><div class="activity-summary-heading"><strong class="activity-context">${e(context)}</strong><button type="button" class="activity-history-link" data-ac-action="switch-view" data-ac-key="switch-view" data-ac-id="history">${e(tr('View history', '활동 기록 보기'))}<span aria-hidden="true"> →</span></button></div><div class="activity-summary-metrics">${[
      ['active', tr('In progress', '진행 중')], ['attention', tr('Needs attention', '확인 필요')], ['recent', tr('Recently completed', '최근 완료')],
    ].map(([key, text]) => `<button type="button" class="activity-count is-${key}" data-ac-action="status" data-ac-id="${key}" data-ac-key="status:${key}" aria-pressed="${s.status === key}"><strong>${count(key)}</strong><span>${e(text)}</span></button>`).join('')}</div></div>`;
  }
  function filters() {
    const s = state();
    const choices = [['all', tr('All statuses', '모든 상태')], ['active', tr('In progress', '진행 중')], ['attention', tr('Needs attention', '확인 필요')], ['paused', label('paused')], ['complete', label('complete')], ['canceled', label('canceled')], ['recent', view === 'history' ? tr('Finished in last 10 minutes', '최근 10분 내 종료') : tr('Recently completed', '최근 완료')]];
    const actors=[['',tr('All origins','모든 실행 주체')],['managed-tunnel','ChatGPT'],['oauth',tr('Connected MCP apps','연결된 MCP 앱')],['native-subscription',tr('Native work conversations','작품 전용 대화')],['unrecorded',tr('Origin not recorded','실행 주체 기록 없음')]];
    return `<form class="activity-filters" data-ac-search><label class="activity-search"><span class="activity-sr-only">${e(tr('Search tasks and history', '작업 및 기록 검색'))}</span><input type="search" name="activity-search" data-ac-field="q" value="${e(s.qDraft)}" placeholder="${e(tr('Search task, file or folder', '작업·파일·폴더 검색'))}" autocomplete="off"><button type="submit" class="button">${e(tr('Search', '검색'))}</button></label><label><span class="activity-sr-only">${e(tr('Execution origin','실행 주체'))}</span><select data-ac-field="actorKind">${actors.map(([key,text])=>`<option value="${key}"${(s.actorKind||'')===key?' selected':''}>${e(text)}</option>`).join('')}</select></label><details class="records-category-menu"><summary>${e(tr('Function','기능'))} · ${e(s.domain?domain(s.domain):tr('All','전체'))}</summary><div data-ac-part="categories">${categories()}</div></details><label><span class="activity-sr-only">${e(tr('Status', '상태'))}</span><select data-ac-field="status">${choices.map(([key, text]) => `<option value="${key}" ${s.status === key ? 'selected' : ''}>${e(text)}</option>`).join('')}</select></label>${view === 'history' ? `<details class="records-period"><summary>${e(tr('Period','기간'))}${s.from||s.to?' · '+e([s.from,s.to].filter(Boolean).join(' – ')):''}</summary><div><label class="activity-date"><span>${e(tr('From', '시작일'))}</span><input type="date" data-ac-field="from" value="${e(s.from)}"></label><label class="activity-date"><span>${e(tr('To', '종료일'))}</span><input type="date" data-ac-field="to" value="${e(s.to)}"></label></div></details>` : ''}</form>`;
  }
  function tools() {
    const s = state();
    const checked=s.checked||[],selectable=s.items.filter(item=>TERMINAL.has(item.status)).slice(0,100),all=selectable.length>0&&selectable.every(item=>checked.includes(item.id));
    const selection=view==='tasks'?`${s.selecting?`<label class="activity-select-all"><input type="checkbox" data-ac-check="all" data-ac-key="check:all" ${all?'checked':''} ${pending.size||!selectable.length?'disabled':''}><span>${e(tr('Select shown','표시된 항목 선택'))}</span></label><span class="activity-selection-count">${e(tr(`${checked.length} selected`,`${checked.length}개 선택`))}</span>${button(tr('Close selected','선택 항목 닫기'),'dismiss-selected','',pending.size||!checked.length?'disabled':'')}`:''}${button(s.selecting?tr('Done','선택 끝내기'):tr('Select','선택'),'toggle-selection','',pending.size?'disabled':'')}`:'';
    return `<p>${e(s.loaded ? tr(`${number(s.total)} ${Number(s.total) === 1 ? 'record' : 'records'}`, `${number(s.total)}개 기록`) : tr('Loading tasks…', '작업 불러오는 중…'))}${view === 'tasks' ? `<span title="${e(tr('Closing tasks keeps their records in Activity. Repeated scan warnings are grouped by folder.', '작업을 닫아도 활동 기록은 보관됩니다. 반복된 스캔 경고는 폴더별로 묶습니다.'))}">${e(tr('History is kept when tasks are closed', '닫은 작업도 활동 기록에 보관'))}</span>` : ''}</p><div>${selection}${view === 'tasks'&&!s.selecting ? button(tr('Dismiss completed', '완료한 작업 닫기'), 'dismiss-completed', '', pending.size || !Number(s.counts.recent) ? 'disabled' : '') : ''}${button(s.loading && !s.background && !s.more ? tr('Refreshing…', '새로고침 중…') : tr('Refresh', '새로고침'), 'refresh', '', s.loading && !s.background ? 'disabled' : '')}</div>`;
  }
  function progress(item) {
    const value = item.progress;
    if (!value || !Number.isFinite(Number(value.total)) || Number(value.total) <= 0) return '';
    const done = Math.max(0, Math.min(Number(value.total), Number(value.completed) || 0));
    const unit = ({ files: tr('files', '파일'), images: tr('images', '이미지'), models: tr('models', '모델'), stages: tr('stages', '단계'), candidates: tr('candidates', '후보') })[value.unit] || '';
    const amount = amount => { if (value.unit !== 'bytes') return number(amount); const scale = Math.min(4, Math.max(0, Math.floor(Math.log2(Math.max(1, amount)) / 10))); return `${(amount / 1024 ** scale).toLocaleString(locale === 'ko' ? 'ko-KR' : 'en-US', { maximumFractionDigits: 1 })} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][scale]}`; };
    return `<div class="activity-progress"><progress value="${done}" max="${Number(value.total)}" aria-label="${e(title(item))}"></progress><span>${amount(done)} / ${amount(value.total)}${unit ? ' ' + e(unit) : ''}</span></div>`;
  }
  function detail(item) {
    const cached = details.get(item.id), info = cached?.detail;
    const actions = (item.controls || []).filter(control => control.method === 'POST' && String(control.url || '').startsWith('/api/')).map(control => control.action === 'retry' && canResume(item) ? { ...control, labelEn: 'Resume download', labelKo: '이어받기' } : control);
    return `<div id="activity-detail-${e(item.id)}" class="activity-detail" data-ac-detail="${e(item.id)}" role="region" aria-label="${e(title(item) + ' · ' + tr('Details', '상세정보'))}">${actionErrors.has(item.id) ? `<p class="activity-error" role="alert">${e(actionErrors.get(item.id))}</p>` : ''}${detailErrors.has(item.id) ? `<p class="activity-error" role="alert">${e(detailErrors.get(item.id))} ${button(tr('Try again', '다시 시도'), 'read', item.id)}</p>` : ''}${!info ? `<p class="activity-detail-loading" role="status">${e(reading === item.id ? tr('Loading details…', '상세정보 불러오는 중…') : tr('Details are unavailable.', '상세정보를 불러오지 못했습니다.'))}</p>` : `<dl class="activity-facts">${[[tr('Started', '시작'), item.startedAt || item.createdAt], ...(item.finishedAt ? [[tr('Finished', '종료'), item.finishedAt]] : [[tr('Updated', '갱신'), item.updatedAt]])].map(([text, time]) => `<div><dt>${e(text)}</dt><dd>${e(date(time))}</dd></div>`).join('')}${(info.facts || []).map(fact => `<div><dt>${e(localized(fact, 'label'))}</dt><dd>${e(localized(fact, 'value') || fact.value)}</dd></div>`).join('')}</dl>${(localized(info, 'message') || info.message) ? `<p class="activity-message">${e(localized(info, 'message') || info.message)}</p>` : ''}${info.errors?.length ? `<section class="activity-problems"><h3>${e(tr('What happened', '확인할 내용'))}</h3><ul>${info.errors.map(error => `<li>${error.target ? `<strong>${e(error.target)}</strong>` : ''}<span>${e(localized(error, 'message') || error.message)}</span></li>`).join('')}</ul></section>` : ''}${info.log ? `<details class="activity-log" data-ac-log ${logStates.get(item.id)?.open ? 'open' : ''}><summary>${e(tr('View log', '로그 보기'))}</summary><pre>${e(Array.isArray(info.log) ? info.log.join('\n') : info.log)}</pre></details>` : ''}`}<div class="activity-detail-actions">${actions.map(control => button(localized(control, 'label') || tr('Continue', '계속'), 'control', item.id, `data-ac-control="${e(control.action)}" ${pending.has(item.id) || pending.has('*') ? 'disabled' : ''}`)).join('')}${workspaceRoute(item) ? button(tr('Open workspace', '관련 화면 열기'), 'open', item.id) : ''}${view === 'tasks' && TERMINAL.has(item.status) ? button(tr('Dismiss from tasks', '작업 목록에서 닫기'), 'dismiss', item.id, pending.has(item.id) || pending.has('*') ? 'disabled' : '') : ''}</div></div>`;
  }
  function row(item) {
    const selected = state().selected === item.id;
    const checking=view==='tasks'&&state().selecting,selectable=TERMINAL.has(item.status),checked=(state().checked||[]).includes(item.id);
    const check=checking?`<label class="activity-row-check">${selectable?`<input type="checkbox" data-ac-check="${e(item.id)}" data-ac-key="check:${e(item.id)}" aria-label="${e(tr('Select','선택')+' · '+title(item)+' · '+(item.target||date(stamp(item))))}" ${checked?'checked':''} ${pending.size?'disabled':''}>`:'<span aria-hidden="true"></span>'}</label>`:'';
    const earlier=Number(item.scanHistory?.earlierWarningCount)||0;
    const message=localized(item,'message');
    const summary=`${message?`<small class="activity-stage-summary">${e(message)}</small>`:''}${earlier?`<small class="activity-scan-history">${e(tr(`${number(earlier)} earlier warning attempts in Activity`, `이전 경고 ${number(earlier)}건은 활동 기록에 보관`))}</small>`:''}`;
    const actor=recordActor(item,details.get(item.id)?.detail,locale),result=recordResult(item,locale);
    return `<li class="activity-item ${selected ? 'is-expanded' : ''}" data-ac-item="${e(item.id)}" data-domain="${e(Object.hasOwn(domains, item.domain) ? item.domain : 'other')}" data-status="${e(item.status)}"><div class="activity-item-main">${check}<button type="button" class="activity-row" data-ac-action="select" data-ac-id="${e(item.id)}" data-ac-key="select:${e(item.id)}" aria-expanded="${selected}" ${selected ? `aria-controls="activity-detail-${e(item.id)}"` : ''}><time datetime="${e(stamp(item) || '')}">${e(date(stamp(item)))}</time><span class="record-actor"><strong>${e(actor.title)}</strong><small title="${e(actor.subtitle)}">${e(actor.subtitle)}</small></span><span class="activity-primary"><strong>${e(title(item))}</strong>${item.target ? `<small title="${e(item.target)}">${e(item.target)}</small>` : ''}${downloadTransfer(item)}${progress(item)}${summary}</span><span class="activity-domain">${e(domain(item.domain))}</span><span class="activity-state is-${result?.tone||statusTone(item.status)}">${e(result?.label||label(item.status))}</span></button></div></li>`;
  }
  function tabs(){return `<nav class="records-tabs" aria-label="${e(tr('Records','기록'))}">${recordTabs(view,state(),locale).map(tab=>`<a href="${e(tab.href)}"${tab.active?' aria-current="page"':''}>${e(tab.label)}</a>`).join('')}</nav>`;}
  function selectedDetail(){
    const item=state().items.find(item=>item.id===state().selected);
    if(!item)return `<p class="record-inspector-empty">${e(tr('Select a record','기록을 선택하세요'))}</p>`;
    const info=details.get(item.id)?.detail,actor=recordActor(item,info,locale),result=recordResult(item,locale);
    return `<header class="record-detail-heading"><span class="activity-state is-${result?.tone||statusTone(item.status)}">${e(result?.label||label(item.status))}</span>${button(tr('Close details','상세 접기'),'select',item.id)}<h2>${e(title(item))}</h2><p>${e(date(stamp(item)))}</p></header>${result?.uncertain?`<section class="record-uncertain"><strong>${e(tr('The response stopped before the result was confirmed.','결과 확인 전에 응답이 끊겼습니다.'))}</strong><p>${e(tr('Check the original operation before submitting it again. Retrying may create a second result.','다시 요청하기 전에 원래 작업 상태를 확인하세요. 같은 요청을 다시 보내면 결과가 중복될 수 있습니다.'))}</p></section>`:''}<dl class="record-origin"><div><dt>${e(tr('Execution origin','실행 주체'))}</dt><dd>${e(actor.title)}</dd></div>${actor.clientId?`<div><dt>${e(tr('Client ID','클라이언트 ID'))}</dt><dd>${e(actor.clientId)}</dd></div>`:''}${actor.claimed?`<div><dt>${e(tr('Client name (self-reported)','클라이언트가 밝힌 이름'))}</dt><dd>${e(actor.claimed)}</dd></div>`:''}</dl>${actor.clientId?`<p class="record-origin-note">${e(tr('The client ID identifies the approved connection. The app name is reported by the client.','클라이언트 ID는 승인된 연결의 식별자입니다. 앱 이름은 클라이언트가 스스로 밝힌 값입니다.'))}</p>${button(tr('Only this client','이 클라이언트 기록만 보기'),'client',item.id,`data-ac-client="${e(actor.clientId)}"`)}`:''}${detail(item)}${item.scanHistory?`<div class="activity-scan-history-action">${button(tr('View this folder’s scan history','이 폴더의 스캔 기록 보기'),'scan-history',item.id)}</div>`:''}`;
  }
  function list() {
    const s = state();
    if (!s.items.length) return `<div class="activity-empty"><h2>${e(s.loading && !s.background ? tr('Loading…', '불러오는 중…') : s.q || s.domain || s.status !== 'all' || s.from || s.to ? tr('No matching records', '조건에 맞는 기록이 없습니다') : view === 'tasks' ? tr('No tasks need your attention', '확인할 작업이 없습니다') : tr('No activity yet', '아직 활동 기록이 없습니다'))}</h2><p>${e(view === 'tasks' ? tr('New scans, downloads and background tasks will appear here.', '새 스캔·다운로드·백그라운드 작업이 여기에 표시됩니다.') : tr('Completed work is kept here so you can look back later.', '완료한 작업을 나중에도 확인할 수 있습니다.'))}</p></div>`;
    let lastDay = '';
    return `<ul class="activity-list">${s.items.map(item => {
      const day = date(item.createdAt, true), heading = day !== lastDay ? `<li class="activity-date-heading"><h2>${e(day)}</h2></li>` : ''; lastDay = day;
      return heading + row(item);
    }).join('')}</ul>`;
  }
  function footer() {
    const s = state();
    return s.nextCursor ? button(s.more ? tr('Loading…', '불러오는 중…') : tr('Load more', '더 보기'), 'more', '', s.loading && !s.background ? 'disabled' : '') : '';
  }
  function render() {
    const heading = view === 'tasks' ? tr('Current tasks', '현재 작업') : tr('Activity history', '활동 기록');
    const description = view === 'tasks' ? tr('Follow progress, resolve issues and return to your work.', '진행 상황을 확인하고 필요한 작업을 이어가세요.') : tr('A record of your scans, downloads and creative work.', '스캔·다운로드·창작 작업의 기록을 살펴보세요.');
    return `<div class="activity-studio records-studio" data-activity-view="${view}"><header class="studio-heading activity-studio-heading"><div><h1>${e(heading)}</h1></div><p>${e(description)}</p></header><section class="activity-workspace" data-record-selected="${Boolean(state().selected)}" aria-label="${e(tr('Records','기록'))}"><div class="activity-main"><div class="activity-fixed"><div data-ac-part="tabs">${tabs()}</div><div data-ac-part="summary">${summary()}</div><div data-ac-part="scope">${scopeIndicator()}</div>${filters()}<div data-ac-part="error">${state().error || state().actionError ? `<p class="activity-error" role="alert">${e(state().error || state().actionError)}</p>` : ''}</div><div class="record-column-headings" aria-hidden="true"><span>${e(tr('Time','시각'))}</span><span>${e(tr('Origin','실행 주체'))}</span><span>${e(tr('What happened','무엇을'))}</span><span>${e(tr('Function','기능'))}</span><span>${e(tr('Result','결과'))}</span></div></div><div class="activity-scroll" data-ac-scroll tabindex="0" aria-label="${e(view === 'tasks' ? tr('Task list', '작업 목록') : tr('Activity list', '활동 목록'))}"><div data-ac-part="list">${list()}</div><div class="activity-more" data-ac-part="footer">${footer()}</div></div><footer class="activity-tools" data-ac-part="tools">${tools()}</footer></div><aside class="record-inspector" data-ac-part="detail" aria-label="${e(tr('Record details','기록 상세'))}">${selectedDetail()}</aside></section></div>`;
  }
  return { summary, scopeIndicator, categories, filters, tools, list, footer, tabs, selectedDetail, render };
}
