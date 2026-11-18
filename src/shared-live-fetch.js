// Share in-flight, bounded shell snapshots. Mutations and private content
// never enter this cache; each consumer owns its abort and response body.
const owners=new WeakMap();
const paths=new Set(['/api/comfy/environments','/api/comfy/system/resources','/api/activity/work?limit=8']);
export async function sharedLiveFetch(fetcher,path,options={}){
  if(!paths.has(path)||(options.method&&options.method!=='GET'))return fetcher(path,options);
  const headers=new Headers(options.headers);
  if(options.credentials||options.body||[...headers].some(([name,value])=>name!=='accept'||value!=='application/json'))return fetcher(path,options);
  const signal=options.signal;
  if(signal?.aborted)throw new DOMException('The request was aborted.','AbortError');
  let cache=owners.get(fetcher);if(!cache){cache=new Map();owners.set(fetcher,cache);}
  let entry=cache.get(path);
  if(!entry||entry.until<Date.now()){
    const controller=new AbortController();entry={until:Infinity,consumers:0,controller};const own=entry;
    entry.promise=Promise.resolve(fetcher(path,{...options,signal:controller.signal})).then(response=>{
      own.until=0;if(cache.get(path)===own)cache.delete(path);return response;
    },cause=>{if(cache.get(path)===own)cache.delete(path);throw cause;});cache.set(path,entry);
  }
  entry.consumers++;let abort,released=false;
  const release=()=>{if(released)return;released=true;entry.consumers--;if(!entry.consumers&&entry.until===Infinity){if(cache.get(path)===entry)cache.delete(path);entry.controller.abort();}};
  const canceled=new Promise((_,reject)=>{abort=()=>{release();reject(new DOMException('The request was aborted.','AbortError'));};signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();});
  try{const response=await Promise.race([entry.promise,canceled]);return response.clone?response.clone():response;}
  finally{signal?.removeEventListener('abort',abort);release();}
}
