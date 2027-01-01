import { tempoBand, durationBand } from './reminique-intent.mjs';
import { localDateKey } from '../shared/local-day.js';
import { receiptKey } from './reminique-keys.mjs';
import { dayVote, evidenceSources } from './reminique-evidence.mjs';
import { styleFields } from '../shared/reminique-style-fields.js';
import { isReminiqueCorrection, photoEdits, pickedStyle, savedGrade } from './reminique-style.mjs';

// Nothing of this is kept. All observations are derived afresh from the
// visible journal, so forgetting an output also withdraws its evidence.
const topics=['direction','duration','sound','medium','tempo','imageShape','hair','pickedImage','pickedVideo',...Object.keys(styleFields)];
const badRequest=()=>Object.assign(new Error('Invalid pattern option.'),{statusCode:400});

export function direction(width,height) {
  if (![width,height].every(n=>Number.isSafeInteger(n) && n>0)) return;
  return width>height?'landscape':width<height?'portrait':'square';
}

// A render can produce several files. Collapse them into one observation.
// Neither a draft's current settings nor the file name establish a past choice.
function describe(type,info) {
  const settings=info.settings||{}, values={};
  if (type==='video') {
    values.direction=direction(settings.width,settings.height) || direction(info.width,info.height);
    if (typeof settings.generateAudio==='boolean') values.sound=settings.generateAudio?'withAudio':'silent';
    const seconds=Number.isSafeInteger(settings.frames) && settings.frames>0 &&
      Number.isFinite(settings.fps) && settings.fps>0 ? settings.frames/settings.fps : info.seconds;
    if (Number.isFinite(seconds) && seconds>0) {
      const rounded=Math.round(seconds);
      values.duration=durationBand(rounded);
    }
  } else if (type==='image') {
    values.imageShape=direction(info.width,info.height);
  } else if (type==='sound' && info.kind!=='voice' && info.kind!=='radio') {
    const bpm=settings.bpm;
    if (Number.isFinite(bpm) && bpm>0) values.tempo=tempoBand(bpm);
  }
  return values;
}

function majority(values) {
  const counts=new Map();
  for (const value of values) if (value) counts.set(value,(counts.get(value)||0)+1);
  for (const [value,count] of counts) if (count>values.length/2) return value;
  return null;
}
function period(days,cautious=false) {
  const top=majority(days.map(d=>d.value));
  const count=top?days.filter(d=>d.value===top).length:0;
  // A tied day still counts in the denominator. Even a unanimous day cannot
  // speak for other days, and two days alone are never enough.
  // Unattributed technical settings require two thirds of the active days.
  // Verified selections and activity keep the ordinary majority.
  return count>=3 && (!cautious || 3*count>=2*days.length)?{days,top,count}:{days,top:null,count:0};
}

// Calendar days in the creator's zone. UTC here is only an ordinal for
// local date labels, so a daylight-saving boundary never costs a vote.
const dayNumber=date=>Date.parse(date+'T00:00:00Z')/86400000;
const recentSpan=30,historySpan=90;
function assess(dates,bucket,today,topic,cautious){
  const votes=dates.filter(date=>today-dayNumber(date)<historySpan).map(date=>({
    date,value:dayVote(topic,bucket.get(date)),age:today-dayNumber(date),
  }));
  const current=votes.filter(day=>day.age<recentSpan).slice(-14);
  const last=current.slice(-7),latest=dates.at(-1);
  const result=state=>({state,latest,days:last.length});
  if(!last.length)return result('past');
  if(last.length<3)return result('thin');
  const {top,count}=period(last,cautious);
  const tail=last.at(-1).value;
  // Two repeated departures may be a transition, not a new preference.
  // One exception alone does not invalidate an established majority.
  if(tail&&tail===last.at(-2).value&&tail!==top&&last.some(d=>d.value&&d.value!==tail))
    return result('changing');
  if(!top)return result('mixed');
  const previous=period(current.slice(0,-7),cautious);
  const older=votes.filter(d=>d.age>=recentSpan).slice(-7);
  const longRun=period(older,cautious).top===top&&older.some(d=>d.value===top&&d.age-last.findLast(v=>v.value===top).age>=recentSpan);
  const state=previous.top&&previous.top!==top?'changed':longRun?'steady':'recent';
  const assessment={...result(state),top,count};
  if(state==='changed')assessment.previous={top:previous.top,count:previous.count,days:previous.days.length};
  return assessment;
}

// A verified edit may contribute once per original and field. The dates
// describe the edits, not later uses of the same file.
export function editDirections(observations,now){
  const days=new Map(),today=dayNumber(localDateKey(now));
  for(const {topic,value,at} of observations){
    const date=localDateKey(at);
    if(!days.has(topic))days.set(topic,new Map());
    const bucket=days.get(topic);
    if(!bucket.has(date))bucket.set(date,[]);
    bucket.get(date).push({value,basis:'direct'});
  }
  const directions=[];
  for(const [field,bucket] of days){
    const {top}=assess([...bucket.keys()].sort(),bucket,today,field,false);
    if(top)directions.push({field,value:top,state:'suggest'});
  }
  return directions;
}

// Keep a disconnected edit in its history without treating it as an
// independent creation or inferring a preference from an unverified path.
const disconnected=(event,decisions)=>event.needsLink && !decisions?.tree.changes.has(event.id.slice(2));

// Keep every edit in the calendar, but never make one work vote on
// multiple days. A crop after a grade can retain it. Opposing adjustments
// on the same path do not prove the net appearance of the final image.
function editVotes(groups,decisions,outputs) {
  const byWork=new Map();
  for (const event of outputs.values()) {
    if (event.values.medium!=='image' || !event.verified) continue;
    const id=event.id.slice(2),root=groups?.get(id)??id;
    if (disconnected(event,decisions)) continue;
    if (!byWork.has(root)) byWork.set(root,[]);
    byWork.get(root).push(event);
  }
  const accepted=new Map();
  for (const [root,events] of byWork) {
    const work=decisions?.works.get(root);
    const path=work?.path && new Set(work.path);
    const votes=new Map();
    const attemptCount=work ? work.members.filter(id=>decisions.tree.changes.has(id)).length : events.length;
    if (!path && (attemptCount>1 || work?.state==='mixed' || work?.state==='incomplete')) continue;
    for (const event of events) {
      // Saving a suggested copy is not a vote for Reminique's own advice.
      if (path ? !path.has(event.id.slice(2)) : event.correction) continue;
      for (const [key,value] of Object.entries(event.values)) {
        if (!value || styleFields[key]?.source!=='edit') continue;
        const prior=votes.get(key);
        if (prior===null || (prior && prior.values[key]!==value)) votes.set(key,null);
        else if (!prior || event.stamp>prior.stamp) votes.set(key,event);
      }
    }
    for (const [key,event] of votes) if (event) {
      if (!accepted.has(key)) accepted.set(key,new Set());
      accepted.get(key).add(event.id);
    }
  }
  return (key,id)=>!!accepted.get(key)?.has(id);
}

export function createPatternReader(timeZone,now=Date.now(),sampleFrames,evidence=evidenceSources(new Set()),imageGroups,readDecisions) {
  let calendar;
  try {
    calendar=new Intl.DateTimeFormat('sv-SE',{timeZone:timeZone||undefined,year:'numeric',month:'2-digit',day:'2-digit'});
  } catch { throw badRequest(); }
  const today=dayNumber(calendar.format(now));
  const receipts=new Map(), outputs=new Map(), changes=new Map(), picks=new Map();
  function receipt(type,id,info) {
    if (!info || typeof info!=='object') return;
    evidence.receipt(id,info);
    const fingerprint=receiptKey(info);
    const job=info.environmentId && info.promptId ? receiptKey([type,info.environmentId,info.promptId]) : '';
    const entry={fingerprint,at:Date.parse(info.createdAt),job,type,info,values:{...describe(type,info),...savedGrade(type,info)}};
    if (!receipts.has(id)) receipts.set(id,[]);
    receipts.get(id).push(entry);
  }
  function add({point,asset,action,at,now,prior},row) {
    const stamp=Date.parse(at);
    if (!Number.isFinite(stamp)) return;
    if (action==='picked') {
      if (!['image','video','audio'].includes(asset?.kind)) return;
      const date=calendar.format(stamp);
      const values={};
      if (asset.kind!=='audio' && ['landscape','portrait','square'].includes(now))
        values[asset.kind==='image'?'pickedImage':'pickedVideo']=now;
      // Reopening a room or choosing the same file again on one day cannot
      // turn a single alternative into a majority.
      if (!picks.has(date+'/'+asset.id)) picks.set(date+'/'+asset.id,{date,id:asset.id,kind:asset.kind,values});
      return;
    }
    if (action==='hair') {
      const date=calendar.format(stamp), key=date+'/'+point.id;
      // History is read newest first. Keep the last change per character/day.
      if (!changes.has(key)) changes.set(key,{date,id:point.id,values:{hair:now}});
      return;
    }
    if (action!=='saved' && action!=='film') return;
    const {id,kind}=action==='film'?asset:point;
    const old=outputs.get(id);
    if (old && (old.action==='saved' || action==='film')) return;
    const exact=action==='saved' && receipts.get(id.slice(2))?.find(r=>
      prior?r.at===stamp:r.fingerprint===row.anchor);
    outputs.set(id,{id,action,stamp,job:exact?.job,verified:!!exact,
      needsLink:!!readDecisions && exact?.type==='image' && !!exact.info.sourceAssetId,
      correction:exact?.type==='image' && isReminiqueCorrection(exact.info),
      values:{medium:kind,...exact?.values}});
  }
  function finish({recording,incomplete}) {
    const buckets=new Map(topics.map(t=>[t,new Map()]));
    // All files from the same render share its origin, regardless of which
    // one was saved first or picked later.
    const siblings=new Map();
    for (const [id,entries] of receipts) for (const {job} of entries) {
      if (!job) continue;
      if (!siblings.has(job)) siblings.set(job,new Set());
      siblings.get(job).add(id);
    }
    for (const ids of siblings.values()) if (ids.size>1) evidence.combine(ids);
    function note({id,date,values},direct=false) {
      for (const [topic,value] of Object.entries(values)) {
        const days=buckets.get(topic);
        if (!days || !value) continue;
        const origin=evidence.basis(id.slice(2),topic);
        if (origin==='test') continue;
        if (!days.has(date)) days.set(date,[]);
        days.get(date).push({id,value,basis:direct?'direct':origin});
      }
    }
    // Keep one creation date and framing vote. Individual grade adjustments
    // and deliberate selections are observations in their own right.
    const groups=imageGroups?.(),works=new Map();
    const decisions=readDecisions?.(new Set([...picks.values()].filter(p=>p.kind==='image' &&
      dayNumber(p.date)<=today && evidence.basis(p.id.slice(2))!=='test').map(p=>p.id.slice(2))));
    const accepted=editVotes(groups,decisions,outputs);
    const isGrade=key=>photoEdits.includes(key);
    if (groups?.size) {
      for (const event of outputs.values()) {
        if (event.values.medium!=='image') continue;
        const id=event.id.slice(2),root=groups.get(id)??id;
        const current=works.get(root);
        if (!current || id===root || (current.id.slice(2)!==root && event.stamp<current.stamp)) works.set(root,event);
      }
    }
    const jobs=new Set();
    for (const event of [...outputs.values()].sort((a,b)=>b.stamp-a.stamp||a.id.localeCompare(b.id))) {
      const id=event.id.slice(2);
      const work=event.values.medium==='image' && works.get(groups?.get(id)??id);
      const derived=(work && event!==work) || disconnected(event,decisions);
      if (!derived && event.job) {
        if (jobs.has(event.job)) continue;
        jobs.add(event.job);
      }
      if (event.action==='film') evidence.tag(id,'canvas');
      const date=calendar.format(event.stamp);
      if (derived) {
        const {medium,imageShape,...adjustments}=event.values;
        note({...event,date,values:adjustments});
      } else note({...event,date});
    }
    for (const event of changes.values()) note(event,true);
    // One candidate cannot create a style merely by being picked again on
    // several days. Keep the most recent vote per asset for these details.
    const chosen=new Set();
    for (const event of [...picks.values()].sort((a,b)=>b.date.localeCompare(a.date))) {
      if (evidence.basis(event.id.slice(2))==='test') continue;
      note(event,true);
      if (chosen.has(event.id) || dayNumber(event.date)>today) continue;
      chosen.add(event.id);
      const id=event.id.slice(2),matches=receipts.get(id);
      const receipt=matches?.length===1?matches[0]:undefined;
      const frames=event.kind==='audio'?undefined:sampleFrames?.(id,event.kind);
      note({...event,values:pickedStyle(event.kind,receipt,frames)},true);
    }
    const items=[];
    for (const [topic,bucket] of buckets) {
      const dates=[...bucket.keys()].filter(date=>dayNumber(date)<=today).sort();
      if (dates.length<3) continue;
      const cautious=['direction','duration','sound','tempo','imageShape'].includes(topic);
      const counted=new Set();
      let votes=bucket;
      if (isGrade(topic) || topic==='pickedImage' || topic==='pickedImagePalette') {
        votes=new Map();
        for (const date of [...dates].reverse()) {
          const rows=bucket.get(date).filter(({id})=>{
            if (isGrade(topic)) return accepted(topic,id);
            const asset=id.slice(2),root=groups?.get(asset)??asset;
            const work=decisions?.works.get(root);
            if (!work) return true;
            if (work.chosen!==asset) return false;
            if (counted.has(root)) return false;
            counted.add(root);
            return true;
          });
          if (rows.length) votes.set(date,rows);
        }
      }
      const effective=dates.filter(date=>votes.has(date));
      const assessment=effective.length?assess(effective,votes,today,topic,cautious):{state:'thin',days:0,latest:dates.at(-1)};
      const item={topic,assessment};
      // As many of its last days show that choice as the assessment counts on.
      if (['pickedImage','pickedVideo'].includes(topic) && assessment.top && dates.slice(-7)
        .filter(date=>majority(bucket.get(date).map(r=>r.value))===assessment.top).length>=assessment.count) item.direct=true;
      items.push(item);
    }
    const rank=({assessment:a})=>a.state==='changed'?0:a.top?1:a.state==='past'?3:2;
    items.sort((a,b)=>rank(a)-rank(b));
    return {items,recording,incomplete};
  }
  // Allow for local dates and DST. assess() still applies the exact day boundaries.
  const since=new Date(now-(historySpan+2)*86400000).toISOString();
  return {receipt,add,finish,since};
}
