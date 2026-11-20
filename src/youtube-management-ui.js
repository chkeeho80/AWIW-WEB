import { getLocale } from './i18n.js';
import { renderIcon } from './icons.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const text = (en, ko) => getLocale() === 'ko' ? ko : en;
const READ_REPORTS = ['summary','daily','videos','retention','traffic'];
const READ_OPERATIONS = new Set(['videos','analytics','video','playlists','items','comments','replies','history']);
const FINAL_OPERATIONS = new Set(['completed','denied','expired','failed','uncertain']);
const FINAL_JOBS = new Set(['complete','completed','succeeded','failed','uncertain','canceled','cancelled']);
const safeMessage = (reason,{readOnly=false}={}) => ({
  youtube_schedule_invalid:text('Enter a valid Korean date and time.','한국 기준 날짜와 시각을 입력하세요.'),
  youtube_schedule_expired:text('Choose a later publication time.','예약 공개 시각을 더 나중으로 선택하세요.'),
  youtube_schedule_ineligible:text('Scheduling requires a private video that has never been public.','공개한 적이 없는 비공개 영상만 예약할 수 있습니다.'),
  youtube_schedule_separate:text('Review the schedule separately from other changes.','예약은 다른 영상 정보와 별도로 검토하세요.'),
  youtube_schedule_missing:text('This video has no schedule to cancel.','취소할 예약이 없습니다.'),
  youtube_schedule_rejected:text('YouTube rejected this schedule. Check the time and publication history.','YouTube가 예약을 거절했습니다. 시각과 이전 공개 여부를 확인하세요.'),
  youtube_auth_required:text('Reconnect Google to continue.','Google 계정을 다시 연결하세요.'),
  youtube_scope_mismatch:text('Authorize the required permission first.','필요한 권한을 먼저 승인하세요.'),
  youtube_scope_required:text('Authorize the required permission first.','필요한 권한을 먼저 승인하세요.'),
  youtube_permission_denied:text('This account cannot perform that action. Check its permission.','이 계정에서 실행할 수 없습니다. 권한을 확인하세요.'),
  youtube_quota_exceeded:text('The YouTube API quota has been reached. Wait for the quota to reset before sending a new request.','YouTube API 할당량에 도달했습니다. 할당량이 초기화된 뒤 새 요청을 보내세요.'),
  youtube_comments_disabled:text('Comments are turned off for this video. Choose another video to read comments.','이 영상은 댓글이 사용 중지되어 있습니다. 다른 영상의 댓글을 조회하세요.'),
  youtube_analytics_unsupported:text('This report is not available for the selected video or period. Choose another report or period.','선택한 영상이나 기간에서는 이 보고서를 제공하지 않습니다. 다른 보고서나 기간을 선택하세요.'),
  youtube_analytics_disabled:text('Enable YouTube Analytics API in Google Cloud.','Google Cloud에서 YouTube Analytics API를 사용 설정하세요.'),
  youtube_api_disabled:text('Enable the required YouTube API in Google Cloud.','Google Cloud에서 필요한 YouTube API를 사용 설정하세요.'),
  youtube_connection_busy:text('Wait for the current YouTube task to finish.','진행 중인 YouTube 작업이 끝날 때까지 기다리세요.'),
  youtube_job_capacity:text('The retained YouTube job store is full. Existing requests are preserved.','YouTube 작업 기록 저장소가 가득 찼습니다. 기존 요청 기록은 보존되어 있어요.'),
}[reason?.code] || (readOnly ? ({
  youtube_network:text('Google could not be reached. Check your connection and read again.','Google에 연결하지 못했습니다. 연결 상태를 확인한 뒤 다시 조회하세요.'),
  youtube_api_error:text('YouTube could not complete this read. Try reading again.','YouTube에서 조회를 완료하지 못했습니다. 다시 조회하세요.'),
  youtube_read_timeout:text('The YouTube read timed out. Try reading again.','YouTube 조회 응답 시간이 초과됐습니다. 다시 조회하세요.'),
  youtube_channel_not_owned:text('This channel is not available to the connected account. Read your channel again.','연결된 계정에서 이 채널을 확인할 수 없습니다. 내 채널을 다시 조회하세요.'),
}[reason?.code] || text('Could not load YouTube data. Try reading again.','YouTube 정보를 불러오지 못했습니다. 다시 조회하세요.')) : text('The request could not be completed. Check the same request’s status before trying another action.','요청을 완료하지 못했습니다. 다른 작업을 요청하기 전에 현재 요청의 상태를 확인하세요.')));

// Drafts belong to this owner, not to the account status DOM. A focus/status
// refresh can replace that DOM without losing a typed upload or reply.
export function createYouTubeManagementUi({fetchImpl = (...args) => fetch(...args), escapeHtml = escape, toast = () => {}, onWriteStateChange = () => {}, sourcePickerFactory, pollMs = 1500} = {}) {
  const esc = value => escapeHtml(String(value ?? ''));
  const icon = name => renderIcon(({'lock':'circle-info','chart-no-axes-combined':'activity','list-video':'list','minus':'x'})[name]||name,{size:15});
  let host = null, context = {}, epoch = 0, busy = '', error = '', notice = '', dialog = null, picker = null, pickerHost = null, timer = null;
  let receipt = null, job = null, operationId = '', submitted = null, submitting = false, reviewBusy = false;
  const controllers = new Set();
  const now = new Date(), end = new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-1)), start = new Date(end.getTime()-27*86400000);
  const fields = {
    report:'summary',startDate:start.toISOString().slice(0,10),endDate:end.toISOString().slice(0,10),
    uploadTitle:'',uploadDescription:'',uploadTags:'',uploadPrivacy:'private',uploadTime:'',uploadCategory:'22',uploadKids:'',uploadSynthetic:'yes',
    videoId:'',editTitle:'',editDescription:'',editTags:'',editPrivacy:'private',editTime:'',editKids:'',editSynthetic:'',
    playlistTitle:'',playlistDescription:'',playlistPrivacy:'private',playlistVideoId:'',commentVideoId:'',
  };
  let compared = new Set(), analysis = null, analysisLoaded = false, videos = [], videosLoaded = false, videosNext = '', videoPages = [], videoPage = '';
  let asset = null, video = null, playlists = [], playlistsLoaded = false, playlistsNext = '', playlistPages = [], playlistPage = '', selectedPlaylist = '', playlistItems = [], itemsLoaded = false, itemsNext = '', itemPages = [], itemPage = '';
  let comments = [], commentsLoaded = false, commentsNext = '', commentPages = [], commentPage = '', replies = new Map(), replyDrafts = new Map(), jobs = [], links = [], historyLoaded = false;
  const doc = () => host?.ownerDocument;
  const caps = () => context.status?.capabilities || {read:context.status?.connected === true};
  const connected = () => context.status?.connected === true;
  const can = feature => connected() && caps()[feature] === true;
  const channelId = () => context.channelId || '';
  const valid = token => Boolean(host?.isConnected && token === epoch);
  const scheduleRejected = () => submitted && Object.hasOwn(submitted.input,'publishAt') && (job ? job.status==='failed'&&job.errorCode?.startsWith('youtube_schedule_') : receipt?.status==='failed');
  const activeWrite = () => submitting || !scheduleRejected() && Boolean(job ? !['complete','completed','succeeded','canceled','cancelled'].includes(job.status) : receipt && !['denied','expired'].includes(receipt.status));
  const disabled = value => value ? 'disabled' : '';
  const label = (key,en,ko,type='text',extra='') => `<label class="ytm-field"><span>${text(en,ko)}</span><input type="${type}" data-ytm-field="${key}" value="${esc(fields[key])}" ${extra}></label>`;
  const area = (key,en,ko,rows=3,max=5000) => `<label class="ytm-field"><span>${text(en,ko)}</span><textarea data-ytm-field="${key}" rows="${rows}" maxlength="${max}">${esc(fields[key])}</textarea></label>`;
  const options = (values,selected) => values.map(([value,title])=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(title)}</option>`).join('');
  const privacy = key => `<label class="ytm-field"><span>${text('Visibility','공개 범위')}</span><select data-ytm-field="${key}">${options([['private',text('Private','비공개')],['unlisted',text('Unlisted','일부 공개')],['public',text('Public','공개')],...(key==='uploadPrivacy'?[['scheduled',text('Schedule publication','예약 공개')]]:[])],fields[key])}</select></label>`;
  function kstInput(value) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms + 9 * 3600000).toISOString().slice(0,-1).replace(/\.000$/, '') : '';
  }
  const kstLabel = value => kstInput(value).replace('T',' ') + ' KST';
  const scheduleField = key => label(key,'Public release time (KST)','예약 공개 시각 (한국 시간)','datetime-local','step="any"');
  function scheduleView() {
    const at = video.status?.publishAt, isPrivate = video.status?.privacyStatus === 'private';
    const current = at ? kstLabel(at) : video.schedule?.state === 'unknown' ? text('Unknown','확인 필요') : text('No schedule','예약 없음');
    return `<section class="ytm-editor"><div class="ytm-section-title"><h3>${text('Scheduled publishing','예약 공개')}</h3><span>${esc(current)}</span></div>${isPrivate&&can('manage')?`<div class="ytm-form">${scheduleField('editTime')}<div class="ytm-inline">${button('schedule-review',at?text('Review new time','예약 변경 검토'):text('Review schedule','예약 검토'),{off:activeWrite()})}${at?button('schedule-cancel',text('Cancel schedule','예약 취소'),{off:activeWrite()}):''}</div></div>`:''}</section>`;
  }
  const kids = key => `<label class="ytm-field"><span>${text('Audience','시청자층')}</span><select data-ytm-field="${key}">${options([['',text('Not specified','미지정')],['yes',text('Made for kids','아동용')],['no',text('Not made for kids','아동용 아님')]],fields[key])}</select></label>`;
  const synthetic = key => `<label class="ytm-field"><span>${text('AI use (altered or synthetic content)','AI 사용(합성 콘텐츠)')}</span><select data-ytm-field="${key}">${options([['',text('Not specified','미지정')],['yes',text('Yes · YouTube adds a label','예 · 유튜브가 라벨 표시')],['no',text('No','아니요')]],fields[key])}</select></label>`;
  function button(action,title,{primary=false,off=false,name='',id=''}={}) {return `<button type="button" class="button ${primary?'primary':''}" data-ytm-action="${action}" ${id?`data-ytm-id="${esc(id)}"`:''} ${disabled(Boolean(busy)||off)}>${name?icon(name):''}${esc(title)}</button>`;}
  function permission(feature) {return `<p class="ytm-gate">${icon('lock')}${text(`Enable ${feature} permission in the account panel and reconnect Google to use this feature.`,`계정 패널에서 ${({analytics:'분석',upload:'업로드',manage:'관리'})[feature]} 권한을 선택한 뒤 Google을 다시 연결하세요.`)}</p>`;}
  const empty = message => `<div class="ytm-empty">${icon('play')}<p>${esc(message)}</p></div>`;
  function selectVideo(key,title) {return `<label class="ytm-field"><span>${esc(title)}</span><select data-ytm-field="${key}"><option value="">${text('Choose a video','영상 선택')}</option>${options(videos.map(row=>[row.videoId,row.title]),fields[key])}</select></label>`;}
  function pagination(prefix,next,pages) {return `<div class="youtube-pagination"><span>${text('Page','페이지')} ${pages.length+1}</span><div>${button(prefix+'-previous',text('Previous','이전'),{off:!pages.length,name:'chevron-left'})}${button(prefix+'-next',text('Next','다음'),{off:!next,name:'chevron-right'})}</div></div>`;}
  function taskCard() {
    if(!operationId)return '';
    const state = job?.status || (receipt?.status==='completed'?'queued':receipt?.status) || 'unknown';
    const good = ['complete','completed','succeeded'].includes(state), final = job ? FINAL_JOBS.has(state) : FINAL_OPERATIONS.has(state);
    return `<section class="ytm-task ${good?'is-complete':''}" role="status"><div><strong>${text('YouTube request','YouTube 요청')}</strong><span class="ytm-task-state">${esc(statusLabel(state))}</span></div><p>${esc(submitted?.title || receipt?.title || '')}</p>${job?.result?.videoId ? `<a href="https://www.youtube.com/watch?v=${encodeURIComponent(job.result.videoId)}" target="_blank" rel="noopener noreferrer">${text('Open video on YouTube','YouTube에서 영상 열기')}</a>`:''}${job?.errorCode?.startsWith('youtube_schedule_')?`<p>${esc(safeMessage({code:job.errorCode}))}</p>`:['uncertain','failed','unknown'].includes(state)?`<p>${text('Nothing is automatically repeated. Check this request and your channel before submitting another.','자동으로 다시 실행하지 않습니다. 다른 요청 전에 이 요청과 채널의 실제 상태를 확인하세요.')}</p>`:''}<div class="ytm-inline">${button('operation-check',text('Check status','상태 확인'),{name:'refresh-cw'})}${receipt?.status==='pending'?button('operation-review',text('Review request','요청 검토')):''}${final&&(['complete','completed','succeeded','denied','expired'].includes(state)||scheduleRejected())?button('operation-clear',text('Dismiss','닫기')):''}</div></section>`;
  }
  function statusLabel(value) {return ({pending:text('Needs approval','승인 대기'),queued:text('Queued','대기 중'),running:text('Running','진행 중'),complete:text('Completed','완료'),completed:text('Completed','완료'),succeeded:text('Completed','완료'),failed:text('Failed · check status','실패 · 상태 확인'),uncertain:text('Result not confirmed','결과 확인 필요'),unknown:text('Status not confirmed','상태 확인 필요'),denied:text('Denied','거절됨'),expired:text('Expired','만료됨'),canceled:text('Canceled','취소됨')})[value] || text('Check status','상태 확인');}
  function analyticsView() {
    const reportNames = {summary:text('Summary','요약'),daily:text('Daily','일별'),videos:text('Video comparison','영상 비교'),retention:text('Retention','시청 유지'),traffic:text('Traffic sources','유입 경로')};
    return `<section class="ytm-section"><div class="ytm-section-title"><h3>${text('Channel analytics','채널 분석')}</h3><span class="settings-field-note">${text('YouTube Analytics API','YouTube Analytics API')}</span></div>${!can('analytics')?permission('analytics'):''}<div class="ytm-analytics-controls"><label class="ytm-field"><span>${text('Report','보고서')}</span><select data-ytm-field="report">${options(READ_REPORTS.map(value=>[value,reportNames[value]]),fields.report)}</select></label>${label('startDate','From','시작','date')}${label('endDate','To','종료','date')}${button('analytics',text('Read report','보고서 조회'),{primary:true,off:!can('analytics')||!channelId(),name:'chart-no-axes-combined'})}</div><div class="ytm-inline ytm-presets">${[7,28,90].map(days=>button('period',text(`${days} days`,`${days}일`),{id:String(days)})).join('')}<span>${text('Recent dates may not yet be available.','최근 날짜의 데이터는 아직 집계되지 않을 수 있어요.')}</span></div><details class="ytm-comparison" ${fields.report==='retention'||fields.report==='videos'?'open':''}><summary>${text('Compare or filter videos','비교·필터할 영상')} <span>${compared.size}/20</span></summary><div class="ytm-comparison-heading">${button('videos',text('Read uploaded videos','업로드한 영상 조회'),{off:!connected()||!channelId(),name:'refresh-cw'})}</div>${videos.length?`<div class="ytm-video-checks">${videos.map(row=>`<label><input type="checkbox" data-ytm-compare="${esc(row.videoId)}" ${compared.has(row.videoId)?'checked':''}><span>${esc(row.title)}</span></label>`).join('')}</div>`:`<p class="settings-field-note">${text('Read your uploaded videos to choose a comparison.','업로드한 영상을 조회하면 비교할 수 있어요.')}</p>`}<p class="settings-field-note">${text('Retention requires one selected video. Other reports accept up to 20.','시청 유지는 영상 한 개가 필요합니다. 다른 보고서는 최대 20개를 선택할 수 있어요.')}</p></details>${analysisLoaded?renderAnalysis():empty(text('Choose a period and read a report.','기간을 선택하고 보고서를 조회하세요.'))}</section>`;
  }
  function renderAnalysis() {
    if(analysis?.status==='no_data'||!analysis?.rows?.length)return `<div class="ytm-no-data"><strong>—</strong><h3>${text('No data for this period','이 기간의 데이터 없음')}</h3><p>${text('YouTube returned no rows. This does not mean zero views.','YouTube에서 반환한 데이터가 없습니다. 조회수가 0이라는 뜻은 아니에요.')}</p></div>`;
    const columns = Array.isArray(analysis.columns)?analysis.columns:[],rows=analysis.rows.slice(0,500);
    const titles={views:text('Views','조회수'),estimatedMinutesWatched:text('Watch time (min)','시청 시간(분)'),averageViewDuration:text('Avg. view duration (sec)','평균 시청(초)'),averageViewPercentage:text('Avg. viewed (%)','평균 시청 비율(%)'),subscribersGained:text('Subscribers gained','구독자 증가'),subscribersLost:text('Subscribers lost','구독자 감소'),day:text('Date','날짜'),video:text('Video','영상'),elapsedVideoTimeRatio:text('Video position','재생 위치'),audienceWatchRatio:text('Audience ratio','시청 유지 비율'),relativeRetentionPerformance:text('Relative retention','상대 시청 유지'),insightTrafficSourceType:text('Traffic source','유입 경로')};
    const display=(value,column)=>value===null||value===undefined?'—':column?.name==='video'?videos.find(row=>row.videoId===value)?.title || String(value):typeof value==='number'?new Intl.NumberFormat(getLocale()==='ko'?'ko-KR':'en-US',{maximumFractionDigits:3}).format(value):String(value);
    const gain=rows[0]?.[columns.findIndex(column=>column.name==='subscribersGained')],loss=rows[0]?.[columns.findIndex(column=>column.name==='subscribersLost')];
    const net=typeof gain==='number'&&typeof loss==='number'?`<div><span>${text('Net subscribers','순 구독자 증가')}</span><strong>${esc(display(gain-loss))}</strong></div>`:'';
    const cards=analysis.report==='summary'?`<div class="ytm-metrics">${columns.map((column,index)=>`<div><span>${esc(titles[column.name]||column.name)}</span><strong>${esc(display(rows[0]?.[index],column))}</strong></div>`).join('')}${net}</div>`:'';
    let chart='';
    const x=columns.findIndex(row=>row.name==='day'),y=columns.findIndex(row=>row.name==='views');
    if(analysis.report==='daily'&&x>=0&&y>=0&&rows.length>1&&rows.every(row=>typeof row[y]==='number'&&Number.isFinite(row[y]))) {
      const max=Math.max(...rows.map(row=>row[y]),1),points=rows.map((row,index)=>`${(index/(rows.length-1)*900).toFixed(2)},${(130-row[y]/max*120).toFixed(2)}`).join(' ');
      chart=`<figure class="ytm-chart"><figcaption>${text('Views · daily','일별 조회수')}</figcaption><svg viewBox="0 0 900 140" role="img" aria-label="${text('Daily views chart; exact values are in the table below','일별 조회수 그래프. 정확한 값은 아래 표에 있어요.')}" preserveAspectRatio="none"><path d="M0 130H900" class="ytm-chart-axis"/><polyline points="${points}"/></svg></figure>`;
    }
    return `${cards}${chart}${analysis.rows.length>rows.length?`<p class="settings-field-note">${text(`Showing ${rows.length} of ${analysis.rows.length} returned rows. Use a shorter period to see every row.`,`조회한 ${analysis.rows.length}개 중 ${rows.length}개를 표시합니다. 전체를 보려면 기간을 줄이세요.`)}</p>`:''}<div class="ytm-table-scroll"><table class="ytm-table"><caption>${text('Returned report data','조회된 보고서 데이터')} · ${esc(analysis.startDate)} — ${esc(analysis.endDate)}</caption><thead><tr>${columns.map(column=>`<th scope="col">${esc(titles[column.name]||column.name)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${columns.map((column,index)=>`<td>${esc(display(row[index],column))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function videosView() {
    return `<div class="ytm-two-column"><section class="ytm-section"><div class="ytm-section-title"><h3>${text('Uploaded videos','업로드한 영상')}</h3>${button('videos',text('Read videos','영상 조회'),{off:!connected()||!channelId(),name:'refresh-cw'})}</div>${videosLoaded?videos.length?`<div class="ytm-video-list">${videos.map(row=>`<button type="button" class="ytm-video-item ${fields.videoId===row.videoId?'is-selected':''}" data-ytm-action="video-read" data-ytm-id="${esc(row.videoId)}" ${disabled(Boolean(busy))}><span class="youtube-upload-icon">${icon('play')}</span><span><strong>${esc(row.title)}</strong><small>${esc(row.privacyStatus||'')} · ${esc((row.videoPublishedAt||row.publishedAt||'').slice(0,10))}</small></span>${icon('chevron-right')}</button>`).join('')}</div>${pagination('videos',videosNext,videoPages)}`:empty(text('No uploaded videos returned.','조회된 영상이 없습니다.')):empty(text('Read your uploaded videos to inspect or edit them.','업로드한 영상을 조회한 뒤 상세 정보를 확인하거나 수정하세요.'))}${video?editVideoView():''}</section><section class="ytm-section"><div class="ytm-section-title"><h3>${text('Upload an AWIW video','AWIW 영상 업로드')}</h3><span class="youtube-readonly">${text('Private by default','기본 비공개')}</span></div>${!can('upload')?permission('upload'):''}<div class="ytm-asset-choice">${asset?`<span class="youtube-upload-icon">${icon('video')}</span><span><strong>${esc(asset.name||asset.filename||asset.file||asset.title||asset.id)}</strong><small>${text('Registered AWIW video','등록된 AWIW 영상')}</small></span>`:`<span class="settings-field-note">${text('Choose a registered video from your library.','라이브러리에 등록된 영상을 선택하세요.')}</span>`}${button('asset',asset?text('Change video','영상 변경'):text('Choose video','영상 선택'),{off:!can('upload'),name:'folder-open'})}</div><div class="ytm-form">${label('uploadTitle','Title','제목','text','maxlength="100"')}${area('uploadDescription','Description','설명',4)}${label('uploadTags','Tags · comma separated','태그 · 쉼표로 구분','text','maxlength="500"')}<div class="ytm-form-row">${privacy('uploadPrivacy')}${kids('uploadKids')}${synthetic('uploadSynthetic')}</div>${fields.uploadPrivacy==='scheduled'?scheduleField('uploadTime'):''}<label class="ytm-field"><span>${text('Category','카테고리')}</span><select data-ytm-field="uploadCategory">${options([['22',text('People & Blogs','인물·블로그')],['1',text('Film & Animation','영화·애니메이션')],['10',text('Music','음악')],['23',text('Comedy','코미디')],['24',text('Entertainment','엔터테인먼트')],['27',text('Education','교육')]],fields.uploadCategory)}</select></label><div class="ytm-form-footer"><span>${text('Uploads start only after reviewing and approving the exact request.','요청 내용을 검토하고 승인한 뒤에만 업로드합니다.')}</span>${button('upload-review',text('Review upload','업로드 검토'),{primary:true,off:!can('upload')||!channelId()||!asset||activeWrite(),name:'upload'})}</div></div></section></div>`;
  }
  function editVideoView() {return `<section class="ytm-editor"><div class="ytm-section-title"><h3>${text('Video details','영상 상세')}</h3><a href="https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}" target="_blank" rel="noopener noreferrer">${text('Open','열기')} ${icon('arrow-up-right')}</a></div>${!can('manage')?permission('manage'):''}<div class="ytm-form">${label('editTitle','Title','제목','text','maxlength="100"')}${area('editDescription','Description','설명',4)}${label('editTags','Tags · comma separated','태그 · 쉼표로 구분','text','maxlength="500"')}<div class="ytm-form-row">${privacy('editPrivacy')}${kids('editKids')}${synthetic('editSynthetic')}</div>${button('video-review',text('Review changes','변경 검토'),{primary:true,off:!can('manage')||activeWrite(),name:'check'})}</div>${scheduleView()}</section>`;}
  function playlistsView() {
    const selected=playlists.find(row=>row.id===selectedPlaylist);
    return `<div class="ytm-two-column"><section class="ytm-section"><div class="ytm-section-title"><h3>${text('My playlists','내 재생목록')}</h3>${button('playlists',text('Read playlists','재생목록 조회'),{off:!connected()||!channelId(),name:'refresh-cw'})}</div>${playlistsLoaded?playlists.length?`<div class="ytm-playlists">${playlists.map(row=>`<button type="button" class="ytm-playlist ${row.id===selectedPlaylist?'is-selected':''}" data-ytm-action="playlist-items" data-ytm-id="${esc(row.id)}" ${disabled(Boolean(busy))}>${icon('list-video')}<span><strong>${esc(row.title)}</strong><small>${esc(row.privacyStatus)} · ${esc(row.itemCount??'—')} ${text('videos','개 영상')}</small></span>${icon('chevron-right')}</button>`).join('')}</div>${pagination('playlists',playlistsNext,playlistPages)}`:empty(text('No playlists returned.','조회된 재생목록이 없습니다.')):empty(text('Read playlists for the selected channel.','선택한 채널의 재생목록을 조회하세요.'))}${selected?`<section class="ytm-editor"><div class="ytm-section-title"><h3>${esc(selected.title)}</h3></div><div class="ytm-add-video">${selectVideo('playlistVideoId',text('Add a video','영상 추가'))}${button('playlist-add-review',text('Review add','추가 검토'),{off:!can('manage')||!fields.playlistVideoId||activeWrite(),name:'plus'})}</div>${itemsLoaded?playlistItems.length?`<ol class="ytm-playlist-items">${playlistItems.map(row=>`<li><span>${esc(row.title)}</span>${button('playlist-remove-review',text('Remove','빼기'),{id:row.id,off:!can('manage')||activeWrite(),name:'minus'})}</li>`).join('')}</ol>${pagination('items',itemsNext,itemPages)}`:empty(text('This playlist is empty.','빈 재생목록입니다.')):''}</section>`:''}</section><section class="ytm-section"><div class="ytm-section-title"><h3>${text('Create playlist','재생목록 만들기')}</h3></div>${!can('manage')?permission('manage'):''}<div class="ytm-form">${label('playlistTitle','Title','제목','text','maxlength="150"')}${area('playlistDescription','Description','설명')}${privacy('playlistPrivacy')}${button('playlist-create-review',text('Review playlist','재생목록 검토'),{primary:true,off:!can('manage')||!channelId()||activeWrite(),name:'plus'})}</div></section></div>`;
  }
  function commentsView() {return `<section class="ytm-section"><div class="ytm-section-title"><h3>${text('Comments & replies','댓글·답글')}</h3></div><div class="ytm-comment-controls">${selectVideo('commentVideoId',text('Video','영상'))}${button('comments',text('Read comments','댓글 조회'),{primary:true,off:!connected()||!fields.commentVideoId,name:'refresh-cw'})}${!videos.length?button('videos',text('Read videos first','영상 먼저 조회'),{off:!connected()||!channelId()}):''}</div>${!can('manage')?permission('manage'):''}${commentsLoaded?comments.length?`<div class="ytm-comments">${comments.map(row=>`<article class="ytm-comment"><header><strong>${esc(row.authorDisplayName)}</strong><time>${esc((row.publishedAt||'').slice(0,10))}</time></header><p>${esc(row.text)}</p><div class="ytm-inline">${button('replies',text(`Read replies (${row.totalReplyCount||0})`,`답글 조회 (${row.totalReplyCount||0})`),{id:row.topLevelCommentId||row.id})}</div>${replies.has(row.topLevelCommentId||row.id)?`<div class="ytm-replies">${replies.get(row.topLevelCommentId||row.id).items.map(reply=>`<article><strong>${esc(reply.authorDisplayName)}</strong><p>${esc(reply.text)}</p></article>`).join('')||`<p class="settings-field-note">${text('No replies returned.','조회된 답글이 없습니다.')}</p>`}${replies.get(row.topLevelCommentId||row.id).nextPageToken?button('replies-next',text('More replies','답글 더 보기'),{id:row.topLevelCommentId||row.id}):''}</div>`:''}${row.canReply!==false?`<div class="ytm-reply-form"><label class="ytm-field"><span>${text('Your reply','내 답글')}</span><textarea rows="2" maxlength="10000" data-ytm-reply="${esc(row.topLevelCommentId||row.id)}" ${disabled(!can('manage'))}>${esc(replyDrafts.get(row.topLevelCommentId||row.id)||'')}</textarea></label>${button('reply-review',text('Review reply','답글 검토'),{id:row.topLevelCommentId||row.id,off:!can('manage')||activeWrite()})}</div>`:''}</article>`).join('')}</div>${pagination('comments',commentsNext,commentPages)}`:empty(text('No comments returned. Comments may be disabled for this video.','조회된 댓글이 없습니다. 이 영상의 댓글이 사용 중지됐을 수 있어요.')):empty(text('Choose an uploaded video and read its comments.','업로드한 영상을 선택하고 댓글을 조회하세요.'))}</section>`;}
  function historyView() {return `<section class="ytm-section ytm-history"><div class="ytm-section-title"><h3>${text('AWIW upload history','AWIW 업로드 기록')}</h3>${button('history',text('Read history','기록 조회'),{off:!connected(),name:'history'})}</div>${historyLoaded?jobs.length||links.length?`<div class="ytm-history-list">${jobs.slice(0,20).map(row=>`<div><span>${esc(row.action)}</span><span>${esc(statusLabel(row.status))}</span><time>${esc((row.updatedAt||'').slice(0,10))}</time></div>`).join('')}${links.slice(0,20).map(row=>row.videoId?`<div><span>${text('Uploaded from AWIW','AWIW에서 업로드')}</span><a href="https://www.youtube.com/watch?v=${encodeURIComponent(row.videoId)}" target="_blank" rel="noopener noreferrer">${esc(row.title||row.videoId)} ${icon('arrow-up-right')}</a></div>`:'').join('')}</div>`:`<p class="settings-field-note">${text('No AWIW YouTube jobs returned.','조회된 AWIW YouTube 작업이 없습니다.')}</p>`:''}</section>`;}
  function paint() {
    if(!host?.isConnected)return;
    const scroll=host.scrollTop, active=doc()?.activeElement, field=active?.dataset?.ytmField, reply=active?.dataset?.ytmReply, selection=active?.selectionStart;
    host.innerHTML=`<div class="youtube-management" aria-busy="${Boolean(busy)}">${error?`<p class="youtube-error" role="alert">${esc(error)}</p>`:''}${notice?`<p class="youtube-feedback" role="status">${esc(notice)}</p>`:''}${taskCard()}${context.tab==='overview'?historyView():context.tab==='analytics'?analyticsView():context.tab==='videos'?videosView():context.tab==='playlists'?playlistsView():commentsView()}</div>`;
    host.scrollTop=scroll;
    if(field||reply){const target=[...host.querySelectorAll(field?'[data-ytm-field]':'[data-ytm-reply]')].find(row=>field?row.dataset.ytmField===field:row.dataset.ytmReply===reply);target?.focus({preventScroll:true});if(typeof selection==='number'&&['text','search','textarea'].includes(target?.type))target.setSelectionRange?.(selection,selection);}
    host.onclick=event=>{const target=event.target.closest('[data-ytm-action]');if(target&&!target.disabled)void act(target.dataset.ytmAction,target.dataset.ytmId);};
    host.oninput=event=>{const target=event.target;if(target.dataset.ytmField&&Object.hasOwn(fields,target.dataset.ytmField))fields[target.dataset.ytmField]=target.value;if(target.dataset.ytmReply)replyDrafts.set(target.dataset.ytmReply,target.value);};
    host.onchange=event=>{const target=event.target;if(target.dataset.ytmCompare){if(target.checked&&compared.size>=20){target.checked=false;error=text('Choose at most 20 videos.','최대 20개 영상을 선택하세요.');paint();return;}if(target.checked)compared.add(target.dataset.ytmCompare);else compared.delete(target.dataset.ytmCompare);analysisLoaded=false;paint();}else if(target.dataset.ytmField){const key=target.dataset.ytmField;fields[key]=target.value;if(['report','startDate','endDate'].includes(key)){analysisLoaded=false;paint();}else if(key==='commentVideoId'){comments=[];commentsLoaded=false;commentsNext='';commentPages=[];commentPage='';replies.clear();paint();}else if(key==='playlistVideoId'||key==='uploadPrivacy')paint();}};
  }
  async function api(path,body) {
    const controller=new AbortController();let timedOut=false;
    const timeout=setTimeout(()=>{timedOut=true;controller.abort();},30000);controllers.add(controller);
    try{const response=await fetchImpl(path,{signal:controller.signal,headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json','X-AWIW-Request':'1'})},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});const data=await response.json();if(!response.ok)throw Object.assign(new Error('YouTube request failed'),{code:data?.error?.code});return data;}catch(reason){if(timedOut)throw Object.assign(new Error('YouTube request timed out'),{code:'youtube_read_timeout'});throw reason;}finally{clearTimeout(timeout);controllers.delete(controller);}
  }
  async function run(name,work) {if(busy)return;const token=epoch,readOnly=READ_OPERATIONS.has(name);busy=name;error='';notice='';paint();try{await work(token);}catch(reason){if(valid(token)&&reason.name!=='AbortError'){error=safeMessage(reason,{readOnly});if(!readOnly)toast(error,{kind:'error'});}}finally{if(valid(token)){busy='';paint();}}}
  function query(path,values) {const params=new URLSearchParams(Object.entries(values).filter(([,value])=>value!==''&&value!==undefined).map(([key,value])=>[key,String(value)]));return '/api/youtube/'+path+(params.size?'?'+params:'');}
  function pageTarget(direction,next,pages){return direction==='next'?next:direction==='previous'?pages.at(-1):'';}
  function movePage(direction,current,pages){if(direction==='next')pages.push(current);else if(direction==='previous')pages.pop();else pages.length=0;}
  async function readVideos(direction='first') {if(!connected()||!channelId())return;const target=pageTarget(direction,videosNext,videoPages);if(direction==='next'&&!target||direction==='previous'&&!videoPages.length)return;await run('videos',async token=>{const data=await api(query('uploads',{channelId:channelId(),maxResults:12,pageToken:target}));if(!valid(token))return;movePage(direction,videoPage,videoPages);videoPage=target||'';videos=Array.isArray(data.items)?data.items:[];videosLoaded=true;videosNext=data.nextPageToken||'';});}
  async function readAnalytics() {if(!can('analytics')||!channelId())return;if(!/^\d{4}-\d{2}-\d{2}$/.test(fields.startDate)||!/^\d{4}-\d{2}-\d{2}$/.test(fields.endDate)||fields.startDate>fields.endDate){error=text('Choose a valid start and end date.','올바른 시작일과 종료일을 선택하세요.');paint();return;}if(fields.report==='retention'&&compared.size!==1){error=text('Select exactly one video for retention.','시청 유지 보고서는 영상 한 개를 선택하세요.');paint();return;}await run('analytics',async token=>{const data=await api(query('analytics',{report:fields.report,startDate:fields.startDate,endDate:fields.endDate,channelId:channelId(),videoIds:[...compared].join(',')}));if(valid(token)){analysis=data;analysisLoaded=true;}});}
  async function readVideo(id) {if(!connected()||!videos.some(row=>row.videoId===id))return;await run('video',async token=>{const data=await api('/api/youtube/videos/'+encodeURIComponent(id));if(!valid(token))return;video=data.item;fields.videoId=video.id;fields.editTime=kstInput(video.status?.publishAt);fields.editTitle=video.snippet?.title||'';fields.editDescription=video.snippet?.description||'';fields.editTags=(video.snippet?.tags||[]).join(', ');fields.editPrivacy=video.status?.privacyStatus||'private';fields.editKids=typeof video.status?.selfDeclaredMadeForKids==='boolean'?(video.status.selfDeclaredMadeForKids?'yes':'no'):'';fields.editSynthetic=typeof video.status?.containsSyntheticMedia==='boolean'?(video.status.containsSyntheticMedia?'yes':'no'):'';});}
  async function readPlaylists(direction='first') {if(!connected()||!channelId())return;const target=pageTarget(direction,playlistsNext,playlistPages);if(direction==='next'&&!target||direction==='previous'&&!playlistPages.length)return;await run('playlists',async token=>{const data=await api(query('playlists',{channelId:channelId(),maxResults:20,pageToken:target}));if(!valid(token))return;movePage(direction,playlistPage,playlistPages);playlistPage=target||'';playlists=data.items||[];playlistsLoaded=true;playlistsNext=data.nextPageToken||'';if(!playlists.some(row=>row.id===selectedPlaylist)){selectedPlaylist='';playlistItems=[];itemsLoaded=false;}});}
  async function readItems(id,direction='first') {if(!connected()||!playlists.some(row=>row.id===id))return;const target=direction==='first'?'':pageTarget(direction,itemsNext,itemPages);if(direction==='next'&&!target||direction==='previous'&&!itemPages.length)return;await run('items',async token=>{const data=await api(query('playlist-items',{playlistId:id,maxResults:25,pageToken:target}));if(!valid(token))return;selectedPlaylist=id;movePage(direction,itemPage,itemPages);itemPage=target||'';playlistItems=data.items||[];itemsLoaded=true;itemsNext=data.nextPageToken||'';});}
  async function readComments(direction='first') {if(!connected()||!fields.commentVideoId)return;const target=pageTarget(direction,commentsNext,commentPages);if(direction==='next'&&!target||direction==='previous'&&!commentPages.length)return;await run('comments',async token=>{const data=await api(query('comments',{videoId:fields.commentVideoId,maxResults:20,pageToken:target}));if(!valid(token))return;movePage(direction,commentPage,commentPages);commentPage=target||'';comments=data.items||[];commentsLoaded=true;commentsNext=data.nextPageToken||'';});}
  async function readReplies(id,more=false) {
    if(!connected()||!comments.some(row=>(row.topLevelCommentId||row.id)===id))return;
    const previous=replies.get(id),pageToken=more?previous?.nextPageToken:'';
    if(more&&!pageToken)return;
    await run('replies',async token=>{const data=await api(query('comment-replies',{parentId:id,maxResults:50,pageToken}));if(valid(token))replies.set(id,{items:[...(more?previous.items:[]),...(data.items||[])],nextPageToken:data.nextPageToken||''});});
  }
  async function chooseAsset() {
    if(!can('upload'))return;
    await run('asset',async token=>{
      if(!picker){
        const create=sourcePickerFactory||(await import('./image-edit-source-picker.js')).createImageEditSourcePicker;
        if(!sourcePickerFactory){const {loadWorkspaceStyles}=await import('./lazy-workspace.js');await loadWorkspaceStyles(doc(),['/src/image-edit-source-picker.css']);}
        if(!valid(token))return;
        // Account status and tab paints replace the management DOM. Keep the
        // shared picker's lifecycle host outside it, with its visible dialog
        // on the document body so neither a paint nor onChoose detaches it.
        pickerHost=doc().createElement('div');pickerHost.hidden=true;pickerHost.dataset.youtubePickerHost='';doc().body.append(pickerHost);
        picker=create({escapeHtml:esc,icon,fetcher:fetchImpl,assetsOnly:true,assetMediaType:'video',dialogContainer:()=>pickerHost?.ownerDocument.body,
          getMessage:(key,values)=>({
            assetsTitle:text('Choose a video from assets','자산에서 영상 선택'),
            assetsDescription:text('Select a registered video to prepare a YouTube upload.','YouTube에 업로드할 등록 영상을 선택하세요.'),
            close:text('Close','닫기'),search:text('Search videos','영상 검색'),
            loading:text('Loading videos…','영상 불러오는 중…'),choosing:text('Selecting video…','영상 선택 중…'),
            empty:text('No videos found. Add a video folder in Library → Videos.','영상이 없습니다. 라이브러리 → 영상에서 영상 폴더를 추가하세요.'),
            noMatches:text('No videos match this search.','검색에 맞는 영상이 없습니다.'),
            pageEmpty:text('No available videos in a supported format on this page. Try another page.','이 페이지에는 선택할 수 있는 형식의 영상이 없습니다. 다른 페이지를 확인하세요.'),
            loadFailed:text('Videos could not be loaded.','영상을 불러오지 못했습니다.'),
            retry:text('Try again','다시 시도'),previous:text('Previous','이전'),next:text('Next','다음'),
            range:text(`${values?.first??0}–${values?.last??0} of ${values?.total??0}`,`${values?.first??0}–${values?.last??0} / ${values?.total??0}`),
            choose:text('Select video','영상 선택'),openFailed:text('The video could not be selected. Try again.','영상을 선택하지 못했습니다. 다시 시도하세요.'),
          })[key],
          onChoose:value=>{
            if(!host?.isConnected||!can('upload'))return false;
            asset={...(value.asset||{}),id:value.assetId};
            if(!fields.uploadTitle)fields.uploadTitle=String(asset.title||asset.filename||asset.file||value.name||'').replace(/\.[^.]+$/,'').slice(0,100);
            error='';paint();return true;
          },
          onError:value=>{
            if(!value){if(error){error='';paint();}return;}
            error=text('The library video could not be selected.','라이브러리 영상을 선택하지 못했습니다.');paint();
          },
        });
        picker.mount(pickerHost);
      }
      if(valid(token))picker.openAssets();
    });
  }
  const tags = value => [...new Set(value.split(',').map(tag=>tag.trim()).filter(Boolean))];
  const madeForKids = value => value===''?{}:{madeForKids:value==='yes'};
  async function prepare(tool,input,title) {
    if(activeWrite()||!connected())return;
    if(!globalThis.crypto?.randomUUID){error=text('A secure operation ID could not be created. Reload AWIW.','안전한 요청 ID를 만들지 못했습니다. AWIW를 새로고침하세요.');paint();return;}
    operationId=globalThis.crypto.randomUUID();submitted={tool,input:structuredClone(input),title};receipt={id:operationId,status:'unknown'};job=null;submitting=true;onWriteStateChange();
    await run('prepare',async token=>{
      try{await api('/api/mcp/operations/request',{operationId,toolName:tool,input});}
      catch(reason){if(valid(token)&&reason.code?.startsWith('youtube_schedule_')){operationId='';receipt=null;submitted=null;}throw reason;}
      if(!valid(token))return;receipt=await api('/api/mcp/operations/'+encodeURIComponent(operationId));if(!valid(token))return;openReview();});
    submitting=false;onWriteStateChange();paint();
  }
  function publicationTime(key) {
    const value = fields[key] && fields[key] + '+09:00';
    if (value && Date.parse(value) > Date.now()) return value;
    error = text('Choose a future public release time in Korea time.','한국 시간으로 미래의 예약 공개 시각을 선택하세요.');
    paint();
    return null;
  }
  function reviewSchedule(cancel) {
    if (!can('manage') || video?.status?.privacyStatus !== 'private') return;
    const publishAt = cancel ? null : publicationTime('editTime');
    if (cancel ? !video.status.publishAt : !publishAt) return;
    return prepare('awiw_youtube_video_update',{videoId:video.id,publishAt},cancel?text('Cancel scheduled publication','예약 공개 취소'):text('Schedule public release','예약 공개'));
  }
  function reviewUpload() {if(!can('upload')||!asset||!channelId())return;if(!fields.uploadTitle.trim()){error=text('Enter a video title.','영상 제목을 입력하세요.');paint();return;}const scheduled=fields.uploadPrivacy==='scheduled',publishAt=scheduled?publicationTime('uploadTime'):undefined;if(scheduled&&!publishAt)return;return prepare('awiw_youtube_video_upload',{assetId:asset.id,channelId:channelId(),title:fields.uploadTitle.trim(),description:fields.uploadDescription,tags:tags(fields.uploadTags),categoryId:fields.uploadCategory,privacyStatus:scheduled?'private':fields.uploadPrivacy,...(scheduled?{publishAt}:{}),...madeForKids(fields.uploadKids),...(fields.uploadSynthetic===''?{}:{syntheticMedia:fields.uploadSynthetic==='yes'})},text('Upload video','영상 업로드'));}
  function reviewVideo() {if(!can('manage')||!video)return;const input={videoId:video.id};if(fields.editTitle!==video.snippet?.title)input.title=fields.editTitle;if(fields.editDescription!==(video.snippet?.description||''))input.description=fields.editDescription;if(JSON.stringify(tags(fields.editTags))!==JSON.stringify(video.snippet?.tags||[]))input.tags=tags(fields.editTags);if(fields.editPrivacy!==video.status?.privacyStatus)input.privacyStatus=fields.editPrivacy;if(fields.editKids!==''&&(fields.editKids==='yes')!==video.status?.selfDeclaredMadeForKids)input.madeForKids=fields.editKids==='yes';if(fields.editSynthetic!==''&&(fields.editSynthetic==='yes')!==(video.status?.containsSyntheticMedia===true))input.syntheticMedia=fields.editSynthetic==='yes';if(Object.keys(input).length===1){notice=text('No changes to review.','변경된 내용이 없습니다.');paint();return;}if(input.title!==undefined&&!input.title.trim()){error=text('A video title cannot be empty.','영상 제목은 비울 수 없습니다.');paint();return;}return prepare('awiw_youtube_video_update',input,text('Update video details','영상 정보 수정'));}
  function openReview() {
    if(!receipt||!host||receipt.status!=='pending')return;
    dialog?.remove();dialog=doc().createElement('dialog');dialog.className='ytm-review-dialog';dialog.setAttribute('aria-labelledby','ytm-review-title');doc().body.append(dialog);renderReview();dialog.addEventListener('cancel',event=>{event.preventDefault();closeReview();});dialog.showModal();
  }
  function closeReview(){dialog?.remove();dialog=null;}
  function reviewedTarget(value) {
    if(!value)return '';
    const target=value.target||{}, entries=[];
    if(target.channel?.title)entries.push([text('Channel','채널'),target.channel.title]);
    if(value.asset?.filename)entries.push([text('Video file','영상 파일'),`${value.asset.filename} · ${new Intl.NumberFormat().format(value.asset.bytes)} B`]);
    if(target.before?.status?.publishAt)entries.push([text('Current public release (KST)','현재 예약 공개 시각'),kstLabel(target.before.status.publishAt)]);
    if(target.before?.snippet?.title)entries.push([text('Current video','현재 영상'),target.before.snippet.title]);
    if(target.title)entries.push([text('Playlist','재생목록'),target.title]);
    if(target.item?.title||target.video?.title)entries.push([text('Video','영상'),target.item?.title||target.video?.title]);
    if(target.authorDisplayName)entries.push([text('Reply to','답글 대상'),target.authorDisplayName]);
    if(target.text)entries.push([text('Original comment','원래 댓글'),target.text]);
    return entries.length?`<section class="ytm-target-summary"><h3>${text('Verified target','확인된 대상')}</h3><dl class="ytm-review-fields">${entries.map(([title,content])=>`<div><dt>${esc(title)}</dt><dd>${esc(content)}</dd></div>`).join('')}</dl></section>`:'';
  }
  function renderReview() {
    if(!dialog)return;
    const fieldsMap={publishAt:text('Scheduled public release','예약 공개 시각'),assetId:text('AWIW video asset','AWIW 영상 자산'),channelId:text('Channel','채널'),videoId:text('Video','영상'),playlistId:text('Playlist','재생목록'),playlistItemId:text('Playlist entry','재생목록 항목'),parentId:text('Reply to comment','답글 대상'),title:text('Title','제목'),description:text('Description','설명'),tags:text('Tags','태그'),privacyStatus:text('Visibility','공개 범위'),categoryId:text('Category','카테고리'),madeForKids:text('Made for kids','아동용'),syntheticMedia:text('AI use (altered or synthetic content)','AI 사용(합성 콘텐츠)'),text:text('Reply','답글')};
    const input=receipt.arguments||{}, review=receipt.review;
    dialog.innerHTML=`<header><div><h2 id="ytm-review-title">${text('Review YouTube request','YouTube 요청 검토')}</h2><p>${esc(submitted?.title||receipt.title||'')}</p></div><button type="button" class="button settings-icon-button" data-ytm-review="close" aria-label="${text('Close without approving','승인하지 않고 닫기')}">${icon('x')}</button></header><p class="ytm-review-warning">${input.publishAt?text('This video becomes public at the Korean time shown below.','아래의 한국 시각에 YouTube가 영상을 공개합니다.'):input.publishAt===null?text('Cancel the schedule and keep this video private.','예약을 취소하고 영상을 비공개로 유지합니다.'):text('This sends the exact content below to YouTube. Closing does not approve or repeat the request.','아래 내용을 그대로 YouTube에 전송합니다. 닫기만 하면 승인하거나 다시 실행하지 않습니다.')}</p>${reviewedTarget(review)}<dl class="ytm-review-fields">${Object.entries(input).map(([key,value])=>`<div><dt>${esc(fieldsMap[key]||key)}</dt><dd>${esc(key==='publishAt'?(value?kstLabel(value):text('Cancel · keep private','예약 취소 · 비공개 유지')):Array.isArray(value)?value.join(', '):typeof value==='boolean'?(value?text('Yes','예'):text('No','아니요')):value)}</dd></div>`).join('')}</dl>${review?`<details class="ytm-reviewed-target"><summary>${text('Verified target from AWIW','AWIW에서 확인한 실제 대상')}</summary><pre>${esc(JSON.stringify(review,null,2))}</pre></details>`:''}<p class="ytm-review-error" role="alert"></p><footer><button type="button" class="button" data-ytm-review="deny" ${disabled(reviewBusy||!receipt.digest||!receipt.arguments||!receipt.review)}>${text('Deny','거절')}</button><button type="button" class="button primary" data-ytm-review="approve" ${disabled(reviewBusy||!receipt.digest||!receipt.arguments||!receipt.review||receipt.status!=='pending')}>${text('Approve this request','이 요청 실행 승인')}</button></footer>`;
    dialog.onclick=event=>{const action=event.target.closest('[data-ytm-review]')?.dataset.ytmReview;if(action==='close'){closeReview();return;}if(action==='approve'||action==='deny')void decide(action);};
  }
  async function decide(decision) {
    if(reviewBusy||receipt?.status!=='pending'||!receipt.digest||!receipt.arguments||!receipt.review)return;
    reviewBusy=true;renderReview();const token=epoch;
    try{await api('/api/mcp/operations/'+encodeURIComponent(operationId)+'/'+decision,{digest:receipt.digest});if(!valid(token))return;closeReview();receipt=await api('/api/mcp/operations/'+encodeURIComponent(operationId));if(!valid(token))return;onWriteStateChange();paint();if(decision==='approve')void checkOperation(true);}
    catch(reason){if(valid(token)){closeReview();receipt={...receipt,status:'unknown'};error=safeMessage(reason);paint();onWriteStateChange();}}
    finally{reviewBusy=false;if(dialog)for(const control of dialog.querySelectorAll('button'))control.disabled=false;}
  }
  function scheduleCheck(){clearTimeout(timer);if(host?.isConnected)timer=setTimeout(()=>void checkOperation(true),pollMs);}
  async function checkOperation(poll=false) {
    if(!operationId)return;const token=epoch;
    try{const next=await api('/api/mcp/operations/'+encodeURIComponent(operationId));if(!valid(token))return;receipt=next;
      if(receipt.status==='completed'&&receipt.result?.jobId){const data=await api('/api/youtube/jobs/'+encodeURIComponent(receipt.result.jobId));if(!valid(token))return;
        const refreshSchedule=job?.status!=='complete'&&data.job?.status==='complete'&&video&&video.id===submitted?.input?.videoId&&Object.hasOwn(submitted.input,'publishAt');
        job=data.job;
        if(refreshSchedule){
          const detail=await api('/api/youtube/videos/'+encodeURIComponent(submitted.input.videoId));
          if(!valid(token))return;
          if(video?.id===detail.item.id){video=detail.item;fields.editTime=kstInput(video.status?.publishAt);}
        }}
      paint();onWriteStateChange();
      if(poll&&(receipt.status==='running'||job&&['queued','running'].includes(job.status)))scheduleCheck();
    }catch(reason){if(valid(token)&&reason.name!=='AbortError'){error=safeMessage(reason);paint();}}
  }
  async function act(action,id) {
    if(action==='analytics')return readAnalytics();
    if(action==='period'){const days=Number(id),at=Date.parse(fields.endDate+'T00:00:00Z');if(!Number.isFinite(at)){error=text('Choose an end date first.','종료일을 먼저 선택하세요.');paint();return;}fields.startDate=new Date(at-(days-1)*86400000).toISOString().slice(0,10);analysisLoaded=false;paint();return;}
    if(action==='asset')return chooseAsset();
    if(action==='videos'||action.startsWith('videos-'))return readVideos(action==='videos'?'first':action.slice(7));
    if(action==='video-read')return readVideo(id);
    if(action==='upload-review')return reviewUpload();
    if(action==='schedule-review'||action==='schedule-cancel')return reviewSchedule(action==='schedule-cancel');
    if(action==='video-review')return reviewVideo();
    if(action==='playlists'||action.startsWith('playlists-'))return readPlaylists(action==='playlists'?'first':action.slice(10));
    if(action==='playlist-items')return readItems(id);
    if(action.startsWith('items-'))return readItems(selectedPlaylist,action.slice(6));
    if(action==='playlist-create-review'&&can('manage')&&channelId()){if(!fields.playlistTitle.trim()){error=text('Enter a playlist title.','재생목록 제목을 입력하세요.');paint();return;}return prepare('awiw_youtube_playlist_create',{channelId:channelId(),title:fields.playlistTitle.trim(),description:fields.playlistDescription,privacyStatus:fields.playlistPrivacy},text('Create playlist','재생목록 만들기'));}
    if(action==='playlist-add-review'&&can('manage')&&selectedPlaylist&&fields.playlistVideoId)return prepare('awiw_youtube_playlist_video_add',{playlistId:selectedPlaylist,videoId:fields.playlistVideoId},text('Add video to playlist','재생목록에 영상 추가'));
    if(action==='playlist-remove-review'&&can('manage')&&selectedPlaylist&&playlistItems.some(row=>row.id===id))return prepare('awiw_youtube_playlist_video_remove',{playlistId:selectedPlaylist,playlistItemId:id},text('Remove playlist entry','재생목록에서 영상 빼기'));
    if(action==='comments'||action.startsWith('comments-'))return readComments(action==='comments'?'first':action.slice(9));
    if(action==='replies'||action==='replies-next')return readReplies(id,action==='replies-next');
    if(action==='reply-review'&&can('manage')){const row=comments.find(row=>(row.topLevelCommentId||row.id)===id);if(!row||row.canReply===false)return;const value=(replyDrafts.get(id)||'').trim();if(!value){error=text('Enter a reply.','답글을 입력하세요.');paint();return;}return prepare('awiw_youtube_comment_reply',{parentId:id,text:value},text('Reply to comment','댓글에 답글 달기'));}
    if(action==='operation-review')return openReview();
    if(action==='operation-check')return run('operation-check',()=>checkOperation(false));
    if(action==='operation-clear'&&(['complete','completed','succeeded','denied','expired'].includes(job?.status||receipt?.status)||scheduleRejected())){receipt=null;job=null;operationId='';submitted=null;onWriteStateChange();paint();return;}
    if(action==='history')return run('history',async token=>{const a=await api('/api/youtube/jobs'),b=await api('/api/youtube/links');if(valid(token)){jobs=a.items||[];links=b.items||[];historyLoaded=true;}});
  }
  function attach(element,value) {
    const changed=context.channelId!==value.channelId || context.status?.connected!==value.status?.connected;
    if(changed){epoch++;for(const controller of controllers)controller.abort();controllers.clear();busy='';analysis=null;analysisLoaded=false;videos=[];videosLoaded=false;videosNext='';videoPages=[];video=null;fields.videoId='';fields.commentVideoId='';compared.clear();playlists=[];playlistsLoaded=false;selectedPlaylist='';playlistItems=[];itemsLoaded=false;comments=[];commentsLoaded=false;replies.clear();}
    host=element;context=value;
    if(!videosLoaded&&value.uploads?.length){videos=value.uploads;videosLoaded=true;}
    paint();
  }
  function unmount(){epoch++;clearTimeout(timer);timer=null;for(const controller of controllers)controller.abort();controllers.clear();closeReview();picker?.unmount();picker=null;pickerHost?.remove();pickerHost=null;if(host){host.onclick=null;host.oninput=null;host.onchange=null;}host=null;busy='';}
  return {attach,unmount,isWriteBusy:activeWrite};
}
