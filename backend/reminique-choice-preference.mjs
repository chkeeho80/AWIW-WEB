import { localDay } from '../shared/local-day.js';
import { choiceConfidence } from './reminique-choice-confidence.mjs';
import { changedPreference, choiceWindow, quietGap } from './reminique-choice-days.mjs';

// Compare the *difference* between pictures, independent of carousel order.
// A past choice only contributes to comparisons with a similar contrast.
// All state is rebuilt from the currently permitted, unassisted journal.
const day=86400000;
export const minAlignment=.12;
export function direction(a,b) {
  const v=new Float32Array(a.length);
  let norm=0;
  for(let i=0;i<a.length;i++){
    v[i]=a[i]-b[i];
    norm+=v[i]*v[i];
  }
  if(norm<1e-8)return;
  const scale=1/Math.sqrt(norm);
  for(let i=0;i<v.length;i++)v[i]*=scale;
  return v;
}

export function project(a,b) {
  let dot=0;
  for(let i=0;i<a.length;i++)dot+=a[i]*b[i];
  return dot;
}

function evidence(rows,axis,now,size,pair) {
  let last=now;
  const votes=[],weak=[];
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i];
    let best=0;
    for(const v of row.axes){
      const dot=project(axis,v);
      if(Math.abs(dot)>Math.abs(best))best=dot;
    }
    if(Math.abs(best)<minAlignment){
      if(Math.abs(best)>=minAlignment/2)weak.push({seq:row.seq,score:best});
      continue;
    }
    if(last-row.at>=quietGap)break;
    last=row.at;
    // Cap near-duplicates so a single repeated picture cannot dominate.
    votes.push({...row,score:Math.sign(best)*Math.min(.42,Math.abs(best))});
  }
  if(votes.length<4)return;
  const dayWinner=batch=>Math.sign(batch.reduce((s,v)=>s+v.score,0))||null;
  const {daily,batches,restored}=choiceWindow(votes.reverse(),now,dayWinner,rows.at(-1).at);
  const eligible=batches.flat();
  if(eligible.length<4||eligible.every(r=>r.pick===eligible[0].pick))return;
  // Mixed days can inform the ordinary estimate, but cannot accelerate it.
  const change=daily&&changedPreference(batches,batch=>{
    const sign=Math.sign(batch[0].score);
    return batch.every(v=>v.score*sign>0)?sign:null;
  });
  if(change?.blocked)return;
  // Weak matches cannot confirm a change. If they contradict either run,
  // fall back to the ordinary estimate instead of cherry-picking the matches.
  if(change&&!weak.some(v=>v.seq>=change.priorStart&&
    v.score*(v.seq>=batches[change.from][0].seq?change.current:change.previous)<0)){
    const side=change.current>0?0:1;
    return {side,trendSeq:restored===undefined?batches.at(-3)[0].seq:0,temporary:false,
      confidence:choiceConfidence(batches.slice(change.from).flat(),'preference',size,true,restored,pair[side]?.id)};
  }
  batches.reverse();
  // Count one day of repeated picks as one update. Only relevant days
  // advance the fast clock. A gap also reduces the weight of old evidence.
  let score=0,variance=0,mass=0,total=0,energy=0;
  const recent=[];
  for(const [i,batch] of batches.entries()){
    const weight=2**(-Math.max(i/2,(now-batch.at(-1).at)/(14*day)));
    const mean=batch.reduce((s,r)=>s+r.score,0)/batch.length;
    const strength=batch.reduce((s,r)=>s+Math.abs(r.score),0)/batch.length;
    if(i<3)recent.push(mean);
    score+=weight*mean;
    variance+=(weight*strength)**2;
    mass+=weight*strength;
    total+=mean;
    energy+=strength**2;
  }
  if(Math.abs(score)<.4*mass)return;
  // With only three or four days, insist on agreement across every
  // relevant comparison, not just the average of one busy day.
  const early=daily&&batches.length<5;
  if(early&&eligible.some(v=>v.score*score<=0))return;
  // Require a clear pattern on at least one timescale. Compare against
  // the size of fluctuations expected from random, independent signs.
  // Older choices can establish reliability, never the current direction.
  // Until enough comparable examples accumulate (at least six batches
  // even at the cap), demand stronger agreement on the fast clock.
  const repeated=early&&batches.every(batch=>batch.length>=2);
  const required=repeated?1.5:energy>=1?1.4:1.8;
  if(Math.abs(score)<required*Math.sqrt(variance)&&Math.abs(total)<2*Math.sqrt(energy))return;
  // Withhold a stale direction when the latest relevant day disagrees.
  if(daily&&recent[0]*score<0)return;
  const trendSeq=restored===undefined&&daily&&recent.every(v=>v*score>0)?batches[2][0].seq:0;
  const side=score>0?0:1;
  return {side,trendSeq,temporary:!daily,
    confidence:choiceConfidence(eligible,'preference',size,!daily||recent.filter(v=>v*score>0).length>=2,restored,pair[side]?.id)};
}

export function selectPreference(vectors,history,now,candidates=[]) {
  if(!vectors)return;
  const rows=[];
  for(const row of history){
    const v=row.semantic;
    if(!v||v.length!==vectors.length)continue;
    const axes=v.flatMap((x,i)=>i===row.pick?[]:[direction(v[row.pick],x)]).filter(Boolean);
    if(axes.length)rows.push({at:row.at,seq:row.seq,pick:row.pick,candidates:row.candidates,decision:row.decision,learned:row.learned,axes});
  }
  if(rows.length<4)return;
  const wins=vectors.map(()=>[]);

  for(let i=0;i<vectors.length;i++)for(let j=i+1;j<vectors.length;j++){
    const axis=direction(vectors[i],vectors[j]);
    const verdict=axis&&evidence(rows,axis,now,vectors.length,[candidates[i],candidates[j]]);
    if(verdict)wins[verdict.side===0?i:j].push(verdict);
  }
  const pick=wins.findIndex(list=>list.length===vectors.length-1);
  if(pick<0)return {learned:null,similar:null,decision:'uncertain'};
  // Every comparison needed to beat the alternatives must be trustworthy.
  const levels=wins[pick].map(v=>v.confidence);
  const confidence=levels.includes('review')?'review':levels.includes('limited')?'limited':'supported';
  const trial={learned:pick,similar:null,decision:'preference',confidence};
  if(confidence!=='review')trial.trendSeq=Math.min(...wins[pick].map(v=>v.trendSeq));
  if(wins[pick].some(v=>v.temporary))trial.validDay=localDay(now);
  return trial;
}
