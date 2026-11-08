import {t,getLocale} from './i18n.js';
import {directorStartItems} from './director-start.js';
import {renderSavedWorkRow,workEscape as esc,workText} from './composer-workbar.js';
import {createWorkspaceLoading} from './workspace-loading.js';
import {createComposerRecentAudio} from './composer-recent-audio.js';
import {renderBlankDirectorWorkbench,renderSavedDirectorView,renderSavedDirectorInspector,savedDirectorScenes} from './director-saved-view.js';
import {savedDirectorSceneTake,savedRadioLine,savedRadioTakes} from './director-saved-data.js';

const tr=(key,values)=>t('directorStart.'+key,values);
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const title=work=>work.name||work.title||tr('untitled');
const assetUrl=id=>identifier(id)?'/api/gallery/images/'+encodeURIComponent(id)+'/file':'';

// The paused categories expose their normal workbench immediately. Retained
// work stays read-only; opening or resetting this surface never starts production.
export function createDirectorSavedWorkspace({kind,fetcher=(...args)=>fetch(...args),navigate=()=>{}}={}){
  if(!['music-video','radio'].includes(kind))throw new TypeError('Choose a saved Director category.');
  let host,events,controller,headerPortal,epoch=0,loading=false,items=[],selected=null,error='',openingId='',selectedIndex=0,previewTakeIndex=-1,audioPreview=null;
  let lastEntry={id:'',index:0};
  const recentAudio=kind==='radio'?createComposerRecentAudio({kind:'radio',fetcher}):null;
  const path=kind==='radio'?'/api/composer/works/radio':'/api/music-video/works';
  const button=(action,label)=>`<button type="button" class="button" data-dp-action="${action}">${esc(label)}</button>`;
  async function read(url){const response=await fetcher(url,{signal:controller.signal,headers:{Accept:'application/json'}}),data=await response.json();if(!response.ok)throw new Error(data.error?.message||tr('readError'));return data;}
  function stopMedia(){for(const player of host?.querySelectorAll('video,audio')||[])try{player.pause();player.removeAttribute('src');player.load();}catch{/* Detached media owns no further work. */}}
  function remember(){lastEntry={id:selected?.id||'',index:selectedIndex};}
  function savedMedia(work){
    const final=(work.execution?.exports||[]).filter(row=>['complete','succeeded'].includes(row.status)&&row.saveStatus==='saved'&&!row.deletedAt&&row.fileAvailable!==false&&identifier(row.assetId)).at(-1);
    return final?{assetId:final.assetId,url:assetUrl(final.assetId),type:'video'}:null;
  }
  function pickerMarkup(){
    return `<dialog class="composer-work-dialog composer-saved-work-dialog" data-dp-picker aria-label="${esc(tr('saved'))}"><header><h2>${esc(tr('saved'))}</h2><div>${button('refresh',tr('refresh'))}${button('close',workText('cancel'))}</div></header><div data-dp-list>${items.map(work=>renderSavedWorkRow({id:work.id,title:title(work),date:new Date(work.updatedAt||work.savedAt||work.createdAt).toLocaleDateString(getLocale()),openAttributes:`data-dp-action="open" data-dp-project="${esc(work.id)}"`})).join('')||`<p>${esc(tr('empty'))}</p>`}</div></dialog>`;
  }
  function paint(){
    if(!host)return;stopMedia();headerPortal?.remove();headerPortal=null;
    host.innerHTML=(selected?renderSavedDirectorView({kind,work:selected,index:selectedIndex,takeIndex:previewTakeIndex,media:kind==='radio'?audioPreview:savedMedia(selected)}):renderBlankDirectorWorkbench({kind}))+pickerMarkup();
    const surface=host.querySelector('[data-dp-workbench]');surface.setAttribute('aria-busy',String(loading));
    if(openingId)host.querySelector('.dsv-center').replaceChildren(createWorkspaceLoading({document:host.ownerDocument,label:t('shell.workspaceLoading')}));
    if(error){const notice=host.ownerDocument.createElement('div');notice.className='dsv-load-message';notice.setAttribute('role','alert');notice.innerHTML=`<span>${esc(error)}</span>${button('refresh',tr('retry'))}`;surface.querySelector('.dsv-header').after(notice);}
    for(const row of host.querySelectorAll('[data-dp-action=open]'))row.disabled=loading;
    const appHeader=host.ownerDocument.querySelector('.app-header');if(appHeader){headerPortal=surface.querySelector('.dsv-header');headerPortal.dataset.dpHeaderPortal='';headerPortal.addEventListener('click',handleAction,{signal:events.signal});appHeader.append(headerPortal);}
  }
  function blank(){
    epoch++;controller?.abort();controller=new host.ownerDocument.defaultView.AbortController();recentAudio?.cancel();
    loading=false;openingId='';selected=null;selectedIndex=0;previewTakeIndex=-1;audioPreview=null;error='';remember();paint();
  }
  async function refresh({showList=false,wanted='',index=0}={}){
    const own=++epoch;loading=true;error='';paint();
    try{const data=await read(path);if(!host||own!==epoch)return;const state=data.state||data,deleted=new Set((state.tombstones||[]).map(row=>row.id));items=directorStartItems(state.items||[]).filter(row=>!deleted.has(row.id));if(selected&&!items.some(row=>row.id===selected.id)){selected=null;selectedIndex=0;audioPreview=null;remember();}}
    catch(problem){if(host&&own===epoch&&problem.name!=='AbortError')error=problem.message;}
    finally{if(host&&own===epoch){loading=false;paint();if(showList)host.querySelector('[data-dp-picker]')?.showModal();}}
    if(wanted&&host&&own===epoch)await open(wanted,{index});
  }
  async function open(id,{index=0}={}){
    if(!identifier(id)||loading)return;const work=items.find(row=>row.id===id);if(!work)return;
    const own=++epoch;loading=true;openingId=id;error='';previewTakeIndex=-1;paint();
    try{const result=kind==='radio'?work:await read(path+'/'+encodeURIComponent(id));if(!host||own!==epoch)return;const value=result.work||result;if(value.id!==id||value.deletedAt)throw new Error(tr('readError'));selected=value;const rows=kind==='radio'?value.snapshot?.draft?.lines||[]:savedDirectorScenes(value);selectedIndex=Math.min(Math.max(Number.isSafeInteger(index)?index:0,0),Math.max(rows.length-1,0));audioPreview=null;if(recentAudio){await recentAudio.load([value]);if(!host||own!==epoch)return;audioPreview=recentAudio.project([value])[0]?.preview||null;}remember();}
    catch(problem){if(host&&own===epoch&&problem.name!=='AbortError')error=problem.message;}
    finally{if(host&&own===epoch){loading=false;openingId='';paint();}}
  }
  function selectContent(index){
    const rows=kind==='radio'?selected?.snapshot?.draft?.lines||[]:savedDirectorScenes(selected);
    if(!Number.isSafeInteger(index)||index<0||index>=rows.length)return;
    selectedIndex=index;previewTakeIndex=-1;remember();
    for(const row of host.querySelectorAll('[data-dp-action=select-line],[data-dp-action=select-scene]'))row.setAttribute('aria-pressed',String(Number(row.dataset.dpIndex)===index));
    const inspector=host.querySelector('[data-dp-inspector]');for(const player of inspector.querySelectorAll('audio,video')){player.pause();player.removeAttribute('src');player.load();}
    inspector.innerHTML=renderSavedDirectorInspector({kind,work:selected,index});
    if(kind==='music-video'){
      const previous=host.querySelector('[data-dp-action=scene-prev]'),next=host.querySelector('[data-dp-action=scene-next]');if(previous)previous.disabled=index<=0;if(next)next.disabled=index>=rows.length-1;
      const lyric=host.querySelector('[data-dp-timeline-lyric]');if(lyric)lyric.textContent=savedDirectorScenes(selected)[index]?.lyrics||(getLocale()==='ko'?'녹음된 가사는 원곡 정보에서 확인':'Recorded lyrics are available in the source details');
      host.querySelector('.dsv-scenes [data-dp-index="'+index+'"]')?.scrollIntoView?.({block:'nearest',inline:'nearest'});
    }
  }
  function previewTake(index){
    if(!selected||!Number.isSafeInteger(index)||index<0)return;
    const takes=kind==='radio'?savedRadioTakes(savedRadioLine(selected,selectedIndex).line):savedDirectorSceneTake(selected,savedDirectorScenes(selected)[selectedIndex]).takes;
    if(index>=takes.length)return;previewTakeIndex=index;
    const inspector=host.querySelector('[data-dp-inspector]');for(const player of inspector.querySelectorAll('audio,video')){player.pause();player.removeAttribute('src');player.load();}
    inspector.innerHTML=renderSavedDirectorInspector({kind,work:selected,index:selectedIndex,takeIndex:index});
  }
  function playResult(){const player=host?.querySelector('.dsv-result audio,.dsv-result video');if(!player)return;try{const request=player.play();request?.catch?.(()=>{});}catch{/* Native controls remain available if browser playback is blocked. */}}
  function handleAction(event){
    const control=event.target.closest('[data-dp-action]');if(!control||control.disabled)return;
    const action=control.dataset.dpAction;
    if(action==='open')void open(control.dataset.dpProject);
    else if(action==='close')host.querySelector('[data-dp-picker]')?.close();
    else if(action==='back'||action==='new')blank();
    else if(action==='list')void refresh({showList:true});
    else if(action==='refresh')void refresh({showList:Boolean(host.querySelector('[data-dp-picker]')?.open)});
    else if(action==='select-line'||action==='select-scene')selectContent(Number(control.dataset.dpIndex));
    else if(action==='select-script')selectContent(0);
    else if(action==='preview-take')previewTake(Number(control.dataset.dpIndex));
    else if(action==='scene-prev'||action==='scene-next'){const length=savedDirectorScenes(selected).length;if(length)selectContent(Math.min(Math.max(0,selectedIndex+(action==='scene-next'?4:-4)),length-1));}
    else if(action==='play-result')playResult();
    else if(action==='asset'&&identifier(control.dataset.dpAsset))navigate('assets/'+(control.dataset.dpMedia==='audio'?'music':'videos')+'?asset='+encodeURIComponent(control.dataset.dpAsset));
  }
  function mount(target,{restoreCurrent=false}={}){
    const resume=restoreCurrent?(selected?{id:selected.id,index:selectedIndex}:lastEntry):{id:'',index:0};
    unmount();if(!restoreCurrent)lastEntry={id:'',index:0};host=target;host.classList.add('director-workbench-host');const Controller=host.ownerDocument.defaultView.AbortController;events=new Controller();controller=new Controller();const {signal}=events;
    host.addEventListener('click',handleAction,{signal});
    const requested=new URLSearchParams(host.ownerDocument.defaultView.location.hash.split('?')[1]||'').get('work'),wanted=identifier(requested)?requested:resume.id;
    return refresh({wanted,index:wanted===resume.id?resume.index:0});
  }
  function unmount(){if(host)remember();epoch++;events?.abort();controller?.abort();recentAudio?.cancel();stopMedia();headerPortal?.remove();headerPortal=null;host?.classList.remove('director-workbench-host');host=null;selected=null;items=[];loading=false;openingId='';error='';selectedIndex=0;previewTakeIndex=-1;audioPreview=null;}
  return {mount,unmount};
}
