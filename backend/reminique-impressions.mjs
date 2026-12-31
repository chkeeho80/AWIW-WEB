import { receiptKey as hash } from './reminique-keys.mjs';
import { sampleMedia } from './reminique-media.mjs';
import { interpretSample,ponder } from './reminique-interpret.mjs';
import { createCuriosity,sampleKey } from './reminique-curiosity.mjs';

const valid=id=>typeof id==='string'&&/^[\w-]{1,160}$/.test(id);
const topics={image:['imageShape','pickedImage'],video:['direction','sound','duration','pickedVideo','tempo'],audio:['tempo','sound']};
const safe=s=>typeof s==='string'&&s.trim().length>0&&s.length<=420&&!/[\u0000-\u001f]|https?:|[/\\]{2}|[A-Za-z]:[\\/]|api[ _-]?key|password|비밀번호|\b(?:sk-|ghp_|github_pat_)\S{6,}/i.test(s);

// What it makes of the works saved here, looked at one at a time while nobody needs the computer.
// These are interpretations of bounded samples, never user preference signals.
// The model never receives a file path, asset ID, title or a user's chat history.
export function createImpressions({db,gallery,continuity,host,dreamBusy,getLikes}){
  db.exec('CREATE TABLE IF NOT EXISTS impression_control(id INTEGER PRIMARY KEY CHECK(id=1),automatic INTEGER NOT NULL,revision INTEGER NOT NULL);'+
    'INSERT OR IGNORE INTO impression_control VALUES(1,1,0);'+
    'CREATE TABLE IF NOT EXISTS impressions(asset TEXT PRIMARY KEY,version TEXT NOT NULL,stamp INTEGER NOT NULL,language TEXT NOT NULL,sample TEXT NOT NULL,content TEXT NOT NULL);'+
    'CREATE TABLE IF NOT EXISTS impression_skip(asset TEXT PRIMARY KEY,version TEXT NOT NULL);');
  const curiosity=createCuriosity(db);
  const prefs=db.prepare('SELECT automatic,revision FROM impression_control WHERE id=1');
  const all=db.prepare('SELECT * FROM impressions ORDER BY stamp DESC,rowid DESC LIMIT 120');
  const known=db.prepare('SELECT * FROM impressions WHERE asset=?');
  const skip=db.prepare('SELECT version FROM impression_skip WHERE asset=?');
  const allowed=db.prepare('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM excluded WHERE asset=?)');
  const deferred=new Map();
  let pending=null,closed=false;
  const stop=()=>pending?.abort();
  const automatic=()=>!!prefs.get().automatic;
  function visible(id,omitted,assets) {
    if(!valid(id)||!gallery?.reminiqueAssets||!gallery?.getDeletionAsset||omitted.has('medium')||!allowed.get(id))return;
    if(db.prepare('SELECT 1 FROM memory_omitted WHERE asset=?').get(id))return;
    const item=(assets||gallery.reminiqueAssets([id])).get(id);
    if(!item||!topics[item.media]||topics[item.media].some(t=>omitted.has(t))||!safe(item.name))return;
    let source;
    try{source=gallery.getDeletionAsset(id);}catch{return;}
    if(source.availability!=='available'||!source.signature)return;
    return {id,kind:item.media,name:item.name.slice(0,120),version:hash([id,source.signature,item.media])};
  }
  function record(row,omitted,assets) {
    const item=row&&visible(row.asset,omitted,assets);
    if(!item || item.version!==row.version)return;
    return {...item,stamp:row.stamp,language:row.language,content:JSON.parse(row.content),sample:JSON.parse(row.sample)};
  }
  function list(state){
    if(!state.active)return [];
    const rows=all.all();
    if(!rows.length)return [];
    const assets=gallery.reminiqueAssets(rows.map(row=>row.asset));
    return rows.map(row=>record(row,state.omitted,assets)).filter(Boolean);
  }
  // Reuse only existing, version-matched frame colors. No new sampling or
  // model call, and the interpretation text is never a taste signal.
  function frameColors(id,kind,omitted) {
    if (!automatic()) return;
    const row=known.get(id);
    if (!row) return;
    const item=visible(id,omitted);
    if (item?.kind!==kind || item.version!==row.version) return;
    try { return JSON.parse(row.sample).frames; } catch { return; }
  }
  function remove(id) {
    stop();
    const row=known.get(id);
    if(!row)return;
    db.prepare('INSERT OR REPLACE INTO impression_skip VALUES(?,?)').run(id,row.version);
    db.prepare('DELETE FROM impressions WHERE asset=?').run(id);
    // Remove only derived dreams. Never touch user-created cards or source media.
    for(const dream of db.prepare('SELECT id,refs FROM dream_journal').all()){
      if(JSON.parse(dream.refs).some(r=>r.key==='s:'+id))db.prepare('DELETE FROM dream_journal WHERE id=?').run(dream.id);
    }
  }
  /** Every thought it had looking at a work, and with it what drew it, what it wondered and what it found alike. */
  function forget(){stop();db.exec('DELETE FROM impressions;DELETE FROM impression_skip');}
  function candidate(state){
    // Only outputs explicitly saved in the app. A gallery scan alone never
    // authorizes idle analysis, nor do views, imports or membership in a folder.
    const rows=db.prepare("SELECT asset FROM memory_events WHERE action='saved' AND asset<>'' ORDER BY seq DESC LIMIT 60").all();
    if(!rows.length||!gallery?.reminiqueAssets)return;
    const assets=gallery.reminiqueAssets(rows.map(row=>row.asset));
    for(const {asset} of rows){
      const item=visible(asset,state.omitted,assets);
      if(item && known.get(asset)?.version!==item.version && skip.get(asset)?.version!==item.version &&
        !(deferred.get(item.version)>Date.now()))return item;
    }
  }
  // `wonder`: goes on with a question of its own about works it has looked at. Otherwise it looks at one it does not know yet.
  async function run(wonder,language,signal){
    const {automatic,revision}=prefs.get(),likes=getLikes(),ko=language==='ko';
    if(!continuity.enabled()||!automatic)return {result:'paused'};
    if(pending||dreamBusy())return {result:'busy'};
    const controller=pending=new AbortController();
    const bound=AbortSignal.any([controller.signal,AbortSignal.timeout(150000),...(signal?[signal]:[])]);
    let timer,checking=false,item,thread;
    const check=async()=>{
      bound.throwIfAborted();
      if(closed||!continuity.enabled()||dreamBusy()||await host.busy?.())controller.abort();
      bound.throwIfAborted();
    };
    try {
      const state=await continuity.snapshot();
      if(!state.active)return {result:'paused'};
      const rows=wonder?list(state):[];
      if(wonder&&!(thread=curiosity.next(curiosity.profile(rows).questions)))return {result:'empty'};
      item=wonder?rows.find(r=>r.id===thread.start.id):candidate(state);
      if(!item)return {result:'empty'};
      const {id,kind,version}=item;
      if(await host.busy?.())return {result:'busy'};
      const runtime=host.runtime,info=await runtime?.status();
      if(info?.queued||info?.activeModelId||['running','preparing'].includes(info?.status))return {result:'busy'};
      const model=wonder?info?.models?.find(m=>m.installed&&m.selected&&!m.vision)||info?.models?.find(m=>m.installed&&m.selected):
        info?.vision?.ready&&info.models?.find(m=>m.id===info.vision.modelId && m.installed);
      if(!info?.ready||!model)return {result:'unavailable'};
      timer=setInterval(async()=>{
        if(checking||bound.aborted)return;
        checking=true;
        try{await check();}catch{controller.abort();}finally{checking=false;}
      },2000);
      timer.unref?.();
      const options={signal:bound,cpuOnly:true,unloadAfter:true,modelId:model.id,samplingProfile:'grounded',beforeLoad:check};
      await check();
      let content,media,answer,choice;
      if(wonder)answer=await ponder(runtime,options,thread,rows,ko,likes);
      else{
        media=await sampleMedia(gallery,id,kind,bound);
        await check();
        content=await interpretSample(runtime,options,kind,media,ko,v=>{choice=v;},likes);
        await media.verify();
      }
      await check();
      const latest=await continuity.snapshot();
      bound.throwIfAborted();
      if(!latest.active||latest.revision!==state.revision||prefs.get().revision!==revision||visible(id,latest.omitted)?.version!==version||
        (wonder&&!curiosity.profile(list(latest)).questions.some(t=>t.version===thread.version)))return {result:'changed'};
      if(wonder){
        curiosity.save(thread,answer);
        return {result:'pondered'};
      }
      db.exec('BEGIN IMMEDIATE');
      try{
        db.prepare('DELETE FROM impression_skip WHERE asset=?').run(id);
        const stamp=Date.now();
        db.prepare('INSERT OR REPLACE INTO impressions VALUES(?,?,?,?,?,?)').run(id,version,stamp,language,JSON.stringify(media.sample),JSON.stringify(content));
        if(choice)curiosity.choose(id,stamp,sampleKey(media),choice);
        const evicted=db.prepare('SELECT asset,version FROM impressions ORDER BY stamp DESC,rowid DESC LIMIT -1 OFFSET 120').all();
        for(const entry of evicted){
          db.prepare('INSERT OR REPLACE INTO impression_skip VALUES(?,?)').run(entry.asset,entry.version);
          db.prepare('DELETE FROM impressions WHERE asset=?').run(entry.asset);
        }
        db.exec('COMMIT');
        deferred.delete(version);
      }catch(e){db.exec('ROLLBACK');throw e;}
      return {result:'created'};
    }catch{
      if(controller.signal.aborted||signal?.aborted)return {result:'stopped'};
      if(thread)curiosity.defer(thread);
      // One unsupported file must not block the rest of the saved work.
      else if(item){
        for(const [key,until] of deferred)if(until<=Date.now())deferred.delete(key);
        deferred.set(item.version,Date.now()+86400000);
      }
      return {result:'failed'};
    }finally{clearInterval(timer);pending=null;}
  }
  function turn(on){
    db.prepare('UPDATE impression_control SET automatic=?,revision=revision+1 WHERE id=1').run(Number(on));
    if(!on)stop();
  }
  return {list,frameColors,remove,forget,stop,automatic,turn,profile:curiosity.profile,busy:()=>!!pending,
    look:(language,signal)=>run(false,language,signal),wonder:(language,signal)=>run(true,language,signal),close(){closed=true;stop();}};
}
