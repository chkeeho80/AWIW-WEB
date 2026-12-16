import { dayBatches, quietGap } from './reminique-choice-days.mjs';
import { predictBatches } from './reminique-choice-model.mjs';

// A reliable preference can still be wrong for this request. Only use
// independent picks from the already scoped, live journal. A matching
// request can veto a recommendation, never name a winner of its own.
export function conflictsWithRequest(rows,candidates,pick,now,profile){
  if(pick===null)return false;
  const turns=new Set(),relevant=[];
  const group=profile.classify(candidates);
  if(group==='mixed')return false;
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i],turn=row.requestTurn;
    if(!Number.isSafeInteger(turn)||turn<=0||turns.has(turn)||now-row.at>=quietGap||
       row.candidates.length!==candidates.length||profile.classify(row.candidates)!==group)continue;
    turns.add(turn);
    relevant.push(row);
  }
  const days=dayBatches(relevant.reverse()).slice(-2);
  if(days.length<2)return false;

  // Project both days onto the current candidates. Their display order
  // and asset IDs can change; neither one is a preference.
  const features=c=>c.values.map(v=>v/profile.scale);
  const options=candidates.map(features);
  let contrary;
  for(const day of days){
    const examples=day.map(r=>({at:r.at,pick:r.pick,options:r.candidates.map(features)}));
    const {learned,similar}=predictBatches(options,[examples],true);
    if(learned===null||learned!==similar||learned===pick||
       (contrary!==undefined&&contrary!==learned))return false;
    contrary=learned;
  }
  return true;
}
