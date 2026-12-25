import { receiptKey } from './reminique-keys.mjs';
import { localDay } from '../shared/local-day.js';

const windowMs=30*86400000;
export const enoughUses=(days,works,picked)=>Math.min(days,works)>=(picked?2:3);

export function setupUseForecasts(db){
  db.exec(`CREATE TABLE IF NOT EXISTS memory_use_predictions(
    asset TEXT NOT NULL,field TEXT NOT NULL,stream TEXT NOT NULL,
    chosen INTEGER NOT NULL,start INTEGER,basis INTEGER,scoreStart INTEGER,recentStart INTEGER,
    target TEXT,used INTEGER,issued INTEGER,picked INTEGER,forecast TEXT,score TEXT,
    PRIMARY KEY(asset,field)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_prediction_stream ON memory_use_predictions(stream,used);
    CREATE TRIGGER IF NOT EXISTS memory_prediction_drop AFTER DELETE ON memory_use_settings BEGIN
      DELETE FROM memory_use_predictions WHERE asset=OLD.asset AND field=OLD.field;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_prediction_withdraw AFTER DELETE ON memory_use_actions BEGIN
      DELETE FROM memory_use_predictions WHERE asset=OLD.asset AND field=OLD.field
        AND (target=OLD.target OR (OLD.target='picked' AND picked=1));
    END;
    CREATE TRIGGER IF NOT EXISTS memory_prediction_retract AFTER DELETE ON memory_use_predictions
    WHEN OLD.used IS NOT NULL BEGIN
      UPDATE memory_use_predictions SET forecast=NULL
        WHERE stream=OLD.stream AND used>OLD.used AND basis<=OLD.used;
      UPDATE memory_use_predictions SET score=NULL
        WHERE stream=OLD.stream AND used>OLD.used AND scoreStart<=OLD.used;
    END;`);
}

// No backfill. A setting alone is not a choice. Freeze a forecast only on reuse.
export function registerUse(db,{asset,field,kind,scene,scope,conditions,parent,independent,outcome,at,chosen=at}){
  if(parent||conditions==='!'||!(independent||outcome==='direct')||
     !['shape','seconds','bpm','instruction','generateAudio'].includes(field))return;
  db.prepare('INSERT INTO memory_use_predictions(asset,field,stream,chosen) VALUES(?,?,?,?)')
    .run(asset,field,receiptKey([scope,kind,scene,field,conditions||'{}']),chosen);
}

function predict(rows){
  const groups=new Map();
  for(const [i,r] of rows.entries()){
    const g=groups.get(r.value)||{value:r.value,n:0,w:0,picked:false};
    g.n++;g.picked||=r.picked;g.w+=2**((i+1-rows.length)/3);
    groups.set(r.value,g);
  }
  const ranked=[...groups.values()].sort((a,b)=>b.w-a.w);
  const first=ranked[0];
  if(!enoughUses(first.n,first.n,first.picked))return {};
  const key=receiptKey(first.value);
  if(groups.size===1)return {baseline:key,recent:key,proven:key};
  if(first.w<0.8*ranked.reduce((sum,g)=>sum+g.w,0)||rows.slice(-2).some(r=>r.value!==first.value))return {};
  const scores=rows.map(r=>r.score?.recent).filter(v=>typeof v==='boolean').slice(-6);
  return scores.length>=3&&scores.filter(Boolean).length>=0.75*scores.length?{recent:key,proven:key}:{recent:key};
}

const history=`SELECT p.*,s.stamp,s.origin,s.kind,s.value,s.at FROM memory_use_predictions p
  JOIN memory_use_settings s USING(asset,field) WHERE s.scope=? AND p.used IS NOT NULL`;

function staleStreams(rows,revisions){
  const stale=new Set();
  for(let i=0;i<rows.length;i+=500){
    const batch=rows.slice(i,i+500),stamps=revisions([...new Set(batch.map(r=>r.asset))]);
    for(const r of batch)if(stamps.get(r.asset)!==r.stamp)stale.add(r.stream);
  }
  return stale;
}

export function recordUse(db,{asset,field,scope,origin},event,time,revisions){
  const current=db.prepare(`SELECT p.stream,s.value,p.chosen,EXISTS(SELECT 1 FROM memory_use_actions
    WHERE asset=p.asset AND field=p.field AND target='picked' AND at<=?) AS picked
    FROM memory_use_predictions p JOIN memory_use_settings s USING(asset,field)
    WHERE p.asset=? AND p.field=? AND p.used IS NULL`).get(event.time,asset,field);
  if(!current||event.time>time||current.chosen>event.time||db.prepare('SELECT 1 FROM memory_use_exports WHERE target=?').get(event.target))return;
  if(db.prepare("SELECT 1 FROM memory_use_actions WHERE asset=? AND field=? AND target NOT IN ('picked',?) LIMIT 1")
    .get(asset,field,event.target))return;
  const all=db.prepare(history+' AND p.stream=? ORDER BY p.used').all(scope,current.stream);
  const last=all.at(-1);
  if(last&&(last.used>=event.time||localDay(last.used)===localDay(event.time))||
     all.some(r=>r.origin===origin||r.target===event.target)||staleStreams(all,revisions).size)return;
  const rows=all.filter(r=>r.used>time-windowMs).map(r=>({...r,score:JSON.parse(r.score)}));
  // Neither delayed verification nor a pre-existing output can settle a later prediction.
  let score=null;
  if(last?.forecast&&last.issued<current.chosen&&last.used>event.time-windowMs){
    const key=receiptKey(current.value);
    score=JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(last.forecast)).map(([k,v])=>[k,v===key])));
  }
  const recentStart=score?last.start:null;
  const sample=[...rows,{...current,score:JSON.parse(score),recentStart,used:event.time}];
  const forecast=predict(sample);
  // A proven forecast may also depend on the evidence of earlier trials.
  const start=sample[0].used;
  const basis=forecast.baseline||!forecast.recent?start:Math.min(start,...sample.filter(r=>typeof r.score?.recent==='boolean').slice(-6).map(r=>r.recentStart));
  const scoreStart=score?last.basis:null;
  db.prepare(`UPDATE memory_use_predictions SET target=?,used=?,issued=?,picked=?,forecast=?,score=?,start=?,basis=?,scoreStart=?,recentStart=?
    WHERE asset=? AND field=? AND used IS NULL`)
    .run(event.target,event.time,time,current.picked,JSON.stringify(forecast),score,start,basis,scoreStart,recentStart,asset,field);
}

// Only aggregate settled trials. No forecast or source value leaves this module.
export function useScores(db,scope,blocked,time,permitted,revisions){
  if(!scope)return [];
  const summary=new Map();
  const rows=db.prepare(history).all(scope).filter(r=>permitted(r.kind,r.field,blocked));
  const stale=staleStreams(rows,revisions);
  for(const {kind,field,score,used,stream} of rows){
    if(stale.has(stream))continue;
    if(!score||used<=time-windowMs||used>time)continue;
    const key=kind+'/'+field,entry=summary.get(key)||{kind,field};
    const result=JSON.parse(score);
    for(const name of ['baseline','recent','proven']){
      const totals=entry[name]??={hit:0,miss:0,hold:0};
      totals[result[name]===undefined?'hold':result[name]?'hit':'miss']++;
    }
    summary.set(key,entry);
  }
  return [...summary.values()];
}
