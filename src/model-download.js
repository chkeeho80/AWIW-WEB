import {getLocale} from './i18n.js';
import {createFolderPicker} from './folder-picker.js';
import {describeCivitaiFile,groupCivitaiFiles} from './civitai-file-presentation.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tr=(en,ko)=>getLocale()==='ko'?ko:en;

export function renderModelFileHeader(file,esc=escape) {
  const info=describeCivitaiFile(file),details=[info.details,file.size].filter(value=>typeof value==='string'&&value);
  return `<strong class="c-file-title">${esc(info.title)}</strong><small class="c-file-name">${esc(info.filename)}</small>${details.length?`<small class="c-file-details">${esc(details.join(' · '))}</small>`:''}`;
}

export function renderModelFileGroups(files,renderFile,esc=escape) {
  return groupCivitaiFiles(files).map(group=>`<section class="c-file-group" data-file-group="${esc(group.id)}"><h3 class="c-file-group-title">${esc(group.label)}<span>${group.files.length}</span></h3>${group.id==='components'?`<p class="c-file-group-note">${tr('Check the model instructions for required and optional components.','구성요소의 필수·선택 여부는 모델 안내를 확인하세요.')}</p>`:''}${group.files.map(renderFile).join('')}</section>`).join('');
}

// Both workspaces use the same destination review and explicit transfer policy.
export function createModelDownloadFlow({state,api,getGeneration,getSignal=()=>undefined,chooseFolder,toast=()=>{},escapeHtml=escape,onStarting=()=>{}}) {
  const esc=escapeHtml;
  const pickFolder=chooseFolder||createFolderPicker().choose;
  const button=(label,action,value='',extra='')=>`<button type="button" class="button" data-c-action="${action}" data-value="${esc(value)}" ${extra}>${label}</button>`;
  function destinationMarkup({disabled=state.busy}={}) {
    const custom=state.downloadFolderPath,locked=disabled?'disabled':'';
    return `<div class="c-download-destination"><label class="c-field"><span>${tr('Download folder','다운로드 폴더')}</span><select id="c-destination" ${locked}><option value="" ${!custom&&!state.destination?'selected':''}>${tr('Automatic · category folders','자동 · 카테고리별 폴더')}</option>${custom?`<option value="__custom__" selected>${esc(custom)}</option>`:''}${(state.sources||[]).map(source=>`<option value="${esc(source.id)}" ${!custom&&state.destination===source.id?'selected':''}>${esc(source.path)}</option>`).join('')}</select></label><div class="c-download-folder-actions">${button(tr('Browse…','찾아보기…'),'browse-download-folder','',locked)}${custom||state.destination?button(tr('Use default location','기본 위치 사용'),'reset-download-folder','',locked):''}</div><div class="c-destination-help"><small>${tr('Choose another folder for this download only. Your saved download settings stay unchanged.','이번 다운로드에만 사용할 다른 폴더를 선택할 수 있습니다. 저장된 다운로드 설정은 바뀌지 않습니다.')}</small>${button(tr('Folder settings','저장 폴더 설정'),'download-settings','',locked)}</div></div>`;
  }
  function downloadReview({embedded=false}={}){
    const plan=state.downloadPlan;if(!plan)return '';
    const reviewedFile=state.version?.files?.find(file=>file.id===plan.fileId)||{name:plan.filename};
    const group=({checkpoints:tr('Checkpoints','체크포인트'),diffusion:tr('Diffusion','디퓨전'),loras:tr('LoRAs','LoRA'),other:tr('Other','기타')})[plan.group]||tr('Other','기타');
    const rule=({category:tr('Category folder','세부 카테고리 지정'),kind:tr('Model type folder','모델 종류 지정'),default:tr('Default folder','기본 저장 위치'),manual:tr('This download only','이번 다운로드 지정'),'one-time':tr('This download only','이번 다운로드 지정')})[plan.rule]||'';
    return `${embedded?'':`<dialog id="c-download-dialog" class="c-dialog c-download-review" aria-label="${tr('Review download','다운로드 확인')}">`}<h2>${tr('Review download','다운로드 확인')}</h2><p class="muted">${tr('This file will be saved below. Browse to choose another folder for this download, or keep your saved default.','아래 위치에 저장됩니다. 이번 다운로드에만 사용할 다른 폴더를 선택하거나 저장된 기본 위치를 그대로 사용할 수 있습니다.')}</p>${state.settings?.downloadDefaultPath?`<div class="c-download-default"><span>${tr('Current default folder','현재 기본 저장 폴더')}</span><p>${esc(state.settings.downloadDefaultPath)}</p></div>`:''}<div class="c-download-filename">${renderModelFileHeader(reviewedFile,esc)}</div><dl class="c-facts"><div><dt>${tr('Category','카테고리')}</dt><dd>${esc(group)}${plan.family&&plan.family!=='OTHER'?' / '+esc(plan.family):''}</dd></div><div><dt>${tr('Folder rule','저장 규칙')}</dt><dd>${esc(rule)}</dd></div></dl><label class="c-field"><span>${tr('Save to','저장될 경로')}</span><output class="c-download-path">${esc(plan.path)}</output></label><div class="c-download-folder-actions">${button(tr("Browse…","찾아보기…"),"browse-download-folder","",state.busy?"disabled":"")}${state.downloadFolderPath||state.destination?button(tr("Use default location","기본 위치 사용"),"reset-download-folder","",state.busy?"disabled":""):""}</div>${state.error?`<p class="notice warning" role="alert">${esc(state.error)}</p>`:''}<label class="c-download-notice-choice"><input type="checkbox" id="c-hide-download-notice" ${state.hideDownloadNotice?'checked':''} ${state.busy?'disabled':''}><span>${tr("Don't show this notice again",'다음부터 이 안내 표시 안 함')}</span></label><p class="muted c-download-notice-help">${tr('You can turn this notice back on in Settings → Downloads.','설정 → 다운로드에서 이 안내를 다시 켤 수 있습니다.')}</p><div class="toolbar">${button(tr('Folder settings','저장 폴더 설정'),'download-settings','',state.busy?'disabled':'')}${button(tr('Cancel','취소'),'close-download','',(state.cancelDisabled??state.busy)?'disabled':'')}${button(tr('Refresh location','저장 위치 다시 확인'),'refresh-download','',state.busy?'disabled':'')}${button(tr(state.busy?'Starting…':'Download',state.busy?'시작 중…':'다운로드'),'start-download','',state.busy?'disabled':'')}</div>${embedded?'':'</dialog>'}`;
  }
  async function planDownload(fileId){
    const versionId=state.version?.id,current=getGeneration(),destination=state.destination,destinationPath=state.downloadFolderPath||'';
    if(!versionId||!state.version.files.some(file=>file.id===fileId))return;
    const plan=await api('/api/civitai/download/plan','POST',{versionId,fileId,...(destinationPath?{destinationPath}:destination?{sourceId:destination}:{})});
    if(current!==getGeneration()||state.version?.id!==versionId||state.destination!==destination||(state.downloadFolderPath||'')!==destinationPath)return;
    if(plan.versionId!==versionId||plan.fileId!==fileId||typeof plan.path!=='string'||!plan.path)throw new Error(tr('The download location could not be verified.','다운로드 위치를 확인하지 못했습니다.'));
    return {...plan,requestedSourceId:destinationPath?'':destination,requestedDestinationPath:destinationPath};
  }
  function selectDestination(value) {
    if(value==='__custom__')return;
    state.destination=value;state.downloadFolderPath='';
  }
  async function replaceDestination(destinationPath) {
    const current=getGeneration(),versionId=state.version?.id,previous={source:state.destination,path:state.downloadFolderPath||'',plan:state.downloadPlan};
    state.destination='';state.downloadFolderPath=destinationPath;
    if(!previous.plan)return true;
    try {
      const plan=await planDownload(previous.plan.fileId);
      if(!plan)return false;
      state.downloadPlan=plan;return true;
    } catch(error) {
      if(current===getGeneration()&&state.version?.id===versionId){state.destination=previous.source;state.downloadFolderPath=previous.path;state.downloadPlan=previous.plan;}
      throw error;
    }
  }
  async function browseDestination() {
    const current=getGeneration(),versionId=state.version?.id,destination=state.destination,previousPath=state.downloadFolderPath||'';
    const initialPath=previousPath||(state.sources||[]).find(source=>source.id===destination)?.path||state.downloadPlan?.directory||state.settings?.downloadDefaultPath||'';
    const folder=await pickFolder({initialPath,title:tr('Choose download folder','다운로드 폴더 선택'),signal:getSignal()});
    if(!folder||current!==getGeneration()||state.version?.id!==versionId||state.destination!==destination||(state.downloadFolderPath||'')!==previousPath)return false;
    return replaceDestination(folder);
  }
  async function requestDownload(fileId){
    const current=getGeneration();
    const [plan,settings]=await Promise.all([planDownload(fileId),api('/api/civitai/settings')]);
    if(current!==getGeneration()||!plan)return;
    state.settings=settings;state.hideDownloadNotice=false;
    if(settings.showDownloadLocationNotice===false)await startDownload(plan);
    else state.downloadPlan=plan;
  }
  async function startDownload(plan,{hideNotice=false}={}){
    const current=getGeneration();
    if((plan.requestedDestinationPath||'')!==(state.downloadFolderPath||'')||(!plan.requestedDestinationPath&&(plan.requestedSourceId||'')!==(state.destination||'')))throw new Error(tr('The download folder changed. Refresh the location before downloading.','다운로드 폴더가 바뀌었습니다. 저장 위치를 다시 확인하세요.'));
    if(hideNotice){
      const settings=await api('/api/civitai/settings','POST',{showDownloadLocationNotice:false});
      if(current!==getGeneration())return;
      state.settings=settings;
    }
    onStarting();
    await api('/api/civitai/download','POST',{versionId:plan.versionId,fileId:plan.fileId,...(plan.requestedDestinationPath?{destinationPath:plan.requestedDestinationPath}:plan.requestedSourceId?{sourceId:plan.requestedSourceId}:{}),expectedDestination:plan.path});
    if(current!==getGeneration())return;
    state.downloadPlan=null;state.hideDownloadNotice=false;state.downloadFolderPath='';
    toast(tr('Download started. Track it in Tasks.','다운로드가 시작됐습니다. Tasks에서 확인하세요.'));
  }
  return {renderReview:downloadReview,renderDestination:destinationMarkup,selectDestination,browseDestination,resetDestination:()=>replaceDestination(''),planDownload,requestDownload,startDownload};
}

// Detail pages share the flow above, with an explicit file chooser in front of it.
// The dialog lives outside the detail's scrolling columns and survives background
// card refreshes. Closing or leaving the detail invalidates every pending response.
export function createModelDownloadDialog({escapeHtml=escape,toast=()=>{},navigate=()=>{},openOwned=()=>{},chooseFolder}={}) {
  const esc=escapeHtml;
  let dialog=null,controller=null,generation=0,returnFocus=null;
  const state={version:null,sources:[],destination:'',downloadFolderPath:'',settings:null,downloadPlan:null,hideDownloadNotice:false,busy:false,error:'',ready:false,committing:false,cancelDisabled:false};
  async function api(url,method='GET',body) {
    const response=await fetch(url,{method,signal:controller?.signal,cache:'no-store',headers:body?{'Content-Type':'application/json','X-AWIW-Request':'1'}:{Accept:'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error?.message||tr('The request failed.','요청을 처리하지 못했습니다.'));
    return data;
  }
  const flow=createModelDownloadFlow({state,api,getGeneration:()=>generation,getSignal:()=>controller?.signal,chooseFolder,escapeHtml:esc,onStarting:()=>{state.committing=true;state.cancelDisabled=true;render();},toast:message=>{close();toast(message);}});
  const button=(label,action,value='',disabled=state.busy)=>`<button type="button" class="button" data-c-action="${action}" data-value="${esc(value)}" ${disabled?'disabled':''}>${esc(label)}</button>`;
  function picker() {
    const version=state.version;
    return `<div class="panel-title"><h2>${tr('Download model','모델 다운로드')}</h2>${button(tr('Close','닫기'),'close-picker','',state.committing)}</div><p class="c-download-model"><strong>${esc(version.modelName||version.name)}</strong><span>${esc(version.name)}${version.baseModel?' · '+esc(version.baseModel):''}</span></p><p class="muted">${tr('Choose the file for this version. Download progress is available in Tasks.','이 버전에서 받을 파일을 선택하세요. 다운로드 진행 상황은 Tasks에서 확인할 수 있습니다.')}</p>${state.error?`<p class="notice warning" role="alert">${esc(state.error)}</p>${!state.ready?button(tr('Retry','다시 시도'),'retry-version'):''}`:''}${state.busy?`<p role="status">${tr('Checking download information…','다운로드 정보를 확인하는 중…')}</p>`:''}${flow.renderDestination()}<div class="c-download-files">${(version.files||[]).length?renderModelFileGroups(version.files,file=>{

      const owned=file.ownedIds?.[0],verified=!!file.hashes?.SHA256;
      return `<article class="c-file">${renderModelFileHeader(file,esc)}${owned?`<span class="status-pill">${tr('In your library','보유 중')}</span>`:!verified?`<small>${tr('A verified file hash is required before this file can be downloaded.','확인용 파일 해시가 없어 이 파일을 다운로드할 수 없습니다.')}</small>`:''}<div class="toolbar">${owned?button(tr('Open owned model','보유 모델 열기'),'owned',owned):button(tr('Download this file','이 파일 다운로드'),'download',file.id,state.busy||!state.ready||!verified)}</div></article>`;
    },esc):`<p class="muted">${tr('No downloadable files are available for this version.','이 버전에서 받을 수 있는 파일이 없습니다.')}</p>`}</div>`;
  }
  function render() {
    if(!dialog)return;
    const focused=dialog.contains?.(document.activeElement)?document.activeElement:null;
    const action=focused?.dataset?.cAction,value=focused?.dataset?.value,id=focused?.id;
    const scroll=dialog.scrollTop;
    dialog.innerHTML=state.downloadPlan?flow.renderReview({embedded:true}):picker();
    dialog.setAttribute('aria-label',tr(state.downloadPlan?'Review download':'Download model',state.downloadPlan?'다운로드 확인':'모델 다운로드'));
    dialog.scrollTop=scroll;
    const replacement=id?dialog.querySelector?.('#'+id):[...dialog.querySelectorAll?.('[data-c-action]')||[]].find(node=>node.dataset.cAction===action&&node.dataset.value===value);
    replacement?.focus?.({preventScroll:true});
  }
  async function run(callback) {
    if(!dialog||state.busy)return;
    const current=generation;state.busy=true;state.error='';render();
    try{await callback();}catch(error){if(current===generation&&error.name!=='AbortError')state.error=error.message;}
    finally{if(current===generation){state.busy=false;state.committing=false;state.cancelDisabled=false;render();}}
  }
  function close() {
    ++generation;controller?.abort();controller=null;
    if(dialog){dialog.close();dialog.remove();dialog=null;}
    state.busy=false;state.committing=false;state.cancelDisabled=false;state.downloadPlan=null;state.hideDownloadNotice=false;
    if(returnFocus?.isConnected)returnFocus.focus?.({preventScroll:true});returnFocus=null;
  }
  function open(version) {
    if(!Number.isSafeInteger(version?.id)||version.id<1)return;
    close();controller=new AbortController();returnFocus=document.activeElement;
    Object.assign(state,{version,sources:[],destination:'',downloadFolderPath:'',settings:null,downloadPlan:null,hideDownloadNotice:false,error:'',busy:false,ready:false});
    dialog=document.createElement('dialog');dialog.className='c-dialog c-download-review c-model-download';
    dialog.addEventListener('cancel',event=>{event.preventDefault();if(!state.committing)close();});
    dialog.onchange=event=>{
      if(state.busy)return;
      if(event.target.id==='c-hide-download-notice')state.hideDownloadNotice=event.target.checked;
      if(event.target.id==='c-destination'){flow.selectDestination(event.target.value);render();}
    };
    dialog.onclick=event=>{
      const target=event.target.closest('[data-c-action]');if(!target||target.disabled)return;
      const action=target.dataset.cAction,value=target.dataset.value;
      if(action==='close-picker'){if(!state.committing)close();return;}
      if(action==='close-download'){
        if(state.committing)return;
        if(state.busy){close();return;}
        state.downloadPlan=null;state.hideDownloadNotice=false;state.error='';render();return;
      }
      if(state.busy)return;
      if(action==='download-settings'){close();navigate('settings','downloads');return;}
      if(action==='owned'){const file=state.version.files?.find(file=>file.ownedIds?.includes(value));if(file){close();openOwned(value);}return;}
      if(action==='retry-version'){run(refreshVersion);return;}
      if(action==='browse-download-folder'){run(()=>flow.browseDestination());return;}
      if(action==='reset-download-folder'){run(()=>flow.resetDestination());return;}
      if(action==='download'&&state.ready){
        const file=state.version.files?.find(file=>file.id===Number(value));
        if(file&&!file.ownedIds?.length&&file.hashes?.SHA256)run(()=>flow.requestDownload(file.id));
      }
      if(action==='refresh-download'&&state.downloadPlan)run(async()=>{const plan=await flow.planDownload(state.downloadPlan.fileId);if(plan)state.downloadPlan=plan;});
      if(action==='start-download'&&state.downloadPlan)run(()=>flow.startDownload(state.downloadPlan,{hideNotice:state.hideDownloadNotice}));
    };
    document.body.append(dialog);render();dialog.showModal();
    run(refreshVersion);
  }
  async function refreshVersion() {
    const current=generation,versionId=state.version.id;
    const [sources,response]=await Promise.all([api('/api/model-sources'),api('/api/civitai/versions/'+versionId+'?cached=1')]);
    if(current!==generation)return;
    const fresh=response.version||response;
    if(fresh.id!==versionId)throw new Error(tr('The model version could not be verified.','모델 버전을 확인하지 못했습니다.'));
    state.sources=sources.items||[];state.version=fresh;state.ready=true;
  }
  return {open,close};
}
