import { createForecastActions } from './reminique-forecast-actions.mjs';
import { keyOf } from './reminique-creation.mjs';
import { trialValues } from './reminique-retries.mjs';
import { axis, needsCaution, minimumChecks } from '../shared/reminique-forecast.js';

const lifetime=30*86400000;
// The same identity must be computable from a hypothetical setting and a
// later observation. Never store the request, media, value or provider reply.
function identity(key,point,root,value){
  const {kind,series}=point;
  if(kind==='edit')return root&&keyOf(key,[root,...trialValues(point,value)]);
  if(series&&Object.hasOwn(axis,kind))return keyOf(key,[kind,series,value??point[axis[kind].field]]);
}

export function createForecastReview(db,eligible,history,settings,onUse){
  db.exec(`CREATE TABLE IF NOT EXISTS companion_forecasts(
      target TEXT PRIMARY KEY,kind TEXT NOT NULL,at INTEGER NOT NULL,
      expected TEXT NOT NULL,evidence TEXT NOT NULL,assets TEXT NOT NULL,result TEXT);
    CREATE TRIGGER IF NOT EXISTS companion_forecast_forget AFTER DELETE ON companion_memories
    WHEN OLD.kind IN ('remedy','trial','solution')
    BEGIN
      DELETE FROM companion_forecasts WHERE result=OLD.id OR OLD.id IN (SELECT value FROM json_each(evidence));
    END;
    CREATE TRIGGER IF NOT EXISTS companion_forecast_strip AFTER UPDATE OF content ON companion_memories
    WHEN json_type(OLD.content,'$.situation') IS NOT NULL AND json_type(NEW.content,'$.situation') IS NULL
    BEGIN
      DELETE FROM companion_forecasts WHERE result=OLD.id OR OLD.id IN (SELECT value FROM json_each(evidence));
    END;`);
  const actions=createForecastActions(db,history,settings,onUse);
  const expire=db.prepare('DELETE FROM companion_forecasts WHERE at<=?');
  expire.run(Date.now()-lifetime);
  const ready=db.prepare('SELECT 1 FROM companion_forecasts WHERE kind=? AND result IS NOT NULL AND at>? LIMIT 1 OFFSET ?');
  const recent=db.prepare(`SELECT f.* FROM companion_forecasts f JOIN companion_memories m ON m.id=f.result
    WHERE m.at=? AND json_extract(m.content,'$.workKey')=? AND f.at>?`);
  const put=db.prepare('INSERT OR IGNORE INTO companion_forecasts VALUES(?,?,?,?,?,?,NULL)');
  const trim=db.prepare('DELETE FROM companion_forecasts WHERE rowid IN (SELECT rowid FROM companion_forecasts ORDER BY at DESC LIMIT -1 OFFSET 256)');
  const latest=db.prepare('SELECT max(at) at FROM companion_forecasts');
  const select=db.prepare('SELECT * FROM companion_forecasts WHERE (? IS NULL OR kind=?) ORDER BY at DESC');
  const grade=db.prepare('UPDATE companion_forecasts SET result=? WHERE target=? AND at<?');
  const premature=db.prepare('DELETE FROM companion_forecasts WHERE target=? AND at>=?');
  const clear=db.prepare('DELETE FROM companion_forecasts');
  function issue(key,point,request,root,estimate,evidence,at){
    if(!evidence?.length||!['likely','risk'].includes(estimate.direction))return;
    const target=identity(key,point,root,request.value);
    if(!target)return;
    expire.run(Date.now()-lifetime);
    // One prediction per condition. Retrying a provider or asking in
    // another room must not replace the first answer or renew its lifetime.
    const inserted=put.run(target,point.kind,at,estimate.direction==='likely'?'worked':'failed',
      JSON.stringify([...new Set(evidence)]),JSON.stringify(point.assets??[]));
    if(inserted.changes)actions.issued(target,key,point,request);
    trim.run();
  }
  const open=db.prepare('SELECT 1 FROM companion_forecasts WHERE target=? AND result IS NULL AND at<?');
  function observe(row,id,at,point){
    if(!row.outcome||!row.situation||(!row.retryOf&&row.kind!=='trial'))return;
    const target=identity(row.workKey,row.situation,row.retryOf);
    if(!target)return;
    // The user may have reported the result before an asynchronous reply
    // completed. No credit for a forecast made after hearing the answer.
    premature.run(target,at);
    // A correction replaces the outcome. Never replace the earlier reading
    // with a guess reconstructed from actions after the first answer.
    if(actions.finish&&open.get(target,at))actions.finish(target,point,at,row.outcome);
    grade.run(id,target,at);
  }
  function feedback(state,key,at){
    if(!state.active||!at)return;
    const row=recent.get(at,key,Date.now()-lifetime);
    if(!row)return;
    const ids=[...JSON.parse(row.evidence),row.result];
    const live=eligible(ids,state);
    if(!ids.every(id=>live.has(id)))return;
    return live.get(row.result).outcome===row.expected?'hit':'miss';
  }
  function scores(state,kind=null,catalog,pending,graded,setting){
    if(!state.active)return [];
    expire.run(Date.now()-lifetime);
    const rows=select.all(kind,kind);
    if(!rows.length)return [];
    const ids=new Set();
    for(const row of rows){
      row.refs=JSON.parse(row.evidence);
      if(row.result)row.refs.push(row.result);
      for(const id of row.refs)ids.add(id);
    }
    // Resolve source visibility at read time. Never keep a second copy
    // of feedback, a lifetime hit counter, or a score for an abstention.
    const live=eligible([...ids],state,catalog);
    const totals=new Map();
    for(const row of rows){
      if(!row.refs.every(id=>live.has(id)))continue;
      const actual=live.get(row.result)?.outcome;
      if(row.result&&!actual)continue;
      if(actual&&graded)graded.set(row.target,{kind:row.kind,started:row.at,at:live.get(row.result).at,outcome:actual,setting:setting?.(live.get(row.result))});
      const score=totals.get(row.kind)??{kind:row.kind,hits:0,misses:0,pending:0};
      if(!actual){score.pending++;pending?.add(row.target);}
      else if(actual===row.expected)score.hits++;
      else score.misses++;
      totals.set(row.kind,score);
    }
    return [...totals.values()];
  }
  const canTemper=kind=>!!ready.get(kind,Date.now()-lifetime,minimumChecks-1);
  return {issue,observe,scores,feedback,assess:actions.assess,hasChecks:actions.hasChecks,hasInputs:actions.hasInputs,canTemper,last:()=>latest.get().at||0,clear:()=>clear.run()};
}

// A poor record can soften a prediction, never manufacture one or
// increase confidence. A few confirmed outcomes are not a probability.
export function temperForecast(estimate,score){
  if(!needsCaution(score)||
    !['likely','risk'].includes(estimate?.direction))return estimate;
  return {...estimate,strength:'tentative',cautious:true};
}
