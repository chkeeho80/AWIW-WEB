import { t } from '../shared/i18n.js';
import { loadPart } from './lazy-workspace.js';
import './locales/comfy-node-pack.js';

const tr=(key,values)=>t(`comfyNodePack.${key}`,values);
const emptyStatus=()=>({state:'unknown',canInstall:false,canUpdate:false,runtime:'unknown',loaded:null});
const isReady=status=>['installed','existing','update-available'].includes(status?.state)&&status.runtime==='running'&&status.loaded===true;

export function createComfyNodePack({api,esc,toast=()=>{},onLauncher=()=>{},onReload=()=>{},onStatus=()=>{},loadGuide=()=>loadPart(()=>import('./comfy-node-guide.js'))}={}) {
  let host=null,environment=null,dialog=null,opener=null,events=null,epoch=0;
  let current=emptyStatus(),phase='idle',error='',errorDetail='',pending=null,review=null,guide=null,guidePending=false;
  const environmentId=()=>typeof environment==='string'?environment:environment?.id;
  const route=()=>`/environments/${encodeURIComponent(environmentId())}/node-pack`;
  const busy=()=>phase!=='idle';
  const mutating=()=>phase==='installing'||phase==='updating';
  const canInstall=()=>current.state==='missing'&&current.canInstall===true&&current.runtime==='stopped';
  const canUpdate=()=>current.state==='update-available'&&current.canUpdate===true&&current.runtime==='stopped';
  const button=(action,label,{primary=false,disabled=false}={})=>`<button type="button" class="button${primary?' primary':''}" data-node-pack="${action}" ${disabled?'disabled':''}>${esc(tr(label))}</button>`;
  function publish(){onStatus({...current,checking:phase==='checking',installing:phase==='installing',updating:phase==='updating'});}
  function accept(data){
    if(!data||!['missing','installed','existing','update-available','unavailable'].includes(data.state)||typeof data.canInstall!=='boolean'||(data.canUpdate!=null&&typeof data.canUpdate!=='boolean')||!['running','stopped','unknown'].includes(data.runtime)||![true,false,null].includes(data.loaded))throw new Error(tr('invalidStatus'));
    for(const key of ['targetPath','bundleVersion','installedVersion','bundleId','reason','backupPath'])if(data[key]!=null&&typeof data[key]!=='string')throw new Error(tr('invalidStatus'));
    current={state:data.state,canInstall:data.canInstall,canUpdate:data.canUpdate===true,runtime:data.runtime,loaded:data.loaded,
      targetPath:data.targetPath||'',bundleVersion:data.bundleVersion||'',installedVersion:data.installedVersion||'',bundleId:data.bundleId||'',reason:data.reason||'',backupPath:data.backupPath||''};
  }
  function helpKey(){
    if(current.state==='update-available')return current.runtime==='running'?'updateStopFirst':current.runtime==='unknown'?'updateRuntimeUnknown':canUpdate()?'updateHelp':'updateBlocked';
    if(current.state==='missing')return current.runtime==='running'?'stopFirst':current.runtime==='stopped'?'installHelp':'runtimeUnknown';
    if(current.state==='existing')return isReady(current)?'existingReady':current.runtime==='stopped'?'existingStopped':current.loaded===null||current.runtime==='unknown'?'existingUnknown':'existingUnloaded';
    if(current.state==='installed')return isReady(current)?'readyHelp':current.runtime==='stopped'?'startHelp':current.loaded===null||current.runtime==='unknown'?'loadUnknown':'restartHelp';
    return current.state==='unavailable'?'unavailableHelp':'unknownHelp';
  }
  function paint(){
    if(!dialog)return;
    const ready=isReady(current),checking=phase==='checking',installing=phase==='installing';
    const stateKey=current.state==='update-available'?'updateAvailable':ready?'ready':current.state==='installed'&&(current.loaded===null||current.runtime==='unknown')?'loadUnknownTitle':current.state;
    const showLauncher=!!environmentId()&&(!ready||current.state==='update-available')&&current.state!=='unavailable'&&!review;
    dialog.innerHTML=`<header><div><h2 id="comfy-node-pack-title">${esc(tr('title'))}</h2><p>${esc(tr('intro'))}</p>${button('guide','guide',{disabled:mutating()||guidePending})}</div>${button('close','close',{disabled:mutating()})}</header>
      <div class="comfy-node-pack-body">
        <p class="comfy-node-pack-state" data-state="${current.state==='update-available'?'update-available':ready?'ready':current.state}" role="status">${esc(tr(phase==='updating'?'updating':phase==='reviewing'?'reviewing':installing?'installing':checking?'checking':stateKey))}</p>
        <p class="comfy-node-pack-help">${esc(!environmentId()?tr('noEnvironment'):tr(helpKey()))}</p>
        ${review?reviewView():current.targetPath?`<dl class="comfy-node-pack-facts"><div><dt>${esc(tr('target'))}</dt><dd>${esc(current.targetPath)}</dd></div>${current.installedVersion?`<div><dt>${esc(tr('installedVersion'))}</dt><dd>${esc(current.installedVersion)}</dd></div>`:''}${current.bundleVersion?`<div><dt>${esc(tr('version'))}</dt><dd>${esc(current.bundleVersion)}</dd></div>`:''}${current.backupPath?`<div><dt>${esc(tr('backupSaved'))}</dt><dd>${esc(current.backupPath)}</dd></div>`:''}</dl>`:''}
        ${current.reason?`<p class="comfy-node-pack-detail">${esc(current.reason)}</p>`:''}
        ${error?`<div class="comfy-node-pack-error" role="alert"><p>${esc(error)}</p>${errorDetail?`<p class="comfy-node-pack-detail">${esc(errorDetail)}</p>`:''}</div>`:''}
      </div><footer>${review?button('back','back',{disabled:busy()}):button('refresh','refresh',{disabled:busy()||!environmentId()})}<span class="comfy-node-pack-spacer"></span>
        ${showLauncher?button('launcher','launcher',{disabled:mutating(),primary:!canInstall()&&!canUpdate()}):''}
        ${ready&&current.state!=='update-available'?button('reload','reload',{disabled:busy()}):''}
        ${current.state==='missing'?button('install','install',{primary:true,disabled:busy()||!canInstall()}):''}
        ${current.state==='update-available'?review?button('update','update',{primary:true,disabled:busy()||!canUpdate()||Date.parse(review.expiresAt)<=Date.now()}):button('preview','preview',{primary:true,disabled:busy()||!canUpdate()}):''}
      </footer>`;
  }
  function reviewView(){
    return `<section class="comfy-node-pack-review"><h3>${esc(tr('reviewTitle'))}</h3><dl class="comfy-node-pack-facts"><div><dt>${esc(tr('versionChange'))}</dt><dd>${esc(review.fromVersion)} → ${esc(review.toVersion)}</dd></div><div><dt>${esc(tr('target'))}</dt><dd>${esc(review.targetPath)}</dd></div><div><dt>${esc(tr('backupRoot'))}</dt><dd>${esc(review.backupRoot)}</dd></div></dl><p class="comfy-node-pack-detail">${esc(tr('backupHelp'))}</p><div class="comfy-node-pack-file-groups">${['changedFiles','addedFiles','removedFiles','preservedFiles'].map(key=>`<details><summary>${esc(tr(key))}<strong>${review[key].length}</strong></summary>${review[key].length?`<ul>${review[key].map(file=>`<li>${esc(file)}</li>`).join('')}</ul>`:`<p>${esc(tr('noFiles'))}</p>`}</details>`).join('')}</div><p class="comfy-node-pack-detail">${esc(tr('reviewHelp'))}</p></section>`;
  }
  function acceptReview(data){
    if(!data||!['reviewId','fromVersion','toVersion','targetPath','backupRoot','expiresAt'].every(key=>typeof data[key]==='string'&&data[key])||!Number.isFinite(Date.parse(data.expiresAt))||Date.parse(data.expiresAt)<=Date.now()||!['changedFiles','addedFiles','removedFiles','preservedFiles'].every(key=>Array.isArray(data[key])&&data[key].every(value=>typeof value==='string')))throw new Error(tr('invalidReview'));
    review=data;
  }
  function close({restoreFocus=true}={}){
    dialog?.close?.();dialog?.remove();dialog=null;review=null;
    if(restoreFocus&&opener?.isConnected)opener.focus?.();opener=null;
  }
  function open({check=true}={}){
    if(!host?.isConnected)return;
    if(!dialog){
      opener=document.activeElement;dialog=document.createElement('dialog');dialog.className='comfy-node-pack-dialog';
      dialog.setAttribute('aria-labelledby','comfy-node-pack-title');host.append(dialog);
      dialog.addEventListener('cancel',event=>{event.preventDefault();if(!mutating())close();});
      paint();dialog.showModal?.();
    }else dialog.focus?.();
    if(check&&!busy())void refresh();
  }
  async function refresh(){
    if(!host?.isConnected)return null;
    if(pending)return pending;
    if(!environmentId()){current=emptyStatus();error='';errorDetail='';phase='idle';publish();paint();return current;}
    const own=epoch,url=route();phase='checking';error='';errorDetail='';review=null;publish();paint();
    const request=(async()=>{
      try{
        const data=await Promise.resolve().then(()=>api(url));if(own!==epoch)return null;
        accept(data);return {...current};
      }catch(failure){
        if(own!==epoch)return null;
        current=emptyStatus();error=tr('checkFailed');errorDetail=failure?.message||'';return {...current};
      }finally{if(own===epoch){phase='idle';pending=null;publish();paint();}}
    })();
    pending=request;return request;
  }
  async function install(){
    if(busy()||!canInstall()||!environmentId()||!host?.isConnected)return false;
    const own=epoch,url=route();phase='installing';error='';errorDetail='';publish();paint();
    const request=(async()=>{
      try{
        const data=await Promise.resolve().then(()=>api(`${url}/install`,{}));if(own!==epoch)return false;
        accept(data);
        if(current.state!=='installed')throw new Error(tr('installUnconfirmed'));
        toast(tr('installedToast'));return true;
      }catch(failure){
        if(own!==epoch)return false;
        current=emptyStatus();error=tr('installFailed');errorDetail=failure?.message||'';return false;
      }finally{if(own===epoch){phase='idle';pending=null;publish();paint();}}
    })();
    pending=request;return request;
  }
  async function preview(){
    if(busy()||!canUpdate()||!environmentId()||!host?.isConnected||!dialog)return false;
    const own=epoch,url=route(),opened=dialog;phase='reviewing';error='';errorDetail='';review=null;publish();paint();
    const request=(async()=>{try{const data=await Promise.resolve().then(()=>api(`${url}/update/preview`,{}));if(own!==epoch||dialog!==opened)return false;acceptReview(data);return true;}catch(failure){if(own!==epoch||dialog!==opened)return false;current=emptyStatus();error=tr('reviewFailed');errorDetail=failure?.message||'';return false;}finally{if(own===epoch){phase='idle';pending=null;publish();paint();}}})();pending=request;return request;
  }
  async function update(){
    if(busy()||!review||!canUpdate()||!environmentId()||!host?.isConnected||!dialog)return false;
    if(Date.parse(review.expiresAt)<=Date.now()){review=null;error=tr('reviewExpired');paint();return false;}
    const own=epoch,url=route(),reviewId=review.reviewId;phase='updating';error='';errorDetail='';publish();paint();
    const request=(async()=>{try{const data=await Promise.resolve().then(()=>api(`${url}/update`,{reviewId}));if(own!==epoch)return false;accept(data);if(data.updatedNow!==true||current.state!=='installed')throw new Error(tr('updateUnconfirmed'));review=null;toast(tr('updatedToast'));return true;}catch(failure){if(own!==epoch)return false;review=null;current=emptyStatus();error=tr('updateFailed');errorDetail=failure?.message||'';return false;}finally{if(own===epoch){phase='idle';pending=null;publish();paint();}}})();pending=request;return request;
  }
  async function openGuide(){
    if(mutating()||guidePending||!host?.isConnected)return;const own=epoch,opened=dialog;guidePending=true;paint();
    try{if(!guide){const module=await loadGuide();if(own!==epoch)return;guide=module.createComfyNodeGuide();}if(own===epoch&&host?.isConnected&&dialog===opened){guidePending=false;paint();dialog?.querySelector('[data-node-pack="guide"]')?.focus();guide.open();}}catch(failure){if(own===epoch&&!failure?.outdated)toast(tr('guideFailed'));}finally{if(own===epoch&&guidePending){guidePending=false;paint();}}
  }
  async function ensureReady(){
    const own=epoch;await refresh();
    if(own!==epoch||!host?.isConnected)return false;
    if(isReady(current))return true;
    open({check:false});return false;
  }
  function setEnvironment(next){
    const id=typeof next==='string'?next:next?.id;
    if(id===environmentId()){environment=next;return;}
    epoch++;pending=null;guidePending=false;guide?.close();environment=next;current=emptyStatus();phase='idle';error='';errorDetail='';close({restoreFocus:false});publish();
    if(host?.isConnected)void refresh();
  }
  function unmount(){
    epoch++;events?.abort();events=null;pending=null;guidePending=false;guide?.close();close({restoreFocus:false});host=null;environment=null;current=emptyStatus();phase='idle';error='';errorDetail='';
  }
  function mount(element,{environment:next=null}={}){
    unmount();host=element;environment=next;events=new AbortController();publish();
    host?.addEventListener('click',event=>{
      const action=event.target.closest('[data-node-pack]')?.dataset.nodePack;
      if(action==='close'&&!mutating())close();
      if(action==='refresh'&&!busy())void refresh();
      if(action==='install')void install();
      if(action==='preview')void preview();
      if(action==='update')void update();
      if(action==='back'&&!busy()){review=null;paint();}
      if(action==='guide')void openGuide();
      if(action==='launcher'&&!mutating()){const selected=environment;close();onLauncher(selected);}
      if(action==='reload'&&!busy()&&isReady(current)){close();onReload();}
    },{signal:events.signal});
    void refresh();
  }
  return {mount,unmount,setEnvironment,refresh,open,openGuide,ensureReady,get status(){return {...current,checking:phase==='checking',installing:phase==='installing',updating:phase==='updating'};}};
}
