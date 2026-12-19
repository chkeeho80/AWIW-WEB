import { keyOf } from './reminique-keys.mjs';
import { localDay } from '../shared/local-day.js';

export const forecastValueKey=(work,value)=>keyOf(work,['setting',value]);

// These explanations are recomputed from visible, user-rated trials. Never
// turn a late correction, a held guess or a forecast score into a new vote.
function independent(rows){
  const works=new Set(),days=new Set(),answers=new Set();
  const result=[];
  for(const r of rows.sort((a,b)=>b.observed-a.observed)){
    if(works.has(r.owner))continue;
    works.add(r.owner);
    const day=localDay(r.observed),answer=localDay(r.at);
    if(days.has(day)||answers.has(answer))return [];
    days.add(day);
    answers.add(answer);
    result.push(r);
    if(result.length===12)break;
  }
  return result;
}

function reversal(rows){
  // A change in the mix of actions is not a change of preference. Require
  // the same two or more signals on both sides of a change in feedback.
  const split=rows.findIndex(r=>r.outcome!==rows[0].outcome);
  if(split<3||split+3>rows.length)return;
  const recent=rows.slice(0,split),older=rows.slice(split,split+3);
  if(!older.every(r=>r.outcome===older[0].outcome&&r.at<recent.at(-1).observed))return;
  const before=new Set(older.map(r=>r.pattern));
  if(new Set(recent.filter(r=>before.has(r.pattern)).map(r=>r.pattern)).size<2)return;
  return recent;
}

export function diagnoseReactions(records,onHypothesis){
  const groups=new Map(),causes=new Map();
  for(const r of records){
    if(!r.outcome||!Number.isFinite(r.setting))continue;
    const key=r.kind+'/'+r.setting;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(r);
  }
  for(const group of groups.values()){
    const rows=independent(group);
    if(rows.length<6)continue;
    const shift=reversal(rows);
    if(shift){
      for(const r of shift)if(!r.agrees)causes.set(r,'movement');
      if(onHypothesis&&shift.some(r=>!r.agrees)){
        const older=rows.slice(shift.length,shift.length+3);
        const [pattern,other]=[...new Set(older.map(r=>r.pattern))]
          .filter(p=>shift.some(r=>r.pattern===p));
        onHypothesis({cause:'movement',pattern,other,positive:shift[0].outcome==='worked',basis:[...shift,...older]});
      }
      continue;
    }
    // Compare overlapping periods with contrary ratings. A uniform run
    // of bad results alone tells us nothing about the meaning of reuse.
    // Swapping to an alternative is not the same signal as using the
    // original. Compare single use with repeated use of the original.
    for(const pattern of ['single','repeated']){
      const same=rows.filter(r=>r.pattern===pattern).slice(0,3);
      if(same.length<3||same.some(r=>r.agrees))continue;
      const other=rows.filter(r=>r.pattern===(pattern==='single'?'repeated':'single')).slice(0,3);
      if(other.length<3||other.some(r=>!r.agrees||r.outcome===same[0].outcome))continue;
      if(same.at(-1).observed>=other[0].observed||other.at(-1).observed>=same[0].observed)continue;
      for(const r of same)causes.set(r,'signal');
      onHypothesis?.({cause:'signal',pattern,other:other[0].pattern,positive:false,basis:[...same,...other]});
    }
  }
  return causes;
}
