import { choiceOf } from './reminique-choice-judgment.mjs';

// The event owner is the room. Only the originating user turn can split
// its evidence. Older comparisons belong to the initial work (zero).
const purposeOf=row=>row.purpose??0;
export const sameChoiceContext=(a,b)=>a.owner===b.owner&&purposeOf(a)===purposeOf(b);
const room=owner=>typeof owner==='string'&&/^t:[\w-]{1,200}$/.test(owner);

// Keep the independent pick. A prediction using another room or a
// recalled episode is scored in reports, but cannot establish accuracy
// for the ordinary local fit or earn another recall in its own right.
const independent=row=>row.decision==='shared'||row.recalled
  ?{...row,learned:null,similar:null,decision:'none',confidence:undefined}
  :row;

const majority=(n,count)=>n>=2&&n*2>count;
const trend=trial=>trial.trendSeq&&trial.validDay===undefined?choiceOf(trial):null;

// A second room can replay the same favourites, even against new rivals.
// Recheck the existing majority with at most one win per asset per work,
// withholding wins shared by its rooms. Keep dissent in the denominator.
// This can only veto a transfer, never change a local forecast or journal.
function corroborated(rooms,pick,count,list,inputs,comparable,build){
  const evidence=rooms.flat().flatMap(({work,content})=>
    work.filter(r=>content?r.candidates.length===list.length:comparable(r)));
  const repeats=new Set();
  for(const wins of Map.groupBy(evidence,r=>r.candidates[r.pick].id).values()){
    if(wins.length<2)continue;
    if(wins.some(r=>r.owner!==wins[0].owner)){
      for(const r of wins)repeats.add(r);
    }else{
      for(const series of Map.groupBy(wins,purposeOf).values()){
        for(const r of series.slice(0,-1))repeats.add(r);
      }
    }
  }
  if(!repeats.size)return true;
  const confirms=({work,content})=>{
    const filtered=work.filter(r=>!repeats.has(r));
    if(filtered.length===work.length)return true;
    if(filtered.length<3)return false;
    const check=build(filtered)(list,inputs);
    return trend(check)===pick&&(check.decision==='preference')===content;
  };
  const n=rooms.filter(works=>works.some(confirms)).length;
  return majority(n,count);
}

export function contextForecast(rows,owner,profile,build,purpose=0){
  // Standalone callers without room metadata already supply a single journal.
  if(owner===undefined&&rows.every(r=>r.owner===undefined))return build(rows.map(independent));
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
    const comparable=r=>r.candidates.length===list.length&&profile.classify(r.candidates)===group;
    if(own.some(comparable))return result;

    // Each room earns at most one vote. Only its own multi-day trend can
    // travel. Rebuild from live evidence, never store a personal default.
    peers??=[...groups.values()].map(group=>
      [...Map.groupBy(group,purposeOf).values()].filter(work=>work.length>=3).map(work=>({work,predict:build(work)})));
    const votes=Array.from(list,()=>[]),options={...inputs,prior:undefined};
    let count=0;
    for(const works of peers){
      // Several works in one room cannot manufacture corroboration.
      // Conflicting trends in that room cancel its entire vote.
      const choices=new Map();
      for(const {predict,work} of works){
        const trial=predict(list,options);
        const pick=trend(trial);
        if(pick===null)continue;
        if(!choices.has(pick))choices.set(pick,[]);
        choices.get(pick).push({work,content:trial.decision==='preference'});
      }
      if(choices.size!==1)continue;
      const [[pick,contributors]]=choices;
      votes[pick].push(contributors);
      count++;
    }
    const pick=votes.findIndex(rooms=>majority(rooms.length,count));
    if(pick<0||!corroborated(votes[pick],pick,count,list,options,comparable,build))return result;
    return {candidates:list,learned:pick,similar:null,decision:'shared',confidence:'limited'};
  };
}
