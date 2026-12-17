import { forecastValueKey } from './reminique-forecast-causes.mjs';

// These constraints live only for the current review. Learn from the
// exact four checks chosen before seeing the answers, never a later streak.
export function calibration(check,groups,works,assets,records){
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
    const stop=Math.min(...later.filter(r=>r.pattern===pattern&&r.outcome!==outcome).map(r=>r.at));
    actions.set(pattern,{mode:conflict?'hold':'weak',stop});
  }
  if(movement||actions.size)return {kind,setting,finished,until,works,assets,actions,shift:movement?positive:undefined};
}

function independent(rule,kind,owner,started,assets,links=[]){
  return rule.kind===kind&&started>rule.finished&&started<rule.until&&!rule.works.has(owner)&&
    !links.some(k=>rule.works.has(k))&&!assets.some(a=>rule.assets.has(a));
}

export function calibratedAction(rules,row){
  for(const rule of rules){
    const action=rule.actions.get(row.pattern);
    if(action&&row.started<action.stop&&rule.kind===row.kind&&forecastValueKey(row.owner,rule.setting)===row.value&&
      independent(rule,row.kind,row.owner,row.started,JSON.parse(row.assets),row.links))return action.mode;
  }
}

// A verified change can reduce confidence in extrapolating from nearby
// settings. It cannot create a prediction, reverse one or alter a fact.
export function calibratedForecast(estimate,rules,owner,now,value,at){
  if(!rules?.length||!['likely','risk'].includes(estimate?.direction))return estimate;
  const conflict=rules.some(rule=>rule.shift!==undefined&&rule.shift!==(estimate.direction==='likely')&&
    rule.setting===value&&independent(rule,now.kind,owner,at,now.assets??[]));
  return conflict?{...estimate,strength:'tentative',cautious:true,verifiedShift:true}:estimate;
}
