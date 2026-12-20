import { correctsCompletion } from '../shared/reminique-work-steps.js';
import { localDateKey } from '../shared/local-day.js';
import { matchesStoredSubject, sameDecisionTopic } from '../shared/reminique-decisions.js';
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
export function windowFor({when,from},now){
  const today=new Date(now),index=(today.getDay()+6)%7;
  const day=n=>new Date(today.getFullYear(),today.getMonth(),today.getDate()+n).getTime();
  if(typeof when==='number')return {since:day(when),until:day(when+1)};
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
  if(verified.kind!==kind||!matchesStoredSubject(row.subject,verified.subject)||verified.edit)return;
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
function episodePage(facts,prior,range,size=limit){
  facts.sort((a,b)=>b.at-a.at||Number(!!b.edit)-Number(!!a.edit)||b.seq-a.seq);
  let end=0,edits=0;
  for(const fact of facts){
    if(end===size||(fact.edit&&edits===editPageSize))break;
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

// A selected image is a separate fact about a linked version. The
// journal does not establish that an edit was made to solve the problem.
export function appendSelections(rows,choices){
  const more=rows[0]?.more;
  if(more)delete rows[0].more;
  for(const item of choices.reverse()){
    const version=item.depth?'원본에서 '+item.depth+'단계 편집한 이미지':'원본 이미지';
    const link=activityLabel({action:'added',now:item.role},ko=>ko);
    rows.push({type:'episode',stage:'adopted',date:localDateKey(item.at),
      text:version+' 채택 ('+localDateKey(item.linkedAt)+' '+link+')'});
  }
  rows.sort((a,b)=>a.date.localeCompare(b.date));
  if(more)rows[0].more=true;
}

// History and method selection must stop at the same task boundary.
export function episodeWindow(original,target,read,following,now,add){
  let until=now+1,closed,cancelled=false,hidden=false;
  for(const record of following(original)){
    // A hidden state can stop a search, never provide evidence or allow
    // the next episode's completion to pass through it.
    const step=progressOf(JSON.parse(record.content));
    if(step?.key!==target.key)continue;
    const row=read(record);
    if(!row||step.type==='stopped'||step.type==='next'||closed&&!correctsCompletion(step.type)||
       target.action&&step.action&&target.action!==step.action){
      hidden=!row;
      until=record.at;
      break;
    }
    add?.(record,step.type,row.decision.text);
    if(step.type==='cancelled'){cancelled=true;closed=record.at;break;}
    if(step.type==='completed')closed=record.at;
    else if(correctsCompletion(step.type))closed=undefined;
  }
  return {until,end:closed===undefined?until:Math.min(until,closed+1),closed,cancelled,hidden};
}

// Resolve a unique dated occurrence, or re-open the exact stop last shown.
// A second interruption on the same task starts a separate history even
// when its text, title and method are identical to the first one.
function outcomeFacts(query,{prior,records,parents,solutionsFor,following,activity,visible,now=Date.now()}){
  const empty={rows:[]},read=r=>r&&verifiedEpisodeRecord(r,visible,now,true);
  let id=prior?.stopId;
  if(!id){
    if(query.relative||!query.key||!query.when)return empty;
    const kind=query.byFix?'solution':'pending';
    for(const candidate of records(windowFor(query,now),[kind])){
      const row=read(candidate);
      if(!row)continue;
      const step=query.byFix?solutionStep(row.decision.text):progressOf(row.decision);
      if(step?.key!==query.key||!query.byFix&&step.type!=='stopped')continue;
      const source=query.byFix?row.solutionFor:row.id;
      if(!source||id&&id!==source)return empty;
      id=source;
    }
    if(!id)return empty;
  }
  const [original]=parents([id]),stop=read(original);
  const target=stop&&progressOf(stop.decision);
  if(target?.type!=='stopped'||query.key&&query.key!==target.key)return empty;
  const anchor={stopId:id,task:target.key};
  const facts=[];
  function add(record,stage,text,extra){
    const {id,seq,at}=record,cursor=prior?.journal;
    if(cursor&&(at>cursor.at||at===cursor.at&&seq>=cursor.seq))return;
    facts.push({id,seq,at,row:{type:'episode',stage,date:localDateKey(at),text},...extra});
  }
  add(original,'stopped',stop.decision.text);
  let fix;
  for(const record of solutionsFor(id)){
    const row=read(record);
    if(row&&row.at>stop.at&&row.workKey===stop.workKey&&solutionStep(row.decision.text)?.key===target.key){
      fix=record;
      add(record,'solution',row.decision.text,{parent:id});
      break;
    }
  }
  if(query.byFix&&!query.relative&&!fix)return empty;
  const {until,end,cancelled}=episodeWindow(original,target,read,following,now,add);
  if(fix&&fix.at>=until)return empty;
  const since=query.after&&query.focus==='changes'&&fix?fix.at:stop.at;
  const range=prior?.range??{since,until:end};
  const focus=query.focus??'changes';
  const links=!prior?.query&&(focus==='final'||focus==='story')?new Map():undefined;
  if(focus!=='status'){
    const changes=activity?.({...range,page:prior?.edits??{},links})??[];
    if(focus!=='final')for(const change of changes){
      facts.push({at:change.at,seq:change.seq,edit:change,row:{type:'episode',stage:'edited',
        date:localDateKey(change.at),text:activityLabel(change,ko=>ko)}});
    }
  }
  const page=episodePage(facts,prior,range,links?.size?limit-2:limit);
  if(page.next)Object.assign(page.next,anchor);
  else {
    if(fix&&page.rows.some(row=>row.stage==='solution'))anchor.solutionId=fix.id;
    page.anchor=anchor;
  }
  if(links?.size)page.selection={links,until:cancelled?range.until:until};
  return page;
}

// Rebuild on explicit recall. No second transcript, index or stored answer
// can bypass a forget, a new exclusion or a change in priority.
export function episodeFacts(query,source){
  const {records,visible,activity,parents,solutionsFor,prior,now=Date.now()}=source;
  if(query.mode==='outcome'||query.mode==='edits'&&prior?.stopId)return outcomeFacts(query,source);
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
        solutions.set(row.solutionFor,{id:record.id,at,seq:record.seq,key:target.key,text:decision.text,workKey:row.workKey});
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
  if(query.mode==='trace'&&query.when&&!query.from&&facts.length&&page.rows.every(r=>r.date===page.rows[0].date)){
    page.anchor={reportDate:page.rows[0].date,shown:new Set(facts.map(f=>f.id))};
  }else if(query.mode==='decision'&&facts.length===1&&['pending','decision'].includes(facts[0].row.stage)){
    page.anchor={decisionId:facts[0].id};
  }else if(query.mode==='solution'&&answer){
    page.anchor={stopId:answer.id,task:answer.task,solutionId:answer.fix?.id};
  }else if(query.mode==='cause'&&facts.length===1){
    page.anchor={stopId:facts[0].id,task:facts[0].task};
  }else if(query.mode==='edits'&&facts.length&&page.rows.every(r=>r.date===page.rows[0].date)){
    // A day's displayed edits may be replayed as a group, never widened
    // to a fresh page if one of the assets is no longer available.
    page.anchor={range,editSeq};
  }
  return page;
}
