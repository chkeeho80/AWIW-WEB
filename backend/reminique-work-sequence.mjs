import { isResting } from '../shared/reminique-recall-order.js';
import { step, stepLabel, taskPhrase, workTarget } from '../shared/reminique-work-steps.js';

// Keep the compound plan in the existing "next" journal slot. A later
// standalone plan still replaces it. Only accept a fully understood chain.
const verbs=new Set(['하','만들','다듬','수정하','손보','넣','추가하','녹음하','편집하','촬영하','확인하','정리하','작업하','믹싱하','진행하','완성하','그리','맞추','입히','마무리하','뽑','조정하']);
const pairs=/^(.{1,26}?)(?:과|와|이랑|랑) (.{1,26}?) (?:사이에 (.+)|순서(?:를)? (?:바꾸자|바꿔 ?줘))$/;
const relative=/^(.{1,26}?) (전에|다음에|앞에|뒤에|후에) (.+)$/;
const move=/^(.{1,26}?)(?:을|를) (.{1,26}?) (앞|뒤)(?:으로|로) (?:옮기자|옮겨 ?줘|보내자)$/;
const remove=/^(.{1,26}?)(?:을|를|은|는) (?:작업 )?순서에서 (?:빼자|빼 ?줘|제외하자)$/;
const clean=text=>text.trim().replace(/[.!~ㅋㅎ ]+$/,'').replace(/\s+/g,' ');
function entry(text,last=true){
  const target=workTarget(text);
  if(!target||!target.rest.endsWith(last?'자':'고'))return;
  const verb=target.rest.slice(0,-1).replace(/^먼저 /,'');
  if(!verbs.has(verb))return;
  const {task}=target;
  return {...step('next',task,verb),verb,label:task+' '+verb+'기'};
}
function reference(text){
  const target=workTarget(text);
  if(target&&!target.rest)return step('next',target.task).key;
}
function valid(list){
  return list.length<=8&&list.every(Boolean)&&new Set(list.map(x=>x.key)).size===list.length;
}
const past={한:'하',만든:'만들',그린:'그리',다듬은:'다듬',넣은:'넣',뽑은:'뽑',맞춘:'맞추',손본:'손보',입힌:'입히'};
function parse(text,single=false){
  const line=clean(text).replace(/^(?:(?:이제|우리|다음엔|다음에는|다음에|우선|먼저|일단) ){0,3}/,'');
  // Verb endings carry the order. “B하기 전에 A하자” is A then B.
  const before=/^(.+?)기 전에 (.+)$/.exec(line);
  if(before){
    const reversed=[entry(before[2]),entry(before[1]+'자')];
    return valid(reversed)?reversed:undefined;
  }
  const parts=line.replace(/자[.!,] +그 ?다음(?:에|엔)? /g,'고 ')
    .replace(/(한|만든|그린|다듬은|넣은|뽑은|맞춘|손본|입힌) (?:뒤|후|다음)(?:에)? /g,(_,v)=>past[v]+'고 ')
    .split(/(?<=고)(?: 나서)?(?:,? (?:그 ?다음(?:에|엔)? |다음으로 |마지막으로 )?|,)/);
  if(parts.length>8||(!single&&parts.length<2))return;
  const list=parts.map((s,i)=>entry(s,i===parts.length-1));
  if(valid(list))return list;
}
// Restating the same partially completed order must not reset its start
// time, even with reversed word order or after changing rooms.
export function sameOrder(a,b){
  const left=parse(a),right=parse(b);
  return !!left&&left.length===right?.length&&left.every((x,i)=>x.key===right[i].key&&x.verb===right[i].verb);
}
function modification(line){
  // A required revision leaves the earlier delivery intact. It is a new
  // outstanding task, not a report that work on it has already started.
  const target=workTarget(line);
  if(target&&/^(?:다시 )?(?:수정|편집)해야 (?:해|돼)(?:요)?$/.test(target.rest)){
    const verb=target.rest.includes('편집')?'편집하자':'수정하자';
    return {op:'append',required:true,item:entry(taskPhrase(target.task,'을')+' '+verb)};
  }
  if(/^(?:남은 |이 )?(?:작업 순서|작업 계획|남은 계획)(?:은|는|을|를)? (?:전부 |모두 |다 )?취소(?:하자|할게|했어|해 ?줘)$/.test(line))return {op:'clear'};
  const drop=remove.exec(line);
  if(drop)return {op:'remove',a:reference(drop[1])};
  const swap=pairs.exec(line);
  if(swap)return {op:swap[3]?'between':'swap',a:reference(swap[1]),b:reference(swap[2]),item:swap[3]&&entry(swap[3])};
  const shift=move.exec(line);
  if(shift)return {op:'move',a:reference(shift[1]),b:reference(shift[2]),before:shift[3]==='앞'};
  const relativeTo=relative.exec(line);
  if(relativeTo)return {op:'insert',a:reference(relativeTo[1]),item:entry(relativeTo[3]),before:['전에','앞에'].includes(relativeTo[2])};
  const first=/^(.{1,26}?)(?:을|를|부터) (?:먼저 하자|맨 앞으로 옮기자)$/.exec(line);
  if(first)return {op:'first',a:reference(first[1])};
  const append=/^(?:(?:맨 )?마지막에|그 ?다음(?:에|엔)?) (.+)$/.exec(line);
  if(append)return {op:'append',item:entry(append[1])};
}
// The caller has already applied consent and content checks. Edits are
// transient requests, never persisted or applied to an arbitrary last work.
export function orderDecision(text){
  if(parse(text))return {kind:'plan',subject:'next',text};
  const edit=modification(clean(text));
  if(!edit)return;
  if(['between','swap','move'].includes(edit.op)&&(!edit.b||edit.a===edit.b))return;
  if(!['clear','append'].includes(edit.op)&&!edit.a)return;
  if(['between','insert','append'].includes(edit.op)&&!edit.item)return;
  return {kind:'plan',subject:'next',text,edit};
}

const projections=new WeakMap();
const matches=(item,event)=>event&&item.key===event.key&&(!item.action||!event.action||item.action===event.action);
const closed=type=>type==='completed'||type==='cancelled';
export const orderState=state=>state==='next'||state==='later'?'':state==='resumed'?'진행 중':stepLabel(state,ko=>ko);

// Only the current plan of each work needs replay. Resolve it before
// filtering old milestones: finishing B then C must not bring B back.
// The projection is regenerated on every read, never taken from stored
// display text or sent to a provider with internal keys or row identifiers.
export function projectOrders(rows,progressOf){
  const orders=new Map();
  for(const row of rows){
    if(row.subject!=='next'||row.past||row.kind!=='plan')continue;
    const list=parse(row.text,Array.isArray(row.starts));
    if(!list)continue;
    const entries=list.map((item,i)=>{
      const start=row.starts?.[i];
      return {...item,since:Number.isSafeInteger(start)&&start>0&&start<=row.at?start:row.at};
    });
    orders.set(row.workKey,{row,entries});
  }
  if(!orders.size)return rows;
  for(const event of rows){
    const order=orders.get(event.workKey);
    if(!order||!event.phase||event.subject==='next')continue;
    const change=progressOf(event);
    const item=order.entries.find(x=>!x.event&&event.at>x.since&&matches(x,change));
    if(item)item.event=event;
    // A later edit of an inserted asset is current work in its own right.
    // Never reopen the insertion or assign the edit a position in that plan.
    else if(!event.past&&event.phase==='resumed'&&change?.action&&
        order.entries.some(x=>event.at>x.since&&x.key===change.key&&!matches(x,change)))
      event.outsideOrder=true;
  }
  for(const {row,entries} of orders.values()){
    const remaining=entries.filter(x=>!closed(x.event?.phase));
    projections.set(row,{original:row.text,entries,remaining});
    if(!remaining.length||remaining.some(x=>x.event&&isResting(x.event))){
      row.past=true;delete row.recall;continue;
    }
    row.sequence=remaining.map(({label,event},index)=>({label,state:event?.phase??(index?'later':'next')}));
    row.phase=row.sequence[0].state==='next'?'next':'waiting';
    row.text=row.sequence.map(({label,state})=>{
      const status=orderState(state);
      return status?label+' ('+status+')':label;
    }).join(' → ');
  }
  return rows;
}

export const orderSource=row=>projections.get(row)?.original??row.text;
export const orderUses=(row,id)=>projections.get(row)?.entries.some(x=>x.event?.id===id);
export const repeatsAfterPlan=(row,change)=>projections.get(row)?.remaining.some(x=>matches(x,change));
export function orderForHandoff(row){
  if(!projections.has(row)||row.past||!row.sequence)return;
  return {type:row.phase,subject:'next',text:row.text,sequence:row.sequence};
}

export function reviseOrder(current,edit,at){
  if(!current&&!edit.required)return;
  if(current&&(current.at>=at||isResting(current)))return;
  const list=!current?[]:projections.get(current)?.remaining.slice()??parse(current.text,true)?.map(x=>({...x,since:current.at}));
  if(!list)return;
  const {op,a,b,item,before}=edit;
  const i=list.findIndex(x=>x.key===a),j=list.findIndex(x=>x.key===b);
  if((a&&i<0)||(b&&j<0))return;
  switch(op){
    case 'clear':list.length=0;break;
    case 'first':list.unshift(...list.splice(i,1));break;
    case 'remove':list.splice(i,1);break;
    case 'between':
      if(j!==i+1)return;
      list.splice(j,0,item);break;
    case 'append':list.push(item);break;
    case 'insert':list.splice(i+(before?0:1),0,item);break;
    case 'swap':[list[i],list[j]]=[list[j],list[i]];break;
    case 'move':{
      const [moving]=list.splice(i,1);
      list.splice(list.findIndex(x=>x.key===b)+(before?0:1),0,moving);break;
    }
    default:return;
  }
  if(!valid(list))return;
  if(!list.length)return {kind:'plan',subject:'next',text:'남은 작업 계획 취소',retired:true};
  const phrase=x=>taskPhrase(x.task,'을')+' '+x.verb;
  const text='다음엔 '+list.map(phrase).join('고 나서 ')+'자';
  if(text.length>180||!parse(text,true))return;
  // Existing holds survive an edit. New items have their own start time.
  return {kind:'plan',subject:'next',text,starts:list.map(x=>x.since??at)};
}
