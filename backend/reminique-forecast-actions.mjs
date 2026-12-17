import { keyOf,receiptKey } from './reminique-creation.mjs';
import { axis } from '../src/reminique-forecast.js';
import { trialValues } from './reminique-retries.mjs';
import { observeSituation,permitsSituation } from './reminique-situation.mjs';
import { inputUse } from './reminique-result-feedback.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';
import { revisionKey } from './reminique-evidence.mjs';
import { verifiedForecastOutputs } from './reminique-forecast-outputs.mjs';

const day=86400000;
const hash=(key,value)=>keyOf(key,['setting',value]);
const group=(key,point)=>point.kind==='edit'?keyOf(key,trialValues(point,0)):point.series;
const size=point=>point.kind==='edit'?point.fontSize:point[axis[point.kind].field];
const alive=item=>item&&!item.deletedAt&&!item.purgedAt;
const runKey=(kind,env,id)=>receiptKey([kind,env,id]);
const date=at=>new Date(at).toDateString();

// Store only equality keys for issued forecasts, newly attached runs and
// pointers to real input events. No additional copy of a draft or media.
export function createForecastActions(db,history,settings){
  if(!history?.onForecastCommit||!history.forecastAsset||!history.forecastMedia)
    return {issued(){},assess:async()=>[]};
  db.exec(`CREATE TABLE IF NOT EXISTS companion_forecast_scope(
    target TEXT PRIMARY KEY,owner TEXT NOT NULL,series TEXT NOT NULL,value TEXT NOT NULL,shown TEXT);
    CREATE TABLE IF NOT EXISTS companion_forecast_runs(
    target TEXT NOT NULL,run TEXT NOT NULL,value TEXT NOT NULL,at INTEGER NOT NULL,
    PRIMARY KEY(target,run));
    CREATE TABLE IF NOT EXISTS companion_forecast_uses(seq INTEGER PRIMARY KEY,stamp TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS companion_drop_actions AFTER DELETE ON companion_forecasts BEGIN
      DELETE FROM companion_forecast_scope WHERE target=OLD.target;
    END;
    CREATE TRIGGER IF NOT EXISTS companion_finish_actions AFTER UPDATE OF result ON companion_forecasts
    WHEN NEW.result IS NOT NULL BEGIN
      DELETE FROM companion_forecast_scope WHERE target=NEW.target;
    END;
    CREATE TRIGGER IF NOT EXISTS companion_cleanup_actions AFTER DELETE ON companion_forecast_scope BEGIN
      DELETE FROM companion_forecast_runs WHERE target=OLD.target;
      DELETE FROM companion_forecast_uses WHERE NOT EXISTS(SELECT 1 FROM companion_forecast_scope);
    END;`);
  const pending=db.prepare(`SELECT s.*,f.kind,f.at,f.expected FROM companion_forecast_scope s
    JOIN companion_forecasts f USING(target) WHERE f.result IS NULL AND f.at>? ORDER BY f.at DESC`);
  const start=db.prepare('INSERT OR IGNORE INTO companion_forecast_scope VALUES(?,?,?,?,?)');
  const add=db.prepare('INSERT OR IGNORE INTO companion_forecast_runs VALUES(?,?,?,?)');
  const use=db.prepare('INSERT OR IGNORE INTO companion_forecast_uses VALUES(?,?)');
  const runs=db.prepare('SELECT * FROM companion_forecast_runs WHERE target=? ORDER BY at DESC LIMIT 48');
  const trim=db.prepare('DELETE FROM companion_forecast_runs WHERE target=? AND rowid IN (SELECT rowid FROM companion_forecast_runs WHERE target=? ORDER BY at DESC LIMIT -1 OFFSET 48)');
  const hasRun=db.prepare('SELECT 1 FROM companion_forecast_runs WHERE at>? LIMIT 1');
  const version=asset=>{
    const row=history.forecastAsset?.(asset);
    if(row?.id===asset&&row.availability==='available'&&row.signature)return revisionKey(asset,row.signature);
  };
  function issued(target,owner,point,request){
    start.run(target,owner,group(owner,point),hash(owner,request.value??size(point)),point.result??null);
  }
  function remember(s,run,point,at){
    if(!point||group(s.owner,point)!==s.series||!size(point))return;
    if(add.run(s.target,run,hash(s.owner,size(point)),at).changes)trim.run(s.target,s.target);
  }
  function attached(s,previous,next,at){
    const kind=s.kind;
    if(kind==='edit'){
      const work=next.works.find(w=>alive(w)&&keyOf(kind,w.id)===s.owner);
      if(!work)return;
      for(const job of next.jobs){
        if(!job.saved?.assetId||job.workId!==work.id||job.workRevision!==work.revision||
          previous.jobs.some(j=>j.id===job.id&&j.saved?.assetId))continue;
        const point=observeSituation(s.owner,kind,work,next,job.id);
        if(!point||point.mode!=='export'||!(Date.parse(job.createdAt)>s.at||point.result===s.shown))continue;
        // A saved-draft forecast may be checked against its matching export.
        if(!s.shown){point.basis='saved';delete point.mode;}
        remember(s,runKey(kind,null,job.id),{kind,...point},at);
      }
      return;
    }
    const w=next.items.find(w=>alive(w)&&keyOf(kind,w.id)===s.owner);
    const old=w&&previous?.items?.find(item=>item.id===w.id);
    if(!alive(old)||old.restoredAt!==w.restoredAt)return;
    const p=observeSituation(s.owner,kind,w,null,null,kind);
    if(!p?.series)return;
    const prior=new Set(old.snapshot?.jobIds??[]);
    for(const id of w.snapshot.jobIds??[]){
      if(!id||prior.has(id))continue;
      const env=kind==='voice'||kind==='motion'?null:w.snapshot.jobEnvironments?.[id];
      if(env!==undefined)remember(s,runKey(kind,env,id),{kind,...p},at);
    }
  }
  let initialized=false;
  function committed(kind,before,after,events){
    if(!isWorkspaceRequest())return;
    const at=Date.now(),list=pending.all(at-30*day);
    if(!list.length)return;
    const state=settings();
    if(!state.active||!permitsSituation(kind,state.omitted))return;
    const available=list.filter(s=>s.at<at&&permitsSituation(s.kind,state.omitted));
    if(!available.length)return;
    if(!initialized){
      db.exec(`CREATE TRIGGER IF NOT EXISTS companion_forget_use AFTER DELETE ON memory_events BEGIN
        DELETE FROM companion_forecast_uses WHERE seq=OLD.seq;
      END;`);
      initialized=true;
    }
    const owners=new Set(events.map(e=>e.owner));
    for(const s of available)if(s.kind===kind&&owners.has('w:'+s.owner))attached(s,before,after,at);
    if(!hasRun.get(at-30*day))return;
    const restored=new Set(events.filter(e=>e.action==='restored').map(e=>e.owner));
    let added=false;
    for(const e of events){
      if(restored.has(e.owner)||!inputUse(kind,e.action,e.was,e.now))continue;
      const stamp=version(e.asset);
      if(stamp&&use.run(e.seq,stamp).changes)added=true;
    }
    if(added)db.prepare(`DELETE FROM companion_forecast_uses WHERE seq IN (
      SELECT seq FROM companion_forecast_uses ORDER BY seq DESC LIMIT -1 OFFSET 4096)
      OR seq IN (SELECT u.seq FROM companion_forecast_uses u JOIN memory_events e ON e.seq=u.seq WHERE e.at<?)`).run(new Date(at-30*day).toISOString());
  }
  history.onForecastCommit?.(committed);
  let eventTable;
  function uses(output,s,state,catalog){
    eventTable??=db.prepare(`SELECT e.owner,e.at,u.stamp FROM memory_events e
    JOIN companion_forecast_uses u ON u.seq=e.seq WHERE e.asset=? AND e.at>=?
    AND NOT EXISTS(SELECT 1 FROM memory_events later WHERE later.owner=e.owner AND later.asset=e.asset
      AND later.seq>e.seq AND later.action IN ('removed','role','added'))
    ORDER BY e.seq LIMIT 64`);
    const {asset,stamp,at}=output;
    return eventTable.all(asset,new Date(at).toISOString()).flatMap(e=>{
      const key=e.owner.slice(2),w=catalog.get(key),time=Date.parse(e.at);
      if(!w||key===s.owner||!permitsSituation(w.kind,state.omitted)||e.stamp!==stamp||!(time>at&&time<=Date.now()))return [];
      return [{key,day:date(time)}];
    });
  }
  async function assess(live,state,catalog,signal){
    if(!state.active||!live.size||!db.prepare('SELECT 1 FROM companion_forecast_uses LIMIT 1').get())return [];
    const scopes=pending.all(Date.now()-30*day).filter(s=>live.has(s.target)&&
      catalog.get(s.owner)?.kind===s.kind&&permitsSituation(s.kind,state.omitted));
    const source=new Map();
    for(const s of scopes)for(const run of runs.all(s.target)){
      if(!source.has(run.run))source.set(run.run,[]);
      source.get(run.run).push({...run,scope:s});
    }
    if(!source.size)return [];
    const outputs=await verifiedForecastOutputs(db,history,source,runKey,hash,signal);
    const totals=new Map();
    for(const s of scopes){
      const evidence=outputs.get(s.target)??[];
      const seen=evidence.flatMap(o=>uses(o,s,state,catalog).map(u=>({...u,output:o})));
      const cue=forecastCue(s,evidence,seen);
      if(!cue)continue;
      const bucket=s.kind+(cue.strong?'-repeated':cue.changed?'-changed':'-once');
      const t=totals.get(bucket)??{kind:s.kind,support:0,contradict:0,strong:0,changed:0};
      t[cue.direction]++;
      if(cue.strong)t.strong++;
      if(cue.changed)t.changed++;
      totals.set(bucket,t);
    }
    return [...totals.values()];
  }
  return {issued,assess};
}

// One setting, one tentative interpretation. Never turn a save, removal,
// another take at the same setting, or silence into a success or failure.
export function forecastCue(scope,outputs,uses){
  const exact=outputs.filter(o=>o.value===scope.value);
  if(!exact.length)return;
  const first=Math.min(...exact.map(o=>o.at));
  const later=outputs.filter(o=>o.value!==scope.value&&o.at>first);
  const changes=new Set(later.map(o=>o.value)).size>=2;
  const reused=uses.filter(u=>u.output.value===scope.value);
  const alternative=uses.some(u=>u.output.value!==scope.value&&u.output.at>first);
  if(reused.length&&(alternative||changes))return;
  const latest=Math.max(...outputs.map(o=>o.at));
  // Trying another version is neutral. Only the last completed alternative
  // can suggest a change of direction, and ties don't establish order.
  const changed=!reused.length&&changes&&new Set(outputs.filter(o=>o.at===latest).map(o=>o.value)).size===1&&
    uses.some(u=>u.output.value!==scope.value&&u.output.at===latest);
  if(!reused.length&&!changed)return;
  const strong=!changed&&new Set(reused.map(u=>u.key)).size>=2&&new Set(reused.map(u=>u.day)).size>=2;
  return {direction:(scope.expected==='worked')!==changed?'support':'contradict',strong,changed};
}
