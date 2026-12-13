import { createHash } from 'node:crypto';
import { isWorkspaceRequest } from './reminique-assist.mjs';
import { sampleMedia } from './reminique-media.mjs';
import { interpretSample,discussImpression,compareImpressions,considerExisting,ponder } from './reminique-interpret.mjs';
import { sampleKey,tasteCue } from './reminique-taste.mjs';

const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const valid=id=>typeof id==='string'&&/^[\w-]{1,160}$/.test(id);
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const topics={image:['imageShape','pickedImage'],video:['direction','sound','duration','pickedVideo','tempo'],audio:['tempo','sound']};
const safe=s=>typeof s==='string'&&s.trim().length>0&&s.length<=420&&!/[\u0000-\u001f]|https?:|[/\\]{2}|[A-Za-z]:[\\/]|api[ _-]?key|password|비밀번호|\b(?:sk-|ghp_|github_pat_)\S{6,}/i.test(s);
function companion(row,collection){
  const others=collection.filter(x=>x.id!==row.id);
  return others.find(x=>x.content.motif===row.content.motif && row.kind!==x.kind)||
    others.find(x=>x.content.motif===row.content.motif);
}

// These are interpretations of bounded samples, never user preference signals.
// The model never receives a file path, asset ID, title or a user's chat history.
export function createImpressions({db,gallery,continuity,host,dreamBusy,reflectionFor,getTaste,getDreams}){
  db.exec('CREATE TABLE IF NOT EXISTS impression_control(id INTEGER PRIMARY KEY CHECK(id=1),automatic INTEGER NOT NULL,revision INTEGER NOT NULL);'+
    'INSERT OR IGNORE INTO impression_control VALUES(1,1,0);'+
    'CREATE TABLE IF NOT EXISTS impressions(asset TEXT PRIMARY KEY,version TEXT NOT NULL,stamp INTEGER NOT NULL,language TEXT NOT NULL,sample TEXT NOT NULL,content TEXT NOT NULL);'+
    'CREATE TABLE IF NOT EXISTS impression_skip(asset TEXT PRIMARY KEY,version TEXT NOT NULL);');
  const prefs=db.prepare('SELECT automatic,revision FROM impression_control WHERE id=1');
  const all=db.prepare('SELECT * FROM impressions ORDER BY stamp DESC,rowid DESC LIMIT 120');
  const known=db.prepare('SELECT * FROM impressions WHERE asset=?');
  const skip=db.prepare('SELECT version FROM impression_skip WHERE asset=?');
  const allowed=db.prepare('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM excluded WHERE asset=?)');
  const deferred=new Map();
  let pending=null,closed=false;
  const stop=()=>pending?.abort();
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
    if (!prefs.get().automatic) return;
    const row=known.get(id);
    if (!row) return;
    const item=visible(id,omitted);
    if (item?.kind!==kind || item.version!==row.version) return;
    try { return JSON.parse(row.sample).frames; } catch { return; }
  }
  function remove(id,ignore=true) {
    stop();
    const row=known.get(id);
    if(!row)return;
    if(ignore)db.prepare('INSERT OR REPLACE INTO impression_skip VALUES(?,?)').run(id,row.version);
    db.prepare('DELETE FROM impressions WHERE asset=?').run(id);
    // Remove only derived dreams. Never touch user-created cards or source media.
    for(const dream of db.prepare('SELECT id,refs FROM dream_journal').all()){
      if(JSON.parse(dream.refs).some(r=>r.key==='s:'+id))db.prepare('DELETE FROM dream_journal WHERE id=?').run(dream.id);
    }
  }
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
  async function run(body,signal){
    const idleWonder=body.action==='idleWonder',wonder=idleWonder||body.action==='ponder'||body.action==='wonderReply';
    const {automatic,revision}=prefs.get(),auto=body.action==='idle'||idleWonder,ask=body.action==='ask';
    const compare=body.action==='compare',consider=body.action==='consider',usesExisting=ask||compare||consider||wonder;
    const taste=getTaste(),settings=taste.settings();
    if((consider||wonder)&&!settings.enabled)return {result:'paused'};
    const ko=body.language==='ko';
    if(!continuity.enabled()||(auto&&!automatic))return {result:'paused'};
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
      const rows=usesExisting?list(state):[];
      if(wonder){
        const threads=(await taste.profile(rows,getDreams,true)).questions||[];
        thread=idleWonder?taste.curiosity.next(threads):threads.find(t=>t.id===body.thread&&t.version===body.version);
        if(!thread)return {result:idleWonder?'empty':'changed'};
        if(body.action==='wonderReply'&&!thread.question)return {result:'missing'};
        if(!body.reply&&thread.question&&(!thread.later||thread.thought))return {result:'cached'};
      }
      item=wonder?rows.find(r=>r.id===thread.start.id):auto?candidate(state):visible(body.id,state.omitted);
      if(!item)return {result:auto?'empty':'missing'};
      const {id,kind,version}=item;
      const prior=record(known.get(id),state.omitted);
      if(!usesExisting&&prior)return {result:'cached',id};
      const expected=wonder?thread.start.stamp:body.stamp;
      if(usesExisting&&(!prior||prior.stamp!==expected))return {result:'missing'};
      if(consider&&(await taste.profile(rows,getDreams)).judged.includes(id))return {result:'cached',id};
      const peer=compare?rows.find(r=>r.id===body.other&&r.stamp===body.otherStamp):ask&&companion(prior,rows);
      if(compare&&!peer)return {result:'missing'};
      if(await host.busy?.())return {result:'busy'};
      const runtime=host.runtime,info=await runtime?.status();
      if(info?.queued||info?.activeModelId||['running','preparing'].includes(info?.status))return {result:'busy'};
      const model=usesExisting?info?.models?.find(m=>m.installed&&m.selected&&!m.vision)||info?.models?.find(m=>m.installed&&m.selected):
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
      let content,media,answer,reflection,choice;
      const subjects=compare?[prior,peer]:[prior];
      const cue=(ask||compare)&&tasteCue(await taste.profile(rows,getDreams),subjects);
      if(wonder){
        answer=await ponder(runtime,options,thread,rows,ko,body.reply);
      }else if(compare){
        answer=await compareImpressions(runtime,options,prior,peer,ko,cue);
      }else if(consider){
        choice=await considerExisting(runtime,options,prior,ko);
      }else if(ask){
        reflection=await reflectionFor?.(id);
        answer=await discussImpression(runtime,options,prior.content,peer?.content,body.question,ko,reflection,cue);
      }else{
        media=await sampleMedia(gallery,id,kind,bound);
        await check();
        content=await interpretSample(runtime,options,kind,media,ko,settings.enabled?v=>{choice=v;}:undefined);
        await media.verify();
      }
      await check();
      if(reflection && (await reflectionFor(id))?.when!==reflection.when)return {result:'changed'};
      const latest=await continuity.snapshot();
      if(wonder){
        const fresh=await taste.profile(list(latest),getDreams,true);
        if(!fresh.questions?.some(t=>t.version===thread.version))return {result:'changed'};
      }
      if(cue&&tasteCue(await taste.profile(list(latest),getDreams),subjects)!==cue)return {result:'changed'};
      bound.throwIfAborted();
      if(!latest.active||latest.revision!==state.revision||prefs.get().revision!==revision||
        settings.revision!==taste.settings().revision||(usesExisting&&known.get(id)?.stamp!==expected)||
        visible(id,latest.omitted)?.version!==version || (peer&&record(known.get(peer.id),latest.omitted)?.stamp!==peer.stamp))return {result:'changed'};
      if(wonder){
        if(body.reply)return {result:'answered',answer:answer.answer};
        taste.curiosity.save(thread,answer);
        return {result:'pondered',thread:thread.id};
      }
      if(ask)return {result:'answered',answer};
      if(compare)return {result:'compared',...answer};
      if(consider){
        taste.write(prior,choice);
        return {result:'considered',id};
      }
      db.exec('BEGIN IMMEDIATE');
      try{
        db.prepare('DELETE FROM impression_skip WHERE asset=?').run(id);
        const stamp=Date.now();
        db.prepare('INSERT OR REPLACE INTO impressions VALUES(?,?,?,?,?,?)').run(id,version,stamp,body.language,JSON.stringify(media.sample),JSON.stringify(content));
        if(choice)taste.write({id,stamp,kind,content,sample:media.sample},choice,'',stamp,sampleKey(media));
        const evicted=db.prepare('SELECT asset,version FROM impressions ORDER BY stamp DESC,rowid DESC LIMIT -1 OFFSET 120').all();
        for(const entry of evicted){
          db.prepare('INSERT OR REPLACE INTO impression_skip VALUES(?,?)').run(entry.asset,entry.version);
          db.prepare('DELETE FROM impressions WHERE asset=?').run(entry.asset);
        }
        db.exec('COMMIT');
        deferred.delete(version);
      }catch(e){db.exec('ROLLBACK');throw e;}
      return {result:'created',id};
    }catch{
      if(controller.signal.aborted||signal?.aborted)return {result:'stopped'};
      if(idleWonder&&thread)taste.curiosity.defer(thread);
      // One unsupported file must not block the rest of the saved work.
      if(auto&&item&&!wonder){
        for(const [key,until] of deferred)if(until<=Date.now())deferred.delete(key);
        deferred.set(item.version,Date.now()+86400000);
      }
      return {result:'failed'};
    }finally{clearInterval(timer);pending=null;}
  }
  async function handle({method,body,signal}){
    if(!isWorkspaceRequest())throw fail(403,'Open Reminique in the app.');
    if(method!=='POST')throw fail(405,'Use POST.');
    const action=body?.action;
    const exact=(...keys)=>body&&Object.keys(body).length===keys.length+1&&keys.every(k=>Object.hasOwn(body,k));
    const language=['ko','en'].includes(body?.language);
    const token=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
    const thread=token(body?.thread)&&token(body?.version);
    if(action==='wonderOffer'&&exact('kind')&&['image','character','video','canvas','edit','music','voice'].includes(body.kind)){
      const skip={data:{invite:false}};
      if(pending||dreamBusy()||!prefs.get().automatic||!getTaste().settings().enabled||
          !getTaste().curiosity.waiting()||!continuity.enabled())return skip;
      const claim=await continuity.dreamTurn();
      if(!claim||await host.busy?.())return skip;
      const state=await continuity.snapshot(),rows=list(state),taste=getTaste();
      const profile=await taste.profile(rows,getDreams,true);
      if(!profile.questions?.length||pending||dreamBusy()||!prefs.get().automatic||taste.settings().revision!==profile.revision)return skip;
      return {data:taste.curiosity.invite(profile.questions,body.kind,rows,claim)};
    }
    if((action==='idle'&&language&&exact('language'))||
       (action==='idleWonder'&&language&&exact('language'))||
       (action==='ponder'&&thread&&language&&exact('language','thread','version'))||
       (action==='wonderReply'&&thread&&language&&safe(body.reply)&&exact('language','thread','version','reply'))||
       (action==='study'&&language&&valid(body.id)&&exact('language','id'))||
       (action==='consider'&&language&&valid(body.id)&&Number.isSafeInteger(body.stamp)&&exact('language','id','stamp'))||
       (action==='compare'&&language&&valid(body.id)&&valid(body.other)&&body.id!==body.other&&
         Number.isSafeInteger(body.stamp)&&Number.isSafeInteger(body.otherStamp)&&exact('language','id','stamp','other','otherStamp'))||
       (action==='ask'&&language&&valid(body.id)&&safe(body.question)&&Number.isSafeInteger(body.stamp)&&exact('language','id','question','stamp')))
      return {data:await run(body,signal)};
    if(action==='forgetWonder'&&thread&&exact('thread','version')){
      const state=await continuity.snapshot(),taste=getTaste();
      const profile=await taste.profile(list(state),getDreams,true);
      taste.curiosity.forget(profile.questions?.find(t=>t.id===body.thread&&t.version===body.version));
      stop();
    }else if(Number.isSafeInteger(body?.revision)&&((action==='taste'&&exact('enabled','revision')&&typeof body.enabled==='boolean')||
      (action==='clearTaste'&&exact('revision')))){
      getTaste().update(action,body.revision,body.enabled);
      stop();
    }else if(action==='auto'&&exact('automatic','revision')&&typeof body.automatic==='boolean'&&Number.isSafeInteger(body.revision)){
      if(!db.prepare('UPDATE impression_control SET automatic=?,revision=revision+1 WHERE id=1 AND revision=?').run(+body.automatic,body.revision).changes)throw fail(409,'Settings changed.');
      stop();
    }else if(action==='forget'&&valid(body.id)&&exact('id','stamp')){
      if(!Number.isSafeInteger(body.stamp)||known.get(body.id)?.stamp!==body.stamp)throw fail(409,'The work changed.');
      remove(body.id);
    }else if(action==='stop'&&exact())stop();
    else if(action!=='read'||!exact())throw fail(400,'Invalid impression request.');
    const state=await continuity.snapshot();
    const rows=list(state);
    const {automatic,revision}=prefs.get();
    const taste=await getTaste().profile(rows,getDreams,true);
    return {data:{automatic:!!automatic,revision,running:!!pending,enabled:state.active,taste,
      items:rows.map(({version,...row})=>({...row,peer:companion(row,rows)?.id}))}};
  }
  return {list,frameColors,remove,handle,stop,busy:()=>!!pending,automatic:()=>!!prefs.get().automatic,close(){closed=true;stop();}};
}
