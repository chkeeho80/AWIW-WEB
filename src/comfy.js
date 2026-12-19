import { t } from '../shared/i18n.js';
import './locales/comfy.js';
import { createComfyWorkspace } from './comfy-workspace.js';
import { createComfyManager } from './comfy-manager.js';
import { createComfyTerminal } from './comfy-terminal.js';
import { createComfyModelHub } from './comfy-model-hub.js';
import { enhanceChoicePickers } from './choice-picker.js';
import { modelHubTarget, readModelHubTarget } from './composer-hints.js';
import { createWorkspaceLoading } from './workspace-loading.js';
import { escapeHtml as defaultEscapeHtml } from './html-escape.js';
import { appRequest } from '../shared/app-request.js';
import { engineState, engineStateOfEnvironment, engineStateOfRow, reportEngine, reportRuntime, watchEngine } from './comfy-engine.js';
import { createFolderPicker } from './folder-picker.js';
import { managedJobOf } from '../ui/data/comfy-setup.ts';

const tr=(key,values)=>t(`comfy.${key}`,values);
export function createComfy({icon=()=>'',escapeHtml,toast=()=>{},navigate=()=>{},components={},onEnvironmentsChanged=()=>{},onEnvironmentSelected=()=>{}}={}) {
  const esc = escapeHtml || defaultEscapeHtml;
  const choosing=()=>({mode:'choice'});
  // editing: the setup page was opened over an environment (E3–E6); setupEntry: how the setup page opens (ui/screens/comfy-setup/index.ts).
  const state={environments:[],environmentId:'',loaded:false,editing:false,error:'',builtin:null,setupEntry:choosing()};
  let host,leaf='launcher',epoch=0,events,requests,active,choicePickers,builtinTimer,stopBuiltinWatch=null,finishedJobs=new Set(),hubTarget={},nodeToolsRequested=false,autoSetupJob='',entryLoading=false,headerPortal=null,headerChoices=null,onComfyClick=null,stopEngineWatch=null;
  const current=()=>state.environments.find(item=>item.id===state.environmentId);
  // The connection every mark here shows is the app's one engine state (comfy-engine): ready is connected, nothing heard yet is the row's own check.
  const connectionOf=item=>{const heard=engineState(item?.id);return heard==='unknown'?item?.connection||'unchecked':heard==='ready'?'connected':'disconnected';};
  const api=async(path,body,method=body?'POST':'GET')=>{
    const own=epoch;
    return appRequest('/api/comfy'+path,{method,body:body||undefined,signal:requests?.signal,isCurrent:()=>own===epoch,fallback:tr('error'),extra:data=>({sourceUrl:data?.error?.sourceUrl||data?.sourceUrl})});
  };
  const common={api,esc,icon,toast,navigate,getHeaderHost:()=>headerPortal?.querySelector('[data-comfy-header-extra]'),onPrepareModels:request=>navigate('comfy',modelHubTarget({environmentId:state.environmentId,bundleId:request?.bundleId,returnTo:'comfy/workspace'})),onConnection:checked=>{
    state.environments=state.environments.map(item=>item.id===checked.id?checked:item);reportEngine(checked.id,engineStateOfRow(checked));
    launcher.refreshEnvironment?.();choicePickers?.sync();
    paintMetadataResume();paintGlobalHeader();
  },onChange:change=>{
    if(change.kind!=='runtime'||!['running','stopped','failed'].includes(change.runtime?.state)||!current())return;
    void api(`/environments/${encodeURIComponent(state.environmentId)}/check`,{}).then(common.onConnection).catch(()=>{});
  }};
  const launcher=components.launcher||launcherScreen();
  const workspace=components.workspace||createComfyWorkspace(common);
  const manager=components.manager||createComfyManager(common);
  const terminal=components.terminal||createComfyTerminal({...common,getEnvironment:current});
  const modelHub=components.modelHub||createComfyModelHub(common);
  const setupPage=setupScreen(); // components.setup: the setup page's mount/unmount (ui/screens/comfy-setup/index.ts); tests pass a stand-in
  const button=(label,action)=>`<button type="button" class="button" data-comfy="${action}">${label}</button>`;
  function paintGlobalHeader(){
    const navigation=host?.ownerDocument?.getElementById('section-navigation');if(!navigation)return;
    if(!headerPortal){
      headerPortal=host.ownerDocument.createElement('div');headerPortal.className='comfy-global-actions';
      headerPortal.innerHTML='<div data-comfy-header-context></div><div data-comfy-header-extra></div><div data-comfy-header-root-actions></div>';navigation.prepend(headerPortal);
      headerPortal.addEventListener('click',event=>onComfyClick?.(event),{signal:events.signal});
      headerPortal.addEventListener('change',event=>{if(event.target.matches('[data-comfy-env]')){select(event.target.value);paint();}},{signal:events.signal});
      headerChoices=enhanceChoicePickers(headerPortal,{selector:'[data-comfy-env]',signal:events.signal});
    }
    const context=headerPortal.querySelector('[data-comfy-header-context]'),selection=leaf==='launcher'?'':`<label class="comfy-header-environment" data-state="${esc(connectionOf(current()))}"><select data-comfy-env aria-label="${tr('selectEnvironment')}">${state.environments.map(item=>`<option value="${esc(item.id)}" ${item.id===state.environmentId?'selected':''}>${esc(item.name)}</option>`).join('')}</select></label>`;
    if(context.dataset.selection!==selection){context.innerHTML=selection;context.dataset.selection=selection;headerChoices?.sync();}
    const actions=headerPortal.querySelector('[data-comfy-header-root-actions]'),markup='';if(actions.dataset.markup!==markup){actions.innerHTML=markup;actions.dataset.markup=markup;}
  }
  function metadataResume() {
    const pending=workspace.getMetadataWorkflowResume?.();
    if(!pending||(pending.environmentId&&pending.environmentId!==state.environmentId))return '';
    const preparing=['models','updates'].includes(pending.destination),ready=preparing||connectionOf(current())==='connected';
    const help=ready?(pending.name?'resumeWorkflowReady':'resumeBasicReady'):(pending.name?'resumeWorkflowWaiting':'resumeBasicWaiting');
    return `<section class="comfy-metadata-resume" aria-label="${tr('resumeWorkflow')}"><div><strong>${esc(pending.name||tr('resumeWorkflow'))}</strong><p>${tr(preparing?'resumePreparationHelp':help)}</p></div><div class="comfy-metadata-resume-actions"><button type="button" class="button primary" data-comfy="resume-metadata" ${ready?'':'disabled'}>${tr(preparing?'returnWorkflow':'resumeWorkflow')}</button>${button(tr('dismissWorkflow'),'cancel-metadata')}</div></section>`;
  }
  function paintMetadataResume() {
    const slot=host?.querySelector('[data-comfy-metadata-resume]');
    if(slot)slot.innerHTML=metadataResume();
  }
  // What the launcher (ui/screens/comfy-launcher/index.ts LauncherContext) gets from this shell.
  function launcherContext(){
    return {
      environment:()=>current()||null,environments:()=>state.environments,engine:()=>engineStateOfEnvironment(current()),engineHeard:engineState,builtinStatus:()=>state.builtin?.status||null,
      select:id=>{select(id);paint();},
      addEnvironment:()=>openSetup({mode:'choice'}),
      newInstallation:()=>openSetup({mode:'managed'}),
      showBuiltin:()=>openSetup({mode:'managed',builtinOf:current()?.id||''}),
      environmentsChanged:async()=>{state.environments=(await api('/environments')).items;onEnvironmentsChanged(state.environments);launcher.refreshEnvironment?.();choicePickers?.sync();},
      environmentRemoved:async id=>{workspace.forget?.(id);select('');await load();},
      runtimeChanged:runtimeState=>{reportRuntime(state.environmentId,runtimeState);common.onChange({kind:'runtime',runtime:{state:runtimeState}});},
      connectionChecked:checked=>common.onConnection(checked),toast,navigate,
      editRegistration:()=>openSetup({mode:'existing',environment:current()}),
      returnTo:hubTarget.returnTo?{href:'#'+hubTarget.returnTo,label:t('comfyModelHub.returnToWork')}:null,
    };
  }
  // The launcher is the first screen rebuilt in ui/ (2026-12-19); its code loads when it is first shown.
  function launcherScreen(){
    const picker=createFolderPicker({esc,icon});let screen=null,shown=0;
    return {
      mount(slot,{context}){
        const own=++shown;
        import('../ui/screens/comfy-launcher/index.ts').then(module=>{
          if(own!==shown||!slot.isConnected)return;
          screen=module;
          module.mount(slot,{...context,chooseFolder:request=>picker.choose(request)});
        }).catch(error=>{if(own===shown)toast(error.message,{kind:'error'});});
      },
      unmount(){shown++;picker.cancel();screen?.unmount();screen=null;},
      refreshEnvironment(){screen?.refreshEnvironment();},
    };
  }
  const entryKeys=new WeakMap();let entrySerial=0;
  const entryKey=()=>{if(!entryKeys.has(state.setupEntry))entryKeys.set(state.setupEntry,String(++entrySerial));return entryKeys.get(state.setupEntry);};
  function openSetup(entry){state.editing=true;state.setupEntry=entry;paint();}
  function closeSetup(){state.editing=false;state.setupEntry=choosing();}
  // What the setup page (ui/screens/comfy-setup/index.ts SetupContext) gets from this shell.
  function setupContext(){
    return {
      entry:state.setupEntry,fromLauncher:state.editing&&Boolean(current()),toast,
      returnTo:hubTarget.returnTo?{href:'#'+hubTarget.returnTo,label:t('comfyModelHub.returnToWork')}:null,
      back:()=>{closeSetup();paint();},
      open:async environmentId=>{select(environmentId);await load();},
    };
  }
  // The setup page is rebuilt in ui/ (2026-12-19); its code loads when it is first shown. The same opening keeps its page
  // (typed values, the shown installation) while the person moves between ComfyUI leaves.
  function setupScreen(){
    const picker=createFolderPicker({esc,icon});let shown=0;
    const screen=components.setup||{
      module:null,
      async mount(parent,context){this.module??=await import('../ui/screens/comfy-setup/index.ts');if(context.isCurrent())this.module.mount(parent,context);},
      unmount(){this.module?.unmount();},
    };
    return {
      mount(parent){
        const own=++shown;
        Promise.resolve(screen.mount(parent,{...setupContext(),chooseFolder:request=>picker.choose(request),isCurrent:()=>own===shown&&parent.isConnected}))
          .catch(error=>{if(own===shown)toast(error.message,{kind:'error'});});
      },
      unmount(){shown++;picker.cancel();screen.unmount();},
    };
  }
  function render(nextLeaf=leaf) {
    leaf=nextLeaf;
    const setupVisible=!entryLoading&&state.loaded&&(state.editing||!current());
    const titleKey=['launcher','workspace','model-hub','updates','custom-nodes','console'].includes(leaf)?leaf:'launcher';
    const heading=`<header class="studio-heading comfy-studio-heading"><div><span class="studio-kicker">ComfyUI</span><h1>${esc(tr('studioTitle_'+titleKey))}</h1></div><p>${esc(tr('studioHelp_'+titleKey))}</p></header>`;
    if(setupVisible)return `<div class="comfy-live" data-comfy-leaf="${esc(leaf)}" data-comfy-setup></div>`;
    return `<div class="comfy-live" data-comfy-leaf="${esc(leaf)}">${heading}${state.error?`<p class="comfy-error panel" role="alert">${esc(state.error)}</p>`:''}${['launcher','model-hub','updates'].includes(leaf)?`<div data-comfy-metadata-resume>${metadataResume()}</div>`:''}${entryLoading||!state.loaded?`<div data-comfy-entry-loading><p class="muted">${tr('loading')}</p></div>`:'<div data-comfy-component></div>'}</div>`;
  }
  function paint() {
    if(!host?.isConnected)return;
    paintGlobalHeader();
    if(entryLoading){
      host.setAttribute('aria-busy','true');
      if(!host.querySelector('[data-comfy-entry-loading]'))host.innerHTML=render();
      const slot=host.querySelector('[data-comfy-entry-loading]');
      if(!slot.querySelector('.workspace-loading'))slot.replaceChildren(createWorkspaceLoading({document:host.ownerDocument,label:tr('loading')}));
      return;
    }
    host.removeAttribute('aria-busy');
    const live=host.querySelector('.comfy-live'),component=live?.querySelector('[data-comfy-component]');
    // Over an environment the setup page goes beside the hidden leaf, so "back" finds it as it was.
    if(active&&component&&current()){
      const shown=live.hasAttribute('data-comfy-setup');
      if(state.editing){if(!shown||live.dataset.setupEntry!==entryKey()){live.setAttribute('data-comfy-setup','');live.dataset.setupEntry=entryKey();component.hidden=true;setupPage.mount(live);}return;}
      if(shown){setupPage.unmount();component.hidden=false;live.removeAttribute('data-comfy-setup');return;}
    }
    const setupVisible=state.loaded&&(state.editing||!current());
    if(setupVisible&&live?.hasAttribute('data-comfy-setup')&&!component&&live.dataset.setupEntry===entryKey())return;
    active?.unmount();active=null;setupPage.unmount();host.innerHTML=render();choicePickers?.sync();
    if(setupVisible){const page=host.querySelector('.comfy-live');page.dataset.setupEntry=entryKey();setupPage.mount(page);return;}
    if((leaf==='model-hub'||hubTarget.environmentId)&&state.error&&hubTarget.returnTo&&!host.querySelector('[data-hub-return]'))host.querySelector('.comfy-live')?.insertAdjacentHTML('beforeend',`<a class="button" data-hub-return href="#${esc(hubTarget.returnTo)}">${esc(t('comfyModelHub.returnToWork'))}</a>`);
    if(!state.loaded||!current())return;
    const slot=host.querySelector('[data-comfy-component]');if(!slot)return;
    active=leaf==='launcher'?launcher:leaf==='workspace'?workspace:leaf==='console'?terminal:leaf==='model-hub'?modelHub:manager;
    active.mount(slot,{environmentId:state.environmentId,environment:current(),leaf,...(leaf==='model-hub'?{target:hubTarget,environments:state.environments,onSelectEnvironment:id=>{select(id);paint();}}:{}),...(leaf==='updates'?{environments:state.environments,onSelectEnvironment:id=>{select(id);paint();}}:{}),...(leaf==='launcher'?{context:launcherContext()}:{})});
    if(leaf==='workspace'&&nodeToolsRequested){nodeToolsRequested=false;void Promise.resolve(workspace.openNodePack?.()).catch(error=>toast(error.message));}
  }
  function select(id) {
    const pending=workspace.getMetadataWorkflowResume?.();
    if(pending?.environmentId&&pending.environmentId!==id)workspace.clearMetadataWorkflowResume?.();
    active?.unmount();active=null;epoch++;requests?.abort();requests=new AbortController();state.environmentId=id;closeSetup();state.error='';onEnvironmentSelected(id,current()?.name||'');
  }
  async function load() {
    const own=epoch;
    const listing=await api('/environments');
    if(own!==epoch)return;
    state.environments=listing.items;
    if(hubTarget.environmentId){
      if(!state.environments.some(item=>item.id===hubTarget.environmentId)){
        state.environmentId='';state.loaded=true;state.error=t('comfyModelHub.targetEnvironmentUnavailable');paint();throw new Error(state.error);
      }
      state.environmentId=hubTarget.environmentId;
    }
    try{const builtin=listing.builtin||(await api('/setup/managed')).builtin;if(own!==epoch)return;state.builtin=builtin;}catch(error){if(error.name==='AbortError'||own!==epoch)throw error;state.builtin=null;}
    if(own!==epoch)return;
    onEnvironmentsChanged(state.environments);
    if(!current())state.environmentId=(state.environments.find(row=>row.defaultForNewWork)||state.environments[0])?.id||'';
    onEnvironmentSelected(state.environmentId,current()?.name||'');
    state.loaded=true;
    const automaticSetupKey=state.builtin?.jobId || (state.builtin?.required===true&&state.builtin.status!=='unsupported'?'awaiting-built-in-job':'');
    if(!current()&&!state.editing&&automaticSetupKey&&autoSetupJob!==automaticSetupKey){
      autoSetupJob=automaticSetupKey;state.setupEntry={mode:'managed'};
    }
    if(current())autoSetupJob='';
    paint();watchBuiltin();
  }
  // The built-in installation: with no environment yet the list is read again every 3 s (a new job appears there);
  // a running job is followed instead through the one shared reader of that job (ui/data/comfy-setup.ts), which the setup page uses too.
  function watchBuiltin(){
    clearTimeout(builtinTimer);stopBuiltinWatch?.();stopBuiltinWatch=null;
    if(hubTarget.environmentId&&!current())return;
    const running=Boolean(state.builtin?.jobId)&&['queued','running'].includes(state.builtin.status);
    const discovering=!current()&&state.builtin?.required===true&&state.builtin.status!=='unsupported';
    const own=epoch;
    if(host&&discovering&&!running){builtinTimer=setTimeout(()=>load().catch(()=>{if(own===epoch)watchBuiltin();}),3000);return;}
    if(!host||!running||finishedJobs.has(state.builtin.jobId))return;
    const builtin=state.builtin;
    stopBuiltinWatch=managedJobOf(builtin.jobId).subscribe(({job})=>{
      if(own!==epoch||!job)return;
      builtin.status=job.status;launcher.refreshEnvironment?.();
      if(!['queued','running'].includes(job.status)){finishedJobs.add(builtin.jobId);stopBuiltinWatch?.();stopBuiltinWatch=null;load().catch(()=>{});}
    });
  }
  function unmount() {clearTimeout(builtinTimer);stopBuiltinWatch?.();stopBuiltinWatch=null;setupPage.unmount();stopEngineWatch?.();stopEngineWatch=null;epoch++;events?.abort();choicePickers=null;headerChoices=null;requests?.abort();active?.unmount();active=null;headerPortal?.remove();headerPortal=null;onComfyClick=null;entryLoading=false;host?.removeAttribute('aria-busy');host=null;if(typeof document!=='undefined')document.body?.classList.remove('comfy-category-page');}
  function mount(element,nextLeaf='launcher') {
    unmount();host=element;leaf=nextLeaf;const hash=globalThis.location?.hash||globalThis.window?.location?.hash||'';nodeToolsRequested=leaf==='workspace'&&new URLSearchParams(hash.split('?')[1]||'').get('setup')==='nodes';hubTarget=leaf==='model-hub'||nodeToolsRequested?readModelHubTarget(hash):leaf==='launcher'?{returnTo:readModelHubTarget(hash).returnTo}:{};events=new AbortController();requests=new AbortController();if(typeof document!=='undefined')document.body?.classList.add('comfy-category-page');
    choicePickers=enhanceChoicePickers(host,{selector:'[data-comfy-env]',signal:events.signal});
    stopEngineWatch=watchEngine(id=>{if(id!==state.environmentId)return;launcher.refreshEnvironment?.();paintMetadataResume();paintGlobalHeader();});
    host.addEventListener('change',event=>{
      if(event.target.matches('[data-comfy-env]')){select(event.target.value);paint();}
    },{signal:events.signal});
    onComfyClick=event=>{
      const target=event.target.closest('[data-comfy]');if(!target)return;const action=target.dataset.comfy;
      if(action==='resume-metadata'){const pending=workspace.getMetadataWorkflowResume?.();if(pending&&(connectionOf(current())==='connected'||['models','updates'].includes(pending.destination)))navigate('comfy','workspace');return;}
      if(action==='cancel-metadata'){workspace.clearMetadataWorkflowResume?.();paintMetadataResume();}
    };host.addEventListener('click',event=>onComfyClick?.(event),{signal:events.signal});
    entryLoading=true;paint();
    const own=epoch;load().catch(error=>{if(own===epoch&&error.name!=='AbortError'){state.loaded=true;state.error=error.message;}}).finally(()=>{if(own===epoch&&host){entryLoading=false;paint();}});
  }
  return {render,mount,unmount,openPrompt(data){if(workspace.openPrompt(data)!==false)navigate('comfy','workspace');},openLora(data){workspace.openLora(data);navigate('comfy','workspace');},openWorkflow(data){if(data?.environmentId&&data.environmentId!==state.environmentId)select(data.environmentId);if(workspace.openWorkflow(data)!==false)navigate('comfy','workspace');},openMetadataWorkflow(data){if(workspace.openMetadataWorkflow(data)!==false)navigate('comfy','workspace');}};
}
