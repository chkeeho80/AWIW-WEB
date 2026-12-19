import { localDateKey } from '../shared/local-day.js';
import { sameDecisionTopic } from '../shared/reminique-decisions.js';
import { previousOccasion } from '../shared/reminique-episodes.js';
import { isResting } from '../shared/reminique-recall-order.js';
import { activityLabel } from '../shared/reminique-work-activity.js';
import { progressOf, workDecisions } from './reminique-work-decisions.mjs';
import { solutionStep } from './reminique-work-context.mjs';
import { editPageSize } from './reminique-work-activity.mjs';
import { recallOf } from './reminique-recall.mjs';

// Only the current short question and fixed examples enter the local
// encoder. The work key, date, candidate records and answer stay outside.
const causes=['작업하다가 왜 막혔는지 그 이유를 알려 줘','작업 중단의 원인이 뭐였지'];
const solutions=['그 문제를 어떤 방법으로 해결했었어','잘 통했던 해결책을 다시 알려 줘'];
const traces=['전체 작업 과정을 처음부터 시간 순서로 알려 줘','지금까지 했던 일들을 날짜별로 보여 줘'];
const other='새로운 작업을 시작하고 싶어';
const problemExamples=Object.freeze([...causes,...solutions,other]);
const timelineExamples=Object.freeze([...traces,causes[0],solutions[0],other]);
export async function interpretEpisode(query,source,signal){
  if(!source?.compareExamples||!source.current()||signal.aborted)return;
  const {key,when,phrase}=query;
  const scores=await source.compareExamples(phrase,key?problemExamples:timelineExamples,signal);
  if(!source.current()||signal.aborted||!Array.isArray(scores)||scores.length!==5||
     !Array.from(scores).every(n=>Number.isFinite(n)&&Math.abs(n)<=1))return;
  // Compare different meanings, never two paraphrases of the same one.
  const [a,b,c,d,negative]=scores,first=Math.max(a,b),second=Math.max(c,d);
  const best=key?Math.max(first,second):first;
  if(best<0.62||best-Math.max(negative,key?Math.min(first,second):second)<0.04)return;
  if(!key)return {mode:'trace'};
  return {mode:first>second?'cause':'solution',key,when};
}

const weekday=name=>'월화수목금토일'.indexOf(name[0]);

// Calendar days use the same local clock as memory aging, including DST.
function windowFor({when,from},now){
  const today=new Date(now),index=(today.getDay()+6)%7;
  const day=n=>new Date(today.getFullYear(),today.getMonth(),today.getDate()+n).getTime();
  if(!when||previousOccasion(when))return {since:0,until:day(1)};
  const date=/^(?:(\d{4})[년-])?(\d{1,2})[월-](\d{1,2})일?$/.exec(when);
  if(date){
    const [,year,month,d]=date.map(Number);
    // Without a year, use the most recent occurrence, including December in January.
    const future=month>today.getMonth()+1||(month===today.getMonth()+1&&d>today.getDate());
    const y=date[1]?year:today.getFullYear()-(future?1:0);
    const start=new Date(y,month-1,d);
    if(start.getFullYear()!==y||start.getMonth()!==month-1||start.getDate()!==d)return {since:0,until:0};
    return {since:start.getTime(),until:new Date(y,month-1,d+1).getTime()};
  }
  const week=when.startsWith('지지난주')?14:when.startsWith('지난주')?7:when.startsWith('이번주')?0:undefined;
  if(when.endsWith('주')){
    const start=-index-week;
    return {since:day(start),until:day(start+7)};
  }
  const offset={오늘:0,어제:-1,그제:-2,그저께:-2};
  const end=weekday(when.slice(-3));
  const last=offset[when]??(end-index-(week??(end>index?7:0)));
  return {since:day(last-(from?(end-weekday(from)+7)%7:0)),until:day(last+1)};
}

// A reply about a remedy is evidence about one particular stop. Never
// attach a floating “fixed it” to the most recent task in a room.
export function solutionParent(rows,record,at){
  const target=solutionStep(record.text);
  if(!target)return;
  // Progress was resolved newest first, including later closures and rests.
  // Never skip a newer state to reach an older, more convenient stop.
  const matches=rows.filter(r=>!r.past&&r.phase==='stopped'&&r.workKey===record.workKey&&r.taskKey===target.key);
  const [stop]=matches;
  if(matches.length===1&&stop.at<at&&stop.recall?.level!=='rest')return stop;
}

// Automatic recall observes the normal lifetime. Only a direct history
// question may read faded evidence. User rest and withdrawal always win.
export function verifiedEpisodeRecord({id,at,kind,content},visible,now,allowFaded=false){
  const {priority,retired,uses,...data}=JSON.parse(content);
  const row={...data,id,at,kind};
  const recall=recallOf(row,uses,priority,now),faded=recall?.level==='faint';
  if(retired||(isResting({recall})&&!(allowFaded&&faded))||!visible(row))return;
  const parsed=workDecisions(row.text);
  if(parsed.length!==1)return;
  const [verified]=parsed;
  if(verified.kind!==kind||verified.subject!==row.subject||verified.edit)return;
  return {id,at,workKey:row.workKey,solutionFor:row.solutionFor,decision:verified,faded};
}

const limit=24;
const kinds={
  cause:['pending'],solution:['pending','solution'],
  decision:['pending','plan'],trace:['pending','plan','solution']
};

// A saved replacement writes removals before additions. Walk the run in
// reverse, stopping between swaps even when their timestamps coincide.
function together(newer,older){
  if(newer.parent&&newer.parent===older.id)return true;
  if(!newer.edit||!older.edit||newer.at!==older.at)return false;
  const a=newer.edit.action,b=older.edit.action;
  return (a==='removed'||a==='added')&&(b==='removed'||(a==='added'&&b==='added'));
}

// Merge newest first. One extra verified item from each source proves
// there is another page. Advance each source only over what we displayed.
function episodePage(facts,prior,range){
  facts.sort((a,b)=>b.at-a.at||Number(!!b.edit)-Number(!!a.edit)||b.seq-a.seq);
  let end=0,edits=0;
  for(const fact of facts){
    if(end===limit||(fact.edit&&edits===editPageSize))break;
    if(fact.edit)edits++;
    end++;
  }
  let split=end;
  while(split&&facts[split]&&together(facts[split-1],facts[split]))split--;
  // A single oversized batch must still make progress.
  if(split)end=split;
  const page=facts.slice(0,end);
  const rows=page.map(f=>{
    if(f.parent&&f.row.problem&&!page.some(other=>other.id===f.parent))
      return {...f.row,problemDate:localDateKey(f.problemAt)};
    return f.row;
  }).reverse();
  if(end===facts.length)return {rows};
  const next={range,journal:prior?.journal,edits:prior?.edits};
  const skipped=new Set(prior?.edits?.skipped);
  let day=prior?.edits?.day;
  for(const {at,seq,edit,row} of page){
    if(edit){
      // Only field autosaves on the boundary day can recur on the next page.
      if(day!==row.date){day=row.date;skipped.clear();}
      if(edit.field)skipped.add(edit.field);
      next.edits={before:seq,day,skipped};
    }else next.journal={at,seq};
  }
  rows[0].more=true;
  return {rows,next};
}

// Rebuild on explicit recall. No second transcript, index or stored answer
// can bypass a forget, a new exclusion or a change in priority.
export function episodeFacts(query,{records,visible,activity,parents,solutionsFor,prior,now=Date.now()}){
  if(query.direction){
    // A topic may have changes to its volume or other attributes. Walk
    // only the exact subject, stopping even at a hidden or retired entry.
    if(!prior?.decisionId)return {rows:[]};
    const [record]=parents([prior.decisionId]);
    const original=record&&verifiedEpisodeRecord(record,visible,now,true);
    if(!original)return {rows:[]};
    let ready=query.direction==='current';
    for(const item of records(windowFor({},now),kinds.decision)){
      if(!ready){ready=item.id===original.id;continue;}
      if(JSON.parse(item.content).subject!==original.decision.subject)continue;
      const match=verifiedEpisodeRecord(item,visible,now,query.direction==='previous');
      if(!match||progressOf(match.decision))break;
      const {kind,text}=match.decision;
      return {rows:[{type:'episode',date:localDateKey(item.at),stage:kind==='pending'?'pending':'decision',text}],
        anchor:{decisionId:item.id}};
    }
    return {rows:[]};
  }
  const stopId=prior?.stopId;
  if(query.relative&&!(query.mode==='edits'?prior?.editSeq:stopId))return {rows:[]};
  const range=prior?.range??windowFor(query,now);
  const inside=at=>at>=range.since&&at<range.until;
  const previous=previousOccasion(query.when);
  const facts=[],solutions=new Map();
  const add=(source,stage,text,extra,link)=>facts.push({at:source.at,seq:source.seq,id:source.id,...link,row:{type:'episode',date:localDateKey(source.at),stage,text,...extra}});
  let answer;
  // A solution may predate the latest stop on this task. Join only its
  // exact, re-parsed source on the same work, even across a date boundary.
  function collect(record,linkedOnly=false){
    const candidate=solutions.get(record.id);
    solutions.delete(record.id);
    const row=verifiedEpisodeRecord(record,visible,now,true);
    if(!row){
      // A hidden last choice cannot turn the one before it into the last.
      // Its topic may stop the search, but never provides an answer.
      return previous&&query.mode==='decision'&&sameDecisionTopic(JSON.parse(record.content).subject,query.subject);
    }
    const {at,decision}=row;
    if(query.mode==='decision'&&!sameDecisionTopic(decision.subject,query.subject))return;
    if(!linkedOnly&&decision.kind==='solution'){
      const target=solutionStep(decision.text);
      if(target&&(!query.key||query.key===target.key)&&typeof row.solutionFor==='string'&&!solutions.has(row.solutionFor)){
        solutions.set(row.solutionFor,{at,seq:record.seq,key:target.key,text:decision.text,workKey:row.workKey});
      }
      return;
    }
    const step=progressOf(decision);
    if(step?.type!=='stopped'){
      if(!linkedOnly&&(query.mode==='trace'||query.mode==='decision')){
        const stage=step?.type??(decision.kind==='pending'?'pending':'decision');
        add(record,stage,decision.text,query.why&&decision.why?{why:decision.why}:undefined);
      }
      return;
    }
    if(query.key&&step.key!==query.key)return;
    const fix=candidate&&step.key===candidate.key&&at<candidate.at&&row.workKey===candidate.workKey?candidate:null;
    if(linkedOnly&&!fix)return;
    if(query.mode==='solution'){
      // Without a date stop at the latest occurrence, even if unresolved.
      // “지난번” asks for the most recent verified pair. A dated question
      // selects by solution date, including when the stop was earlier.
      if(fix||(!previous&&(!row.faded||stopId)&&!answer))answer={id:record.id,task:step.key,at,text:decision.text,fix};
      return !query.when||!!fix;
    }
    if(!linkedOnly)add(record,'stopped',decision.text,undefined,{task:step.key});
    if(fix)add(fix,'solution',fix.text,inside(at)?{problem:decision.text}:undefined,{parent:row.id,problemAt:at});
  }
  if(query.mode!=='edits'){
    // Newest first. Stop after enough verified answers, never after a
    // fixed number of candidates from unrelated subjects or hidden rows.
    if(stopId){
      // Follow the stop's identity even across midnight or another stop on
      // the same task. Only re-read solutions explicitly linked to this stop.
      if(query.mode==='solution'){
        for(const fix of solutionsFor(stopId)){
          collect(fix);
          if(solutions.has(stopId))break;
        }
      }
      const [stop]=parents([stopId]);
      if(stop?.kind==='pending')collect(stop);
    }else{
      const count=previous&&(query.mode==='decision'||query.mode==='cause')?1:limit+1;
      for(const record of records(range,kinds[query.mode],prior?.journal)){
        if(collect(record)||facts.length>=count)break;
      }
    }
    // Only fetch missing originals. The date or display limit can have
    // ended the scan before a referenced stop.
    if(solutions.size&&(query.mode==='trace'||(range.since&&!answer?.fix))){
      for(const record of parents([...solutions.keys()])){
        if(collect(record,true))break;
      }
    }
    if(answer){
      add(answer,'stopped',answer.text);
      if(answer.fix)add(answer.fix,'solution',answer.fix.text);
    }
  }
  if(query.mode==='edits'||query.mode==='trace'){
    for(const change of activity?.({...range,page:prior?.edits??{}})??[]){
      if(inside(change.at))add(change,'edited',activityLabel(change,ko=>ko),undefined,{edit:change});
    }
  }
  const page=episodePage(facts,prior,range);
  const editSeq=query.mode==='edits'&&facts.map(f=>f.seq).join(',');
  if(prior?.editSeq&&(page.next||prior.editSeq!==editSeq))return {rows:[]};
  if(page.next||prior?.journal||prior?.edits)return page;
  if(query.mode==='decision'&&facts.length===1&&['pending','decision'].includes(facts[0].row.stage)){
    page.anchor={decisionId:facts[0].id};
  }else if(query.mode==='solution'&&answer){
    page.anchor={stopId:answer.id,task:answer.task};
  }else if(query.mode==='cause'&&facts.length===1){
    page.anchor={stopId:facts[0].id,task:facts[0].task};
  }else if(query.mode==='edits'&&facts.length&&page.rows.every(r=>r.date===page.rows[0].date)){
    // A day's displayed edits may be replayed as a group, never widened
    // to a fresh page if one of the assets is no longer available.
    page.anchor={range,editSeq};
  }
  return page;
}
