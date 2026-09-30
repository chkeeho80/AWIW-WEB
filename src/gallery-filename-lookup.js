// Reads shared lookup progress without blocking the image detail or its editor.
export function createGalleryFilenameLookup({request,getDetail,onDetail,onError}={}){
 let generation=0,timer=null,current=null;
 const waiting=d=>(d?.relations||[]).some(r=>['queued','searching'].includes(r.filenameLookup?.status));
 const idle=d=>(d?.relations||[]).some(r=>r.filenameLookup?.status==='idle');
 const revision=d=>String(d?.modelLinksRevision||'');
 function stop(){generation++;clearTimeout(timer);timer=null;current=null;}
 function start({force=false}={}){
  const detail=getDetail();if(!detail?.id)return;
  if(current?.id===detail.id&&current.revision===revision(detail))return;
  stop();if(!force&&!idle(detail)&&!waiting(detail))return;
  const run={id:detail.id,revision:revision(detail),generation};current=run;
  const valid=()=>current===run&&generation===run.generation&&getDetail()?.id===run.id&&revision(getDetail())===run.revision;
  const schedule=()=>{if(valid())timer=setTimeout(()=>step(false),1500);};
  async function step(submit){
   if(!valid())return;
   try{
    const result=await request('/api/gallery/images/'+encodeURIComponent(run.id)+(submit?'/model-lookup':''),submit?'POST':'GET',submit?{force}:undefined);
    if(!valid())return;
    if(result.id!==run.id||revision(result)!==run.revision){stop();return;}
    onDetail?.(result);
    if(waiting(result))schedule();else current=null;
   }catch(error){if(valid()){current=null;if(error.name!=='AbortError')onError?.(error);}}
  }
  // Resume an existing shared job with a cheap read; only new work uses POST.
  void step(force||idle(detail));
 }
 return{start,stop};
}
