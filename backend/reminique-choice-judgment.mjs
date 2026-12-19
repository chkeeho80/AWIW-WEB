import { localDay } from '../shared/local-day.js';
import { changedPreference, choiceWindow, dayBatches, quietGap } from './reminique-choice-days.mjs';
import { choiceConfidence, frozenPick } from './reminique-choice-confidence.mjs';
import { predictChoice, predictBatches } from './reminique-choice-model.mjs';
import { imageProfile } from './reminique-choice-profiles.mjs';

// Default only for existing single-domain callers. The shared engine
// always passes the profile for the scoped history being evaluated.
export const contrastGroup=(candidates,profile=imageProfile)=>profile.classify(candidates);

// Fit only from still-eligible, independent picks. A long pause starts a new
// series for prediction without deleting history or rewriting earlier scores.
export function forecastChoice(candidates,rows,now,profile=imageProfile) {
  const features=x=>x.values.map(v=>v/profile.scale);
  const group=contrastGroup(candidates,profile),history=[];
  let next=now,lastActivity;
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i];
    if(row.candidates.length!==candidates.length)continue;
    lastActivity??=row.at;
    if(contrastGroup(row.candidates,profile)!==group)continue;
    if(next-row.at>=quietGap){
      if(!history.length)return {candidates,learned:null,similar:null,decision:'paused'};
      break;
    }
    history.push(row);
    next=row.at;
  }
  history.reverse();
  const options=candidates.map(features);
  const example=r=>({seq:r.seq,at:r.at,pick:r.pick,options:r.candidates.map(features)});
  const dayWinner=batch=>predictBatches(options,[batch],true).learned;
  // Reactivate a past choice only when both the learned direction and
  // the closest examples agree on which day was the exception.
  const corroborated=batch=>{
    const {learned,similar}=predictBatches(options,[batch.map(example)],true);
    return learned===similar?learned:null;
  };
  const {daily,batches:eligible,restored}=choiceWindow(history,now,corroborated,lastActivity);
  // Preserve a blind forecast for later accuracy checks, without ever
  // surfacing it as a hint, a pairing decision or a long-term trend.
  if(!daily&&!eligible.length&&history.length){
    const blind=predictBatches(options,dayBatches(history).map(batch=>batch.map(example)),true);
    return {candidates,...blind,decision:'learning'};
  }
  if(!eligible.length)return {candidates,learned:null,similar:null,decision:history.length?'paused':'none'};
  const batches=eligible.map(batch=>batch.map(example));
  const change=daily&&changedPreference(eligible,corroborated);
  const fit=change?.from?batches.slice(change.from):batches;
  const forecast=predictBatches(options,fit,daily);
  let decision=judgeChoice(candidates,forecast,eligible.flat(),daily,profile);
  if(change?.blocked)decision='shifting';
  else if(change){
    // Check that the two predictors were already trustworthy on the
    // earlier run. Do not grade the new fit on its own training choices.
    const prior=batches.slice(0,change.from);
    const old=predictBatches(options,prior,true);
    if(forecast.learned!==change.current||forecast.similar!==change.current)decision='shifting';
    else if(old.learned===change.previous&&
      judgeChoice(candidates,old,eligible.slice(0,change.from).flat(),true,profile)==='agree')decision='agree';
  }
  if(daily&&forecast.learned!==null){
    const last=batches.flat().slice(-2).map(e=>predictChoice(options,[e]).learned);
    if(last[0]!==null&&last[0]===last[1]&&last[0]!==forecast.learned)decision='shifting';
  }
  const trial={candidates,...forecast,decision};
  const pick=choiceOf(trial);
  // Neither a short run nor a return after a break may surface a
  // winner that contradicts the days used to justify it.
  if(daily&&pick!==null){
    if((restored!==undefined&&restored!==pick)||
       (batches.length<5&&batches.some(batch=>dayWinner(batch)!==pick)))return {...trial,decision:'weak'};
  }
  if(pick!==null){
    const scope=change?.from?eligible.slice(change.from):eligible;
    const consistent=!daily||batches.slice(-2).every(batch=>{
      const local=predictBatches(options,[batch],true);
      return (decision==='similar'?local.similar:local.learned)===pick;
    });
    trial.confidence=choiceConfidence(scope.flat(),decision,candidates.length,consistent,restored,candidates[pick].id);
    if(!daily)trial.validDay=localDay(now);
    if(trial.confidence==='review')return trial;
  }
  if(restored===undefined&&daily&&batches.length>=5&&pick!==null&&batches.slice(-3).every(batch=>dayWinner(batch)===pick)){
    trial.trendSeq=batches.at(-3)[0].seq;
  }
  return trial;
}

const byContent=row=>row.decision==='preference'||row.decision==='uncertain';

function situation({learned,similar}) {
  if(learned===null)return similar===null?'none':'similar';
  if(similar===null)return 'learned';
  return learned===similar?'agree':'split';
}

// Both predictors can be good when they agree and poor when they disagree.
// Compare them on exactly the same past trials, including misses by both.
// The current selection is deliberately not an argument to this function.
export function judgeChoice(candidates,{learned,similar},history,daily=false,profile) {
  const kind=situation({learned,similar});
  if(kind==='none')return 'none';
  const group=contrastGroup(candidates,profile),n=candidates.length;
  const decay=2**(-1/8); // halve the influence of a result after eight comparable choices
  const comparable=history.filter(row=>!byContent(row)&&row.candidates.length===n&&kind===situation(row)&&group===contrastGroup(row.candidates,profile));
  if(comparable.length<4)return 'learning';
  // A long session should not decide which predictor to trust, either.
  const batches=daily?dayBatches(comparable):comparable.map(r=>[r]);
  if(daily&&batches.length<3)return 'learning';
  const positions=Array(n).fill(0);
  let weight=1,total=0,model=0,nearest=0;
  for(const batch of batches.reverse()){
    total+=weight;
    for(const row of batch){
      const share=weight/batch.length;
      positions[row.pick]+=share;
      if(row.pick===row.learned)model+=share;
      if(row.pick===row.similar)nearest+=share;
    }
    weight*=decay;
  }
  // Require more than one weighted hit over chance. If the predictors
  // disagree without a clear winner, keep that specific reason for holding.
  const best=Math.max(model,nearest);
  if(best<=total/n+1)return 'weak';
  if(kind==='split'&&Math.abs(model-nearest)<=1)return 'close';
  // A fixed slot can look like a preference in any display order.
  if(best<=Math.max(...positions)+1)return 'weak';
  if(kind==='agree')return 'agree';
  return model>nearest?'learned':'similar';
}

export const choiceOf=row=>row.confidence==='review'?null:frozenPick(row);

export function choiceScore(rows,prediction) {
  let attempts=0,hits=0,first=0;
  for(const row of rows){
    const guess=prediction(row);
    if(guess==null)continue;
    attempts++;
    if(guess===row.pick)hits++;
    if(row.pick===0)first++;
  }
  return {attempts,hits,first};
}

// Legacy rows inform future decisions, but cannot earn retrospective credit.
export function judgmentReport(rows,profile) {
  const recorded=rows.filter(row=>row.decision!=null);
  const score=choiceScore(recorded,choiceOf);
  const shared=choiceScore(recorded,r=>r.decision==='shared'?choiceOf(r):null);
  const contextHeld=recorded.filter(row=>row.decision==='context').length;
  if(contextHeld)score.contextHeld=contextHeld;
  const meaningHeld=recorded.filter(row=>row.decision==='meaning').length;
  if(meaningHeld)score.meaningHeld=meaningHeld;
  if(shared.attempts)score.shared={attempts:shared.attempts,hits:shared.hits};
  const groups=new Map(),calibration={};
  for(const row of recorded){
    if(row.confidence&&frozenPick(row)!==null){
      const entry=calibration[row.confidence]??={attempts:0,hits:0};
      entry.attempts++;
      if(frozenPick(row)===row.pick)entry.hits++;
    }
    const group=byContent(row)?'content':contrastGroup(row.candidates,profile),size=row.candidates.length;
    const key=group+':'+size;
    if(!groups.has(key))groups.set(key,{group,size,items:[]});
    groups.get(key).items.push(row);
  }
  const contexts=Array.from(groups.values(),({group,size,items})=>{
    const last=items.at(-1),guess=choiceOf(last),result=choiceScore(items,choiceOf);
    const dates=new Set(items.filter(r=>Number.isFinite(r.at)).map(r=>localDay(r.at)));
    return {group,size,...(dates.size?{days:dates.size}:{}),...result,held:items.length-result.attempts,decision:last.confidence==='review'?'review':last.decision,
      correct:guess===null?null:guess===last.pick};
  });
  return {...score,held:recorded.length-score.attempts,contexts,...(Object.keys(calibration).length?{calibration}:{})};
}
