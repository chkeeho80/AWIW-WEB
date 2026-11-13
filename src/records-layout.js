import { iconPath } from './icons.js';
import { recordActor, recordResult } from './records-presentation.js';

// Four reading layouts share the same Activity owner, controls and detail cache.
export function createRecordsLayout({ state, view, locale, e, title, localized, label, domain, date, button, progress, detail, tools, scopeIndicator, footer, workspaceRoute, details, pending, downloadTransfer, canResume }) {
  const tr = (en, ko) => locale === 'ko' ? ko : en;
  const screen = () => view === 'tasks' ? 'tasks' : state().scope === 'mcp-calls' ? 'ai' : state().scope === 'folder-sync-failures' ? 'sync' : 'activity';
  const n = value => Math.max(0, Number(value) || 0).toLocaleString(locale === 'ko' ? 'ko-KR' : 'en-US');
  const presentation = () => state().presentation || {};
  const allItems = () => [...new Map([...state().items, ...(presentation().folders || []).map(folder => folder.record).filter(Boolean)].map(item => [item.id, item])).values()];
  const icon = name => `<img class="icon" src="${iconPath(name)}" width="16" height="16" alt="">`;
  const tone = item => recordResult(item, locale)?.tone || ({ queued:'neutral', running:'active', failed:'failed', paused:'attention', partial:'attention', interrupted:'attention', complete:'complete' }[item.status] || 'neutral');
  const chip = item => { const text = recordResult(item, locale)?.label || label(item.status); return `<span class="activity-state is-${tone(item)}" title="${e(text)}">${e(text)}</span>`; };
  const clock = value => { const d = new Date(value); return Number.isFinite(d.getTime()) ? d.toLocaleTimeString(locale === 'ko' ? 'ko-KR' : 'en-GB', { hour:'2-digit', minute:'2-digit', hour12:false }) : '—'; };
  const origin = item => { const actor = recordActor(item, details.get(item.id)?.detail, locale); return `<span class="record-actor"><strong>${e(actor.title)}</strong><small title="${e(actor.subtitle)}">${e(actor.subtitle)}</small></span>`; };
  const miniButton = (text, action, id, image) => `<button type="button" class="button records-icon-button" data-ac-action="${action}" data-ac-id="${e(id)}" data-ac-key="${action}:${e(id)}" title="${e(text)}" aria-label="${e(text)}">${icon(image)}</button>`;
  const sourceType = value => ({gallery:tr('Media','미디어'),models:tr('Models','모델')})[value] || value;
  const getCount = id => presentation().categories?.find(item => item.id === id)?.count;

  function categories() {
    if (screen() === 'ai') {
      const actors = presentation().actors || [];
      const active = (kind, clientId = '') => state().actorKind === kind && state().clientId === clientId;
      const choice = (actor, name, subtitle, count) => `<button type="button" class="records-actor-choice" data-ac-action="actor" data-ac-id="${e(actor.kind || '')}" data-ac-client="${e(actor.clientId || '')}" data-ac-key="actor:${e(actor.key || 'all')}"${active(actor.kind || '', actor.clientId || '') ? ' aria-current="page"' : ''}><span class="records-actor-avatar" data-provider="${e(actor.provider || '')}">${e(name.slice(0, 2))}</span><span class="records-actor-copy"><strong>${e(name)}</strong><small title="${e(subtitle)}">${e(subtitle)}</small></span><span>${n(count)}</span></button>`;
      return `<h2 class="records-navigation-title">${e(tr('Execution origins', '실행 주체'))}</h2>${choice({}, tr('All', '전체'), tr('Recorded connections', '기록된 연결'), actors.reduce((sum, item) => sum + item.count, 0))}${actors.map(actor => { const value = recordActor({ domain:'mcp', actor:actor.actor || actor }, {}, locale); return choice(actor, value.title, value.subtitle, actor.count); }).join('')}<p class="records-navigation-note">${e(tr('Client IDs identify approved connections. App names are self-reported, not verified identities.', 'client ID는 승인된 연결의 식별자예요. 앱 이름은 클라이언트가 스스로 밝힌 값이며 확인된 신원이 아닙니다.'))}</p>`;
    }
    const choice = (name, id, category = false) => {
      const selected = category ? state().domain === id && !state().scope : state().scope === id;
      const count = getCount(id);
      return `<button type="button" class="activity-category-button" data-ac-action="${category ? 'category' : 'scope'}" data-ac-id="${e(id)}" data-ac-key="category:${e(id)}"${selected ? ' aria-current="page"' : ''}><span>${e(name)}</span>${count == null ? '' : `<span>${n(count)}</span>`}</button>`;
    };
    const groups = [
      [tr('Create · Director', '만들기 · 연출'), [[tr('Composer', '컴포저'), 'prompts', true], [tr('Director AI', '디렉터 AI'), 'director-ai'], [tr('Prompt AI', '프롬프트 AI'), 'prompt-ai'], [tr('Music AI', '음악 AI'), 'music-ai'], [tr('Radio script AI', '라디오 대본 AI'), 'radio-ai']]],
      [tr('Files · Models', '파일 · 모델'), [[tr('Folder scans', '폴더 스캔'), 'folder-scans'], [tr('Model files', '모델 파일'), 'model-files'], [tr('Model Hub downloads', '모델 허브 다운로드'), 'comfy-model-downloads'], ['Civitai', 'civitai', true], [tr('Civitai downloads', 'Civitai 다운로드'), 'civitai-downloads']]],
      ['ComfyUI', [[tr('Sessions', '실행 환경'), 'comfy-runtime'], [tr('Updates', '업데이트'), 'comfy-updates'], [tr('Custom nodes', '커스텀 노드'), 'comfy-nodes']]],
      [tr('External', '외부'), [[tr('External AI (MCP)', '외부 AI (MCP)'), 'mcp', true]]],
    ];
    return `<nav class="activity-category-tree" aria-label="${e(tr('Categories', '카테고리'))}">${choice(tr('All activity', '전체 활동'), '', true)}${groups.map(([name, choices], index) => `<section class="records-nav-group"><h3><button type="button" class="records-nav-heading" data-ac-action="category" data-ac-id="${['prompts','assets','comfy','mcp'][index]}">${e(name)}</button></h3>${choices.map(args => choice(...args)).join('')}</section>`).join('')}</nav>`;
  }

  function search() { return `<label class="activity-search">${icon('search')}<span class="activity-sr-only">${e(tr('Search tasks and history', '작업 및 기록 검색'))}</span><input type="search" name="activity-search" data-ac-field="q" data-ac-key="search" value="${e(state().qDraft)}" placeholder="${e(tr('Search task, file or folder', '작업·파일·폴더 검색'))}" autocomplete="off"><button type="submit" class="button records-search-submit" aria-label="${e(tr('Search', '검색'))}">${icon('move-right')}</button></label>`; }
  function taskFilters() {
    const choices = (field, values) => `<label><span>${e(field === 'status' ? tr('Status','상태') : field === 'domain' ? tr('Function','기능') : tr('Execution origin','실행 주체'))}</span><select data-ac-field="${field}">${values.map(([value,text])=>`<option value="${value}"${state()[field]===value?' selected':''}>${e(text)}</option>`).join('')}</select></label>`;
    return `<details class="records-category-menu records-task-filter-menu"><summary>${icon('sliders-horizontal')}<span>${e(tr('Filters','필터'))}</span></summary><div>${choices('status',[['all',tr('All statuses','모든 상태')],['active',tr('In progress','진행 중')],['attention',tr('Failed / interrupted','실패 · 중단')],['paused',label('paused')],['complete',label('complete')],['canceled',label('canceled')],['recent',tr('Last 10 minutes','최근 10분')]])}${choices('domain',[['',tr('All categories','모든 카테고리')],...['assets','prompts','comfy','civitai','mcp'].map(key=>[key,domain(key)])])}${choices('actorKind',[['',tr('All origins','모든 실행 주체')],['managed-tunnel','ChatGPT'],['oauth',tr('Connected MCP apps','연결된 MCP 앱')],['native-subscription',tr('Native work conversations','작품 전용 대화')],['unrecorded',tr('Origin not recorded','실행 주체 기록 없음')]])}</div></details>`;
  }
  function period() { return `<details class="records-period"><summary>${e(state().from || state().to ? [state().from, state().to].filter(Boolean).join(' – ') : tr('All dates', '전체 기간'))}${icon('chevron-down')}</summary><div><label>${e(tr('From', '시작일'))}<input type="date" data-ac-field="from" value="${e(state().from)}"></label><label>${e(tr('To', '종료일'))}<input type="date" data-ac-field="to" value="${e(state().to)}"></label>${button(tr('Clear dates', '기간 초기화'), 'clear-dates')}</div></details>`; }
  function filters() {
    if (screen() === 'tasks' || screen() === 'sync') return '';
    const options = [['all', tr('All statuses', '모든 상태')], ['active', tr('In progress', '진행 중')], ['attention', tr('Needs attention', '확인 필요')], ['failed', tr('Failed', '실패')], ['paused', label('paused')], ['complete', label('complete')], ['canceled', label('canceled')], ['recent', tr('Last 10 minutes', '최근 10분')]];
    const select = (field, name, values) => `<label><span class="activity-sr-only">${e(name)}</span><select data-ac-field="${field}">${values.map(([value, text]) => `<option value="${value}"${state()[field] === value ? ' selected' : ''}>${e(text)}</option>`).join('')}</select></label>`;
    if (screen() === 'ai') {
      const choices = [['all', tr('All', '전체')], ['unconfirmed', tr('Unconfirmed result', '결과 불확실')], ['denied', tr('Denied', '거부됨')], ['failed', tr('Failed', '실패')]];
      return `<form class="activity-filters records-ai-filters" data-ac-search><div class="records-result-filters">${choices.map(([id, text]) => `<button type="button" data-ac-action="status" data-ac-id="${id}" data-ac-key="status:${id}" aria-pressed="${state().status === id}">${e(text)} <span>${n(id==='all'?(presentation().statuses||[]).reduce((sum,item)=>sum+item.count,0):presentation().statuses?.find(item=>item.status===id)?.count||0)}</span></button>`).join('')}</div>${period()}</form>`;
    }
    return `<form class="activity-filters" data-ac-search>${search()}${select('status', tr('Status', '상태'), options)}${select('actorKind', tr('Execution origin', '실행 주체'), [['', tr('All origins', '모든 실행 주체')], ['managed-tunnel', 'ChatGPT'], ['oauth', tr('Connected MCP apps', '연결된 MCP 앱')], ['native-subscription', tr('Native work conversations', '작품 전용 대화')], ['unrecorded', tr('Origin not recorded', '실행 주체 기록 없음')]])}${period()}</form>`;
  }
  function summary() {
    if (screen() === 'sync') {
      const folders = presentation().folders || [], active = folders.filter(item => !item.resolved);
      const failures = active.reduce((sum, item) => sum + (Number(item.issueCount) || 0), 0);
      return `<div class="records-sync-counts"><div><strong>${n(active.length)}</strong><span>${e(tr('Folders with issues', '문제가 있는 폴더'))}</span></div><div><strong>${n(failures)}</strong><span>${e(tr('Recorded file issues', '기록된 파일 문제'))}</span></div><div><strong>${n(folders.filter(item => item.resolved).length)}</strong><span>${e(tr('Resolved in the last 7 days', '최근 7일 안에 해결됨'))}</span></div></div>`;
    }
    if(screen()==='tasks'){
      const ready=Number.isFinite(state().counts.actionRequired),section=state().taskPeriod;
      const choices=[['current',tr('Action required','조치 필요'),state().counts.actionRequired],['recent',tr('Recent failures','최근 실패'),state().counts.recentFailures],['earlier',tr('Earlier failures','이전 실패'),state().counts.earlier]];
      const note=!ready?(state().loaded?tr('Task classification is available after the server update.','서버 업데이트 후 새 분류가 적용됩니다.'):tr('Loading task sections…','작업 분류를 불러오는 중…')):section==='recent'?tr('Failed attempts in the last 7 days, not a count of current problems.','최근 7일의 실패 이력이며 현재 문제 수가 아닙니다.'):section==='earlier'?tr('Older failed attempts. Their original records are kept.','7일 이전의 실패 이력입니다. 원래 기록은 보존됩니다.'):tr('Recovery or result checks. Failure history is separate.','복구·결과 확인이 필요한 항목입니다. 실패 이력은 별도로 보관합니다.');
      return `<div class="records-task-period" role="group" aria-label="${e(tr('Task sections','작업 분류'))}">${choices.map(([id,text,count])=>`<button type="button" data-ac-action="task-period" data-ac-id="${id}" aria-pressed="${section===id}"${!ready&&id!=='current'?' disabled':''}>${e(!ready&&id==='current'?tr('Task records','작업 기록'):text)} <span>${ready?n(count):'—'}</span></button>`).join('')}<span class="records-task-policy">${e(note)}</span><a href="#activity/all">${e(tr('All history','전체 기록'))}</a></div>`;
    }
    if (screen() !== 'activity') return '';
    const today = presentation().today;
    if (!today) return '';
    const hours = Array.from({ length:24 }, (_, hour) => Number(today.hours?.[hour]) || 0), max = Math.max(1, ...hours);
    const statusCount = status => n(today.statuses?.find(item => item.status === status)?.count || 0);
    return `<section class="records-today" aria-label="${e(tr('Today’s filtered activity', '오늘의 필터된 활동'))}"><div><small>${e(tr('Today', '오늘'))}</small><strong>${n(today.total)}${e(tr(' records', '건'))}</strong><span>${e(tr('Complete', '완료'))} ${statusCount('complete')} · ${e(tr('Failed', '실패'))} ${statusCount('failed')}</span></div><div class="records-hourly"><div class="records-hour-chart" aria-label="${e(tr('Records by hour', '시간대별 기록 수'))}">${hours.map((count, hour) => `<span style="height:${Math.max(3, count / max * 100)}%" data-active="${count > 0}" title="${hour}:00 · ${n(count)}${e(tr(' records', '건'))}"></span>`).join('')}</div><div class="records-hour-labels"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div></div></section>`;
  }
  function approval(item) {
    const classification = item.executionConfirmation;
    const text = ({ none:tr('Not required', '확인 불필요'), required:tr('Required', '확인 필요') })[classification];
    return `<span class="record-approval" title="${e(tr('Recorded confirmation classification; this is not a saved approval decision.', '기록된 실행 확인 분류이며 실제 승인 결정의 기록은 아닙니다.'))}">${e(text || '—')}</span>`;
  }
  function selection(item) {
    return state().selecting && ['complete', 'canceled', 'failed', 'partial', 'interrupted'].includes(item.status) ? `<label class="activity-row-check"><input type="checkbox" data-ac-check="${e(item.id)}" data-ac-key="check:${e(item.id)}" aria-label="${e(tr('Select', '선택') + ' · ' + title(item))}"${state().checked?.includes(item.id) ? ' checked' : ''}${pending.size ? ' disabled' : ''}></label>` : '';
  }
  function row(item) {
    const selected = state().selected === item.id, kind = screen() === 'ai' ? '' : `<span class="record-kind-icon" data-domain="${e(item.domain)}">${icon(({ assets:'library-big', prompts:'wand-sparkles', comfy:'workflow', civitai:'download', mcp:'plug-zap' })[item.domain] || 'activity')}</span>`;
    const description = screen()==='ai'?[item.toolName,item.target].filter(Boolean).join(' · '):item.target||localized(item,'message')||domain(item.domain);
    return `<li class="activity-item${selected ? ' is-expanded' : ''}" data-ac-item="${e(item.id)}" data-domain="${e(item.domain)}" data-status="${e(item.status)}"><div class="activity-item-main">${selection(item)}<button type="button" class="activity-row" data-ac-action="select" data-ac-id="${e(item.id)}" data-ac-key="select:${e(item.id)}" aria-expanded="${selected}"><time datetime="${e(item.createdAt)}" title="${e(date(item.createdAt))}">${e(clock(item.createdAt))}</time>${kind}${screen() === 'ai' ? origin(item) : ''}<span class="activity-primary"><strong>${e(title(item))}</strong><small title="${e(description)}">${e(description)}</small></span>${screen() === 'ai' ? approval(item) : origin(item)}${chip(item)}</button></div></li>`;
  }
  function taskCard(item) {
    const selected = state().selected === item.id;
    const reason=({ 'unconfirmed-result':tr('Check the original result','원래 작업 결과 확인'), 'resumable-download':tr('Download can be resumed','다운로드 이어받기 가능'), 'disconnected-task':tr('Check the disconnected task','연결이 끊긴 작업 확인'), 'folder-recovery':tr('Check folder preparation','폴더 준비 상태 확인'), 'file-recovery':tr('Check file operation','파일 작업 확인'), 'environment-recovery':tr('Check environment recovery','환경 복구 상태 확인') })[item.taskAttentionReason];
    const actions = (item.controls || []).filter(control => control.method === 'POST' && String(control.url).startsWith('/api/') && ['retry', 'resume'].includes(control.action));
    return `<article class="activity-item records-task-card${selected ? ' is-expanded' : ''}" data-ac-item="${e(item.id)}" data-domain="${e(item.domain)}" data-status="${e(item.status)}">${selection(item)}<button type="button" class="activity-row" data-ac-action="select" data-ac-id="${e(item.id)}" data-ac-key="select:${e(item.id)}" aria-expanded="${selected}">${chip(item)}<span class="activity-primary"><strong>${e(title(item))}</strong>${item.target ? `<small title="${e(item.target)}">${e(item.target)}</small>` : ''}</span>${reason ? `<span class="record-task-reason">${e(reason)}</span>` : ''}${downloadTransfer(item)}${progress(item)}${Number(item.scanHistory?.earlierWarningCount)>0?`<small class="activity-scan-history">${e(tr(`${n(item.scanHistory.earlierWarningCount)} earlier warning attempts in Activity`, `이전 경고 ${n(item.scanHistory.earlierWarningCount)}건은 활동 기록에 보관`))}</small>`:''}${localized(item, 'message') ? `<span class="record-task-message">${e(localized(item, 'message'))}</span>` : ''}<span class="record-task-meta"><span>${e(domain(item.domain))}</span><time>${e(clock(item.updatedAt || item.createdAt))}</time></span></button>${actions.length || recordResult(item, locale)?.uncertain ? `<div class="record-card-actions">${actions.map(control => button(control.action==='retry'&&canResume(item)?tr('Resume download','이어받기'):localized(control, 'label') || tr('Retry', '다시 시도'), 'control', item.id, `data-ac-control="${e(control.action)}"${pending.has(item.id) ? ' disabled' : ''}`)).join('')}${recordResult(item, locale)?.uncertain && workspaceRoute(item) ? button(tr('Check original work', '원래 작업 확인'), 'open', item.id) : ''}</div>` : ''}</article>`;
  }
  function taskCards(items) {
    const groups=new Map(),entries=[];
    for(const item of items){
      // This is explicitly a grouping of equal call/response types, not proof
      // of the same resource, retry, or outcome. Unknown writes stay separate.
      const groupable=item.domain==='mcp'&&item.status==='failed'&&item.toolName&&Number.isInteger(item.responseStatusCode)&&!item.controls?.length&&!recordResult(item,locale)?.uncertain;
      const key=groupable?JSON.stringify([item.toolName,item.responseStatusCode,item.actor?.kind||'',item.actor?.provider||'',item.actor?.clientId||'',item.actor?.grantId||'',item.target||'']):null;
      if(!key){entries.push([item]);continue;}
      if(!groups.has(key)){const group=[];groups.set(key,group);entries.push(group);}groups.get(key).push(item);
    }
    return entries.map(group=>{
      if(group.length===1)return taskCard(group[0]);
      const first=group[0],open=state().selecting||state().expandedTaskGroups?.includes(first.id)||group.some(item=>item.id===state().selected);
      return `<section class="records-task-group"><button type="button" class="records-task-group-heading" data-ac-action="task-group" data-ac-id="${e(first.id)}" aria-expanded="${Boolean(open)}" title="${e(tr('Loaded calls with the same function, connection and response code. Each attempt retains its own record.','같은 기능·연결·응답 코드의 불러온 호출입니다. 각 시도의 기록은 따로 보존됩니다.'))}">${icon(open?'chevron-down':'chevron-right')}<span>${e(title(first))}</span><small>${n(group.length)} · HTTP ${first.responseStatusCode}</small></button>${open?`<div class="records-task-group-items">${group.map(taskCard).join('')}</div>`:''}</section>`;
    }).join('');
  }
  function foldersList() {
    const folders = presentation().folders || [];
    if (!folders.length) return empty();
    const card = folder => {
      const item = folder.record, selected = state().selected === item.id;
      if(folder.resolved) return `<article class="activity-item records-folder-card records-folder-resolved${selected?' is-expanded':''}" data-ac-item="${e(item.id)}"><button type="button" class="activity-row" data-ac-action="select" data-ac-id="${e(item.id)}" data-ac-key="select:${e(item.id)}" aria-expanded="${selected}"><span class="records-folder-heading"><span class="activity-state">${e(sourceType(folder.sourceKind))}</span><strong title="${e(folder.path)}">${e(folder.path)}</strong><span class="activity-state is-complete">${e(tr('Resolved','해결됨'))} · ${e(date(item.updatedAt,true))}</span></span></button></article>`;
      return `<article class="activity-item records-folder-card${selected ? ' is-expanded' : ''}" data-ac-item="${e(item.id)}"><button type="button" class="activity-row" data-ac-action="select" data-ac-id="${e(item.id)}" data-ac-key="select:${e(item.id)}" aria-expanded="${selected}"><span class="records-folder-heading"><span class="activity-state">${e(sourceType(sourceType(folder.sourceKind)) || domain(item.domain))}</span><strong title="${e(folder.path)}">${e(folder.path)}</strong><span class="records-scan-bars" aria-label="${e(tr('Recorded scan attempts', '기록된 스캔 이력'))}">${[...(folder.attempts || [])].reverse().map(attempt => `<span data-status="${e(attempt.status)}" title="${e(date(attempt.createdAt) + ' · ' + label(attempt.status))}"></span>`).join('')}</span></span><span class="records-folder-reasons">${chip(item)}${folder.issueCount ? `<span class="activity-state is-attention">${n(folder.issueCount)} ${e(tr('file issues', '파일 문제'))}</span>` : ''}${[...new Set((folder.issues||[]).map(issue=>localized(issue,'message')||issue.message).filter(Boolean))].slice(0,2).map(reason=>`<span class="activity-state is-attention" title="${e(reason)}">${e(reason)}</span>`).join('')}</span><span class="records-folder-meta"><span>${e(date(item.updatedAt))}</span></span></button><div class="record-card-actions">${button(tr('View scan history', '이 폴더의 스캔 기록'), 'scan-history', item.id)}</div></article>`;
    };
    return `${folders.filter(item => !item.resolved).map(card).join('')}${folders.some(item => item.resolved) ? `<section class="records-resolved"><h3>${e(tr('Resolved in the last 7 days', '최근 7일 안에 해결됨'))}</h3>${folders.filter(item => item.resolved).map(card).join('')}</section>` : ''}`;
  }
  function empty() { return `<div class="activity-empty"><h2>${e(state().loading && !state().loaded ? tr('Loading…', '불러오는 중…') : tr('No matching records', '조건에 맞는 기록이 없습니다'))}</h2><p>${e(screen() === 'tasks' ? tr('New scans, downloads and background tasks appear here.', '새 스캔·다운로드·백그라운드 작업이 여기에 표시됩니다.') : tr('Change a filter or return after your next task.', '필터를 바꾸거나 다음 작업 후에 확인하세요.'))}</p></div>`; }
  function list() {
    if (screen() === 'sync') return foldersList();
    if (screen() === 'tasks') {
      if(['recent','earlier'].includes(state().taskPeriod))return `<section class="records-earlier"><h2 class="records-lane-heading"><span>${e(state().taskPeriod==='recent'?tr('Recent failure history','최근 실패 이력'):tr('Earlier failure history','이전 실패 이력'))}</span><small>${n(state().items.length)} / ${n(state().total)}</small></h2><div class="records-earlier-grid">${taskCards(state().items)||`<p class="records-lane-empty">${e(state().loading?tr('Loading records…','기록을 불러오는 중…'):tr('No failed attempts in this period','이 기간의 실패 이력이 없습니다'))}</p>`}</div></section>`;
      const lanes = [['attention', Number.isFinite(state().counts.actionRequired)?tr('Action required', '조치 필요'):tr('Recorded attempts','기록된 시도'), ['failed', 'partial', 'interrupted']], ['running', tr('In progress', '진행 중'), ['running','paused']], ['queued', tr('Queued', '대기 중'), ['queued']], ['recent', tr('Recently completed', '최근 완료'), ['complete', 'canceled']]];
      return `<div class="records-board">${lanes.map(([key, name, statuses]) => { const items = state().items.filter(item => statuses.includes(item.status)); return `<section class="records-lane" data-lane="${key}"><h2 class="records-lane-heading"><span>${e(name)}</span><small title="${e(tr('Loaded items / all items needing action','불러온 항목 / 전체 조치 대상'))}">${n(items.length)}${key==='attention'&&Number(state().counts.actionRequired)>items.length?' / '+n(state().counts.actionRequired):''}</small></h2><div class="records-lane-list">${key==='attention'&&state().approvalNotice?`<article class="records-task-card records-approval-card"><strong>${e(tr('AI application requests','AI 앱 작업 요청'))}</strong><p>${e(state().approvalNotice)}</p>${button(tr('Review requests','요청 검토'),'approvals')}</article>`:''}${taskCards(items) || `<p class="records-lane-empty">${e(tr('No tasks', '작업 없음'))}</p>`}</div></section>`; }).join('')}</div>`;
    }
    if (!state().items.length) return empty();
    let lastDay = '';
    const rows = state().items.map(item => { const day = date(item.createdAt, true), heading = screen() !== 'ai' && day !== lastDay ? `<li class="activity-date-heading"><h2>${e(day)}</h2></li>` : ''; lastDay = day; return heading + row(item); }).join('');
    return `${screen() === 'ai' ? `<div class="record-column-headings"><span>${e(tr('Time', '시각'))}</span><span>${e(tr('Origin', '실행 주체'))}</span><span>${e(tr('Request', '요청'))}</span><span>${e(tr('Confirmation', '실행 확인'))}</span><span>${e(tr('Result', '결과'))}</span></div>` : ''}<ul class="activity-list">${rows}</ul>`;
  }
  function selectedDetail() {
    const item = allItems().find(item => item.id === state().selected);
    if (!item) return `<p class="record-inspector-empty">${icon('activity')}<span>${e(tr('Select a record to see its details.', '기록을 선택하면 상세정보를 볼 수 있습니다.'))}</span></p>`;
    const info = details.get(item.id)?.detail, actor = recordActor(item, info, locale), result = recordResult(item, locale);
    const {body,actions} = detail(item);
    const folder = presentation().folders?.find(folder => folder.latestActivityId === item.id);
    const stage = item.phase || item.progress?.label;
    return `<header class="record-detail-heading">${chip(item)}${miniButton(tr('Close details', '상세 접기'), 'select', item.id, 'x')}<h2>${e(title(item))}</h2><p>${e(date(item.createdAt))}${actor.title ? ` · ${e(actor.title)}` : ''}</p></header><div class="record-detail-body">${item.taskFollowUp==='later-start-observed'?`<section class="record-follow-up"><strong>${e(tr('A later server start was observed.','이후 서버 시작이 확인됐습니다.'))}</strong><p>${e(tr('This is a past call record, not a restart waiting to run or cancel. The original response status is retained.','실행이나 취소를 기다리는 재시작 요청이 아닙니다. 원래 호출의 응답 기록은 보존됩니다.'))}</p></section>`:''}${result?.uncertain ? `<section class="record-uncertain"><strong>${e(tr('The response stopped before the result was confirmed.', '결과 확인 전에 응답이 끊겼습니다.'))}</strong><p>${e(tr('Check the original work before retrying. Sending it again may create a second result.', '같은 요청을 다시 보내면 결과가 두 번 만들어질 수 있어요. 원래 작업부터 확인하세요.'))}</p>${workspaceRoute(item) ? button(tr('Check original work', '원래 작업 상태 확인'), 'open', item.id) : ''}</section>` : ''}${screen() === 'tasks' && stage ? `<section class="records-stages"><h3>${e(tr('Recorded stage', '기록된 단계'))}</h3><p>${icon(item.status === 'complete' ? 'check' : 'activity')}<span>${e(stage)}</span></p>${progress(item)}</section>` : ''}<dl class="record-origin"><div><dt>${e(tr('Execution origin', '실행 주체'))}</dt><dd>${e(actor.title)}</dd></div>${actor.clientId ? `<div><dt>Client ID</dt><dd>${e(actor.clientId)}</dd></div>` : ''}${actor.claimed ? `<div><dt>${e(tr('Client name (self-reported)', '클라이언트가 밝힌 이름'))}</dt><dd>${e(actor.claimed)}</dd></div>` : ''}</dl>${actor.clientId ? `<p class="record-origin-note">${e(tr('App names are self-reported, not verified identities.', '앱 이름은 클라이언트가 스스로 밝힌 값이며 확인된 신원이 아닙니다.'))}</p>` : ''}${body}${folder?.attempts?.length ? `<section class="records-scan-history"><h3>${e(tr('Recent scan attempts', '최근 스캔 이력'))}</h3>${folder.attempts.map(attempt => `<p><time>${e(date(attempt.createdAt))}</time><span>${e(label(attempt.status))}</span></p>`).join('')}</section>` : ''}</div>${actions.slice(0,-6)}${actor.clientId?button(tr('Only this client','이 클라이언트 기록만 보기'),'client',item.id,`data-ac-client="${e(actor.clientId)}"`):''}${item.scanHistory||folder?button(tr('View scan history','이 폴더의 스캔 기록'),'scan-history',item.id):''}</div>`;
  }
  function headerTools() {
    if (screen() === 'tasks') return ['recent','earlier'].includes(state().taskPeriod)?'':button(tr('Dismiss completed', '완료한 작업 닫기'), 'dismiss-completed', '', pending.size || !Number(state().counts.recent) ? 'disabled' : '');
    if (screen() === 'ai') return `<a class="button" href="#settings/ai-connections">${e(tr('AI connections', 'AI 연결 설정'))}</a>`;
    if (screen() === 'sync') return `<a class="button" href="#assets/models">${e(tr('Manage folders', '폴더 관리'))}</a>`;
    return miniButton(tr('Export loaded records', '불러온 기록 내보내기'), 'export', '', 'download');
  }
  function render() {
    const kind = screen(), sidebar = ['activity', 'ai'].includes(kind);
    return `<div class="activity-studio records-studio" data-activity-view="${view}" data-record-screen="${kind}"><div class="records-toolbar">${['tasks','ai'].includes(kind) ? `<form class="activity-filters" data-ac-search>${search()}${kind==='tasks'?taskFilters():''}</form>` : ''}<div data-ac-part="header-tools">${headerTools()}</div></div><section class="activity-workspace" data-record-screen="${kind}" data-record-selected="${Boolean(state().selected)}" aria-label="${e(tr('Records', '기록'))}">${sidebar ? `<aside class="records-navigation" data-ac-part="categories">${categories()}</aside>` : ''}<div class="activity-main"><div class="activity-fixed">${filters()}<div data-ac-part="summary">${summary()}</div><div data-ac-part="scope">${scopeIndicator()}</div><div data-ac-part="error"></div></div><div class="activity-scroll${kind === 'ai' ? ' records-ai-table' : ''}" data-ac-scroll tabindex="0" aria-label="${e(view === 'tasks' ? tr('Task list', '작업 목록') : tr('Activity list', '활동 목록'))}"><div data-ac-part="list">${list()}</div><div class="activity-more" data-ac-part="footer">${footer()}</div></div><footer class="activity-tools" data-ac-part="tools">${tools()}</footer></div><aside class="record-inspector" data-ac-part="detail" aria-label="${e(tr('Record details', '기록 상세'))}">${selectedDetail()}</aside></section></div>`;
  }
  return { categories, filters, summary, list, selectedDetail, headerTools, render };
}
