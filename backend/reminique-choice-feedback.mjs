import { independentChoice } from './reminique-choice-origin.mjs';
import { createHash } from 'node:crypto';
import { dayBatches, quietGap } from './reminique-choice-days.mjs';

// This is a counterfactual check against a real independent pick, not a
// judgment about language. The original and the contrary forecasts must
// both have existed before the pick. Never reconstruct them afterwards.
export function adviceKey(kind,model){
  return createHash('sha256').update(JSON.stringify([kind,model])).digest('hex');
}

export function setupAdvice(db,domain){
  db.exec(`CREATE TABLE IF NOT EXISTS memory_choice_advice(
    seq INTEGER PRIMARY KEY, reviewer TEXT NOT NULL, kind TEXT NOT NULL, answer TEXT NOT NULL,
    forecast INTEGER NOT NULL, contrary INTEGER NOT NULL, applied INTEGER NOT NULL, support TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS memory_${domain}_advice_drop AFTER DELETE ON memory_${domain}_choices BEGIN
      DELETE FROM memory_choice_advice WHERE seq=OLD.seq OR EXISTS(
        SELECT 1 FROM json_each(support) WHERE value=OLD.seq);
    END;`);
}

export function saveAdvice(db,seq,trial){
  const a=trial.advice;
  if(!a||!independentChoice(trial))return;
  db.prepare('INSERT INTO memory_choice_advice VALUES(?,?,?,?,?,?,?,?)').run(
    seq,a.reviewer,a.kind,a.answer,a.forecast,a.contrary,Number(a.applied),JSON.stringify(a.support));
}

export function readAdvice(db,rows){
  const live=new Map(rows.filter(independentChoice).map(r=>[r.seq,r]));
  const evidence=[];
  if(!live.size)return evidence;
  for(const a of db.prepare('SELECT * FROM memory_choice_advice WHERE seq IN (SELECT value FROM json_each(?)) ORDER BY seq')
    .iterate(JSON.stringify([...live.keys()]))){
    const row=live.get(a.seq),support=JSON.parse(a.support);
    if(!Array.isArray(support)||support.length<2||!support.every(id=>{
      const ref=live.get(id);
      return ref&&ref.seq<a.seq&&row.owner===ref.owner&&(row.purpose??0)===(ref.purpose??0);
    }))continue;
    evidence.push({...a,row});
  }
  return evidence;
}

export function observed({answer,forecast,contrary,row}){
  if(answer==='U'||(row.pick!==forecast&&row.pick!==contrary))return 'unresolved';
  if(answer==='S')return row.pick===contrary?'supported':'unneeded';
  if(answer==='D')return row.pick===forecast?'supported':'missed';
  return 'unresolved';
}

// Confidence is local to the reviewer, domain, room, work and verdict.
// A long run of correct "different" answers cannot earn permission to
// withhold on a "same" answer. At most one vote per calendar day.
export function adviceTrust(evidence,{reviewer,owner,purpose,now,kind}){
  const votes=[];
  for(const entry of evidence){
    const {row}=entry;
    if(entry.reviewer!==reviewer||entry.kind!==kind||entry.answer!=='S'||row.owner!==owner||
       (row.purpose??0)!==purpose||!independentChoice(row)||row.at>now||now-row.at>=quietGap)continue;
    const outcome=observed(entry);
    if(outcome!=='unresolved')votes.push({at:row.at,ok:outcome==='supported'});
  }
  const days=dayBatches(votes.sort((a,b)=>a.at-b.at)).map(items=>items.every(x=>x.ok));
  const lastMiss=days.lastIndexOf(false);
  const streak=days.length-1-lastMiss;
  // Three matching days can happen by chance after a long run of misses.
  // Ask for wider support then, but let five fresh dates re-establish trust
  // when the person's choices or the quality of advice have changed.
  const recent=days.slice(-15);
  if(streak>=5||(streak>=3&&recent.filter(Boolean).length>=recent.length*.65))return 'supported';
  // Preserve the existing strong WeMM match until contrary experience.
  if(lastMiss<0)return kind==='meaning'?'initial':'learning';
  return 'recheck';
}

export function decideAdvice(question,reviewer,answer,trust){
  const {forecast,contrary}=question.hold;
  const apply=answer==='S'&&(trust==='supported'||(trust==='initial'&&reviewer.kind==='meaning'));
  const held=apply?question.hold():undefined;
  const advice={reviewer:reviewer.key,kind:reviewer.kind,answer,forecast,contrary,
    applied:!!held,support:question.support};
  return {held,advice};
}

export function adviceReport(data,evidence){
  if(!evidence.length)return data;
  const summary={total:evidence.length,supported:0,unresolved:0,unneeded:0,missed:0,applied:0,helped:0,harmed:0};
  for(const entry of evidence){
    const result=observed(entry);
    summary[result]++;
    if(entry.applied){
      summary.applied++;
      if(result==='supported')summary.helped++;
      if(result==='unneeded')summary.harmed++;
    }
  }
  data.judgment.advice=summary;
  return data;
}
