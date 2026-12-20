import { firstRecalled } from '../shared/reminique-recall-order.js';
// Repetition is observed only on a successful use, never on a read, a
// suggestion, a model response alone or an assistant-initiated dream.
const day=86400000;
const lifetime={trial:30,remedy:30,solution:30,pending:30,note:60,plan:90};
const maxUses=7;
// A coarse SQL cutoff only. Allow for calendar boundaries and daylight saving.
// recallOf still makes the final per-kind decision using local days.
export const earliestRecall=now=>now-(Math.max(...Object.values(lifetime))+(maxUses-1)*30+2)*day;
const dayNumber=at=>{
  const d=new Date(at);
  return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/day;
};
export function reinforced(uses,created,at){
  const stamps=uses?.length?uses:[created];
  if(at<=stamps.at(-1)||dayNumber(at)===dayNumber(stamps.at(-1)))return stamps;
  return [...stamps,at].slice(-maxUses);
}

export function recallOf(row,uses,mode='auto',now=Date.now()){
  if(!Object.hasOwn(lifetime,row.kind)||row.past)return;
  const stamps=uses?.length?uses:[row.at];
  const lastAt=stamps.at(-1);
  const age=Math.max(0,dayNumber(now)-dayNumber(lastAt));
  const days=stamps.length;
  const span=lifetime[row.kind]+(days-1)*30;
  // A short-lived boost from a new note cannot displace a well used idea
  // forever. Rank only orders eligible memories. It grants no permissions.
  const strength=(1+(days-1)*.6)*Math.pow(.2,age/span);
  const level=mode==='rest'?'rest':mode==='hold'?'held':age>=span?'faint':
    days>=3&&strength>=1.25?'clear':'near';
  const rank=level==='held'?10000:level==='rest'?-2:level==='faint'?-1:Math.round(strength*1000);
  return {mode,level,days,lastAt,rank};
}

// Journal entries are newest first. Count consecutive, identical reports
// once per local day for recall only. Derive the window from surviving rows
// so editing or forgetting a report cannot leave an extra day behind.
export function reportDays(now){
  const runs=new Map();
  return (row,step,uses,priority)=>{
    if(!step?.key)return;
    const key=JSON.stringify([row.workKey,step.key]);
    const run=runs.get(key);
    if(!row.past){
      runs.set(key,{row,days:uses?.length?[...uses]:[row.at]});
      return;
    }
    if(!run)return;
    const latest=run.row;
    if(row.text!==latest.text||row.kind!==latest.kind||row.area!==latest.area||priority==='rest'){
      runs.delete(key);
      return;
    }
    const days=run.days;
    if(days.length>=maxUses)return;
    const before=days.length;
    // Legacy entries can already contain a bounded list of use days.
    const stamps=uses?.length?uses:[row.at];
    for(let i=stamps.length-1;i>=0&&days.length<maxUses;i--){
      if(dayNumber(stamps[i])<dayNumber(days[0]))days.unshift(stamps[i]);
    }
    if(days.length!==before)latest.recall=recallOf(latest,days,latest.recall.mode,now);
  };
}

// A dream picks its work and other media as before. Only change the order
// between journal entries in the same work. Never pass ranks to the model.
export function orderForDream(rows){
  const scopes=new Map();
  for(const row of rows){
    if(!row.recall)continue;
    if(!scopes.has(row.scope))scopes.set(row.scope,[]);
    scopes.get(row.scope).push(row);
  }
  for(const group of scopes.values())group.sort((a,b)=>firstRecalled(b,a));
  return rows.map(row=>row.recall?scopes.get(row.scope).pop():row);
}
