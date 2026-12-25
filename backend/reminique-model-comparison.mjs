import { receiptKey } from './reminique-keys.mjs';
import { verifyMeaning } from './reminique-creation-meaning.mjs';

// Internal evaluation only. Use isolated knowledge sources or an explicitly
// authorized advisor. No route, model activation, feedback or training writes.
export function searchTrial(source) {
  return {role:'embedding',key:source.model,async run({text,examples,scenes},signal){
    let scores;
    const pick=await verifyMeaning({text,examples,scenes},{
      current:source.current,
      compareExamples:async(...args)=>scores=await source.compareExamples(...args),
    },signal);
    if(!source.current()||!Array.isArray(scores)||scores.length!==scenes.length||
       !Array.from(scores).every(n=>Number.isFinite(n)&&Math.abs(n)<=1))throw Error('Invalid search');
    const ranked=scenes.map((id,i)=>({id,score:scores[i]})).sort((a,b)=>b.score-a.score);
    return {pick:pick??0,top:ranked.slice(0,2).map(row=>row.id)};
  }};
}

export function decisionTrial(option,valid) {
  if(!option.identified||option.adapter.descriptor.role!=='decision'||typeof valid!=='function')
    throw Error('Unverified reviewer');
  return {role:'decision',key:option.adapter.key,async run(question,signal){
    if(!await valid())throw Error('Review unavailable');
    const pick=await option.adapter.decide(option,question,valid,signal);
    if(!await valid())throw Error('Review expired');
    return {pick};
  }};
}

const decisions=['S','D','U'];
const positive=n=>Number.isSafeInteger(n)&&n>0;
const text=s=>typeof s==='string'&&s.trim().length>0;
const validTime=n=>Number.isFinite(n)&&n>=0;

function prepare(rows,search){
  const ids=new Set();
  if(!Array.isArray(rows)||!rows.length)throw Error('Empty evaluation');
  return Array.from(rows,({id,kind,label,text:current,prior,examples,scenes})=>{
    if(!positive(id)||ids.has(id)||!['image','video','music','voice','sfx'].includes(kind)||!text(current))
      throw Error('Invalid evaluation case');
    ids.add(id);
    if(search){
      if(!(positive(label)||label===0)||!Array.isArray(scenes)||!scenes.length||scenes.length>5||
         !Array.from(scenes).every(positive)||new Set(scenes).size!==scenes.length||
         !Array.isArray(examples)||examples.length!==scenes.length||!Array.from(examples).every(text))
        throw Error('Invalid candidates');
    }else if(!text(prior)||!decisions.includes(label))throw Error('Invalid decision case');
    const input=search?{text:current,examples:Object.freeze([...examples]),scenes:Object.freeze([...scenes])}:{prior,current};
    return {id,kind,label,input:Object.freeze(input)};
  });
}

function summary(results){
  const times=results.map(x=>x.ms).filter(validTime).sort((a,b)=>a-b);
  const count=key=>results.filter(x=>x[key]).length;
  const correct=count('correct'),n=times.length;
  return {total:results.length,correct,accuracy:correct/results.length,wrong:count('wrong'),
    falseLinks:count('falseLink'),missed:count('missed'),abstained:count('abstained'),failed:count('failed'),
    missingSource:count('missingSource'),outsideTopTwo:count('outsideTopTwo'),
    timed:n,medianMs:n?(times[(n-1)>>1]+times[n>>1])/2:null,p95Ms:n?times[Math.ceil(.95*n)-1]:null};
}

export async function compareModels(baseline,candidate,rows,{signal,timeoutMs=30000,replay=false}={}){
  const models=[baseline,candidate],role=baseline.role,search=role==='embedding';
  if(!['embedding','decision'].includes(role)||candidate.role!==role||baseline.key===candidate.key||
     models.some(m=>!text(m.key)||typeof m.run!=='function')||!positive(timeoutMs)||timeoutMs>2147483647)
    throw Error('Invalid comparison');
  const cases=prepare(rows,search),suite=receiptKey(['compare-v1',role,cases]);
  async function measure(model,{input,label,id}){
    signal?.throwIfAborted();
    const timer=AbortSignal.timeout(timeoutMs);
    const job=signal?AbortSignal.any([signal,timer]):timer;
    const start=performance.now();
    try{
      // Await cleanup even on cancellation. Do not overlap two model runs.
      const {pick,top,elapsed}=await model.run(input,job);
      job.throwIfAborted();
      const ms=replay?elapsed:performance.now()-start;
      if(!(replay&&ms===null)&&!validTime(ms))throw Error('Invalid timing');
      if(search){
        if(!Array.isArray(top)||top.length!==Math.min(2,input.scenes.length)||new Set(top).size!==top.length||
           !Array.from(top).every(x=>input.scenes.includes(x))||(pick!==0&&!top.includes(pick)))throw Error('Invalid result');
      }else if(!decisions.includes(pick))throw Error('Invalid decision');
      const correct=pick===label,abstained=pick===(search?0:'U');
      const missingSource=search&&label!==0&&!input.scenes.includes(label);
      return {id,pick,correct,abstained,wrong:!correct&&!abstained,missed:!correct&&abstained,ms,
        falseLink:!correct&&(search?pick!==0:pick==='S'),missingSource,outsideTopTwo:search&&label!==0&&!missingSource&&!top.includes(label)};
    }catch{
      signal?.throwIfAborted();
      return {id,failed:timer.aborted?'timeout':'unavailable',ms:null};
    }
  }
  const a=[],b=[];
  for(const [i,row] of cases.entries()){
    // Alternate first position to distribute warm-up and load effects.
    for(const index of [i%2,1-i%2]) (index?b:a).push(await measure(models[index],row));
  }
  const back=await measure(baseline,cases[0]);
  const repeatMatched=!back.failed&&back.pick===a[0].pick;
  const select=rule=>cases.filter((_,i)=>rule(a[i],b[i])).map(c=>c.id);
  const regressions=select((x,y)=>x.correct&&!y.correct);
  const gains=select((x,y)=>!x.correct&&y.correct);
  const newWrong=select((x,y)=>!x.wrong&&y.wrong);
  const newFalseLinks=select((x,y)=>!x.falseLink&&y.falseLink);
  const groups=[...new Set(cases.map(c=>c.kind))];
  const report=(model,results)=>({key:model.key,...summary(results),
    byKind:Object.fromEntries(groups.map(k=>[k,summary(results.filter((_,i)=>cases[i].kind===k))])),
    issues:results.filter(x=>!x.correct)});
  const before=report(baseline,a),after=report(candidate,b);
  const status=before.failed||after.failed||!repeatMatched?'incomplete':
    newFalseLinks.length||newWrong.length||regressions.length?'review':gains.length?'improved':'unchanged';
  const paired=a.map((x,i)=>validTime(x.ms)&&validTime(b[i].ms)?b[i].ms-x.ms:null).filter(Number.isFinite);
  const timing={pairs:paired.length,meanDeltaMs:paired.length?paired.reduce((sum,n)=>sum+n,0)/paired.length:null};
  return {suite,role,replay,timing,before,after,gains,regressions,newWrong,newFalseLinks,repeatMatched,status};
}
