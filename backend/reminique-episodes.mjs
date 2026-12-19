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
  if(!when||previousOccasion(when))return {since:day(-89),until:day(1)};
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
  return rows.find(r=>r.phase==='stopped'&&!r.past&&r.at<at&&!isResting(r)&&r.taskKey===target.key);
}

// The journal and automatic suggestions share the same visibility, lifetime
// and re-parsing checks. A stored label alone is never evidence of a fix.
export function verifiedEpisodeRecord({id,at,kind,content},visible,now){
  const {priority,retired,uses,...data}=JSON.parse(content);
  const row={...data,id,at,kind};
  if(retired||isResting({recall:recallOf(row,uses,priority,now)})||!visible(row))return;
  const parsed=workDecisions(row.text);
  if(parsed.length!==1)return;
  const [verified]=parsed;
  if(verified.kind!==kind||verified.subject!==row.subject||verified.edit)return;
  return {id,at,workKey:row.workKey,solutionFor:row.solutionFor,decision:verified};
}

// Rebuild on explicit recall. No second transcript, index or stored answer
// can bypass a forget, a new exclusion or a change in priority.
export function episodeFacts(records,query,visible,activity,now=Date.now()){
  const {since,until}=windowFor(query,now);
  const inside=at=>at>=since&&at<until;
  const facts=[],stops=new Map(),solutions=new Map();
  const add=(at,stage,text,extra)=>facts.push({at,row:{type:'episode',date:localDateKey(at),stage,text,...extra}});
  if(query.mode!=='edits'){
    // Rows arrive newest first. Parse even past versions from their original
    // sentence, never from the remaining order or a client-provided field.
    for(const record of records){
      if(query.mode==='decision'&&!inside(record.at))continue;
      const row=verifiedEpisodeRecord(record,visible,now);
      if(!row)continue;
      const {id,at,decision:verified}=row;
      const {kind}=verified;
      if(query.mode==='decision'&&!sameDecisionTopic(verified.subject,query.subject))continue;
      if(kind==='solution'){
        const target=solutionStep(verified.text);
        if(target&&!solutions.has(row.solutionFor))solutions.set(row.solutionFor,{at,key:target.key,text:verified.text});
        continue;
      }
      const progress=progressOf(verified);
      if(progress?.type==='stopped'){
        const {key}=progress;
        const stop={at,key,text:verified.text};
        stops.set(id,stop);
        continue;
      }
      if((query.mode==='trace'||query.mode==='decision')&&inside(at)){
        const stage=progress?.type??(kind==='pending'?'pending':'decision');
        add(at,stage,verified.text,query.why&&verified.why?{why:verified.why}:undefined);
      }
    }
    // “지난번” can refer to a previously resolved occurrence of the same
    // problem. Require an explicit target and never move its fix to this one.
    const previous=query.key&&previousOccasion(query.when);
    let answer;
    for(const [id,stop] of stops){
      if(query.key&&stop.key!==query.key)continue;
      const candidate=solutions.get(id);
      const fix=candidate?.key===stop.key&&candidate.at>stop.at?candidate:null;
      if(query.mode==='solution'){
        // A dated question selects a remedy by the day it worked. An
        // unqualified question stays with the latest stop, even if unresolved.
        if(fix&&inside(fix.at)){answer={stop,fix};break;}
        if(previous||!inside(stop.at))continue;
        answer??={stop};
        if(!query.when)break;
        continue;
      }
      if(inside(stop.at))add(stop.at,'stopped',stop.text);
      if(query.mode==='trace'&&fix&&inside(fix.at)){
        add(fix.at,'solution',fix.text,inside(stop.at)?{problem:stop.text}:undefined);
      }
    }
    if(answer){
      add(answer.stop.at,'stopped',answer.stop.text);
      if(answer.fix)add(answer.fix.at,'solution',answer.fix.text);
    }
  }
  if(query.mode==='edits'||query.mode==='trace'){
    for(const change of activity?.({since,until})??[]){
      if(inside(change.at))add(change.at,'edited',activityLabel(change,ko=>ko));
    }
  }
  return facts.sort((a,b)=>a.at-b.at).slice(-24).map(f=>f.row);
}
