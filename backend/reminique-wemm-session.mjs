import { freemem } from 'node:os';

export const wemmMemoryLow=(available=freemem)=>available()<6*1024**3;

// The asset service serializes operations. An idle process owns only the
// model, never a queued job. Application activity cannot cancel a foreground
// search; disable, close, explicit cancellation and the deadline can.
export function createWemmSession({ start, busy, dimension=512, available=freemem,
  idleMs=60_000, pollMs=2_000, timeoutMs=120_000 }) {
  let current, draining, sequence=0;
  const interrupted=()=>new Error('Embedding interrupted');
  const low=()=>wemmMemoryLow(available);

  function clearIdle(s) {
    clearTimeout(s.idle);
    clearInterval(s.poll);
    s.watch=null;
  }
  function reference(s,active) {
    const method=active?'ref':'unref';
    for(const handle of [s.child,s.child.stdin,s.child.stdout])handle[method]?.();
  }
  function stop(s,force=false) {
    if(!s||s!==current)return draining;
    current=undefined;
    draining=s.closed;
    reference(s,true);
    clearIdle(s);
    const job=s.job;
    if(job)job.finish(interrupted());
    if(!s.exited){
      if(job||force)s.child.kill();
      else{
        // EOF also handles normal shutdown of the owning Node process.
        s.child.stdin.end();
        s.reap=setTimeout(()=>s.child.kill(),1500);
      }
    }
    return draining;
  }
  function watch(s) {
    if(low())return stop(s);
    reference(s,false);
    const token=s.watch={};
    const active=()=>current===s&&s.watch===token;
    let checking=false, untilCheck=0;
    async function poll() {
      if(!active())return;
      if(low())return stop(s);
      if(!busy||checking)return;
      // A full host snapshot can query every Comfy queue. Wait for a pause
      // in searches, coalesce activity signals and check for external jobs
      // less often. Low memory above is always checked on each tick.
      untilCheck-=pollMs;
      if(!s.recheck&&untilCheck>0)return;
      s.recheck=false;
      untilCheck=16_000;
      checking=true;
      try {
        const occupied=await busy();
        if(occupied&&active())stop(s);
      } catch { if(active())stop(s); }
      finally { checking=false; }
    }
    s.idle=setTimeout(()=>stop(s),idleMs);
    s.poll=setInterval(poll,pollMs);
    s.idle.unref();s.poll.unref();
  }
  function accept(s,chunk) {
    const job=s.job;
    if(!job||job.data.length+chunk.length>256*1024)return stop(s,true);
    job.data+=chunk;
    const end=job.data.indexOf('\n');
    if(end===-1)return;
    try {
      const {id,vectors}=JSON.parse(job.data);
      if(end!==job.data.length-1||id!==job.id||!Array.isArray(vectors)||vectors.length!==job.count||
         !vectors.every(v=>Array.isArray(v)&&v.length===dimension&&v.every(Number.isFinite)&&Math.hypot(...v)>1e-9))
        throw interrupted();
      job.finish(null,vectors);
      watch(s);
    } catch { stop(s,true); }
  }
  function launch(version) {
    const child=start();
    const s={child,version};
    s.closed=new Promise(resolve=>child.once('close',()=>{
      s.exited=true;
      clearTimeout(s.reap);
      stop(s);
      if(draining===s.closed)draining=undefined;
      resolve();
    }));
    const fail=()=>stop(s,true);
    child.on('error',fail);
    child.stdin.on('error',fail);
    child.stdout.on('error',fail);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',chunk=>accept(s,chunk));
    return s;
  }
  async function run(version,items,pictures,signal) {
    signal.throwIfAborted();
    if(current?.job)throw new Error('Asset search busy');
    if(current&&current.version!==version)stop(current);
    if(draining)await draining;
    signal.throwIfAborted();
    if(current?.job)throw new Error('Asset search busy');
    const s=current??=launch(version);
    clearIdle(s);
    reference(s,true);
    const id=++sequence;
    return new Promise((resolve,reject)=>{
      const cancel=()=>stop(s,true);
      const timer=setTimeout(cancel,timeoutMs);
      s.job={id,count:items.length,data:'',finish(error,result) {
        clearTimeout(timer);
        signal.removeEventListener('abort',cancel);
        s.job=null;
        if(error)reject(signal.aborted?signal.reason:error);
        else resolve(result);
      }};
      signal.addEventListener('abort',cancel,{once:true});
      try {
        const header=Buffer.from(JSON.stringify({id,items})+'\n');
        s.child.stdin.write(Buffer.concat([header,...pictures]));
      } catch { cancel(); }
    });
  }
  return {
    run,
    activity() { if(current)current.recheck=true; },
    release:()=>stop(current),
  };
}
