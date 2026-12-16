// Each choice contributes one update, independent of the number of alternatives.
// Refit from allowed examples so a withdrawn comparison leaves no learned state.
export function predictChoice(candidates, examples) {
  const size=candidates[0].length;
  const weights=new Float64Array(size);
  const score=x=>x.reduce((s,v,i)=>s+v*weights[i],0);
  const distance=(x,y)=>x.reduce((s,v,i)=>s+(v-y[i])**2,0);
  const chosen=[],others=[];
  for (const {options,pick} of examples) {
    const winner=options[pick],step=new Float64Array(size);
    chosen.push(winner);
    for (const option of options) {
      if (option===winner) continue;
      others.push(option);
      const p=1/(1+Math.exp(score(winner)-score(option)));
      for (let i=0;i<size;i++) step[i]+=p*(winner[i]-option[i]);
    }
    for (let i=0;i<size;i++) weights[i]=.95*weights[i]+.5*step[i]/(options.length-1);
  }
  const top=values=>{
    const best=Math.max(...values),index=values.indexOf(best);
    return values.some((v,i)=>i!==index && best-v<1e-6) ? null : index;
  };
  const nearest=(x,xs)=>Math.min(...xs.map(y=>distance(x,y)));
  return {
    learned:top(candidates.map(score)),
    similar:examples.length ? top(candidates.map(x=>nearest(x,others)-nearest(x,chosen))) : null,
  };
}
