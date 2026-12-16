import {createHash} from 'node:crypto';

const day=86400000;
const digest=values=>createHash('sha256').update(JSON.stringify(values)).digest('hex');
const point=({asset,observed,when,lean,reason})=>({id:asset,stamp:observed,when,lean,reason});
const changed=()=>Object.assign(new Error('The question changed.'),{statusCode:409});

// Reconstruct the threads from the same currently visible, deduplicated choices
// as taste. No second collection of media, work titles or observations.
export function createCuriosity(db){
  db.exec(`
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
  const get=db.prepare('SELECT * FROM curiosity_journal WHERE id=?');
  const ready=db.prepare('INSERT OR IGNORE INTO curiosity_journal(id,anchor,peer) VALUES(?,?,?)');
  const ensure=t=>ready.run(t.id,t.start.id,t.exception?.id||'');
  const update=db.prepare('UPDATE curiosity_journal SET question=?,later=?,evidence=?,thought=?,outlook=? WHERE id=? AND hidden=0');
  const hide=db.prepare("UPDATE curiosity_journal SET hidden=1,question='',later='',evidence='',thought='',outlook='' WHERE id=?");
  const offer=db.prepare('UPDATE curiosity_journal SET offered=1 WHERE id=? AND offered=0');
  const pending=db.prepare("SELECT 1 FROM curiosity_journal WHERE hidden=0 AND offered=0 AND peer<>'' AND question<>'' LIMIT 1");
  const deferred=new Map();
  function trace(points,verdict){
    const history=points.slice().reverse(),threads=[];
    function add(from,index,strong=false){
      const start=point(history[from]),exception=index>from?point(history[index]):null;
      const later=index<history.length-1?point(history.at(-1)):null;
      // Changes to supporting history can affect invitation eligibility.
      // They must never revive a forgotten question about the same pair.
      const id=digest([start,exception]),row=get.get(id);
      if(row?.hidden)return;
      const evidence=later?digest(later):'';
      const question=row?.question||'';
      const answered=later&&row?.evidence===evidence;
      const thought=answered?row.thought:'',outlook=answered?row.outlook:'';
      const version=digest([id,evidence,question,thought,outlook]);
      threads.push({id,version,start,exception,strong,later,question,thought,outlook});
    }
    // A first impression can start a question. Preserve it when a later
    // exception raises a more specific one, even after the taste has shifted.
    add(0,0);
    let contrast;
    for(let i=1;i<history.length;i++){
      const prior=history[i-1],next=history[i];
      if(next.lean===prior.lean||next.when-prior.when>90*day)continue;
      const strong=verdict(history.slice(Math.max(0,i-7),i).reverse())===prior.lean;
      if(strong||!contrast)contrast=[i-1,i,strong];
    }
    if(contrast)add(...contrast);
    return threads;
  }
  const at=t=>(t.later||t.exception||t.start).when;
  function order(list){
    return list.sort((a,b)=>at(b)-at(a)||Number(!!b.exception)-Number(!!a.exception));
  }
  function save(t,{question,thought='',outlook=''}){
    ensure(t);
    if(!update.run(question,t.later?.id||'',t.later?digest(t.later):'',thought,outlook,t.id).changes)throw changed();
  }
  function forget(t){
    if(!t)throw changed();
    ensure(t);hide.run(t.id);
  }
  function next(list){
    const now=Date.now();
    for(const [key,until] of deferred)if(until<=now)deferred.delete(key);
    return list.find(t=>at(t)>now-90*day&&!deferred.has(t.version)&&(!t.question||(t.later&&!t.thought)));
  }
  function invite(list,kind,items,claim){
    const media={image:'image',character:'image',video:'video',canvas:'video',edit:'video',music:'audio',voice:'audio'}[kind];
    const t=list.find(t=>t.strong&&t.question&&!get.get(t.id)?.offered&&t.exception.when>Date.now()-7*day&&
      items.some(item=>item.id===t.exception.id&&item.kind===media));
    const turn=t&&claim?.();
    if(!turn)return {invite:false};
    offer.run(t.id);
    return {invite:true,...turn,curiosity:t.id};
  }
  return {trace,order,save,forget,next,invite,waiting:()=>!!pending.get(),
    defer:t=>deferred.set(t.version,Date.now()+day)};
}
