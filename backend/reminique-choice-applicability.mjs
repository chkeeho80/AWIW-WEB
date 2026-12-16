import { dayBatches, localDay, quietGap } from './reminique-choice-days.mjs';
import { predictBatches } from './reminique-choice-model.mjs';

function projection(candidates,profile){
  const features=c=>c.values.map(v=>v/profile.scale);
  const options=candidates.map(features);
  const example=r=>({at:r.at,pick:r.pick,options:r.candidates.map(features)});
  return days=>predictBatches(options,days.map(day=>day.map(example)),true);
}

const winner=r=>r.candidates[r.pick].id;
const varied=(items,slot=r=>r.pick)=>new Set(items.map(slot)).size>1;
const overlap=(a,b)=>a.at(-1).at>=b[0].at&&b.at(-1).at>=a[0].at;
const diverse=items=>varied(items)&&new Set(items.map(winner)).size>=3;

// A familiar candidate can still distinguish two contexts after the
// user starts picking other works. Count the alternatives they actually
// chose, never a non-selection as a negative vote. A global change in
// taste can also make two periods look different, so the runs must overlap.
function alternativeRun(days,predict,pick){
  let start=days.length;
  while(start>0&&days[start-1].every(r=>predict([[r]]).learned===pick))start--;
  if(days.length-start<3)return;
  const rows=days.slice(start).flat();
  if(diverse(rows))return rows;
}

function familiarAsset(rows){
  const frequent=items=>items.length>=3&&dayBatches(items).length>=3;
  const favourites=[...Map.groupBy(rows,winner).values()].filter(items=>frequent(items)&&varied(items));
  if(favourites.length)return favourites.length===1?winner(favourites[0][0]):undefined;
  // Once earlier wins age out, rely only on an unambiguous recurring
  // candidate. Its presence alone cannot establish either direction.
  const appearances=new Map();
  for(const r of rows)for(const {id} of r.candidates){
    if(!appearances.has(id))appearances.set(id,[]);
    appearances.get(id).push(r);
  }
  const repeated=[...appearances].filter(([,items])=>frequent(items));
  if(repeated.length===1)return repeated[0][0];
}

// Only select examples for the fit. The asset ID never determines the
// winner and the original journal remains intact for scoring.
export function matchingChoices(rows,candidates,now,profile){
  if(rows.length<6)return;
  const group=profile.classify(candidates);
  if(group==='mixed')return;
  const comparable=r=>r.candidates.length===candidates.length&&profile.classify(r.candidates)===group;
  const today=localDay(now);
  const prior=rows.filter(r=>now-r.at<quietGap&&comparable(r)&&localDay(r.at)!==today);
  if(prior.length<6)return;
  const id=familiarAsset(prior);
  if(!id)return;
  const includes=list=>list.some(item=>item.id===id);
  const seen=prior.filter(r=>includes(r.candidates)),others=prior.filter(r=>!includes(r.candidates));
  if(!diverse(others)||!overlap(seen,others))return;
  const present=dayBatches(seen),absent=dayBatches(others);
  if(absent.length<3)return;
  const predict=projection(candidates,profile);
  const a=predict(present.slice(-3)).learned,b=predict(absent.slice(-3)).learned;
  if(a===null||b===null||a===b)return;

  const kept=winner(seen.at(-1))===id;
  if(kept){
    if(!varied(seen.filter(r=>winner(r)===id))||present.slice(-3).flat().some(r=>winner(r)!==id))return;
    // If the other direction first appeared after the last familiar
    // choice, a change across both contexts is still possible.
    if(!others.some(r=>r.at<=seen.at(-1).at&&predict([[r]]).learned===b))return;
  }else{
    const since=present.findLastIndex(day=>day.some(r=>winner(r)===id))+1;
    const left=alternativeRun(present.slice(since),predict,a),right=alternativeRun(absent,predict,b);
    if(!left||!right||!overlap(left,right)||!varied(left,r=>r.candidates.findIndex(c=>c.id===id)))return;
  }
  // Today's choices cannot establish the split, but can already revoke it.
  if(rows.some(r=>localDay(r.at)===today&&comparable(r)&&includes(r.candidates)&&(winner(r)===id)!==kept))return;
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
