import { createHash } from 'node:crypto';
import { receiptKey as digest } from './reminique-keys.mjs';

const day=86400000;
const point=({asset,observed,when,lean,reason})=>({id:asset,stamp:observed,when,lean,reason});
const changed=()=>Object.assign(new Error('The question changed.'),{statusCode:409});

/** One look at a work, whatever it is called. */
export function sampleKey(media){
  const h=createHash('sha256');
  for(const frame of media.images)h.update(frame);
  if(media.pcm)h.update(media.pcm);
  return h.digest('hex');
}
// What drew it to the works it looked at, and what it wonders about them. `lean`: "fit" when a work speaks to its own taste
// (reminique-own.mjs), "surprise" when it draws it in all the same, "pass" when it does not. Older rows name a treatment
// that drew it in; they count like "fit".
export function createCuriosity(db){
  db.exec(`
    CREATE TABLE IF NOT EXISTS taste_choices(
      asset TEXT NOT NULL,observed INTEGER NOT NULL,origin TEXT NOT NULL,stamp INTEGER NOT NULL,
      sample_key TEXT NOT NULL,lean TEXT NOT NULL,reason TEXT NOT NULL,PRIMARY KEY(asset,origin));
    CREATE TRIGGER IF NOT EXISTS taste_remove_sample AFTER DELETE ON impressions BEGIN
      DELETE FROM taste_choices WHERE asset=old.asset;
    END;
    CREATE TRIGGER IF NOT EXISTS taste_replace_sample AFTER INSERT ON impressions BEGIN
      DELETE FROM taste_choices WHERE asset=new.asset AND observed<>new.stamp;
    END;
    DROP TABLE IF EXISTS taste_control;
    CREATE TABLE IF NOT EXISTS curiosity_journal(
      id TEXT PRIMARY KEY,anchor TEXT NOT NULL,peer TEXT NOT NULL,question TEXT NOT NULL DEFAULT '',
      hidden INTEGER NOT NULL DEFAULT 0,offered INTEGER NOT NULL DEFAULT 0,
      later TEXT NOT NULL DEFAULT '',evidence TEXT NOT NULL DEFAULT '',thought TEXT NOT NULL DEFAULT '',
      outlook TEXT NOT NULL DEFAULT '');
    CREATE TRIGGER IF NOT EXISTS curiosity_forget AFTER DELETE ON taste_choices BEGIN
      DELETE FROM curiosity_journal WHERE anchor=old.asset OR peer=old.asset;
      UPDATE curiosity_journal SET later='',evidence='',thought='',outlook='' WHERE later=old.asset;
    END;
    CREATE TRIGGER IF NOT EXISTS curiosity_replace AFTER INSERT ON taste_choices BEGIN
      DELETE FROM curiosity_journal WHERE anchor=new.asset OR peer=new.asset;
      UPDATE curiosity_journal SET later='',evidence='',thought='',outlook='' WHERE later=new.asset;
    END;
  `);
  const choices=db.prepare('SELECT asset,observed,stamp AS "when",sample_key AS key,lean,reason FROM taste_choices ORDER BY stamp DESC,observed DESC');
  const insert=db.prepare("INSERT OR REPLACE INTO taste_choices VALUES(?,?,'',?,?,?,?)");
  const ready=db.prepare('INSERT OR IGNORE INTO curiosity_journal(id,anchor,peer) VALUES(?,?,?)');
  const update=db.prepare('UPDATE curiosity_journal SET question=?,later=?,evidence=?,thought=?,outlook=? WHERE id=? AND hidden=0');
  const journal=db.prepare('SELECT * FROM curiosity_journal ORDER BY rowid'),deferred=new Map();
  // A question already asked stands on its works for as long as they are here. A new one comes from a work that drew it in
  // although it is nothing like its taste.
  function threads(points){
    const byId=new Map(points.map(p=>[p.asset,p])),rows=journal.all(),out=[];
    const add=(row,start,other)=>{
      const base=other||start,newest=points.find(p=>p.when>base.when&&p!==start),kept=row.thought&&byId.get(row.later);
      const later=kept||newest,evidence=later?digest(point(later)):'',question=row.question||'';
      const thought=kept?row.thought:'',outlook=kept?row.outlook:'';
      out.push({id:row.id,version:digest([row.id,evidence,question,thought,outlook]),start:point(start),exception:other?point(other):null,
        strong:other?.lean==='surprise',later:later?point(later):null,question,thought,outlook});
    };
    for(const row of rows){
      const start=byId.get(row.anchor),other=row.peer?byId.get(row.peer):null;
      if(!row.hidden&&start&&(other||!row.peer))add(row,start,other);
    }
    const other=points.find(p=>p.lean==='surprise'&&p.when>Date.now()-90*day&&!rows.some(row=>row.peer===p.asset));
    const start=other&&points.find(p=>p.lean!=='surprise'&&p.when<other.when);
    if(start)add({id:digest([point(start),point(other)])},start,other);
    else if(!rows.length&&points.length)add({id:digest([point(points.at(-1)),null])},points.at(-1),null);
    return out.sort((a,b)=>at(b)-at(a)||Number(!!b.exception)-Number(!!a.exception));
  }
  const at=t=>(t.later||t.exception||t.start).when;
  // What each work was to it. The newest look counts, and copies of one work count once.
  function profile(items){
    const byId=new Map(items.map(row=>[row.id,row])),seen=new Set();
    const points=choices.all().filter(row=>byId.get(row.asset)?.stamp===row.observed&&!seen.has(row.key)&&seen.add(row.key)&&row.lean!=='pass');
    return {reasons:points.map(point),questions:threads(points)};
  }
  const choose=(id,stamp,key,{lean,reason})=>insert.run(id,stamp,stamp,key,lean,reason);
  function save(t,{question,thought='',outlook=''}){
    ready.run(t.id,t.start.id,t.exception?.id||'');
    if(!update.run(question,t.later?.id||'',t.later?digest(t.later):'',thought,outlook,t.id).changes)throw changed();
  }
  function next(list){
    const now=Date.now();
    for(const [key,until] of deferred)if(until<=now)deferred.delete(key);
    return list.find(t=>at(t)>now-90*day&&!deferred.has(t.version)&&(!t.question||(t.later&&!t.thought)));
  }
  return {profile,choose,save,next,defer:t=>deferred.set(t.version,Date.now()+day)};
}
