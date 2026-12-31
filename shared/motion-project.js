import { motionText as tr } from './locales/composer-motion.js';
import { freshDraft, settledMotionLook, SIZES, LENGTHS, SWAP_LENGTHS } from './motion-authoring.js';
import { expectedSeconds, motionFrames, FPS } from './motion-time.js';
import { motionStock } from './motion-stock.js';
import { engineDown, onEngineReady, reportEngine, reportEngineError } from './comfy-engine.js';
import { environmentForNewWork } from './composer-execution-environment.js';
import { modelHubTarget } from './model-hub-address.js';
import { readMedia } from './read-media.js';

export const aspectOf = (width, height) => width > 0 && height > 0 ? width / height : 0;
export const activeMotion = job => ['queued','running'].includes(job?.status);
export const authoredMotion = value => Boolean(value.base || value.ref || value.jobId || value.jobIds?.length || value.draft?.prompt);
export const blankMotion = () => ({draft:freshDraft()});
export const validMotionId = id => typeof id==='string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id);
export function createMotionProject({api,environments,alive,paint,edited,title,navigate,toast,pollMs=2500}) {
  let timer, catalogTimer, unsubscribe, wayMemory={}, epoch=0, catalogRead=0;
  const state = { env: '', catalog: null, draft: freshDraft(), base: null, ref: null, look: null, refLook: null, job: null, takes: [], view: 'pair', picker: null, busy: false, uploading:'', stopping:false, error: '', loop: true, playing: true, bench: false, showSteps: false, measured: {} };
  // The ordered IDs survive partial reads. Selection is independent of take numbering.
  let historyIds=[], savedJob='', savedAsset='';
  // A look at a picture or video waits for ComfyUI's queue. One slot asks once: the look of what was there before is let go,
  // or the waiting ones take every connection the browser gives the app.
  const asking={base:null,ref:null};
  const letGo=slot=>{asking[slot]?.abort();asking[slot]=null};
  const askLook=(slot,path,body)=>{letGo(slot);asking[slot]=new AbortController();return api(route(path),{method:'POST',body,signal:asking[slot].signal})};
  const hasHistory=()=>historyIds.length>0;
  const snapshot=()=>JSON.parse(JSON.stringify({
    draft:state.draft,base:state.base,ref:state.ref,look:settledMotionLook(state.look),refLook:settledMotionLook(state.refLook),
    jobId:state.job?.id||savedJob,
    resultAssetId:state.job?.result?.assetId||(savedJob&&savedAsset)||state.takes.find(t=>t.result?.assetId)?.result.assetId||savedAsset,
    jobIds:historyIds,view:state.view
  }));
  async function restoreTakes(){
    if(!historyIds.length||!state.env)return;
    const own=epoch, ids=historyIds.slice(0,40);
    if(savedJob&&!ids.includes(savedJob))ids[ids.length-1]=savedJob;
    const found=await Promise.all(ids.map(id=>api(route('jobs/'+id)).catch(()=>null)));
    if(own!==epoch||!alive())return;
    const loaded=found.filter((job,i)=>job?.id===ids[i]&&historyIds.includes(job.id));
    if(loaded.length===historyIds.length)savedAsset='';
    state.takes=loaded;
    state.takes.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
    state.job??=(savedJob?state.takes.find(t=>t.id===savedJob):state.takes[0])||null;
    if(state.job)savedJob='';
    if(state.takes.some(activeMotion))poll();
  }
  const route = rest => `/api/comfy/environments/${encodeURIComponent(state.env)}/motion/${rest}`;
  const file = id => `/api/comfy/environments/${encodeURIComponent(state.env)}/video/sources/${encodeURIComponent(id)}/file`;
  const swapOn = () => state.draft.engine === 'swap';
  const wayCat = () => swapOn() ? (engineOff() ? state.catalog : state.catalog?.swap) : state.catalog;
  /** About how long the video now set up takes to make here. */
  const makingSeconds = () => { const d = state.draft, swap = swapOn(); return expectedSeconds({ engine: d.engine, seconds: d.seconds, quality: d.quality, pace: d.swapPace, ...(swap ? { width: state.ref?.width, height: state.ref?.height } : { width: d.width, height: d.height }) }, state.catalog?.past); };
  const usedSeconds = seconds => swapOn() ? seconds : motionFrames(seconds) / FPS;
  const engineOff = () => engineDown(state.env);
  const caughtUp = () => { if (!alive()) return; paint(); if (state.catalog?.ready) { if (state.base && !state.look) lookAtBase(); if (state.ref && !state.refLook) lookAtRef(); } };
  async function start(){
    const seq=++catalogRead;
    clearTimeout(catalogTimer);unsubscribe?.();
    const data=await environments();
    if(!alive()||seq!==catalogRead)return;
    state.catalog=null;
    state.env=environmentForNewWork(data.items)?.id||'';
    if(!state.env){state.error=tr('noEnvironment');return}
    state.error='';
    unsubscribe=onEngineReady(id=>{if(alive()&&id===state.env)void recheck()});
    await refreshCatalog();
  }
  function dispose(){
    epoch++;catalogRead++;letGo('base');letGo('ref');unsubscribe?.();clearTimeout(timer);clearTimeout(catalogTimer);
  }
  async function recheck(){
    if(state.env)await refreshCatalog();
    else {await start();if(alive())await restoreTakes()}
    caughtUp();
  }
  async function refreshCatalog(){
    const seq=++catalogRead;
    clearTimeout(catalogTimer);
    try{
      const catalog=await api(route('catalog'));
      if(seq!==catalogRead||!alive())return;
      state.catalog=catalog;reportEngine(state.env,'ready');
    }catch(error){
      if(seq!==catalogRead||!alive())return;
      const offline=reportEngineError(state.env,error);
      state.catalog={ready:false,reason:offline?'':error.message,swap:{ready:false}};
    }
    if(!state.catalog?.ready&&!engineOff()&&seq===catalogRead)catalogTimer=setTimeout(recheck,5000);
  }
  async function applySnapshot(value = {}) {
    const own=++epoch;
    letGo('base');letGo('ref');
    clearTimeout(timer); wayMemory={};
    state.uploading='';state.stopping=false;state.lastPicker=null;state.playing=true;state.busy=false;
    state.draft = { ...freshDraft(), ...(value.draft || {}), options: { ...freshDraft().options, ...(value.draft?.options || {}) } };
    state.base = value.base || null; state.ref = value.ref || null; state.look = value.look || null; state.refLook = value.refLook || null; state.view = value.view === 'single' ? 'single' : 'pair';
    state.job = null; if(state.env)state.error = ''; state.picker = null; state.bench = false; state.showSteps = false; state.measured = {};
    state.takes = [];
    // Every take made in this work is listed, newest first; older works kept only their last one.
    savedJob=validMotionId(value.jobId)?value.jobId:'';
    savedAsset=value.resultAssetId||'';
    historyIds=[...new Set([...(Array.isArray(value.jobIds)?value.jobIds:[]),savedJob].filter(validMotionId))];
    await restoreTakes();
    if(own!==epoch||!alive())return;
    paint();
    if (state.base && !state.look && state.catalog?.ready) lookAtBase();
    if (state.ref && !state.refLook && state.catalog?.ready) lookAtRef();
  }
  const hub = componentIds => navigate('comfy', modelHubTarget({ environmentId: state.env, bundleId: wayCat()?.bundleId || 'scail-2', returnTo: 'composer/motion', ...(componentIds ? { componentIds } : {}) }));
  function stepNow() {
    const job = state.job, running = job && ['queued', 'running'].includes(job.status);
    if (job && !state.bench && !running) return 'result';
    if (!state.base || !state.ref) return 'empty';
    return running && !state.bench ? 'running' : 'prep';
  }
  function aspects() {
    const m = state.measured, job = state.job, ref = state.ref, base = state.base;
    const refAr = m.ref || aspectOf(ref?.width || state.refLook?.width, ref?.height || state.refLook?.height);
    const result = m.result || (job?.engine === 'swap' ? 0 : aspectOf(job?.width, job?.height));
    return { ref: refAr, base: m.base || aspectOf(base?.width, base?.height), result, prepared: m.prepared || (job?.prepared ? result : refAr) };
  }
  const duration=()=>state.ref?.duration||state.refLook?.duration||0;
  // The lengths this way can make out of the chosen video, with the one that is set now.
  const lengths=()=>[...new Set([...(swapOn()?SWAP_LENGTHS:LENGTHS).filter(v=>!duration()||usedSeconds(v)<=duration()+.05),state.draft.seconds])].sort((a,b)=>a-b);
  // Never longer than the video itself: what is past its end would be its last frame standing still.
  function fit(){
    const d=state.draft,whole=duration();if(!whole)return;
    if(usedSeconds(d.seconds)>whole+.05)d.seconds=swapOn()?Math.max(SWAP_LENGTHS[0],Math.floor(whole*10)/10):LENGTHS.filter(v=>usedSeconds(v)<=whole+.05).at(-1)||LENGTHS[0];
    d.start=Math.max(0,Math.min(d.start,Math.floor((whole-usedSeconds(d.seconds))*10+1e-6)/10));
  }
  function segment(seg,value){
    const d=state.draft;
    if (seg === 'orientation') { d.orientation = value; [d.width, d.height] = SIZES[value]; }
    else if (seg === 'engine') {
      if (d.engine === value) return;
      // Each way has its own lengths; the music is kept by default when the person is swapped.
      // Coming back to a way brings back its own length and options instead of a guess from the other way.
      wayMemory[d.engine] = { seconds: d.seconds, sound: d.options.sound, frame: d.options.frame };
      d.engine = value === 'swap' ? 'swap' : 'scail';
      const kept = wayMemory[d.engine];
      if (kept) { d.seconds = kept.seconds; d.options.sound = kept.sound; d.options.frame = kept.frame; }
      else if (d.engine === 'swap') { d.seconds = 8; d.options.sound = true; d.options.frame = false; }
      else { d.seconds = LENGTHS.reduce((best, value) => Math.abs(value - d.seconds) < Math.abs(best - d.seconds) ? value : best, LENGTHS[0]); d.options.sound = false; d.options.frame = true; }
      fit();
    }else d[seg]=value;
    edited();paint();
  }
  function number(name,value){
    if(!Number.isFinite(value))return;
    state.draft[name]=['width','height'].includes(name)?Math.min(1280,Math.max(256,Math.round(value/32)*32)):Math.round(value*10)/10;
    fit();edited();paint();
  }
  function changeLength(dir){
    const list=lengths(),next=list[list.indexOf(state.draft.seconds)+dir];
    if(next)number('seconds',next);
  }
  /** The player knows how long the chosen video is before it has been looked at. */
  function lasts(seconds){if(state.ref&&!state.ref.duration&&seconds>0&&Number.isFinite(seconds)){state.ref.duration=seconds;fit();edited();paint()}}
  function moveStart(seconds){
    state.draft.start=Math.max(0,Math.round(seconds*10)/10);fit();
  }
  function remove(kind){
    delete state.measured[kind];letGo(kind);
    if(kind==='ref'){state.ref=null;state.refLook=null;state.draft.start=0}
    else {state.base=null;state.look=null}
    state.bench=true;edited();paint();
  }
  async function attach(kind,body,metadata,signal){
    if(!state.env||state.uploading||!alive()||!body)return false;
    const own=epoch;
    state.uploading=kind;state.error='';paint();
    try{
      const payload=body.assetId?{assetId:body.assetId}:{dataUrl:await readMedia(body,signal),name:body.name};
      if(own!==epoch||!alive())return false;
      const saved=await api(`/api/comfy/environments/${encodeURIComponent(state.env)}/video/sources`,{method:'POST',
        body:{...payload,mediaType:kind==='ref'?'video':'image',...(kind==='ref'?{purpose:'motion'}:{})}});
      if(own!==epoch||!alive())return false;
      if(!validMotionId(saved?.id)||!saved.url)throw Error(tr('failed'));
      const item=metadata||{};
      choose(kind,{id:saved.id,...(body.assetId?{assetId:body.assetId,from:'assets',duration:item.duration}:{from:'computer'}),
        name:String(body.name||item.name||'').replace(/\.[a-z0-9]+$/i,''),url:saved.url,width:saved.width||item.width,height:saved.height||item.height});
      return true;
    }catch(error){
      if(own===epoch&&alive()&&error.name!=='AbortError')state.error=error.message;
      return false;
    }finally{if(own===epoch){state.uploading='';paint()}}
  }
  const fromAsset=(kind,value)=>validMotionId(value?.assetId)&&attach(kind,value,value.asset);
  const useFile=(kind,file,signal)=>file&&attach(kind,file,null,signal);
  function choose(kind, value, start = 0) {
    if (state.picker) stock.closePicker();
    state.bench = true; delete state.measured[kind];
    if (kind === 'base') { state.base = value; state.look = null; lookAtBase(); }
    else { state.ref = value; state.refLook = null; moveStart(start); lookAtRef(); }
    edited(); paint();
  }
  async function lookAtBase() {
    if (!state.base || !state.env) return;
    const own=epoch, id = state.base.id; state.look = { loading: true }; paint();
    try { const look = await askLook('base', 'look', { baseSourceId: id }); if (alive()&&own===epoch&&state.base?.id === id) state.look = look; } catch (error) { if (error.name === 'AbortError') return; if (alive()&&own===epoch&&state.base?.id === id) state.look = { error: error.message }; }
    if(own===epoch&&alive()&&state.base?.id===id){edited();paint()}
  }
  async function lookAtRef() {
    if (!state.ref || !state.env) return;
    const own=epoch, id = state.ref.id; state.refLook = { loading: true }; paint();
    try {
      const look = await askLook('ref', 'look-reference', { referenceSourceId: id });
      if (alive()&&own===epoch&&state.ref?.id === id) { state.refLook = look; if (!state.ref.duration && look.duration) state.ref.duration = look.duration; if (!state.ref.width && look.width) Object.assign(state.ref, { width: look.width, height: look.height }); }
    } catch (error) { if (error.name === 'AbortError') return; if (alive()&&own===epoch&&state.ref?.id === id) state.refLook = { error: error.message, badges: [] }; }
    if(own===epoch&&alive()&&state.ref?.id===id){fit();edited();paint()}
  }
  function selectTake(job){
    savedJob='';state.job=job;state.playing=true;state.bench=false;state.showSteps=false;
    delete state.measured.result;delete state.measured.prepared;
  }
  function removeTake(id){
    if(state.takes.some(t=>t.id===id&&activeMotion(t)))return;
    historyIds=historyIds.filter(key=>key!==id);
    state.takes=state.takes.filter(take=>take.id!==id);
    if(state.job?.id===id)selectTake(state.takes[0]||null);
    edited();paint();
  }
  async function make() {
    if(state.busy||state.uploading||state.takes.some(activeMotion)||!wayCat()?.ready)return;
    const d = state.draft, own=epoch; state.error = '';
    if (!state.base || !state.ref) { state.error = tr('needInputs'); paint(); return; }
    state.busy = true; paint();
    try {
      const job = await api(route('jobs'), { method: 'POST', body: { engine: swapOn() ? 'swap' : 'scail', baseSourceId: state.base.id, referenceSourceId: state.ref.id, start: d.start, seconds: d.seconds, width: d.width, height: d.height,
        quality: d.quality, prompt: '', title: title(), options: swapOn() && d.swapPace === 'fast' ? { ...d.options, windowFrames: 124 } : d.options, ...(state.ref.source ? { source: state.ref.source } : {}) } });
      if(own!==epoch||!alive())return;
      if(!validMotionId(job?.id))throw Error(tr('failed'));
      historyIds=[job.id,...historyIds.filter(id=>id!==job.id)];
      selectTake(job);state.takes=[job,...state.takes.filter(take=>take.id!==job.id)];edited();poll();
    } catch (error) { if(own===epoch)state.error=error.message; } finally { if(own===epoch){state.busy=false;paint()} }
  }
  // A take's own picture, video and settings, put back to make a variation of it.
  function reuse(job) {
    state.measured={};
    const d = state.draft;
    Object.assign(d, { engine: job.engine === 'swap' ? 'swap' : 'scail', start: job.start, seconds: job.seconds, ...(job.engine === 'swap' ? {} : { width: job.width, height: job.height }), quality: job.quality || d.quality, prompt: job.prompt || '', orientation: (job.engine === 'swap' ? d.width > d.height : job.width > job.height) ? 'landscape' : 'portrait', options: { ...d.options, ...job.options } });
    // The pace comes back from the window the job used; tuning values stay with that job.
    if (d.engine === 'swap') d.swapPace = job.options?.tune?.windowFrames || job.options?.windowFrames === 124 ? 'fast' : 'detail';
    if (d.options) { delete d.options.tune; delete d.options.seed; delete d.options.windowFrames; }
    if (state.base?.id !== job.baseSourceId) { state.base = { id: job.baseSourceId, from: 'assets', name: job.title, url: file(job.baseSourceId) }; state.look = null; lookAtBase(); }
    if (state.ref?.id !== job.referenceSourceId) { state.ref = { id: job.referenceSourceId, from: 'assets', name: job.source?.title || job.title, url: file(job.referenceSourceId), ...(job.source ? { source: job.source } : {}) }; state.refLook = null; lookAtRef(); }
    state.bench = true; state.showSteps = false; toast(tr('settingsBack')); edited(); paint();
  }
  function replace(take,job){
    if(!alive()||job?.id!==take.id||!state.takes.includes(take))return;
    state.takes=state.takes.map(row=>row===take?job:row);
    if(state.job?.id===take.id)state.job=job;
    if(!activeMotion(job))edited();
    paint();
  }
  function poll(){
    clearTimeout(timer);
    if(!alive()||!state.takes.some(activeMotion))return;
    const own=epoch;
    timer=setTimeout(async()=>{
      await Promise.all(state.takes.filter(activeMotion).map(async take=>{
        try{const job=await api(route('jobs/'+take.id));if(!state.stopping)replace(take,job)}
        catch{/* Keep the last status for the next poll. */}
      }));
      if(alive()&&own===epoch)poll();
    },pollMs);
  }
  async function stop(id){
    const take=state.takes.find(t=>t.id===id&&activeMotion(t));
    if(!take||state.stopping)return;
    const own=epoch;
    state.stopping=true;paint();
    try{replace(take,await api(route('jobs/'+id+'/stop'),{method:'POST',body:{}}))}
    catch(error){if(own===epoch)state.error=error.message}
    finally{if(own===epoch){state.stopping=false;poll();paint()}}
  }
  const stock=motionStock({state,api,route,paint,toast,choose});
  return {state,file,hasHistory,applySnapshot,snapshot,start,dispose,route,wayCat,swapOn,usedSeconds,makingSeconds,engineOff,recheck,hub,
    stepNow,aspects,lengths,duration,lasts,moveStart,number,segment,changeLength,remove,fromAsset,useFile,selectTake,removeTake,
    make,reuse,stop,...stock};
}
