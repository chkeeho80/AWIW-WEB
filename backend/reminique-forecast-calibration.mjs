import { localDay } from '../shared/local-day.js';
import { forecastValueKey } from './reminique-forecast-causes.mjs';


// Verification and recovery use the same independence test. Copy the
// exclusions for each decision so a preview cannot consume another vote.
export function ratingScope(seed={}){
  const days=new Set(seed.days),works=new Set(seed.works),assets=new Set(seed.assets);
  function remember(r){
    days.add(localDay(r.observed));
    days.add(localDay(r.firstRated));
    works.add(r.owner);
    for(const key of r.links)works.add(key);
    for(const asset of r.assets)assets.add(asset);
  }
  function take(r,after){
    if(!(r.started>after&&r.observed>r.started&&r.firstRated>r.observed&&r.at>=r.firstRated)||
      days.has(localDay(r.observed))||days.has(localDay(r.firstRated))||works.has(r.owner)||
      r.links.some(k=>works.has(k))||r.assets.some(a=>assets.has(a)))return false;
    remember(r);
    return true;
  }
  return {days,works,assets,remember,take};
}

// These constraints live only for the current review. Learn from the
// exact four checks chosen before seeing the answers, never a later streak.
export function calibration(check,groups,works,assets,records,days){
  if(!['supported','challenged'].includes(check.state))return;
  const {kind,cause,state,positive}=check;
  const verified=groups.flat();
  const {setting}=verified[0];
  const finished=Math.max(...verified.map(r=>r.at));
  const checkedAt=Math.max(...verified.map(r=>r.firstRated));
  // Correcting an old answer must not erase newer counterexamples.
  const later=records.filter(r=>r.kind===kind&&r.setting===setting&&r.at>checkedAt&&!verified.includes(r));
  const movement=cause==='movement'&&state==='supported';
  // Only future choices are affected by later counterexamples. A direct
  // grade without a reuse event can contradict a change, not a specific cue.
  const until=movement?Math.min(...later.filter(r=>(r.outcome==='worked')!==positive).map(r=>r.at)):Infinity;
  const actions=new Map();
  for(const [i,group] of groups.entries()){
    // A challenge concerns only the action contradicted twice.
    if(state==='challenged'&&check.samples[i].supporting!==0)continue;
    const {pattern,outcome}=group[0];
    const conflict=(outcome==='worked')!==(pattern!=='changed');
    if(!conflict&&(state!=='challenged'||pattern!=='repeated'))continue;
    const feedback=later.filter(r=>r.pattern===pattern);
    if(pattern==='repeated'){
      // Only repeated reuse could otherwise jump straight back to strong.
      actions.set(pattern,{mode:conflict?'hold':'weak',feedback});
    }else{
      const stop=Math.min(until,...feedback.filter(r=>r.outcome!==outcome).map(r=>r.at));
      actions.set(pattern,{mode:'hold',stop});
    }
  }
  if(movement||actions.size)return {kind,setting,finished,until,works,assets,days,actions,shift:movement?positive:undefined};
}

function independent(rule,kind,owner,started,assets,links=[]){
  return rule.kind===kind&&started>rule.finished&&!rule.works.has(owner)&&
    !links.some(k=>rule.works.has(k))&&!assets.some(a=>rule.assets.has(a));
}

// The original check stays frozen. Rebuild trust only from newer, visible
// ratings of this action, in first-report order. A correction is one vote.
function repeatedConfidence(rule,action,row,assets){
  const scope=ratingScope(rule);
  scope.works.add(row.owner);
  for(const key of row.links)scope.works.add(key);
  for(const asset of assets)scope.assets.add(asset);
  let mode=action.mode,agreements=0;
  for(const r of action.feedback){
    if(r.at>=row.started||!scope.take(r,rule.finished))continue;
    if(r.outcome==='worked'){
      agreements++;
      mode=agreements>=2?'recovered':'weak';
    }else{
      agreements=0;
      mode='hold';
    }
  }
  return mode;
}

export function calibratedAction(rules,row){
  for(const rule of rules){
    const action=rule.actions.get(row.pattern);
    if(!action||rule.kind!==row.kind||forecastValueKey(row.owner,rule.setting)!==row.value)continue;
    const assets=JSON.parse(row.assets);
    if(!independent(rule,row.kind,row.owner,row.started,assets,row.links))continue;
    if(action.feedback)return repeatedConfidence(rule,action,row,assets);
    if(row.started<action.stop)return action.mode;
  }
}

// A verified change can reduce confidence in extrapolating from nearby
// settings. It cannot create a prediction, reverse one or alter a fact.
export function calibratedForecast(estimate,rules,owner,now,value,at){
  if(!rules?.length||!['likely','risk'].includes(estimate?.direction))return estimate;
  const conflict=rules.some(rule=>rule.shift!==undefined&&rule.shift!==(estimate.direction==='likely')&&
    at<rule.until&&rule.setting===value&&independent(rule,now.kind,owner,at,now.assets??[]));
  return conflict?{...estimate,strength:'tentative',cautious:true,verifiedShift:true}:estimate;
}
