import { keyOf } from './reminique-keys.mjs';
import { localDay } from '../shared/local-day.js';
import { calibratedAction } from './reminique-forecast-calibration.mjs';
import { createHypothesisReview } from './reminique-forecast-followup.mjs';
import { diagnoseReactions, forecastValueKey } from './reminique-forecast-causes.mjs';
import { currentAsset, revisionKey } from './reminique-evidence.mjs';
import { permitsSituation } from './reminique-situation.mjs';

// Learn whether a signal is useful, never the opposite preference. A held
// interpretation remains a private hypothesis so later answers can restore it.
export function checkInterpretation(records,kind,pattern,owner,observed=Infinity,value){
  // Use only information available before this action. Only an explicit
  // explanation of reuse can apply across different settings.
  const earlier=records.filter(r=>r.at<observed&&r.kind===kind&&r.owner!==owner);
  const setting=value==null?undefined:earlier.find(r=>r.outcome&&Number.isFinite(r.setting)&&
    forecastValueKey(owner,r.setting)===value)?.setting;
  const comparable=earlier.filter(r=>!r.outcome||value==null||setting!=null&&r.setting===setting);
  const works=new Set(),days=new Set();
  let errors=0;
  for(const row of comparable){
    if(row.pattern!==pattern||works.has(row.owner))continue;
    works.add(row.owner);
    days.add(localDay(row.at));
    if(!row.agrees)errors++;
    if(works.size===4)break;
  }
  // Don't wait for three misses of each individual action if ratings
  // already reversed together. Reconsider on the next confirmed rating.
  const movement=comparable.length>=6&&[...diagnoseReactions(comparable)].some(
    ([r,cause])=>cause==='movement'&&r.pattern===pattern);
  return {checked:works.size,errors,hold:movement||errors>=3&&days.size>=3,movement};
}

// The original answer remains in the journal. Only the pre-answer
// interpretation and pointers to the verified evidence live here.
export function createForecastLearning(db,history){
  db.exec(`CREATE TABLE IF NOT EXISTS companion_forecast_readings(
    target TEXT PRIMARY KEY,owner TEXT NOT NULL,observed INTEGER NOT NULL,pattern TEXT NOT NULL,
    positive INTEGER NOT NULL,held INTEGER NOT NULL,refs TEXT NOT NULL,assets TEXT NOT NULL,reason TEXT,firstRated INTEGER);
    CREATE TRIGGER IF NOT EXISTS companion_drop_reading AFTER DELETE ON companion_forecasts BEGIN
      DELETE FROM companion_forecast_readings WHERE target=OLD.target;
    END;`);
  // Corrections update the verdict, not the time at which the user first
  // judged the work. Older journals can supply only the retained verdict.
  if(!db.prepare('PRAGMA table_info(companion_forecast_readings)').all().some(c=>c.name==='firstRated')){
    db.exec(`ALTER TABLE companion_forecast_readings ADD COLUMN firstRated INTEGER;
      UPDATE companion_forecast_readings AS r SET firstRated=(
        SELECT m.at FROM companion_forecasts f JOIN companion_memories m ON m.id=f.result
        WHERE f.target=r.target);`);
  }
  const rows=db.prepare('SELECT * FROM companion_forecast_readings');
  const remove=db.prepare('DELETE FROM companion_forecast_readings WHERE target=?');
  const put=db.prepare(`INSERT OR REPLACE INTO companion_forecast_readings
    (target,owner,observed,pattern,positive,held,refs,assets,reason,firstRated) VALUES(?,?,?,?,?,?,?,?,?,?)`);
  const followUp=createHypothesisReview(db);
  const prepared=new WeakMap();
  let use;
  function visible(row,kind,state,catalog,tests,explanation,links){
    if(catalog.get(row.owner)?.kind!==kind||!permitsSituation(kind,state.omitted))return false;
    use??=db.prepare(`SELECT e.owner,e.asset FROM memory_events e
      WHERE e.seq=? AND NOT EXISTS(SELECT 1 FROM excluded WHERE asset=e.asset)
      AND NOT EXISTS(SELECT 1 FROM memory_omitted WHERE asset=e.asset)
      AND NOT EXISTS(SELECT 1 FROM memory_result_feedback WHERE asset=e.asset AND field='bpm' AND delivery<>'match')`);
    return JSON.parse(row.refs).every(([seq,stamp])=>{
      const ref=use.get(seq),work=ref&&catalog.get(ref.owner.slice(2));
      if(!work||!permitsSituation(work.kind,state.omitted)||tests.has(stamp))return false;
      links.push(work.key);
      if(explanation&&work.key===explanation.key)explanation.matches.add(row.target);
      const item=history.forecastAsset(ref.asset);
      return currentAsset(ref.asset,item)&&
        revisionKey(ref.asset,item.signature)===stamp;
    });
  }
  function store(row){
    put.run(row.target,row.owner,row.observed,row.pattern,row.positive,row.held,row.refs,row.assets,row.reason??null,row.firstRated??null);
  }
  function review(candidates,{pending,graded,point,until,explanation,changedGoal},state,catalog,tests){
    const known=new Map(),records=[],buckets=new Map(),withheld=new Set(),next=new Map();
    const reconsidered=new Set(),recovered=new Set();
    function bucket(kind,pattern){
      const key=kind+'/'+pattern;
      if(!buckets.has(key))buckets.set(key,{kind,pattern,agree:0,disagree:0,held:0,pendingHeld:0});
      return buckets.get(key);
    }
    function countCause(group,reason){
      group.causes??={};
      group.causes[reason]=(group.causes[reason]??0)+1;
    }
    const annotated=new Map();
    function explained(row,kind){
      const answer=JSON.parse(row.reason);
      if(!answer||answer.at>=until)return false;
      const group=bucket(kind,row.pattern);
      const field=answer.reason;
      if(field==='repair'||field==='liked'){
        group[field]=(group[field]??0)+1;
        records.push({kind,at:answer.at,pattern:row.pattern,owner:row.owner,agrees:field==='liked'});
      }
      if(field==='repair'||field==='project'||field==='shift')countCause(group,field);
      withheld.add(row.target);
      return true;
    }
    const unpaired=new Map(graded);
    for(const row of rows.all()){
      unpaired.delete(row.target);
      if(pending.has(row.target)){known.set(row.target,row);continue;}
      const answer=graded.get(row.target),links=[];
      if(!answer||answer.at<=row.observed||answer.at>=until||!visible(row,answer.kind,state,catalog,tests,explanation,links))continue;
      if(explanation&&row.pattern!=='changed')annotated.set(row.target,row);
      if(explained(row,answer.kind))continue;
      const agrees=!!row.positive===(answer.outcome==='worked');
      const group=bucket(answer.kind,row.pattern);
      if(changedGoal?.(row.owner,row.observed,row.firstRated??answer.at)){
        countCause(group,'goalChange');
        continue;
      }
      records.push({...answer,pattern:row.pattern,owner:row.owner,observed:row.observed,agrees,
        target:row.target,firstRated:row.firstRated??answer.at,links,assets:JSON.parse(row.assets)});
      if(row.held)group.held++;
      else if(agrees)group.agree++;
      else group.disagree++;
    }
    for(const {scope,cue,seen,evidence} of candidates){
      const {owner,kind,target}=scope;
      const pattern=cue.changed?'changed':cue.strong?'repeated':'single';
      const relevant=seen.filter(u=>(u.output.value===scope.value)!==cue.changed);
      const refs=JSON.stringify(relevant.map(u=>[u.seq,u.output.stamp]).sort((a,b)=>a[0]-b[0]));
      const assets=JSON.stringify([...new Set(evidence.map(o=>keyOf('situation-asset',o.asset)))].sort());
      const observed=Math.max(...relevant.map(u=>u.at),...evidence.map(o=>o.at));
      if(!relevant.length||!(observed<until))continue;
      const previous=known.get(target);
      const same=previous&&previous.pattern===pattern&&previous.refs===refs&&previous.assets===assets&&previous.observed===observed;
      const prior=previous?.reason&&JSON.parse(previous.reason);
      const reason=prior&&relevant.some(u=>u.seq===prior.seq)?previous.reason:null;
      const row={target,owner,observed,pattern,positive:Number(!cue.changed),held:same?previous.held:null,refs,assets,reason,kind,
        value:scope.value,started:scope.at,links:relevant.map(u=>u.key)};
      next.set(target,row);
      if(explanation&&!cue.changed){
        annotated.set(target,row);
        if(relevant.some(u=>u.key===explanation.key))explanation.matches.add(target);
      }
      if(reason)explained(row,kind);
    }
    // A rating without any reading cannot prove a behavior pattern.
    // Keep it separate from excluded, explained or hidden readings.
    const {causes,verification,adjustments}=followUp(records,undefined,{
      readOnly:!!point||!!explanation,unpaired:[...unpaired.values()].filter(r=>r.at<until)
    });
    if(!point&&!explanation){
      for(const r of records)if(r.outcome&&!r.agrees)countCause(bucket(r.kind,r.pattern),causes.get(r)??'unknown');
    }
    records.sort((a,b)=>b.at-a.at);
    for(const row of next.values()){
      const {target,kind,owner,pattern}=row;
      // Recompute pending caution when supporting answers are forgotten.
      // Never import feedback received after this action into its reading.
      const check=checkInterpretation(records,kind,pattern,owner,row.observed,row.value);
      const action=!row.reason&&calibratedAction(adjustments,row);
      const held=Number(check.hold||action==='hold');
      if(!held&&action==='weak')reconsidered.add(target);
      if(!held&&action==='recovered')recovered.add(target);
      if(row.held!==held){
        row.held=held;
        if(!point)store(row);
      }
      if(row.held&&!row.reason){
        withheld.add(target);
        const group=bucket(kind,pattern);
        group.pendingHeld++;
        if(action==='hold')group.pendingVerified=(group.pendingVerified??0)+1;
        else if(check.movement)group.pendingShift=(group.pendingShift??0)+1;
      }
    }
    // A stated reason takes priority over indirect agreement with a later
    // rating. Never attach "that one" when more than one result could fit.
    if(explanation){
      const {key,reason,matches}=explanation;
      const list=[...annotated.values()].filter(r=>r.owner===key||matches.has(r.target));
      if(list.length===1){
        const row=list[0],refs=JSON.parse(row.refs);
        const event=db.prepare('SELECT owner FROM memory_events WHERE seq=?');
        const prev=JSON.parse(row.reason);
        // One setting can produce several files. A vague explanation
        // must not be applied to all of them.
        const unique=new Set(refs.map(([,stamp])=>stamp)).size===1;
        if(reason==='clear'?!!prev:unique){
          const seq=refs.find(([id])=>event.get(id)?.owner==='w:'+key)?.[0]??refs[0][0];
          explanation.recorded=true;
          if(prev?.reason!==reason){
            db.prepare('UPDATE companion_forecast_readings SET reason=? WHERE target=?')
              .run(reason==='clear'?null:JSON.stringify({reason,at:until,seq}),row.target);
            explanation.changed=true;
          }
        }
      }
    }
    // A report may arrive before the debounced check, or without opening
    // the star. Its preparation sees earlier events only, never the answer.
    if(point)prepared.set(point,{next,records,changedGoal});
    return {withheld,reconsidered,recovered,adjustments,learning:[...buckets.values()],verification};
  }
  function finish(target,point,at,outcome){
    const prior=prepared.get(point),frozen=prior?.next.get(target);
    if(!frozen||frozen.observed>=at){remove.run(target);return;}
    store({...frozen,firstRated:at});
    // A user need not open the review between this answer and the next
    // work. Only this new answer can complete a hypothesis here.
    if(!outcome||frozen.reason||prior.records.length<5)return;
    const {kind,owner,observed,pattern,value}=frozen;
    const comparable=prior.records.find(r=>r.kind===kind&&r.outcome&&Number.isFinite(r.setting)&&
      forecastValueKey(owner,r.setting)===value);
    if(!comparable)return;
    try{
      if(prior.changedGoal?.(owner,observed,at))return;
      followUp([...prior.records,{kind,owner,observed,pattern,target,at,outcome,setting:comparable.setting,
        agrees:!!frozen.positive===(outcome==='worked')}],target);
    }catch{ /* An optional hypothesis must never prevent saving a direct answer. */ }
  }
  return {review,finish};
}
