import {Worker} from 'node:worker_threads';

export function createImageMetadataReader({maxPending=256}={}){
  let worker=null,current=null,sequence=0,closed=false,closing=null;
  const foreground=[],background=[];
  const error=(message,statusCode=503)=>Object.assign(new Error(message),{statusCode});
  function failAll(cause){const jobs=[current,...foreground,...background].filter(Boolean);current=null;foreground.length=background.length=0;for(const job of jobs)job.reject(cause);}
  function getWorker(){
    if(worker)return worker;
    const instance=new Worker(new URL('./gallery-metadata-worker.mjs',import.meta.url));worker=instance;
    instance.on('message',message=>{
      if(closed||instance!==worker||message.id!==current?.id)return;
      const job=current;current=null;
      if(message.error)job.reject(Object.assign(new Error(message.error.message),{code:message.error.code}));else job.resolve(message.result);
      pump();
    });
    instance.on('error',cause=>{if(!closed&&instance===worker){worker=null;failAll(cause);}});
    instance.on('exit',code=>{if(!closed&&instance===worker){worker=null;failAll(error('The image metadata worker stopped ('+code+').'));}});
    instance.unref();return instance;
  }
  function pump(){
    if(closed||current)return;
    const next=foreground.shift()||background.shift();
    if(!next){worker?.unref();return;}
    current=next;
    try{const instance=getWorker();instance.ref();instance.postMessage({id:next.id,fd:next.handle.fd,size:next.size,options:next.options});}
    catch(cause){current=null;next.reject(cause);queueMicrotask(pump);}
  }
  function read(handle,size,options={}, {priority='foreground'}={}){
    if(closed)return Promise.reject(error('The image metadata reader is closed.'));
    if(foreground.length+background.length+(current?1:0)>=maxPending)return Promise.reject(error('Image metadata preparation is busy. Try again shortly.',429));
    if(!Number.isInteger(handle?.fd)||handle.fd<0)return Promise.reject(error('The image descriptor is unavailable.',409));
    return new Promise((resolve,reject)=>{(priority==='background'?background:foreground).push({id:++sequence,handle,size,options,resolve,reject});pump();});
  }
  async function close(){
    if(closing)return closing;closed=true;
    closing=(async()=>{await worker?.terminate();worker=null;failAll(error('The image metadata reader was stopped.'));})();return closing;
  }
  return{read,close};
}
