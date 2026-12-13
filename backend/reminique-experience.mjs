import { randomUUID } from 'node:crypto';
import { permitsMemory } from './reminique-dreams.mjs';

const day=86400000;
const failure=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const invalid=()=>failure(400,'Invalid proposal experience.');
const stale=()=>failure(409,'Proposal experience changed.');
const quote=({origin,id,kind,stamp,text,time})=>JSON.stringify([origin,id,kind,stamp,text,time]);

// Only a successful conversation can create a row. The draft, message,
// provider, work title and proposal itself are not part of this journal.
export function createExperience({db,digest,collect,moves}){
  db.exec(`CREATE TABLE IF NOT EXISTS proposal_experience(
    id TEXT PRIMARY KEY, pair TEXT NOT NULL, kind TEXT NOT NULL, technique TEXT NOT NULL,
    a TEXT NOT NULL, b TEXT NOT NULL, at INTEGER NOT NULL, rating TEXT NOT NULL,
    pausedUntil INTEGER NOT NULL, revision INTEGER NOT NULL, UNIQUE(pair,kind,technique)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS proposal_control(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL,revision INTEGER NOT NULL);
    INSERT OR IGNORE INTO proposal_control VALUES(1,1,0)`);
  const control=db.prepare('SELECT enabled,revision FROM proposal_control WHERE id=1');
  const pending=new Map();
  const prune=()=>{
    db.prepare('DELETE FROM proposal_experience WHERE at<=? OR id IN (SELECT id FROM proposal_experience ORDER BY at DESC,rowid DESC LIMIT -1 OFFSET 90)').run(Date.now()-90*day);
    for(const [key,row] of pending)if(row.until<=Date.now())pending.delete(key);
  };
  prune();
  function available({enabled,sources,excluded,omitted}){
    prune();
    const all=db.prepare('SELECT * FROM proposal_experience ORDER BY at DESC,rowid DESC').all();
    const prefs=control.get();
    const revision=digest([prefs.revision,all.map(r=>[r.id,r.revision])]);
    const byQuote=new Map(),live=new Map();
    if(enabled)for(const {info,lines,token} of sources)for(const {text,time} of lines){
      const key=digest(token.startsWith('m:')?token:[token,text,time]);
      byQuote.set(quote({...info,text,time}),key);
      live.set(key,info.name);
    }
    const rows=all.filter(r=>live.has(r.a)&&live.has(r.b)&&!excluded.has(r.pair)&&
      moves[r.kind]?.some(m=>m[1]===r.technique&&permitsMemory(omitted,r.kind,m[0])&&permitsMemory(omitted,r.kind,m[1])));
    const describe=r=>({
      id:r.id,revision:r.revision,kind:r.kind,technique:moves[r.kind].find(m=>m[1]===r.technique).slice(0,2),
      at:r.at,rating:r.rating,name:live.get(r.a),other:live.get(r.b),
      pausedUntil:r.pausedUntil,
    });
    return {rows,revision,byQuote,describe,recording:!!prefs.enabled,any:!!all.length};
  }
  function guide(data,kind){
    const {rows,revision,recording}=available(data);
    const paused=new Set(),scores=new Map();
    for(const r of rows){
      if(!recording||r.kind!==kind)continue;
      const age=Math.max(0,(Date.now()-r.at)/day);
      if(r.pausedUntil>Date.now()){
        paused.add(r.technique);
        continue;
      }
      // Two distinct pairs are required even after an explicit endorsement.
      const score=scores.get(r.technique)||{count:0,weight:0};
      score.count++;
      score.weight+=(r.rating==='helpful'?2:1)*Math.pow(.5,age/30);
      scores.set(r.technique,score);
    }
    const pick=[...scores].filter(([key,s])=>!paused.has(key)&&s.count>=2&&s.weight>=1.25)
      .sort((a,b)=>b[1].weight-a[1].weight)[0];
    return {revision,paused,preferred:pick?.[0],count:pick?.[1].count};
  }
  function issue(scope,pair,kind,technique,idea){
    if(!control.get().enabled)return;
    const receipt=randomUUID();
    if(pending.size>=64)pending.delete(pending.keys().next().value);
    pending.set(receipt,{scope,pair:pair.id,evidence:pair.evidence,kind,technique,line:digest(idea),until:Date.now()+3600000});
    return receipt;
  }
  async function discuss({scope,work,signal,message,receipts}){
    const lines=new Set(message.split(/\r?\n/).map(digest));
    const data=await collect({scope,work,signal,writing:true,showHidden:false});
    signal.throwIfAborted();
    if(!data.enabled||!control.get().enabled)return [];
    const {byQuote,describe}=available(data),results=[];
    for(const receipt of receipts){
      const p=pending.get(receipt);
      if(!p||scope!==p.scope||!lines.has(p.line))continue;
      const pair=data.items.find(i=>i.evidence===p.evidence);
      if(!pair)continue;
      const a=byQuote.get(quote(pair.first)),b=byQuote.get(quote(pair.second));
      if(!a||!b)continue;
      const row=db.prepare(`INSERT INTO proposal_experience VALUES(?,?,?,?,?,?,?,'discussed',0,0)
        ON CONFLICT(pair,kind,technique) DO NOTHING RETURNING *`)
        .get(randomUUID(),pair.id,p.kind,p.technique,a,b,Date.now());
      pending.delete(receipt);
      if(row)results.push(describe(row));
    }
    prune();
    return results;
  }
  function reset(id){
    pending.clear();
    if(!id)db.exec('DELETE FROM proposal_experience');
    else{
      const key=digest('m:'+id);
      db.prepare('DELETE FROM proposal_experience WHERE a=? OR b=?').run(key,key);
    }
  }
  function hide(pair){
    // Hiding is reversible. Retain feedback but exclude the pair until restored.
    for(const [key,p] of pending)if(p.pair===pair)pending.delete(key);
  }
  async function handle(body,signal){
    const {action,id,revision,rating}=body,n=Object.keys(body).length;
    if(action==='experience'&&n!==1)throw invalid();
    if(action==='experienceRecording'&&(n!==3||typeof revision!=='string'||typeof body.enabled!=='boolean'))throw invalid();
    if(action==='clearExperience'&&(n!==2||typeof revision!=='string'))throw invalid();
    if(action==='rateProposal'&&(n!==4||typeof id!=='string'||!Number.isSafeInteger(revision)||
      !['helpful','pause','resume','discussed','forget'].includes(rating)))throw invalid();
    const data=await collect({signal,writing:true,showHidden:false});
    signal?.throwIfAborted();
    const view=available(data);
    if(action==='experience')return {enabled:data.enabled,recording:view.recording,revision:view.revision,any:view.any,items:view.rows.map(view.describe)};
    if(action==='experienceRecording'){
      if(view.revision!==revision)throw stale();
      db.prepare('UPDATE proposal_control SET enabled=?, revision=revision+1 WHERE id=1').run(+body.enabled);
      pending.clear();
      return {recording:body.enabled};
    }
    if(action==='clearExperience'){
      if(view.revision!==revision)throw stale();
      reset();return {cleared:true};
    }
    const row=view.rows.find(r=>r.id===id&&r.revision===revision);
    if(!row)throw stale();
    if(rating==='pause'||rating==='resume'){
      const until=rating==='pause'?Date.now()+7*day:0;
      db.prepare('UPDATE proposal_experience SET pausedUntil=?,revision=revision+1 WHERE kind=? AND technique=?')
        .run(until,row.kind,row.technique);
      for(const [key,p] of pending)if(p.kind===row.kind&&p.technique===row.technique)pending.delete(key);
      return view.describe({...row,pausedUntil:until,revision:revision+1});
    }
    if(rating==='forget'){
      for(const [key,p] of pending)if(p.pair===row.pair&&p.kind===row.kind&&p.technique===row.technique)pending.delete(key);
      db.prepare('DELETE FROM proposal_experience WHERE id=?').run(id);
      return {forgotten:true};
    }
    const next=db.prepare('UPDATE proposal_experience SET rating=?,at=?,revision=revision+1 WHERE id=? RETURNING *').get(rating,Date.now(),id);
    return view.describe(next);
  }
  return {issue,guide,discuss,handle,reset,hide};
}
