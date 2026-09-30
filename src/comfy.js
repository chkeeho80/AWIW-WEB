import { t } from './i18n.js';
import './locales/comfy.js';
import { createComfySetup } from './comfy-setup.js';
import { createComfyLauncher } from './comfy-launcher.js';
import { createComfyWorkspace } from './comfy-workspace.js';
import { createComfyManager } from './comfy-manager.js';
import { createComfyTerminal } from './comfy-terminal.js';
import { createComfyModelHub } from './comfy-model-hub.js';
import { enhanceChoicePickers } from './choice-picker.js';

const tr=(key,values)=>t(`comfy.${key}`,values);
export function createComfy({icon=()=>'',escapeHtml,toast=()=>{},navigate=()=>{},components={},onEnvironmentsChanged=()=>{}}={}) {
  const esc=escapeHtml||(value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const state={environments:[],environmentId:'',loaded:false,editing:false,error:''};
  let host,leaf='launcher',epoch=0,events,requests,active,choicePickers;
  const current=()=>state.environments.find(item=>item.id===state.environmentId);
  const api=async(path,body,method=body?'POST':'GET')=>{
    const own=epoch;
    const response=await fetch('/api/comfy'+path,{method,signal:requests?.signal,headers:{...(body?{'Content-Type':'application/json','X-AWIW-Request':'1'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const data=await response.json();
    if(own!==epoch)throw new DOMException('The selected environment changed.','AbortError');
    if(!response.ok)throw Object.assign(new Error(data.error?.message||tr('error')),{code:data.error?.code||data.code,sourceUrl:data.error?.sourceUrl||data.sourceUrl,statusCode:response.status});
    return data;
  };
  const common={api,esc,icon,toast,navigate,onPrepareModels:request=>{modelHub.selectBundle(request?.bundleId||'');navigate('comfy','model-hub');},onConnection:checked=>{
    state.environments=state.environments.map(item=>item.id===checked.id?checked:item);
    const bar=host?.querySelector('.comfy-context');if(bar){bar.outerHTML=context();choicePickers?.sync();}
    paintMetadataResume();
  },onChange:change=>{
    if(change.kind!=='runtime'||!['running','stopped','failed'].includes(change.runtime?.state)||!current())return;
    void api(`/environments/${encodeURIComponent(state.environmentId)}/check`,{}).then(common.onConnection).catch(()=>{});
  }};
  const launcher=components.launcher||createComfyLauncher({...common,getEnvironment:current});
  const workspace=components.workspace||createComfyWorkspace(common);
  const manager=components.manager||createComfyManager(common);
  const terminal=components.terminal||createComfyTerminal(common);
  const modelHub=components.modelHub||createComfyModelHub(common);
  const setup=createComfySetup({...common,onChange:()=>paint(),onRegister:async payload=>{
    const item=await api('/setup/register',payload);select(item.id);setup.reset();await load();toast(tr('connectionSaved'));return true;
  }});
  const button=(label,action,value='',disabled=false)=>`<button type="button" class="button" data-comfy="${action}" data-value="${esc(value)}" ${disabled?'disabled':''}>${label}</button>`;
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
  function context() {
    if(leaf==='model-hub')return `<div class="comfy-context comfy-hub-context"><label class="field"><span>${tr('environments')}</span><select data-comfy-env aria-label="${tr('selectEnvironment')}">${state.environments.map(item=>`<option value="${esc(item.id)}" ${item.id===state.environmentId?'selected':''}>${esc(item.name)}</option>`).join('')}</select></label><span class="muted small">${tr('modelHubEnvironmentHelp')}</span></div>`;
    if(leaf==='console')return `<div class="comfy-context comfy-console-context"><label class="field"><span>${tr('environments')}</span><select data-comfy-env aria-label="${tr('selectEnvironment')}">${state.environments.map(item=>`<option value="${esc(item.id)}" ${item.id===state.environmentId?'selected':''}>${esc(item.name)}</option>`).join('')}</select></label><span class="muted small">${esc(t('comfyTerminal.environmentHelp'))}</span></div>`;
    return `<div class="comfy-context"><label class="field"><span>${tr('environments')}</span><select data-comfy-env aria-label="${tr('selectEnvironment')}">${state.environments.map(item=>`<option value="${esc(item.id)}" ${item.id===state.environmentId?'selected':''}>${esc(item.name)}</option>`).join('')}</select></label><div class="comfy-context-status">${status(current())}${button(tr('connect'),'check')}${current()?`<span class="muted small comfy-url">${esc(current().url)}</span>`:''}</div></div>`;
  }
  function registration() {
    const item=current();
    return `<div class="comfy-two comfy-launcher-panels"><section class="panel"><div class="toolbar"><h2>${tr('environments')}</h2>${button(icon('plus')+tr('add'),'new-env')}</div><div class="record-list">${state.environments.map(env=>`<button type="button" class="record-row ${env.id===item.id?'selected':''}" data-comfy="select-env" data-value="${esc(env.id)}"><span><strong>${esc(env.name)}</strong><small>${esc(env.root||env.url)}</small></span>${status(env)}</button>`).join('')}</div></section><section class="panel"><div class="toolbar"><h2>${esc(item.name)}</h2>${button(tr('editRegistration'),'edit-env')}</div><dl class="comfy-facts">${[[tr('root'),item.root],[tr('python'),item.python],[tr('address'),item.url]].map(([key,value])=>`<div><dt>${esc(key)}</dt><dd>${esc(value||tr('unavailable'))}</dd></div>`).join('')}</dl><div class="toolbar">${button(tr('workspace'),'workspace')}${button(tr('remove'),'remove-env',item.id)}</div></section></div>`;
  }
  function render(nextLeaf=leaf) {
    leaf=nextLeaf;
    const setupVisible=state.loaded&&(state.editing||!current());
    return `<div class="comfy-live">${state.error?`<p class="comfy-error panel" role="alert">${esc(state.error)}</p>`:''}${['launcher','model-hub','updates'].includes(leaf)?`<div data-comfy-metadata-resume>${metadataResume()}</div>`:''}${setupVisible?(state.editing&&current()?`<div>${button(tr('backToEnvironment'),'cancel-setup')}</div>`:'')+setup.render():!state.loaded?`<p class="muted">${tr('loading')}</p>`:context()+(leaf==='launcher'?`<details class="comfy-registration"><summary>${tr('environmentDetails')}</summary>${registration()}</details>`:'')+'<div data-comfy-component></div>'}</div>`;
  }
  function paint() {
    if(!host?.isConnected)return;
    active?.unmount();active=null;host.innerHTML=render();choicePickers?.sync();
    if(!state.loaded||state.editing||!current())return;
    const slot=host.querySelector('[data-comfy-component]');if(!slot)return;
    active=leaf==='launcher'?launcher:leaf==='workspace'?workspace:leaf==='console'?terminal:leaf==='model-hub'?modelHub:manager;
    active.mount(slot,{environmentId:state.environmentId,environment:current(),leaf});
  }
  function select(id) {
    const pending=workspace.getMetadataWorkflowResume?.();
    if(pending?.environmentId&&pending.environmentId!==id)workspace.clearMetadataWorkflowResume?.();
    active?.unmount();active=null;epoch++;requests?.abort();requests=new AbortController();state.environmentId=id;state.editing=false;state.error='';
  }
  async function load() {
    state.environments=(await api('/environments')).items;
    onEnvironmentsChanged(state.environments);
    if(!current())state.environmentId=state.environments[0]?.id||'';
    state.loaded=true;paint();
  }
  function unmount() {epoch++;events?.abort();choicePickers=null;requests?.abort();active?.unmount();active=null;host=null;}
  function mount(element,nextLeaf='launcher') {
    unmount();host=element;leaf=nextLeaf;events=new AbortController();requests=new AbortController();setup.bind(host,events.signal);
    choicePickers=enhanceChoicePickers(host,{selector:'[data-comfy-env]',signal:events.signal});
    host.addEventListener('change',event=>{if(event.target.matches('[data-comfy-env]')){select(event.target.value);paint();}},{signal:events.signal});
    host.addEventListener('click',async event=>{
      const target=event.target.closest('[data-comfy]');if(!target)return;const {comfy:action,value}=target.dataset;
      if(action==='new-env'){setup.reset();state.editing=true;paint();return;}
      if(action==='edit-env'){setup.setEditing(current());state.editing=true;paint();return;}
      if(action==='cancel-setup'){setup.reset();state.editing=false;paint();return;}
      if(action==='select-env'){select(value);paint();return;}
      if(action==='workspace'){navigate('comfy','workspace');return;}
      if(action==='resume-metadata'){const pending=workspace.getMetadataWorkflowResume?.();if(pending&&(current()?.connection==='connected'||['models','updates'].includes(pending.destination)))navigate('comfy','workspace');return;}
      if(action==='cancel-metadata'){workspace.clearMetadataWorkflowResume?.();paintMetadataResume();return;}
      const own=epoch;target.disabled=true;
      try {
        if(action==='check'){
          const checked=await api(`/environments/${encodeURIComponent(state.environmentId)}/check`,{});
          common.onConnection(checked);
          if(checked.error)toast(checked.error);
        } else if(action==='remove-env'&&confirm(tr('removeEnvironmentConfirm'))){await api('/environments/'+encodeURIComponent(value),{},'DELETE');workspace.forget?.(value);select('');await load();}
      } catch(error){if(own===epoch&&error.name!=='AbortError')toast(error.message);}
      finally {if(own===epoch)target.disabled=false;}
    },{signal:events.signal});
    const own=epoch;load().catch(error=>{if(own===epoch&&error.name!=='AbortError'){state.loaded=true;state.error=error.message;paint();}});
  }
  return {render,mount,unmount,openPrompt(data){if(workspace.openPrompt(data)!==false)navigate('comfy','workspace');},openLora(data){workspace.openLora(data);navigate('comfy','workspace');},openWorkflow(data){if(data?.environmentId&&data.environmentId!==state.environmentId)select(data.environmentId);if(workspace.openWorkflow(data)!==false)navigate('comfy','workspace');},openMetadataWorkflow(data){if(workspace.openMetadataWorkflow(data)!==false)navigate('comfy','workspace');}};
}
