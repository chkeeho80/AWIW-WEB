import { localDay } from '../shared/local-day.js';
import { cardSetting } from '../shared/reminique-director-fields.js';

// Rows arrive newest first. Keep ambiguous days as gaps, not as links
// between the days on either side. Never use a later approval to explain
// a choice already made before that approval.
function timeline(rows,kind,field){
  const days=[];
  for(const row of rows){
    const date=localDay(row.at);
    if(days.at(-1)?.date===date){
      days.at(-1).row=null;
    }else days.push({date,row});
  }
  return days.map(({row},i)=>{
    if(!row||row.exposed||cardSetting(kind,field,row.value)===undefined)return {};
    const {value,project,result}=row;
    const entry={value,project};
    if(result&&result.steps.length<=12&&(!i||result.last<days[i-1].row?.at)){
      entry.actions=['made',...result.steps.slice().reverse()].join('/');
    }
    return entry;
  });
}

// The first match with enough evidence wins, even when it says to abstain.
// Never rescue a broken rule by falling back to a less specific context.
function predict(days,key){
  for(let length=Math.min(6,days.length-3);length>0;length--){
    const prefix=days.slice(0,length);
    if(prefix.some(day=>day[key]===undefined))continue;
    const matches=[];
    for(let i=0;i+length<days.length&&matches.length<8;i++){
      if(days[i].value!==undefined&&prefix.every((day,j)=>day[key]===days[i+j+1][key]))matches.push(days[i]);
    }
    if(matches.length<3)continue;
    // A single exception can lower support. Two fresh misses suspend
    // even a 6/8 majority. Three consistent new outcomes can replace it.
    const recent=matches.slice(0,3);
    const evidence=recent.every(r=>r.value===recent[0].value)?recent:matches;
    for(const candidate of new Set(matches.slice(0,2).map(r=>r.value))){
      const support=evidence.filter(r=>r.value===candidate);
      if(support.length>=3&&support.length*4>=evidence.length*3&&
          new Set(support.map(r=>r.project)).size>=2)return candidate;
    }
    return;
  }
}

// Newest first, one verdict per day. A mixed day interrupts a streak.
// Recompute from live grades so undo, withdrawal and expiry revoke penalties.
function reviewing(checks,method){
  const dates=new Map();
  for(const row of checks){
    const guess=row.guesses[method]??row.guesses[method+'Review'];
    if(guess===undefined)continue;
    const date=localDay(row.checked),hit=guess===row.value;
    if(!dates.has(date))dates.set(date,hit);
    else if(dates.get(date)!==hit)dates.set(date,null);
  }
  let last;
  for(const hit of dates.values()){
    if(hit!==null&&hit===last)return !hit;
    last=hit;
  }
  return false;
}

export function canvasOrderVotes(rows,kind,field,checks=[]){
  const votes={};
  if(rows.length<4)return votes;
  const days=timeline(rows,kind,field);
  for(const [method,key] of [['settingOrder','value'],['actionOrder','actions']]){
    const value=predict(days,key);
    if(value!==undefined)votes[reviewing(checks,method)?method+'Review':method]=value;
  }
  return votes;
}
