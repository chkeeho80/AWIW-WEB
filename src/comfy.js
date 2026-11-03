import { t } from './i18n.js';
import './locales/comfy.js';
import { createComfySetup } from './comfy-setup.js';
import { createComfyLauncher } from './comfy-launcher.js';
import { createComfyWorkspace } from './comfy-workspace.js';
import { createComfyManager } from './comfy-manager.js';
import { createComfyTerminal } from './comfy-terminal.js';
import { createComfyModelHub } from './comfy-model-hub.js';
import { enhanceChoicePickers } from './choice-picker.js';
import { modelHubTarget, readModelHubTarget } from './composer-hints.js';
import { createWorkspaceLoading } from './workspace-loading.js';

const tr=(key,values)=>t(`comfy.${key}`,values);
export function createComfy({icon=()=>'',escapeHtml,toast=()=>{},navigate=()=>{},components={},onEnvironmentsChanged=()=>{},onEnvironmentSelected=()=>{}}={}) {
  const esc=escapeHtml||(value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const state={environments:[],environmentId:'',loaded:false,editing:false,error:'',capabilities:null,capabilitiesOpen:false,capabilitiesBusy:false,migration:null,migrationSource:'',migrationResult:null,migrationSelected:[],migrationBusy:false,builtin:null};
  let host,leaf='launcher',epoch=0,events,requests,active,choicePickers,builtinTimer,hubTarget={},nodeToolsRequested=false,autoSetupJob='',entryLoading=false;
  const current=()=>state.environments.find(item=>item.id===state.environmentId);
  const api=async(path,body,method=body?'POST':'GET')=>{
    const own=epoch;
    const response=await fetch('/api/comfy'+path,{method,signal:requests?.signal,headers:{...(body?{'Content-Type':'application/json','X-AWIW-Request':'1'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const data=await response.json();
    if(own!==epoch)throw new DOMException('The selected environment changed.','AbortError');
    if(!response.ok)throw Object.assign(new Error(data.error?.message||tr('error')),{code:data.error?.code||data.code,sourceUrl:data.error?.sourceUrl||data.sourceUrl,statusCode:response.status});
    return data;
  };
  const common={api,esc,icon,toast,navigate,onPrepareModels:request=>navigate('comfy',modelHubTarget({environmentId:state.environmentId,bundleId:request?.bundleId,returnTo:'comfy/workspace'})),onConnection:checked=>{
    state.environments=state.environments.map(item=>item.id===checked.id?checked:item);
    launcher.refreshEnvironment?.();choicePickers?.sync();
    paintMetadataResume();
  },onChange:change=>{
    if(change.kind!=='runtime'||!['running','stopped','failed'].includes(change.runtime?.state)||!current())return;
    void api(`/environments/${encodeURIComponent(state.environmentId)}/check`,{}).then(common.onConnection).catch(()=>{});
  }};
  const launcher=components.launcher||createComfyLauncher({...common,getEnvironment:current,renderEnvironment:environmentView});
  const workspace=components.workspace||createComfyWorkspace(common);
  const manager=components.manager||createComfyManager(common);
  const terminal=components.terminal||createComfyTerminal(common);
  const modelHub=components.modelHub||createComfyModelHub(common);
  const setup=createComfySetup({...common,onChange:()=>paint(),onRegister:async payload=>{
    const item=await api('/setup/register',payload);select(item.id);setup.reset();await load();toast(tr('connectionSaved'));return true;
  },onInstalled:async environmentId=>{
    select(environmentId);setup.reset();await load();toast(tr('connectionSaved'));return true;
  }});
  const button=(label,action,value='',disabled=false)=>`<button type="button" class="button" data-comfy="${action}" data-value="${esc(value)}" ${disabled?'disabled':''}>${label}</button>`;
  const executionApi=async(path,body,method=body?'POST':'GET')=>{
    const own=epoch;
    const response=await fetch('/api/execution'+path,{method,signal:requests?.signal,headers:body?{'Content-Type':'application/json','X-AWIW-Request':'1'}:{},...(body?{body:JSON.stringify(body)}:{})});
    const data=await response.json();if(own!==epoch)throw new DOMException('The selected environment changed.','AbortError');if(!response.ok)throw new Error(data.error?.message||tr('error'));return data;
  };
  async function useDefault(id){
    await executionApi('/environments/default',{adapterId:'comfy',environmentId:id},'PUT');
    state.environments=(await api('/environments')).items;
    onEnvironmentsChanged(state.environments);
    launcher.refreshEnvironment?.();choicePickers?.sync();
  }
  function migrationResultView(){
    const result=state.migrationResult;if(!result)return '';
    const paths=result.modelPaths;
    return `<div role="status"><strong>${tr(result.status==='complete'?'importComplete':'importPartial')}</strong>${paths?.status==='complete'?`<p>${tr(paths.restartRequired?'importRestartNeeded':'importModelsConnected')}</p>`:''}${paths?.error?`<p>${esc(paths.error)}</p>`:''}${(paths?.skipped||[]).map(row=>`<p>${esc(row.path)}: ${esc(row.reason)}</p>`).join('')}${result.items.filter(row=>row.error||row.setupNeeded).map(row=>`<p>${esc(row.error||row.setupNeeded)}</p>`).join('')}</div>`;
  }
  function updateMigrationControls(){
    const apply=host?.querySelector('[data-comfy="apply-import"]');if(apply)apply.disabled=state.migrationBusy||!state.migrationSelected.length;
    const review=host?.querySelector('[data-comfy="review-import"]');if(review)review.disabled=state.migrationBusy;
    host?.querySelectorAll('[data-migration-source],[data-migration-item],[data-migration-mode]').forEach(control=>{control.disabled=state.migrationBusy;});
  }
  function migrationView(){
    const alternatives=state.environments.filter(row=>row.id!==state.environmentId&&row.root);
    if(!alternatives.length)return '';
    const plan=state.migration;
    return `<details class="comfy-registration" data-comfy-disclosure="migration"><summary>${tr('importMaterials')}</summary><div class="comfy-registration-body"><p class="muted">${tr('importMaterialsHelp')}</p><div class="comfy-migration-source-row"><label class="field"><span>${tr('importSource')}</span><select data-migration-source ${state.migrationBusy?'disabled':''}>${alternatives.map(row=>`<option value="${esc(row.id)}" ${row.id===state.migrationSource?'selected':''}>${esc(row.name)}</option>`).join('')}</select></label>${button(tr('reviewImport'),'review-import','',state.migrationBusy)}</div>${plan?`${plan.warnings.length?`<p class="muted">${plan.warnings.map(esc).join('<br>')}</p>`:''}<div class="comfy-migration-items">${plan.items.map(item=>`<label class="comfy-migration-item"><input type="checkbox" data-migration-item="${esc(item.id)}" ${state.migrationSelected.includes(item.id)?'checked':''} ${state.migrationBusy?'disabled':''}><span>${esc(item.name)}<small class="muted">${esc(tr('importKind_'+item.kind))}</small></span>${item.kind==='models'?`<select data-migration-mode="${esc(item.id)}" aria-label="${tr('importMode')}" ${state.migrationBusy?'disabled':''}><option value="link">${tr('linkModels')}</option><option value="copy">${tr('copyModels')}</option></select>`:''}</label>`).join('')}</div><div class="comfy-migration-actions">${button(tr('applyImport'),'apply-import','',state.migrationBusy||!state.migrationSelected.length)}</div>`:''}${migrationResultView()}</div></details>`;
  }
  const status=item=>`<span class="status-pill ${item?.connection==='connected'?'success':''}">${esc(tr(item?.connection||'unchecked'))}</span>`;
  function metadataResume() {
    const pending=workspace.getMetadataWorkflowResume?.();
    if(!pending||(pending.environmentId&&pending.environmentId!==state.environmentId))return '';
    const preparing=['models','updates'].includes(pending.destination),ready=preparing||current()?.connection==='connected';
    const help=ready?(pending.name?'resumeWorkflowReady':'resumeBasicReady'):(pending.name?'resumeWorkflowWaiting':'resumeBasicWaiting');
    return `<section class="comfy-metadata-resume" aria-label="${tr('resumeWorkflow')}"><div><strong>${esc(pending.name||tr('resumeWorkflow'))}</strong><p>${tr(preparing?'resumePreparationHelp':help)}</p></div><div class="comfy-metadata-resume-actions"><button type="button" class="button primary" data-comfy="resume-metadata" ${ready?'':'disabled'}>${tr(preparing?'returnWorkflow':'resumeWorkflow')}</button>${button(tr('dismissWorkflow'),'cancel-metadata')}</div></section>`;
  }
  function paintMetadataResume() {
    const slot=host?.querySelector('[data-comfy-metadata-resume]');
    if(slot)slot.innerHTML=metadataResume();
  }
  function environmentView() {
    if(!current())return '';
    return `<section class="comfy-launcher-environment" aria-label="${tr('environments')}">${state.builtin?`<div class="comfy-builtin-summary"><small>${tr('builtIn')} · ${esc(tr('builtin_'+state.builtin.status))}</small>${button(tr('viewBuiltIn'),'builtin-setup')}</div>`:''}<div class="comfy-environment-selection"><label class="field"><span>${tr('environments')}</span><select data-comfy-env aria-label="${tr('selectEnvironment')}">${state.environments.map(item=>`<option value="${esc(item.id)}" ${item.id===state.environmentId?'selected':''}>${esc(item.name)}${item.ownership==='internal'?' · '+tr('builtIn'):''}${item.defaultForNewWork?' · '+tr('defaultEnvironment'):''}</option>`).join('')}</select></label>${button(tr('connect'),'check')}</div><div class="comfy-environment-default">${current().defaultForNewWork?`<small class="muted">${tr('defaultEnvironmentHelp')}</small>`:button(tr('useDefaultEnvironment'),'default-env',current().id)}</div>${capabilityView()}<details class="comfy-registration" data-comfy-disclosure="registration"><summary>${tr('environmentDetails')}</summary><div class="comfy-registration-body">${registration()}</div></details>${migrationView()}</section>`;
  }
  function capabilityView(){
    const rows=Object.entries(state.capabilities?.capabilities||{});
    const sharedReason=rows.length&&rows[0][1].reason&&rows.every(([,row])=>row.reason===rows[0][1].reason)?rows[0][1].reason:'';
    return `<div class="comfy-capability-panel"><button type="button" class="comfy-capability-toggle" data-comfy="check-features" aria-expanded="${state.capabilitiesOpen}" aria-controls="comfy-node-support" ${state.capabilitiesBusy?'disabled':''}><span aria-hidden="true">${state.capabilitiesOpen?'▾':'▸'}</span>${tr('checkFeatures')}</button>${state.capabilitiesOpen?`<div id="comfy-node-support" data-comfy-capabilities aria-busy="${state.capabilitiesBusy}"><dl class="comfy-capability-list">${rows.map(([name,row])=>`<div><dt>${esc(['image','video_wan','video_ltx','awiw_nodes'].includes(name)?tr('capabilityName_'+name):name)}</dt><dd><span class="status-pill ${row.state==='supported'?'success':''}">${esc(tr('capability_'+row.state))}</span>${row.reason&&!sharedReason?`<small class="muted">${esc(row.reason)}</small>`:''}</dd></div>`).join('')}</dl>${sharedReason?`<p class="muted">${esc(sharedReason)}</p>`:''}<div class="comfy-registration-actions">${button(tr('refreshFeatures'),'refresh-features','',state.capabilitiesBusy)}</div></div>`:''}</div>`;
  }
  function registration() {
    const item=current();
    const facts=[[tr('root'),item.root],[tr('python'),item.python],[tr('address'),item.url]].filter(([,value])=>value);
    return `<div class="comfy-registration-heading"><strong>${tr('installations')}</strong>${button(icon('plus')+tr('add'),'new-env')}</div><div class="comfy-registration-list">${state.environments.map(env=>`<button type="button" class="comfy-installation-row" data-comfy="select-env" data-value="${esc(env.id)}" aria-pressed="${env.id===item.id}" title="${esc(env.root||env.url)}"><strong>${esc(env.name)}</strong>${status(env)}</button>`).join('')}</div><dl class="comfy-registration-facts">${facts.map(([key,value])=>`<div><dt>${esc(key)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl><div class="comfy-registration-actions">${button(tr('editRegistration'),'edit-env')}${button(tr('workspace'),'workspace')}${button(tr('remove'),'remove-env',item.id)}</div>`;
  }
  function render(nextLeaf=leaf) {
    leaf=nextLeaf;
    const setupVisible=!entryLoading&&state.loaded&&(state.editing||!current());
    const titleKey=['launcher','workspace','model-hub','updates','custom-nodes','console'].includes(leaf)?leaf:'launcher';
    const heading=`<header class="studio-heading comfy-studio-heading"><div><span class="studio-kicker">ComfyUI</span><h1>${esc(tr('studioTitle_'+titleKey))}</h1></div><p>${esc(tr('studioHelp_'+titleKey))}</p></header>`;
    return `<div class="comfy-live" data-comfy-leaf="${esc(leaf)}" ${setupVisible?'data-comfy-setup':''}>${heading}${state.error?`<p class="comfy-error panel" role="alert">${esc(state.error)}</p>`:''}${['launcher','model-hub','updates'].includes(leaf)?`<div data-comfy-metadata-resume>${metadataResume()}</div>`:''}${entryLoading||!state.loaded?`<div data-comfy-entry-loading><p class="muted">${tr('loading')}</p></div>`:setupVisible?setupView():'<div data-comfy-component></div>'}</div>`;
  }
  function setupView(){
    const back=state.editing&&current()?button(tr('backToEnvironment'),'cancel-setup'):'';
    const returnToWork=hubTarget.returnTo?`<a class="button" data-hub-return href="#${esc(hubTarget.returnTo)}">${esc(t('comfyModelHub.returnToWork'))}</a>`:'';
    return (back||returnToWork?`<div class="comfy-setup-navigation">${back}${returnToWork}</div>`:'')+setup.render();
  }
  function paint() {
    if(!host?.isConnected)return;
    if(entryLoading){
      host.setAttribute('aria-busy','true');
      if(!host.querySelector('[data-comfy-entry-loading]'))host.innerHTML=render();
      const slot=host.querySelector('[data-comfy-entry-loading]');
      if(!slot.querySelector('.workspace-loading'))slot.replaceChildren(createWorkspaceLoading({document:host.ownerDocument,label:tr('loading')}));
      return;
    }
    host.removeAttribute('aria-busy');
    const live=host.querySelector('.comfy-live'),component=live?.querySelector('[data-comfy-component]');
    if(active&&component&&current()){
      let setupSlot=live.querySelector('[data-comfy-setup-slot]');
      if(state.editing){
        live.setAttribute('data-comfy-setup','');component.hidden=true;
        if(!setupSlot){setupSlot=document.createElement('div');setupSlot.dataset.comfySetupSlot='';live.append(setupSlot);}
        setupSlot.innerHTML=setupView();choicePickers?.sync();return;
      }
      if(setupSlot){setupSlot.remove();component.hidden=false;live.removeAttribute('data-comfy-setup');choicePickers?.sync();return;}
    }
    active?.unmount();active=null;host.innerHTML=render();choicePickers?.sync();
    if((leaf==='model-hub'||hubTarget.environmentId)&&state.error&&hubTarget.returnTo&&!host.querySelector('[data-hub-return]'))host.querySelector('.comfy-live')?.insertAdjacentHTML('beforeend',`<a class="button" data-hub-return href="#${esc(hubTarget.returnTo)}">${esc(t('comfyModelHub.returnToWork'))}</a>`);
    if(!state.loaded||state.editing||!current())return;
    const slot=host.querySelector('[data-comfy-component]');if(!slot)return;
    active=leaf==='launcher'?launcher:leaf==='workspace'?workspace:leaf==='console'?terminal:leaf==='model-hub'?modelHub:manager;
    active.mount(slot,{environmentId:state.environmentId,environment:current(),leaf,...(leaf==='model-hub'?{target:hubTarget}:{}),...(leaf==='launcher'?{renderEnvironment:environmentView}:{})});
    if(leaf==='workspace'&&nodeToolsRequested){nodeToolsRequested=false;void Promise.resolve(workspace.openNodePack?.()).catch(error=>toast(error.message));}
  }
  function select(id) {
    const pending=workspace.getMetadataWorkflowResume?.();
    if(pending?.environmentId&&pending.environmentId!==id)workspace.clearMetadataWorkflowResume?.();
    active?.unmount();active=null;epoch++;requests?.abort();requests=new AbortController();state.environmentId=id;state.editing=false;state.error='';state.capabilities=null;state.capabilitiesOpen=false;state.capabilitiesBusy=false;state.migration=null;state.migrationSource='';state.migrationResult=null;state.migrationSelected=[];state.migrationBusy=false;onEnvironmentSelected(id,current()?.name||'');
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
      autoSetupJob=automaticSetupKey;await setup.showManaged({returnToEnvironment:false});if(own!==epoch)return;
    }
    if(current())autoSetupJob='';
    paint();pollBuiltin();
  }
  function pollBuiltin(){
    clearTimeout(builtinTimer);
    if(hubTarget.environmentId&&!current())return;
    const discovering=!current()&&state.builtin?.required===true&&state.builtin.status!=='unsupported';
    if(!host||!discovering&&(!state.builtin?.jobId||!['queued','running'].includes(state.builtin.status)))return;
    const own=epoch;builtinTimer=setTimeout(async()=>{
      if(discovering){try{await load();}catch{if(own===epoch)pollBuiltin();}return;}
      try{const job=await api('/setup/managed/jobs/'+encodeURIComponent(state.builtin.jobId));if(own!==epoch)return;state.builtin.status=job.status;launcher.refreshEnvironment?.();if(!['queued','running'].includes(job.status)){await load();return;}}
      catch{if(own!==epoch)return;}
      pollBuiltin();
    },3000);
  }
  function unmount() {clearTimeout(builtinTimer);epoch++;events?.abort();choicePickers=null;requests?.abort();active?.unmount();active=null;entryLoading=false;host?.removeAttribute('aria-busy');host=null;if(typeof document!=='undefined')document.body?.classList.remove('comfy-category-page');}
  function mount(element,nextLeaf='launcher') {
    unmount();host=element;leaf=nextLeaf;const hash=globalThis.location?.hash||globalThis.window?.location?.hash||'';nodeToolsRequested=leaf==='workspace'&&new URLSearchParams(hash.split('?')[1]||'').get('setup')==='nodes';hubTarget=leaf==='model-hub'||nodeToolsRequested?readModelHubTarget(hash):leaf==='launcher'?{returnTo:readModelHubTarget(hash).returnTo}:{};events=new AbortController();requests=new AbortController();setup.bind(host,events.signal);if(typeof document!=='undefined')document.body?.classList.add('comfy-category-page');
    choicePickers=enhanceChoicePickers(host,{selector:'[data-comfy-env]',signal:events.signal});
    host.addEventListener('change',event=>{
      if(event.target.matches('[data-comfy-env]')){select(event.target.value);paint();}
      if(event.target.matches('[data-migration-item]')){state.migrationSelected=[...host.querySelectorAll('[data-migration-item]:checked')].map(input=>input.dataset.migrationItem);updateMigrationControls();}
      if(event.target.matches('[data-migration-source]')){state.migrationSource=event.target.value;state.migration=null;state.migrationResult=null;state.migrationSelected=[];launcher.refreshEnvironment?.();}
    },{signal:events.signal});
    host.addEventListener('click',async event=>{
      const target=event.target.closest('[data-comfy]');if(!target)return;const {comfy:action,value}=target.dataset;
      if(action==='new-env'){state.editing=true;setup.reset();paint();return;}
      if(action==='builtin-setup'){state.editing=true;setup.showManaged?.({environmentId:current()?.id});paint();return;}
      if(action==='edit-env'){state.editing=true;setup.setEditing(current());paint();return;}
      if(action==='cancel-setup'){state.editing=false;setup.reset();paint();return;}
      if(action==='select-env'){select(value);paint();return;}
      if(action==='workspace'){navigate('comfy','workspace');return;}
      if(action==='resume-metadata'){const pending=workspace.getMetadataWorkflowResume?.();if(pending&&(current()?.connection==='connected'||['models','updates'].includes(pending.destination)))navigate('comfy','workspace');return;}
      if(action==='cancel-metadata'){workspace.clearMetadataWorkflowResume?.();paintMetadataResume();return;}
      if(['review-import','apply-import'].includes(action)&&state.migrationBusy)return;
      if(action==='apply-import'&&!state.migrationSelected.length)return;
      if(['check-features','refresh-features'].includes(action)&&state.capabilitiesBusy)return;
      if(action==='check-features'&&state.capabilities){state.capabilitiesOpen=!state.capabilitiesOpen;launcher.refreshEnvironment?.();host.querySelector('[data-comfy="check-features"]')?.focus();return;}
      const own=epoch;target.disabled=true;
      if(['review-import','apply-import'].includes(action)){state.migrationBusy=true;updateMigrationControls();}
      if(['check-features','refresh-features'].includes(action))state.capabilitiesBusy=true;
      try {
        if(action==='default-env'){await useDefault(value);}
        else if(['check-features','refresh-features'].includes(action)){state.capabilities=await executionApi(`/environments/comfy:${encodeURIComponent(state.environmentId)}/capabilities`,{});state.capabilitiesOpen=true;}
        else if(action==='review-import'){const source=host.querySelector('[data-migration-source]')?.value;state.migrationSource=source;state.migration=await api('/migration/review',{sourceEnvironmentId:source,targetEnvironmentId:state.environmentId});state.migrationResult=null;state.migrationSelected=[];launcher.refreshEnvironment?.();host.querySelector('[data-comfy-disclosure="migration"]')?.setAttribute('open','');}
        else if(action==='apply-import'){const items=[...host.querySelectorAll('[data-migration-item]:checked')].map(input=>({id:input.dataset.migrationItem,mode:host.querySelector(`[data-migration-mode="${input.dataset.migrationItem}"]`)?.value}));state.migrationResult=await api('/migration/apply',{reviewId:state.migration.id,items});launcher.refreshEnvironment?.();host.querySelector('.comfy-registration:last-child')?.setAttribute('open','');}
        else if(action==='check'){
          const checked=await api(`/environments/${encodeURIComponent(state.environmentId)}/check`,{});
          common.onConnection(checked);
          if(checked.error)toast(checked.error);
        } else if(action==='remove-env'&&confirm(tr('removeEnvironmentConfirm'))){await api('/environments/'+encodeURIComponent(value),{},'DELETE');workspace.forget?.(value);select('');await load();}
      } catch(error){if(own===epoch&&error.name!=='AbortError')toast(error.message);}
      finally {if(own===epoch){target.disabled=false;if(['check-features','refresh-features'].includes(action)){state.capabilitiesBusy=false;launcher.refreshEnvironment?.();host.querySelector(`[data-comfy="${action}"]`)?.focus();}if(['review-import','apply-import'].includes(action)){state.migrationBusy=false;updateMigrationControls();}}}
    },{signal:events.signal});
    entryLoading=true;paint();
    const own=epoch;load().catch(error=>{if(own===epoch&&error.name!=='AbortError'){state.loaded=true;state.error=error.message;}}).finally(()=>{if(own===epoch&&host){entryLoading=false;paint();}});
  }
  return {render,mount,unmount,openPrompt(data){if(workspace.openPrompt(data)!==false)navigate('comfy','workspace');},openLora(data){workspace.openLora(data);navigate('comfy','workspace');},openWorkflow(data){if(data?.environmentId&&data.environmentId!==state.environmentId)select(data.environmentId);if(workspace.openWorkflow(data)!==false)navigate('comfy','workspace');},openMetadataWorkflow(data){if(workspace.openMetadataWorkflow(data)!==false)navigate('comfy','workspace');}};
}
