import { choiceOf } from './reminique-choice-judgment.mjs';

// A general Synavique room is the narrowest reliable work boundary here.
// Take the owner only from the verified room and its existing event journal.
// Do not infer a project from an asset, a title or a provider's reply.
const room=owner=>typeof owner==='string'&&/^t:[\w-]{1,200}$/.test(owner);

// The independent pick still teaches this room. A prediction borrowed from
// other rooms cannot establish the accuracy of a local model or train a
// correction in its name.
const independent=row=>row.decision==='shared'
  ?{...row,learned:null,similar:null,decision:'none',confidence:undefined}
  :row;

export function contextForecast(rows,owner,profile,build){
  // Standalone callers without room metadata already supply a single journal.
  if(owner===undefined&&rows.every(r=>r.owner===undefined))return build(rows);
  const groups=Map.groupBy(rows.filter(r=>room(r.owner)).map(independent),r=>r.owner);
  const own=groups.get(owner)??[];
  groups.delete(owner);
  const local=build(own);
  let peers;
  return (list,inputs)=>{
    const result=local(list,inputs);
    // Local evidence takes precedence even if it is too early to choose,
    // two methods disagree, or a change is still being checked.
    if(result.decision!=='none'||groups.size<2)return result;
    const group=profile.classify(list);
    if(own.some(r=>r.candidates.length===list.length&&profile.classify(r.candidates)===group))return result;

    // Each room earns at most one vote. Only its own multi-day trend can
    // travel. Rebuild from live evidence, never store a personal default.
    peers??=[...groups.values()].filter(group=>group.length>=3).map(build);
    const votes=Array(list.length).fill(0);
    let count=0;
    for(const predict of peers){
      const trial=predict(list,{...inputs,prior:undefined});
      const pick=choiceOf(trial);
      if(pick===null||!trial.trendSeq||trial.validDay!==undefined)continue;
      votes[pick]++;
      count++;
    }
    const pick=votes.findIndex(n=>n>=2&&n*2>count);
    return pick<0?result:{candidates:list,learned:pick,similar:null,decision:'shared',confidence:'limited'};
  };
}
