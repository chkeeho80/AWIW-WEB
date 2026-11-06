import {t,getLocale} from './i18n.js';
import {renderDirectorStart,bindDirectorStartThumbnails,directorStartItems} from './director-start.js';
import {renderSavedWorkRow,workEscape as esc,workText} from './composer-workbar.js';
import {createWorkspaceLoading} from './workspace-loading.js';
import {createComposerRecentAudio} from './composer-recent-audio.js';
import {updateComposerRecentPreview} from './composer-recent.js';
import {renderSavedDirectorView,renderSavedDirectorInspector,renderSavedDirectorScenePreview,savedDirectorScenes} from './director-saved-view.js';

const tr=(key,values)=>t('directorStart.'+key,values);
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const title=work=>work.name||work.title||tr('untitled');
const assetUrl=id=>identifier(id)?'/api/gallery/images/'+encodeURIComponent(id)+'/file':'';

// Music Video and Radio remain saved-work viewers until their production
// routes are reopened. Browsing never mounts a generation composer or writes.
export function createDirectorSavedWorkspace({kind,fetcher=(...args)=>fetch(...args),navigate=()=>{}}={}){
  if(!['music-video','radio'].includes(kind))throw new TypeError('Choose a saved Director category.');
  let host,events,controller,epoch=0,loading=false,items=[],selected=null,error='',openingId='',selectedIndex=0,audioPreview=null;
  const recentAudio=kind==='radio'?createComposerRecentAudio({kind:'radio',fetcher,onPreview:(id,preview,options)=>{if(host&&!selected&&!loading)updateComposerRecentPreview(host,id,preview,options);}}):null;
  const path=kind==='radio'?'/api/composer/works/radio':'/api/music-video/works';
  const button=(action,label)=>`<button type="button" class="button" data-dp-action="${action}">${esc(label)}</button>`;
  async function read(url){const response=await fetcher(url,{signal:controller.signal,headers:{Accept:'application/json'}}),data=await response.json();if(!response.ok)throw new Error(data.error?.message||tr('readError'));return data;}
  function stopMedia(){for(const player of host?.querySelectorAll('video,audio')||[])try{player.pause();player.removeAttribute('src');player.load();}catch{/* Detached media owns no further work. */}}
  function savedMedia(work){
    const rows=work.execution?.exports||[];
    const final=rows.filter(row=>['complete','succeeded'].includes(row.status)&&row.saveStatus==='saved'&&!row.deletedAt&&row.fileAvailable!==false&&identifier(row.assetId)).at(-1);
    return final?{assetId:final.assetId,url:assetUrl(final.assetId),type:'video'}:null;
  }
  function paint(){
    if(!host)return;stopMedia();
    if(loading&&(openingId||!items.length&&!selected)){host.replaceChildren(createWorkspaceLoading({document:host.ownerDocument,label:t('shell.workspaceLoading')}));return;}
    if(selected){
      recentAudio?.cancel();
      host.innerHTML=renderSavedDirectorView({kind,work:selected,index:selectedIndex,media:kind==='radio'?audioPreview:savedMedia(selected)});return;
    }
    host.innerHTML=renderDirectorStart({kind,items:recentAudio?recentAudio.project(items):items,allowNew:false,disabled:loading,openAttributes:'data-dp-action="list"',newAttributes:'data-dp-action="new"',workActionPrefix:'dp',statusHtml:error?`<span role="alert">${esc(error)}</span>`:'',toolsHtml:button('refresh',tr(error?'retry':'refresh'))})+
      `<dialog class="composer-work-dialog" data-dp-picker><header><h2>${esc(tr('saved'))}</h2>${button('close',workText('cancel'))}</header><div data-dp-list>${directorStartItems(items).map(work=>renderSavedWorkRow({id:work.id,title:title(work),date:new Date(work.updatedAt||work.savedAt||work.createdAt).toLocaleDateString(getLocale()),openAttributes:`data-dp-action="open" data-dp-project="${esc(work.id)}"`})).join('')||`<p>${esc(tr('empty'))}</p>`}</div></dialog>`;
    if(!loading)void recentAudio?.load(items);
  }
  async function refresh({showList=false,wanted=''}={}){
    const own=++epoch;loading=true;error='';paint();
    try{const data=await read(path);if(!host||own!==epoch)return;const state=data.state||data,deleted=new Set((state.tombstones||[]).map(row=>row.id));items=directorStartItems(state.items||[]).filter(row=>!deleted.has(row.id));}
    catch(problem){if(host&&own===epoch&&problem.name!=='AbortError')error=problem.message;}
    finally{if(host&&own===epoch){loading=false;paint();if(showList)host.querySelector('[data-dp-picker]')?.showModal();}}
    if(wanted&&host&&own===epoch)await open(wanted);
  }
  async function open(id){
    if(!identifier(id)||loading)return;const work=items.find(row=>row.id===id);if(!work)return;
    const own=++epoch;loading=true;openingId=id;error='';paint();
    try{const result=kind==='radio'?work:await read(path+'/'+encodeURIComponent(id));if(!host||own!==epoch)return;const value=result.work||result;if(value.id!==id||value.deletedAt)throw new Error(tr('readError'));selected=value;selectedIndex=0;audioPreview=null;if(recentAudio){await recentAudio.load([value]);if(!host||own!==epoch)return;audioPreview=recentAudio.project([value])[0]?.preview||null;}}
    catch(problem){if(host&&own===epoch&&problem.name!=='AbortError')error=problem.message;}
    finally{if(host&&own===epoch){loading=false;openingId='';paint();}}
  }
  function selectContent(index){
    const rows=kind==='radio'?selected?.snapshot?.draft?.lines||[]:savedDirectorScenes(selected);
    if(!Number.isSafeInteger(index)||index<0||index>=rows.length)return;
    selectedIndex=index;
    for(const row of host.querySelectorAll('[data-dp-action=select-line],[data-dp-action=select-scene]'))row.setAttribute('aria-pressed',String(Number(row.dataset.dpIndex)===index));
    host.querySelector('[data-dp-inspector]').innerHTML=renderSavedDirectorInspector({kind,work:selected,index});
    if(kind==='music-video'){
      const stage=host.querySelector('.dsv-scene-preview');for(const player of stage.querySelectorAll('video,audio')){player.pause();player.removeAttribute('src');player.load();}
      stage.innerHTML=renderSavedDirectorScenePreview(selected,index);
    }
  }
  function mount(target){
    unmount();host=target;host.classList.add('composer-start-host');const Controller=host.ownerDocument.defaultView.AbortController;events=new Controller();controller=new Controller();const {signal}=events;
    bindDirectorStartThumbnails(host,{signal});
    host.addEventListener('click',event=>{const control=event.target.closest('[data-dp-action]');if(!control||control.disabled)return;const action=control.dataset.dpAction;if(action==='open')void open(control.dataset.dpProject);else if(action==='close')host.querySelector('[data-dp-picker]')?.close();else if(action==='back'){selected=null;void refresh();}else if(action==='list')void refresh({showList:true});else if(action==='refresh')void refresh();else if(action==='select-line'||action==='select-scene')selectContent(Number(control.dataset.dpIndex));else if(action==='asset'&&identifier(control.dataset.dpAsset))navigate('assets/'+(control.dataset.dpMedia==='audio'?'music':'videos')+'?asset='+encodeURIComponent(control.dataset.dpAsset));},{signal});
    const wanted=new URLSearchParams(host.ownerDocument.defaultView.location.hash.split('?')[1]||'').get('work');void refresh({wanted:identifier(wanted)?wanted:''});
  }
  function unmount(){epoch++;events?.abort();controller?.abort();recentAudio?.cancel();stopMedia();host?.classList.remove('composer-start-host');host=null;selected=null;items=[];loading=false;openingId='';error='';selectedIndex=0;audioPreview=null;}
  return {mount,unmount};
}
