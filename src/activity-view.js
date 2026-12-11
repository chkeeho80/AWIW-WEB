import {createRecordsLayout} from './records-layout.js';
const ACTIVE = new Set(['queued', 'running']);
const ATTENTION = new Set(['paused', 'failed', 'partial', 'interrupted']);
export const TERMINAL = new Set(['complete', 'canceled', 'failed', 'partial', 'interrupted']);
export const workspaceRoute = item => {
  if (item?.domain === 'prompts') {
    if (item.action === 'radio-ai') return '#director/canvas';
    if (item.action === 'music-ai') return '#composer/music';
    if (item.action === 'director-ai') return '#director/canvas';
    if (item.action === 'image-remix') return '#composer/image';
    // Saved prompts have no screen of their own any more; their records stay in Activity.
    if (['prompt-saved', 'prompt-updated', 'prompt-removed'].includes(item.action)) return '#activity/all';
    // Prompt writing by the local AI now happens where pictures are made.
    return '#composer/image';
  }
  return item?.route?.replace(/^#assets\/gallery(?=\?|$)/, '#assets/images').replace(/^#(?:composer|director)\/(?:radio|music-video|film|ai-influencer|works|set-studio|blender)(?=\?|$).*/, '#director/canvas');
};
const domains = { assets: ['Assets', '자산'], comfy: ['Comfy', 'Comfy'], civitai: ['Civitai', 'Civitai'], prompts: ['Composer', '컴포저'], mcp: ['External AI', '외부 AI'] };
const scopes = {
  'folder-scans': {domain:'assets',label:['Folder scans','폴더 스캔']},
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
export const scopeConfig=value=>Object.hasOwn(scopes,value)?scopes[value]:null;
const statuses = {
  queued: ['Queued', '대기 중'], running: ['Running', '진행 중'], paused: ['Paused', '일시 정지'],
  complete: ['Complete', '완료'], canceled: ['Canceled', '취소됨'], failed: ['Failed', '실패'],
  partial: ['Partially complete', '일부 완료'], interrupted: ['Interrupted', '중단됨'],
};
export const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

export function createActivityView({ state: snapshot, view, details, detailErrors, actionErrors, pending, reading, logStates, locale }, { escapeHtml = escape } = {}) {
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

  const categories = () => layout.categories();
  const summary = () => layout.summary();
  const filters = () => layout.filters();
  function tools() {
    const s = state();
    if(s.scope==='folder-sync-failures')return `<p>${Number(s.presentation?.folders?.length||0).toLocaleString()} ${e(tr('folders','폴더'))}</p><div>${button(tr('Refresh','새로고침'),'refresh','',s.loading&&!s.background?'disabled':'')}</div>`;
    const checked=s.checked||[],selectable=s.items.filter(item=>TERMINAL.has(item.status)).slice(0,100),all=selectable.length>0&&selectable.every(item=>checked.includes(item.id));
    const selection=view==='tasks'?`${s.selecting?`<label class="activity-select-all"><input type="checkbox" data-ac-check="all" data-ac-key="check:all" ${all?'checked':''} ${pending.size||!selectable.length?'disabled':''}><span>${e(tr('Select shown','표시된 항목 선택'))}</span></label><span class="activity-selection-count">${e(tr(`${checked.length} selected`,`${checked.length}개 선택`))}</span>${button(tr('Close selected','선택 항목 닫기'),'dismiss-selected','',pending.size||!checked.length?'disabled':'')}`:''}${button(s.selecting?tr('Done','선택 끝내기'):tr('Select','선택'),'toggle-selection','',pending.size?'disabled':'')}`:'';
    return `<p>${e(s.loaded ? tr(s.items.length<s.total?`${number(s.items.length)} of ${number(s.total)} records`:`${number(s.total)} ${Number(s.total) === 1 ? 'record' : 'records'}`, s.items.length<s.total?`${number(s.total)}개 중 ${number(s.items.length)}개 표시`:`${number(s.total)}개 기록`) : tr('Loading tasks…', '작업 불러오는 중…'))}${view === 'tasks' ? `<span title="${e(tr('Closing tasks keeps their records in Activity. Repeated scan warnings are grouped by folder.', '작업을 닫아도 활동 기록은 보관됩니다. 반복된 스캔 경고는 폴더별로 묶습니다.'))}">${e(tr('History is kept when tasks are closed', '닫은 작업도 활동 기록에 보관'))}</span>` : ''}</p><div>${selection}${button(s.loading && !s.background && !s.more ? tr('Refreshing…', '새로고침 중…') : tr('Refresh', '새로고침'), 'refresh', '', s.loading && !s.background ? 'disabled' : '')}</div>`;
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
    const body = `<div id="activity-detail-${e(item.id)}" class="activity-detail" data-ac-detail="${e(item.id)}" role="region" aria-label="${e(title(item) + ' · ' + tr('Details', '상세정보'))}">${actionErrors.has(item.id) ? `<p class="activity-error" role="alert">${e(actionErrors.get(item.id))}</p>` : ''}${detailErrors.has(item.id) ? `<p class="activity-error" role="alert">${e(detailErrors.get(item.id))} ${button(tr('Try again', '다시 시도'), 'read', item.id)}</p>` : ''}${!info ? `<p class="activity-detail-loading" role="status">${e(reading === item.id ? tr('Loading details…', '상세정보 불러오는 중…') : tr('Details are unavailable.', '상세정보를 불러오지 못했습니다.'))}</p>` : `<dl class="activity-facts">${[[tr('Started', '시작'), item.startedAt || item.createdAt], ...(item.finishedAt ? [[tr('Finished', '종료'), item.finishedAt]] : [[tr('Updated', '갱신'), item.updatedAt]])].map(([text, time]) => `<div><dt>${e(text)}</dt><dd>${e(date(time))}</dd></div>`).join('')}${(info.facts || []).map(fact => `<div><dt>${e(localized(fact, 'label'))}</dt><dd>${e(localized(fact, 'value') || fact.value)}</dd></div>`).join('')}</dl>${(localized(info, 'message') || info.message) ? `<p class="activity-message">${e(localized(info, 'message') || info.message)}</p>` : ''}${info.errors?.length ? `<section class="activity-problems"><h3>${e(tr('What happened', '확인할 내용'))}</h3><ul>${info.errors.map(error => `<li>${error.target ? `<strong>${e(error.target)}</strong>` : ''}<span>${e(localized(error, 'message') || error.message)}</span></li>`).join('')}</ul></section>` : ''}${info.log ? `<details class="activity-log" data-ac-log ${logStates.get(item.id)?.open ? 'open' : ''}><summary>${e(tr('View log', '로그 보기'))}</summary><pre>${e(Array.isArray(info.log) ? info.log.join('\n') : info.log)}</pre></details>` : ''}`} </div>`;
    const footer = `<div class="record-inspector-actions">${actions.map(control => button(localized(control, 'label') || tr('Continue', '계속'), 'control', item.id, `data-ac-control="${e(control.action)}" ${pending.has(item.id) || pending.has('*') ? 'disabled' : ''}`)).join('')}${workspaceRoute(item) ? button(tr('Open workspace', '관련 화면 열기'), 'open', item.id) : ''}${view === 'tasks' && TERMINAL.has(item.status) ? button(tr('Dismiss from tasks', '작업 목록에서 닫기'), 'dismiss', item.id, pending.has(item.id) || pending.has('*') ? 'disabled' : '') : ''}</div>`;
    return {body,actions:footer};
  }
  const list = () => layout.list();
  const selectedDetail = () => layout.selectedDetail();
  function footer() {
    const s = state();
    if(s.scope==='folder-sync-failures')return '';
    return s.nextCursor ? button(s.more ? tr('Loading…', '불러오는 중…') : tr('Load more', '더 보기'), 'more', '', s.loading && !s.background ? 'disabled' : '') : '';
  }
  const layout = createRecordsLayout({state,view,locale,e,title,localized,label,domain,date,button,progress,detail,tools,scopeIndicator,footer,workspaceRoute,details,pending,downloadTransfer,canResume});
  const render = () => layout.render();
  return { summary, scopeIndicator, categories, filters, tools, list, footer, headerTools:layout.headerTools, selectedDetail, render };
}
