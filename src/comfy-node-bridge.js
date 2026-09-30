const version=1;
const aborted=()=>new DOMException('The workspace changed.','AbortError');
const message=value=>typeof value==='function'?value():value;

// Replies belong to one specific iframe, origin, and outstanding request. A
// reconnect clears requests even when the browser keeps the same WindowProxy.
export function createNodeBridge({
  channel,
  eventTarget=globalThis.window,
  timeoutMs=12000,
  unavailableMessage='The ComfyUI workspace is unavailable.',
  failedMessage='The request failed.',
}={}) {
  let frame=null,origin='',listener=null;
  const requests=new Map();
  function unavailable(){return Object.assign(new Error(message(unavailableMessage)),{code:'bridge-unavailable'});}
  function cancel(){for(const item of requests.values()){clearTimeout(item.timer);item.reject(aborted());}requests.clear();}
  function disconnect(){cancel();if(listener)eventTarget?.removeEventListener('message',listener);listener=null;frame=null;origin='';}
  function connect(next,onReady=()=>{}){
    disconnect();frame=next;origin=new URL(next.dataset.source).origin;
    let readySession='';
    listener=event=>{
      if(event.source!==frame?.contentWindow||event.origin!==origin)return;
      const value=event.data;
      if(!value||value.channel!==channel||value.version!==version)return;
      if(value.type==='ready'&&typeof value.sessionId==='string'&&value.sessionId!==readySession){readySession=value.sessionId;onReady();return;}
      if(value.type!=='result'||typeof value.requestId!=='string')return;
      const item=requests.get(value.requestId);if(!item)return;
      requests.delete(value.requestId);clearTimeout(item.timer);
      if(value.ok===true&&value.data&&typeof value.data==='object')item.resolve(value.data);
      else item.reject(Object.assign(new Error(value.error?.message||message(failedMessage)),{code:value.error?.code||'failed'}));
    };
    eventTarget?.addEventListener('message',listener);
  }
  function request(type,payload={}){
    if(!frame?.contentWindow)return Promise.reject(unavailable());
    return new Promise((resolve,reject)=>{
      const requestId=crypto.randomUUID(),timer=setTimeout(()=>{requests.delete(requestId);reject(unavailable());},timeoutMs);
      requests.set(requestId,{resolve,reject,timer});
      try{frame.contentWindow.postMessage({...payload,channel,version,type,requestId},origin);}catch(error){clearTimeout(timer);requests.delete(requestId);reject(error);}
    });
  }
  return {connect,disconnect,cancel,request};
}
