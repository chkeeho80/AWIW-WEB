import { t } from '../shared/i18n.js';
import './locales/comfy-workflow-import.js';
import { createNodeBridge } from './comfy-node-bridge.js';

const tr=(key,values)=>t(`comfyImport.${key}`,values);
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const MAX_SIZE=3_500_000;

export function createComfyWorkflowImport({esc,toast=()=>{},onNodes=()=>{},bridge=createNodeBridge({
  channel:'awiw-comfy-workflow-import',timeoutMs:30000,
  unavailableMessage:()=>tr('unavailable'),failedMessage:()=>tr('failed'),
})}={}) {
  let host=null,frame=null,events=null,frameEvents=null,epoch=0,pending=null;
  let stage='waiting',error='',attempted=false,retryTimer=null,availability='checking';
  const button=(action,label,disabled=false)=>`<button type="button" class="button" data-workflow-import="${action}" ${disabled?'disabled':''}>${esc(tr(label))}</button>`;
  function render(){
    if(!pending)return '';
    const message=stage==='opening'?'opening':stage==='checking'?'checking':!frame&&availability==='noEnvironment'?'noEnvironment':!frame&&availability==='offline'?'offline':'waiting';
    return `<div class="comfy-workflow-import"><span role="${error?'alert':'status'}">${esc(error||tr(message,{name:pending.name}))}</span><div>${stage==='error'?button('retry',attempted?'openAgain':'retry')+button('nodes','nodes')+button('export','export'):''}${button('dismiss','dismiss',stage==='opening')}</div></div>`;
  }
  function paint(){if(host?.isConnected)host.innerHTML=render();}
  function dismiss(){epoch++;clearTimeout(retryTimer);bridge.cancel();pending=null;attempted=false;error='';stage='waiting';paint();}
  function report(failure){
    error=failure.code==='bridge-unavailable'?tr(attempted?'unconfirmed':'unavailable'):
      failure.code==='unconfirmed'?tr('unconfirmed'):failure.code==='unsupported-format'?tr('unsupported'):failure.message||tr('failed');
    stage='error';paint();
  }
  async function refresh({automatic=true,remaining=30}={}){
    if(!pending||!host?.isConnected||!frame||stage==='opening'||stage==='checking'||automatic&&attempted)return;
    const own=++epoch;clearTimeout(retryTimer);bridge.cancel();error='';stage='checking';paint();
    try{
      const context=await bridge.request('discover');
      if(own!==epoch)return;
      if(typeof context.sessionId!=='string'||!context.sessionId||!Array.isArray(context.formats))throw Object.assign(new Error(tr('unavailable')),{code:'bridge-unavailable'});
      if(!context.formats.includes(pending.format))throw Object.assign(new Error(tr('unsupported')),{code:'unsupported-format'});
      const payload=pending;
      attempted=true;stage='opening';paint();
      const result=await bridge.request('apply',{sessionId:context.sessionId,name:payload.name,format:payload.format,workflow:payload.workflow});
      if(own!==epoch)return;
      if(result.sessionId!==context.sessionId||result.status!=='opened'||result.format!==payload.format
        ||typeof result.workflowName!=='string'||!result.workflowName.trim()||result.nodeCount!==payload.nodeCount){
        throw Object.assign(new Error(tr('unconfirmed')),{code:'unconfirmed'});
      }
      dismiss();toast(tr('opened',{name:result.workflowName}));
    }catch(failure){
      if(own!==epoch||failure.name==='AbortError')return;
      // Only read-only discovery retries during native startup. An uncertain
      // apply must not create a duplicate tab after reconnect or navigation.
      if(!attempted&&remaining>0&&['workflow-loading','no-workflow','workflow-busy'].includes(failure.code)){
        stage='waiting';paint();retryTimer=setTimeout(()=>{if(own===epoch)void refresh({remaining:remaining-1});},250);
      }else report(failure);
    }
  }
  function setFrame(next){
    if(frame===next)return;
    epoch++;clearTimeout(retryTimer);bridge.disconnect();frameEvents?.abort();frameEvents=null;frame=next;
    if(pending){if(attempted)report({code:'unconfirmed'});else{stage='waiting';paint();}}
    if(!frame)return;
    const ready=()=>{
      if(!pending||attempted||stage==='opening')return;
      // A discovery sent before the extension registered its listener may be
      // lost. Its ready signal restarts only that read, never an applied import.
      stage='waiting';void refresh();
    };
    bridge.connect(frame,ready);frameEvents=new AbortController();
    frame.addEventListener('load',()=>{
      epoch++;clearTimeout(retryTimer);bridge.connect(frame,ready);
      if(!pending)return;
      if(attempted){report({code:'unconfirmed'});return;}
      stage='waiting';void refresh();
    },{signal:frameEvents.signal});
    if(pending&&!attempted)void refresh();
  }
  function unmount(){
    // An unopened payload survives the first Gallery -> Workspace mount only.
    // Leaving an active handoff clears it; returning never replays a mutation.
    if(host)pending=null;
    epoch++;clearTimeout(retryTimer);bridge.disconnect();events?.abort();frameEvents?.abort();host=null;frame=null;stage='waiting';
  }
  function mount(element){
    unmount();host=element;events=new AbortController();paint();
    host?.addEventListener('click',event=>{
      const action=event.target.closest('[data-workflow-import]')?.dataset.workflowImport;
      if(!action||stage==='opening')return;
      if(action==='dismiss')dismiss();
      if(action==='nodes')onNodes();
      if(action==='retry'){attempted=false;stage='waiting';void refresh({automatic:false});}
      if(action==='export'&&pending){
        const blob=new Blob([JSON.stringify(pending.workflow,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');
        link.href=url;link.download='AWIW-workflow.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      }
    },{signal:events.signal});
  }
  function open(value){
    if(stage==='opening'){toast(tr('busy'));return false;}
    let workflow,format,nodeCount;
    try{
      workflow=value?.workflow??value?.prompt??value;
      format=value?.format||(Array.isArray(workflow?.nodes)?'comfy-ui':'comfy-api');
      if(!plain(workflow)||!['comfy-ui','comfy-api'].includes(format))throw new Error();
      const serialized=JSON.stringify(workflow);
      if(new TextEncoder().encode(serialized).length>MAX_SIZE)throw new Error();
      workflow=JSON.parse(serialized);
      const nodes=format==='comfy-ui'?workflow.nodes:Object.values(workflow);
      if(!Array.isArray(nodes)||!nodes.length||nodes.length>2000)throw new Error();
      if(nodes.some(node=>!plain(node)||typeof (format==='comfy-ui'?node.type:node.class_type)!=='string'
        ||!(format==='comfy-ui'?node.type:node.class_type)||format==='comfy-api'&&!plain(node.inputs)))throw new Error();
      const countGraph=graph=>graph.nodes.length+(graph.definitions?.subgraphs||[]).reduce((sum,subgraph)=>sum+countGraph(subgraph),0);
      nodeCount=format==='comfy-ui'?countGraph(workflow):nodes.length;
      if(nodeCount>2000)throw new Error();
    }catch{toast(tr('invalid'));return false;}
    dismiss();pending={workflow,format,nodeCount,name:String(value?.name||tr('untitled')).slice(0,160)};paint();if(frame)void refresh();return true;
  }
  return {mount,unmount,setFrame,open,render,setAvailability(value){availability=value;paint();}};
}
