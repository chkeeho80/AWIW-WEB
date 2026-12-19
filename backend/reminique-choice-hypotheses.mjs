import { localDay } from '../shared/local-day.js';
import { independentChoice } from './reminique-choice-origin.mjs';
import { sameChoiceContext } from './reminique-choice-context.mjs';
import { choiceOf, contrastGroup } from './reminique-choice-judgment.mjs';
import { direction, minAlignment, project } from './reminique-choice-preference.mjs';
import { quietGap } from './reminique-choice-days.mjs';

// Compare later choices against the original pick minus the missed forecast.
// The sign follows the option, never its screen position. A broad preview
// category needs much closer alignment than a content embedding.
function describe(row,profile){
  const preview=row.candidates.map(c=>c.values);
  const axes=list=>list?.map((x,i)=>i===row.pick?null:direction(list[row.pick],x));
  return {...row,day:localDay(row.at),group:contrastGroup(row.candidates,profile),
    preview:axes(preview),content:axes(row.semantic),reference:axes(row.reference),guess:choiceOf(row)};
}

function signOf(axes,axis,threshold){
  let sign=0;
  for(const v of axes){
    if(!v)continue;
    const value=project(axis,v);
    if(Math.abs(value)<threshold)continue;
    if(sign&&sign!==Math.sign(value))return 0;
    sign=Math.sign(value);
  }
  return sign;
}

const varied=days=>new Set(days.flatMap(day=>day.map(v=>v.row.pick))).size>1;
const unanimous=values=>values.every(v=>v===values[0])?values[0]:0;
const daySign=day=>unanimous(day.map(v=>v.sign));

function comparable(rows,index,type,axis,step,limit=step>0?7:4){
  const target=rows[index],days=[];
  const seen=new Set(target.candidates.map(c=>c.id).filter(Boolean));
  let last=target.at;
  for(let i=index+step;i>=0&&i<rows.length;i+=step){
    const r=rows[i];
    if(!sameChoiceContext(r,target))continue;
    if((r.at-last)*step>=quietGap)break;
    if(r.day===target.day||r.candidates.length!==target.candidates.length||!r[type])continue;
    if(type==='preview'&&r.group!==target.group)continue;
    if(r.candidates.some(c=>seen.has(c.id)))continue;
    const sign=signOf(r[type],axis,type==='content'?minAlignment:.8);
    if(!sign)continue;
    if(days.at(-1)?.[0].row.day!==r.day){
      if(days.length===limit)break;
      days.push([]);
    }
    for(const c of r.candidates)if(c.id)seen.add(c.id);
    days.at(-1).push({row:r,sign});
    last=r.at;
  }
  return days;
}

// A second method is evidence only when it was available before the pick.
// Reconstructing a guess with future data would give it an unfair advantage.
function alternative(row){
  const other=row.decision==='similar'?row.learned:row.decision==='learned'?row.similar:row.alternative;
  if(Number.isInteger(other)&&other>=0&&other<row.candidates.length)return other;
}

// An existing asset embedding is a second measurement of the same
// revision. A strongly reversed contrast can look like a change of taste.
// Missing, near-duplicate and inconclusive comparisons supply no evidence.
function measurement(row,axis,index){
  if(!row.reference||!row.content)return 0;
  let state=0;
  for(const [i,original] of row.content.entries()){
    if(index!==undefined&&i!==index)continue;
    if(!original||!row.reference[i]||Math.abs(project(original,axis))<minAlignment)continue;
    const dot=project(original,row.reference[i]);
    if(Math.abs(dot)<.5)continue;
    if(state&&state!==Math.sign(dot))return 0;
    state=Math.sign(dot);
  }
  return state;
}

function examine(rows,index,context){
  const target=rows[index],type=target.decision==='preference'?'content':'preview';
  let before=0,after=0;
  const result=(cause='unknown',status='pending',days=0)=>({cause,status,days,before,after,group:type==='content'?type:target.group});
  const axis=target[type]?.[target.guess];
  if(!axis)return result();
  const past=comparable(rows,index,type,axis,-1),future=comparable(rows,index,type,axis,1,context?8:7);
  // A report can still describe the first seven follow-up days. Never
  // keep applying that old explanation after its observation window.
  if(context){
    if(future.length>7||!future.length)return result();
    Object.assign(context,{axis,past,future,type});
  }
  before=past.length;after=future.length;
  if(type==='content'&&measurement(target,axis,target.guess)<0){
    const checks=future.map(day=>day.filter(v=>measurement(v.row,axis)!==0)).filter(day=>day.length);
    if(context)context.checks=checks;
    if(checks.some(day=>day.some(v=>measurement(v.row,axis)>0)))return result('unknown','mixed');
    return {...result('analysis',checks.length>=2&&varied(checks)?'supported':'pending',checks.length),measurement:true};
  }
  const prior=before===4&&varied(past)&&past.every(d=>daySign(d)===-1);
  const signs=future.map(daySign);
  const proposals=[];
  let mixed=false;
  if(prior&&after){
    const sign=unanimous(signs);
    if(!sign)mixed=true;
    else if(varied(future)&&after>=(sign>0?3:2))proposals.push([sign>0?'change':'brief','supported',after]);
    else proposals.push([sign>0?'change':'brief','pending',after]);
  }

  const otherWon=alternative(target)===target.pick;
  const sparse=before<3&&target.confidence==='limited';
  if(otherWon||sparse){
    // The preview check was frozen before the choice. It can still be
    // tested when the main method abstains, without scoring that abstention.
    const checks=future.map(day=>day.filter(({row:r})=>{
      if(!otherWon)return r.decision===target.decision&&r.guess!==null;
      if(type==='content')return alternative(r)!==undefined;
      return r.decision===target.decision&&r.guess!==null&&alternative(r)!==undefined;
    })).filter(day=>day.length);
    if(context)context.checks=checks;
    const expected=checks.map(day=>day.every(({row:r})=>(otherWon?alternative(r):r.guess)===r.pick));
    if(expected.includes(false))mixed=true;
    else if(!proposals.length||checks.length){
      const supported=checks.length>=(otherWon?2:3)&&varied(checks);
      proposals.push([otherWon?'analysis':'sparse',supported?'supported':'pending',checks.length]);
    }
  }

  const supported=proposals.filter(p=>p[1]==='supported');
  if(supported.length>1)return result('unknown','mixed');
  if(supported.length===1){
    // A competing preview which keeps matching can make an apparent
    // change indistinguishable from a measurement problem.
    if(supported[0][0]==='change'&&proposals.some(p=>p[0]==='analysis'))return result('unknown','mixed');
    return result(...supported[0]);
  }
  if(mixed)return result('unknown','mixed');
  if(proposals.length===1)return result(...proposals[0]);
  return result();
}

// This view is deliberately derived from the live independent journal.
// Withdrawing any comparison also withdraws its contribution to a finding.
export function* choiceFindings(history,profile){
  const rows=history.filter(independentChoice).map(r=>describe(r,profile));
  for(let i=rows.length-1;i>=0;i--){
    const r=rows[i];
    if(r.decision==='shared'||r.guess===null||r.guess===r.pick)continue;
    yield {seq:r.seq,hypothesis:examine(rows,i)};
  }
}

export function choiceHypotheses(history,profile){
  const supported={change:0,brief:0,analysis:0,sparse:0};
  const recent=[];
  let total=0,pending=0,mixed=0;
  for(const {hypothesis} of choiceFindings(history,profile)){
    total++;
    if(hypothesis.status==='supported')supported[hypothesis.cause]++;
    else if(hypothesis.status==='mixed')mixed++;
    else pending++;
    if(recent.length<3)recent.push(hypothesis);
  }
  return {total,supported,pending,mixed,recent};
}

// Prepare once for all sample combinations in a request. Keep the private
// evidence (including axes and dates) out of the public report.
export function choiceFeedback(history,content,now,profile){
  const rows=history.filter(independentChoice);
  if(!rows.some(r=>choiceOf(r)!==null&&choiceOf(r)!==r.pick&&(r.decision==='preference')===content))return [];
  const described=rows.map(r=>describe(r,profile)),rules=[];
  for(let i=described.length-1;i>=0;i--){
    const r=described[i];
    if(r.guess===null||r.guess===r.pick||(r.decision==='preference')!==content)continue;
    const context={};
    const h=examine(described,i,context);
    if(h.status!=='supported')continue;
    const {axis,type}=context;
    const temporal=h.cause==='change'||h.cause==='brief';
    const future=temporal?context.future:context.checks;
    if(now-future.at(-1).at(-1).row.at>=quietGap)continue;
    const threshold=content?minAlignment:.8;
    // Scope the lesson to the contrast the method actually got wrong.
    // The new comparison must also resemble the later observations.
    function match(v){
      const dot=project(axis,v);
      if(Math.abs(dot)<threshold)return 0;
      const expected=Math.sign(dot)*(h.cause==='brief'?-1:1);
      let days=0;
      for(const day of future){
        const signs=day.map(({row})=>signOf(row[type],v,threshold)).filter(Boolean);
        if(!signs.length)continue;
        if(temporal&&signs.some(sign=>sign!==expected))return 0;
        days++;
      }
      // Identifying a possible exception takes two days. Acting on it
      // also needs a third comparable day, just like a change of taste.
      return days>=(h.cause==='analysis'?2:3)?expected:0;
    }
    const disputed=h.measurement?[r.seq,...future.flatMap(day=>day.map(v=>v.row.seq))]:undefined;
    // Bind each comparison to the independent records behind this lesson.
    const support=[r.seq,...[...context.past,...context.future].flatMap(day=>day.map(v=>v.row.seq))];
    rules.push({cause:h.cause,disputed,seq:r.seq,method:r.decision,support,
      group:h.group,size:r.candidates.length,match});
  }
  return rules;
}
