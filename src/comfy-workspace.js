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
import { createImageEditSourcePicker } from './image-edit-source-picker.js';
import { createMetadataWorkflowDraft } from './comfy-metadata-workflow.js';
import { relatedModelTarget } from './related-assets.js';
import { createComposerLoraPicker } from './composer-lora-picker.js';
const tr = (key, values) => t(`comfyCanvas.${key}`, values);
export function localCanvasUrl(value, parentOrigin) {
  const url = new URL(value), parent = new URL(parentOrigin);
  if (url.protocol !== 'http:' || !['127.0.0.1','localhost','[::1]'].includes(url.hostname) || url.username || url.password || url.search || url.hash || url.pathname !== '/' || url.origin === parent.origin) throw new Error(tr('unsupported'));
  // Use the same loopback name as AWIW so Comfy's own same-site check still applies.
  if (['127.0.0.1','localhost'].includes(parent.hostname) && ['127.0.0.1','localhost'].includes(url.hostname)) url.hostname = parent.hostname;
  if (url.origin === parent.origin) throw new Error(tr('unsupported'));
  return url.href;
}
export function createComfyWorkspace({api,esc,icon=()=>'',toast=()=>{},navigate=()=>{},getHeaderHost=()=>null,onConnection=()=>{},onPrepareModels=()=>navigate('comfy','model-hub')}) {
  let host, environment, controller, generation=0, timer, connectionCheck=null, status='checking', error='', surface, lookingUntil=0, starting=false, startTimer=null, startNote='', startError='', usualStart=0, startWith=null, startWithFor='';
  const frames = new Map();
  const checkedWorkflows=new Map();let headerHost=null,toolsCollapsed=false;
  const canvasReload=createComfyCanvasReload({onChange(frame,state,previous){
    if(frame!==frames.get(environment?.id)||!host)return;
    if(state?.phase!=='loading')bindFrame(frame);
    paintConnection();
    if(previous?.phase==='loading'||previous&&state===null)toast(tr(state?.phase==='failed'?'reloadFailed':state?.phase==='unconfirmed'?'reloadUnconfirmed':'reloaded'));
  }});
  const execution = createComfyExecution({esc});
  let reloadDialog=null, reloadOpener=null, reloadSequence=0;
  /* From a picture: the shared asset explorer window, the same one every other screen opens. The chosen picture's stored workflow opens; with none, one is drafted from its recorded prompt and settings. */
  let pickerHost=null;
  const picturePicker=createImageEditSourcePicker({icon,escapeHtml:esc,assetsOnly:true,workflowFilter:'present',dialogContainer:()=>globalThis.document?.body,getMessage:key=>({useThis:tr('pictureUse'),assetsDescription:tr('pictureHelp')})[key],onChoose:async value=>{
    const id=value?.assetId;if(!id)return false;
    const response=await fetch('/api/gallery/images/'+encodeURIComponent(id),{headers:{Accept:'application/json'}});if(!response.ok)return false;
    const d=await response.json(),m=d?.metadata||{},original=d?.originalMetadata||m;
    if(m.workflow||m.promptGraph)return workflowImport.open({name:d.name,workflow:m.workflow||m.promptGraph,format:m.workflow?'comfy-ui':'comfy-api',source:{type:'gallery',id:d.id}})!==false;
    if(m.positive||m.negative||original.parameters?.length||(d.generationReferences||original.references)?.length){resumeEnvironmentId=null;return workflowTemplates.openFromMetadata(createMetadataWorkflowDraft(d,{models:[...new Set((d.relations||[]).map(relation=>relatedModelTarget(relation).local?.id).filter(Boolean))]}))!==false;}
    toast(tr('pictureNoInfo'));return null;
  }});
  let resumeEnvironmentId=null;
  const loraSend=createComfyLoraSend({api,esc,icon});
  const promptSend=createComfyPromptSend({esc,toast});
  /* LoRAs for a new workflow are chosen in the same dial Create > Image opens. */
  let loraPick=null;
  const loraDial=createComposerLoraPicker({escapeHtml:esc,getSelectedNames:()=>loraPick?.selected()||[],onAdd:row=>loraPick?.add(row)});
  const workflowTemplates=createComfyWorkflowTemplates({esc,toast,onPickLora:request=>{if(!environment?.id||!globalThis.document?.body)return;loraPick=request;loraDial.open({host:globalThis.document.body,environmentId:environment.id,files:request.files,model:request.model});},onCheck:()=>check(),onNodes:()=>nodePack.ensureReady(),onModels:request=>{resumeEnvironmentId=environment?.id||null;onPrepareModels(request);},onUpdates:()=>{resumeEnvironmentId=environment?.id||null;navigate('comfy','updates');},onLauncher:()=>{resumeEnvironmentId=environment?.id||null;navigate('comfy','launcher');}});
  const nodePack=createComfyNodePack({api,esc,toast,onLauncher:()=>navigate('comfy','launcher'),onReload:()=>openReloadDialog(host?.querySelector('[data-canvas="reload"]')),onStatus:paintNodePack});
  const workflowImport=createComfyWorkflowImport({esc,toast,onNodes:()=>nodePack.open()});
  const workflowCheck=createComfyWorkflowCheck({api,esc,toast,onResult(report,environmentId){checkedWorkflows.set(environmentId,structuredClone(report));paintInspector();}});
  function paintNodePack(value) {
    const button=headerHost?.querySelector('[data-canvas="nodes"]')||host?.querySelector('[data-canvas="nodes"]');if(!button)return;
    const ready=value.runtime==='running'&&value.loaded===true&&['installed','existing','update-available'].includes(value.state);
    const label=value.state==='update-available'?'nodesUpdate':ready?'nodesReady':value.state==='missing'?'nodesInstall':value.loaded===false&&['installed','existing'].includes(value.state)?'nodesStart':'nodes';
    const text=button.querySelector('[data-canvas-nodes-label]');if(text)text.textContent=tr(label);
    button.title=tr(label);button.setAttribute('aria-label',tr(label));
    button.dataset.nodeState=value.state==='update-available'?'update-available':ready?'ready':value.state==='missing'?'missing':value.loaded===false?'unloaded':'unknown';
    paintInspector();
  }
  const route = action => `/environments/${encodeURIComponent(environment.id)}/${action}`;
  function render() {
    const actions=[['reload','reload','rotate-ccw'],['fullscreen','fullscreen','square']];
    const actionMarkup=items=>items.map(([action,label,symbol])=>`<button type="button" class="button" data-canvas="${action}" title="${esc(tr(label))}" aria-label="${esc(tr(label))}" ${['reload','fullscreen'].includes(action)&&!frames.has(environment?.id)?'hidden':''}>${icon(symbol)}</button>`).join('');
    return `<div class="comfy-canvas-toolbar"><button type="button" class="button comfy-node-pack-trigger" data-canvas="nodes" data-node-state="unknown" title="${esc(tr('nodes'))}" aria-label="${esc(tr('nodes'))}">${icon('box')}<span data-canvas-nodes-label>${esc(tr('nodes'))}</span></button><span data-canvas-status role="status" class="comfy-canvas-connection" data-state="${status}" title="${esc(error||tr(status))}"><span class="comfy-status-text">${esc(error||tr(status==='ready'?'connectedShort':status))}</span></span><span data-canvas-timer></span><div class="comfy-canvas-actions" role="group" aria-label="${esc(tr('canvasTools'))}">${actionMarkup(actions)}</div></div><div data-canvas-workflow-import></div><div data-canvas-lora></div>`;
  }
  function ensureSurface(){
    if(!surface){surface=document.createElement('section');surface.className='comfy-canvas-surface';surface.setAttribute('aria-label',tr('title'));document.getElementById('workspace-content').insertAdjacentElement('afterend',surface);}
    if(!surface.querySelector('[data-canvas-tools]'))surface.insertAdjacentHTML('beforeend',`<div class="comfy-canvas-offline" data-canvas-offline><svg class="cw-off-art" viewBox="0 0 1180 620" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><g class="cw-node"><rect x="70" y="120" width="260" height="170" rx="14"/><path d="M88 150h109"/><path class="cw-row" d="M88 182h177"/><path class="cw-row" d="M88 208h130"/><path class="cw-row" d="M88 234h177"/></g><g class="cw-node"><rect x="430" y="60" width="260" height="190" rx="14"/><path d="M448 90h109"/><path class="cw-row" d="M448 122h177"/><path class="cw-row" d="M448 148h130"/><path class="cw-row" d="M448 174h177"/><path class="cw-row" d="M448 200h130"/></g><g class="cw-node"><rect x="430" y="340" width="260" height="160" rx="14"/><path d="M448 370h109"/><path class="cw-row" d="M448 402h177"/><path class="cw-row" d="M448 428h130"/><path class="cw-row" d="M448 454h177"/></g><g class="cw-node"><rect x="810" y="180" width="300" height="250" rx="14"/><path d="M828 210h126"/><rect class="cw-pic" x="828" y="232" width="264" height="180" rx="8"/></g><path class="cw-wire" d="M330 190C380 190 380 150 430 150"/><path class="cw-wire" d="M330 230C380 230 380 420 430 420"/><path class="cw-wire" d="M690 150C750 150 750 270 810 270"/><path class="cw-wire" d="M690 420C750 420 750 330 810 330"/><path class="cw-light" style="--i:0" pathLength="100" d="M330 190C380 190 380 150 430 150"/><path class="cw-light" style="--i:1" pathLength="100" d="M330 230C380 230 380 420 430 420"/><path class="cw-light" style="--i:2" pathLength="100" d="M690 150C750 150 750 270 810 270"/><path class="cw-light" style="--i:3" pathLength="100" d="M690 420C750 420 750 330 810 330"/></svg><div class="cw-off-words"><h2 data-canvas-off-title>${esc(tr('offTitle'))}</h2><p class="cw-off-body" data-canvas-off-body>${esc(tr('offBody'))}</p><p class="cw-off-note" data-canvas-offline-message role="status"></p><div class="cw-off-go"><button type="button" class="button primary" data-canvas="start">${esc(tr('offGo'))}</button><button type="button" class="button" data-canvas="launcher">${esc(tr('offLauncher'))}</button></div><p class="cw-off-with" data-canvas-off-with></p></div></div><aside class="comfy-workflow-sidebar comfy-dock" data-canvas-tools aria-label="${esc(tr('workflowTools'))}"><button type="button" class="comfy-dock-env" data-canvas="launcher" title="${esc(tr('launcher'))}"><span data-dock-env></span></button><span class="comfy-dock-status" data-dock-toolbar></span><nav><button type="button" class="comfy-dock-go" data-canvas="templates">${esc(tr('dockNew'))}</button><button type="button" data-canvas="images">${esc(tr('dockFromImage'))}</button><button type="button" data-canvas="workflow-check">${esc(tr('workflowCheck'))}</button><button type="button" data-canvas="guide">${esc(tr('dockGuide'))}</button></nav><details class="comfy-dock-more"><summary title="${esc(tr('dockMore'))}" aria-label="${esc(tr('dockMore'))}"><span aria-hidden="true">⋯</span></summary><div class="comfy-workflow-tools-body"><section data-canvas-last-check></section><section data-canvas-node-info></section><section class="comfy-side-execution"><h3>${esc(tr('environmentExecutions'))}</h3><div data-canvas-side-execution></div></section></div></details><button type="button" class="comfy-dock-fold" data-canvas="toggle-tools" aria-expanded="true" aria-label="${esc(tr('collapseTools'))}" title="${esc(tr('collapseTools'))}">${icon('chevron-down')||'⌄'}</button></aside>`);
    surface.dataset.toolsCollapsed=String(toolsCollapsed);surface.hidden=false;const name=surface.querySelector('[data-dock-env]');if(name)name.textContent=environment?.name||'';
  }
  function paintInspector(){
    if(!surface||!host)return;
    const report=checkedWorkflows.get(environment?.id),check=surface.querySelector('[data-canvas-last-check]');
    if(check){check.innerHTML=`<h3>${esc(tr('lastCheck'))}</h3>${report?`<span class="status-pill ${report.valid?'success':''}">${esc(tr(report.valid?'checkValid':'checkInvalid'))}</span><p>${esc(tr('checkCounts',{nodes:report.nodeCount,errors:report.errors?.length||0,warnings:report.warnings?.length||0}))}</p>${[...(report.errors||[]),...(report.warnings||[])].slice(0,3).map(row=>`<p class="comfy-workflow-diagnostic">${esc(row.message)}</p>`).join('')}`:`<p class="muted">${esc(tr('noCheck'))}</p>`}<small>${esc(tr('checkScope'))}</small>`;}
    const info=surface.querySelector('[data-canvas-node-info]'),value=nodePack.status;
    if(info)info.innerHTML=`<h3>${esc(tr('nodes'))}</h3><dl><div><dt>${esc(tr('installedVersion'))}</dt><dd>${esc(value.installedVersion||'—')}</dd></div><div><dt>${esc(tr('bundledVersion'))}</dt><dd>${esc(value.bundleVersion||'—')}</dd></div></dl>${value.reason?`<p>${esc(value.reason)}</p>`:''}<button type="button" class="button" data-canvas="nodes">${esc(tr('reviewNodes'))}</button>`;
  }
  function paint() {
    if(!host?.isConnected)return;
    host.innerHTML=render()+'<div data-canvas-prompt></div><div data-canvas-templates></div><div data-canvas-nodes></div><div data-canvas-execution></div>';
    ensureSurface();
    headerHost=surface.querySelector('[data-dock-toolbar]')||headerHost;if(headerHost){const toolbar=host.querySelector('.comfy-canvas-toolbar');headerHost.replaceChildren(toolbar);}
  }
  function paintConnection() {
    workflowImport.setAvailability(status);
    workflowTemplates.setAvailability(status);
    const frame=frames.get(environment?.id),reload=canvasReload.state(frame);
    const displayState=reload?.phase==='loading'?'reloading':reload?.phase==='unconfirmed'?'reloadUnconfirmed':reload?.phase==='failed'?'reloadFailed':status;
    const message=reload?tr(displayState):error||tr(status==='ready'?'connectedShort':status);
    const node=headerHost?.querySelector('[data-canvas-status]')||host?.querySelector('[data-canvas-status]');
    if(node){const text=node.querySelector('.comfy-status-text');if(text)text.textContent=message;else node.textContent=message;node.setAttribute('aria-label',message);node.className='comfy-canvas-connection';node.dataset.state=reload?displayState:error?'offline':status;node.title=message;}
    for(const action of ['reload','fullscreen']){const button=headerHost?.querySelector(`[data-canvas="${action}"]`)||host?.querySelector(`[data-canvas="${action}"]`);if(button){button.hidden=!frame;if(action==='reload')button.disabled=reload?.phase==='loading';}}
    const offline=surface?.querySelector('[data-canvas-offline]');if(offline){offline.hidden=Boolean(frame);if(frame)stopStartWatch();else if(status==='offline'||starting)void learnStartWith();const withLine=offline.querySelector('[data-canvas-off-with]');if(withLine)withLine.textContent=startWith&&startWithFor===environment?.id?(startWith.name?tr(starting?'offWithNow':'offWith',{name:startWith.name}):tr(starting?'offWithPlainNow':'offWithPlain')):'';const looking=status==='checking'||Date.now()<lookingUntil;offline.dataset.state=starting?'starting':looking?'checking':status;const title=offline.querySelector('[data-canvas-off-title]'),body=offline.querySelector('[data-canvas-off-body]');if(title)title.textContent=tr(starting?'offStarting':'offTitle');if(body)body.textContent=starting?(usualStart?tr('offStartingUsual',{seconds:usualStart}):tr('offStartingBody')):tr('offBody');offline.querySelector('[data-canvas-offline-message]').textContent=starting?startNote:looking?tr('checking'):startError||error||'';}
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
    ensureSurface();
    let frame=frames.get(environment.id);
    if(frame && frame.dataset.source!==url) { canvasReload.forget(frame);frame.remove(); frames.delete(environment.id); frame=null; }
    if(!frame) {
      frame=document.createElement('iframe'); frame.className='comfy-native-canvas'; frame.title=tr('title'); frame.allowFullscreen=true; frame.referrerPolicy='origin'; frame.dataset.source=url; frame.src=url;
      canvasReload.track(frame);
      surface.insertBefore(frame,surface.querySelector('[data-canvas-tools]')); frames.set(environment.id,frame);
    }
    for(const [id,item] of frames) item.hidden=id!==environment.id;
    surface.hidden=false;
    canvasReload.activate(frame);
    bindFrame(frame);
  }
  async function learnStartWith(){
    const id=environment?.id;if(!id||!host||environment.hasToken||startWithFor===id)return;
    startWithFor=id;startWith=null;const own=generation;
    try{const options=await api(route('launch-options'));if(own!==generation||startWithFor!==id)return;startWith={name:String((options.presets||[]).find(preset=>preset.id===options.selectedPresetId)?.name||'')};paintConnection();}
    catch{if(startWithFor===id)startWithFor='';}
  }
  function stopStartWatch(){starting=false;clearInterval(startTimer);startTimer=null;}
  function watchStart(own,began=Date.now()){
    clearInterval(startTimer);let busy=false;
    const tick=async()=>{
      if(own!==generation||!starting){clearInterval(startTimer);return;}
      if(busy)return;busy=true;
      try{
        let snapshot=null;try{snapshot=await api(route('runtime'));}catch{/* the next look tries again */}
        if(own!==generation||!starting)return;
        const state=snapshot?.runtime?.state,line=String((snapshot?.logs?.entries||[]).filter(entry=>entry.stream!=='system').at(-1)?.text||'').replace(/\u001b\[[0-9;]*m/g,'').split(/\r?\n/).map(part=>part.replace(/^\s*\[(INFO|WARNING|PRE|START)\]\s*/i,'').trim()).filter(Boolean).at(-1)?.slice(0,90)||'';
        const times=(snapshot?.history||[]).filter(run=>run.readyAt&&run.startedAt).slice(0,9).map(run=>(Date.parse(run.readyAt)-Date.parse(run.startedAt))/1000).filter(value=>value>0).sort((a,b)=>a-b);
        if(times.length)usualStart=Math.round(times[Math.floor(times.length/2)]);
        const seconds=Math.round((Date.now()-began)/1000);
        startNote=tr('offSeconds',{seconds})+(line?' · '+line:'');
        if(state==='running'){const result=await check();if(own!==generation)return;if(result==='ready'){stopStartWatch();return;}}
        else if(state==='failed'||(state==='stopped'&&seconds>4)){stopStartWatch();startError=tr('offFailed');}
        else if(seconds>300){stopStartWatch();startError=tr('offSlow');}
        paintConnection();
      }finally{busy=false;}
    };
    startTimer=setInterval(tick,1000);startTimer?.unref?.();void tick();
  }
  async function startHere(){
    if(starting||!environment||!host)return;
    const own=generation;starting=true;startError='';startNote='';paintConnection();
    try{
      const options=await api(route('launch-options'));
      const plan=await api(route('launch-options/preview'),{config:options.config});
      if(own!==generation)return;
      await api(route('runtime/start'),{config:plan.config,presetId:options.selectedPresetId});
      if(own!==generation)return;
      watchStart(own);
    }catch(e){if(own===generation&&e.name!=='AbortError'){stopStartWatch();startError=e.message||tr('offFailed');paintConnection();}}
  }
  // ComfyUI may already be starting, from Launcher or with the app.
  async function noticeStarting(){
    const own=generation;
    try{const snapshot=await api(route('runtime'));if(own!==generation||starting||frames.has(environment?.id))return;const state=snapshot?.runtime?.state;if(state==='starting'||state==='starting-slow'){starting=true;startError='';paintConnection();watchStart(own,Date.parse(snapshot.runtime.startedAt)||Date.now());}}catch{/* the ordinary check still runs */}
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
  function unmount() { closeReloadDialog({restoreFocus:false});canvasReload.suspend();workflowCheck.unmount();loraSend.unmount(); promptSend.unmount(); workflowTemplates.unmount(); nodePack.unmount(); execution.unmount(); workflowImport.unmount(); if(loraPick){loraDial.unmount();loraPick=null;} picturePicker.unmount();pickerHost?.remove();pickerHost=null; generation++; controller?.abort(); clearInterval(timer);stopStartWatch();startError='';startWithFor='';headerHost?.replaceChildren();headerHost=null; host=null; connectionCheck=null; if(surface)surface.hidden=true; if(typeof document!=='undefined')document.body?.classList.remove('comfy-native-page'); }
  function mount(element,{environment:next}) {
    unmount(); host=element; environment=next;headerHost=getHeaderHost(); controller=new AbortController(); status=environment?'checking':'noEnvironment'; error=''; document.body.classList.add('comfy-native-page');
    if(surface && frames.has(environment?.id)) { for(const [id,frame] of frames)frame.hidden=id!==environment.id; surface.hidden=false; }
    paint();
    workflowCheck.mount(host,{environment});
    execution.mount(surface.querySelector('[data-canvas-side-execution]'),{timerHost:headerHost?.querySelector('[data-canvas-timer]')||host.querySelector('[data-canvas-timer]')});
    workflowImport.mount(host.querySelector('[data-canvas-workflow-import]'));
    pickerHost?.remove();pickerHost=host.ownerDocument?.createElement?.('div')||null;if(pickerHost){pickerHost.hidden=true;host.after?.(pickerHost);picturePicker.mount(pickerHost);}
    workflowImport.setAvailability(status);
    loraSend.mount(host.querySelector('[data-canvas-lora]'),environment);
    promptSend.mount(host.querySelector('[data-canvas-prompt]'));
    if(resumeEnvironmentId&&resumeEnvironmentId!==environment?.id){workflowTemplates.clearResume();resumeEnvironmentId=null;}
    workflowTemplates.mount(host.querySelector('[data-canvas-templates]'));
    workflowTemplates.setAvailability(status);
    nodePack.mount(host.querySelector('[data-canvas-nodes]'),{environment});
    paintInspector();paintConnection();
    if(frames.has(environment?.id)){canvasReload.activate(frames.get(environment.id));bindFrame(frames.get(environment.id));paintConnection();}
    const onClick=async event=>{
      const action=event.target.closest('[data-canvas]')?.dataset.canvas; if(!action)return;
      if(action==='nodes') {nodePack.open();return;}
      if(action==='guide') {void nodePack.openGuide();return;}
      if(action==='images') {picturePicker.openAssets();return;}
      if(action==='toggle-tools'){toolsCollapsed=!toolsCollapsed;surface.dataset.toolsCollapsed=String(toolsCollapsed);const trigger=surface.querySelector('[data-canvas="toggle-tools"]');trigger.setAttribute('aria-expanded',String(!toolsCollapsed));trigger.title=tr(toolsCollapsed?'expandTools':'collapseTools');trigger.setAttribute('aria-label',trigger.title);return;}
      if(action==='workflow-check') {workflowCheck.open(event.target.closest('[data-canvas]'));return;}
      if(action==='templates') {
        const own=generation,ready=await check();
        if(own!==generation)return;
        if(ready!=='ready'){workflowTemplates.open();return;}
        if(await nodePack.ensureReady()&&own===generation)workflowTemplates.open();
        return;
      }
      if(action==='launcher'&&toolsCollapsed){surface.querySelector('[data-canvas="toggle-tools"]')?.click();return;}
      if(action==='launcher') {navigate('comfy','launcher');return;}
      if(action==='start') {void startHere();return;}
      if(action==='check') {
        // Looking again is shown for a moment even when the answer comes back at once.
        const own=generation;lookingUntil=Date.now()+1100;paintConnection();void check();setTimeout(()=>{if(own===generation)paintConnection();},1150);
        void nodePack.refresh();return;}
      if(action==='reload') {openReloadDialog(event.target.closest('[data-canvas]'));return;}
      if(action==='cancel-reload') {closeReloadDialog();return;}
      if(action==='confirm-reload') {reloadFrame();return;}
      if(action==='fullscreen') {surface?.requestFullscreen?.().catch(e=>toast(e.message));return;}
    };for(const target of [host,headerHost,surface].filter((node,index,list)=>node&&list.indexOf(node)===index&&!(node!==surface&&surface?.contains?.(node))))target.addEventListener('click',onClick,{signal:controller.signal});
    document.addEventListener?.('visibilitychange',()=>{if(!document.hidden){void check();}},{signal:controller.signal});
    if(!document.hidden){void check().then(result=>{if(result==='offline')void noticeStarting();});}
    timer=setInterval(()=>{if(!document.hidden)void check();},10000);
    timer?.unref?.();
  }
  return {render,mount,unmount,openNodePack(){return nodePack.open();},openPrompt(data){return promptSend.open(data);},openLora(data){loraSend.open(data);},openWorkflow(data){return workflowImport.open(data);},openMetadataWorkflow(data){resumeEnvironmentId=null;return workflowTemplates.openFromMetadata(data);},getMetadataWorkflowResume(){const info=workflowTemplates.getResumeInfo();return info?{...info,environmentId:resumeEnvironmentId}:null;},clearMetadataWorkflowResume(){workflowTemplates.clearResume();resumeEnvironmentId=null;},forget(id){if(resumeEnvironmentId===id){workflowTemplates.clearResume();resumeEnvironmentId=null;}const frame=frames.get(id);if(frame)canvasReload.forget(frame);frame?.remove();frames.delete(id);}};
}
