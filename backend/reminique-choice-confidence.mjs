import { dayBatches } from './reminique-choice-days.mjs';

// Use only guesses frozen before the user's independent choice. A withheld
// guess may earn back trust, but never becomes a recommendation in reports.
export function frozenPick(row){
  switch(row.decision){
    case 'shared':case 'preference':case 'agree':case 'learned':return row.learned??null;
    case 'similar':return row.similar??null;
    default:return null;
  }
}

// The caller supplies only relevant comparisons for this method and size.
// Each active day contributes one vote, including on marathon editing days.
export function choiceConfidence(rows,method,size,consistent=true,restored){
  const days=dayBatches(rows).slice(-8);
  const positions=Array(size).fill(0),accuracy=[];
  let sinceLast=0;
  for(const batch of days){
    const scored=batch.filter(r=>r.decision===method&&Number.isFinite(r.at)&&
      [r.pick,frozenPick(r)].every(i=>Number.isInteger(i)&&i>=0&&i<size));
    if(!scored.length){sinceLast++;continue;}
    sinceLast=0;
    let hits=0;
    for(const row of scored){
      positions[row.pick]+=1/scored.length;
      if(frozenPick(row)===row.pick)hits++;
    }
    accuracy.push(hits/scored.length);
  }
  const n=accuracy.length,chance=1/size;
  // A failed forecast should not suppress a different direction for
  // weeks. Unscored comparisons age out evidence without adding hits.
  if(!sinceLast&&n>=2&&accuracy.slice(-2).every(v=>v<chance))return 'review';
  const hits=accuracy.reduce((s,v)=>s+v,0);
  // A quiet interval permits trying an earlier direction again. It does
  // not count as the user's confirmation of that direction (even index 0).
  if(n>=4&&hits>Math.max(...positions,n*chance)+1)return restored===undefined?'supported':'limited';
  // A method without a proven advantage needs corroboration from the
  // most recent comparison days before it can influence the next pick.
  if(!consistent||(!sinceLast&&n>=4&&hits<=n*chance&&accuracy.at(-1)<chance))return 'review';
  return 'limited';
}
