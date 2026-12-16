import { readChoice, storedDecision } from './reminique-choice-origin.mjs';
import { saveAdvice } from './reminique-choice-feedback.mjs';
import { choiceDomains } from './reminique-choice-domains.mjs';
import { createChoiceEngine } from './reminique-choice-engine.mjs';
import { createChoiceSession, setupChoicePurpose, saveComparison, liveItems } from './reminique-choice-session.mjs';
import { verifiedTests } from './reminique-evidence.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';

// Only these internal domains may be interpolated as SQL identifiers.
function checkedDomain(name){
  if(name==='image'||!choiceDomains.includes(name))throw new TypeError('Unknown playback domain');
  return name;
}
export function setupPlaybackChoices(db,profile){
  const domain=checkedDomain(profile.domain);
  // This journal stores only measurements, revision receipts and positions.
  // Keep its retention, corrections and evidence independent of still images.
  db.exec(`CREATE TABLE IF NOT EXISTS memory_${domain}_choices(
    seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, schema TEXT NOT NULL,
    candidates TEXT NOT NULL, pick INTEGER NOT NULL,
    learned INTEGER,similar INTEGER,decision TEXT NOT NULL,confidence TEXT,review TEXT);
    CREATE TRIGGER IF NOT EXISTS memory_${domain}_exclude AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_${domain}_choices WHERE EXISTS(
        SELECT 1 FROM json_each(candidates) WHERE value ->> '$.id'=NEW.asset);
    END;
    CREATE TRIGGER IF NOT EXISTS memory_${domain}_review_drop AFTER DELETE ON memory_${domain}_choices BEGIN
      UPDATE memory_${domain}_choices SET review=NULL WHERE review IS NOT NULL AND EXISTS(
        SELECT 1 FROM json_each(review,'$.support') WHERE value=OLD.seq);
    END;`);
  setupChoicePurpose(db,domain);
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='memory_events'").get()){
    db.exec(`CREATE TRIGGER IF NOT EXISTS memory_${domain}_drop AFTER DELETE ON memory_events
      WHEN OLD.action='picked' BEGIN DELETE FROM memory_${domain}_choices WHERE seq=OLD.seq; END;`);
  }
}
export function createPlaybackChoices({profile,mediaType,features,prepare,sameGroup=false}){
  const domain=checkedDomain(profile.domain);
  const engine=createChoiceEngine(profile);
  const {lifetime,limit}=engine;
  return function create({open,scope,dataDir,resultAssets,workMedia,libraryIds,now=Date.now,measure=features}){
    const session=createChoiceSession({engine,mediaType,scope,open,dataDir,resultAssets,libraryIds,sameGroup,now,history});
    const {pending,release,snapshots,snapshotGroups,take,validate,discard}=session;
    function history(tests,extra=[],wanted){
      const rows=open().prepare(`SELECT c.*,e.owner,p.purpose FROM memory_${domain}_choices c JOIN memory_events e ON e.seq=c.seq
        LEFT JOIN memory_choice_purposes p ON p.seq=c.seq
        WHERE c.schema=? AND c.at>? AND c.at<=? AND e.action='picked' ORDER BY c.seq DESC LIMIT ?`)
        .all(engine.scope.schema,now()-lifetime,now(),limit).reverse().filter(r=>!wanted||wanted.has(r.seq)).map(r=>readChoice(r,engine.scope));
      const ids=[...new Set([...extra,...rows.flatMap(r=>r.candidates.map(c=>c.id))])];
      if(!ids.length)return {live:new Map(),rows:[]};
      const {rows:live,accepts}=snapshotGroups(ids,tests,extra);
      return {live:accepts(extra)?live:new Map(),rows:rows.filter(r=>
        accepts(r.candidates.map(c=>c.id))&&r.candidates.every(c=>live.get(c.id)===c.version))};
    }

    // Only one measurement per domain at a time. A pick, withdrawal or timeout
    // cancels pending work. A late result must never turn into a prediction.
    let measuring;
    async function observe({room,message,shown,verify,signal,readPurpose,matchRequests}){
      if(!isWorkspaceRequest()||!workMedia||!libraryIds||!Array.isArray(shown)||signal?.aborted)return;
      const items=liveItems(message);
      if(shown.length!==items.length||items.some((item,i)=>item.id!==shown[i]))return;
      const state=session.begin(room,message,readPurpose);
      if(!state)return;
      const {ids,id,batch}=state;
      if(batch.controller||batch.trial)return;
      if(measuring||open().prepare("SELECT 1 FROM memory_events WHERE owner=? AND anchor=? AND action='picked'").get('t:'+room.id,message.id)){
        release(id);return;
      }
      batch.controller=new AbortController();
      const budget=AbortSignal.any([batch.controller.signal,AbortSignal.timeout(15000),...(signal?[signal]:[])]);
      const valid=()=>!budget.aborted&&pending.get(id)===batch&&now()<batch.until&&scope()===batch.scope;
      try{
        const tests=await verifiedTests(dataDir);
        if(!valid()||measuring)return;
        // One audio comparison reaches all three engines. Claim only the
        // eligible domain, after the asynchronous evidence check.
        const initial=snapshots(ids,tests);
        if(ids.some(asset=>!initial.has(asset)))return;
        measuring=batch;
        const candidates=[],sources=[],media=workMedia();
        for(const item of items){
          if(!valid())return;
          const verified=await verify(item,budget);
          if(!valid()||verified?.status==='unavailable'||verified?.revision!==item.revision)return;
          const source=await media[mediaType](item.assetId);
          if(!valid())return;
          const values=await measure(source,budget);
          if(!values||!valid())return;
          sources.push(source);
          candidates.push({id:item.assetId,version:initial.get(item.assetId),values});
        }
        for(const source of sources){if(!valid())return;await source.assertCurrent();}
        const latest=await verifiedTests(dataDir);
        if(!valid())return;
        const {rows,live}=history(latest,ids);
        if(candidates.some(c=>live.get(c.id)!==c.version))return;
        prepare?.(candidates);
        const meaning=session.matchEvidence(batch,rows,message,matchRequests);
        batch.trial=engine.predictor(rows,now(),undefined,'t:'+room.id,batch.purpose)(candidates);
        session.rememberEvidence(batch,rows);
        if(meaning){
          measuring=undefined;
          await session.reviewMeaning(batch,meaning,rows,budget);
        }
      }finally{
        if(measuring===batch)measuring=undefined;
        if(!batch.trial&&pending.get(id)===batch)release(id);
      }
    }
    function save(seq,trial){
      if(trial.domain!==domain||trial.scope!==scope()||now()>=trial.until)return;
      const db=open(),at=now();
      saveComparison(db,seq,trial.purpose,()=>{
        db.prepare(`INSERT INTO memory_${domain}_choices(seq,at,schema,candidates,pick,learned,similar,decision,confidence,review)
          VALUES(?,?,?,?,?,?,?,?,?,?)`).run(seq,at,trial.schema,JSON.stringify(trial.candidates),trial.pick,
            trial.learned??null,trial.similar??null,storedDecision(trial),trial.confidence??null,trial.review?JSON.stringify(trial.review):null);
      });
      saveAdvice(db,seq,trial);
      db.prepare(`DELETE FROM memory_${domain}_choices WHERE at<=? OR seq NOT IN (SELECT seq FROM memory_${domain}_choices ORDER BY seq DESC LIMIT ?)`).run(at-lifetime,limit);
      db.exec('UPDATE memory_model_control SET revision=revision+1');
    }
    function forgetRoom(room){
      discard(room);
      open().prepare(`DELETE FROM memory_${domain}_choices WHERE seq IN (SELECT seq FROM memory_events WHERE owner=? AND action='picked')`).run('t:'+room);
    }
    async function report(){
      const current=scope();
      if(!current||!libraryIds||!resultAssets)return;
      const tests=await verifiedTests(dataDir);
      if(current!==scope())return;
      return session.report(history(tests).rows);
    }
    return {reviewReady:session.reviewReady,review:session.review,connect:session.connect,observe,take,validate,save,discard,forgetRoom,report};
  };
}
