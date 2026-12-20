import { randomUUID } from 'node:crypto';
import { windowFor } from './reminique-episodes.mjs';
import { reportStep, reviseGroup, workDecisions } from './reminique-work-decisions.mjs';
import { recallOf } from './reminique-recall.mjs';
import { isResting } from '../shared/reminique-recall-order.js';

// Only the first independent claim owns the roster. Keep IDs for written
// members and just the normalized task statement for an initial exclusion.
// A missing ID invalidates the group. Never infer membership from proximity.
function roster(db,id,ids,omitted){
  db.prepare("UPDATE companion_memories SET content=json_set(content,'$.report',json(?)) WHERE id=?")
    .run(JSON.stringify({ids,omitted}),id);
}
export function rememberReport(db,original,members){
  const entries=[...members.values()];
  const id=entries[0]?.id;
  if(!id||entries[0].reused)return;
  if(entries.some(m=>m.reused||m.levels)||!original.every(r=>reportStep(r)&&!r.why)){
    // An immediate amendment can introduce a reference to an older claim.
    db.prepare("UPDATE companion_memories SET content=json_remove(content,'$.report') WHERE id=? AND json_type(content,'$.report') IS NOT NULL").run(id);
    return;
  }
  const omitted=original.filter(r=>!members.has(r.subject)).map(r=>r.text);
  roster(db,id,entries.map(m=>m.id),omitted);
}

function reports(records){
  const index=new Map(),claimed=new Set(),groups=[];
  for(const {id,kind,at,area,content} of records){
    const data=JSON.parse(content);
    index.set(id,{id,at,area,data,row:{kind,text:data.text,subject:data.subject}});
  }
  for(const entry of index.values()){
    const scope=entry.data.report;
    if(!scope)continue;
    const {ids,omitted}=scope;
    if(!Array.isArray(ids)||!Array.isArray(omitted)||ids[0]!==entry.id||ids.length+omitted.length>8)return [];
    const group=[];
    for(const id of ids){
      if(claimed.has(id))return [];
      claimed.add(id);
      group.push(index.get(id));
    }
    if(group.some(m=>!m||m.area!==entry.area))continue;
    for(const text of omitted){
      const parsed=workDecisions(text);
      if(parsed.length!==1||parsed[0].text!==text)return [];
      group.push({row:parsed[0],data:{outsideReport:1}});
    }
    groups.push(group);
  }
  for(const entry of index.values()){
    if(!claimed.has(entry.id)&&!entry.data.outsideReport)groups.push([entry]);
  }
  return groups;
}

function match(group,targets){
  const steps=group.map(m=>reportStep(m.row));
  const found=[];
  for(const target of targets){
    const slots=steps.filter(step=>step?.key===target.key&&(!target.action||target.action===step.action));
    if(!slots.length)return;
    if(slots.length!==1||found.includes(slots[0]))return false;
    found.push(slots[0]);
  }
  return found.map(step=>group[steps.indexOf(step)]);
}

function plan(group,matched,{rows,change}){
  const edits=new Map();
  if(change){
    if(group.length===1||!group.every(m=>reportStep(m.row).type===reportStep(group[0].row).type))return;
    const original=group.map(m=>m.row);
    const current=group.filter(m=>!m.data.outsideReport).map(m=>m.row);
    const revised=reviseGroup(original,current,[change]);
    if(!revised?.length)return;
    const keep=new Set(revised.map(row=>row.subject));
    for(const member of group){
      const included=keep.has(member.row.subject);
      if(included===!!member.data.outsideReport)edits.set(member,included?member.row:null);
    }
  }else{
    for(const [i,row] of rows.entries()){
      const member=matched[i],old=reportStep(member.row),next=reportStep(row);
      if(old.action!==next.action)return;
      if(member.data.outsideReport||old.type!==next.type)edits.set(member,row);
    }
  }
  return edits;
}

// Run selection and writes in the caller's journal transaction. Do not use
// the ordinary save path: deduplication there consults today's active work.
export function reviseReport(db,history,key,request,allowed,changeMember){
  const {now,when,change,rows}=request;
  const {since,until}=windowFor({when},now);
  if(!since||until>now||until<=since)return;
  const targets=change?[...(change.restore??[]),...change.targets]:rows.map(reportStep);
  const records=history.all(key,since,until,0,'["plan","pending"]');
  let candidate;
  for(const group of reports(records)){
    const matched=match(group,targets);
    if(matched===undefined)continue;
    if(!matched||candidate)return;
    candidate={group,matched};
  }
  if(!candidate)return;
  const {group,matched}=candidate;
  for(const {id,at,row,data} of group){
    if(request.shown&&!data.outsideReport&&!request.shown.has(id))return;
    if(!reportStep(row)||!allowed(row)||data.kind&&data.kind!==row.kind||data.why||data.uses?.length||data.situation||
       data.retired&&!data.outsideReport||data.starts||data.sequence||
       id&&isResting({recall:recallOf({...row,at},data.uses,data.priority,now)}))return;
  }
  const edits=plan(group,matched,request);
  if(!edits?.size||rows&&!rows.every(allowed))return;
  const owner=group[0];
  let expanded=false;
  for(const [member,row] of edits){
    if(!row)changeMember(member,false);
    else if(!member.id){
      member.id=randomUUID();
      db.prepare('INSERT INTO companion_memories VALUES(?,?,?,?,?)')
        .run(member.id,owner.at,owner.area,row.kind,JSON.stringify({...row,workKey:key}));
      expanded=true;
    }else{
      if(member.data.outsideReport)changeMember(member,true);
      if(row!==member.row)db.prepare("UPDATE companion_memories SET kind=?,content=json_set(content,'$.kind',?,'$.subject',?,'$.text',?) WHERE id=?")
        .run(row.kind,row.kind,row.subject,row.text,member.id);
    }
  }
  if(expanded)roster(db,owner.id,group.filter(m=>m.id).map(m=>m.id),group.filter(m=>!m.id).map(m=>m.row.text));
  return rows?.[0].kind??owner.row.kind;
}
