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

// Day weights can be fractional when several comparisons share a day.
const epsilon=1e-9;
const proven=(days,hits,positions)=>days>=4-epsilon&&hits>Math.max(...positions,days/positions.length)+1+epsilon;

// Apply the same test again before transferring confidence to another
// asset. Each prior winner can earn at most one day's credit for this
// purpose, spread across its actual slots. Keep misses at full weight.
function transfers(days,hits,positions,winners){
  for(const slots of winners.values()){
    const total=slots.reduce((sum,n)=>sum+n,0);
    if(total<=1+epsilon)continue;
    days-=total-1;
    hits-=total-1;
    for(let i=0;i<slots.length;i++)positions[i]-=slots[i]*(1-1/total);
  }
  return proven(days,hits,positions);
}

// The caller supplies only relevant comparisons for this method and size.
// Each active day contributes one vote, including on marathon editing days.
export function choiceConfidence(rows,method,size,consistent=true,restored,proposedId){
  const days=dayBatches(rows).slice(-8);
  const positions=Array(size).fill(0),accuracy=[],winners=new Map();
  let sinceLast=0;
  for(const batch of days){
    const scored=batch.filter(r=>r.decision===method&&Number.isFinite(r.at)&&
      [r.pick,frozenPick(r)].every(i=>Number.isInteger(i)&&i>=0&&i<size));
    if(!scored.length){sinceLast++;continue;}
    sinceLast=0;
    let hits=0;
    for(const row of scored){
      positions[row.pick]+=1/scored.length;
      if(frozenPick(row)!==row.pick)continue;
      hits++;
      const id=row.candidates?.[row.pick]?.id;
      // Matching this very asset again still tests a real prediction.
      if(id&&id!==proposedId){
        if(!winners.has(id))winners.set(id,Array(size).fill(0));
        winners.get(id)[row.pick]+=1/scored.length;
      }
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
  if(proven(n,hits,positions)){
    // After a losing day, wait for fresh results from this method before
    // restoring strong confidence. Preserve the guess for independent scoring.
    return restored===undefined&&accuracy.at(-1)>=chance&&transfers(n,hits,positions,winners)?'supported':'limited';
  }
  // A method without a proven advantage needs corroboration from the
  // most recent comparison days before it can influence the next pick.
  if(!consistent||(!sinceLast&&n>=4&&hits<=n*chance&&accuracy.at(-1)<chance))return 'review';
  return 'limited';
}
