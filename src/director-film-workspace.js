import {t,getLocale} from './i18n.js';
import './locales/composer-director.js';
import './locales/director-film-workspace.js';
import {renderComposerWorkbar,paintComposerWorkbar,renderSavedWorkRow,workText} from './composer-workbar.js';
import {renderComposerIconButton} from './composer-controls.js';
import {isExternalDirectorWork,renderExternalDirectorWork,createExternalDirectorReview,externalDirectorReviewRoute,externalDirectorPreviewUrl} from './composer-director-authoring.js';
import {mutateDirectorWorkTrash} from './director-work-trash.js';
import {createDirectorWorkDeletionDialog} from './director-work-delete-dialog.js';
import {createDirectorFilmChat} from './director-film-chat.js';
import {createDirectorFilmCanvas} from './director-film-canvas.js';
import {bindComposerSplitters} from './composer-regions.js';
import {videoEditorAssetRoute} from './video-edit-entry.js';
import {createWorkspaceLoading} from './workspace-loading.js';
import {createWorkbenchRegionPanel} from './workbench-region-panel.js';
import {logicalRect,logicalViewport} from './ui-geometry.js';

const escape = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tr = (key,values) => t('directorFilmWorkspace.'+key,values);
const filmText = (key,values) => t('composerDirector.'+key,values);
const validId = id => typeof id==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(id);
const active = value => ['queued','running','planning','revising','canceling','stopping','exporting','submitting'].includes(value);
const working = project => active(project?.ai?.status)||active(project?.production?.status)||active(project?.execution?.status)||active(project?.execution?.run?.status)||project?.execution?.exports?.some(item=>active(item.status));
const workspaceKey='awiw.director.workspace.v1';
const projectListUrl='/api/director/projects?includeDeleted=true';
const pendingCreateKey='awiw.director.film-pending-create.v1';
const filmSavedNode=node=>Boolean(node?.assetId||node?.provenance?.assetId)&&['succeeded','complete','completed','adopted-existing-asset','result'].includes(node.status);
export function filmProgress(nodes=[]){
  const rows=Array.isArray(nodes)?nodes:[],groups=kind=>rows.filter(node=>node.kind===kind),story=groups('story'),references=groups('reference'),shots=groups('shot'),takes=groups('take'),reviews=rows.filter(node=>['evidence','review','decision'].includes(node.kind)),finishing=rows.filter(node=>['sound','assembly'].includes(node.kind)),results=groups('result');
  const stage=(key,items,test,tone='saved')=>({key,total:items.length,done:items.filter(test).length,tone:items.some(item=>/failed|error|uncertain|unverified|retained-fail/.test(item.status))?'warning':items.some(item=>active(item.status))?'running':tone});
  return {shots:shots.length,phases:[stage('story',story,node=>node.status==='current-plan'),stage('references',references,node=>['linked-reference','generated','complete','available'].includes(node.status)),stage('shots',shots,node=>node.status!=='not-planned'),stage('takes',takes,filmSavedNode),{...stage('reviews',reviews,()=>false,'recorded'),label:reviews.length?tr('recordCount',{count:reviews.length}):'—'},stage('finishing',finishing,node=>node.kind==='sound'?node.status==='current-plan':filmSavedNode(node)),stage('results',results,filmSavedNode)]};
}
export function filmPreviewReady(project,link){
  const film=project?.externalFilm;if(!film||link?.deliveryId&&link.deliveryId!==film.delivery?.id)return false;
  const delivery=film.delivery,preview=film.preview,valid=value=>Boolean(externalDirectorPreviewUrl(value)&&validId(value.renderOperationId)&&/^[a-f0-9]{64}$/i.test(value.sourceRevision||'')&&value.renderOperationId===film.currentRenderOperationId);
  if(valid(delivery)&&film.currentOutput?.valid!==false)return true;
  return Boolean(valid(preview)&&preview.finalApproval===false&&(preview.status==='working-preview-review-in-progress'||preview.status==='saved-production-result'&&film.completed===true&&film.currentOutput?.valid===true&&film.currentOutput.renderOperationId===preview.renderOperationId&&film.currentOutput.sourceRevision===preview.sourceRevision));
}

// Retained URLs come from the existing project media owner. Do not use local
// paths, external URLs or source IDs as an unverified video URL.
export function legacyFilmMediaUrl(value) {
  if(typeof value!=='string'||!/^\/api\/(comfy|director|gallery)\//.test(value)||/[\\\u0000-\u0020]/.test(value))return '';
  try {const url=new URL(value,'http://awiw.local');return url.origin==='http://awiw.local'&&/^\/api\/(comfy|director|gallery)\//.test(url.pathname)&&!/%(?:2e|2f|5c)/i.test(value.split('?')[0])&&!value.split('?')[0].split('/').includes('..')?value:'';}catch{return '';}
}
export function legacyFilmMedia(project) {
  const outputs=(project?.execution?.exports||[]).filter(item=>item.status==='complete'&&!item.deletedAt&&item.fileAvailable!==false)
    .map((item,index)=>({...item,key:'result:'+item.id,label:tr('result',{number:index+1}),url:legacyFilmMediaUrl(item.previewUrl)||legacyFilmMediaUrl(item.url)})).filter(item=>item.url);
  const sources=project?.execution?.shots?.length?project.execution.shots:project?.execution?.videoProject?.scenes||[];
  const clips=sources.flatMap((shot,index)=>{
    const takes=(shot.takes||shot.candidates||[]).filter(item=>item.status==='complete'&&!item.deletedAt);
    const selected=shot.selectedPromptId||shot.selectedCandidateId;
    const take=takes.find(item=>selected&&item.promptId===selected||item.selected===true)||(!takes.length&&shot.status==='complete'?shot:null);
    const url=legacyFilmMediaUrl(take?.previewUrl)||legacyFilmMediaUrl(take?.url);
    return url?[{...take,key:'clip:'+shot.id,label:project.plan?.shots?.find(item=>item.id===shot.id)?.title||tr('clip',{number:index+1}),url}]:[];
  });
  return [...outputs,...clips];
}

export function createDirectorFilmWorkspace({escapeHtml=escape,toast=()=>{},navigate=()=>{},fetcher=(...args)=>fetch(...args),pollMs=2000,idleRefreshMs=30000}={}) {
  const esc=escapeHtml;
  let host,events,requests,timer,epoch=0,readSerial=0,pollBusy=false,feedbackBusy=false,trashBusy=false,wanted='',savedWorkspace={},requestedLink=null;
  let lastFullRead=0,lastListRead=0,renderedProjectId='',legacyPlayerKey='',projectReader=null,fullProjectId='',initialLoader=null;
  let pendingCreate=null,createBusy=false,createUncertain=false,pendingCreateStorage=null,draft=null;
  let canvasPayload=null;
  const state={project:null,projects:[],openIds:[],loading:false,error:'',mediaKey:'',listView:'active'};
  let chatCollapsed=false,filmView='map',layoutWorkId='',chatSizer=null,inspectedNode='';const filmViews=new Map();
  const inspector=createWorkbenchRegionPanel({key:'director-film-details',prefix:'ff-detail',label:()=>t('directorFilmChat.detailsTitle'),direction:'right',defaultWidth:380,min:300,max:560,maxRatio:.5,collapsed:true});
  const canvas=createDirectorFilmCanvas({fetcher,filmLayout:true,onData:value=>{if(value?.projectId===state.project?.id){canvasPayload=value;paintProgress();paintWorkbar();}},onSelect:selection=>{chat.setTarget(selection);const id=selection?.target?.nodeId||'';if(!id||id!==inspectedNode)inspector.setCollapsed(!id,{persist:false});inspectedNode=id;if(selection?.openChat){chatCollapsed=false;if(selection.requestAnotherTake)chat.prefillMessage(tr('requestTakePrompt'));paintFilmLayout();host?.querySelector('.fc-editor textarea')?.focus();}}});
  const chat=createDirectorFilmChat({fetcher,filmLayout:true,ensureWork:ensureDraftWork,onChanged:()=>{lastFullRead=0;paint();void canvas.refresh();},onClearTarget:()=>canvas.clearSelection()});
  const detailState=new Map();
  const trashBlockedIds=new Set();
  const button=(action,label,disabled=false)=>`<button type="button" class="button" data-ff-action="${action}"${disabled?' disabled':''}>${esc(label)}</button>`;
  const review=createExternalDirectorReview({tr:filmText,escape:esc,request:api,reload:reloadAfterFeedback,onBusy:busy=>{feedbackBusy=busy;paintWorkbar();}});
  const permanentDeletion=createDirectorWorkDeletionDialog({getRoot:()=>host,request:(url,body)=>api(url,body,{finishPending:true}),escapeHtml:esc,isCurrent:snapshot=>{
    const selected=state.project?.id===snapshot.id?state.project:state.projects.find(item=>item.id===snapshot.id);
    return Boolean(host&&selected?.deletedAt&&selected.revision===snapshot.revision);
  }});

  async function api(url,body,{finishPending=false,signal}={}) {
    if(body!==undefined&&!finishPending&&trashBusy)throw Object.assign(new Error(tr('trashWait')),{status:409});
    const Controller=host?.ownerDocument.defaultView.AbortController||globalThis.AbortController,child=new Controller(),parent=finishPending?null:requests?.signal;
    const abort=()=>child.abort();parent?.addEventListener('abort',abort,{once:true});signal?.addEventListener('abort',abort,{once:true});if(parent?.aborted||signal?.aborted)child.abort();
    // Match the existing review controller: reads have a bounded wait, while a
    // pending exact-request write is not turned into an automatic timeout/retry.
    let expired=false;const timeout=body===undefined?setTimeout(()=>{expired=true;child.abort();},8000):null;
    try {
      const response=await fetcher(url,{signal:child.signal,headers:{'X-AWIW-Request':'1',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
      const value=await response.json();
      if(!response.ok)throw Object.assign(new Error(value?.error?.message||tr('error')),{status:response.status,code:value?.error?.code});
      return value?.project||value;
    }catch(error){if(expired)throw new Error(tr('timeout'));throw error;}
    finally{clearTimeout(timeout);parent?.removeEventListener('abort',abort);signal?.removeEventListener('abort',abort);}
  }
  function showError(error){if(!host||error?.name==='AbortError')return;state.error=error?.message||tr('error');paint();}
  function restoreWorkspace(){
    savedWorkspace={};
    try{const raw=host.ownerDocument.defaultView.localStorage.getItem(workspaceKey);savedWorkspace=JSON.parse(raw||'{}')||{};}catch{/* Browser storage is optional. */}
    state.openIds=[...new Set((Array.isArray(savedWorkspace.openIds)?savedWorkspace.openIds:[]).filter(validId))].slice(0,300);
    wanted=validId(savedWorkspace.activeId)?savedWorkspace.activeId:'';
  }
  function persistWorkspace(){
    wanted=state.project?.id||'';
    try{host?.ownerDocument.defaultView.localStorage.setItem(workspaceKey,JSON.stringify({...savedWorkspace,openIds:state.openIds,activeId:wanted}));}catch{/* The saved server project remains intact. */}
  }
  function rememberPendingCreate(){try{const storage=host?.ownerDocument.defaultView.sessionStorage||pendingCreateStorage;if(storage)pendingCreateStorage=storage;if(pendingCreate)storage?.setItem(pendingCreateKey,JSON.stringify(pendingCreate));else storage?.removeItem(pendingCreateKey);}catch{/* An uncertain request remains available in this mounted workspace. */}}
  function restorePendingCreate(){
    if(pendingCreate)return;
    try{const value=JSON.parse(host.ownerDocument.defaultView.sessionStorage.getItem(pendingCreateKey)||'null');if(value&&/^[0-9a-f-]{36}$/i.test(value.requestId)&&value.genre==='film'&&value.inputMode==='blank'&&typeof value.originalRequest==='string'&&value.originalRequest.length<=8000&&typeof value.name==='string'&&value.name.length<=180&&['English','Korean'].includes(value.language)&&value.spokenLanguage===value.language){pendingCreate={requestId:value.requestId,genre:'film',inputMode:'blank',name:value.name,originalRequest:value.originalRequest,language:value.language,spokenLanguage:value.language};createUncertain=true;}}catch{/* Keep malformed browser recovery data untouched. */}
  }
  function blankWork(){return draft||(draft={id:'film-draft-'+host.ownerDocument.defaultView.crypto.randomUUID(),name:tr('newWork'),revision:0,draft:true});}
  function paintCreate(){
    const dialog=host?.querySelector('[data-ff-new-dialog]');if(!dialog)return;
    for(const field of dialog.querySelectorAll('input,textarea'))field.disabled=createBusy||createUncertain;
    const submit=dialog.querySelector('[data-ff-create]');submit.disabled=createBusy;submit.textContent=tr(createBusy?'creating':createUncertain?'retryCreate':'createDraft');
    dialog.querySelector('[data-ff-new-cancel]').disabled=createBusy;
    const notice=dialog.querySelector('[data-ff-create-notice]');notice.hidden=!createUncertain;notice.textContent=tr('createUncertain');
    dialog.setAttribute('aria-busy',String(createBusy));
  }
  function openNew(){
    if(createBusy||state.loading||feedbackBusy||trashBusy)return;
    restorePendingCreate();const dialog=host.querySelector('[data-ff-new-dialog]');
    dialog.querySelector('[name=name]').value=pendingCreate?.name||blankWork().name;dialog.querySelector('[name=originalRequest]').value=pendingCreate?.originalRequest||'';
    dialog.querySelector('[data-ff-create-error]').hidden=true;paintCreate();dialog.showModal();if(!createUncertain)dialog.querySelector('[name=name]').focus();
  }
  async function ensureDraftWork({workId,name,originalRequest=''}={}){
    if(!host||createBusy||state.project||blankWork().id!==workId)throw new Error(tr('error'));
    const own=epoch;restorePendingCreate();
    if(!pendingCreate){const language=getLocale().startsWith('ko')?'Korean':'English';pendingCreate={requestId:host.ownerDocument.defaultView.crypto.randomUUID(),genre:'film',inputMode:'blank',name:name||blankWork().name,originalRequest,language,spokenLanguage:language};rememberPendingCreate();}
    createBusy=true;paintCreate();paintWorkbar();
    try{const project=await api('/api/director/mcp/projects',pendingCreate,{finishPending:true});if(!validId(project?.id)||project.deletedAt||!isExternalDirectorWork(project))throw new Error(tr('error'));
      pendingCreate=null;createUncertain=false;rememberPendingCreate();
      if(host&&own===epoch&&!state.project&&draft?.id===workId){readSerial++;projectReader?.abort();state.loading=false;requestedLink=null;draft=null;accept(project,{repaint:false});}
      return project;
    }catch(error){createUncertain=!error.status||error.status>=500;if(!createUncertain){pendingCreate=null;rememberPendingCreate();}throw error;}
    finally{createBusy=false;if(host){paintCreate();paintWorkbar();}}
  }
  async function createWork(){
    if(createBusy||!host)return;const dialog=host.querySelector('[data-ff-new-dialog]');if(!dialog.open||!dialog.querySelector('form').reportValidity())return;
    const own=epoch,workId=blankWork().id;dialog.querySelector('[data-ff-create-error]').hidden=true;
    try{const project=await ensureDraftWork({workId,name:dialog.querySelector('[name=name]').value.trim(),originalRequest:dialog.querySelector('[name=originalRequest]').value.trim()});if(host&&own===epoch&&state.project?.id===project.id){paint();dialog.close();}}
    catch(error){if(host&&own===epoch){const message=dialog.querySelector('[data-ff-create-error]');message.textContent=error?.message||tr('error');message.hidden=false;paintCreate();}}
  }
  function patchRegion(element,markup){
    if(element.dataset.markup===markup)return;
    for(const detail of element.querySelectorAll('details[data-cd-detail]'))detailState.set(detail.dataset.cdDetail,detail.open);
    element.innerHTML=markup;element.dataset.markup=markup;
    for(const detail of element.querySelectorAll('details[data-cd-detail]'))if(detailState.has(detail.dataset.cdDetail))detail.open=detailState.get(detail.dataset.cdDetail);
  }
  function stopLegacyPlayer(){const player=host?.querySelector('[data-ff-legacy-player] video');if(player){player.pause();player.removeAttribute('src');player.load();}legacyPlayerKey='';}
  function workbar(){
    const disabled=state.loading||feedbackBusy||trashBusy||createBusy;
    const tabs=state.openIds.map(id=>state.projects.find(item=>item.id===id&&!item.deletedAt)).filter(Boolean).map(item=>({id:item.id,title:item.name}));
    if(!state.project)tabs.push({id:blankWork().id,title:blankWork().name});
    const tools=renderComposerIconButton({icon:'refresh-cw',label:tr('refresh'),className:'composer-control-bare',disabled,attributes:'data-ff-action="refresh"'})
      +(state.project?renderComposerIconButton({icon:'trash-2',label:tr('trashWork',{title:state.project.name}),className:'composer-control-bare',disabled:disabled||working(state.project)||trashBlockedIds.has(state.project.id),attributes:`data-ff-action="trash" data-ff-project="${esc(state.project.id)}"`}):renderComposerIconButton({icon:'save',label:workText('save'),className:'composer-control-bare',disabled,attributes:'data-ff-action="save-draft" aria-haspopup="dialog"'}));
    const documents=renderComposerWorkbar({kind:'director',tabs,activeId:state.project?.id||blankWork().id,showNew:true,newAttributes:'data-ff-action="new"',disabled,titleLabel:workText('works'),openAttributes:'data-ff-action="open-list" aria-haspopup="dialog"',tabAttributes:id=>`data-ff-action="open" data-ff-project="${esc(id)}"`,closeAttributes:id=>`data-ff-action="close" data-ff-project="${esc(id)}"`,toolsHtml:tools});
    const project=state.project,phases=filmProgress(canvasPayload?.graph?.nodes||[]),status=project?.externalFilm?.completed&&project.externalFilm?.currentOutput?.valid===true?tr('productionComplete'):working(project)?tr('productionRunning'):project?tr('savedWork'):tr('unsavedWork'),menuOpen=host?.querySelector('[data-ff-work-menu]')?.open;
    return `<header class="composer-workbench-toolbar composer-workbar ff-workbar" data-composer-workbar="director"><details class="ff-work-menu" data-ff-work-menu${menuOpen?' open':''}><summary>${esc(project?.name||blankWork().name)}<img class="icon" src="/public/icons/chevron-down.svg" alt=""></summary><div class="ff-document-menu">${documents}<button type="button" class="button" data-ff-action="open-list">${esc(workText('open'))}</button></div></details><span class="ff-work-status${working(project)?' is-running':''}">${esc(status)}${phases.shots?' · '+esc(tr('sceneCount',{count:phases.shots})):''}</span><nav class="ff-header-actions">${!project?renderComposerIconButton({icon:'save',label:workText('save'),className:'composer-control-bare',disabled,attributes:'data-ff-action="save-draft"'}):''}<button type="button" class="button" data-ff-action="film-view" data-ff-view="${filmView==='results'?'map':'results'}">${esc(t('directorFilmChat.'+(filmView==='results'?'mapTitle':'savedView')))}</button>${project?`<a class="button" href="#assets/production?work=${encodeURIComponent(project.id)}">${esc(tr('productionMaterials'))}</a>`:''}<button type="button" class="button" data-ff-action="show-trash"${disabled?' disabled':''}>${esc(tr('trash'))}</button><button type="button" class="button ff-new-work" data-ff-action="new"${disabled?' disabled':''}>${esc(tr('newWork'))}</button></nav></header>`;
  }
  function paintWorkbar(){if(host)paintComposerWorkbar(host.querySelector('[data-cd-workbar]'),workbar());}
  function paintProgress(){
    if(!host)return;const project=state.project,hasCurrent=Boolean(canvasPayload&&project&&canvasPayload.projectId===project.id),nodes=hasCurrent?canvasPayload.graph.nodes:[],progress=filmProgress(nodes),panel=host.querySelector('[data-ff-phases]');
    const markup=progress.phases.map(phase=>`<div class="ff-phase" data-phase="${phase.key}" data-tone="${phase.tone}"><div><strong>${esc(tr('phase_'+phase.key))}</strong><span>${phase.label!==undefined?esc(phase.label):phase.total?esc(phase.done+'/'+phase.total):'—'}</span></div><progress max="${Math.max(1,phase.total)}" value="${phase.done}" aria-label="${esc(tr('phase_'+phase.key))}"></progress></div>`).join('');
    if(panel.dataset.markup!==markup){panel.innerHTML=markup;panel.dataset.markup=markup;}panel.title=tr(canvasPayload?.graph?.truncated?'loadedProgressTruncated':'loadedProgress');
    const preview=host.querySelector('[data-ff-stitched]'),shots=nodes.filter(item=>item.kind==='shot'),takes=nodes.filter(item=>item.kind==='take'),segments=shots.map(shot=>{const related=takes.filter(take=>(take.shotId||take.provenance?.shotId)===(shot.shotId||shot.provenance?.shotId)),ready=related.some(take=>filmSavedNode(take));return `<span class="ff-preview-segment${ready?' is-ready':''}" title="${esc(shot.title||shot.shotId||'')}"></span>`;}).join('');
    const strip=preview.querySelector('[data-ff-preview-strip]');if(strip.innerHTML!==segments)strip.innerHTML=segments;
    preview.querySelector('[data-ff-preview-count]').textContent=shots.length?tr('clipCoverage',{ready:shots.filter(shot=>takes.some(take=>(take.shotId||take.provenance?.shotId)===(shot.shotId||shot.provenance?.shotId)&&filmSavedNode(take))).length,total:shots.length}):tr('noStitchedPreview');
    preview.querySelector('[data-ff-action=play-preview]').disabled=!filmPreviewReady(project,requestedLink);host.querySelector('[data-ff-phases]').hidden=filmView!=='map';preview.hidden=filmView!=='map';host.querySelector('[data-ff-legend]').hidden=filmView!=='map';
  }
  function paintList(){
    const dialog=host?.querySelector('[data-ff-picker]');if(!dialog?.open)return;
    const query=dialog.querySelector('[data-ff-search]').value.toLocaleLowerCase(getLocale());
    const trashed=state.listView==='trash',disabled=state.loading||feedbackBusy||trashBusy;
    const error=dialog.querySelector('[data-ff-trash-error]');if(error){error.hidden=!state.error;error.textContent=state.error;}
    for(const control of dialog.querySelectorAll('[data-ff-list-view]')){control.setAttribute('aria-pressed',String(control.dataset.ffListView===state.listView));control.disabled=disabled;}
    for(const control of dialog.querySelectorAll('[data-ff-action=refresh]'))control.disabled=disabled;
    dialog.classList.toggle('ff-trash-view',trashed);
    const items=state.projects.filter(item=>Boolean(item.deletedAt)===trashed&&(!query||String(item.name||'').toLocaleLowerCase(getLocale()).includes(query)));
    const markup=items.map(item=>renderSavedWorkRow({id:item.id,title:item.name,saveKind:item.saveKind,date:(trashed?item.deletedAt:item.savedAt||item.updatedAt)?new Date(trashed?item.deletedAt:item.savedAt||item.updatedAt).toLocaleString(getLocale()):'',detail:trashed?tr('inTrash'):isExternalDirectorWork(item)?filmText('externalAuthoring'):tr('legacy'),
      disabled:disabled||working(item)||trashBlockedIds.has(item.id),openDisabled:disabled||trashed,openAttributes:`data-ff-action="open" data-ff-project="${esc(item.id)}"`,
      deleteAttributes:trashed?'':`data-ff-action="trash" data-ff-project="${esc(item.id)}"`,
      actionsHtml:trashed?`<button type="button" class="button ff-restore-work" data-ff-action="restore" data-ff-project="${esc(item.id)}"${disabled||trashBlockedIds.has(item.id)?' disabled':''}>${esc(tr('restore'))}</button><button type="button" class="button ff-permanent-work" data-ff-action="permanent-delete" data-ff-project="${esc(item.id)}"${disabled||trashBlockedIds.has(item.id)?' disabled':''}>${esc(tr('permanentDelete'))}</button>`:''})).join('')||`<p class="cd-muted">${esc(query?workText('noMatches'):tr(trashed?'noTrash':'noWorks'))}</p>`;
    const list=dialog.querySelector('[data-ff-list]');if(list.dataset.markup!==markup){const top=list.scrollTop;list.innerHTML=markup;list.dataset.markup=markup;list.scrollTop=top;}
  }
  function paintLegacy(){
    review.deactivate();const panel=host.querySelector('[data-ff-legacy]'),project=state.project,media=legacyFilmMedia(project);
    if(!media.some(item=>item.key===state.mediaKey))state.mediaKey=media[0]?.key||'';
    const current=media.find(item=>item.key===state.mediaKey),notes=Array.isArray(project.comments)?project.comments:[];
    const source=project.story||project.plan||{};
    patchRegion(panel.querySelector('[data-ff-legacy-info]'),`<header class="cd-storybar"><div><h2>${esc(project.name)}</h2><p class="cd-muted">${esc(tr('revision',{revision:project.revision}))}</p></div><span class="cd-state">${esc(tr('legacy'))}</span></header><p class="cd-message">${esc(tr('legacyHelp'))}</p><div class="ff-legacy-status"><strong>${esc(tr('status'))}</strong><span>${esc(project.execution?.status||project.production?.status||project.ai?.status||filmText('pending'))}</span><span>${esc(tr('planCount',{count:project.plan?.shots?.length||0}))}</span></div>`);
    const options=media.map(item=>`<option value="${esc(item.key)}"${item.key===state.mediaKey?' selected':''}>${esc(item.label)}${Number.isFinite(item.duration)?' · '+esc(tr('seconds',{seconds:item.duration})):''}</option>`).join('');
    const select=panel.querySelector('[data-ff-media]');if(select.innerHTML!==options)select.innerHTML=options;select.value=state.mediaKey;select.disabled=!media.length;
    panel.querySelector('[data-ff-legacy-empty]').hidden=Boolean(current);
    const key=`${project.id}|${current?.key||''}|${current?.url||''}`;
    if(legacyPlayerKey!==key){stopLegacyPlayer();legacyPlayerKey=key;const playerHost=panel.querySelector('[data-ff-legacy-player]');playerHost.replaceChildren();if(current){const player=host.ownerDocument.createElement('video');player.controls=true;player.preload='metadata';player.src=current.url;player.setAttribute('aria-label',tr('playback'));playerHost.append(player);}}
    panel.querySelector('[data-ff-legacy-player]').hidden=!current;
    const asset=panel.querySelector('[data-ff-legacy-asset]');asset.hidden=!validId(current?.assetId);asset.href=asset.hidden?'#director/film':'#assets/videos?asset='+encodeURIComponent(current.assetId);
    let edit=panel.querySelector('[data-ff-legacy-edit]');const editRoute=videoEditorAssetRoute(current?.assetId);
    if(!edit){edit=host.ownerDocument.createElement('a');edit.className='button';edit.dataset.ffLegacyEdit='';edit.textContent=t('videoEditEntry.open');asset.after(edit);}
    edit.hidden=!editRoute;edit.href=editRoute||'#director/film';
    patchRegion(panel.querySelector('[data-ff-legacy-records]'),`<details data-cd-detail="legacy-story"><summary>${esc(tr('story'))}</summary><h3>${esc(source.title||project.name)}</h3><p>${esc(source.synopsis||project.idea||'')}</p>${source.script||project.script?`<p class="ff-preserve-lines">${esc(source.script||project.script)}</p>`:''}${project.plan?.shots?.length?`<ol>${project.plan.shots.map(shot=>`<li><strong>${esc(shot.title||shot.id)}</strong><p>${esc(shot.description||shot.action||'')}</p></li>`).join('')}</ol>`:''}</details><details data-cd-detail="legacy-notes"><summary>${esc(tr('notes'))} · ${notes.length}</summary>${notes.length?`<ul>${notes.map(note=>`<li>${esc(note.text||note.comment||'')}${note.applied?` <span class="cd-muted">${esc(filmText('applied'))}</span>`:''}</li>`).join('')}</ul>`:`<p>${esc(tr('noNotes'))}</p>`}</details>`);
  }
  function paintFilmLayout(){
    if(!host)return;const external=!state.project||isExternalDirectorWork(state.project),body=host.querySelector('[data-ff-body]');
    body.classList.toggle('ff-no-chat',!external);body.dataset.chatCollapsed=String(chatCollapsed);body.dataset.filmView=external?filmView:'results';
    host.querySelector('[data-ff-chat-shell]').hidden=!external;host.querySelector('[data-ff-view-tabs]').hidden=!external;
    host.querySelector('[data-ff-map]').hidden=!external||filmView!=='map';host.querySelector('[data-ff-saved]').hidden=external&&filmView==='map';host.querySelector('[data-ff-material-details]').hidden=!external||filmView!=='map';
    const toggle=host.querySelector('[data-ff-action=toggle-chat]'),toggleLabel=t('directorFilmChat.'+(chatCollapsed?'showChat':'hideChat'));toggle.innerHTML=`<img class="icon" src="/public/icons/chevron-${chatCollapsed?'right':'left'}.svg" alt=""><span class="ff-chat-toggle-label" aria-hidden="true">${esc(t('directorFilmChat.title'))}</span>`;toggle.classList.toggle('composer-region-rail',chatCollapsed);toggle.classList.toggle('panel-header-toggle',!chatCollapsed);toggle.setAttribute('aria-label',toggleLabel);toggle.title=toggleLabel;toggle.setAttribute('aria-expanded',String(!chatCollapsed));
    host.querySelector('[data-ff-chat-divider]').hidden=!external||chatCollapsed;chatSizer?.refresh();inspector.restore();
    for(const control of host.querySelectorAll('[data-ff-view]'))control.setAttribute('aria-pressed',String(control.dataset.ffView===filmView));
  }
  function paint(){
    if(!host)return;
    const project=state.project,external=isExternalDirectorWork(project),display=project||blankWork(),entryLoading=state.loading&&!project&&Boolean(requestedLink);
    initialLoader.hidden=!entryLoading;host.querySelector('[data-ff-loading-host]').hidden=!entryLoading;
    const workspace=host.querySelector('.ff-workspace');workspace.setAttribute('aria-busy',String(state.loading));
    paintWorkbar();paintList();
    host.querySelector('[data-ff-body]').hidden=entryLoading;
    host.querySelector('[data-cd-workbar]').hidden=false;host.querySelector('.cd-studio-heading').hidden=false;
    if(layoutWorkId!==display.id){if(layoutWorkId)filmViews.set(layoutWorkId,filmView);layoutWorkId=display.id;filmView=requestedLink?.deliveryId&&requestedLink.projectId===project?.id?'results':filmViews.get(layoutWorkId)||(!project||external?'map':'results');}
    if(canvasPayload?.projectId!==project?.id)canvasPayload=null;chat.update(entryLoading?null:!project||external?display:null);canvas.update(external?project:null);paintFilmLayout();paintProgress();
    host.querySelector('[data-ff-empty]').hidden=true;
    host.querySelector('[data-cd-external-authoring]').hidden=!external||fullProjectId!==project?.id;host.querySelector('[data-ff-legacy]').hidden=!project||external;
    const error=host.querySelector('[data-ff-error]');error.hidden=!state.error;error.querySelector('span').textContent=state.error;
    host.querySelector('[data-ff-results-loading]').hidden=!state.loading||!external||filmView!=='results'||fullProjectId===project?.id;
    if(!project){review.deactivate();stopLegacyPlayer();return;}
    if(renderedProjectId!==project.id){detailState.clear();renderedProjectId=project.id;}
    if(external){stopLegacyPlayer();if(filmView!=='results'||fullProjectId!==project.id){review.deactivate();return;}const panel=host.querySelector('[data-cd-external-authoring]'),markup=renderExternalDirectorWork(project,{tr:filmText,escape:esc}),[overview,content='']=markup.split('<section data-cd-external-review></section>');patchRegion(panel.querySelector('[data-cd-external-overview]'),overview);patchRegion(panel.querySelector('[data-cd-external-content]'),content);review.update(project,panel.querySelector('[data-cd-external-review]'),{requestedProjectId:requestedLink?.projectId||'',requestedDeliveryId:requestedLink?.deliveryId||''});const controls=panel.querySelector('[data-cd-review-controls]');controls?.toggleAttribute('inert',trashBusy);controls?.setAttribute('aria-busy',String(trashBusy));}
    else paintLegacy();
  }
  function accept(project,{summary:summaryOnly=false,repaint=true}={}){
    if(!validId(project?.id))throw new Error(tr('error'));state.project=project;if(!summaryOnly){lastFullRead=Date.now();fullProjectId=project.id;}else fullProjectId='';state.error='';
    trashBlockedIds.delete(project.id);
    if(!state.openIds.includes(project.id))state.openIds.push(project.id);
    const index=state.projects.findIndex(item=>item.id===project.id),summary={id:project.id,revision:project.revision,name:project.name,savedAt:project.savedAt,updatedAt:project.updatedAt,saveKind:project.saveKind,deletedAt:project.deletedAt,authoring:project.authoring?{mode:project.authoring.mode}:undefined};
    if(index<0)state.projects.unshift(summary);else state.projects[index]={...state.projects[index],...summary};persistWorkspace();if(repaint)paint();
  }
  function startProjectRead(){projectReader?.abort();projectReader=new host.ownerDocument.defaultView.AbortController();return projectReader.signal;}
  // A list summary is enough to mount the owned chat and canvas. Keep the full
  // saved-result projection off their critical path, and never use it for edits.
  function showProjectShell(id){const summary=state.projects.find(item=>item.id===id&&!item.deletedAt);if(state.project?.id!==id&&isExternalDirectorWork(summary))accept(summary,{summary:true});}
  async function openProject(id,{fromLink=false,earlyShell=true}={}){
    if(id===draft?.id&&!state.project)return true;
    if(!validId(id)||feedbackBusy||trashBusy||state.projects.find(item=>item.id===id)?.deletedAt)return false;
    const own=epoch,serial=++readSerial,signal=startProjectRead();let opened=false;state.loading=true;state.error='';if(!fromLink)requestedLink=null;if(earlyShell)showProjectShell(id);paint();
    try{const project=await api('/api/director/projects/'+encodeURIComponent(id),undefined,{signal});if(!host||own!==epoch||serial!==readSerial)return false;if(project.deletedAt)throw new Error(tr('missing'));accept(project);host.querySelector('[data-ff-picker]')?.close();const menu=host.querySelector('[data-ff-work-menu]');if(menu)menu.open=false;opened=true;return true;}
    catch(error){if(host&&own===epoch&&serial===readSerial)showError(error);return false;}
    finally{if(host&&own===epoch&&serial===readSerial){state.loading=false;paint();if(opened&&!fromLink)[...host.querySelectorAll('[role=tab][data-ff-project]')].find(tab=>tab.dataset.ffProject===id)?.focus({preventScroll:true});}}
  }
  async function refresh(){
    if(!host||feedbackBusy||trashBusy)return;
    const own=epoch,serial=++readSerial,signal=startProjectRead();state.loading=true;state.error='';paint();
    try{const result=await api(projectListUrl,undefined,{signal});if(!host||own!==epoch||serial!==readSerial)return;
      if(!Array.isArray(result.items))throw new Error(tr('error'));
      state.projects=result.items.filter(item=>validId(item.id));lastListRead=Date.now();
      for(const item of state.projects)if(item.id!==state.project?.id)trashBlockedIds.delete(item.id);
      const available=state.projects.filter(item=>!item.deletedAt),ids=new Set(available.map(item=>item.id));state.openIds=state.openIds.filter(id=>ids.has(id));
      const target=requestedLink?.projectId||state.project?.id||'';
      if(target){if(!ids.has(target)){if(state.project?.id===target){state.project=null;review.deactivate();stopLegacyPlayer();}throw new Error(tr('missing'));}showProjectShell(target);paint();const project=await api('/api/director/projects/'+encodeURIComponent(target),undefined,{signal});if(host&&own===epoch&&serial===readSerial)accept(project);}
      else state.project=null;
    }catch(error){if(host&&own===epoch&&serial===readSerial)showError(error);}
    finally{if(host&&own===epoch&&serial===readSerial){state.loading=false;paint();}}
  }
  async function reloadAfterFeedback(id){
    const own=epoch,serial=readSerial,project=await api('/api/director/projects/'+encodeURIComponent(id));
    if(host&&own===epoch&&serial===readSerial&&state.project?.id===id)accept(project);
    return project;
  }
  async function poll(){
    if(!host||pollBusy||state.loading||feedbackBusy||trashBusy||host.ownerDocument.visibilityState==='hidden')return;
    pollBusy=true;const own=epoch,serial=readSerial,id=state.project?.id;
    const current=()=>host&&own===epoch&&serial===readSerial&&!state.loading&&!feedbackBusy&&!trashBusy&&state.project?.id===id;
    try{
      if(Date.now()-lastListRead>=idleRefreshMs){const list=await api(projectListUrl);if(!current())return;if(Array.isArray(list.items)){state.projects=list.items.filter(item=>validId(item.id));for(const item of state.projects)if(item.id!==state.project?.id)trashBlockedIds.delete(item.id);}lastListRead=Date.now();if(id&&state.projects.find(item=>item.id===id)?.deletedAt){state.openIds=state.openIds.filter(value=>value!==id);state.project=null;requestedLink=null;readSerial++;persistWorkspace();paint();return;}if(id){paintWorkbar();paintList();}else paint();}
      if(!id)return;
      let needs=working(state.project)||Date.now()-lastFullRead>=idleRefreshMs;
      if(!needs){const latest=await api('/api/director/projects/'+encodeURIComponent(id)+'/state');if(!current())return;if(latest.id!==id||!Number.isInteger(latest.revision)||typeof latest.active!=='boolean')throw new Error(tr('error'));needs=latest.revision!==state.project.revision||latest.active;}
      if(needs){const project=await api('/api/director/projects/'+encodeURIComponent(id));if(current())accept(project);}
    }catch(error){if(current())showError(error);}
    finally{pollBusy=false;}
  }
  async function closeProject(id){
    if(id===draft?.id&&!state.project){showHome();return;}
    if(feedbackBusy||trashBusy||state.loading||!state.openIds.includes(id))return;
    const index=state.openIds.indexOf(id),remaining=state.openIds.filter(value=>value!==id);
    if(state.project?.id===id){const next=remaining[Math.min(index,remaining.length-1)];if(next){if(!await openProject(next,{earlyShell:false}))return;}else{readSerial++;state.project=null;requestedLink=null;}}
    state.openIds=state.openIds.filter(value=>value!==id);persistWorkspace();paint();
  }
  async function changeTrash(id,deleted){
    if(!host||trashBusy||feedbackBusy||state.loading||trashBlockedIds.has(id)||!validId(id))return;
    const selected=state.project?.id===id?state.project:state.projects.find(item=>item.id===id);
    if(!selected||Boolean(selected.deletedAt)===deleted||deleted&&working(selected))return;
    const own=epoch;trashBusy=true;readSerial++;state.error='';paint();
    try{
      const project=await mutateDirectorWorkTrash({request:(url,body)=>api(url,body,{finishPending:true}),id,revision:selected.revision,deleted});
      if(!host||own!==epoch)return;
      const index=state.projects.findIndex(item=>item.id===id);if(index<0)state.projects.unshift(project);else state.projects[index]={...state.projects[index],...project};
      if(deleted){state.openIds=state.openIds.filter(value=>value!==id);if(state.project?.id===id){state.project=null;if(requestedLink?.projectId===id)requestedLink=null;state.mediaKey='';review.deactivate();stopLegacyPlayer();}}
      else state.listView='active';
      persistWorkspace();paint();toast(tr(deleted?'trashed':'restored'));
    }catch(error){trashBlockedIds.add(id);if(host&&own===epoch){if(!error.status)error.message=tr('trashUnconfirmed');showError(error);}}
    finally{trashBusy=false;if(host){paint();if(own!==epoch)void refresh();else if(requestedLink&&requestedLink.projectId!==state.project?.id)void openProject(requestedLink.projectId,{fromLink:true});}}
  }
  async function permanentlyDeleteWork(id){
    if(!host||trashBusy||feedbackBusy||state.loading||trashBlockedIds.has(id)||!validId(id))return;
    const selected=state.projects.find(item=>item.id===id);if(!selected?.deletedAt||!Number.isSafeInteger(selected.revision))return;
    const own=epoch;trashBusy=true;readSerial++;state.error='';paint();let result;
    try{result=await permanentDeletion.open({id,revision:selected.revision,title:selected.name});}catch{result={kind:'incomplete'};}
    readSerial++;trashBusy=false;
    if(!host)return;
    if(own!==epoch){await refresh();return;}
    if(result.kind==='deleted'){
      state.projects=state.projects.filter(item=>item.id!==id);state.openIds=state.openIds.filter(value=>value!==id);trashBlockedIds.delete(id);
      if(state.project?.id===id){state.project=null;state.mediaKey='';review.deactivate();stopLegacyPlayer();}
      if(requestedLink?.projectId===id)requestedLink=null;
      persistWorkspace();paint();toast(tr('permanentlyDeleted'));
    }else if(result.kind!=='cancel')trashBlockedIds.add(id);
    await refresh();
    if(host&&own===epoch&&result.kind!=='deleted'&&result.kind!=='cancel'){state.error=tr('permanentUnconfirmed');paint();}
  }
  function showHome(){if(!host||feedbackBusy||trashBusy||createBusy)return false;readSerial++;projectReader?.abort();state.project=null;draft=null;requestedLink=null;state.loading=false;state.error='';state.mediaKey='';review.deactivate();stopLegacyPlayer();const menu=host.querySelector('[data-ff-work-menu]');if(menu)menu.open=false;paint();return true;}
  function onHashChange(){if(!host||!/^#director\/film(?:\?|$)/.test(host.ownerDocument.defaultView.location.hash))return;permanentDeletion.unmount();requestedLink=externalDirectorReviewRoute(host.ownerDocument.defaultView.location.hash);if(!requestedLink){paint();return;}if(requestedLink?.deliveryId)filmView='results';if(requestedLink&&requestedLink.projectId!==state.project?.id)void openProject(requestedLink.projectId,{fromLink:true});else paint();}
  function unmount(){
    chatSizer?.dispose();chatSizer=null;inspector.dispose();inspectedNode='';permanentDeletion.unmount();chat.unmount();canvas.unmount();
    epoch++;readSerial++;projectReader?.abort();projectReader=null;clearInterval(timer);events?.abort();requests?.abort();review.deactivate();stopLegacyPlayer();host=null;pollBusy=false;feedbackBusy=false;state.loading=false;renderedProjectId='';fullProjectId='';detailState.clear();
  }
  function mount(element,{restoreCurrent=false}={}){
    const resumeId=restoreCurrent&&validId(state.project?.id)?state.project.id:'',resumeLink=resumeId&&requestedLink?.projectId===resumeId?requestedLink:null;
    unmount();host=element;epoch++;const win=host.ownerDocument.defaultView;events=new win.AbortController();requests=new win.AbortController();state.project=null;if(!restoreCurrent)draft=null;state.projects=[];state.loading=true;state.error='';state.mediaKey='';state.listView='active';restoreWorkspace();requestedLink=externalDirectorReviewRoute(win.location.hash)||(restoreCurrent&&resumeId?(resumeLink||{projectId:resumeId,deliveryId:''}):null);
    host.innerHTML=`<section class="cd-workspace ff-workspace"><div class="cd-workbar" data-cd-workbar></div><header class="studio-heading cd-studio-heading"><div><h1>${esc(tr('title'))}</h1><span class="studio-kicker">${esc(filmText('filmLabel'))}</span></div><p>${esc(tr('subtitle'))}</p></header><div class="cd-message is-error ff-load-error" data-ff-error role="alert" hidden><span></span>${button('refresh',tr('retry'))}</div><div data-ff-loading-host></div><section class="ff-empty" data-ff-empty hidden></section><div class="ff-body" data-ff-body ${inspector.layoutAttributes()} hidden><section class="ff-chat-shell" data-ff-chat-shell><button type="button" class="button ff-chat-toggle" data-ff-action="toggle-chat" aria-controls="ff-director-chat" aria-expanded="true"></button><aside id="ff-director-chat" data-ff-chat hidden></aside><div class="ff-chat-divider panel-resize-gap" data-ff-chat-divider><div data-ff-chat-resize role="separator" aria-orientation="vertical" aria-controls="ff-director-chat" aria-label="${esc(t('directorFilmChat.resizeChat'))}" title="${esc(t('directorFilmChat.resizeChatHint'))}"></div></div></section><section class="ff-center"><section class="ff-phases" data-ff-phases></section><nav class="ff-view-tabs" data-ff-view-tabs><button type="button" class="button" data-ff-action="film-view" data-ff-view="map">${esc(t('directorFilmChat.mapTitle'))}</button><button type="button" class="button" data-ff-action="film-view" data-ff-view="results">${esc(t('directorFilmChat.savedView'))}</button></nav><div data-ff-map></div><section class="ff-stitched" data-ff-stitched><strong>${esc(tr('stitchedPreview'))}</strong><div class="ff-preview-strip" data-ff-preview-strip></div><span data-ff-preview-count></span><button type="button" class="button" data-ff-action="play-preview" disabled>${esc(tr('playPreview'))}</button></section><footer class="ff-map-legend" data-ff-legend><span data-tone="saved">${esc(tr('legendSaved'))}</span><span data-tone="running">${esc(tr('legendRunning'))}</span><span data-tone="warning">${esc(tr('legendAttention'))}</span><span data-tone="recorded">${esc(tr('legendRetained'))}</span><small>${esc(tr('legendLinked'))}</small></footer><div class="ff-saved-content" data-ff-saved><div data-ff-results-loading hidden></div><article class="cd-external-authoring" data-cd-external-authoring hidden><div data-cd-external-overview></div><section data-cd-external-review></section><div data-cd-external-content></div></article><article class="ff-legacy" data-ff-legacy hidden><div data-ff-legacy-info></div><section class="cd-summary ff-legacy-media"><label class="cd-field"><span>${esc(tr('media'))}</span><select data-ff-media></select></label><p class="cd-muted">${esc(tr('recorded'))}</p><div class="cd-external-review-player" data-ff-legacy-player></div><p data-ff-legacy-empty>${esc(tr('noMedia'))}</p><p class="cd-muted">${esc(tr('playbackHelp'))}</p><a class="button" data-ff-legacy-asset hidden>${esc(tr('openAsset'))}</a></section><section class="ff-records" data-ff-legacy-records></section></article></div></section><aside class="ff-material-details" data-ff-material-details>${inspector.render({id:"ff-selected-material",content:"<div data-ff-material-detail></div>"})}</aside></div><dialog class="composer-work-dialog composer-saved-work-dialog" data-ff-picker aria-label="${esc(tr('saved'))}"><header><h2>${esc(tr('saved'))}</h2><div class="ff-saved-work-tools">${button('refresh',tr('refresh'))}${button('dismiss',workText('cancel'))}</div></header><nav class="ff-saved-work-views" aria-label="${esc(tr('listView'))}"><button type="button" class="button" data-ff-action="list-view" data-ff-list-view="active" aria-pressed="true">${esc(tr('activeWorks'))}</button><button type="button" class="button" data-ff-action="list-view" data-ff-list-view="trash" aria-pressed="false">${esc(tr('trash'))}</button></nav><p class="cd-muted ff-trash-help">${esc(tr('trashHelp'))}</p><p class="cd-message is-error" data-ff-trash-error role="alert" hidden></p><label class="composer-saved-work-search"><span class="sr-only">${esc(workText('search'))}</span><input type="search" data-ff-search placeholder="${esc(workText('search'))}"></label><div class="composer-work-dialog-list" data-ff-list></div></dialog><dialog class="composer-work-dialog ff-new-dialog" data-ff-new-dialog aria-labelledby="ff-new-title"><form data-ff-new-form><header><h2 id="ff-new-title">${esc(tr('newWork'))}</h2></header><p class="cd-muted">${esc(tr('newHelp'))}</p><label class="cd-field"><span>${esc(tr('newName'))}</span><input name="name" maxlength="180" required autocomplete="off"></label><label class="cd-field"><span>${esc(tr('newRequest'))}</span><textarea name="originalRequest" maxlength="8000" rows="5"></textarea></label><p class="cd-message" data-ff-create-notice hidden></p><p class="cd-message is-error" data-ff-create-error role="alert" hidden></p><footer><button type="button" class="button" data-ff-new-cancel data-ff-action="dismiss-new">${esc(workText('cancel'))}</button><button type="submit" class="button primary" data-ff-create>${esc(tr('createDraft'))}</button></footer></form></dialog></section>`;
    initialLoader=createWorkspaceLoading({document:host.ownerDocument,label:tr('loading')});initialLoader.hidden=true;host.querySelector('[data-ff-loading-host]').append(initialLoader);const resultLoader=createWorkspaceLoading({document:host.ownerDocument,label:tr('loadingProject'),className:'ff-results-loading'});host.querySelector('[data-ff-results-loading]').append(resultLoader);
    chat.mount(host.querySelector('[data-ff-chat]'));canvas.mount(host.querySelector('[data-ff-map]'),{details:host.querySelector('[data-ff-material-detail]')});inspector.mount(host,{signal:events.signal});
    const chatBody=host.querySelector('[data-ff-body]'),chatShell=host.querySelector('[data-ff-chat-shell]');
    chatSizer=bindComposerSplitters(chatBody,{key:'awiw.director.chat-panel',breakpoint:761,splitters:[{selector:'[data-ff-chat-resize]',panel:chatShell,variable:'--ff-chat-size',min:260,max:()=>{const right=filmView==='map'&&logicalViewport(win).width>1100?logicalRect(host.querySelector('[data-ff-material-details]')).width:0;return Math.min(640,logicalRect(chatBody).width-right-(right?24:12)-320);},maxRatio:.6,preservePreferredWidth:true,isCollapsed:()=>chatCollapsed||Boolean(state.project&&!isExternalDirectorWork(state.project))}]});
    host.addEventListener('click',event=>{const control=event.target.closest('[data-ff-action]');if(!control||control.disabled)return;const action=control.dataset.ffAction,id=control.dataset.ffProject;if(action==='toggle-chat'){chatCollapsed=!chatCollapsed;paintFilmLayout();}else if(action==='film-view'){filmView=control.dataset.ffView==='results'?'results':'map';if(filmView==='map')for(const media of host.querySelectorAll('[data-ff-saved] video,[data-ff-saved] audio'))media.pause();else canvas.pauseMedia();paint();}else if(action==='show-trash'){state.listView='trash';host.querySelector('[data-ff-picker]').showModal();paintList();}else if(action==='play-preview'){if(filmPreviewReady(state.project,requestedLink)){filmView='results';paint();const player=host.querySelector('[data-cd-external-review] video');if(player)void Promise.resolve(player.play()).catch(()=>{});}}else if(action==='new')showHome();else if(action==='save-draft')openNew();else if(action==='dismiss-new')host.querySelector('[data-ff-new-dialog]').close();else if(action==='refresh'){void canvas.refresh();void refresh();}else if(action==='open')void openProject(id);else if(action==='close')void closeProject(id);else if(action==='trash')void changeTrash(id,true);else if(action==='restore')void changeTrash(id,false);else if(action==='permanent-delete')void permanentlyDeleteWork(id);else if(action==='list-view'){if(!state.loading&&!feedbackBusy&&!trashBusy){state.listView=control.dataset.ffListView==='trash'?'trash':'active';paintList();}}else if(action==='open-list'){host.querySelector('[data-ff-picker]').showModal();paintList();}else if(action==='dismiss')host.querySelector('[data-ff-picker]').close();else if(action==='connections')navigate('settings/ai-connections');},{signal:events.signal});
    host.addEventListener('click',event=>{if(trashBusy&&event.target.closest('[data-cd-review-action]')){event.preventDefault();event.stopImmediatePropagation();}},{capture:true,signal:events.signal});
    host.addEventListener('submit',event=>{if(event.target.matches('[data-ff-new-form]')){event.preventDefault();void createWork();}},{signal:events.signal});
    host.querySelector('[data-ff-new-dialog]').addEventListener('cancel',event=>{if(createBusy)event.preventDefault();},{signal:events.signal});
    host.addEventListener('input',event=>{if(event.target.matches('[data-ff-search]'))paintList();},{signal:events.signal});
    host.addEventListener('change',event=>{if(event.target.matches('[data-ff-media]')){state.mediaKey=event.target.value;paintLegacy();}},{signal:events.signal});
    host.addEventListener('keydown',event=>{const tab=event.target.closest('[role=tab][data-ff-project]');if(!tab||tab.disabled)return;const tabs=[...host.querySelectorAll('[role=tab][data-ff-project]')],index=tabs.indexOf(tab);let next=-1;if(event.key==='Home')next=0;else if(event.key==='End')next=tabs.length-1;else if(event.key==='ArrowRight')next=(index+1)%tabs.length;else if(event.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;else if(event.key==='Delete'){event.preventDefault();void closeProject(tab.dataset.ffProject);return;}if(next>=0){event.preventDefault();const target=tabs[next];target.focus();void openProject(target.dataset.ffProject);}},{signal:events.signal});
    win.addEventListener('hashchange',onHashChange,{signal:events.signal});host.ownerDocument.addEventListener('visibilitychange',()=>{if(host?.ownerDocument.visibilityState!=='hidden'){lastFullRead=0;void poll();}},{signal:events.signal});paint();void refresh();timer=setInterval(()=>void poll(),pollMs);
  }
  return {mount,unmount,showHome};
}
