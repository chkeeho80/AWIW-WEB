import { choiceOf } from './reminique-choice-judgment.mjs';

// The event owner is the room. Only the originating user turn can split
// its evidence. Older comparisons belong to the initial work (zero).
const purposeOf=row=>row.purpose??0;
export const sameChoiceContext=(a,b)=>a.owner===b.owner&&purposeOf(a)===purposeOf(b);
const room=owner=>typeof owner==='string'&&/^t:[\w-]{1,200}$/.test(owner);

// The independent pick still teaches this room. A prediction borrowed from
// other rooms cannot establish the accuracy of a local model or train a
// correction in its name.
const independent=row=>row.decision==='shared'
  ?{...row,learned:null,similar:null,decision:'none',confidence:undefined}
  :row;

export function contextForecast(rows,owner,profile,build,purpose=0){
  // Standalone callers without room metadata already supply a single journal.
  if(owner===undefined&&rows.every(r=>r.owner===undefined))return build(rows);
  const groups=Map.groupBy(rows.filter(r=>room(r.owner)).map(independent),r=>r.owner);
  const own=(groups.get(owner)??[]).filter(r=>purposeOf(r)===purpose);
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
    peers??=[...groups.values()].map(group=>
      [...Map.groupBy(group,purposeOf).values()].filter(work=>work.length>=3).map(build));
    const votes=Array(list.length).fill(0);
    let count=0;
    for(const works of peers){
      // Several works in one room cannot manufacture corroboration.
      // Conflicting trends in that room cancel its entire vote.
      const choices=new Set();
      for(const predict of works){
        const trial=predict(list,{...inputs,prior:undefined});
        const pick=choiceOf(trial);
        if(pick!==null&&trial.trendSeq&&trial.validDay===undefined)choices.add(pick);
      }
      if(choices.size!==1)continue;
      const [pick]=choices;
      votes[pick]++;
      count++;
    }
    const pick=votes.findIndex(n=>n>=2&&n*2>count);
    return pick<0?result:{candidates:list,learned:pick,similar:null,decision:'shared',confidence:'limited'};
  };
}
