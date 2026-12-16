import { independentChoice } from './reminique-choice-origin.mjs';
import { saveAdvice } from './reminique-choice-feedback.mjs';
import { setupChoiceReview, saveChoiceReview } from './reminique-image-choice-store.mjs';
import { createChoiceSession, setupChoicePurpose, saveComparison, key, liveItems, fingerprint } from './reminique-choice-session.mjs';
import { measureVisual } from './reminique-visual.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';
import { revisionKey, verifiedTests } from './reminique-evidence.mjs';
import { imageEngine, setupChoiceFeatures, choiceFeatures, saveChoiceFeatures, choiceEvidence } from './reminique-choice-features.mjs';
import { choiceOf } from './reminique-choice-judgment.mjs';
import { setupPairOutcomes, pairOutcomes, outcomeSummary, forgetPairUses } from './reminique-pair-outcomes.mjs';
import { localDay } from './reminique-choice-days.mjs';
import { receiptKey } from './reminique-creation.mjs';

const {lifetime,limit}=imageEngine;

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
  setupChoicePurpose(db,'image');
  setupChoiceFeatures(db);
  setupChoiceReview(db);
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

export function createImageChoices({open,scope,resultAssets,allowPictureSuggestion,dataDir,now=Date.now}) {
  // An unrevealed same-day hint can expire before the preview itself.
  // Keep the user's actual choice and never re-score an already shown hint.
  const expired=trial=>imageEngine.expired(trial,now());
  const session=createChoiceSession({engine:imageEngine,scope,open,dataDir,resultAssets,now,history});
  const {pending,release,snapshots,take,validate}=session;
  const {source}=session;
  const jobs=new Set();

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
      job.authorized=true;
      const data=choiceFeatures(open(),provider,rows,candidates,'t:'+batch.room,batch.purpose);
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
        const next=data.predict(candidates,now(),expired(preview)?undefined:preview);
        if(!next)return;
        batch.trial=next;
        batch.source=provider;
      }
    })().catch(()=>{}).finally(()=>jobs.delete(job));
  }

  function remember(seq,trial){
    const {job}=trial;
    if(!job||!independentChoice(trial))return;
    const persist=()=>{
      if(!job.vectors||!job.provider.current()||job.controller.signal.aborted||scope()!==trial.scope||now()>=trial.until)return;
      saveChoiceFeatures(open(),seq,job.provider,job.vectors);
    };
    if(job.vectors)persist();
    else void job.ready.then(persist).catch(()=>{});
  }

  function discard(room) {
    for(const job of jobs)if(!room||room===job.room)job.controller.abort();
    session.discard(room);
  }
  function forgetRoom(room) {
    discard(room);
    forgetPairUses(open(),'t:'+room);
    open().prepare("DELETE FROM memory_image_choices WHERE seq IN (SELECT seq FROM memory_events WHERE owner=? AND action='picked')").run('t:'+room);
  }
  function history(tests,extra=[],wanted) {
    const rows=open().prepare(`SELECT c.*,e.owner,p.purpose,j.decision,f.level AS confidence,v.review FROM memory_image_choices c JOIN memory_events e ON e.seq=c.seq
      LEFT JOIN memory_choice_purposes p ON p.seq=c.seq
      LEFT JOIN memory_image_judgments j ON j.seq=c.seq
      LEFT JOIN memory_choice_confidence f ON f.seq=c.seq
      LEFT JOIN memory_choice_reviews v ON v.seq=c.seq
      WHERE c.at>? AND c.at<=? AND e.action='picked' ORDER BY c.seq DESC LIMIT ?`)
      .all(now()-lifetime,now(),limit).reverse().filter(r=>!wanted||wanted.has(r.seq)).map(r=>({...r,...imageEngine.scope,candidates:JSON.parse(r.candidates),review:JSON.parse(r.review)}));
    const ids=[...new Set([...extra,...rows.flatMap(r=>r.candidates.map(c=>c.id))])];
    const live=ids.length?snapshots(ids,tests):new Map();
    // Keep guided and directed picks out of both training and the
    // accuracy estimates. The same privacy and retention rules cover both.
    const independent=[],contextual=[];
    for(const row of rows){
      if(!row.candidates.every(c=>live.get(c.id)===c.version))continue;
      if(independentChoice(row))independent.push(row);
      else contextual.push(row);
    }
    return {live,rows:independent,contextual};
  }
  async function observe({room,message,item,bytes,readPurpose,matchRequests}) {
    if(!bytes)return;
    const preview=session.begin(room,message,readPurpose);
    if(!preview)return;
    const {items,ids,id,batch,current}=preview;
    if(batch.samples.has(item.id))return;
    const values=await describe(bytes);
    if(!values||pending.get(id)!==batch||scope()!==current||batch.samples.has(item.id))return;
    batch.samples.set(item.id,values);
    if(session.connected()&&bytes.length<=2*1024*1024)batch.buffers.set(item.assetId,bytes);
    if(batch.samples.size!==items.length)return;
    const tests=await verifiedTests(dataDir);
    if(pending.get(id)!==batch||scope()!==current||now()>=batch.until)return;
    const {rows,live}=history(tests,ids);
    if(ids.some(x=>!live.has(x))){release(id);return;}
    const candidates=items.map(x=>({id:x.assetId,version:live.get(x.assetId),values:batch.samples.get(x.id)}));
    const meaning=session.matchEvidence(batch,rows,message,matchRequests);
    session.rememberEvidence(batch,rows);
    batch.trial=imageEngine.predictor(rows,now(),undefined,'t:'+room.id,batch.purpose)(candidates);
    if(!batch.trial){release(id);return;}
    if(batch.direction)batch.buffers=undefined;
    else prepare(batch,candidates,rows);
    if(meaning&&batch.job)batch.meaning=session.reviewMeaning(batch,meaning,rows);
  }
  // The passive hint reveals no winner. A separate, explicit request is
  // required before a choice is considered influenced by a recommendation.
  async function suggest({roomId,messageId,read,shown,reveal,signal}) {
    if(!isWorkspaceRequest()||!Array.isArray(shown)||typeof reveal!=='boolean')return;
    const id=key(roomId,messageId),batch=pending.get(id);
    if(batch?.job)await batch.job.ready;
    if(batch?.meaning)await batch.meaning;
    const trial=batch?.trial;
    if(!trial||!allowPictureSuggestion)return;
    const pick=choiceOf(trial);
    if(pick===null||!session.accepts(batch,pick))return;
    function current(){
      if(expired(trial)||signal?.aborted||(batch.source&&!batch.source.current())||pending.get(id)!==batch||batch.until<=now()||scope()!==batch.scope)return;
      const {room,message}=read();
      if(batch.readPurpose&&batch.readPurpose(message)!==batch.purpose)return;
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
    if(!session.stillCurrent(batch,rows)||
       !trial.candidates.every(c=>live.get(c.id)===c.version))return;
    if(!reveal)return session.reviewReady(roomId,messageId)?{available:true,review:true}:{available:true};
    if(batch.reviewController||batch.trial!==trial)return;
    delete batch.question;
    delete batch.ticket;
    batch.revealed=true;
    return {available:true,previewId:item.id,method:trial.decision};
  }
  function save(seq,trial) {
    if(!trial||trial.scope!==scope()||now()>=trial.until)return;
    const db=open();
    saveComparison(db,seq,trial.purpose,()=>{
      db.prepare('INSERT INTO memory_image_choices(seq,at,candidates,pick,learned,similar) VALUES(?,?,?,?,?,?)')
        .run(seq,now(),JSON.stringify(trial.candidates),trial.pick,trial.learned,trial.similar);
    });
    db.prepare('INSERT INTO memory_image_judgments(seq,decision) VALUES(?,?)').run(seq,trial.decision);
    saveChoiceReview(db,seq,trial);
    saveAdvice(db,seq,trial);
    if(trial.confidence&&independentChoice(trial)){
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
    try{data=choiceFeatures(open(),source(),training,[...pictures.values()],null);}catch{ /* Use preview measurements. */ }
    const at=now(),predict=data?set=>data.predict(set,at):imageEngine.predictor(training,at,undefined,null);
    const results=sets.map(set=>predict(set));
    if(results.some(r=>!r))return;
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
    const past=history(tests),pairs=outcomeSummary(outcomes(tests));
    const provider=source();
    const {count,evidence}=choiceEvidence(open(),provider,past.rows);
    const data=session.report([...evidence,...past.contextual]);
    if(count)data.withFeatures=count;
    if(pairs)data.pairings=pairs;
    return data;
  }
  return {reviewReady:session.reviewReady,review:session.review,connect(provider,advisor){discard();session.connect(provider,advisor);},observe,suggest,comparePairings,outcomes,eligible,take,validate,save,report,discard,forgetRoom};
}
