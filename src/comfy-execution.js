import { t } from '../shared/i18n.js';
import './locales/comfy-execution.js';

const CHANNEL='awiw-comfy-execution';
const VERSION=1;
const HEARTBEAT_MS=5000;
const STALE_MS=15000;
const tr=(key,values)=>t(`comfyExecution.${key}`,values);
const numberOrNull=(value,minimum=0)=>value===null||(typeof value==='number'&&Number.isFinite(value)&&value>=minimum);
const percentage=value=>numberOrNull(value)&&value<=100;
const displayedPercent=value=>value===100?100:Math.min(99,Math.round(value));
const count=value=>Number.isSafeInteger(value)&&value>=0;
const timeValue=value=>value===null||(Number.isSafeInteger(value)&&value>=0);

function validSnapshot(value){
  if(!value||!['idle','running','success','error','interrupted','disconnected'].includes(value.status))return false;
  if(value.promptId!==null&&(typeof value.promptId!=='string'||value.promptId.length>256))return false;
  if(!timeValue(value.startedAt)||!timeValue(value.endedAt)||!count(value.completed)||(value.total!==null&&!count(value.total))||!percentage(value.percent))return false;
  if(value.queueRemaining!==null&&!count(value.queueRemaining))return false;
  const node=value.node;
  return node===null||!!node&&typeof node.id==='string'&&node.id.length<=256&&typeof node.label==='string'&&node.label.length<=512&&numberOrNull(node.value)&&numberOrNull(node.max)&&percentage(node.percent);
}

export function createComfyExecution({esc=value=>String(value),eventTarget=globalThis.window}={}){
  let host=null,timerHost=null,frame=null,origin='',subscriptionId='',snapshot=null,receivedAt=0,subscribedAt=0,frozenAt=null;
  let heartbeat=null,clock=null,frameEvents=null,listener=null,refs=null;

  function setAttribute(node,name,value){
    if(!node)return;
    if(value===null){if(node.hasAttribute(name))node.removeAttribute(name);}
    else if(node.getAttribute(name)!==String(value))node.setAttribute(name,String(value));
  }
  function timeText(){
    if(snapshot?.startedAt===null||!snapshot)return '—';
    const end=snapshot.endedAt??(snapshot.status==='running'?Date.now():frozenAt??Date.now());
    const seconds=Math.max(0,Math.floor((end-snapshot.startedAt)/1000));
    const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds/60)%60,remainder=seconds%60;
    return hours?`${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(remainder).padStart(2,'0')}`:`${String(minutes).padStart(2,'0')}:${String(remainder).padStart(2,'0')}`;
  }
  function paintTime(){
    if(!refs)return;
    const value=timeText(),elapsed=`${tr('elapsed')}: ${value}`;
    refs.workflowBar.title=[refs.workflowHint,elapsed].filter(Boolean).join(' · ');
    refs.root.title=[refs.workflowHint,refs.nodeBar.title,elapsed].join('\n');
    if(refs.timer){
      const status=snapshot?.status||'waiting';
      const known=value!=='—';
      refs.timer.dataset.state=status;
      refs.timer.hidden=!known;
      if(timerHost)timerHost.hidden=!known;
      refs.timerText.textContent=known?value:'';
      refs.timer.title=known?`${elapsed} · ${tr(status)}`:'';
      setAttribute(refs.timer,'aria-label',known?refs.timer.title:null);
    }
  }
  function updateClock(){
    const running=snapshot?.status==='running';
    if(running&&!clock){clock=setInterval(paintTime,1000);clock?.unref?.();}
    if(!running&&clock){clearInterval(clock);clock=null;}
    paintTime();
  }
  function paintBar(bar,fill,value){
    const known=value!==null&&value!==undefined;
    setAttribute(bar,'aria-valuenow',known?value:null);
    setAttribute(bar,'aria-valuetext',known?tr('percent',{value:displayedPercent(value)}):tr('unknownProgress'));
    bar.dataset.indeterminate=String(!known);
    const width=known?`${value}%`:'100%';
    if(fill.style.width!==width)fill.style.width=width;
  }
  function paint(){
    if(!refs)return;
    const status=snapshot?.status||'waiting',node=snapshot?.node;
    refs.root.dataset.state=status;
    refs.root.hidden=status!=='running';
    const workflowCount=snapshot?.total!==null&&snapshot?.total!==undefined?tr('nodeCount',{completed:snapshot.completed,total:snapshot.total}):snapshot?.completed?tr('completedNodes',{count:snapshot.completed}):'';
    const nodeLabel=node?.label||tr(snapshot?.status==='running'?'waitingNode':'currentNode');
    const nodeCount=node?.value!==null&&node?.value!==undefined&&node?.max!==null&&node?.max!==undefined?`${node.value} / ${node.max}`:'';
    paintBar(refs.workflowBar,refs.workflowFill,snapshot?.percent??null);
    paintBar(refs.nodeBar,refs.nodeFill,node?.percent??null);
    refs.workflowHint=[tr('workflow'),tr(status),workflowCount,refs.workflowBar.getAttribute('aria-valuetext')].filter(Boolean).join(' · ');
    refs.nodeBar.title=[nodeLabel,nodeCount,refs.nodeBar.getAttribute('aria-valuetext')].filter(Boolean).join(' · ');
    updateClock();
  }
  function send(type){
    if(!frame?.contentWindow||!origin||!subscriptionId)return false;
    try{frame.contentWindow.postMessage({channel:CHANNEL,version:VERSION,type,subscriptionId},origin);return true;}catch{return false;}
  }
  function disconnected(){
    if(snapshot?.status==='disconnected')return;
    frozenAt=Date.now();
    snapshot={...(snapshot||{promptId:null,startedAt:null,endedAt:null,completed:0,total:null,percent:null,node:null,queueRemaining:null}),status:'disconnected'};
    paint();
  }
  function subscribe({rotate=false}={}){
    if(rotate){send('unsubscribe');subscriptionId=crypto.randomUUID();snapshot=null;receivedAt=0;subscribedAt=Date.now();frozenAt=null;paint();}
    if(!send('subscribe'))disconnected();
  }
  function detach(){
    send('unsubscribe');
    if(heartbeat)clearInterval(heartbeat);heartbeat=null;
    if(clock)clearInterval(clock);clock=null;
    frameEvents?.abort();frameEvents=null;
    if(listener)eventTarget?.removeEventListener('message',listener);listener=null;
    frame=null;origin='';subscriptionId='';snapshot=null;receivedAt=0;subscribedAt=0;frozenAt=null;
  }
  function setFrame(next){
    if(next===frame)return;
    detach();paint();
    if(!next||!host?.isConnected)return;
    try{
      const url=new URL(next.dataset?.source||next.src);
      if(url.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.username||url.password)return;
      origin=url.origin;
    }catch{return;}
    frame=next;frameEvents=new AbortController();
    listener=event=>{
      if(event.source!==frame?.contentWindow||event.origin!==origin)return;
      const message=event.data;
      if(!message||message.channel!==CHANNEL||message.version!==VERSION)return;
      if(message.type==='ready'){subscribe();return;}
      if(message.type!=='snapshot'||message.subscriptionId!==subscriptionId||!validSnapshot(message.snapshot))return;
      const incoming=message.snapshot,previous=snapshot;
      snapshot={status:incoming.status,promptId:incoming.promptId,startedAt:incoming.startedAt,endedAt:incoming.endedAt,
        completed:incoming.completed,total:incoming.total,percent:incoming.percent,node:incoming.node?{id:incoming.node.id,label:incoming.node.label,value:incoming.node.value,max:incoming.node.max,percent:incoming.node.percent}:null,queueRemaining:incoming.queueRemaining};
      receivedAt=Date.now();
      if(snapshot.status==='running')frozenAt=null;
      else if(frozenAt===null||previous?.status==='running'||previous?.promptId!==snapshot.promptId||previous?.startedAt!==snapshot.startedAt)frozenAt=receivedAt;
      paint();
    };
    eventTarget?.addEventListener('message',listener);
    frame.addEventListener('load',()=>subscribe({rotate:true}),{signal:frameEvents.signal});
    subscribe({rotate:true});
    heartbeat=setInterval(()=>{
      if(Date.now()-(receivedAt||subscribedAt)>=STALE_MS)disconnected();
      if(!send('subscribe'))disconnected();
    },HEARTBEAT_MS);heartbeat?.unref?.();
  }
  function unmount(){detach();if(host)host.innerHTML='';if(timerHost)timerHost.innerHTML='';host=null;timerHost=null;refs=null;}
  function mount(element,{timerHost:nextTimerHost=null}={}){
    unmount();host=element;if(!host)return;timerHost=nextTimerHost;
    host.innerHTML=`<section class="comfy-execution" data-execution-root data-state="waiting" aria-label="${esc(tr('title'))}" hidden>
      <div class="comfy-execution-track" data-execution-workflow-bar role="progressbar" aria-label="${esc(tr('workflow'))}" aria-valuemin="0" aria-valuemax="100"><span data-execution-workflow-fill></span></div>
      <div class="comfy-execution-track" data-execution-node-bar role="progressbar" aria-label="${esc(tr('currentNode'))}" aria-valuemin="0" aria-valuemax="100"><span data-execution-node-fill></span></div>
    </section>`;
    const get=name=>host.querySelector(`[data-execution-${name}]`);
    refs={root:get('root'),workflowBar:get('workflow-bar'),workflowFill:get('workflow-fill'),nodeBar:get('node-bar'),nodeFill:get('node-fill')};
    if(timerHost){
      timerHost.innerHTML=`<span class="comfy-execution-timer" data-execution-timer role="timer" aria-live="off" hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></svg><span data-execution-time></span>
      </span>`;
      refs.timer=timerHost.querySelector('[data-execution-timer]');
      refs.timerText=timerHost.querySelector('[data-execution-time]');
    }
    paint();
  }
  return {mount,setFrame,unmount};
}
