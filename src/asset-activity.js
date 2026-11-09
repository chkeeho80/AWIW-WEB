import {getLocale} from './i18n.js';

// The shell shows live activity, not a permanent warning about saved results.
// Paused/finished outcomes remain available in source controls and Tasks.
export function createAssetActivity({element,navigate,interval=1500,showIndicator=true,shouldObserve=()=>true}){
  let timer=null,controller=null,disposed=false,items=[],unavailable=false,inFlight=false,revision=0,observing=false;
  const doc=element.ownerDocument||globalThis.document,win=doc?.defaultView||globalThis.window;
  const visible=()=>doc?.visibilityState!=='hidden'&&shouldObserve();
  const tr=(en,ko)=>getLocale()==='ko'?ko:en;
  const remoteStatus=item=>item.civitaiSync?.enabled?item.civitaiSync.status:'';
  const remoteRunning=item=>['running','queued'].includes(remoteStatus(item))||remoteStatus(item)==='waiting'&&(item.civitaiSync.pending==null||item.civitaiSync.pending>0);
  const remoteRetry=item=>remoteRunning(item)&&remoteStatus(item)==='waiting'&&!!(item.civitaiSync.retryAt||item.civitaiSync.error);
  const localRunning=item=>item.status==='running'||Number(item.relations?.pending)>0&&!['paused','error'].includes(item.status);
  const active=item=>localRunning(item)||remoteRunning(item);
  function render(){
    // Keep gallery-prepared events while the shared shell indicator owns the UI.
    if(!showIndicator||!observing){element.hidden=true;return;}
    // One source may be preparing locally and syncing remotely at the same
    // time. Count the source once rather than summing the two worker counts.
    const running=items.filter(active),retrying=running.filter(remoteRetry);
    element.hidden=!(running.length||unavailable);
    element.dataset.state=unavailable||retrying.length?'attention':running.length?'running':'idle';
    if(element.hidden){element.textContent='';element.title='';element.setAttribute('aria-label','');return;}
    const folders=tr(running.length+(running.length===1?' folder':' folders'),'폴더 '+running.length+'개');
    let label;
    if(unavailable)label=tr('Library status unavailable','라이브러리 상태 확인 불가');
    else if(running.length){
      if(running.some(localRunning))label=tr('Updating '+folders,folders+' 갱신 중')+(retrying.length?tr(' · Civitai retry waiting',' · Civitai 재시도 대기'):running.some(remoteRunning)?' · Civitai':'');
      else if(retrying.length===running.length)label=tr('Civitai retry waiting','Civitai 재시도 대기')+' · '+folders;
      else{const phase=running.some(item=>remoteStatus(item)==='running')?tr('Civitai sync','Civitai 동기화'):running.some(item=>remoteStatus(item)==='queued')?tr('Civitai queued','Civitai 대기열'):tr('Civitai waiting','Civitai 대기');label=phase+' · '+folders+(retrying.length?tr(' · retry waiting',' · 재시도 대기'):'');}
    }
    const retryAt=retrying.map(item=>item.civitaiSync.retryAt).filter(value=>value&&Number.isFinite(Date.parse(value))).sort((a,b)=>Date.parse(a)-Date.parse(b))[0];
    const retryTime=retryAt?new Date(retryAt).toLocaleString(getLocale()==='ko'?'ko-KR':'en-US'):'';
    const retryErrors=[...new Set(retrying.map(item=>item.civitaiSync.error).filter(Boolean))];
    const help=tr('View local preparation and Civitai sync in Tasks','Tasks에서 로컬 준비와 Civitai 동기화 상태 보기');
    element.textContent=label;element.title=[...retryErrors,retryTime?tr('Next retry: ','다음 재시도: ')+retryTime:'',help].filter(Boolean).join('\n');element.setAttribute('aria-label',label+' · '+element.title);
  }
  async function load(){
    if(disposed||inFlight||!visible())return;clearTimeout(timer);timer=null;inFlight=true;controller=new AbortController();
    const own=revision,request=controller,current=()=>!disposed&&own===revision&&controller===request&&visible();
    try{const response=await fetch('/api/assets/progress',{signal:request.signal});if(!response.ok)throw new Error('Progress unavailable');const data=await response.json();if(!current())return;if(!Array.isArray(data.items))throw new Error('Invalid progress');
      const checkpoint=item=>JSON.stringify([item.status,item.phase,item.startedAt,item.updatedAt,item.indexed,item.metadata,item.thumbnails,item.search,item.relations]);
      // A short resume or rescan can finish entirely between two idle polls.
      // Initial complete records establish a baseline without firing an event.
      const prepared=data.items.filter(item=>item.kind==='gallery'&&item.phase==='complete'&&!Number(item.relations?.pending)&&items.some(previous=>previous.sourceId===item.sourceId&&previous.kind==='gallery'&&checkpoint(previous)!==checkpoint(item)));
      items=data.items;unavailable=false;
      if(prepared.length)window.dispatchEvent(new CustomEvent('awiw:gallery-prepared',{detail:{sources:prepared.map(item=>item.sourceId)}}));
    }
    catch(error){if(current()&&error.name!=='AbortError')unavailable=true;}
    finally{if(controller===request){inFlight=false;controller=null;if(!disposed){render();if(visible())timer=setTimeout(load,items.some(active)?interval:5000);}}}
  }
  const visibilityChanged=event=>{
    if(disposed)return;
    const next=visible(),wasObserving=observing;observing=next;
    if(!next){revision++;clearTimeout(timer);timer=null;controller?.abort();controller=null;inFlight=false;render();return;}
    // The hidden source observer has one consumer: model examples. Route
    // changes inside that workspace keep the existing poll and request intact.
    if(!wasObserving||event?.type==='visibilitychange'||event?.type==='focus'){clearTimeout(timer);timer=null;void load();}
    render();
  };
  doc?.addEventListener?.('visibilitychange',visibilityChanged);
  for(const name of ['hashchange','popstate','focus'])win?.addEventListener?.(name,visibilityChanged);
  element.onclick=()=>navigate('tasks','all');visibilityChanged();
  return{refresh:render,dispose(){disposed=true;revision++;clearTimeout(timer);controller?.abort();doc?.removeEventListener?.('visibilitychange',visibilityChanged);for(const name of ['hashchange','popstate','focus'])win?.removeEventListener?.(name,visibilityChanged);element.onclick=null;}};
}
