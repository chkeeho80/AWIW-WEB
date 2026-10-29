import {t,getLocale} from './i18n.js';
import './locales/composer-director.js';
import './locales/director-film-workspace.js';
import {renderComposerWorkbar,paintComposerWorkbar,renderSavedWorkRow,workText} from './composer-workbar.js';
import {renderComposerIconButton} from './composer-controls.js';
import {isExternalDirectorWork,renderExternalDirectorWork,createExternalDirectorReview,externalDirectorReviewRoute} from './composer-director-authoring.js';

const escape = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tr = (key,values) => t('directorFilmWorkspace.'+key,values);
const filmText = (key,values) => t('composerDirector.'+key,values);
const validId = id => typeof id==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(id);
const active = value => ['queued','running','planning','revising','canceling','stopping','exporting','submitting'].includes(value);
const working = project => active(project?.ai?.status)||active(project?.production?.status)||active(project?.execution?.status)||active(project?.execution?.run?.status)||project?.execution?.exports?.some(item=>active(item.status));
const workspaceKey='awiw.director.workspace.v1';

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

export function createDirectorFilmWorkspace({icon=()=>'',escapeHtml=escape,toast=()=>{},navigate=()=>{},fetcher=(...args)=>fetch(...args),pollMs=2000,idleRefreshMs=30000}={}) {
  const esc=escapeHtml;
  let host,events,requests,timer,epoch=0,readSerial=0,pollBusy=false,feedbackBusy=false,workspaceKnown=false,wanted='',savedWorkspace={},requestedLink=null;
  let lastFullRead=0,lastListRead=0,renderedProjectId='',legacyPlayerKey='';
  const state={project:null,projects:[],openIds:[],loading:false,error:'',mediaKey:''};
  const detailState=new Map();
  const button=(action,label,disabled=false)=>`<button type="button" class="button" data-ff-action="${action}"${disabled?' disabled':''}>${esc(label)}</button>`;
  const review=createExternalDirectorReview({tr:filmText,escape:esc,request:api,reload:reloadAfterFeedback,onBusy:busy=>{feedbackBusy=busy;paintWorkbar();}});

  async function api(url,body) {
    const Controller=host?.ownerDocument.defaultView.AbortController||globalThis.AbortController,child=new Controller(),parent=requests?.signal;
    const abort=()=>child.abort();parent?.addEventListener('abort',abort,{once:true});
    // Match the existing review controller: reads have a bounded wait, while a
    // pending exact-request write is not turned into an automatic timeout/retry.
    let expired=false;const timeout=body===undefined?setTimeout(()=>{expired=true;child.abort();},8000):null;
    try {
      const response=await fetcher(url,{signal:child.signal,headers:{'X-AWIW-Request':'1',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
      const value=await response.json();
      if(!response.ok)throw Object.assign(new Error(value?.error?.message||tr('error')),{status:response.status,code:value?.error?.code});
      return value?.project||value;
    }catch(error){if(expired)throw new Error(tr('timeout'));throw error;}
    finally{clearTimeout(timeout);parent?.removeEventListener('abort',abort);}
  }
  function showError(error){if(!host||error?.name==='AbortError')return;state.error=error?.message||tr('error');paint();}
  function restoreWorkspace(){
    workspaceKnown=false;savedWorkspace={};
    try{const raw=host.ownerDocument.defaultView.localStorage.getItem(workspaceKey);workspaceKnown=raw!==null;savedWorkspace=JSON.parse(raw||'{}')||{};}catch{/* Browser storage is optional. */}
    state.openIds=[...new Set((Array.isArray(savedWorkspace.openIds)?savedWorkspace.openIds:[]).filter(validId))].slice(0,300);
    wanted=validId(savedWorkspace.activeId)?savedWorkspace.activeId:'';
  }
  function persistWorkspace(){
    wanted=state.project?.id||'';workspaceKnown=true;
    try{host?.ownerDocument.defaultView.localStorage.setItem(workspaceKey,JSON.stringify({...savedWorkspace,openIds:state.openIds,activeId:wanted}));}catch{/* The saved server project remains intact. */}
  }
  function patchRegion(element,markup){
    if(element.dataset.markup===markup)return;
    for(const detail of element.querySelectorAll('details[data-cd-detail]'))detailState.set(detail.dataset.cdDetail,detail.open);
    element.innerHTML=markup;element.dataset.markup=markup;
    for(const detail of element.querySelectorAll('details[data-cd-detail]'))if(detailState.has(detail.dataset.cdDetail))detail.open=detailState.get(detail.dataset.cdDetail);
  }
  function stopLegacyPlayer(){const player=host?.querySelector('[data-ff-legacy-player] video');if(player){player.pause();player.removeAttribute('src');player.load();}legacyPlayerKey='';}
  function workbar(){
    const disabled=state.loading||feedbackBusy;
    const tabs=state.openIds.map(id=>state.projects.find(item=>item.id===id&&!item.deletedAt)).filter(Boolean).map(item=>({id:item.id,title:item.name}));
    const tools=renderComposerIconButton({icon:'refresh-cw',label:tr('refresh'),className:'composer-control-bare',disabled,attributes:'data-ff-action="refresh"'});
    return renderComposerWorkbar({kind:'director',tabs,activeId:state.project?.id||'',showNew:false,disabled,titleLabel:workText('works'),openAttributes:'data-ff-action="open-list" aria-haspopup="dialog"',tabAttributes:id=>`data-ff-action="open" data-ff-project="${esc(id)}"`,closeAttributes:id=>`data-ff-action="close" data-ff-project="${esc(id)}"`,toolsHtml:tools});
  }
  function paintWorkbar(){if(host)paintComposerWorkbar(host.querySelector('[data-cd-workbar]'),workbar());}
  function paintList(){
    const dialog=host?.querySelector('[data-ff-picker]');if(!dialog?.open)return;
    const query=dialog.querySelector('[data-ff-search]').value.toLocaleLowerCase(getLocale());
    const items=state.projects.filter(item=>!item.deletedAt&&(!query||String(item.name||'').toLocaleLowerCase(getLocale()).includes(query)));
    const markup=items.map(item=>renderSavedWorkRow({id:item.id,title:item.name,saveKind:item.saveKind,date:item.savedAt||item.updatedAt?new Date(item.savedAt||item.updatedAt).toLocaleString(getLocale()):'',detail:isExternalDirectorWork(item)?filmText('externalAuthoring'):tr('legacy'),disabled:state.loading||feedbackBusy,openAttributes:`data-ff-action="open" data-ff-project="${esc(item.id)}"`})).join('')||`<p class="cd-muted">${esc(query?workText('noMatches'):tr('noWorks'))}</p>`;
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
    patchRegion(panel.querySelector('[data-ff-legacy-records]'),`<details data-cd-detail="legacy-story"><summary>${esc(tr('story'))}</summary><h3>${esc(source.title||project.name)}</h3><p>${esc(source.synopsis||project.idea||'')}</p>${source.script||project.script?`<p class="ff-preserve-lines">${esc(source.script||project.script)}</p>`:''}${project.plan?.shots?.length?`<ol>${project.plan.shots.map(shot=>`<li><strong>${esc(shot.title||shot.id)}</strong><p>${esc(shot.description||shot.action||'')}</p></li>`).join('')}</ol>`:''}</details><details data-cd-detail="legacy-notes"><summary>${esc(tr('notes'))} · ${notes.length}</summary>${notes.length?`<ul>${notes.map(note=>`<li>${esc(note.text||note.comment||'')}${note.applied?` <span class="cd-muted">${esc(filmText('applied'))}</span>`:''}</li>`).join('')}</ul>`:`<p>${esc(tr('noNotes'))}</p>`}</details>`);
  }
  function paint(){
    if(!host)return;paintWorkbar();paintList();
    const project=state.project,external=isExternalDirectorWork(project);
    host.querySelector('[data-ff-empty]').hidden=Boolean(project);host.querySelector('[data-cd-external-authoring]').hidden=!external;host.querySelector('[data-ff-legacy]').hidden=!project||external;
    const error=host.querySelector('[data-ff-error]');error.hidden=!state.error;error.querySelector('span').textContent=state.error;
    const loading=host.querySelector('[data-ff-loading]');loading.hidden=!state.loading;loading.textContent=tr(project?'loadingProject':'loading');
    if(!project){review.deactivate();stopLegacyPlayer();return;}
    if(renderedProjectId!==project.id){detailState.clear();renderedProjectId=project.id;}
    if(external){stopLegacyPlayer();const panel=host.querySelector('[data-cd-external-authoring]'),markup=renderExternalDirectorWork(project,{tr:filmText,escape:esc}),[overview,content='']=markup.split('<section data-cd-external-review></section>');patchRegion(panel.querySelector('[data-cd-external-overview]'),overview);patchRegion(panel.querySelector('[data-cd-external-content]'),content);review.update(project,panel.querySelector('[data-cd-external-review]'),{requestedProjectId:requestedLink?.projectId||'',requestedDeliveryId:requestedLink?.deliveryId||''});}
    else paintLegacy();
  }
  function accept(project){
    if(!validId(project?.id))throw new Error(tr('error'));state.project=project;lastFullRead=Date.now();state.error='';
    if(!state.openIds.includes(project.id))state.openIds.push(project.id);
    const index=state.projects.findIndex(item=>item.id===project.id),summary={id:project.id,revision:project.revision,name:project.name,savedAt:project.savedAt,updatedAt:project.updatedAt,saveKind:project.saveKind,authoring:project.authoring?{mode:project.authoring.mode}:undefined};
    if(index<0)state.projects.unshift(summary);else state.projects[index]={...state.projects[index],...summary};persistWorkspace();paint();
  }
  async function openProject(id,{fromLink=false}={}){
    if(!validId(id)||feedbackBusy)return false;
    const own=epoch,serial=++readSerial;let opened=false;state.loading=true;state.error='';if(!fromLink)requestedLink=null;paint();
    try{const project=await api('/api/director/projects/'+encodeURIComponent(id));if(!host||own!==epoch||serial!==readSerial)return false;if(project.deletedAt)throw new Error(tr('missing'));accept(project);host.querySelector('[data-ff-picker]')?.close();opened=true;return true;}
    catch(error){if(host&&own===epoch&&serial===readSerial)showError(error);return false;}
    finally{if(host&&own===epoch&&serial===readSerial){state.loading=false;paint();if(opened&&!fromLink)[...host.querySelectorAll('[role=tab][data-ff-project]')].find(tab=>tab.dataset.ffProject===id)?.focus({preventScroll:true});}}
  }
  async function refresh(){
    if(!host||feedbackBusy)return;
    const own=epoch,serial=++readSerial;state.loading=true;state.error='';paint();
    try{const result=await api('/api/director/projects');if(!host||own!==epoch||serial!==readSerial)return;
      if(!Array.isArray(result.items))throw new Error(tr('error'));
      state.projects=result.items.filter(item=>validId(item.id)&&!item.deletedAt);lastListRead=Date.now();
      const ids=new Set(state.projects.map(item=>item.id));state.openIds=state.openIds.filter(id=>ids.has(id));
      const target=requestedLink?.projectId||state.project?.id||(state.openIds.includes(wanted)?wanted:state.openIds[0])||(!workspaceKnown?state.projects[0]?.id:'');
      if(target){if(!ids.has(target)){if(state.project?.id===target){state.project=null;review.deactivate();stopLegacyPlayer();}throw new Error(tr('missing'));}const project=await api('/api/director/projects/'+encodeURIComponent(target));if(host&&own===epoch&&serial===readSerial)accept(project);}
      else{state.project=null;persistWorkspace();}
    }catch(error){if(host&&own===epoch&&serial===readSerial)showError(error);}
    finally{if(host&&own===epoch&&serial===readSerial){state.loading=false;paint();}}
  }
  async function reloadAfterFeedback(id){
    const own=epoch,serial=readSerial,project=await api('/api/director/projects/'+encodeURIComponent(id));
    if(host&&own===epoch&&serial===readSerial&&state.project?.id===id)accept(project);
    return project;
  }
  async function poll(){
    if(!host||pollBusy||state.loading||feedbackBusy||host.ownerDocument.visibilityState==='hidden')return;
    pollBusy=true;const own=epoch,serial=readSerial,id=state.project?.id;
    const current=()=>host&&own===epoch&&serial===readSerial&&!state.loading&&!feedbackBusy&&state.project?.id===id;
    try{
      if(Date.now()-lastListRead>=idleRefreshMs){const list=await api('/api/director/projects');if(!current())return;if(Array.isArray(list.items))state.projects=list.items.filter(item=>validId(item.id)&&!item.deletedAt);lastListRead=Date.now();paintWorkbar();paintList();}
      if(!id)return;
      let needs=working(state.project)||Date.now()-lastFullRead>=idleRefreshMs;
      if(!needs){const latest=await api('/api/director/projects/'+encodeURIComponent(id)+'/state');if(!current())return;if(latest.id!==id||!Number.isInteger(latest.revision)||typeof latest.active!=='boolean')throw new Error(tr('error'));needs=latest.revision!==state.project.revision||latest.active;}
      if(needs){const project=await api('/api/director/projects/'+encodeURIComponent(id));if(current())accept(project);}
    }catch(error){if(current())showError(error);}
    finally{pollBusy=false;}
  }
  async function closeProject(id){
    if(feedbackBusy||state.loading||!state.openIds.includes(id))return;
    const index=state.openIds.indexOf(id),remaining=state.openIds.filter(value=>value!==id);
    if(state.project?.id===id){const next=remaining[Math.min(index,remaining.length-1)];if(next){if(!await openProject(next))return;}else{readSerial++;state.project=null;requestedLink=null;}}
    state.openIds=state.openIds.filter(value=>value!==id);persistWorkspace();paint();
  }
  function onHashChange(){if(!host)return;requestedLink=externalDirectorReviewRoute(host.ownerDocument.defaultView.location.hash);if(requestedLink&&requestedLink.projectId!==state.project?.id)void openProject(requestedLink.projectId,{fromLink:true});else paint();}
  function unmount(){
    epoch++;readSerial++;clearInterval(timer);events?.abort();requests?.abort();review.deactivate();stopLegacyPlayer();host=null;pollBusy=false;feedbackBusy=false;state.loading=false;renderedProjectId='';detailState.clear();
  }
  function mount(element){
    unmount();host=element;epoch++;const win=host.ownerDocument.defaultView;events=new win.AbortController();requests=new win.AbortController();state.project=null;state.projects=[];state.error='';state.mediaKey='';restoreWorkspace();requestedLink=externalDirectorReviewRoute(win.location.hash);
    host.innerHTML=`<section class="cd-workspace ff-workspace"><div class="cd-workbar" data-cd-workbar></div><header class="studio-heading cd-studio-heading"><div><h1>${esc(tr('title'))}</h1><span class="studio-kicker">${esc(filmText('filmLabel'))}</span></div><p>${esc(tr('subtitle'))}</p></header><div class="cd-message is-error ff-load-error" data-ff-error role="alert" hidden><span></span>${button('refresh',tr('retry'))}</div><p class="cd-muted" data-ff-loading role="status" hidden></p><section class="ff-empty" data-ff-empty><div class="ff-empty-content"><h2>${esc(tr('empty'))}</h2><p>${esc(tr('emptyHelp'))}</p><p class="cd-muted">${esc(tr('connectionHelp'))}</p><div class="cd-actions">${button('open-list',tr('open'))}${button('connections',tr('connection'))}</div></div></section><article class="cd-external-authoring" data-cd-external-authoring hidden><div data-cd-external-overview></div><section data-cd-external-review></section><div data-cd-external-content></div></article><article class="ff-legacy" data-ff-legacy hidden><div data-ff-legacy-info></div><section class="cd-summary ff-legacy-media"><label class="cd-field"><span>${esc(tr('media'))}</span><select data-ff-media></select></label><p class="cd-muted">${esc(tr('recorded'))}</p><div class="cd-external-review-player" data-ff-legacy-player></div><p data-ff-legacy-empty>${esc(tr('noMedia'))}</p><p class="cd-muted">${esc(tr('playbackHelp'))}</p><a class="button" data-ff-legacy-asset hidden>${esc(tr('openAsset'))}</a></section><section class="ff-records" data-ff-legacy-records></section></article><dialog class="composer-work-dialog composer-saved-work-dialog" data-ff-picker aria-label="${esc(tr('saved'))}"><header><h2>${esc(tr('saved'))}</h2>${button('dismiss',workText('cancel'))}</header><label class="composer-saved-work-search"><span class="sr-only">${esc(workText('search'))}</span><input type="search" data-ff-search placeholder="${esc(workText('search'))}"></label><div class="composer-work-dialog-list" data-ff-list></div></dialog></section>`;
    host.addEventListener('click',event=>{const control=event.target.closest('[data-ff-action]');if(!control||control.disabled)return;const action=control.dataset.ffAction,id=control.dataset.ffProject;if(action==='refresh')void refresh();else if(action==='open')void openProject(id);else if(action==='close')void closeProject(id);else if(action==='open-list'){host.querySelector('[data-ff-picker]').showModal();paintList();}else if(action==='dismiss')host.querySelector('[data-ff-picker]').close();else if(action==='connections')navigate('settings/ai-connections');},{signal:events.signal});
    host.addEventListener('input',event=>{if(event.target.matches('[data-ff-search]'))paintList();},{signal:events.signal});
    host.addEventListener('change',event=>{if(event.target.matches('[data-ff-media]')){state.mediaKey=event.target.value;paintLegacy();}},{signal:events.signal});
    host.addEventListener('keydown',event=>{const tab=event.target.closest('[role=tab][data-ff-project]');if(!tab||tab.disabled)return;const tabs=[...host.querySelectorAll('[role=tab][data-ff-project]')],index=tabs.indexOf(tab);let next=-1;if(event.key==='Home')next=0;else if(event.key==='End')next=tabs.length-1;else if(event.key==='ArrowRight')next=(index+1)%tabs.length;else if(event.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;else if(event.key==='Delete'){event.preventDefault();void closeProject(tab.dataset.ffProject);return;}if(next>=0){event.preventDefault();const target=tabs[next];target.focus();void openProject(target.dataset.ffProject);}},{signal:events.signal});
    win.addEventListener('hashchange',onHashChange,{signal:events.signal});host.ownerDocument.addEventListener('visibilitychange',()=>{if(host?.ownerDocument.visibilityState!=='hidden'){lastFullRead=0;void poll();}},{signal:events.signal});paint();void refresh();timer=setInterval(()=>void poll(),pollMs);
  }
  return {mount,unmount};
}
