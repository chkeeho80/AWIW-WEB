import { t } from './i18n.js';
import './locales/comfy-workspace.js';
import { createComfyLoraSend } from './comfy-lora-send.js';
import { createComfyPromptSend } from './comfy-prompt-send.js';
import { createComfyWorkflowTemplates } from './comfy-workflow-templates.js';
import { createComfyNodePack } from './comfy-node-pack.js';
import { createComfyExecution } from './comfy-execution.js';
import { createComfyWorkflowImport } from './comfy-workflow-import.js';
import { createComfyWorkflowCheck } from './comfy-workflow-check.js';
import { createComfyCanvasReload } from './comfy-canvas-reload.js';
const tr = (key, values) => t(`comfyCanvas.${key}`, values);
export function localCanvasUrl(value, parentOrigin) {
  const url = new URL(value), parent = new URL(parentOrigin);
  if (url.protocol !== 'http:' || !['127.0.0.1','localhost','[::1]'].includes(url.hostname) || url.username || url.password || url.search || url.hash || url.pathname !== '/' || url.origin === parent.origin) throw new Error(tr('unsupported'));
  // Use the same loopback name as AWIW so Comfy's own same-site check still applies.
  if (['127.0.0.1','localhost'].includes(parent.hostname) && ['127.0.0.1','localhost'].includes(url.hostname)) url.hostname = parent.hostname;
  if (url.origin === parent.origin) throw new Error(tr('unsupported'));
  return url.href;
}
export function createComfyWorkspace({api,esc,icon=()=>'',toast=()=>{},navigate=()=>{},onConnection=()=>{},onPrepareModels=()=>navigate('comfy','model-hub')}) {
  let host, environment, controller, generation=0, timer, connectionCheck=null, status='checking', error='', surface;
  const frames = new Map();
  const canvasReload=createComfyCanvasReload({onChange(frame,state,previous){
    if(frame!==frames.get(environment?.id)||!host)return;
    if(state?.phase!=='loading')bindFrame(frame);
    paintConnection();
    if(previous?.phase==='loading'||previous&&state===null)toast(tr(state?.phase==='failed'?'reloadFailed':state?.phase==='unconfirmed'?'reloadUnconfirmed':'reloaded'));
  }});
  const execution = createComfyExecution({esc});
  let reloadDialog=null, reloadOpener=null, reloadSequence=0;
  let resumeEnvironmentId=null;
  const loraSend=createComfyLoraSend({api,esc,icon});
  const promptSend=createComfyPromptSend({esc,toast});
  const workflowTemplates=createComfyWorkflowTemplates({esc,toast,onCheck:()=>check(),onNodes:()=>nodePack.ensureReady(),onModels:request=>{resumeEnvironmentId=environment?.id||null;onPrepareModels(request);},onUpdates:()=>{resumeEnvironmentId=environment?.id||null;navigate('comfy','updates');},onLauncher:()=>{resumeEnvironmentId=environment?.id||null;navigate('comfy','launcher');}});
  const nodePack=createComfyNodePack({api,esc,toast,onLauncher:()=>navigate('comfy','launcher'),onReload:()=>openReloadDialog(host?.querySelector('[data-canvas="reload"]')),onStatus:paintNodePack});
  const workflowImport=createComfyWorkflowImport({esc,toast,onNodes:()=>nodePack.open()});
  const workflowCheck=createComfyWorkflowCheck({api,esc,toast});
  function paintNodePack(value) {
    const button=host?.querySelector('[data-canvas="nodes"]');if(!button)return;
    const ready=value.runtime==='running'&&value.loaded===true&&['installed','existing','update-available'].includes(value.state);
    const label=value.state==='update-available'?'nodesUpdate':ready?'nodesReady':value.state==='missing'?'nodesInstall':value.loaded===false&&['installed','existing'].includes(value.state)?'nodesStart':'nodes';
    const text=button.querySelector('[data-canvas-nodes-label]');if(text)text.textContent=tr(label);
    button.title=tr(label);button.setAttribute('aria-label',tr(label));
    button.dataset.nodeState=value.state==='update-available'?'update-available':ready?'ready':value.state==='missing'?'missing':value.loaded===false?'unloaded':'unknown';
  }
  const route = action => `/environments/${encodeURIComponent(environment.id)}/${action}`;
  function render() {
    const actions=[['templates','templates','plus'],['workflow-check','workflowCheck','search'],['check','check','check'],['launcher','launcher','sliders-horizontal'],['reload','reload','rotate-ccw'],['fullscreen','fullscreen','square']];
    const actionMarkup=items=>items.map(([action,label,symbol])=>`<button type="button" class="button" data-canvas="${action}" title="${esc(tr(label))}" aria-label="${esc(tr(label))}" ${['reload','fullscreen'].includes(action)&&!frames.has(environment?.id)?'hidden':''}>${icon(symbol)}<span>${esc(tr(label))}</span></button>`).join('');
    return `<div class="comfy-canvas-toolbar"><span data-canvas-status role="status" class="comfy-canvas-connection" data-state="${status}" title="${esc(error||tr(status))}">${esc(error||tr(status==='ready'?'connectedShort':status))}</span><span data-canvas-timer></span><div class="comfy-canvas-actions"><div class="comfy-canvas-action-group" role="group" aria-label="${esc(tr('workflowTools'))}"><button type="button" class="button comfy-node-pack-trigger" data-canvas="nodes" data-node-state="unknown" title="${esc(tr('nodes'))}" aria-label="${esc(tr('nodes'))}">${icon('box')}<span data-canvas-nodes-label>${esc(tr('nodes'))}</span></button>${actionMarkup(actions.slice(0,2))}</div><div class="comfy-canvas-action-group comfy-canvas-view-tools" role="group" aria-label="${esc(tr('canvasTools'))}">${actionMarkup(actions.slice(2))}</div></div></div><div data-canvas-workflow-import></div><div data-canvas-lora></div>`;
  }
  function paint() {
    if(!host?.isConnected)return;
    host.innerHTML=render()+'<div data-canvas-prompt></div><div data-canvas-templates></div><div data-canvas-nodes></div><div data-canvas-execution></div>';
  }
  function paintConnection() {
    workflowImport.setAvailability(status);
    workflowTemplates.setAvailability(status);
    const frame=frames.get(environment?.id),reload=canvasReload.state(frame);
    const displayState=reload?.phase==='loading'?'reloading':reload?.phase==='unconfirmed'?'reloadUnconfirmed':reload?.phase==='failed'?'reloadFailed':status;
    const message=reload?tr(displayState):error||tr(status==='ready'?'connectedShort':status);
    const node=host?.querySelector('[data-canvas-status]');
    if(node){node.textContent=message;node.className='comfy-canvas-connection';node.dataset.state=reload?displayState:error?'offline':status;node.title=message;}
    for(const action of ['reload','fullscreen']){const button=host?.querySelector(`[data-canvas="${action}"]`);if(button){button.hidden=!frame;if(action==='reload')button.disabled=reload?.phase==='loading';}}
  }
  function bindFrame(frame) {
    const readyFrame=canvasReload.state(frame)?.phase==='loading'?null:frame;
    loraSend.setFrame(readyFrame);promptSend.setFrame(readyFrame);workflowTemplates.setFrame(readyFrame);execution.setFrame(readyFrame);workflowImport.setFrame(readyFrame);
  }
  function closeReloadDialog({restoreFocus=true}={}) {
    reloadDialog?.close?.();reloadDialog?.remove();reloadDialog=null;
    if(restoreFocus)reloadOpener?.focus?.();reloadOpener=null;
  }
  function openReloadDialog(opener) {
    const frame=frames.get(environment?.id);
    if(!frame||canvasReload.state(frame)?.phase==='loading')return;
    if(reloadDialog){reloadDialog.focus?.();return;}
    reloadOpener=opener;
    reloadDialog=document.createElement('dialog');reloadDialog.className='comfy-canvas-reload-dialog';
    reloadDialog.dataset.canvasReloadDialog='';reloadDialog.setAttribute('aria-labelledby','comfy-canvas-reload-title');
    reloadDialog.setAttribute('aria-describedby','comfy-canvas-reload-help');
    reloadDialog.innerHTML=`<h2 id="comfy-canvas-reload-title">${esc(tr('reload'))}</h2><p id="comfy-canvas-reload-help">${esc(tr('reloadConfirm'))}</p><p>${esc(tr('reloadConfirmNative'))}</p><footer><button type="button" class="button" data-canvas="cancel-reload" autofocus>${esc(tr('cancelReload'))}</button><button type="button" class="button primary" data-canvas="confirm-reload">${esc(tr('reload'))}</button></footer>`;
    host.append(reloadDialog);
    reloadDialog.addEventListener('cancel',event=>{event.preventDefault();closeReloadDialog();});
    reloadDialog.showModal?.();
  }
  function reloadFrame() {
    if(!reloadDialog)return;
    const frame=frames.get(environment?.id);closeReloadDialog();
    if(!frame||canvasReload.state(frame)?.phase==='loading')return;
    const url=new URL(frame.dataset.source);
    // Force a document navigation even if Comfy retained a workflow hash.
    // Its extension scripts are separately served with Cache-Control: no-store.
    url.searchParams.set('awiw_reload',`${Date.now()}-${++reloadSequence}`);
    canvasReload.begin(frame,url.href);
    bindFrame(frame);paintConnection();
  }
  function showFrame(url) {
    if (!surface) {
      surface=document.createElement('section'); surface.className='comfy-canvas-surface'; surface.setAttribute('aria-label',tr('title'));
      // This stable sibling survives app route rendering; an iframe must not be
      // removed and reinserted when a user merely visits another AWIW category.
      document.getElementById('workspace-content').insertAdjacentElement('afterend',surface);
    }
    let frame=frames.get(environment.id);
    if(frame && frame.dataset.source!==url) { canvasReload.forget(frame);frame.remove(); frames.delete(environment.id); frame=null; }
    if(!frame) {
      frame=document.createElement('iframe'); frame.className='comfy-native-canvas'; frame.title=tr('title'); frame.allowFullscreen=true; frame.referrerPolicy='origin'; frame.dataset.source=url; frame.src=url;
      canvasReload.track(frame);
      surface.append(frame); frames.set(environment.id,frame);
    }
    for(const [id,item] of frames) item.hidden=id!==environment.id;
    surface.hidden=false;
    canvasReload.activate(frame);
    bindFrame(frame);
  }
  function check() {
    if(!environment || !host) return Promise.resolve(environment?'offline':'noEnvironment');
    if(connectionCheck)return connectionCheck;
    const own=generation;
    const pending=(async()=>{try {
      if(environment.hasToken) throw new Error(tr('unsupported'));
      const url=localCanvasUrl(environment.url,location.origin);
      const checked=await api(route('check'),{});
      if(own!==generation) return 'checking';
      onConnection(checked);
      if(checked.connection!=='connected') throw new Error(tr('offline'));
      status='ready'; error=''; showFrame(url); paintConnection();
    } catch(e) { if(own===generation && e.name!=='AbortError') { status=e.message===tr('unsupported')?'unsupported':frames.has(environment.id)?'stale':'offline'; error=status==='unsupported'?e.message:''; paintConnection(); } }
    return own===generation?status:'checking';})();
    connectionCheck=pending;
    void pending.finally(()=>{if(connectionCheck===pending)connectionCheck=null;});
    return pending;
  }
  function unmount() { closeReloadDialog({restoreFocus:false});canvasReload.suspend();workflowCheck.unmount();loraSend.unmount(); promptSend.unmount(); workflowTemplates.unmount(); nodePack.unmount(); execution.unmount(); workflowImport.unmount(); generation++; controller?.abort(); clearInterval(timer); host=null; connectionCheck=null; if(surface)surface.hidden=true; if(typeof document!=='undefined')document.body?.classList.remove('comfy-native-page'); }
  function mount(element,{environment:next}) {
    unmount(); host=element; environment=next; controller=new AbortController(); status=environment?'checking':'noEnvironment'; error=''; document.body.classList.add('comfy-native-page');
    if(surface && frames.has(environment?.id)) { for(const [id,frame] of frames)frame.hidden=id!==environment.id; surface.hidden=false; }
    paint();
    workflowCheck.mount(host,{environment});
    execution.mount(host.querySelector('[data-canvas-execution]'),{timerHost:host.querySelector('[data-canvas-timer]')});
    workflowImport.mount(host.querySelector('[data-canvas-workflow-import]'));
    workflowImport.setAvailability(status);
    loraSend.mount(host.querySelector('[data-canvas-lora]'),environment);
    promptSend.mount(host.querySelector('[data-canvas-prompt]'));
    if(resumeEnvironmentId&&resumeEnvironmentId!==environment?.id){workflowTemplates.clearResume();resumeEnvironmentId=null;}
    workflowTemplates.mount(host.querySelector('[data-canvas-templates]'));
    workflowTemplates.setAvailability(status);
    nodePack.mount(host.querySelector('[data-canvas-nodes]'),{environment});
    if(frames.has(environment?.id)){canvasReload.activate(frames.get(environment.id));bindFrame(frames.get(environment.id));paintConnection();}
    host.addEventListener('click',async event=>{
      const action=event.target.closest('[data-canvas]')?.dataset.canvas; if(!action)return;
      if(action==='nodes') {nodePack.open();return;}
      if(action==='workflow-check') {workflowCheck.open(event.target.closest('[data-canvas]'));return;}
      if(action==='templates') {
        const own=generation,ready=await check();
        if(own!==generation)return;
        if(ready!=='ready'){workflowTemplates.open();return;}
        if(await nodePack.ensureReady()&&own===generation)workflowTemplates.open();
        return;
      }
      if(action==='launcher') {navigate('comfy','launcher');return;}
      if(action==='check') {void check();void nodePack.refresh();return;}
      if(action==='reload') {openReloadDialog(event.target.closest('[data-canvas]'));return;}
      if(action==='cancel-reload') {closeReloadDialog();return;}
      if(action==='confirm-reload') {reloadFrame();return;}
      if(action==='fullscreen') {surface?.requestFullscreen?.().catch(e=>toast(e.message));return;}
    },{signal:controller.signal});
    document.addEventListener?.('visibilitychange',()=>{if(!document.hidden){void check();}},{signal:controller.signal});
    if(!document.hidden){void check();}
    timer=setInterval(()=>{if(!document.hidden)void check();},10000);
    timer?.unref?.();
  }
  return {render,mount,unmount,openNodePack(){return nodePack.open();},openPrompt(data){return promptSend.open(data);},openLora(data){loraSend.open(data);},openWorkflow(data){return workflowImport.open(data);},openMetadataWorkflow(data){resumeEnvironmentId=null;return workflowTemplates.openFromMetadata(data);},getMetadataWorkflowResume(){const info=workflowTemplates.getResumeInfo();return info?{...info,environmentId:resumeEnvironmentId}:null;},clearMetadataWorkflowResume(){workflowTemplates.clearResume();resumeEnvironmentId=null;},forget(id){if(resumeEnvironmentId===id){workflowTemplates.clearResume();resumeEnvironmentId=null;}const frame=frames.get(id);if(frame)canvasReload.forget(frame);frame?.remove();frames.delete(id);}};
}
