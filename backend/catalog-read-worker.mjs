import {Worker} from 'node:worker_threads';

// Only internal, fixed catalog operations cross this boundary. Neither SQL nor
// database paths are accepted from HTTP/MCP callers. Heavy read transactions
// must not hold the application's request thread while they aggregate.
export function createCatalogReadWorker({kind,filename,ownerStartedAt,maxPending=32,timeoutMs=30000}={}) {
  let worker=null,current=null,sequence=0,closed=false,stopping=null;
  const queue=[],pending=new Map();
  const failure=(message,statusCode=503)=>Object.assign(new Error(message),{statusCode});
  function finish(job,cause,value){
    clearTimeout(job.timer);job.signal?.removeEventListener('abort',job.abort);
    pending.delete(job.key);cause?job.reject(cause):job.resolve(value);
  }
  function failAll(cause){
    const jobs=[current,...queue].filter(Boolean);current=null;queue.length=0;
    for(const job of jobs)finish(job,cause);
  }
  function cancel(job,cause){
    if(current===job){
      const instance=worker;worker=null;current=null;finish(job,cause);
      const stopped=instance?.terminate();stopping=stopped;
      void stopped?.finally(()=>{if(stopping===stopped){stopping=null;pump();}});
    }else{
      const index=queue.indexOf(job);if(index>=0){queue.splice(index,1);finish(job,cause);}
    }
  }
  function start(){
    if(worker)return worker;
    const instance=new Worker(new URL('./catalog-read-worker-thread.mjs',import.meta.url),{workerData:{kind,filename,ownerStartedAt}});
    worker=instance;
    instance.on('message',message=>{
      if(instance!==worker||message.id!==current?.id)return;
      const job=current;current=null;
      finish(job,message.error?failure(message.error.message,message.error.statusCode):null,message.result);pump();
    });
    instance.on('error',()=>{if(instance===worker){worker=null;failAll(failure('The catalog reader is unavailable.'));void instance.terminate();}});
    instance.on('exit',()=>{if(instance===worker){worker=null;failAll(failure('The catalog reader stopped.'));}});
    instance.unref();return instance;
  }
  function pump(){
    if(closed||current||stopping)return;
    current=queue.shift();if(!current){worker?.unref();return;}
    try{const instance=start();instance.ref();instance.postMessage({id:current.id,payload:current.payload});}
    catch{const job=current;current=null;finish(job,failure('The catalog reader could not start.'));queueMicrotask(pump);}
  }
  function read(payload,{signal}={}){
    if(closed)return Promise.reject(failure('The catalog reader is closed.'));
    if(signal?.aborted)return Promise.reject(failure('The catalog read was aborted.',499));
    // Coalesce ordinary poll bursts; aborted requests retain independent ownership.
    const key=JSON.stringify(payload)+(signal?':'+(++sequence):'');
    if(pending.has(key))return pending.get(key);
    if(queue.length+(current?1:0)>=maxPending)return Promise.reject(failure('The catalog reader is busy. Try again shortly.',429));
    let job;
    const promise=new Promise((resolve,reject)=>{
      job={id:++sequence,key,payload:structuredClone(payload),resolve,reject,signal};
      job.abort=()=>cancel(job,failure('The catalog read was aborted.',499));
      job.timer=setTimeout(()=>cancel(job,failure('The catalog read timed out.',504)),timeoutMs);
      job.timer.unref?.();signal?.addEventListener('abort',job.abort,{once:true});
    });
    pending.set(key,promise);queue.push(job);pump();return promise;
  }
  async function close(){closed=true;const instance=worker;worker=null;failAll(failure('The catalog reader is closed.'));await Promise.all([stopping,instance?.terminate()]);}
  return{read,close};
}
