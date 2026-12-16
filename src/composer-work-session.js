import { createWorkControls } from './reminique-work-controls.js';
import { renderComposerWorkbar, patchComposerWorkTabs, syncComposerWorkPill, renderWorkDialogs, renderSavedWorkRow, renderSavedWorkControls, workText, workEscape } from './composer-workbar.js';
import { renderComposerIconButton } from './composer-controls.js';
import { mergeComposerWorks, sameComposerWorkState, composerWorkIsDeleted } from './composer-work-merge.js';
import { iconPath } from './icons.js';
import { getLocale } from './i18n.js';
import { describeSavedWork, savedWorkMatches } from './composer-work-summary.js';
import { composerRecentItems, renderComposerRecentWorks, bindComposerRecentThumbnails } from './composer-recent.js';
import {logicalRect,logicalViewport} from './ui-geometry.js';
export { renderComposerWorkbar, renderWorkMode, workText, workEscape } from './composer-workbar.js';

const copy=value=>JSON.parse(JSON.stringify(value));
// What counts as a change to a work. The machine's environment profile is refreshed on its own and an empty list or
// object is the same as a missing one, so neither alone rewrites a work that was only opened.
const isEmpty=value=>value===undefined||value===null||Array.isArray(value)&&!value.length||value&&typeof value==='object'&&!Array.isArray(value)&&!Object.keys(value).length;
const changeKey=value=>JSON.stringify(value,(key,item)=>{
  if(key==='executionBinding')return undefined;
  if(item&&typeof item==='object'&&!Array.isArray(item)){const kept={};for(const name of Object.keys(item).sort()){const next=item[name];if(!(name==='executionBinding'||isEmpty(next)))kept[name]=next;}return kept;}
  return item;
});
const id=()=>globalThis.crypto.randomUUID();
const now=()=>new Date().toISOString();
const validState=value=>value && Array.isArray(value.items) && value.items.filter(item=>!composerWorkIsDeleted(item)).length<=128 && Array.isArray(value.openIds) && value.openIds.length<=16
  && value.items.every(item=>item && typeof item.id==='string' && typeof item.title==='string' && item.snapshot && typeof item.snapshot==='object')
  && (value.tombstones===undefined||Array.isArray(value.tombstones)&&value.tombstones.every(row=>row&&typeof row.id==='string'&&typeof row.deletedAt==='string'&&Number.isFinite(Date.parse(row.deletedAt))))
  && new Set(value.items.map(item=>item.id)).size===value.items.length && value.openIds.every(key=>value.items.some(item=>item.id===key&&!composerWorkIsDeleted(item)))
  && (value.openIds.includes(value.activeId)||(!value.openIds.length&&value.activeId===''));

export function composerWorkEntry(hash='',kind='') {
  const [route,query='']=String(hash).replace(/^#/,'').split('?'),params=new URLSearchParams(query);
  const expected=kind==='image'?['composer/image','edit/image']:['composer/'+kind];
  if(!expected.includes(route))return null;
  const work=params.get('work');
  if(work&&/^[A-Za-z0-9_-]{1,100}$/.test(work))return {work};
  if(['image','music','voice'].includes(kind)&&params.get('newWork')==='1')return {idea:(params.get('idea')||'').slice(0,2000)};
  return null;
}

// A domain adapter supplies authoring snapshots. Results stay in their existing
// asset/job stores; closing a tab never removes either a work or an output.
export function createComposerWorkSession({kind,storage,store,getSnapshot,applySnapshot,createSnapshot,hasLegacyWork=true,legacyWorkId,legacyTitle,duplicateSnapshot=copy,isBusy=()=>false,toast=()=>{},onChange=()=>{},onLastClose,acceptsWork=()=>true,deferEmptyWork=false,hasAuthoredContent=()=>false,isAuthoringAction=()=>false,saveSettingsOnlyDraft=true}) {
  const key='awiw.composer.works.'+kind+'.v1';
  const controls=createWorkControls(kind);
  if(storage===undefined)try{storage=globalThis.localStorage;}catch{storage=null;}
  let cached,cacheError='';
  try{cached=JSON.parse(storage?.getItem(key)||'null');}catch(error){cacheError=error.message;}
  const hadCache=validState(cached?.state);
  if(legacyWorkId!==undefined&&!/^[A-Za-z0-9_-]{1,100}$/.test(legacyWorkId))throw new TypeError('Use an exact legacy work identity.');
  const initial={id:legacyWorkId||id(),title:legacyTitle||workText('untitled'),snapshot:copy(getSnapshot()),updatedAt:now(),saveKind:'auto'};
  let state=hadCache?copy(cached.state):hasLegacyWork?{items:[initial],openIds:[initial.id],activeId:initial.id}:{items:[],openIds:[],activeId:''};
  let revision=Number.isSafeInteger(cached?.revision)?cached.revision:0,dirty=hadCache?cached.pending===true:hasLegacyWork;
  let committed=validState(cached?.committed?.state)&&Number.isSafeInteger(cached.committed.revision)?copy(cached.committed):hadCache&&!dirty?{revision,state:copy(state)}:null;
  let recoveredIds=(cached?.recoveredIds||[]).filter(key=>state.items.some(item=>item.id===key));
  let root,controller,timer,savePromise,restorePromise,loaded=false,loading=false,applying=false,recovering=false,refreshNeeded=false,serverError='',lifecycle=0,stateVersion=0;
  let applyBarrier=Promise.resolve(),pickerRefreshPromise,writeError='';
  // The work as the page shows it right after opening: defaults the page fills in are not the person's edits.
  let openedAs=null;
  // Landing is presentation state. Retain the saved workspace and pending
  // snapshots so visiting a category cannot close tabs or rewrite its draft.
  let home=true,explicitOpenPending=false,appliedWorkId=!hadCache&&hasLegacyWork?initial.id:'';
  // A newly opened editor is a local working surface, not a saved document.
  // Keep it outside the durable collection until an authoring change occurs.
  const pendingDraft=cached?.pendingDraft;
  let draftWork=pendingDraft&&typeof pendingDraft.id==='string'&&typeof pendingDraft.title==='string'&&pendingDraft.snapshot&&typeof pendingDraft.snapshot==='object'?copy(pendingDraft):null,draftActive=false,editBaseline=null,draftNeedsRecovery=Boolean(draftWork);
  const manualRequests=new Map();let workQuery='';
  // Present a subset without dropping hidden work from storage or merging.
  const accepts=item=>Boolean(item&&acceptsWork(item));
  // Transient and durable work obey the same workspace filter. A route change
  // must not capture the previous workspace's draft into the new editor.
  const current=()=>draftActive?(accepts(draftWork)?draftWork:undefined):state.items.find(item=>item.id===state.activeId&&!composerWorkIsDeleted(item)&&accepts(item));
  const blocked=()=>loading||applying||recovering||isBusy();
  const error=()=>serverError || cacheError;
  function writeCache(){
    try{if(!storage?.setItem)throw new Error(workText('unavailable'));storage.setItem(key,JSON.stringify({state,revision,pending:dirty,committed,recoveredIds,...(draftNeedsRecovery&&draftWork?{pendingDraft:draftWork}:{})}));cacheError='';return true;}
    catch(cause){cacheError=cause.message;return false;}
  }
  function notify(){paint();onChange();}
  function schedule(){clearTimeout(timer);if(store&&loaded&&!savePromise&&!applying)timer=setTimeout(()=>void flush().catch(()=>{}),450);}
  // Open tabs are only views of saved works: at 16 the oldest one other than the current closes (as in Edit › Video)
  // so a new or reopened work is never refused or left unsaved.
  // The status beside the title speaks only for the work itself: saving which tabs are open or which one is in
  // front happens quietly, so opening a work never reads as if it had been changed.
  let workDirty=false,workSaving=false;
  function makeRoom(){while(state.openIds.length>=16){const oldest=state.openIds.find(key=>key!==state.activeId);if(!oldest)break;state.openIds=state.openIds.filter(key=>key!==oldest);stateVersion++;dirty=true;}}
  function promoteDraft(){
    if(!draftActive||!draftWork)return true;
    makeRoom();if(state.openIds.length>=16||state.items.filter(item=>!composerWorkIsDeleted(item)).length>=128){draftNeedsRecovery=true;serverError=workText(state.openIds.length>=16?'limit':'mergeLimit');writeCache();return false;}
    state.items.push(draftWork);state.openIds.push(draftWork.id);state.activeId=draftWork.id;
    draftWork=null;draftActive=false;draftNeedsRecovery=false;serverError='';stateVersion++;dirty=true;workDirty=true;writeCache();schedule();return true;
  }
  function capture({userEdit=false}={}){
    if(home||!current()||appliedWorkId!==current().id)return;
    const snapshot=copy(getSnapshot());
    if(draftActive){
      // A draft with nothing made in it is not kept as a work just because a setting was changed (when the page asks for that).
      const edited=userEdit||saveSettingsOnlyDraft&&editBaseline!==null&&!sameComposerWorkState(editBaseline,snapshot);
      draftWork.snapshot=snapshot;
      if(saveSettingsOnlyDraft&&edited||hasAuthoredContent(snapshot)){if(!promoteDraft())return;}
      else return;
    }
    if(JSON.stringify(snapshot)===JSON.stringify(current().snapshot))return;
    const key=changeKey(snapshot);if(key===changeKey(current().snapshot)||openedAs?.id===current().id&&openedAs.key===key)return;
    current().snapshot=snapshot;current().updatedAt=now();current().saveKind='auto';delete current().savedAt;stateVersion++;dirty=true;workDirty=true;writeCache();schedule();paint();
  }
  function changed({work=false}={}){stateVersion++;dirty=true;if(work)workDirty=true;writeCache();schedule();notify();}
  function beginApply(){
    applying=true;let finish;applyBarrier=new Promise(resolve=>{finish=resolve;});
    return ()=>{applying=false;try{const work=!home&&current();openedAs=work&&appliedWorkId===work.id?{id:work.id,key:changeKey(getSnapshot())}:null;capture();schedule();}finally{finish();}};
  }
  function installSnapshot(work){
    // Adapters install authoring synchronously, then await catalog/media
    // readiness. Inputs already belong to this work during that wait, so a
    // reload or navigation must be able to cache them before readiness ends.
    if(!draftActive)controls.fresh();
    const pending=applySnapshot(copy(work.snapshot));appliedWorkId=work.id;
    return pending;
  }
  async function reconcile(remote,{own,adoptRemote=false,protectActive=false,preserveWorkspace=false,baseline=committed?.state}={}){
    if(!Number.isSafeInteger(remote?.revision)||!validState(remote?.state))throw new Error(workText('unavailable'));
    if(applying)await applyBarrier;
    if(own!==undefined&&own!==lifecycle)return false;
    const beforeCapture=stateVersion;capture();
    const previousSnapshot=current()?copy(current().snapshot):null,keepClosed=!state.openIds.length&&(hadCache||state.items.length>0||loaded);
    let preferRemote=adoptRemote&&stateVersion===beforeCapture&&remote.state.items.length>0;
    // A singleton may outlive its named-work cache in another browser tab.
    // Reuse its exact saved snapshot instead of importing a duplicate work.
    if(preferRemote&&hasLegacyWork&&!hadCache&&state.items.length===1&&state.items[0].id===initial.id){
      const retained=remote.state.items.find(item=>sameComposerWorkState(item.snapshot,state.items[0].snapshot));
      if(retained)state={items:[copy(retained)],openIds:composerWorkIsDeleted(retained)?[]:[retained.id],activeId:composerWorkIsDeleted(retained)?'':retained.id};
      else if(!remote.state.openIds.length)preferRemote=false;
    }
    const merged=preferRemote&&!hasLegacyWork?{state:copy(remote.state),recoveredIds:[]}
      :mergeComposerWorks({baseline,local:state,remote:remote.state,preferRemote,preferLocal:preserveWorkspace,preserveOpenTabs:preserveWorkspace,protectActive:protectActive||isBusy()||!root,recoveredTitle:title=>workText('recoveredCopy',{title})});
    if(keepClosed&&!preferRemote){merged.state.openIds=[];merged.state.activeId='';}
    state=merged.state;revision=remote.revision;committed=copy(remote);stateVersion++;
    recoveredIds=[...new Set([...recoveredIds,...merged.recoveredIds])].filter(key=>state.items.some(item=>item.id===key));
    dirty=!sameComposerWorkState(state,remote.state);serverError=preserveWorkspace?writeError:'';writeCache();
    if(!home&&current()&&(appliedWorkId!==current().id||!sameComposerWorkState(previousSnapshot,current().snapshot))){
      const finish=beginApply();paint();
      try{await installSnapshot(current());}finally{finish();}
      if(own!==undefined&&own!==lifecycle)return false;
    }
    notify();return true;
  }
  function savePayload(){
    const next=copy(state),requests=[];
    for(const [workId,request]of manualRequests){
      const target=next.items.find(item=>item.id===workId&&!composerWorkIsDeleted(item));
      if(!target||!sameComposerWorkState(target.snapshot,request.snapshot)){manualRequests.delete(workId);continue;}
      target.saveKind='manual';target.savedAt=request.savedAt;requests.push([workId,request]);
    }
    return {state:next,requests};
  }
  function finishManual(requests){for(const [workId,request]of requests)if(manualRequests.get(workId)===request)manualRequests.delete(workId);}
  async function flush(){
    clearTimeout(timer);
    if(!store){const payload=savePayload(),previous=state;state=payload.state;if(!writeCache()){state=previous;throw new Error(cacheError);}finishManual(payload.requests);dirty=false;serverError='';writeError='';writeCache();notify();return true;}
    if(!loaded)return false;
    if(savePromise)return savePromise;
    if(applying)return false;
    if(!dirty&&!refreshNeeded&&!manualRequests.size)return true;
    savePromise=(async()=>{
      try{
        let attempts=0;
        async function reload(){const own=lifecycle;recovering=true;paint();try{await reconcile(await store.load(kind),{protectActive:own!==lifecycle});}finally{recovering=false;paint();}}
        while(dirty||refreshNeeded||manualRequests.size){
          if(refreshNeeded){await reload();refreshNeeded=false;}
          const payload=savePayload();if(!dirty&&!payload.requests.length)continue;
          const snapshot=payload.state;dirty=false;workSaving=workSaving||workDirty||payload.requests.length>0;workDirty=false;
          try{const result=await store.save(kind,{revision,state:snapshot},controls.take());finishManual(payload.requests);await reconcile({revision:result.revision,state:result.state||snapshot},{baseline:snapshot});serverError='';writeError='';}
          catch(cause){
            dirty=true;workDirty=workDirty||workSaving;serverError=cause.message;writeCache();
            if(cause.status!==409||attempts++>=3)throw cause;
            const own=lifecycle;recovering=true;paint();
            try{const remote=await store.load(kind);if(remote.revision<revision)throw cause;await reconcile(remote,{protectActive:own!==lifecycle});}
            finally{recovering=false;paint();}
            continue;
          }
          writeCache();
        }
        return true;
      }catch(cause){dirty=true;workDirty=workDirty||workSaving;serverError=cause.code==='WORK_MERGE_LIMIT'?workText('mergeLimit'):cause.message;writeError=serverError;writeCache();throw new Error(serverError,{cause});}
      finally{savePromise=null;workSaving=false;notify();}
    })();
    paint();return savePromise;
  }
  async function restoreLocal(){
    if(home)return;
    if(restorePromise)return restorePromise;
    restorePromise=(async()=>{if(!hadCache||!current()||appliedWorkId===current().id)return;const finish=beginApply();try{await installSnapshot(current());}finally{finish();}})();
    return restorePromise;
  }
  async function mount(element,{restoreCurrent=false}={}){
    const reveal=explicitOpenPending||restoreCurrent&&!home;unmount();home=!reveal;explicitOpenPending=false;const own=lifecycle,startVersion=stateVersion;root=element;controller=new (root.ownerDocument.defaultView.AbortController)();
    controls.mount(root,controller.signal,()=>!home&&!applying&&!recovering&&current()?.id===appliedWorkId?{work:appliedWorkId}:null,getSnapshot);
    bindComposerRecentThumbnails(root,{signal:controller.signal});
    root.addEventListener('click',event=>{for(const menu of root.querySelectorAll('details.composer-work-more[open]'))if(!menu.contains(event.target)||event.target.closest('[data-work-action]'))menu.open=false;const button=event.target.closest('[data-work-action]');if(!button||!root.contains(button))return;event.preventDefault();void action(button.dataset.workAction,button.dataset.workId).catch(cause=>{if(own!==lifecycle)return;serverError=cause.message;notify();toast(cause.message,{kind:'error'});});},{signal:controller.signal});
    root.addEventListener('keydown',event=>{
      const tab=event.target.closest('.composer-work-tab-button');if(!tab)return;
      const tabs=[...root.querySelectorAll('.composer-work-tab-button')],index=tabs.indexOf(tab);
      const target=event.key==='ArrowRight'?tabs[(index+1)%tabs.length]:event.key==='ArrowLeft'?tabs[(index-1+tabs.length)%tabs.length]:event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):null;
      if(target){event.preventDefault();target.focus();target.click();}
    },{signal:controller.signal});
    root.addEventListener('input',event=>{if(event.target.matches('[data-work-query]')){workQuery=event.target.value;paintPicker();}},{signal:controller.signal});
    const authoring=event=>{
      if(!draftActive||home||event.target.closest('.composer-work-dialog')||!(event.type==='click'?isAuthoringAction(event.target):event.target.matches('input,select,textarea')))return;
      const workId=current()?.id,baseline=copy(getSnapshot());editBaseline=baseline;
      queueMicrotask(()=>{if(own===lifecycle&&draftActive&&current()?.id===workId){capture();notify();}if(editBaseline===baseline)editBaseline=null;});
    };
    root.addEventListener('input',authoring,{signal:controller.signal,capture:true});
    root.addEventListener('change',authoring,{signal:controller.signal,capture:true});
    root.addEventListener('click',authoring,{signal:controller.signal,capture:true});
    // The bar clips its tabs, so the open menu is placed against the window.
    root.addEventListener('toggle',event=>{const menu=event.target;if(!menu.matches?.('details.composer-work-more')||!menu.open)return;const box=logicalRect(menu.querySelector('summary')),list=menu.querySelector('.composer-work-more-menu'),width=logicalViewport(root.ownerDocument.defaultView).width;list.style.top=`${Math.round(box.bottom+6)}px`;list.style.right=`${Math.round(width-box.right)}px`;},{signal:controller.signal,capture:true});
    root.insertAdjacentHTML('beforeend',renderWorkDialogs()+renderRecoveryDialog());
    root.querySelector('[data-work-rename] form').addEventListener('submit',event=>{event.preventDefault();void rename().catch(cause=>{if(own!==lifecycle)return;serverError=cause.message;notify();toast(cause.message,{kind:'error'});});},{signal:controller.signal});
    if(loaded){notify();await applyRequestedEntry(own);return;}
    loading=true;notify();
    try{
      await restoreLocal();
      if(own!==lifecycle)return;
      if(store){
        const remote=await store.load(kind);
        if(own!==lifecycle)return;
        if(!await reconcile(remote,{own,adoptRemote:!hadCache&&stateVersion===startVersion}))return;
      }
      loaded=true;writeCache();if(dirty)await flush();
    }catch(cause){if(own===lifecycle){serverError=cause.code==='WORK_MERGE_LIMIT'?workText('mergeLimit'):cause.message;loaded=true;writeCache();}}
    finally{if(own===lifecycle){loading=false;notify();}}
    if(own===lifecycle)await applyRequestedEntry(own);
  }
  async function applyRequestedEntry(own){
    const win=root?.ownerDocument.defaultView,entry=composerWorkEntry(win?.location.hash,kind);
    if(!entry||own!==lifecycle||blocked())return;
    const hash=win.location.hash;let applied=false;
    if(entry.work)applied=await select(entry.work);
    else{
      const snapshot=await createSnapshot();if(own!==lifecycle||!snapshot||typeof snapshot!=='object')return;
      const field=kind==='image'?'prompt':kind==='voice'?'text':'style';
      snapshot.draft={...snapshot.draft,[field]:entry.idea};
      applied=await createWork({snapshot});
    }
    if(applied&&own===lifecycle&&win.location.hash===hash){
      const [route,query='']=hash.split('?'),params=new URLSearchParams(query);
      for(const key of ['work','newWork','idea'])params.delete(key);
      win.history.replaceState(win.history.state,'',route+(params.size?'?'+params:''));
    }
  }
  function unmount(){
    lifecycle++;loading=false;pickerRefreshPromise=null;
    if(root){capture();controller?.abort();root.querySelector('[data-work-picker]')?.remove();root.querySelector('[data-work-rename]')?.remove();root.querySelector('[data-work-recovery]')?.remove();}
    root=null;clearTimeout(timer);if(loaded&&dirty)void flush().catch(()=>{});
  }
  // Rename and duplicate sit in one menu so the bar keeps the tabs in front.
  function renderCurrentTools(){
    if(home||!current())return '';
    const item=(name,icon,label)=>renderComposerIconButton({icon,label,className:'composer-control-bare composer-work-more-item',disabled:blocked(),attributes:`data-work-action="${name}" role="menuitem"`});
    return `<details class="composer-work-more" data-work-current-tool><summary class="composer-work-more-button" aria-label="${workEscape(workText('more'))}" title="${workEscape(workText('more'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg></summary><div class="composer-work-more-menu" role="menu">${item('rename','action-rename',workText('rename'))}${item('duplicate','copy',workText('duplicate'))}</div></details>`;
  }
  function savedText(status=getSaveStatus()){return status.phase==='saved'?workText('savedShort'):status.phase==='pending'?workText('pendingShort'):status.phase==='saving'?workText('savingShort'):'';}
  function renderSavedText(){const status=getSaveStatus(),text=!home&&current()?savedText(status):'';return `<span class="composer-work-saved" data-work-saved-text data-phase="${status.phase}"${text?'':' hidden'}>${workEscape(text)}</span>`;}
  function render({modesHtml='',toolsHtml='',modesLeading}={}){
    const tools=toolsHtml+renderCurrentTools();
    // An untouched new work is not listed until something is made in it; only its name stands on the pill.
    // A changed draft that could not be kept yet stays listed so it is not lost.
    const tabs=state.openIds.map(key=>state.items.find(item=>item.id===key)).filter(accepts);if(draftWork&&accepts(draftWork)&&draftNeedsRecovery)tabs.push(draftWork);
    const markup=renderComposerWorkbar({kind,tabs,activeId:home?'':current()?.id||'',activeTitle:!home&&draftActive&&draftWork?draftWork.title:'',modesHtml,modesLeading,toolsHtml:tools,statusHtml:renderSavedText(),disabled:blocked()});
    return home?markup.replace('<nav class="composer-work-modes"','<nav class="composer-work-modes" hidden'):markup;
  }
  function getSaveStatus(){
    const message=error()|| (recoveredIds.length?workText('recovered',{count:recoveredIds.length}):'');
    return {phase:error()?'error':savePromise&&workSaving?'saving':loading?'loading':workDirty?'pending':draftActive?'unmodified':recoveredIds.length?'recovered':'saved',message,recoveredCount:recoveredIds.length,canRetry:!loading&&!applying&&!savePromise&&(!!error()||dirty)};
  }
  function saveLabel(status=getSaveStatus()){return workText('save')+' · '+workText(status.phase==='unmodified'?'unmodified':status.phase==='saving'?'saving':status.phase==='loading'?'loading':status.phase==='pending'?'pending':status.phase==='error'?'error':'saved');}
  function renderRecoveryDialog(){return `<dialog class="composer-work-dialog composer-work-recovery-dialog" data-work-recovery><form method="dialog"><header><h2>${workEscape(workText('recoveryDetails'))}</h2></header><p data-work-save-message></p><footer><button type="button" class="button" data-work-action="dismiss">${workEscape(workText('cancel'))}</button><button type="button" class="button primary" data-work-action="retry">${workEscape(workText('retry'))}</button></footer></form></dialog>`;}
  function renderSaveButton({statusOnly=false}={}){
    const status=getSaveStatus();
    return renderComposerIconButton({icon:status.phase==='error'?'circle-alert':'circle-info',label:workText(status.phase==='error'?'error':'recoveryDetails'),attributes:`data-work-action="save-status" data-work-save-status data-phase="${status.phase}" aria-haspopup="dialog"${status.message?'':' hidden'}`,className:'composer-control-bare composer-work-save-status'})
      +(statusOnly?'':renderComposerIconButton({icon:'save',label:saveLabel(status),disabled:loading||applying,attributes:`data-work-action="save" data-phase="${status.phase}"`,className:'composer-control-bare composer-work-save'}).replace(/aria-label="[^"]*"/,`aria-label="${workEscape(workText('save'))}"`));
  }
  function paint(){
    if(!root)return;
    const bar=root.querySelector('[data-composer-workbar="'+kind+'"]');
    if(bar){
      const modes=bar.querySelector('.composer-work-modes');if(modes)modes.hidden=home;
      const parsed=root.ownerDocument.createElement('div');parsed.innerHTML=render();
      const tabs=bar.querySelector('.composer-work-tabs'),next=parsed.querySelector('.composer-work-tabs');
      if(tabs&&tabs.innerHTML!==next.innerHTML)patchComposerWorkTabs(tabs,next);syncComposerWorkPill(bar,parsed);
      const tools=bar.querySelector('.composer-workbar-tools'),currentTools=[...tools.querySelectorAll('[data-work-current-tool]')];
      if(home||!current())for(const button of currentTools)button.remove();
      else if(!currentTools.length)tools.insertAdjacentHTML('beforeend',renderCurrentTools());
      const savedSlot=bar.querySelector('[data-work-saved-text]');if(savedSlot){const status=getSaveStatus(),text=!home&&current()?savedText(status):'';if(savedSlot.textContent!==text)savedSlot.textContent=text;savedSlot.hidden=!text;savedSlot.dataset.phase=status.phase;}
      for(const button of bar.querySelectorAll('[data-work-action]')){
        const disabled=blocked()||(['rename','duplicate'].includes(button.dataset.workAction)&&(home||!current()));
        if(button.disabled!==disabled)button.disabled=disabled;
      }
    }
    const status=getSaveStatus(),label=saveLabel(status),statusLabel=workText(status.phase==='error'?'error':'recoveryDetails');
    for(const button of root.querySelectorAll('[data-work-action=save]')){button.disabled=loading||applying;button.dataset.phase=status.phase;button.setAttribute('aria-label',workText('save'));for(const name of ['title','data-composer-tooltip'])button.setAttribute(name,label);}
    for(const button of root.querySelectorAll('[data-work-save-status]')){button.hidden=!status.message;button.dataset.phase=status.phase;const path=iconPath(status.phase==='error'?'circle-alert':'circle-info');button.style.setProperty('--composer-control-icon',`url('${path}')`);button.querySelector('img')?.setAttribute('src',path);for(const name of ['title','aria-label','data-composer-tooltip'])button.setAttribute(name,statusLabel);}
    const dialog=root.querySelector('[data-work-recovery]');
    if(dialog){dialog.dataset.phase=status.phase;dialog.querySelector('[data-work-save-message]').textContent=status.message;dialog.querySelector('[data-work-action=retry]').disabled=!status.canRetry;}
    paintPicker();
  }
  async function select(workId){
    if(blocked()){toast(workText('busy'));return false;}
    capture();
    const target=draftWork?.id===workId?draftWork:state.items.find(item=>item.id===workId&&!composerWorkIsDeleted(item)&&accepts(item));if(!target)return false;
    if(target===draftWork){capture();draftActive=true;home=false;const finish=beginApply();try{await installSnapshot(target);return true;}finally{finish();notify();}}
    if(!state.openIds.includes(workId))makeRoom();if(!state.openIds.includes(workId)&&state.openIds.length>=16){toast(workText('limit'));return false;}
    capture();const previous=state.activeId,previousOpen=[...state.openIds],previousHome=home,previousApplied=appliedWorkId,previousDraftActive=draftActive;draftActive=false;state.activeId=workId;home=false;appliedWorkId='';if(!state.openIds.includes(workId))state.openIds.push(workId);const finish=beginApply();dirty=true;stateVersion++;writeCache();paint();
    try{await installSnapshot(target);if(!root)explicitOpenPending=true;changed();return true;}
    catch(cause){state.activeId=previous;state.openIds=previousOpen;home=previousHome;draftActive=previousDraftActive;appliedWorkId=previousApplied;const prior=current();if(prior&&!home)await installSnapshot(prior);writeCache();throw cause;}
    finally{finish();notify();}
  }
  async function add(snapshot,title){
    if(blocked()){toast(workText('busy'));return false;}
    makeRoom();if(state.openIds.length>=16||state.items.filter(item=>!composerWorkIsDeleted(item)).length>=128){toast(workText('limit'));return false;}
    capture();const item={id:id(),title:title.slice(0,160),snapshot:copy(snapshot),updatedAt:now(),saveKind:'auto'};
    state.items.push(item);try{if(!await select(item.id)){state.items=state.items.filter(row=>row.id!==item.id);return false;}changed();return true;}
    catch(cause){state.items=state.items.filter(row=>row.id!==item.id);writeCache();notify();throw cause;}
  }
  async function createWork({snapshot,title=workText('untitled'),transient=deferEmptyWork&&snapshot===undefined}={}){
    if(blocked()){toast(workText('busy'));return false;}
    if(transient&&draftNeedsRecovery&&draftWork)return select(draftWork.id);
    const own=lifecycle,next=snapshot===undefined?await createSnapshot():snapshot;
    if(own!==lifecycle||blocked())return false;
    if(!transient)return add(next,title);
    if(hasAuthoredContent(next))makeRoom();if(hasAuthoredContent(next)&&(state.openIds.length>=16||state.items.filter(item=>!composerWorkIsDeleted(item)).length>=128)){toast(workText('limit'));return false;}
    capture();const previousDraft=draftWork,previousActive=draftActive,previousHome=home,previousApplied=appliedWorkId,previousId=state.activeId,previousOpen=[...state.openIds];
    const created={id:id(),title:title.slice(0,160),snapshot:copy(next),updatedAt:now(),saveKind:'auto'};
    draftWork=created;draftActive=true;home=false;appliedWorkId='';
    controls.fresh(!hasAuthoredContent(next)&&!next.pendingImage&&next.workspace!=='edit-image'?created.id:undefined);
    const finish=beginApply();paint();
    try{await installSnapshot(draftWork);return true;}
    catch(cause){
      const promoted=state.items.some(item=>item.id===created.id);
      // Preserve text already captured from the failed new editor as a closed
      // saved work, while restoring both identity and authoring of the prior one.
      state.activeId=previousId;state.openIds=previousOpen;draftWork=previousDraft;draftActive=previousActive;home=previousHome;appliedWorkId=previousApplied;
      try{const prior=current();if(prior&&!home)await installSnapshot(prior);}
      finally{if(promoted){stateVersion++;dirty=true;}writeCache();}
      throw cause;
    }
    finally{finish();notify();}
  }
  async function confirmSave(){
    const own=lifecycle,element=root;
    const saved=await flush();
    if(saved&&own===lifecycle&&element&&element===root){toast(workText('saved'),{kind:'success'});return true;}
    return false;
  }
  async function save(){capture();if(!loaded)await mount(root);if(!home&&!promoteDraft())throw new Error(serverError);const target=!home&&current();if(target){manualRequests.set(target.id,{snapshot:copy(target.snapshot),savedAt:now()});dirty=true;writeCache();}return confirmSave();}
  async function recover(){
    capture();
    if(!store)return confirmSave();
    if(!loaded)await mount(root);
    refreshNeeded=true;return confirmSave();
  }
  function recoveryDialog(){const dialog=root?.querySelector('[data-work-recovery]');if(!dialog)return;paint();dialog.showModal();}
  function paintPicker({force=false}={}){
    const dialog=root?.querySelector('[data-work-picker]');if(!dialog||!dialog.open&&!force)return;
    dialog.setAttribute('aria-busy',String(Boolean(pickerRefreshPromise)));
    const query=workQuery.trim().toLocaleLowerCase(),visible=state.items.filter(item=>!composerWorkIsDeleted(item)&&accepts(item)&&savedWorkMatches(kind,item,query)).sort((a,b)=>(b.savedAt||b.updatedAt).localeCompare(a.savedAt||a.updatedAt));
    const controls=dialog.querySelector('[data-work-list-controls]'),list=dialog.querySelector('[data-work-list]'),input=dialog.querySelector('[data-work-query]');
    const focused=root.ownerDocument.activeElement,focusInList=list.contains(focused),focusId=focused?.dataset?.workId,focusAction=focused?.dataset?.workAction,oldRows=[...list.querySelectorAll('[data-saved-work]')].map(row=>row.dataset.savedWork),index=oldRows.indexOf(focusId);
    if(input&&input.value!==workQuery)input.value=workQuery;
    const tools=renderSavedWorkControls();if(controls&&controls.innerHTML!==tools)controls.innerHTML=tools;
    const markup=visible.map(item=>renderSavedWorkRow({id:item.id,title:item.title,saveKind:item.saveKind||'auto',date:new Date(item.savedAt||item.updatedAt).toLocaleString(getLocale()),description:describeSavedWork(kind,item),disabled:blocked(),openAttributes:`data-work-action="choose" data-work-id="${workEscape(item.id)}"`,deleteAttributes:`data-work-action="delete" data-work-id="${workEscape(item.id)}"`})).join('')||`<p class="composer-saved-work-empty">${workEscape(workText(query?'noMatches':'empty'))}</p>`;
    if(list.innerHTML!==markup){list.innerHTML=markup;if(focusId&&focusInList){const target=[...list.querySelectorAll('[data-work-id]')].find(button=>button.dataset.workId===focusId&&button.dataset.workAction===focusAction)||list.querySelectorAll('[data-saved-work]')[Math.min(Math.max(0,index),visible.length-1)]?.querySelector('button')||input;target?.focus({preventScroll:true});}}
  }
  function picker(){
    const dialog=root?.querySelector('[data-work-picker]');if(!dialog)return;
    paintPicker({force:true});if(!dialog.open)dialog.showModal();dialog.querySelector('[data-work-query]')?.focus();
    if(!store)return;
    if(pickerRefreshPromise)return pickerRefreshPromise;
    const own=lifecycle;
    const request=(async()=>{
      // Finish an in-flight write before reading its revision. Edits made while
      // the read is pending are captured by reconcile and merged, never reset.
      while(savePromise)await savePromise.catch(()=>{});
      if(own!==lifecycle)return;
      const remote=await store.load(kind);
      while(savePromise)await savePromise.catch(()=>{});
      if(own!==lifecycle)return;
      // An autosave may have committed a newer collection during this GET.
      if(remote.revision<revision)return;
      await reconcile(remote,{own,preserveWorkspace:true});
      if(own===lifecycle&&dirty)schedule();
    })();
    pickerRefreshPromise=request;
    paintPicker();
    return request.finally(()=>{if(pickerRefreshPromise===request){pickerRefreshPromise=null;paintPicker();}});
  }
  async function removeWork(workId){
    const target=state.items.find(item=>item.id===workId&&!composerWorkIsDeleted(item));if(!target)return;
    capture();const remaining=state.openIds.filter(key=>key!==workId);
    if(state.activeId===workId&&remaining.length){const next=remaining.find(key=>accepts(state.items.find(item=>item.id===key)));if(home||!next){state.activeId=next||remaining[0];if(!next){home=true;appliedWorkId='';}}else if(!await select(next))return;}
    target.deletedAt=new Date(Math.max(Date.now(),Date.parse(target.restoredAt||'')+1||0)).toISOString();target.updatedAt=target.deletedAt;
    state.openIds=state.openIds.filter(key=>key!==workId);if(state.activeId===workId)state.activeId='';manualRequests.delete(workId);changed();
    const own=lifecycle;if(await flush()&&own===lifecycle&&root)toast(workText('deleted'));
  }
  // Renaming happens where the name stands: the title in the top bar becomes a field (Enter keeps, Esc leaves it).
  // Where the title pill is not shown, the small window is still used.
  function renameDialog(){
    if(!root||home||!current())return;
    const pill=root.querySelector('[data-cwb-pill]');
    if(!pill||!pill.getClientRects().length||root.querySelector('.cwb-rename')){const dialog=root.querySelector('[data-work-rename]');if(!dialog)return;const input=dialog.querySelector('input');input.value=current().title;dialog.showModal();input.focus();input.select();return;}
    try{root.querySelector('[data-cwb-menu]')?.hidePopover?.();}catch{/* not open */}
    const own=lifecycle,work=current(),input=root.ownerDocument.createElement('input');
    input.className='cwb-rename';input.maxLength=160;input.value=work.title;input.setAttribute('aria-label',workText('name'));
    pill.style.display='none';pill.before(input);input.focus();input.select();
    let done=false;
    const end=keep=>{
      if(done)return;done=true;const value=input.value.trim().slice(0,160);input.remove();pill.style.removeProperty('display');
      if(!keep||!value||own!==lifecycle||current()!==work||value===work.title||blocked())return;
      if(!promoteDraft()){toast(serverError,{kind:'error'});return;}
      work.title=value;work.updatedAt=now();changed({work:true});void flush().catch(cause=>{if(own!==lifecycle)return;serverError=cause.message;notify();toast(cause.message,{kind:'error'});});
    };
    input.addEventListener('keydown',event=>{if(event.isComposing)return;if(event.key==='Enter'){event.preventDefault();end(true);}else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();end(false);}});
    input.addEventListener('blur',()=>end(true));
  }
  async function rename(){
    const dialog=root?.querySelector('[data-work-rename]'),input=dialog?.querySelector('input');
    if(blocked()||!input||!current())return;input.setCustomValidity(input.value.trim()? '':workText('invalidName'));if(!input.reportValidity())return;
    if(!promoteDraft())throw new Error(serverError);current().title=input.value.trim().slice(0,160);current().updatedAt=now();changed({work:true});dialog.close();await flush();
  }
  async function action(name,workId){
    if(name==='dismiss'){if(root.querySelector('[data-work-recovery]')?.open&&!error()){recoveredIds=[];writeCache();}for(const dialog of root.querySelectorAll('.composer-work-dialog[open]'))dialog.close();paint();return;}
    if(name==='save-status')return recoveryDialog();
    if(name==='retry')return recover();
    if(name==='save')return save();
    if(blocked()){toast(workText('busy'));return;}
    if(name==='open')return picker();
    if(name==='delete')return removeWork(workId);
    if(name==='rename')return renameDialog();
    if(name==='new')return createWork();
    if(name==='duplicate'){if(home||!current())return;return add(await duplicateSnapshot(copy(current().snapshot)),workText('copy',{title:current().title}));}
    if(name==='activate'||name==='choose'){if(await select(workId))root?.querySelector('[data-work-picker]')?.close();return;}
    if(name==='close'){
      if(draftWork?.id===workId){capture();if(draftWork){if(draftNeedsRecovery){toast(serverError,{kind:'error'});return;}const wasActive=draftActive;draftWork=null;draftActive=false;if(wasActive){const next=state.openIds.find(key=>key===state.activeId&&accepts(state.items.find(item=>item.id===key)))||state.openIds.find(key=>accepts(state.items.find(item=>item.id===key)));if(next)await select(next);else{home=true;appliedWorkId='';}}if(!current()&&onLastClose)await onLastClose();notify();return;}}
      capture();const index=state.openIds.indexOf(workId);if(index<0)return;
      const remaining=state.openIds.filter(key=>key!==workId);
      if(workId===state.activeId){if(remaining.length){const matching=remaining.filter(key=>accepts(state.items.find(item=>item.id===key))),next=matching[Math.min(index,matching.length-1)];if(home||!next){state.activeId=next||remaining[0];if(!next){home=true;appliedWorkId='';}}else if(!await select(next))return;}else state.activeId='';}
      state.openIds=state.openIds.filter(key=>key!==workId);
      // Closing a saved tab is durable even if its replacement editor cannot load.
      try{if(!current()&&onLastClose)await onLastClose();}finally{changed();}
    }
  }
  function showHome(){if(applying)return false;capture();home=true;explicitOpenPending=false;notify();return true;}
  function renderRecent({items=state.items,icon,disabled=blocked()}={}){return renderComposerRecentWorks({kind,items:items.filter(accepts),icon:icon||(['music','radio','voice'].includes(kind)?'music':kind==='image'?'image':'file-text'),disabled});}
  return {render,renderRecent,renderSaveButton,mount,unmount,capture,save,recover,getSaveStatus,paint,restoreLocal,flush,createWork,openWork:select,showHome,isHome:()=>home,isTransient:()=>draftActive,hasCurrent:()=>!home&&Boolean(current()),getActiveId:()=>home||!current()?'':current().id,getRevision:()=>revision,isAcknowledged:workId=>Boolean(committed?.state.items.some(item=>item.id===workId&&!composerWorkIsDeleted(item))),canCreateWork:()=>!blocked(),getRecentItems:()=>copy(composerRecentItems(state.items.filter(accepts))),getState:()=>copy(state)};
}
