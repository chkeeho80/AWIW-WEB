import { getLocale } from './i18n.js';
import { renderIcon } from './icons.js';
import { createYouTubeManagementUi } from './youtube-management-ui.js';

const ENDPOINT = '/api/youtube';
const APP_ORIGIN = 'http://127.0.0.1:4173';
const REDIRECT_URI = APP_ORIGIN + '/api/auth/google/callback';
const MAX_CLIENT_BYTES = 32768;
const GOOGLE_SCOPES = new Set(['https://www.googleapis.com/auth/youtube.readonly','https://www.googleapis.com/auth/yt-analytics.readonly','https://www.googleapis.com/auth/youtube.upload','https://www.googleapis.com/auth/youtube.force-ssl']);
const ERROR_MESSAGES = {
  youtube_not_configured: ['Register your OAuth client JSON first.', 'OAuth 클라이언트 JSON을 먼저 등록하세요.'],
  youtube_auth_required: ['Connect your Google account again.', 'Google 계정을 다시 연결하세요.'],
  youtube_reauthorization_required: ['Your authorization expired or was revoked. Connect again.', '승인이 만료되었거나 취소되었습니다. 다시 연결하세요.'],
  youtube_access_denied: ['Google account access was canceled.', 'Google 계정 연결을 취소했습니다.'],
  youtube_quota_exceeded: ['The YouTube API quota has been reached. Try again later.', 'YouTube API 할당량에 도달했습니다. 나중에 다시 시도하세요.'],
  youtube_api_disabled: ['Enable YouTube Data API v3 in the Google Cloud project.', 'Google Cloud 프로젝트에서 YouTube Data API v3를 사용 설정하세요.'],
  youtube_insufficient_scope: ['Read-only YouTube permission is missing. Connect again.', 'YouTube 읽기 권한이 없습니다. 다시 연결하세요.'],
  youtube_no_channel: ['This Google account has no YouTube channel.', '이 Google 계정에 YouTube 채널이 없습니다.'],
  youtube_network_error: ['Google could not be reached. Check your connection and retry.', 'Google에 연결하지 못했습니다. 네트워크를 확인하고 다시 시도하세요.'],
  youtube_invalid_client: ['Choose the Google OAuth web application client JSON for this redirect URI.', '이 리디렉션 URI에 맞는 Google OAuth 웹 애플리케이션 클라이언트 JSON을 선택하세요.'],
  youtube_storage_unavailable: ['The Windows protected store is unavailable. Check your connection settings.', 'Windows 보안 저장소를 사용할 수 없습니다. 연결 설정을 확인하세요.'],
  youtube_invalid_state: ['The connection request expired or belongs to another browser. Start again.', '연결 요청이 만료되었거나 다른 브라우저에서 시작됐습니다. 다시 연결하세요.'],
  youtube_authorization_denied: ['Google account access was canceled.', 'Google 계정 연결을 취소했습니다.'],
  youtube_scope_mismatch: ['Read-only YouTube permission is missing. Connect again.', 'YouTube 읽기 권한이 없습니다. 다시 연결하세요.'],
  youtube_network: ['Google could not be reached. Check your connection and retry.', 'Google에 연결하지 못했습니다. 네트워크를 확인하고 다시 시도하세요.'],
  youtube_environment_invalid: ['Set both Google client environment variables, then restart AWIW.', 'Google 클라이언트 환경 변수 두 개를 함께 설정한 뒤 AWIW를 다시 실행하세요.'],
  youtube_environment_managed: ['This client is managed by environment variables.', '환경 변수에서 관리하는 클라이언트입니다.'],
  youtube_secure_storage_unsupported: ['Persistent account storage requires Windows user protection.', '계정을 계속 보관하려면 Windows 사용자 보안 저장소가 필요합니다.'],
  youtube_connection_busy: ['Wait for the current YouTube connection change to finish.', '진행 중인 YouTube 연결 변경이 끝날 때까지 기다리세요.'],
  youtube_canonical_origin_required: ['Open the registered local address to connect your account.', '등록된 로컬 주소에서 계정을 연결하세요.'],
  youtube_permission_denied: ['YouTube access was refused. Check the account and its read-only permission.', 'YouTube 접근이 거부되었습니다. 계정과 읽기 권한을 확인하세요.'],
  youtube_token_exchange_failed: ['Google authorization could not be completed. Start the connection again.', 'Google 승인을 완료하지 못했습니다. 계정 연결을 다시 시작하세요.'],
};

export function createYouTubeConnectionSettings({ escapeHtml, toast = () => {}, fetchImpl = (...args) => fetch(...args), navigateToAuthorization, sourcePickerFactory, pollMs } = {}) {
  const esc = value => escapeHtml ? escapeHtml(String(value ?? '')) : String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
  const icon = name => renderIcon(name === 'external-link' ? 'arrow-up-right' : name, { size:16 });
  let root = null, epoch = 0, status = {}, loaded = false, busy = '', error = '', feedback = '';
  let channels = [], selectedChannelId = '', channelsLoaded = false, uploads = [], uploadsLoaded = false, nextPageToken = '', currentPageToken = '', previousTokens = [];
  let dialog = null, focusListener = null;
  let activeTab = 'overview', requestedFeatures = new Set();
  const management = createYouTubeManagementUi({fetchImpl,escapeHtml:esc,toast,sourcePickerFactory,pollMs,onWriteStateChange:()=>refresh()});
  const pending = new Set();
  const current = token => Boolean(root && token === epoch);
  const ownWindow = () => root?.ownerDocument?.defaultView;
  const canonical = () => ownWindow()?.location?.origin === APP_ORIGIN;
  const connected = () => status.connected === true;
  const message = reason => tr(...(ERROR_MESSAGES[reason?.code] || ['The request could not be completed. Retry or reconnect your account.', '요청을 완료하지 못했습니다. 다시 시도하거나 계정을 다시 연결하세요.']));
  const selected = () => channels.find(row => row.id === selectedChannelId);
  const granted = feature => Boolean(status.capabilities?.[feature]);
  const features = () => ['analytics','upload','manage'].filter(feature => requestedFeatures.has(feature) || granted(feature));
  function date(value) { const at = Date.parse(value); return Number.isFinite(at) ? new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { dateStyle:'medium' }).format(at) : '—'; }
  function integer(value) { return /^\d{1,24}$/.test(String(value ?? '')) ? new Intl.NumberFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US').format(BigInt(value)) : '—'; }
  function control(action, label, { primary = false, disabled = false, iconName, iconOnly = false, allowBeforeLoad = false } = {}) {
    return `<button type="button" class="button ${primary ? 'primary' : ''} ${iconOnly ? 'settings-icon-button' : ''}" data-yt-action="${action}" ${busy || status.busy && action !== 'status' || ['connect','disconnect','import'].includes(action) && management.isWriteBusy() || !loaded && !allowBeforeLoad || disabled ? 'disabled' : ''}${iconOnly ? ` title="${esc(label)}" aria-label="${esc(label)}"` : ''}>${iconName ? icon(iconName) : ''}${iconOnly ? '' : esc(label)}</button>`;
  }
  function render() {
    const ready = loaded && status.configured === true, channel = selected(), source = status.credentialSource === 'environment' ? tr('Environment variables', '환경 변수') : status.credentialSource === 'secure-store' ? tr('Registered JSON · this PC', '등록한 JSON · 이 PC') : tr('Not registered', '등록 안 됨');
    const stateLabel = !loaded ? tr('Checking…', '확인 중…') : connected() ? tr('Connected', '연결됨') : status.reauthorizationRequired ? tr('Reconnect needed', '다시 연결 필요') : tr('Not connected', '연결 안 됨');
    return `<section class="settings-workspace youtube-settings" aria-busy="${Boolean(busy)}">
      <header class="settings-region-header"><h2>YouTube</h2><div class="youtube-header-actions"><span class="settings-state ${connected() ? 'is-ready' : ''}">${esc(stateLabel)}</span>${control('status',tr('Refresh connection status','연결 상태 새로고침'),{iconName:'refresh-cw',iconOnly:true,allowBeforeLoad:true})}</div></header>
      <div class="youtube-settings-grid">
        <aside class="youtube-connection-panel" data-yt-scroll="connection">
          <section class="youtube-settings-section"><div class="youtube-section-heading"><h3>${tr('Google account','Google 계정')}</h3><span class="youtube-readonly">${features().length ? tr('Optional permissions','선택 권한') : tr('Read only','읽기 전용')}</span></div>
            <p class="settings-field-note">${tr('Read your channel. Add only the permissions you need.','내 채널을 조회하고 필요한 권한만 추가하세요.')}</p>
            <div class="youtube-permission-options">${[['analytics',tr('Analytics','분석'),tr('Read channel reports','채널 보고서 조회')],['upload',tr('Upload videos','영상 업로드'),tr('Send registered AWIW videos','등록된 AWIW 영상 전송')],['manage',tr('Manage channel content','채널 콘텐츠 관리'),tr('Edit videos, playlists and reply to comments','영상·재생목록 수정, 댓글 답글')]].map(([feature,title,hint])=>`<label><input type="checkbox" data-yt-feature="${feature}" ${requestedFeatures.has(feature)||granted(feature)?'checked':''} ${granted(feature)||busy||management.isWriteBusy()?'disabled':''}><span><strong>${esc(title)}</strong><small>${esc(hint)}</small></span>${granted(feature)?icon('check'):''}</label>`).join('')}</div>
            <p class="settings-field-note">${tr('Extra permissions take effect after reconnecting Google. Existing grants stay enabled.','추가 권한은 Google을 다시 연결하면 적용됩니다. 이미 승인한 권한은 유지됩니다.')}</p>
            <div class="youtube-connect-actions">${control('connect', connected() ? tr('Reconnect','다시 연결') : tr('Connect Google account','Google 계정 연결'),{primary:!connected(),disabled:!ready || !canonical(),iconName:'link'})}${connected() ? control('disconnect',tr('Disconnect','연결 해제'),{iconName:'unlink'}) : ''}</div>
            ${!canonical() ? `<p class="settings-field-note"><a href="${APP_ORIGIN}/#settings/youtube">${tr('Open the registered local address to connect.','등록된 로컬 주소에서 연결하기')}</a></p>` : ''}
            ${status.reauthorizationRequired ? `<p class="notice warning">${tr('Google authorization needs to be renewed.','Google 승인을 다시 받아야 합니다.')}</p>` : ''}
          </section>
          <section class="youtube-settings-section"><div class="youtube-section-heading"><h3>${tr('OAuth client','OAuth 클라이언트')}</h3><span class="settings-state ${ready ? 'is-ready' : ''}">${ready ? tr('Ready','준비됨') : tr('Setup needed','설정 필요')}</span></div>
            <dl class="youtube-settings-facts"><div><dt>${tr('Configuration','설정 출처')}</dt><dd>${esc(source)}</dd></div><div><dt>${tr('Token storage','토큰 보관')}</dt><dd>${status.storage === 'windows-dpapi' ? tr('Windows protected store','Windows 보안 저장소') : status.storage === 'session' ? tr('Current server session','현재 서버 세션') : '—'}</dd></div></dl>
            <input type="file" accept="application/json,.json" data-yt-client-file hidden aria-label="${tr('OAuth client JSON','OAuth 클라이언트 JSON')}">
            ${status.credentialSource === 'environment' ? `<p class="settings-field-note">${tr('Managed by AWIW_GOOGLE_CLIENT_ID and AWIW_GOOGLE_CLIENT_SECRET.','AWIW_GOOGLE_CLIENT_ID와 AWIW_GOOGLE_CLIENT_SECRET 환경 변수에서 관리합니다.')}</p>` : control('import',ready ? tr('Replace client JSON','클라이언트 JSON 교체') : tr('Register client JSON','클라이언트 JSON 등록'),{iconName:'folder-open'})}
            <p class="settings-field-note">${tr('Choose the web application JSON downloaded from Google Cloud. Client secrets are never displayed.','Google Cloud에서 받은 웹 애플리케이션 JSON을 선택하세요. 클라이언트 보안 비밀번호는 표시하지 않아요.')}${connected() ? ' '+tr('Replacing the client removes the current local account connection.','클라이언트를 교체하면 현재 로컬 계정 연결이 해제됩니다.') : ''}</p>
          </section>
          <section class="youtube-settings-section youtube-settings-help"><h3>${tr('Connection details','연결 정보')}</h3><dl class="youtube-settings-facts"><div><dt>${tr('Permission','권한')}</dt><dd>${tr('Read only','읽기 전용')}${['analytics','upload','manage'].filter(granted).map(feature=>' · '+({analytics:tr('Analytics','분석'),upload:tr('Upload','업로드'),manage:tr('Manage','관리')})[feature]).join('')}</dd></div><div><dt>${tr('Callback','콜백')}</dt><dd><code>${REDIRECT_URI}</code></dd></div></dl><p class="settings-field-note">${tr('Authorization opens Google in this browser. Return here when it finishes.','이 브라우저에서 Google 승인을 진행한 뒤 이 화면으로 돌아옵니다.')}</p></section>
        </aside>
        <main class="youtube-library-panel" data-yt-scroll="library">
          <nav class="youtube-management-tabs" aria-label="${tr('YouTube tools','YouTube 도구')}">${[['overview',tr('Overview','개요')],['analytics',tr('Analytics','분석')],['videos',tr('Videos','영상')],['playlists',tr('Playlists','재생목록')],['comments',tr('Comments','댓글')]].map(([tab,title])=>`<button type="button" data-yt-tab="${tab}" aria-current="${activeTab===tab?'page':'false'}" class="${activeTab===tab?'is-active':''}">${esc(title)}</button>`).join('')}</nav>
          ${error ? `<p class="notice warning" role="alert">${esc(error)}</p>` : ''}${feedback ? `<p class="youtube-feedback" role="status">${esc(feedback)}</p>` : ''}
          ${activeTab!=='overview'?`<div class="youtube-context-channel"><span>${channel?esc(channel.title):tr('Read your channel to continue','먼저 내 채널을 조회하세요')}</span>${channels.length>1?`<select data-yt-channel aria-label="${tr('Channel','채널')}">${channels.map(row=>`<option value="${esc(row.id)}" ${row.id===selectedChannelId?'selected':''}>${esc(row.title)}</option>`).join('')}</select>`:''}${control('channels',tr('Read my channel','내 채널 조회'),{disabled:!connected(),iconName:'refresh-cw'})}</div>`:''}
          <div ${activeTab==='overview'?'':'hidden'}>
          <div class="youtube-section-heading"><h3>${tr('My channel','내 채널')}</h3>${control('channels',channelsLoaded ? tr('Refresh channels','채널 새로고침') : tr('Read my channel','내 채널 조회'),{disabled:!connected(),iconName:'refresh-cw'})}</div>
          ${!channelsLoaded ? `<div class="youtube-empty">${icon('play')}<h3>${connected() ? tr('Your channel is ready to read','내 채널을 조회할 수 있어요') : tr('Connect your YouTube account','YouTube 계정을 연결하세요')}</h3><p>${connected() ? tr('Choose “Read my channel” to load your channel information.','‘내 채널 조회’를 누르면 채널 정보를 불러와요.') : tr('Register your client and authorize Google, then read your channel and uploads.','클라이언트 등록과 Google 승인을 마치면 채널과 영상 목록을 볼 수 있어요.')}</p></div>` : channels.length ? `${channels.length > 1 ? `<label class="youtube-channel-choice">${tr('Channel','채널')}<select data-yt-channel ${busy ? 'disabled' : ''}>${channels.map(row=>`<option value="${esc(row.id)}" ${row.id === selectedChannelId ? 'selected' : ''}>${esc(row.title)}</option>`).join('')}</select></label>` : ''}${channel ? `<section class="youtube-channel-summary"><div class="youtube-channel-mark" aria-hidden="true">${icon('play')}</div><div class="youtube-channel-copy"><h3>${esc(channel.title)}</h3>${channel.customUrl ? `<p>${esc(channel.customUrl)}</p>` : ''}${channel.description ? `<p class="youtube-channel-description">${esc(String(channel.description).slice(0,500))}</p>` : ''}</div><a class="button settings-icon-button" href="https://www.youtube.com/channel/${encodeURIComponent(channel.id)}" target="_blank" rel="noopener noreferrer" title="${tr('Open channel','채널 열기')}" aria-label="${tr('Open channel','채널 열기')}">${icon('external-link')}</a><dl class="youtube-channel-stats"><div><dt>${tr('Subscribers','구독자')}</dt><dd>${channel.statistics?.hiddenSubscriberCount ? tr('Hidden','비공개') : integer(channel.statistics?.subscriberCount)}</dd></div><div><dt>${tr('Videos','동영상')}</dt><dd>${integer(channel.statistics?.videoCount)}</dd></div><div><dt>${tr('Views','조회수')}</dt><dd>${integer(channel.statistics?.viewCount)}</dd></div></dl></section>` : ''}` : `<div class="youtube-empty"><h3>${tr('No YouTube channel','YouTube 채널 없음')}</h3><p>${tr('No channel was returned for this connected account.','연결한 계정에서 채널을 찾지 못했습니다.')}</p></div>`}
          ${channel ? `<section class="youtube-upload-section"><div class="youtube-section-heading"><h3>${tr('Uploaded videos','업로드한 영상')}</h3>${control('uploads',uploadsLoaded ? tr('Refresh uploads','영상 목록 새로고침') : tr('Read uploaded videos','영상 목록 조회'),{iconName:'refresh-cw'})}</div>${uploadsLoaded ? uploads.length ? `<div class="youtube-upload-list">${uploads.map(row=>`<article class="youtube-upload-row"><span class="youtube-upload-icon" aria-hidden="true">${icon('play')}</span><div><h4>${esc(row.title)}</h4><p><time>${esc(date(row.videoPublishedAt || row.publishedAt))}</time>${row.privacyStatus ? `<span>${esc(({public:tr('Public','공개'),private:tr('Private','비공개'),unlisted:tr('Unlisted','일부 공개')})[row.privacyStatus] || row.privacyStatus)}</span>` : ''}</p></div><a class="button settings-icon-button" href="https://www.youtube.com/watch?v=${encodeURIComponent(row.videoId)}" target="_blank" rel="noopener noreferrer" title="${tr('Watch on YouTube','YouTube에서 보기')}" aria-label="${tr('Watch on YouTube','YouTube에서 보기')}">${icon('external-link')}</a></article>`).join('')}</div>` : `<p class="youtube-results-empty">${tr('No uploaded videos were returned.','조회된 영상이 없습니다.')}</p>` : `<p class="youtube-results-empty">${tr('Read the uploaded videos for this channel.','이 채널의 업로드한 영상 목록을 조회하세요.')}</p>`}${uploadsLoaded ? `<div class="youtube-pagination"><span>${tr('Page','페이지')} ${previousTokens.length + 1}</span><div>${control('previous',tr('Previous','이전'),{disabled:!previousTokens.length,iconName:'chevron-left'})}${control('next',tr('Next','다음'),{disabled:!nextPageToken,iconName:'chevron-right'})}</div></div>` : ''}</section>` : ''}
          </div><div data-yt-management></div>
        </main>
      </div>
    </section>`;
  }
  function refresh() {
    if (!root?.isConnected) return;
    const positions = new Map([...root.querySelectorAll('[data-yt-scroll]')].map(element => [element.dataset.ytScroll,element.scrollTop]));
    root.innerHTML = render(); bind();
    management.attach(root.querySelector('[data-yt-management]'),{tab:activeTab,status,channel:selected(),channelId:selectedChannelId,uploads});
    for (const element of root.querySelectorAll('[data-yt-scroll]')) element.scrollTop = positions.get(element.dataset.ytScroll) || 0;
  }
  async function api(path,body) {
    const controller = new AbortController(), timeout = setTimeout(()=>controller.abort(),30000); pending.add(controller);
    try {
      const response = await fetchImpl(ENDPOINT + path,{signal:controller.signal,headers:{Accept:'application/json',...(body === undefined ? {} : {'Content-Type':'application/json','X-AWIW-Request':'1'})},...(body === undefined ? {} : {method:'POST',body:JSON.stringify(body)})});
      const result = await response.json();
      if (!response.ok) throw Object.assign(new Error('YouTube request failed'),{code:result?.error?.code});
      return result;
    } finally { clearTimeout(timeout); pending.delete(controller); }
  }
  function clearLibrary() { channels=[];selectedChannelId='';channelsLoaded=false;uploads=[];uploadsLoaded=false;nextPageToken='';currentPageToken='';previousTokens=[]; }
  async function run(action,task) {
    if (busy) return;
    const token=epoch;busy=action;error='';feedback='';refresh();
    try { await task(token); }
    catch(reason) { if(current(token)&&reason.name!=='AbortError'){error=message(reason);toast(error,{kind:'error'});} }
    finally { if(current(token)){busy='';refresh();} }
  }
  async function readStatus(token) { const value=await api('/status');if(current(token)){status=value;loaded=true;if(!connected())clearLibrary();} }
  async function loadStatus() { return run('status',readStatus); }
  async function connect() {
    if (!loaded || !status.configured || !canonical()) return;
    return run('connect',async token=>{
      const chosen=features();const result=await api('/connect',chosen.length?{features:chosen}:{});if(!current(token))return;
      let url;try{url=new URL(result.authorizationUrl);}catch{throw Object.assign(new Error('Invalid authorization URL'),{code:'youtube_invalid_client'});}
      const scopes=(url.searchParams.get('scope')||'').split(/\s+/).filter(Boolean);
      if(url.origin!=='https://accounts.google.com'||url.pathname!=='/o/oauth2/v2/auth'||url.username||url.password||url.hash||url.searchParams.getAll('redirect_uri').length!==1||url.searchParams.getAll('scope').length!==1||url.searchParams.get('redirect_uri')!==REDIRECT_URI||!scopes.includes('https://www.googleapis.com/auth/youtube.readonly')||scopes.some(scope=>!GOOGLE_SCOPES.has(scope))||url.searchParams.get('response_type')!=='code')throw Object.assign(new Error('Invalid authorization URL'),{code:'youtube_invalid_client'});
      if(navigateToAuthorization)navigateToAuthorization(url.href);else ownWindow().location.assign(url.href);
    });
  }
  async function importClient(file) {
    if (!file) return;
    if(file.size < 1 || file.size > MAX_CLIENT_BYTES){error=tr('Choose an OAuth client JSON smaller than 32 KB.','32KB보다 작은 OAuth 클라이언트 JSON을 선택하세요.');refresh();return;}
    return run('import',async token=>{
      let clientJson='';
      try { clientJson=await file.text();if(!current(token))return;const value=await api('/client/import',{clientJson});if(current(token)){status=value;loaded=true;clearLibrary();feedback=tr('Client registered securely. Connect your Google account next.','클라이언트를 안전하게 등록했습니다. 이제 Google 계정을 연결하세요.');} }
      finally { clientJson=''; }
    });
  }
  function confirmDisconnect() {
    if(busy||!connected())return;
    const doc=root.ownerDocument;dialog=doc.createElement('dialog');dialog.className='youtube-disconnect-dialog';dialog.setAttribute('aria-labelledby','youtube-disconnect-title');
    dialog.innerHTML=`<h2 id="youtube-disconnect-title">${tr('Disconnect YouTube?','YouTube 연결을 해제할까요?')}</h2><p>${tr('Revoke this Google project’s authorization and remove the account tokens from this PC. Your channel and videos stay unchanged.','이 Google 프로젝트의 승인을 철회하고 이 PC의 계정 토큰을 제거합니다. 채널과 영상은 변경하지 않습니다.')}</p><div><button type="button" class="button" data-yt-dialog-cancel>${tr('Cancel','취소')}</button><button type="button" class="button primary" data-yt-dialog-confirm>${tr('Disconnect','연결 해제')}</button></div>`;
    const close=()=>{dialog?.remove();dialog=null;};
    dialog.addEventListener('cancel',event=>{event.preventDefault();close();});dialog.querySelector('[data-yt-dialog-cancel]').onclick=close;
    dialog.querySelector('[data-yt-dialog-confirm]').onclick=()=>{close();void run('disconnect',async token=>{const value=await api('/disconnect',{});if(current(token)){status=value;clearLibrary();feedback=value.revoked ? tr('Account disconnected.','계정 연결을 해제했습니다.') : tr('Local connection removed. Google revocation could not be confirmed; check your Google account permissions.','로컬 연결을 해제했습니다. Google 승인 철회는 확인하지 못했으니 Google 계정 권한을 확인하세요.');}});};
    doc.body.append(dialog);dialog.showModal();
  }
  async function readChannels() {
    if(!connected())return;
    return run('channels',async token=>{const value=await api('/channels');if(!current(token))return;channels=Array.isArray(value.items)?value.items:[];selectedChannelId=channels.some(row=>row.id===selectedChannelId)?selectedChannelId:channels[0]?.id || '';channelsLoaded=true;uploads=[];uploadsLoaded=false;previousTokens=[];nextPageToken='';currentPageToken='';});
  }
  async function readUploads(direction='first') {
    if(!connected()||!selectedChannelId)return;
    const target=direction==='next'?nextPageToken:direction==='previous'?previousTokens.at(-1):'';
    if(direction==='next'&&!target||direction==='previous'&&!previousTokens.length)return;
    return run('uploads',async token=>{const query=new URLSearchParams({channelId:selectedChannelId,maxResults:'12',...(target?{pageToken:target}:{})}),value=await api('/uploads?'+query);if(!current(token))return;if(direction==='next')previousTokens.push(currentPageToken);else if(direction==='previous')previousTokens.pop();else previousTokens=[];currentPageToken=target || '';uploads=Array.isArray(value.items)?value.items:[];uploadsLoaded=true;nextPageToken=typeof value.nextPageToken==='string'?value.nextPageToken:'';});
  }
  function bind() {
    root.onclick=event=>{const tab=event.target.closest('[data-yt-tab]');if(tab){activeTab=tab.dataset.ytTab;refresh();return;}const control=event.target.closest('[data-yt-action]');if(!control||control.disabled)return;const action=control.dataset.ytAction;if(action==='import')return root.querySelector('[data-yt-client-file]')?.click();if(action==='connect')return void connect();if(action==='disconnect')return confirmDisconnect();if(action==='status')return void loadStatus();if(action==='channels')return void readChannels();if(action==='uploads')return void readUploads();if(action==='next'||action==='previous')return void readUploads(action);};
    root.onchange=event=>{if(event.target.matches('[data-yt-client-file]')){const file=event.target.files?.[0];event.target.value='';void importClient(file);}else if(event.target.matches('[data-yt-feature]')){const feature=event.target.dataset.ytFeature;if(!granted(feature)){if(event.target.checked)requestedFeatures.add(feature);else requestedFeatures.delete(feature);}}else if(event.target.matches('[data-yt-channel]')){selectedChannelId=event.target.value;uploads=[];uploadsLoaded=false;previousTokens=[];nextPageToken='';currentPageToken='';refresh();}};
  }
  function mount(element,params) {
    unmount();root=element;status={};loaded=false;busy='';error='';feedback='';activeTab='overview';requestedFeatures=new Set();clearLibrary();
    const callback=params?.get?.('youtube');if(callback&&callback!=='connected')error=message({code:callback});
    refresh();focusListener=()=>{if(root&&!busy)void loadStatus();};ownWindow()?.addEventListener('focus',focusListener);
    const token=epoch;busy='status';refresh();return readStatus(token).then(()=>{if(current(token)&&callback==='connected')feedback=connected()?tr('Google authorization completed. Read your channel to verify access.','Google 승인을 마쳤습니다. 내 채널을 조회해 접근을 확인하세요.'):tr('No saved account authorization was found. Connect your Google account.','저장된 계정 승인을 찾지 못했습니다. Google 계정을 연결하세요.');}).catch(reason=>{if(current(token)&&reason.name!=='AbortError')error=message(reason);}).finally(()=>{if(current(token)){busy='';refresh();}});
  }
  function unmount() { const win=ownWindow();epoch++;management.unmount();for(const controller of pending)controller.abort();pending.clear();if(focusListener)win?.removeEventListener('focus',focusListener);focusListener=null;dialog?.remove();dialog=null;if(root){root.onclick=null;root.onchange=null;}root=null;busy=''; }
  return {render,mount,unmount};
}
