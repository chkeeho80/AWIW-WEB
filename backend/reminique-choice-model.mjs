// Each independent comparison contributes one step until there is enough
// history to average the gradients within a day. No state survives a refit.
export function predictChoice(candidates, examples) {
  return predictBatches(candidates,examples.map(example=>[example]));
}

export function predictBatches(candidates,batches,daily=false) {
  const size=candidates[0].length;
  const weights=new Float64Array(size);
  const score=x=>x.reduce((s,v,i)=>s+v*weights[i],0);
  const distance=(x,y)=>x.reduce((s,v,i)=>s+(v-y[i])**2,0);
  const chosen=[],others=[];
  for (const [index,batch] of batches.entries()) {
    const step=new Float64Array(size);
    // A much older near-duplicate must not permanently own the nearest match.
    const recent=!daily||index>=batches.length-3;
    for(const {options,pick} of batch){
      const winner=options[pick];
      if(recent)chosen.push(winner);
      for (const option of options) {
        if (option===winner) continue;
        if(recent)others.push(option);
        const p=1/(1+Math.exp(score(winner)-score(option)));
        for (let i=0;i<size;i++) step[i]+=p*(winner[i]-option[i])/(options.length-1);
      }
    }
    // Halve older evidence every eight active days or two calendar weeks.
    const gap=daily&&index?(batch[0].at-batches[index-1][0].at)/86400000:0;
    const decay=daily?2**-Math.max(1/8,gap/14):.95;
    const rate=(daily ? .25 : .5)/batch.length;
    for (let i=0;i<size;i++) weights[i]=decay*weights[i]+rate*step[i];
  }
  const top=values=>{
    const best=Math.max(...values),index=values.indexOf(best);
    return values.some((v,i)=>i!==index && best-v<1e-6) ? null : index;
  };
  const nearest=(x,xs)=>Math.min(...xs.map(y=>distance(x,y)));
  return {
    learned:top(candidates.map(score)),
    similar:chosen.length ? top(candidates.map(x=>nearest(x,others)-nearest(x,chosen))) : null,
  };
}
