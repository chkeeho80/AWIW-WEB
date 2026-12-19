import { localDay } from '../shared/local-day.js';
// Only compare outcomes for one work, method and fixed context. Domain
// adapters supply a single positive numeric axis. No absolute units or
// media-specific cutoffs are built into the decision.
function bracket(target,known,supporting){
  const below=[],above=[];
  for(const r of known.values()){
    const distance=Math.abs(r.value-target);
    if(!distance||distance>target/4)continue;
    (r.value<target?below:above).push(r);
  }
  const near=[...below.sort((a,b)=>b.value-a.value).slice(0,2),
    ...above.sort((a,b)=>a.value-b.value).slice(0,2)];
  const support=near.length;
  if(!below.length||!above.length)return {direction:'unsure',reason:'sparse',support};
  if(!near.every(r=>r.outcome===near[0].outcome))return {direction:'unsure',reason:'conflict',support};
  supporting?.(near.map(r=>r.id));
  const days=new Set(near.map(r=>localDay(r.at))).size;
  return {direction:near[0].outcome==='worked'?'likely':'risk',support,
    strength:support===4&&days>=3?'consistent':'tentative'};
}

export function estimateOutcome(target,samples,supporting){
  if(!Number.isFinite(target)||target<=0)return;
  const rows=samples.filter(r=>Number.isFinite(r.value)&&r.value>0&&Number.isSafeInteger(r.at)&&
    (r.outcome==='worked'||r.outcome==='failed')).sort((a,b)=>a.at-b.at);
  const known=new Map(),recent=[];
  // Rebuild reliability from eligible reports rather than retaining a
  // second copy of anything forgotten, corrected, excluded or put to rest.
  // Replay in time order, hiding the outcome under test and all later ones.
  for(const row of rows.slice(-64)){
    if(!known.has(row.value)){
      const prior=bracket(row.value,known);
      if(prior.direction!=='unsure')recent.push((prior.direction==='likely')===(row.outcome==='worked'));
    }
    known.set(row.value,row);
  }
  const exact=rows.findLast(r=>r.value===target);
  if(exact)return {direction:exact.outcome};
  const result=bracket(target,known,supporting);
  const checked=recent.slice(-4),misses=checked.filter(hit=>!hit).length;
  if(misses){
    result.misses=misses;
    if(result.direction!=='unsure'){
      if(checked.slice(-2).includes(false))return {direction:'unsure',reason:'miss',support:result.support,misses};
      result.strength='tentative';
    }
  }
  return result;
}
