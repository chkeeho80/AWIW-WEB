import { independentChoice } from './reminique-choice-origin.mjs';
import { requestedDirection, agreesWithDirection } from './reminique-choice-direction.mjs';
import { runChoiceReview } from './reminique-choice-advisor.mjs';
import { adviceKey, adviceReport, adviceTrust, decideAdvice, readAdvice, setupAdvice } from './reminique-choice-feedback.mjs';
import { checkMeaning, meaningPlan } from './reminique-choice-meaning.mjs';
import { choiceDomains } from './reminique-choice-domains.mjs';
import { takeSignalVersions } from './reminique-library-scope.mjs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { revisionKey, verifiedTests } from './reminique-evidence.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';

// All domains share memory_events.seq. Keep legacy choice tables writable
// by older versions and remove the link when the comparison expires.
export function setupChoicePurpose(db,domain){
  if(!choiceDomains.includes(domain))throw new TypeError('Unknown choice domain');
  setupAdvice(db,domain);
  db.exec(`CREATE TABLE IF NOT EXISTS memory_choice_purposes(seq INTEGER PRIMARY KEY,purpose INTEGER NOT NULL);
    CREATE TRIGGER IF NOT EXISTS memory_${domain}_purpose_drop AFTER DELETE ON memory_${domain}_choices
      BEGIN DELETE FROM memory_choice_purposes WHERE seq=OLD.seq; END;`);
}

// Optional forecasts can fail without cancelling a real pick. Keep both
// halves atomic even inside the journal's transaction.
export function saveComparison(db,seq,purpose,insert){
  if(!purpose)return insert();
  db.exec('SAVEPOINT choice_purpose');
  try{
    insert();
    db.prepare('INSERT INTO memory_choice_purposes(seq,purpose) VALUES(?,?)').run(seq,purpose);
  }catch(error){
    db.exec('ROLLBACK TO choice_purpose');
    throw error;
  }finally{db.exec('RELEASE choice_purpose');}
}

const windowMs=15*60000;
export const key=(room,message)=>JSON.stringify([room,message]);
export const liveItems=message=>message.mediaPreviews.filter(item=>item.status!=='unavailable');
export const fingerprint=items=>JSON.stringify(items.map(x=>[x.id,x.assetId,x.revision]));


// Previews and playable files have different owners. All must bind a forecast
// to exactly one complete, ordered set of still-eligible asset revisions.
export function createChoiceSession({engine,mediaType=engine.scope.domain,scope,open,dataDir,resultAssets,libraryIds,sameGroup=false,now,history}){
  const pending=new Map();
  let getSource,advisor;
  function connect(provider,reviewer){discard();getSource=provider;advisor=reviewer;}
  function source(){
    try{return getSource?.();}catch{return undefined;}
  }
  function release(id,keep=false) {
    const batch=pending.get(id);
    if(batch){
      batch.frozen=true;
      batch.controller?.abort();
      batch.meaningController?.abort();
      batch.reviewController?.abort();
      delete batch.question;
      delete batch.ticket;
      if(!keep)batch.job?.controller.abort();
    }
    clearTimeout(pending.get(id)?.timer);
    pending.delete(id);
  }

  function discard(room) {
    for (const [id,row] of pending) if (!room||row.room===room) release(id);
  }
  function begin(room,message,readPurpose){
    if(!resultAssets||message.role!=='assistant'||message.status!=='complete'||
       (room.purpose??'general')!=='general'||room.deletedAt)return;
    const items=liveItems(message),ids=items.map(x=>x.assetId);
    if(items.length<2||items.length>6||new Set(ids).size!==items.length||
        items.some(x=>x.source!=='asset'||x.mediaType!==mediaType||!x.revision||!x.assetId))return;
    const current=scope();
    if(!current)return;
    const purpose=readPurpose?readPurpose(message):0;
    if(!Number.isSafeInteger(purpose)||purpose<0)return;
    const id=key(room.id,message.id),stamp=fingerprint(items);
    for(const [k,row] of pending)if(now()>=row.until||row.scope!==current)release(k);
    let batch=pending.get(id);
    if(!batch||batch.stamp!==stamp||batch.purpose!==purpose){
      release(id);
      if(pending.size>=16)release(pending.keys().next().value);
      const timer=setTimeout(()=>release(id),windowMs).unref();
      batch={room:room.id,scope:current,purpose,readPurpose,stamp,until:now()+windowMs,samples:new Map(),buffers:new Map(),timer};
      pending.set(id,batch);
    }
    return {items,ids,id,batch,current};
  }
  function snapshotGroups(ids,tests,current=ids) {
    const rows=new Map(),blocked=new Set();
    const db=open();
    const keys=JSON.stringify(ids);
    for(const {asset} of db.prepare(`SELECT value AS asset FROM json_each(?)
      WHERE value IN (SELECT asset FROM excluded) OR value IN (SELECT asset FROM memory_omitted)`).iterate(keys))blocked.add(asset);
    // The catalogue labels test outputs independently of the older exact-revision list.
    let allowed;
    if(libraryIds){
      allowed=libraryIds(ids,tests);
      for(const id of ids)if(!allowed.has(id))blocked.add(id);
    }else{
      const catalog=new DatabaseSync(join(dataDir,'gallery.sqlite3'),{readOnly:true});
      try{
        for(const {id} of catalog.prepare("SELECT image_id AS id FROM gallery_origin WHERE feature='test' AND image_id IN (SELECT value FROM json_each(?))").iterate(keys))blocked.add(id);
      }finally{catalog.close();}
    }
    // An audio request consults several domains. Only resolve files for
    // the domain with eligible evidence, never an empty catalogue query.
    // Keep the full owner check for the current candidates. For playback
    // history, reuse the exact signatures from this same library query.
    const checked=allowed&&takeSignalVersions(allowed,ids,tests,engine.scope.domain);
    if(checked){
      for(const [id,version] of checked)if(!blocked.has(id))rows.set(id,version);
      for(const id of current)rows.delete(id);
    }
    const eligible=(checked?current:ids).filter(id=>!blocked.has(id));
    for(const item of eligible.length?resultAssets(eligible):[]){
      if(item.mediaType!==mediaType||item.availability!=='available'||!item.signature||blocked.has(item.id))continue;
      const version=revisionKey(item.id,item.signature);
      if(!tests.has(version))rows.set(item.id,version);
    }
    // A history query spans multiple scripts and prompts. Check compatibility
    // separately for each comparison, using only this query's transient tokens.
    const accepts=group=>{
      if(!sameGroup||!group.length)return true;
      const token=allowed?.get?.(group[0]);
      return token!==undefined&&group.every(id=>allowed.get(id)===token);
    };
    return {rows,accepts};
  }
  function snapshots(ids,tests){
    const {rows,accepts}=snapshotGroups(ids,tests);
    return accepts(ids)?rows:new Map();
  }

  // Only sequence numbers survive while the chooser is open. A local
  // preview remains usable when another room receives an unrelated pick.
  const sequences=rows=>rows.map(r=>r.seq).join();
  const localRows=(batch,rows)=>rows.filter(r=>r.owner==='t:'+batch.room&&(r.purpose??0)===batch.purpose);
  const localSequences=(batch,rows)=>sequences(localRows(batch,rows));
  // The transient turn numbers are only used by this forecast and its
  // optional visual second pass. Reports never need conversation text.
  function matchEvidence(batch,rows,message,matchRequests){
    if(!matchRequests||!message.parentId)return;
    const owner='t:'+batch.room;
    const local=localRows(batch,rows).filter(independentChoice);
    const links=local.length<2?[]:open().prepare(`SELECT seq,anchor FROM memory_events WHERE owner=? AND action='picked'
      AND seq IN (SELECT value FROM json_each(?))`).all(owner,JSON.stringify(local.map(r=>r.seq)));
    let plan;
    const offer=getSource?(query,groups)=>{plan=meaningPlan(query,groups,local,links,now());}:undefined;
    const turns=matchRequests(message,links.map(r=>r.anchor),offer,words=>{
      const direction=requestedDirection(words,engine.scope.domain);
      if(direction)batch.direction=direction;
      return !!direction;
    });
    if(!turns.size)return plan;
    const bySeq=new Map(links.map(r=>[r.seq,turns.get(r.anchor)]));
    for(const row of local){
      const turn=bySeq.get(row.seq);
      if(turn!==undefined)row.requestTurn=turn;
    }
  }
  function trust(batch,reviewer,rows){
    return adviceTrust(readAdvice(open(),localRows(batch,rows)),{
      reviewer:reviewer.key,kind:reviewer.kind,owner:'t:'+batch.room,purpose:batch.purpose,now:now()});
  }
  function report(rows){
    return adviceReport(engine.report(rows,now()),readAdvice(open(),rows));
  }
  async function reviewMeaning(batch,plan,rows,signal){
    if(!plan||!batch.trial)return;
    try{
      if(batch.job){
        await batch.job.ready;
        if(!batch.job.authorized)return;
      }
      if(batch.frozen||batch.revealed||batch.scope!==scope()||now()>=batch.until||signal?.aborted)return;
      const provider=batch.job?.provider??source();
      batch.meaningController=new AbortController();
      const budget=AbortSignal.any([batch.meaningController.signal,AbortSignal.timeout(5000),...(signal?[signal]:[])]);
      const offer=question=>{
        if(advisor&&!batch.frozen&&!batch.revealed&&batch.scope===scope()&&now()<batch.until){
          batch.question=question;
          batch.reviewSource=provider;
        }
      };
      const accept=question=>{
        const reviewer={kind:'meaning',key:adviceKey('meaning',provider.model)};
        const result=decideAdvice(question,reviewer,'S',trust(batch,reviewer,rows));
        batch.advice=result.advice;
        batch.reviewSource=provider;
        return result.held;
      };
      const held=await checkMeaning(plan,engine,batch.trial,now,provider,budget,offer,accept);
      if(held){
        batch.trial=held;
        batch.source=provider;
      }
    }catch{ /* Optional CPU comparison. Keep the original forecast. */ }
  }
  function reviewReady(roomId,messageId){
    const batch=pending.get(key(roomId,messageId));
    return !!(batch?.question&&!batch.revealed&&!batch.frozen&&!batch.reviewController&&
      batch.scope===scope()&&now()<batch.until&&batch.reviewSource?.current());
  }

  async function review({roomId,messageId,read,matchRequests,body,modelFor,signal}){
    const id=key(roomId,messageId),batch=pending.get(id);
    if(!reviewReady(roomId,messageId)||!Array.isArray(body?.shown))return;
    const trial=batch.trial;
    function active(){
      if(batch.frozen||batch.revealed||batch.trial!==trial||pending.get(id)!==batch||
         batch.scope!==scope()||now()>=batch.until||engine.expired(trial,now())||
         !batch.reviewSource.current())return false;
      const {room,message}=read();
      if(room.deletedAt||(room.purpose??'general')!=='general'||message.role!=='assistant'||
         message.status!=='complete'||(batch.readPurpose&&batch.readPurpose(message)!==batch.purpose))return false;
      const items=liveItems(message);
      return fingerprint(items)===batch.stamp&&items.length===body.shown.length&&items.every((x,i)=>x.id===body.shown[i]);
    }
    async function refresh(){
      const tests=await verifiedTests(dataDir);
      if(!active())return;
      const {rows,live}=history(tests,trial.candidates.map(c=>c.id));
      if(!stillCurrent(batch,rows)||trial.candidates.some(c=>live.get(c.id)!==c.version))return;
      // A prompt can disappear without changing the candidate IDs.
      const plan=matchEvidence(batch,rows,read().message,matchRequests);
      const q=batch.question;
      if(plan?.query!==q.current)return;
      const previous=plan.options.find(x=>x.disjoint&&x.phrase===q.prior);
      const guard=previous&&engine.requestGuard(trial,previous.rows,now());
      if(!guard||guard.forecast!==q.hold.forecast||guard.contrary!==q.hold.contrary||
         guard.support.join()!==q.support.join())return;
      return {trust:option=>trust(batch,option,rows)};
    }
    return runChoiceReview({advisor,batch,body,modelFor,active,refresh,signal,now});
  }

  function rememberEvidence(batch,rows){
    batch.evidence=sequences(rows);
    batch.localEvidence=localSequences(batch,rows);
    batch.basis=new Set(localRows(batch,rows).filter(independentChoice).map(r=>r.seq));
  }
  function stillCurrent(batch,rows){
    return batch.trial.decision==='shared'?batch.evidence===sequences(rows):
      batch.localEvidence===localSequences(batch,rows);
  }

  // Consume before awaiting verification of the winner. Never reconstruct a
  // missing forecast during scoring, including on retry or after a restart.
  function take(roomId,message,shown,seenSuggestion) {
    if(!isWorkspaceRequest())return;
    const id=key(roomId,message.id),batch=pending.get(id);
    release(id,true);
    if(batch?.readPurpose&&batch.readPurpose(message)!==batch.purpose)return;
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
    if(!batch||batch.scope!==scope()||batch.until<=now())return;
    const tests=await verifiedTests(dataDir);
    if(batch.source&&!batch.source.current())return;
    const {trial,basis}=batch,{candidates}=trial;
    const ids=candidates.map(x=>x.id);
    const strict=trial.decision==='shared'||trial.decision==='meaning';
    const scored=trial.learned!=null||trial.similar!=null||trial.alternative!=null||
      trial.confidence||trial.review||trial.decision==='context';
    // Verify the candidates and the original inputs in one catalogue read.
    // A later independent choice is not a reason to discard a frozen guess.
    let live,rows;
    if(!batch.revealed&&!batch.direction&&(strict||batch.advice||basis?.size&&scored)){
      try{({live,rows}=history(tests,ids,strict||batch.advice?undefined:basis));}
      catch{rows=[];} // An inaccessible older source must not cost a real pick.
    }
    live??=snapshots(ids,tests);
    const pick=candidates.findIndex(x=>x.id===asset);
    if(batch.scope!==scope()||batch.until<=now()||pick<0||batch.stamp!==fingerprint(liveItems(message))||
       !candidates.every(c=>live.get(c.id)===c.version))return;
    let result=engine.settle(batch.trial,pick,now(),batch.revealed);
    // A direct instruction is not independent evidence of taste.
    // Keep a count, never reward or train the predictor on this pick.
    if(result&&batch.direction&&!batch.revealed){
      result={...engine.scope,candidates,pick,decision:'intent',learned:null,similar:null};
    }
    if(result&&rows){
      const valid=(strict||batch.advice)&&stillCurrent(batch,rows);
      const retained=localRows(batch,rows).filter(r=>basis.has(r.seq)&&independentChoice(r));
      if((strict&&!valid)||retained.length!==basis.size){
        result={...engine.scope,candidates,pick,decision:'paused',learned:null,similar:null};
      }else if(valid&&batch.advice&&batch.reviewSource?.current()){
        result={...result,advice:batch.advice};
      }
    }
    if(result)return {...result,purpose:batch.purpose,job:batch.job,scope:batch.scope,until:batch.until};
  }

  const accepts=(batch,pick)=>agreesWithDirection(batch.direction,batch.trial.candidates,pick);
  return {accepts,reviewReady,review,report,connect,source,connected:()=>!!getSource,reviewMeaning,begin,pending,release,discard,snapshots,snapshotGroups,take,validate,matchEvidence,rememberEvidence,stillCurrent};
}
