import { receiptKey } from './reminique-creation.mjs';

// Only these switches persist. All observations are derived afresh from the
// visible journal, so forgetting an output also withdraws its evidence.
const topics=['direction','duration','sound','medium','tempo','imageShape','hair','pickedImage','pickedVideo'];
const badRequest=()=>Object.assign(new Error('Invalid pattern option.'),{statusCode:400});
export function patternControls(db) {
  db.exec('CREATE TABLE IF NOT EXISTS memory_hidden_patterns(topic TEXT PRIMARY KEY)');
  function hidden() {
    return db.prepare('SELECT topic FROM memory_hidden_patterns ORDER BY topic').all()
      .map(row=>row.topic).filter(topic=>topics.includes(topic));
  }
  function update({topic,hidden:hide}={}) {
    if (!topics.includes(topic) || typeof hide!=='boolean') throw badRequest();
    db.prepare(hide?'INSERT OR IGNORE INTO memory_hidden_patterns VALUES(?)':
      'DELETE FROM memory_hidden_patterns WHERE topic=?').run(topic);
    return {hidden:hidden()};
  }
  return {hidden,update};
}

function direction(width,height) {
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
      values.duration=rounded<=6?'short':rounded<=10?'mediumLength':'long';
    }
  } else if (type==='image') {
    values.imageShape=direction(info.width,info.height);
  } else if (type==='sound' && info.kind!=='voice' && info.kind!=='radio') {
    const bpm=settings.bpm;
    if (Number.isFinite(bpm) && bpm>0) values.tempo=bpm<90?'slow':bpm<130?'moderate':'fast';
  }
  return values;
}

function majority(values) {
  const counts=new Map();
  for (const value of values) if (value) counts.set(value,(counts.get(value)||0)+1);
  for (const [value,count] of counts) if (count>values.length/2) return value;
  return null;
}
function period(days) {
  const top=majority(days.map(d=>d.value));
  const count=top?days.filter(d=>d.value===top).length:0;
  // A tied day still counts in the denominator. Even a unanimous day cannot
  // speak for other days, and two days alone are never enough.
  return count>=3?{days,top,count}:{days,top:null,count:0};
}

export function createPatternReader(timeZone) {
  let calendar;
  try {
    calendar=new Intl.DateTimeFormat('sv-SE',{timeZone:timeZone||undefined,year:'numeric',month:'2-digit',day:'2-digit'});
  } catch { throw badRequest(); }
  const receipts=new Map(), outputs=new Map(), changes=new Map(), picks=new Map();
  function receipt(type,id,info) {
    if (!info || typeof info!=='object') return;
    const fingerprint=receiptKey(info);
    const job=info.environmentId && info.promptId ? receiptKey([type,info.environmentId,info.promptId]) : '';
    const entry={fingerprint,at:Date.parse(info.createdAt),job,values:describe(type,info)};
    if (!receipts.has(id)) receipts.set(id,[]);
    receipts.get(id).push(entry);
  }
  function add({point,asset,action,at,now,prior},row) {
    const stamp=Date.parse(at);
    if (!Number.isFinite(stamp)) return;
    if (action==='picked') {
      if (!['image','video'].includes(asset?.kind) || !['landscape','portrait','square'].includes(now)) return;
      const date=calendar.format(stamp), topic=asset.kind==='image'?'pickedImage':'pickedVideo';
      // Reopening a room or choosing the same file again on one day cannot
      // turn a single alternative into a majority.
      picks.set(date+'/'+asset.id,{date,id:asset.id,values:{[topic]:now}});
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
    outputs.set(id,{id,action,stamp,job:exact?.job,values:{medium:kind,...exact?.values}});
  }
  function finish({recording,incomplete},hidden) {
    const buckets=new Map(topics.filter(t=>!hidden.includes(t)).map(t=>[t,new Map()]));
    function note({id,date,values}) {
      for (const [topic,value] of Object.entries(values)) {
        const days=buckets.get(topic);
        if (!days || !value) continue;
        if (!days.has(date)) days.set(date,[]);
        days.get(date).push({id,value});
      }
    }
    const jobs=new Set();
    for (const event of [...outputs.values()].sort((a,b)=>b.stamp-a.stamp||a.id.localeCompare(b.id))) {
      if (event.job && jobs.has(event.job)) continue;
      if (event.job) jobs.add(event.job);
      note({...event,date:calendar.format(event.stamp)});
    }
    for (const event of changes.values()) note(event);
    for (const event of picks.values()) note(event);
    const items=[];
    let availableDays=0;
    for (const [topic,bucket] of buckets) {
      availableDays=Math.max(availableDays,bucket.size);
      if (bucket.size<3) continue;
      const days=[...bucket.keys()].sort().slice(-14).map(date=>{
        const records=bucket.get(date), value=majority(records.map(r=>r.value));
        const counts={};
        for (const r of records) counts[r.value]=(counts[r.value]||0)+1;
        // Limit drill-down only. All counts and votes use the complete day.
        return {date,value,counts,points:records.slice(0,200)};
      });
      const recent=period(days.slice(-7)), earlier=period(days.slice(0,-7));
      items.push({topic,recent,earlier});
    }
    const rank=({recent,earlier})=>!recent.top?2:earlier.top && earlier.top!==recent.top?0:1;
    items.sort((a,b)=>rank(a)-rank(b));
    return {items,availableDays,hidden,recording,incomplete};
  }
  return {receipt,add,finish};
}
