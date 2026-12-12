import { getLocale } from './i18n.js';
import { renderCivitaiSettings, CIVITAI_SETTINGS_RATINGS } from './civitai-settings-view.js';
import { CONTENT_RATING_OPTIONS } from './civitai-content-ratings.js';
import { renderIcon } from './icons.js';

export function createConnectionSettings({ escapeHtml, toast = () => {} } = {}) {
  const e = value => escapeHtml ? escapeHtml(String(value ?? '')) : String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
  let root = null, epoch = 0, sequence = 0, loaded = false, loading = false, busy = false;
  let settings = {}, error = '', keyDraft = '', returnTo = '', keySaved = false;
  let ratings=null, ratingsError='', profile={}, profileLoaded=false, profileError='', usernameDraft=null, ratingsDialog=null, extrasLoading=false;
  const requests = new Set();
  const current = token => root && token === epoch;
  async function api(url, body) {
    const controller = new AbortController(); requests.add(controller);
    try {
      const response = await fetch(url, { signal: controller.signal, ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) }) });
      const result = await response.json();
      if (!response.ok) throw Object.assign(new Error(result.error?.message || tr('The request failed. Try again.', '요청에 실패했습니다. 다시 시도하세요.')), { committed: result.error?.committed === true });
      return result;
    } finally { requests.delete(controller); }
  }
  const button = (label, action, extra = '') => `<button type="button" class="button ${extra}" data-u-action="${action}" ${busy || !loaded ? 'disabled' : ''}>${e(label)}</button>`;
  function readReturnTarget(params) { returnTo = params?.get?.('returnTo') === 'assets/models' ? '#assets/models?civitai=sync' : ''; }
  function render(params) {
    if (params !== undefined) readReturnTarget(params);
    const s = settings;
    const source = s.source === 'environment' ? tr('Environment variable', '환경 변수') : s.source === 'local' ? tr('Saved on this PC', '이 PC에 저장됨') : '';
    const check = s.lastCheck;
    const checkLabel = check?.status === 'verified' ? (check.username ? tr(`Key accepted · ${check.username}`, `키 확인됨 · ${check.username}`) : tr('Key accepted', '키 확인됨')) : check?.status === 'invalid-key' ? tr('Key not accepted', '키가 맞지 않음') : check?.status === 'reachable' ? tr('Catalog reachable', '카탈로그 연결됨') : check?.status === 'error' ? tr('Connection failed', '연결 실패') : check?.status || '';
    let checkedAt = check?.at || '';
    if (checkedAt && Number.isFinite(Date.parse(checkedAt))) checkedAt = new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(checkedAt));
    return renderCivitaiSettings({s,source,check,checkLabel,checkedAt,loaded,loading,busy,error,keySaved,returnTo,ratings,ratingsError,profile,profileLoaded,profileError,extrasLoading,e,tr,button});
  }
  function refresh() {
    if (!root?.isConnected) return;
    const active = root.ownerDocument.activeElement, focusedId = root.contains(active) ? active.id : '';
    let selection;
    if (focusedId && typeof active.selectionStart === 'number') selection = [active.selectionStart, active.selectionEnd, active.selectionDirection];
    const scroll = new Map([...root.querySelectorAll('[data-u-scroll]')].map(element => [element.dataset.uScroll, element.scrollTop]));
    root.innerHTML = render(); bind();
    // Keep unsaved input in the mounted control, outside persisted or rendered settings.
    const input = root.querySelector('#u-api-key'); if (input) input.value = keyDraft;
    const username=root.querySelector('#u-civitai-username');if(username&&usernameDraft!==null)username.value=usernameDraft;
    for (const element of root.querySelectorAll('[data-u-scroll]')) if (scroll.has(element.dataset.uScroll)) element.scrollTop = scroll.get(element.dataset.uScroll);
    const replacement = focusedId && root.ownerDocument.getElementById(focusedId);
    if (replacement && root.contains(replacement) && !replacement.disabled) {
      replacement.focus({ preventScroll:true });
      if (selection && typeof replacement.setSelectionRange === 'function') replacement.setSelectionRange(...selection);
    }
  }
  async function load() {
    const token = epoch, request = ++sequence;
    loading = true; loaded = false; error = ''; keySaved = false; refresh();
    try {
      const result = await api('/api/settings/civitai');
      if (!current(token) || request !== sequence) return;
      settings = result; loaded = true;
      void loadExtras(token,request,{renderLoading:false});
    } catch (reason) { if (current(token) && request === sequence && reason.name !== 'AbortError') error = reason.message; }
    finally { if (current(token) && request === sequence) { loading = false; refresh(); } }
  }
  async function loadExtras(token,request,{renderLoading=true}={}){
    extrasLoading=true;ratingsError='';profileError='';if(renderLoading)refresh();
    await Promise.allSettled([
      (async()=>{try{const value=await api('/api/civitai/content-ratings');if(current(token)&&request===sequence){ratings=value;ratingsError='';}}catch(reason){if(current(token)&&request===sequence&&reason.name!=='AbortError')ratingsError=reason.message;}})(),
      (async()=>{try{const value=await api('/api/civitai/studio/resource-profile');if(current(token)&&request===sequence){profile=value;profileLoaded=true;profileError='';}}catch(reason){if(current(token)&&request===sequence&&reason.name!=='AbortError')profileError=reason.message;}})(),
    ]);
    if(current(token)&&request===sequence){extrasLoading=false;refresh();}
  }
  async function saveRatings(levels){
    if(busy||extrasLoading||!loaded||!ratings||!levels.length)return false;
    const token=epoch;keyDraft=root.querySelector('#u-api-key')?.value??keyDraft;usernameDraft=root.querySelector('#u-civitai-username')?.value??usernameDraft;busy=true;ratingsError='';refresh();
    try{const value=await api('/api/civitai/content-ratings',{levels});if(!current(token))return false;ratings=value;document.dispatchEvent(new CustomEvent('awiw:civitai-ratings-changed'));toast(tr('Content ratings saved.','콘텐츠 등급을 저장했습니다.'),{kind:'success'});return true;}
    catch(reason){if(current(token)&&reason.name!=='AbortError'){ratingsError=reason.message;if(reason.committed)try{const stored=await api('/api/civitai/content-ratings');if(current(token))ratings=stored;}catch{}if(current(token))toast(ratingsError,{kind:'error'});}return false;}
    finally{if(current(token)){busy=false;refresh();}}
  }
  function openRatings(){
    if(!ratings||busy||extrasLoading)return;ratingsDialog?.remove();
    const doc=root.ownerDocument,dialog=doc.createElement('dialog');ratingsDialog=dialog;dialog.className='civitai-ratings-dialog';dialog.setAttribute('aria-labelledby','settings-ratings-dialog-title');
    dialog.innerHTML=`<form class="civitai-ratings-form"><header><h2 id="settings-ratings-dialog-title">${tr('Choose content ratings','콘텐츠 등급 선택')}</h2><button type="button" class="button" data-u-ratings-close aria-label="${tr('Close','닫기')}">${renderIcon('x',{size:16})}</button></header><fieldset><legend>${tr('Show these ratings','표시할 등급')}</legend><div class="civitai-rating-options">${CONTENT_RATING_OPTIONS.map(option=>`<label class="civitai-rating-option"><input name="rating" type="checkbox" value="${option.id}" ${ratings.levels?.includes(option.id)?'checked':''}><strong>${option.label}</strong><span>${e(option.description[getLocale()==='ko'?1:0])}</span></label>`).join('')}</div></fieldset><p data-u-ratings-error role="alert"></p><footer><button type="button" class="button" data-u-ratings-close>${tr('Cancel','취소')}</button><button type="submit" class="button primary">${tr('Save preference','설정 저장')}</button></footer></form>`;
    const submit=dialog.querySelector('[type=submit]');const update=()=>{submit.disabled=!dialog.querySelector('input:checked');};update();dialog.onchange=update;
    dialog.onclick=event=>{if(event.target===dialog||event.target.closest('[data-u-ratings-close]')){if(!busy)dialog.close();}};
    dialog.oncancel=event=>{if(busy)event.preventDefault();};
    dialog.onsubmit=async event=>{event.preventDefault();const levels=[...dialog.querySelectorAll('input:checked')].map(input=>input.value);submit.disabled=true;dialog.querySelector('fieldset').disabled=true;const saved=await saveRatings(levels);if(!dialog.isConnected)return;if(saved)dialog.close();else{dialog.querySelector('[data-u-ratings-error]').textContent=ratingsError;dialog.querySelector('fieldset').disabled=false;update();}};
    dialog.addEventListener('close',()=>{dialog.remove();if(ratingsDialog===dialog)ratingsDialog=null;root?.querySelector('[data-u-action=custom-ratings]')?.focus();},{once:true});doc.body.append(dialog);dialog.showModal();
  }
  async function saveUsername(){
    if(busy||extrasLoading||!loaded||!profileLoaded)return;const token=epoch;usernameDraft=root.querySelector('#u-civitai-username')?.value??usernameDraft;keyDraft=root.querySelector('#u-api-key')?.value??keyDraft;busy=true;profileError='';refresh();
    try{const value=await api('/api/civitai/studio/resource-profile',{username:usernameDraft||''});if(current(token)){profile=value;usernameDraft=null;toast(tr('Username saved.','사용자 이름을 저장했습니다.'),{kind:'success'});}}
    catch(reason){if(current(token)&&reason.name!=='AbortError'){profileError=reason.message;toast(profileError,{kind:'error'});}}
    finally{if(current(token)){busy=false;refresh();}}
  }
  async function mutate(action, changes) {
    if (busy || !loaded) return;
    keyDraft = root.querySelector('#u-api-key')?.value ?? keyDraft;
    keySaved = false;
    if (action === 'save-key' && !keyDraft.trim()) { error = tr('Enter a key first.', '키를 먼저 입력하세요.'); refresh(); toast(error,{kind:'error'}); return; }
    const token = epoch; busy = true; error = ''; refresh();
    try {
      const result = await api(action === 'check' ? '/api/settings/civitai/check' : '/api/settings/civitai', action === 'save-key' ? { apiKey: keyDraft } : action === 'remove-key' ? { apiKey: '' } : changes || {});
      if (!current(token)) return;
      settings = action === 'check' ? { ...settings, lastCheck: result } : { ...settings, ...result };
      if (action === 'save-key') keySaved = true;
      if (action === 'domain') document.dispatchEvent(new CustomEvent('awiw:civitai-settings-changed', { detail: { preferredDomain: settings.preferredDomain } }));
      if (action === 'save-key' || action === 'remove-key') keyDraft = '';
      if (action === 'check') {
        if (result.status === 'reachable' || result.status === 'verified') toast(tr('Civitai connection verified.', 'Civitai 연결을 확인했습니다.'),{kind:'success'});
        else if (result.status === 'error') toast(result.error || result.note || tr('Civitai connection failed.', 'Civitai 연결에 실패했습니다.'),{kind:'error'});
      } else toast(action === 'save-key' ? tr('API key saved.', 'API 키를 저장했습니다.') : action === 'remove-key' ? tr('Saved API key removed.', '저장된 API 키를 제거했습니다.') : action === 'domain' ? tr('Civitai website preference saved.', 'Civitai 방문 주소를 저장했습니다.') : tr('Preview preference saved.', '미리보기 설정을 저장했습니다.'),{kind:'success'});
    } catch (reason) {
      if (!current(token) || reason.name === 'AbortError') return;
      error = reason.message;
      if (reason.committed) {
        if (action === 'save-key' || action === 'remove-key') keyDraft = '';
        try {
          const stored = await api('/api/settings/civitai');
          if (current(token)) settings = stored;
        } catch (readError) { if (current(token)) { loaded = false; error += ' ' + readError.message; } }
      }
      if (current(token)) toast(error,{kind:'error'});
    }
    finally { if (current(token)) { busy = false; refresh(); } }
  }
  function bind() {
    root.onclick = event => {
      const control = event.target.closest('[data-u-action]'); if (!control || control.disabled) return;
      const action = control.dataset.uAction;
      if(action==='rating'){const option=CIVITAI_SETTINGS_RATINGS.find(item=>item.id===control.dataset.rating);if(option)return saveRatings(option.levels);}
      if(action==='rating-one'){const id=control.dataset.rating,now=ratings?.configured?ratings.levels||[]:[],next=CONTENT_RATING_OPTIONS.map(item=>item.id).filter(level=>level===id?!now.includes(id):now.includes(level));if(next.length)return saveRatings(next);return;}
      if(action==='custom-ratings')return openRatings();
      if(action==='save-username')return saveUsername();
      if(action==='retry-extras'&&!busy&&!extrasLoading&&loaded){keyDraft=root.querySelector('#u-api-key')?.value??keyDraft;const username=root.querySelector('#u-civitai-username');if(username&&!username.disabled)usernameDraft=username.value;return loadExtras(epoch,sequence);}
      if (action === 'reload' && !loading) return load();
      if (['save-key', 'remove-key', 'check'].includes(action)) return mutate(action);
    };
    root.oninput = event => { if (event.target.id === 'u-api-key' && !busy && loaded) keyDraft = event.target.value; if(event.target.id==='u-civitai-username'&&!busy&&profileLoaded)usernameDraft=event.target.value; };
    root.onchange = event => {
      if (event.target.id === 'u-civitai-domain') return mutate('domain', { preferredDomain: event.target.value });
      if (event.target.id !== 'u-media') return;
      return mutate('media', { mediaEnabled: event.target.checked });
    };
  }
  function mount(element, params) {
    unmount(); root = element; settings = {}; error = ''; keyDraft = ''; keySaved = false; busy = false; loaded = false; loading = false;ratings=null;ratingsError='';profile={};profileLoaded=false;profileError='';usernameDraft=null;extrasLoading=false;readReturnTarget(params);
    return load();
  }
  function unmount() {
    epoch++; sequence++;
    for (const request of requests) request.abort(); requests.clear();
    ratingsDialog?.remove();ratingsDialog=null;
    if (root) { root.onclick = null; root.oninput = null; root.onchange = null; }
    root = null; keyDraft = ''; keySaved = false; returnTo = '';
  }
  return { render, mount, unmount };
}
