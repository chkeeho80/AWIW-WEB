import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { measureVisual } from './reminique-visual.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';
import { revisionKey, verifiedTests } from './reminique-evidence.mjs';
import { choiceHypotheses } from './reminique-choice-hypotheses.mjs';
import { setupChoiceFeatures, choiceFeatures, saveChoiceFeatures, recordedChoiceFeatures } from './reminique-choice-features.mjs';
import { choiceOf, forecastChoice, choiceScore, judgmentReport } from './reminique-choice-judgment.mjs';
import { setupPairOutcomes, pairOutcomes, outcomeSummary, forgetPairUses } from './reminique-pair-outcomes.mjs';
import { localDay } from './reminique-choice-days.mjs';
import { receiptKey } from './reminique-creation.mjs';

const lifetime=90*86400000, windowMs=15*60000, limit=200;
const key=(room,message)=>JSON.stringify([room,message]);
const liveItems=message=>message.mediaPreviews.filter(item=>item.status!=='unavailable');
const fingerprint=items=>JSON.stringify(items.map(x=>[x.id,x.assetId,x.revision]));

// The journal owns the decision. Withdraw the whole comparison even if the
// withdrawn picture was an alternative, not the eventual selection.
export function setupImageChoices(db) {
  setupPairOutcomes(db);
  db.exec(`CREATE TABLE IF NOT EXISTS memory_image_choices(
    seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, candidates TEXT NOT NULL,
    pick INTEGER NOT NULL, learned INTEGER, similar INTEGER);
    CREATE TABLE IF NOT EXISTS memory_image_judgments(
      seq INTEGER PRIMARY KEY, decision TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS memory_choice_confidence(
      seq INTEGER PRIMARY KEY, level TEXT NOT NULL CHECK(level IN ('limited','supported','review')));
    CREATE TRIGGER IF NOT EXISTS memory_confidence_drop AFTER DELETE ON memory_image_choices BEGIN
      DELETE FROM memory_choice_confidence WHERE seq=OLD.seq;
    END;
    CREATE TABLE IF NOT EXISTS memory_choice_alternatives(
      seq INTEGER PRIMARY KEY, alternative INTEGER NOT NULL);
    CREATE TRIGGER IF NOT EXISTS memory_alternative_drop AFTER DELETE ON memory_image_choices BEGIN
      DELETE FROM memory_choice_alternatives WHERE seq=OLD.seq;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_choice_release AFTER DELETE ON memory_image_choices BEGIN
      DELETE FROM memory_image_judgments WHERE seq=OLD.seq;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_choice_exclude AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_image_choices WHERE EXISTS(
        SELECT 1 FROM json_each(candidates) WHERE value ->> '$.id'=NEW.asset);
    END;`);
  setupChoiceFeatures(db);
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='memory_events'").get()){
    db.exec(`CREATE TRIGGER IF NOT EXISTS memory_choice_drop AFTER DELETE ON memory_events
      WHEN OLD.action='picked' BEGIN DELETE FROM memory_image_choices WHERE seq=OLD.seq; END;
      CREATE TRIGGER IF NOT EXISTS memory_pair_use_drop AFTER DELETE ON memory_events BEGIN
        DELETE FROM memory_pair_uses WHERE seq=OLD.seq;
      END;`);
  }
}

// Sample the preview already served by the verified media owner. No originals,
// captions, file names, embeddings or provider calls are needed.
async function describe(bytes) {
  const {default:sharp}=await import('sharp');
  const {data,info}=await sharp(bytes,{limitInputPixels:16000000,animated:false})
    .resize(48,48,{fit:'inside',withoutEnlargement:true}).toColourspace('srgb').ensureAlpha()
    .raw().toBuffer({resolveWithObject:true});
  const {width,height}=info,view=measureVisual(data,width,height);
  if (view.status!=='ready') return;
  const rgb=[0,0,0];
  for(const {hex,percent} of view.palette)for(let i=0;i<3;i++)
    rgb[i]+=parseInt(hex.slice(i*2+1,i*2+3),16)*percent/255;
  return [...rgb.map(Math.round),view.brightness,view.saturation,view.contrast,
    Math.round(100*width/(width+height))];
}

function summary({rows,guided}) {
  return {total:rows.length,learned:choiceScore(rows,r=>r.learned),
    similar:choiceScore(rows,r=>r.similar),judgment:judgmentReport(rows),
    guided:{total:guided.length,chosen:guided.filter(r=>r.decision==='followed').length}};
}

export function createImageChoices({open,scope,resultAssets,allowPictureSuggestion,dataDir,now=Date.now}) {
  // An unrevealed same-day hint can expire before the preview itself.
  // Keep the user's actual choice and never re-score an already shown hint.
  const expired=trial=>trial.validDay!==undefined&&trial.validDay!==localDay(now());
  const pending=new Map();
  let getSource;
  const jobs=new Set();
  function source(){
    try{return getSource?.();}catch{return undefined;}
  }

  // The preview response and the pick never wait for CPU inference. If
  // someone chooses first, the saved forecast stays frozen. Only features
  // may arrive late, and only for a still-valid independent comparison.
  function prepare(batch,candidates,rows) {
    const provider=source();
    const buffers=batch.buffers;
    batch.buffers=undefined;
    if(!provider||!allowPictureSuggestion)return;
    const job={provider,room:batch.room,controller:new AbortController()};
    batch.job=job;
    jobs.add(job);
    job.ready=(async()=>{
      if(!await allowPictureSuggestion()||job.controller.signal.aborted||scope()!==batch.scope)return;
      const data=choiceFeatures(open(),provider,rows,candidates);
      if(!data)return;
      const vectors=await data.complete(buffers,job.controller.signal);
      if(!vectors||job.controller.signal.aborted)return;
      const tests=await verifiedTests(dataDir);
      if(job.controller.signal.aborted||!provider.current()||batch.until<=now()||scope()!==batch.scope)return;
      const live=snapshots(candidates.map(c=>c.id),tests);
      if(!candidates.every(c=>live.get(c.id)===c.version))return;
      job.vectors=vectors;
      if(!batch.frozen){
        const preview=batch.trial;
        batch.trial=data.predict(candidates,now());
        // Freeze an independent comparison before the user acts. A late
        // embedding must never manufacture an alternative after the pick.
        if((batch.trial.decision==='preference'||batch.trial.decision==='uncertain')&&!expired(preview)){
          // The preview model can still be learning while content analysis
          // is active. Its two blind estimates must agree to act as a check.
          const alternative=preview.decision==='learning'&&preview.learned===preview.similar
            ?preview.learned:choiceOf(preview);
          if(alternative!==null){
            batch.trial.alternative=alternative;
            batch.trial.alternativeDay=preview.validDay;
          }
        }
        batch.source=provider;
      }
    })().catch(()=>{}).finally(()=>jobs.delete(job));
  }

  function remember(seq,trial){
    const {job}=trial;
    if(!job||trial.decision==='followed'||trial.decision==='other')return;
    const persist=()=>{
      if(!job.vectors||!job.provider.current()||job.controller.signal.aborted||scope()!==trial.scope||now()>=trial.until)return;
      saveChoiceFeatures(open(),seq,job.provider,job.vectors);
    };
    if(job.vectors)persist();
    else void job.ready.then(persist).catch(()=>{});
  }

  function release(id,keep=false) {
    const batch=pending.get(id);
    if(batch){
      batch.frozen=true;
      if(!keep)batch.job?.controller.abort();
    }
    clearTimeout(pending.get(id)?.timer);
    pending.delete(id);
  }
  function discard(room) {
    for(const job of jobs)if(!room||room===job.room)job.controller.abort();
    for (const [id,row] of pending) if (!room||row.room===room) release(id);
  }
  function forgetRoom(room) {
    discard(room);
    forgetPairUses(open(),'t:'+room);
    open().prepare("DELETE FROM memory_image_choices WHERE seq IN (SELECT seq FROM memory_events WHERE owner=? AND action='picked')").run('t:'+room);
  }
  function snapshots(ids,tests) {
    const rows=new Map(),blocked=new Set();
    const db=open();
    const keys=JSON.stringify(ids);
    for(const {asset} of db.prepare(`SELECT value AS asset FROM json_each(?)
      WHERE value IN (SELECT asset FROM excluded) OR value IN (SELECT asset FROM memory_omitted)`).iterate(keys))blocked.add(asset);
    // The catalogue labels test outputs independently of the older exact-revision list.
    const catalog=new DatabaseSync(join(dataDir,'gallery.sqlite3'),{readOnly:true});
    try{
      for(const {id} of catalog.prepare("SELECT image_id AS id FROM gallery_origin WHERE feature='test' AND image_id IN (SELECT value FROM json_each(?))").iterate(keys))blocked.add(id);
    }finally{catalog.close();}
    for(const item of resultAssets(ids)){
      if(item.mediaType!=='image'||item.availability!=='available'||!item.signature||blocked.has(item.id))continue;
      const version=revisionKey(item.id,item.signature);
      if(!tests.has(version))rows.set(item.id,version);
    }
    return rows;
  }
  function history(tests,extra=[]) {
    const rows=open().prepare(`SELECT c.*,j.decision,f.level AS confidence FROM memory_image_choices c JOIN memory_events e ON e.seq=c.seq
      LEFT JOIN memory_image_judgments j ON j.seq=c.seq
      LEFT JOIN memory_choice_confidence f ON f.seq=c.seq
      WHERE c.at>? AND c.at<=? AND e.action='picked' ORDER BY c.seq DESC LIMIT ?`)
      .all(now()-lifetime,now(),limit).reverse().map(r=>({...r,candidates:JSON.parse(r.candidates)}));
    const ids=[...new Set([...extra,...rows.flatMap(r=>r.candidates.map(c=>c.id))])];
    const live=ids.length?snapshots(ids,tests):new Map();
    // Keep assisted decisions out of both the training examples and the
    // accuracy estimates. The same privacy and retention rules cover both.
    const independent=[],guided=[];
    for(const row of rows){
      if(!row.candidates.every(c=>live.get(c.id)===c.version))continue;
      if(row.decision==='followed'||row.decision==='other')guided.push(row);
      else independent.push(row);
    }
    return {live,rows:independent,guided};
  }
  async function observe({room,message,item,bytes}) {
    if(!bytes||!resultAssets||message.role!=='assistant'||message.status!=='complete'||
       (room.purpose??'general')!=='general'||room.deletedAt)return;
    const items=liveItems(message),ids=items.map(x=>x.assetId);
    if(items.length<2||items.length>6||new Set(ids).size!==items.length||
        items.some(x=>x.source!=='asset'||x.mediaType!=='image'||!x.revision||!x.assetId))return;
    const current=scope();
    if(!current)return;
    const id=key(room.id,message.id),stamp=fingerprint(items);
    for(const [k,row] of pending)if(now()>=row.until||row.scope!==current)release(k);
    let batch=pending.get(id);
    if(!batch||batch.stamp!==stamp){
      release(id);
      if(pending.size>=16)release(pending.keys().next().value);
      const timer=setTimeout(()=>release(id),windowMs).unref();
      batch={room:room.id,scope:current,stamp,until:now()+windowMs,samples:new Map(),buffers:new Map(),timer};
      pending.set(id,batch);
    }
    if(batch.samples.has(item.id))return;
    const values=await describe(bytes);
    if(!values||pending.get(id)!==batch||scope()!==current||batch.samples.has(item.id))return;
    batch.samples.set(item.id,values);
    if(getSource&&bytes.length<=2*1024*1024)batch.buffers.set(item.assetId,bytes);
    if(batch.samples.size!==items.length)return;
    const tests=await verifiedTests(dataDir);
    if(pending.get(id)!==batch||scope()!==current||now()>=batch.until)return;
    const {rows,live}=history(tests,ids);
    if(ids.some(x=>!live.has(x))){release(id);return;}
    const candidates=items.map(x=>({id:x.assetId,version:live.get(x.assetId),values:batch.samples.get(x.id)}));
    batch.evidence=rows.map(r=>r.seq).join();
    batch.trial=forecastChoice(candidates,rows,now());
    prepare(batch,candidates,rows);
  }
  // The passive hint reveals no winner. A separate, explicit request is
  // required before a choice is considered influenced by a recommendation.
  async function suggest({roomId,messageId,read,shown,reveal,signal}) {
    if(!isWorkspaceRequest()||!Array.isArray(shown)||typeof reveal!=='boolean')return;
    const id=key(roomId,messageId),batch=pending.get(id);
    if(batch?.job)await batch.job.ready;
    const trial=batch?.trial;
    if(!trial||!allowPictureSuggestion)return;
    const pick=choiceOf(trial);
    if(pick===null)return;
    function current(){
      if(expired(trial)||signal?.aborted||(batch.source&&!batch.source.current())||pending.get(id)!==batch||batch.until<=now()||scope()!==batch.scope)return;
      const {room,message}=read();
      if(room.deletedAt||(room.purpose??'general')!=='general'||message.role!=='assistant'||message.status!=='complete')return;
      const items=liveItems(message);
      if(fingerprint(items)!==batch.stamp||shown.length!==items.length||items.some((x,i)=>x.id!==shown[i]))return;
      return items[pick];
    }
    if(!current()||!await allowPictureSuggestion())return;
    const tests=await verifiedTests(dataDir);
    const item=current();
    if(!item)return;
    // Do not reuse a hint if its supporting history or the assets changed
    // while the user was browsing. Never re-predict an already visible set.
    const {rows,live}=history(tests,trial.candidates.map(c=>c.id));
    if(rows.map(r=>r.seq).join()!==batch.evidence||
       !trial.candidates.every(c=>live.get(c.id)===c.version))return;
    if(!reveal)return {available:true};
    batch.revealed=true;
    return {available:true,previewId:item.id,method:trial.decision};
  }
  // Consume before awaiting verification of the winner. Never reconstruct a
  // missing forecast during scoring, including on retry or after a restart.
  function take(roomId,message,shown,seenSuggestion) {
    if(!isWorkspaceRequest())return;
    const id=key(roomId,message.id),batch=pending.get(id);
    release(id,true);
    if(batch?.source&&!batch.source.current())return;
    // A client flag may only suppress scoring. It cannot establish a recommendation.
    if(seenSuggestion&&!batch?.revealed)return;
    if(!Array.isArray(shown)||!batch?.trial||batch.scope!==scope()||batch.until<=now())return;
    const items=liveItems(message);
    if(batch.stamp!==fingerprint(items)||shown.length!==items.length||
        items.some((x,i)=>x.id!==shown[i]))return;
    return batch;
  }
  async function validate(batch,message,asset) {
    if(!batch)return;
    const tests=await verifiedTests(dataDir);
    if(batch.source&&!batch.source.current())return;
    const {candidates}=batch.trial;
    const live=snapshots(candidates.map(x=>x.id),tests);
    const pick=candidates.findIndex(x=>x.id===asset);
    if(pick<0||batch.stamp!==fingerprint(liveItems(message))||
       !candidates.every(c=>live.get(c.id)===c.version))return;
    if(!batch.revealed&&expired(batch.trial)){
      const decision=batch.trial.decision==='preference'?'uncertain':'paused';
      return {candidates,pick,decision,learned:null,similar:null,job:batch.job,scope:batch.scope,until:batch.until};
    }
    const decision=batch.revealed?(choiceOf(batch.trial)===pick?'followed':'other'):batch.trial.decision;
    return {...batch.trial,pick,decision,job:batch.job,scope:batch.scope,until:batch.until};
  }
  function save(seq,trial) {
    if(!trial||trial.scope!==scope()||now()>=trial.until)return;
    const db=open();
    db.prepare('INSERT INTO memory_image_choices VALUES(?,?,?,?,?,?)')
      .run(seq,now(),JSON.stringify(trial.candidates),trial.pick,trial.learned,trial.similar);
    db.prepare('INSERT INTO memory_image_judgments(seq,decision) VALUES(?,?)').run(seq,trial.decision);
    if(trial.confidence&&trial.decision!=='followed'&&trial.decision!=='other'){
      db.prepare('INSERT INTO memory_choice_confidence(seq,level) VALUES(?,?)').run(seq,trial.confidence);
    }
    if((trial.decision==='preference'||trial.decision==='uncertain')&&Number.isInteger(trial.alternative)&&
       (trial.alternativeDay===undefined||trial.alternativeDay===localDay(now()))){
      db.prepare('INSERT INTO memory_choice_alternatives VALUES(?,?)').run(seq,trial.alternative);
    }
    db.prepare('DELETE FROM memory_image_choices WHERE at<=? OR seq NOT IN (SELECT seq FROM memory_image_choices ORDER BY seq DESC LIMIT ?)').run(now()-lifetime,limit);
    db.exec('UPDATE memory_model_control SET revision=revision+1');
    remember(seq,trial);
  }
  // This is a forecast about existing samples, never a new pick or a score.
  // Work only with the cached previews of the final, comparable candidates.
  async function comparePairings(groups,preview,signal) {
    const current=scope();
    if(!current||!resultAssets||!preview||!allowPictureSuggestion||
       !open().prepare('SELECT 1 FROM memory_image_choices WHERE at>? LIMIT 1 OFFSET 4').get(now()-lifetime))return;
    const permitted=async()=>await allowPictureSuggestion()&&current===scope()&&!signal?.aborted;
    if(!await permitted())return;
    const samples=groups.flat(),ids=samples.map(s=>s.id);
    const valid=live=>samples.every(s=>live.get(s.id)===revisionKey(s.id,s.revision));
    const tests=await verifiedTests(dataDir);
    if(current!==scope()||!valid(snapshots(ids,tests)))return;
    const pictures=new Map();
    for(const sample of samples){
      signal?.throwIfAborted();
      if(current!==scope())return;
      const bytes=await preview(sample,signal);
      const values=bytes&&await describe(bytes);
      if(!values)return;
      pictures.set(sample.id,{id:sample.id,version:revisionKey(sample.id,sample.revision),values});
    }
    if(!await permitted())return;
    const latest=await verifiedTests(dataDir);
    if(current!==scope())return;
    const {live,rows}=history(latest,ids);
    if(!valid(live))return;
    // Hold out the examples being compared, even if they appeared as alternatives.
    const training=rows.filter(r=>!r.candidates.some(c=>pictures.has(c.id)));
    if(training.length<5)return;
    let sets=[[]];
    for(const group of groups)sets=sets.flatMap(set=>group.map(s=>[...set,pictures.get(s.id)]));
    // At most 2³ comparisons. Abstain if changing a sample changes the decision.
    let data;
    try{data=choiceFeatures(open(),source(),training,[...pictures.values()]);}catch{ /* Use preview measurements. */ }
    const at=now(),results=sets.map(set=>data?data.predict(set,at):forecastChoice(set,training,at));
    const pick=choiceOf(results[0]);
    if(pick===null||!results.every(r=>choiceOf(r)===pick))return;
    const trendSeq=Math.min(...results.map(r=>r.trendSeq??0));
    return {pick,trendSeq,proof:receiptKey([current,training.map(r=>r.seq),groups,[...pictures.values()],pick,trendSeq])};
  }
  function outcomes(tests) {
    return pairOutcomes(open(),scope(),now(),ids=>snapshots(ids,tests));
  }
  function eligible(id,tests) {
    if(scope()&&resultAssets)return snapshots([id],tests);
  }
  async function report() {
    if(!scope())return;
    const tests=await verifiedTests(dataDir);
    if(!scope())return;
    const past=history(tests),data=summary(past),pairs=outcomeSummary(outcomes(tests));
    const provider=source();
    const saved=recordedChoiceFeatures(open(),provider,past.rows);
    if(saved.size)data.withFeatures=saved.size;
    if(data.judgment.attempts>data.judgment.hits){
      const alternatives=new Map();
      let indexed;
      if(saved.size){
        // Compare exact revisions already in the index. Never request
        // inference or indexing just to explain a historical decision.
        try{
          indexed=provider.lookup(past.rows.filter(r=>saved.has(r.seq)).flatMap(r=>r.candidates));
        }catch{ /* The independent journal is sufficient for the report. */ }
        const ids=JSON.stringify([...saved.keys()]);
        for(const row of open().prepare('SELECT * FROM memory_choice_alternatives WHERE seq IN (SELECT value FROM json_each(?))').iterate(ids)){
          alternatives.set(row.seq,row.alternative);
        }
      }
      data.hypotheses=choiceHypotheses(past.rows.map(r=>{
        const semantic=saved.get(r.seq);
        const reference=semantic&&indexed?r.candidates.map(c=>indexed.get(c.version)):undefined;
        return {...r,semantic,reference:reference?.every(Boolean)?reference:undefined,alternative:alternatives.get(r.seq)};
      }));
    }
    if(pairs)data.pairings=pairs;
    return data;
  }
  return {connect(provider){discard();getSource=provider;},observe,suggest,comparePairings,outcomes,eligible,take,validate,save,report,discard,forgetRoom};
}
