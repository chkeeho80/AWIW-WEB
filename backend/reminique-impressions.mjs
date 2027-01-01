import { receiptKey as hash } from './reminique-keys.mjs';
import { sampleMedia } from './reminique-media.mjs';
import { consider,observe,ponder,wordless } from './reminique-interpret.mjs';
import { createCuriosity,sampleKey } from './reminique-curiosity.mjs';

const valid=id=>typeof id==='string'&&/^[\w-]{1,160}$/.test(id);
const kinds=['image','video','audio'];
const safe=s=>typeof s==='string'&&s.trim().length>0&&s.length<=420&&!/[\u0000-\u001f]|https?:|[/\\]{2}|[A-Za-z]:[\\/]|api[ _-]?key|password|비밀번호|\b(?:sk-|ghp_|github_pat_)\S{6,}/i.test(s);

/** So many works are thought about at once. */
const handful=10;
// What it knows of the works saved here. One is looked at on this PC while nobody needs it: what is seen and heard is written down. What it thinks of
// that comes from the connected AI, which is given those notes and nothing else: no file, no path, no title, no talk.
// A look is at a bounded sample, and a thought is its own: neither says what the person likes.
export function createImpressions({db,gallery,continuity,host,mind,getLikes}){
  db.exec('CREATE TABLE IF NOT EXISTS impression_control(id INTEGER PRIMARY KEY CHECK(id=1),automatic INTEGER NOT NULL,revision INTEGER NOT NULL);'+
    'INSERT OR IGNORE INTO impression_control VALUES(1,1,0);'+
    'CREATE TABLE IF NOT EXISTS impressions(asset TEXT PRIMARY KEY,version TEXT NOT NULL,stamp INTEGER NOT NULL,language TEXT NOT NULL,sample TEXT NOT NULL,content TEXT NOT NULL);'+
    'CREATE TABLE IF NOT EXISTS impression_skip(asset TEXT PRIMARY KEY,version TEXT NOT NULL);');
  const curiosity=createCuriosity(db);
  // Until 2027 the small AI on this PC thought for it, and made up what was not there. What it saw stays; the thoughts go, and come anew.
  for(const {asset,content} of db.prepare("SELECT asset,content FROM impressions WHERE json_extract(content,'$.by') IS NULL AND json_extract(content,'$.view') IS NOT NULL").all()){
    const {view,motif,...seen}=JSON.parse(content);
    db.prepare('UPDATE impressions SET content=? WHERE asset=?').run(JSON.stringify(seen),asset);
    db.prepare('DELETE FROM taste_choices WHERE asset=?').run(asset);
  }
  const prefs=db.prepare('SELECT automatic,revision FROM impression_control WHERE id=1');
  const all=db.prepare('SELECT * FROM impressions ORDER BY stamp DESC,rowid DESC LIMIT 120');
  const known=db.prepare('SELECT * FROM impressions WHERE asset=?');
  const skip=db.prepare('SELECT version FROM impression_skip WHERE asset=?');
  const allowed=db.prepare('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM excluded WHERE asset=?)');
  const deferred=new Map();
  let pending=null,closed=false;
  const stop=()=>pending?.abort();
  const automatic=()=>!!prefs.get().automatic;
  function visible(id,assets) {
    if(!valid(id)||!gallery?.reminiqueAssets||!gallery?.getDeletionAsset||!allowed.get(id))return;
    if(db.prepare('SELECT 1 FROM memory_omitted WHERE asset=?').get(id))return;
    const item=(assets||gallery.reminiqueAssets([id])).get(id);
    if(!item||!kinds.includes(item.media)||!safe(item.name))return;
    let source;
    try{source=gallery.getDeletionAsset(id);}catch{return;}
    if(source.availability!=='available'||!source.signature)return;
    return {id,kind:item.media,name:item.name.slice(0,120),version:hash([id,source.signature,item.media])};
  }
  function record(row,assets) {
    const item=row&&visible(row.asset,assets);
    if(!item || item.version!==row.version)return;
    return {...item,stamp:row.stamp,language:row.language,content:JSON.parse(row.content),sample:JSON.parse(row.sample)};
  }
  function list(state){
    if(!state.active)return [];
    const rows=all.all();
    if(!rows.length)return [];
    const assets=gallery.reminiqueAssets(rows.map(row=>row.asset));
    return rows.map(row=>record(row,assets)).filter(Boolean);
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
  function forget(){stop();mind.stop();db.exec('DELETE FROM impressions;DELETE FROM impression_skip');}
  function candidate(){
    // Only outputs explicitly saved in the app. A gallery scan alone never
    // authorizes idle analysis, nor do views, imports or membership in a folder.
    const rows=db.prepare("SELECT asset FROM memory_events WHERE action='saved' AND asset<>'' ORDER BY seq DESC LIMIT 60").all();
    if(!rows.length||!gallery?.reminiqueAssets)return;
    const assets=gallery.reminiqueAssets(rows.map(row=>row.asset));
    for(const {asset} of rows){
      const item=visible(asset,assets);
      if(item && known.get(asset)?.version!==item.version && skip.get(asset)?.version!==item.version &&
        !(deferred.get(item.version)>Date.now()))return item;
    }
  }
  // Looks at one it does not know yet.
  async function look(language,signal){
    const {automatic,revision}=prefs.get(),ko=language==='ko';
    if(!continuity.enabled()||!automatic)return {result:'paused'};
    if(pending)return {result:'busy'};
    const controller=pending=new AbortController();
    const bound=AbortSignal.any([controller.signal,AbortSignal.timeout(150000),...(signal?[signal]:[])]);
    let timer,checking=false,item;
    const check=async()=>{
      bound.throwIfAborted();
      if(closed||!continuity.enabled()||await host.busy?.())controller.abort();
      bound.throwIfAborted();
    };
    try {
      const state=continuity.snapshot();
      if(!state.active)return {result:'paused'};
      item=candidate(state);
      if(!item)return {result:'empty'};
      const {id,kind,version}=item;
      if(await host.busy?.())return {result:'busy'};
      const runtime=host.runtime,info=await runtime?.status();
      if(info?.queued||info?.activeModelId||['running','preparing'].includes(info?.status))return {result:'busy'};
      const model=info?.vision?.ready&&info.models?.find(m=>m.id===info.vision.modelId && m.installed);
      if(!info?.ready||!model)return {result:'unavailable'};
      timer=setInterval(async()=>{
        if(checking||bound.aborted)return;
        checking=true;
        try{await check();}catch{controller.abort();}finally{checking=false;}
      },2000);
      timer.unref?.();
      await check();
      const media=await sampleMedia(gallery,id,kind,bound);
      await check();
      const content=await observe(runtime,{signal:bound,cpuOnly:true,unloadAfter:true,modelId:model.id,samplingProfile:'grounded',beforeLoad:check},media,ko);
      await media.verify();
      await check();
      const latest=continuity.snapshot();
      bound.throwIfAborted();
      if(!latest.active||latest.revision!==state.revision||prefs.get().revision!==revision||visible(id)?.version!==version)return {result:'changed'};
      db.exec('BEGIN IMMEDIATE');
      try{
        db.prepare('DELETE FROM impression_skip WHERE asset=?').run(id);
        db.prepare('INSERT OR REPLACE INTO impressions VALUES(?,?,?,?,?,?)').run(id,version,Date.now(),language,JSON.stringify({...media.sample,key:sampleKey(media)}),JSON.stringify(content));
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
      // One unsupported file must not block the rest of the saved work.
      if(item){
        for(const [key,until] of deferred)if(until<=Date.now())deferred.delete(key);
        deferred.set(item.version,Date.now()+86400000);
      }
      return {result:'failed'};
    }finally{clearInterval(timer);pending=null;}
  }
  /** The state the records are in, when it may think about them. */
  const allowing=async()=>{const state=continuity.enabled()&&prefs.get().automatic&&continuity.snapshot();return state?.active?state:null;};
  const unthought=state=>list(state).filter(row=>!row.content.by&&!wordless(row));
  // Thinks about the works it has looked at, a handful at a time until none is left. One the AI would rather not speak of stays as it was seen.
  async function reflect(language){
    const ko=language==='ko',state=await allowing();
    if(!state)return {result:'paused'};
    if(!unthought(state).length)return {result:'empty'};
    return mind.quietly(async(think,signal)=>{
      let size=handful,done=0;
      for(let now=state;now;now=await allowing()){
        const works=unthought(now).slice(0,size);
        if(!works.length)break;
        const {revision}=prefs.get();
        let thoughts;
        try{thoughts=await consider(think,works,getLikes(),ko,signal);}
        catch(error){
          signal.throwIfAborted();
          // An answer that can not be used: by fewer at a time the one it stumbles over is found. Anything else is no answer at all, and is for later.
          if(error.code!=='invalid-ai-output')throw error;
          if(works.length>1){size=Math.ceil(works.length/3);continue;}
          thoughts=new Map();
        }
        if(!thoughts)return {result:'unavailable'};
        signal.throwIfAborted();
        if(prefs.get().revision!==revision)return {result:'changed'};
        for(const [n,{id,stamp,content,sample}] of works.entries()){
          const {choice,...said}=thoughts.get(n)||{};
          if(!db.prepare('UPDATE impressions SET content=? WHERE asset=? AND stamp=?').run(JSON.stringify({...content,...said,by:'mind'}),id,stamp).changes)continue;
          if(choice){curiosity.choose(id,stamp,sample.key||id,choice);done++;}
        }
        size=handful;
      }
      return {result:done?'thought':'empty',thoughts:done};
    });
  }
  // Goes on with a question of its own about works it has looked at.
  async function wonder(language){
    const state=await allowing();
    if(!state)return {result:'paused'};
    const rows=list(state),thread=curiosity.next(curiosity.profile(rows).questions);
    if(!thread)return {result:'empty'};
    return mind.quietly(async(think,signal)=>{
      try{
        const answer=await ponder(think,thread,rows,language==='ko',getLikes(),signal);
        if(!answer)return {result:'unavailable'};
        const latest=await allowing();
        signal.throwIfAborted();
        if(!latest||!curiosity.profile(list(latest)).questions.some(t=>t.version===thread.version))return {result:'changed'};
        curiosity.save(thread,answer);
        return {result:'pondered'};
      }catch(error){if(!signal.aborted)curiosity.defer(thread);throw error;}
    });
  }
  function turn(on){
    db.prepare('UPDATE impression_control SET automatic=?,revision=revision+1 WHERE id=1').run(Number(on));
    if(!on){stop();mind.stop();}
  }
  return {list,remove,forget,stop,automatic,turn,profile:curiosity.profile,look,reflect,wonder,due:state=>unthought(state).length,close(){closed=true;stop();}};
}
