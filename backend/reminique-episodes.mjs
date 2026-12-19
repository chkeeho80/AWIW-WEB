import { localDateKey } from '../shared/local-day.js';
import { sameDecisionTopic } from '../shared/reminique-decisions.js';
import { previousOccasion } from '../shared/reminique-episodes.js';
import { isResting } from '../shared/reminique-recall-order.js';
import { activityLabel } from '../shared/reminique-work-activity.js';
import { progressOf, workDecisions } from './reminique-work-decisions.mjs';
import { solutionStep } from './reminique-work-context.mjs';
import { recallOf } from './reminique-recall.mjs';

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

// Rebuild on explicit recall. No second transcript, index or stored answer
// can bypass a forget, a new exclusion or a change in priority.
export function episodeFacts(query,{records,visible,activity,parents,now=Date.now()}){
  const range=windowFor(query,now);
  const inside=at=>at>=range.since&&at<range.until;
  const previous=previousOccasion(query.when);
  const facts=[],solutions=new Map();
  const add=(at,stage,text,extra)=>facts.push({at,row:{type:'episode',date:localDateKey(at),stage,text,...extra}});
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
        solutions.set(row.solutionFor,{at,key:target.key,text:decision.text,workKey:row.workKey});
      }
      return;
    }
    const step=progressOf(decision);
    if(step?.type!=='stopped'){
      if(!linkedOnly&&(query.mode==='trace'||query.mode==='decision')){
        const stage=step?.type??(decision.kind==='pending'?'pending':'decision');
        add(at,stage,decision.text,query.why&&decision.why?{why:decision.why}:undefined);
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
      if(fix||(!previous&&!row.faded&&!answer))answer={at,text:decision.text,fix};
      return !query.when||!!fix;
    }
    if(inside(at))add(at,'stopped',decision.text);
    if(fix)add(fix.at,'solution',fix.text,inside(at)?{problem:decision.text}:undefined);
  }
  if(query.mode!=='edits'){
    // Newest first. Stop after enough verified answers, never after a
    // fixed number of candidates from unrelated subjects or hidden rows.
    const count=previous&&(query.mode==='decision'||query.mode==='cause')?1:limit;
    for(const record of records(range,kinds[query.mode])){
      if(collect(record)||facts.length>=count)break;
    }
    // Only fetch missing originals. The date or display limit can have
    // ended the scan before a referenced stop.
    if(solutions.size&&(query.mode==='trace'||(range.since&&!answer?.fix))){
      for(const record of parents([...solutions.keys()])){
        if(collect(record,true))break;
      }
    }
    if(answer){
      add(answer.at,'stopped',answer.text);
      if(answer.fix)add(answer.fix.at,'solution',answer.fix.text);
    }
  }
  if(query.mode==='edits'||query.mode==='trace'){
    for(const change of activity?.(range)??[]){
      if(inside(change.at))add(change.at,'edited',activityLabel(change,ko=>ko));
    }
  }
  return facts.sort((a,b)=>a.at-b.at).slice(-limit).map(f=>f.row);
}
