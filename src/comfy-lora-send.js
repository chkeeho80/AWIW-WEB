import { t } from '../shared/i18n.js';
import './locales/comfy-lora-send.js';
import { createNodeBridge } from './comfy-node-bridge.js';

const tr=(key,values)=>t(`comfyLora.${key}`,values);

export function createLoraBridge({eventTarget=globalThis.window,timeoutMs=12000}={}) {
  return createNodeBridge({channel:'awiw-comfy-lora',eventTarget,timeoutMs,unavailableMessage:()=>tr('unavailable'),failedMessage:()=>tr('failed')});
}

export function createComfyLoraSend({api,esc,icon=()=>'',bridge=createLoraBridge()}={}) {
  let host=null,env=null,frame=null,events=null,frameEvents=null,epoch=0;
  let asset=null,prepared=null,discovery=null,target='',busy=false,status='',error='',receipt=null;
  let strengthModel='1',strengthClip='1';
  const route=()=>`/environments/${encodeURIComponent(env.id)}/lora-transfer`;
  const button=(action,label,disabled=false)=>`<button type="button" class="button" data-lora-action="${action}" ${disabled?'disabled':''}>${esc(tr(label))}</button>`;
  const selected=()=>target==='new'?null:discovery?.targets?.find(item=>item.targetId===target);
  function render(){
    if(!asset)return '';
    const ready=!!prepared&&!!discovery&&!busy&&!receipt;
    const options=(discovery?.targets||[]).map(item=>`<option value="${esc(item.targetId)}" ${target===item.targetId?'selected':''}>${esc(item.title||'LoRA Studio')} · #${esc(item.nodeId)}${item.scope?' · '+esc(item.scope):''}</option>`).join('');
    return `<section class="comfy-lora-handoff" aria-label="${esc(tr('title'))}"><div class="comfy-lora-heading"><div><strong>${esc(tr('title'))}</strong><span>${esc(asset.name||asset.file||asset.modelId)}</span></div>${button('dismiss','close',busy)}</div>
      ${receipt?`<p class="comfy-lora-success" role="status">${esc(tr(receipt.duplicate?'duplicate':'added'))}</p>${receipt.duplicate?'':`<p class="small muted">${esc(tr('undoHelp'))}</p>`}`:`<p class="small muted">${esc(env?tr('environment',{name:env.name||'ComfyUI'}):tr('noEnvironment'))}${discovery?.workflowName?' · '+esc(discovery.workflowName):''}</p>
      ${busy?`<p role="status">${esc(tr(status||'checking'))}</p>`:''}
      ${error?`<p class="comfy-lora-error" role="alert">${esc(error)}</p>`:''}
      ${discovery?`<div class="comfy-lora-controls"><label class="field comfy-lora-target"><span>${esc(tr('target'))}</span><select data-lora-field="target" ${busy?'disabled':''}><option value="">${esc(tr('chooseTarget'))}</option>${options}<option value="new" ${target==='new'?'selected':''}>${esc(tr('newNode'))}</option></select></label>
        <label class="field comfy-lora-weight"><span>${esc(tr('modelWeight'))}</span><input type="number" step="0.05" min="-20" max="20" data-lora-field="strengthModel" value="${esc(strengthModel)}" ${busy?'disabled':''}></label>
        <label class="field comfy-lora-weight"><span>${esc(tr('clipWeight'))}</span><input type="number" step="0.05" min="-20" max="20" data-lora-field="strengthClip" value="${esc(strengthClip)}" ${busy?'disabled':''}></label>
        ${button('apply',target==='new'?'createAndAdd':'add',!ready||!target)}</div><p class="small muted">${esc(tr('preserve'))}</p>`:''}
      ${!busy?`<div class="comfy-lora-actions">${button('refresh','refresh')}${button('assets','backAssets')}</div>`:''}`}</section>`;
  }
  function paint(){if(host?.isConnected)host.innerHTML=render();}
  function invalidate(){epoch++;bridge.cancel();prepared=null;discovery=null;target='';busy=false;receipt=null;error='';}
  async function refresh(){
    if(!asset||!host?.isConnected||!env||!frame)return;
    const own=++epoch;bridge.cancel();busy=true;status='checking';error='';receipt=null;prepared=null;discovery=null;target='';paint();
    try{
      const [mapping,canvas]=await Promise.all([api(route(),{modelId:asset.modelId}),bridge.request('discover')]);
      if(own!==epoch)return;
      if(!mapping.verified||!mapping.lora?.name)throw new Error(tr('unverified'));
      if(!canvas.workflowToken||!canvas.sessionId||!Array.isArray(canvas.targets))throw new Error(tr('unavailable'));
      prepared=mapping;discovery=canvas;
      target=canvas.targets.length===1?canvas.targets[0].targetId:canvas.targets.length===0?'new':'';
    }catch(e){if(own===epoch&&e.name!=='AbortError')error=e.code==='bridge-unavailable'?tr('unavailable'):e.message||tr('failed');}
    finally{if(own===epoch){busy=false;paint();}}
  }
  async function apply(){
    if(busy||!asset||!prepared||!discovery||!target||receipt)return;
    if(target!=='new'&&!selected()){error=tr('stale');paint();return;}
    const model=Number(strengthModel),clip=Number(strengthClip);
    if(!strengthModel.trim()||!strengthClip.trim()||![model,clip].every(value=>Number.isFinite(value)&&Math.abs(value)<=20)){error=tr('invalidWeight');paint();return;}
    const own=epoch,context=discovery,before=prepared,intendedTarget=target;busy=true;status='sending';error='';paint();
    try{
      const mapping=await api(route(),{modelId:asset.modelId,fileRevision:before.fileRevision});
      if(own!==epoch)return;
      if(!mapping.verified||mapping.lora?.name!==before.lora.name||mapping.fileRevision!==before.fileRevision)throw new Error(tr('changedFile'));
      const result=await bridge.request('apply',{sessionId:context.sessionId,workflowToken:context.workflowToken,...(intendedTarget==='new'?{create:true}:{targetIds:[intendedTarget]}),lora:{...mapping.lora,strengthModel:model,strengthClip:clip}});
      if(own!==epoch)return;
      if(result.sessionId!==context.sessionId||result.workflowToken!==context.workflowToken||!Array.isArray(result.results)||result.results.length!==1||!result.results.every(item=>['added','already-present'].includes(item.status)))throw new Error(tr('unconfirmed'));
      const confirmedTarget=result.results[0].targetId;
      if(intendedTarget==='new'?result.created!==true||typeof confirmedTarget!=='string'||!confirmedTarget:result.created===true||confirmedTarget!==intendedTarget)throw new Error(tr('unconfirmed'));
      receipt={duplicate:result.results.every(item=>item.status==='already-present')};
    }catch(e){if(own===epoch&&e.name!=='AbortError')error=['stale-workflow','stale-target','stale-session'].includes(e.code)?tr('stale'):e.message||tr('failed');}
    finally{if(own===epoch){busy=false;paint();}}
  }
  function setFrame(next){
    if(frame===next)return;frameEvents?.abort();invalidate();frame=next;
    if(!next){bridge.disconnect();paint();return;}
    const ready=()=>{if(!receipt)void refresh();};
    bridge.connect(next,ready);frameEvents=new AbortController();
    next.addEventListener('load',()=>{invalidate();bridge.connect(next,ready);void refresh();},{signal:frameEvents.signal});
    void refresh();
  }
  function unmount(){invalidate();events?.abort();frameEvents?.abort();bridge.disconnect();host=null;frame=null;env=null;}
  function mount(element,environment){
    unmount();host=element;env=environment;events=new AbortController();paint();
    host?.addEventListener('click',event=>{
      const action=event.target.closest('[data-lora-action]')?.dataset.loraAction;if(!action||busy)return;
      if(action==='refresh')void refresh();
      if(action==='apply')void apply();
      if(action==='dismiss'){asset=null;invalidate();paint();}
      if(action==='assets'&&asset)location.hash='#assets/models?asset='+encodeURIComponent(asset.modelId);
    },{signal:events.signal});
    host?.addEventListener('input',event=>{
      if(busy)return;const key=event.target.dataset?.loraField;
      if(key==='strengthModel')strengthModel=event.target.value;
      if(key==='strengthClip')strengthClip=event.target.value;
    },{signal:events.signal});
    host?.addEventListener('change',event=>{if(!busy&&event.target.dataset?.loraField==='target'){target=event.target.value;error='';paint();}},{signal:events.signal});
  }
  return {render,mount,unmount,setFrame,refresh,apply,open(value){invalidate();asset={modelId:value.modelId||value.id,name:value.name,file:value.file};strengthModel='1';strengthClip='1';paint();if(frame)void refresh();}};
}
