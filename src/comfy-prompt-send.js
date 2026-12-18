import { t } from '../shared/i18n.js';
import './locales/comfy-prompt-send.js';
import { createNodeBridge } from './comfy-node-bridge.js';

const tr=(key,values)=>t(`comfyPrompt.${key}`,values);
export function createComfyPromptSend({esc,toast=()=>{},bridge=createNodeBridge({channel:'awiw-comfy-prompt',unavailableMessage:()=>tr('unavailable'),failedMessage:()=>tr('failed')})}={}) {
  let host=null,frame=null,events=null,frameEvents=null,epoch=0,pending=null,discovery=null,target='',dialog=null;
  let stage='waiting',error='',attempted=false,retryTimer;
  const selected=()=>discovery?.targets.find(item=>item.targetId===target);
  const targetLabel=node=>{
    const label=tr(node.kind==='encoder'?'encoderTarget':'textTarget');
    const title=String(node.title||'').trim();
    return title&&title!=='Multiline Text'&&title!=='Prompt Encoder'?`${title} · ${label}`:label;
  };
  const validTarget=node=>node&&typeof node.targetId==='string'&&node.targetId
    &&typeof node.editable==='boolean'&&typeof node.hasText==='boolean'&&typeof node.textRevision==='string'
    &&(node.kind===undefined||['text','encoder'].includes(node.kind))
    &&(node.sourceOverrideNeeded===undefined||typeof node.sourceOverrideNeeded==='boolean')
    &&(node.kind!=='encoder'||typeof node.sourceOverrideNeeded==='boolean');
  const button=(action,label,disabled=false,primary=false)=>`<button type="button" class="button${primary?' primary':''}" data-prompt-send="${action}" ${disabled?'disabled':''}>${esc(tr(label))}</button>`;
  function closeDialog(){dialog?.close?.();dialog?.remove();dialog=null;}
  function render(){
    if(!pending)return '';
    return `<div class="comfy-prompt-status"><span role="${error?'alert':'status'}">${esc(error||tr(stage==='sending'?'sending':stage==='choosing'?'choose':stage==='waiting'?'waiting':'checking'))}</span><div>${stage==='error'?button('refresh','refresh'):''}${stage==='choosing'?button('choose','choose'):''}${button('cancel','cancel',stage==='sending')}</div></div>`;
  }
  function paint(){if(host?.isConnected)host.innerHTML=render();}
  function dismiss(){epoch++;clearTimeout(retryTimer);bridge.cancel();pending=null;discovery=null;attempted=false;error='';stage='waiting';closeDialog();paint();}
  function showChoice(){
    closeDialog();if(!pending||!discovery||!host?.isConnected)return;
    const item=selected();
    dialog=document.createElement('dialog');dialog.className='comfy-prompt-dialog';dialog.setAttribute('aria-labelledby','comfy-prompt-title');
    dialog.innerHTML=`<header><div><h2 id="comfy-prompt-title">${esc(tr('title'))}</h2><p>${esc(pending.name||tr('untitled'))}${discovery.workflowName?' · '+esc(discovery.workflowName):''}</p></div>${button('cancel','cancel')}</header>
      <label class="field"><span>${esc(tr('target'))}</span><select data-prompt-target><option value="">${esc(tr('chooseTarget'))}</option>${discovery.targets.map(node=>`<option value="${esc(node.targetId)}" ${node.targetId===target?'selected':''} ${node.editable!==true?'disabled':''}>${esc(targetLabel(node))} · #${esc(node.nodeId)}${node.scope?' · '+esc(node.scope):''}${node.editable!==true?' — '+esc(tr(node.kind==='encoder'?'linkedPositive':'linked')):''}</option>`).join('')}<option value="new" ${target==='new'?'selected':''}>${esc(tr('newNode'))}</option></select></label>
      ${item?.hasText?`<div class="comfy-prompt-existing"><span>${esc(tr('existing'))}</span><pre>${esc(item.textPreview||'…')}</pre></div>`:''}
      ${item?.kind==='encoder'?`<p class="comfy-prompt-help" data-prompt-source-help>${esc(tr(item.sourceOverrideNeeded?'encoderOverrideHelp':'encoderHelp'))}</p>`:''}
      <p class="comfy-prompt-help">${esc(tr(item?.hasText?'replaceHelp':'newHelp'))}</p>
      <footer>${item?.hasText?button('replace','replace',false)+button('append','append',false,true):button('replace',target==='new'?'create':'insert',!target||target!=='new'&&item?.editable!==true,true)}</footer>`;
    host.append(dialog);
    dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss();});
    dialog.showModal?.();
  }
  function report(failure){
    error=['stale-workflow','stale-target','stale-session','stale-text'].includes(failure.code)?tr('stale'):failure.code==='bridge-unavailable'?tr(attempted?'unconfirmed':'unavailable'):failure.message||tr('failed');
    stage='error';closeDialog();paint();
  }
  async function refresh({automatic=false,remaining=30}={}){
    if(!pending||!host?.isConnected||!frame||stage==='sending')return;
    const own=++epoch;clearTimeout(retryTimer);bridge.cancel();discovery=null;target='';error='';stage='checking';closeDialog();paint();
    try{
      const context=await bridge.request('discover');
      if(own!==epoch)return;
      if(!context.sessionId||!context.workflowToken||!Array.isArray(context.targets)||context.targets.some(node=>!validTarget(node)))throw new Error(tr('unavailable'));
      discovery=context;
      target=context.targets.length===0?'new':context.targets.length===1&&context.targets[0].editable?context.targets[0].targetId:'';
      stage='choosing';paint();
      if(automatic&&!attempted&&(target==='new'||target&&!selected().hasText&&!selected().sourceOverrideNeeded))await apply('replace');
      else showChoice();
    }catch(failure){
      if(own!==epoch||failure.name==='AbortError')return;
      // The extension can be ready before Comfy restores its initial workflow.
      // Only discovery retries; a possibly applied mutation is never replayed.
      if(automatic&&!attempted&&remaining>0&&['workflow-loading','no-workflow'].includes(failure.code)){
        retryTimer=setTimeout(()=>{if(own===epoch)void refresh({automatic:true,remaining:remaining-1});},250);
      }else report(failure);
    }
  }
  async function apply(mode){
    if(stage!=='choosing'||!pending||!discovery||!target||!['replace','append'].includes(mode))return;
    const item=selected();if(target!=='new'&&item?.editable!==true)return;
    const context=discovery,intended=target,own=epoch;
    attempted=true;stage='sending';error='';closeDialog();paint();
    try{
      const result=await bridge.request('apply',{sessionId:context.sessionId,workflowToken:context.workflowToken,...(intended==='new'?{create:true}:{targetId:intended,textRevision:item.textRevision}),mode,text:pending.text});
      if(own!==epoch)return;
      if(result.sessionId!==context.sessionId||result.workflowToken!==context.workflowToken||result.mode!==mode||!['applied','unchanged'].includes(result.status)||(intended==='new'?result.created!==true||typeof result.targetId!=='string'||!result.targetId:result.created!==false||result.targetId!==intended))throw new Error(tr('unconfirmed'));
      dismiss();toast(tr(result.status==='unchanged'?'unchanged':'sent'));
    }catch(failure){if(own===epoch&&failure.name!=='AbortError')report(failure);}
  }
  function setFrame(next){
    if(frame===next)return;
    epoch++;bridge.cancel();frameEvents?.abort();closeDialog();discovery=null;frame=next;
    if(!frame){bridge.disconnect();return;}
    const ready=()=>{if(pending&&!attempted&&stage!=='choosing')void refresh({automatic:true});};
    bridge.connect(frame,ready);frameEvents=new AbortController();
    frame.addEventListener('load',()=>{
      epoch++;bridge.cancel();closeDialog();bridge.connect(frame,ready);
      if(!pending)return;
      if(attempted){report(new Error(tr('unconfirmed')));return;}
      stage='waiting';void refresh({automatic:true});
    },{signal:frameEvents.signal});
    if(pending){stage='waiting';void refresh({automatic:!attempted});}
  }
  function unmount(){
    // An unopened handoff survives the route change into Workspace. Leaving an
    // active handoff cancels it; returning must never replay an uncertain write.
    if(host)pending=null;
    epoch++;clearTimeout(retryTimer);bridge.disconnect();events?.abort();frameEvents?.abort();closeDialog();host=null;frame=null;discovery=null;stage='waiting';
  }
  function mount(element){
    unmount();host=element;events=new AbortController();paint();
    host?.addEventListener('click',event=>{
      const action=event.target.closest('[data-prompt-send]')?.dataset.promptSend;if(!action||stage==='sending')return;
      if(action==='cancel')dismiss();
      if(action==='refresh')void refresh();
      if(action==='choose')showChoice();
      if(action==='replace'||action==='append')void apply(action);
    },{signal:events.signal});
    host?.addEventListener('change',event=>{
      if(event.target.matches?.('[data-prompt-target]')){target=event.target.value;showChoice();dialog?.querySelector('[data-prompt-target]')?.focus();}
    },{signal:events.signal});
  }
  return {render,mount,unmount,setFrame,refresh,apply,open(value){
    dismiss();
    if(typeof value?.text!=='string'||!value.text.trim()||value.text.length>262144){toast(tr('invalid'));return false;}
    pending={text:value.text,name:String(value.name||'')};stage='waiting';paint();if(frame)void refresh({automatic:true});return true;
  }};
}
