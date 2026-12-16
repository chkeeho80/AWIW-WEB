import { dayBatches, localDay, quietGap } from './reminique-choice-days.mjs';
import { predictBatches } from './reminique-choice-model.mjs';

function projection(candidates,profile){
  const features=c=>c.values.map(v=>v/profile.scale);
  const options=candidates.map(features);
  const example=r=>({at:r.at,pick:r.pick,options:r.candidates.map(features)});
  return days=>predictBatches(options,days.map(day=>day.map(example)),true);
}

// Picking a favourite whenever it appears can hide a different preference
// among the remaining works. Only separate the two histories if both occur
// during the same period and they point in different directions. Never
// infer a winner from the asset ID or filter the journal used for scoring.
export function matchingChoices(rows,candidates,now,profile){
  if(rows.length<6)return;
  const group=profile.classify(candidates);
  if(group==='mixed')return;
  const comparable=r=>r.candidates.length===candidates.length&&profile.classify(r.candidates)===group;
  const today=localDay(now);
  const prior=rows.filter(r=>now-r.at<quietGap&&comparable(r)&&localDay(r.at)!==today);
  if(prior.length<6)return;
  const winner=r=>r.candidates[r.pick].id;
  const varied=items=>new Set(items.map(r=>r.pick)).size>1;
  const repeated=[...Map.groupBy(prior,winner).values()]
    .filter(items=>items.length>=3&&varied(items)&&dayBatches(items).length>=3);
  if(repeated.length!==1)return;

  const id=winner(repeated[0][0]);
  const includes=list=>list.some(item=>item.id===id);
  const seen=prior.filter(r=>includes(r.candidates)),others=prior.filter(r=>!includes(r.candidates));
  if(!varied(others)||new Set(others.map(winner)).size<3||
     seen.at(-1).at<others[0].at||others.at(-1).at<seen[0].at)return;
  const present=dayBatches(seen).slice(-3),absent=dayBatches(others).slice(-3);
  if(absent.length<3||present.some(batch=>batch.some(r=>winner(r)!==id)))return;
  // Today's choices cannot establish the split, but can already revoke it.
  if(rows.some(r=>localDay(r.at)===today&&comparable(r)&&includes(r.candidates)&&winner(r)!==id))return;
  const predict=projection(candidates,profile);
  const a=predict(present).learned,b=predict(absent).learned;
  if(a===null||b===null||a===b)return;
  const here=includes(candidates);
  return rows.filter(r=>!comparable(r)||includes(r.candidates)===here);
}

// A reliable preference can still be wrong for this request. Only use
// independent picks from the already scoped, live journal. A matching
// request can veto a recommendation, never name a winner of its own.
export function requestConflict(rows,candidates,pick,now,profile){
  if(pick===null)return null;
  const turns=new Set(),relevant=[];
  const group=profile.classify(candidates);
  if(group==='mixed')return null;
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i],turn=row.requestTurn;
    if(!Number.isSafeInteger(turn)||turn<=0||turns.has(turn)||now-row.at>=quietGap||
       row.candidates.length!==candidates.length||profile.classify(row.candidates)!==group)continue;
    turns.add(turn);
    relevant.push(row);
  }
  const days=dayBatches(relevant.reverse()).slice(-2);
  if(days.length<2)return null;

  // Project both days onto the current candidates. Their display order
  // and asset IDs can change; neither one is a preference.
  const predict=projection(candidates,profile);
  let contrary;
  for(const day of days){
    const {learned,similar}=predict([day]);
    if(learned===null||learned!==similar||learned===pick||
       (contrary!==undefined&&contrary!==learned))return null;
    contrary=learned;
  }
  // The phrase may also have appeared on older days, in other comparisons
  // or twice on one turn. Only the projected examples support this result.
  return {contrary,support:Object.freeze(days.flatMap(batch=>batch.map(row=>row.seq)))};
}

export function conflictsWithRequest(...args){
  return requestConflict(...args)!==null;
}
