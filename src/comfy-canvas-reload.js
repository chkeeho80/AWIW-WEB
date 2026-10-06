// A reload must reach a different, usable Comfy document. The import bridge's
// discovery is read-only and checks the native workflow store without fetching
// model catalogs, saving a workflow, or changing the graph.
const channel='awiw-comfy-workflow-import', version=1;
const validSession=value=>typeof value==='string'&&value.length>0&&value.length<=128;
export function createComfyCanvasReload({eventTarget=globalThis.window,onChange=()=>{},timeoutMs=30000,probeTimeoutMs=1500,retryMs=750,recoveryMs=8000,now=Date.now}={}) {
  const records=new Map();let active=null,listening=false,sequence=0;
  function clearProbe(record){if(record.probe)clearTimeout(record.probe.timer);record.probe=null;}
  function clearTimers(record){clearTimeout(record.timer);clearTimeout(record.retry);record.timer=null;record.retry=null;clearProbe(record);}
  function publish(record,state){const previous=record.state;record.state=state;onChange(record.frame,state,previous);}
  function finish(record,phase){
    clearTimers(record);
    if(phase)publish(record,{phase});
    else {record.attempt=null;publish(record,null);}
  }
  function arm(record){
    clearTimeout(record.timer);
    if(record.state?.phase!=='loading'||record!==active)return;
    const remaining=record.attempt.deadline-now();
    if(remaining<=0){probe(record);return;}
    const attempt=record.attempt;
    record.timer=setTimeout(()=>{if(record.attempt===attempt&&record===active)probe(record,false,true);},remaining);
    record.timer?.unref?.();
  }
  function navigate(record,baseline=null){
    const attempt=record.attempt;if(!attempt||attempt.navigated||record!==active)return;
    attempt.beforeSession=baseline;attempt.navigated=true;
    clearProbe(record);
    try{record.frame.src=attempt.url;}catch{finish(record,'failed');}
  }
  function recoverLateDocument(record){
    const attempt=record.attempt;
    if(!attempt?.beforeSession||!record.session||record.session===attempt.beforeSession)return;
    if(record.state?.phase==='loading'&&now()<attempt.deadline)return;
    // Repeated ready notifications from this same document cannot extend the
    // recovery window forever. A genuinely different document gets a new one.
    if(attempt.recoverySession!==record.session){attempt.recoverySession=record.session;attempt.recoveryUntil=now()+recoveryMs;}
  }
  function probe(record,preflight=false,forceDeadline=false){
    const attempt=record.attempt;if(!attempt||record!==active)return;
    clearProbe(record);clearTimeout(record.retry);record.retry=null;
    if(!preflight)recoverLateDocument(record);
    const deadline=!preflight&&(forceDeadline||now()>=attempt.deadline);
    const recovery=!preflight&&attempt.recoverySession===record.session&&now()<attempt.recoveryUntil;
    if(!eventTarget?.addEventListener||!record.frame.contentWindow?.postMessage){if(preflight)navigate(record);else if(deadline)finish(record,'failed');return;}
    const requestId=globalThis.crypto?.randomUUID?.()||`canvas-reload-${++sequence}`;
    const pending={requestId,attempt,preflight,deadline,recovery,timer:null};record.probe=pending;
    pending.timer=setTimeout(()=>{
      if(record.probe!==pending)return;
      record.probe=null;
      if(preflight)navigate(record);
      else if(deadline||recovery&&record.state?.phase==='loading')finish(record,'failed');
    },recovery?Math.min(probeTimeoutMs,attempt.recoveryUntil-now()):probeTimeoutMs);
    pending.timer?.unref?.();
    try{record.frame.contentWindow.postMessage({channel,version,type:'discover',requestId},record.origin);}
    catch{clearProbe(record);if(preflight)navigate(record);else if(deadline)finish(record,'failed');}
  }
  function readyResult(record,pending,value){
    clearProbe(record);
    const attempt=record.attempt;if(attempt!==pending.attempt)return;
    const session=value.ok===true&&validSession(value.data?.sessionId)?value.data.sessionId:null;
    if(session)record.session=session;
    if(pending.preflight){navigate(record,session);return;}
    if(session&&attempt.beforeSession&&session!==attempt.beforeSession){finish(record,null);return;}
    // Extension init can precede restoration of Comfy's active workflow. Retry
    // only within the bounded startup/recovery window, with one request at once.
    if((pending.recovery||record.state?.phase==='loading'&&!pending.deadline)&&['workflow-loading','workflow-busy','no-workflow'].includes(value.error?.code)){
      const until=pending.recovery?attempt.recoveryUntil:attempt.deadline,remaining=until-now();
      if(remaining<=0){if(record.state?.phase==='loading')finish(record,'failed');return;}
      record.retry=setTimeout(()=>{record.retry=null;if(record.attempt!==attempt)return;if(now()<until)probe(record);else if(record.state?.phase==='loading')finish(record,'failed');},Math.min(retryMs,remaining));
      record.retry?.unref?.();
      return;
    }
    if(pending.deadline)finish(record,session?'unconfirmed':'failed');
  }
  function onMessage(event){
    const record=active;
    if(!record||event.source!==record.frame.contentWindow||event.origin!==record.origin)return;
    const value=event.data;if(!value||value.channel!==channel||value.version!==version)return;
    if(value.type==='ready'&&validSession(value.sessionId)){
      record.session=value.sessionId;
      const attempt=record.attempt;
      if(attempt?.navigated&&attempt.beforeSession&&value.sessionId!==attempt.beforeSession)probe(record);
      return;
    }
    const pending=record.probe;
    if(value.type==='result'&&pending&&value.requestId===pending.requestId)readyResult(record,pending,value);
  }
  function track(frame){
    if(records.has(frame))return;
    const record={frame,origin:new URL(frame.dataset.source).origin,session:null,state:null,attempt:null,probe:null,timer:null,retry:null};
    record.load=()=>{
      const attempt=record.attempt;if(!attempt?.navigated)return;
      attempt.sawLoad=true;
      if(record!==active)return;
      if(attempt.beforeSession)probe(record);
      else finish(record,null); // Plain ComfyUI without an AWIW bridge.
    };
    record.error=()=>{if(record.attempt?.navigated&&record===active)finish(record,'failed');};
    frame.addEventListener('load',record.load);frame.addEventListener('error',record.error);records.set(frame,record);
  }
  function suspend(){
    for(const record of records.values())clearTimers(record);
    active=null;
    if(listening)eventTarget?.removeEventListener('message',onMessage);listening=false;
  }
  function activate(frame){
    if(active?.frame===frame)return;
    suspend();if(!frame)return;
    track(frame);active=records.get(frame);
    if(eventTarget?.addEventListener){eventTarget.addEventListener('message',onMessage);listening=true;}
    const record=active,attempt=record.attempt;if(!attempt)return;
    arm(record);
    if(record.probe)return;
    if(!attempt.navigated){if(record.state?.phase==='loading')probe(record,true);return;}
    if(attempt.sawLoad&&!attempt.beforeSession){finish(record,null);return;}
    if(attempt.beforeSession)probe(record);
  }
  function begin(frame,url){
    activate(frame);const record=records.get(frame);
    if(!record||record.state?.phase==='loading')return;
    clearTimers(record);
    record.attempt={url,beforeSession:null,navigated:false,sawLoad:false,deadline:now()+timeoutMs};
    publish(record,{phase:'loading'});arm(record);
    // A hidden frame may have navigated since its last ready broadcast. Only
    // this attempt's fresh discovery may establish the document being left.
    probe(record,true);
  }
  function forget(frame){
    const record=records.get(frame);if(!record)return;
    if(record===active)suspend();else clearTimers(record);
    frame.removeEventListener('load',record.load);frame.removeEventListener('error',record.error);records.delete(frame);
  }
  return {track,activate,suspend,begin,forget,state:frame=>records.get(frame)?.state||null};
}
