import { guidedChoice as assisted } from './reminique-choice-origin.mjs';
import { conflictsWithRequest, matchingChoices, returningChoices, requestConflict } from './reminique-choice-applicability.mjs';
import { contextForecast } from './reminique-choice-context.mjs';
import { choicePredictor, previewCheck } from './reminique-choice-adjustment.mjs';
import { choiceOf, choiceScore, judgmentReport } from './reminique-choice-judgment.mjs';
import { choiceHypotheses } from './reminique-choice-hypotheses.mjs';
import { reviewSummary } from './reminique-choice-review.mjs';
import { localDay } from './reminique-choice-days.mjs';

const positive=n=>Number.isSafeInteger(n)&&n>0;
const name=x=>typeof x==='string'&&x.trim().length>0;
const position=(i,n)=>Number.isInteger(i)&&i>=0&&i<n;
function vector(v,width){
  if(!(Array.isArray(v)||v instanceof Float32Array)||v.length!==width)return false;
  for(const x of v)if(!Number.isFinite(x))return false;
  return true;
}
const lifetime=90*86400000,limit=200;

// The source verifies permissions, revisions and exposure before every use.
// Never persist a fitted model. Rebuild it from one bounded journal snapshot.
// A domain owns its measurements, units and comparison groups. Optional
// embeddings and second measurements must come from the same active encoder.
export function createChoiceEngine({domain,schema,width,scale=1,classify,embeddingSize=0}){
  if(!name(domain)||!name(schema)||!positive(width)||!(Number.isFinite(scale)&&scale>0)||
     typeof classify!=='function'||(embeddingSize!==0&&!positive(embeddingSize)))throw new TypeError('Invalid choice profile');
  const profile={scale,classify};
  const scope=Object.freeze({domain,schema});
  const issued=new WeakMap();
  const eligible=list=>Array.isArray(list)&&list.length>=2&&list.length<=6&&
    Array.from(list).every(c=>name(c?.id)&&vector(c.values,width))&&new Set(list.map(c=>c.id)).size===list.length;
  const complete=(matrix,n)=>embeddingSize>0&&Array.isArray(matrix)&&matrix.length===n&&
    Array.from(matrix).every(v=>vector(v,embeddingSize));
  const expired=(trial,now)=>trial.validDay!==undefined&&trial.validDay!==localDay(now);

  function history(journal,now){
    const records=[];
    const seen=new Set();
    // Filter before applying the limit. A different domain must not push
    // valid records out of the window or inherit their sequence numbers.
    for(const r of journal){
      if(r?.domain!==domain||r.schema!==schema||!positive(r.seq)||!Number.isFinite(r.at)||
         !(r.at>now-lifetime&&r.at<=now)||!eligible(r.candidates))continue;
      const n=r.candidates.length;
      if(!position(r.pick,n)||[r.learned,r.similar,r.alternative].some(i=>i!=null&&!position(i,n)))continue;
      if(seen.has(r.seq))continue;
      seen.add(r.seq);
      records.push(r);
    }
    const rows=[],guided=[],directed=[];
    for(const r of records.sort((a,b)=>a.seq-b.seq).slice(-limit)){
      if(assisted(r)){guided.push(r);continue;}
      if(r.decision==='intent'){directed.push(r);continue;}
      const n=r.candidates.length;
      const semantic=complete(r.semantic,n)?r.semantic:undefined;
      const reference=semantic&&complete(r.reference,n)?r.reference:undefined;
      rows.push({...r,semantic,reference});
    }
    return {rows,guided,directed};
  }

  // Prepare one independent fit per room, reused for candidate combinations.
  function estimator(rows,now,lookup,requestHistory=rows){
    const requests=requestHistory.filter(r=>r.requestTurn!==undefined);
    let basic,content;
    return (list,{vectors,reference,prior})=>{
      const localPrior=prior?.decision==='shared'?undefined:prior;
      if(localPrior?.decision==='context'||localPrior?.decision==='meaning')return localPrior;
      if(!localPrior)basic??=choicePredictor(rows,now,false,rows,profile);
      const preview=localPrior??basic(list);
      let result=preview;
      if(complete(vectors,list.length)){
        if(!content){
          const fit=rows.map(r=>{
            if(r.semantic)return r;
            const extra=lookup?.(r.candidates);
            return complete(extra,r.candidates.length)?{...r,semantic:extra,decision:undefined}:r;
          });
          content=choicePredictor(fit,now,true,rows,profile);
        }
        const check=complete(reference,list.length)?reference:undefined;
        const choice=content(list,vectors,preview,check);
        if(choice){
          result={candidates:list,...choice};
          // Only an independent estimate frozen before selection can be
          // credited later. Never manufacture one from a later measurement.
          if(localPrior){
            const alternative=previewCheck(localPrior);
            if(alternative!==null){
              result.alternative=alternative;
              result.alternativeDay=localPrior.validDay;
            }
          }
        }
      }
      if(requests.length>=2&&conflictsWithRequest(requests,list,choiceOf(result),now,profile)){
        return {candidates:list,decision:'context',learned:null,similar:null};
      }
      return result;
    };
  }

  function predictor(journal,now,lookup,owner,purpose=0){
    const {rows}=history(journal,now);
    function model(group){
      const base=estimator(group,now,lookup);
      // Only this room can condition on a familiar work. Preserve the full
      // local request veto even when the fit uses fewer comparisons.
      if(!owner||group[0]?.owner!==owner)return base;
      return (list,inputs)=>{
        const relevant=matchingChoices(group,list,now,profile);
        const predict=relevant?estimator(relevant,now,lookup,group):base;
        const result=predict(list,inputs);
        // A return may resolve an undecided local comparison. Never
        // override a decision, a request veto or a confidence hold.
        if(result.confidence==='review'||!['weak','uncertain','shifting','learning','close'].includes(result.decision))return result;
        const recall=returningChoices(group,list,now,profile);
        if(!recall)return result;
        const {earlier,current,expected}=recall;
        const candidate=estimator([...earlier,...current],now,lookup,group)(list,inputs);
        if(choiceOf(candidate)!==expected||candidate.validDay!==undefined||
           (result.decision==='uncertain'&&candidate.decision!=='preference'))return result;
        const proved=earlier.filter(r=>r.decision===candidate.decision&&choiceOf(r)===r.pick);
        if(new Set(proved.map(r=>localDay(r.at))).size<2)return result;
        // Prior hits justify trying this fit, not transferring trust.
        return {...candidate,recalled:true,trendSeq:0,confidence:'limited'};
      };
    }
    const predict=contextForecast(rows,owner,profile,model,purpose);
    return (list,{vectors,reference,prior}={})=>{
      if(!eligible(list)||!Number.isFinite(now))return;
      // Bind an optional second pass to the original positions and measurements.
      // Once settled or replaced, the old forecast can never be scored again.
      const binding=issued.get(prior);
      if(prior!==undefined&&(!binding||binding.owner!==owner||binding.purpose!==purpose||
         binding.now>now||expired(prior,now)||
         prior.candidates.length!==list.length||list.some(({id,version,values},i)=>{
           const old=prior.candidates[i];
           return old.id!==id||old.version!==version||values.some((x,k)=>x!==old.values[k]);
         })))return;
      const result=predict(list,{vectors,reference,prior});
      const candidates=prior?.candidates??Object.freeze(list.map(({id,version,values})=>
        Object.freeze({id,...(version!==undefined?{version}:{}),values:Object.freeze([...values])})));
      if(result.review){
        Object.freeze(result.review.support);
        Object.freeze(result.review);
      }
      const trial=Object.freeze({...scope,...result,candidates});
      if(prior)issued.delete(prior);
      issued.set(trial,{now,owner,purpose});
      return trial;
    };
  }

  // The encoder can only withdraw a live prediction that already
  // conflicts with independent evidence. It never sees the candidates.
  function requestGuard(trial,rows,now){
    const binding=issued.get(trial);
    if(!binding||!binding.owner||!Number.isFinite(now)||now<binding.now||expired(trial,now))return;
    const local=history(rows,now).rows.filter(r=>r.owner===binding.owner&&(r.purpose??0)===binding.purpose);
    const forecast=choiceOf(trial);
    const conflict=requestConflict(local,trial.candidates,forecast,now,profile);
    if(!conflict)return;
    const hold=()=>{
      if(issued.get(trial)!==binding)return;
      const held=Object.freeze({...scope,candidates:trial.candidates,decision:'meaning',learned:null,similar:null});
      issued.delete(trial);
      issued.set(held,binding);
      return held;
    };
    // Retain the two possible directions privately for later scoring.
    return Object.freeze(Object.assign(hold,{forecast,...conflict}));
  }

  // Consume an actual forecast exactly once. A revealed choice is logged
  // separately. A stale, unrevealed guess earns no retrospective credit.
  function settle(trial,pick,now,revealed=false){
    if(!issued.has(trial)||!position(pick,trial.candidates.length)||!Number.isFinite(now)||now<issued.get(trial).now)return;
    issued.delete(trial);
    if(!revealed&&expired(trial,now)){
      const decision=trial.decision==='preference'?'uncertain':'paused';
      return {...scope,candidates:trial.candidates,pick,decision,learned:null,similar:null};
    }
    const decision=revealed?(choiceOf(trial)===pick?'followed':'other'):trial.decision;
    const row={...trial,pick,decision};
    if(assisted(row)||row.alternativeDay!==undefined&&row.alternativeDay!==localDay(now))delete row.alternative;
    if(assisted(row)){delete row.recalled;delete row.review;delete row.confidence;}
    return row;
  }

  function report(journal,now){
    const {rows,guided,directed}=history(journal,now);
    const judgment=judgmentReport(rows,profile);
    const data={total:rows.length,learned:choiceScore(rows,r=>r.decision==='shared'?null:r.learned),
      similar:choiceScore(rows,r=>r.similar),judgment,
      guided:{total:guided.length,chosen:guided.filter(r=>r.decision==='followed').length}};
    if(directed.length)data.directed=directed.length;
    const review=reviewSummary(rows);
    if(review)data.review=review;
    if(judgment.attempts>judgment.hits)data.hypotheses=choiceHypotheses(rows,profile);
    return data;
  }
  return Object.freeze({scope,lifetime,limit,predictor,requestGuard,settle,report,expired});
}
