import {createHash} from 'node:crypto';
import {createCuriosity} from './reminique-curiosity.mjs';

// Only the local critic makes these choices. Views, saves, user preferences
// and the frequency with which something appears are deliberately absent.
const pairs=[
  ['spare','layered'],['softLight','hardLight'],['muted','saturated'],
  ['lingering','quick'],['steady','syncopated'],['intimate','spacious'],
];
const visual=['image','video'],audible=['audio','video'];
const modes=[visual,visual,visual,['video'],audible,audible];
export function alternatives(kind,sample){
  const sound=sample.segments.length&&!sample.silent;
  return pairs.flatMap((pair,i)=>modes[i].includes(kind)&&(i<4||sound)&&(i!==3||sample.frames.length>1)?pair:[]);
}

const day=86400000;
const digest=value=>createHash('sha256').update(value).digest('hex');
export function sampleKey(media){
  const h=createHash('sha256');
  for(const frame of media.images)h.update(frame);
  if(media.pcm)h.update(media.pcm);
  return h.digest('hex');
}
// One independent choice per work. A change of mind replaces its earlier
// contribution; the journal still owns the underlying comparison.
export function traceTaste(choices,now=Date.now(),explore){
  const newest=[...choices].sort((a,b)=>b.when-a.when||b.observed-a.observed);
  const seen=new Set(),unique=[];
  for(const point of newest){
    if(seen.has(point.key))continue;
    seen.add(point.key);
    if(point.lean!=='pass')unique.push(point);
  }
  const tracks=[];
  for(const options of pairs){
    const points=unique.filter(p=>options.includes(p.lean));
    if(!points.length)continue;
    const verdict=events=>{
      const recent=events.slice(0,7);
      const scores=[0,0],counts=[0,0];
      for(const [i,event] of recent.entries()){
        const side=options.indexOf(event.lean);
        scores[side]+=Math.pow(.8,i)*Math.pow(.5,Math.max(0,recent[0].when-event.when)/(60*day));
        counts[side]++;
      }
      // A single new result cannot become an established preference.
      const best=scores[0]>=scores[1]?0:1;
      return counts[best]>=3&&scores[best]>=1.45&&scores[best]>=2*scores[1-best]?options[best]:null;
    };
    const leading=verdict(points);
    if(explore)explore(points,verdict);
    const past=leading&&points.length>=6
      ?points.slice(1).findIndex((_,i)=>{const old=verdict(points.slice(i+1));return old&&old!==leading;}):-1;
    const quiet=now-points[0].when>90*day;
    const phase=quiet?'past':leading?'settled':points.length<3?'early':'mixed';
    tracks.push({options,phase,current:quiet?null:leading,previous:past>=0?options.find(k=>k!==leading):null,
      points:points.slice(0,7).reverse().map(({asset,observed,when,lean,reason,origin})=>
        ({id:asset,stamp:observed,when,lean,reason,revisited:!!origin}))});
  }
  return tracks.sort((a,b)=>Number(!!b.current)-Number(!!a.current)||b.points.at(-1).when-a.points.at(-1).when);
}

export function createTaste(db){
  db.exec(`
    CREATE TABLE IF NOT EXISTS taste_control(
      id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL,revision INTEGER NOT NULL);
    INSERT OR IGNORE INTO taste_control VALUES(1,1,0);
    CREATE TABLE IF NOT EXISTS taste_choices(
      asset TEXT NOT NULL,observed INTEGER NOT NULL,origin TEXT NOT NULL,stamp INTEGER NOT NULL,
      sample_key TEXT NOT NULL,lean TEXT NOT NULL,reason TEXT NOT NULL,PRIMARY KEY(asset,origin));
    CREATE TRIGGER IF NOT EXISTS taste_remove_sample AFTER DELETE ON impressions BEGIN
      DELETE FROM taste_choices WHERE asset=old.asset;
    END;
    CREATE TRIGGER IF NOT EXISTS taste_replace_sample AFTER INSERT ON impressions BEGIN
      DELETE FROM taste_choices WHERE asset=new.asset AND observed<>new.stamp;
    END;
    CREATE TRIGGER IF NOT EXISTS taste_remove_review AFTER DELETE ON dream_reflections BEGIN
      DELETE FROM taste_choices WHERE origin=old.dream;
    END;
    CREATE TRIGGER IF NOT EXISTS taste_replace_review AFTER INSERT ON dream_reflections BEGIN
      DELETE FROM taste_choices WHERE origin=new.dream;
    END;
  `);
  const prefs=db.prepare('SELECT enabled,revision FROM taste_control WHERE id=1');
  const all=db.prepare('SELECT asset,observed,origin,stamp AS "when",sample_key AS key,lean,reason FROM taste_choices');
  const initial=db.prepare("SELECT sample_key FROM taste_choices WHERE asset=? AND observed=? AND origin=''");
  const insert=db.prepare('INSERT OR REPLACE INTO taste_choices VALUES(?,?,?,?,?,?,?)');
  function write(item,choice,origin='',when=Date.now(),key){
    if(!choice||!prefs.get().enabled)return;
    // Earlier versions did not store a sample fingerprint. Deduplicate
    // those conservatively by their original, bounded observations.
    const {scene,timeline,sound}=item.content;
    const identity=key||initial.get(item.id,item.stamp)?.sample_key||
      digest(JSON.stringify([item.kind,scene,timeline,sound,item.sample.frames,item.sample.wave]));
    insert.run(item.id,item.stamp,origin,when,identity,choice.lean,choice.reason);
  }
  function update(action,revision,enabled){
    const prior=prefs.get();
    if(prior.revision!==revision)throw Object.assign(new Error('Taste settings changed.'),{statusCode:409});
    db.exec('BEGIN IMMEDIATE');
    try{
      if(action==='clearTaste')db.exec('DELETE FROM taste_choices');
      db.prepare('UPDATE taste_control SET enabled=?,revision=revision+1 WHERE id=1').run(action==='clearTaste'?prior.enabled:+enabled);
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  const curiosity=createCuriosity(db);
  async function profile(items,getDreams,includeQuestions=false){
    const {enabled,revision}=prefs.get();
    const base={enabled:!!enabled,revision,tracks:[],judged:[]};
    if(!enabled||!items.length)return base;
    const byId=new Map(items.map(row=>[row.id,row]));
    const rows=all.all().filter(r=>byId.get(r.asset)?.stamp===r.observed);
    const reviews=rows.some(r=>r.origin)?new Map((await getDreams()).map(d=>[d.id,d.reflection])):new Map();
    const choices=new Map();
    for(const row of rows){
      if(row.origin){
        const review=reviews.get(row.origin);
        if(!review||review.when!==row.when||review.asset!==row.asset||review.stamp!==row.observed)continue;
      }
      const before=choices.get(row.asset);
      if(!before||before.when<row.when||(!before.origin&&row.origin&&before.when===row.when))choices.set(row.asset,row);
    }
    const questions=[];
    const tracks=traceTaste(choices.values(),Date.now(),includeQuestions?(points,verdict)=>{
      questions.push(...curiosity.trace(points,verdict));
    }:undefined);
    return {...base,tracks,judged:[...choices.keys()],...(includeQuestions?{questions:curiosity.order(questions)}:{})};
  }
  return {write,profile,update,curiosity,settings:()=>prefs.get()};
}

// Only an aesthetic direction can travel into a local suggestion. The names,
// reasons and identities of unrelated works remain in the private panel.
export function tasteCue(profile,items){
  const possible=new Set(items.flatMap(item=>alternatives(item.kind,item.sample)));
  return profile.tracks.map(t=>t.current).find(k=>k&&possible.has(k));
}
