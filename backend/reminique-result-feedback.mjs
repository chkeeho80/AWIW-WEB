import { inputUse } from './reminique-references.mjs';
import { currentAsset } from './reminique-evidence.mjs';
import { observePairUse } from './reminique-pair-outcomes.mjs';
import { isExpression } from '../shared/reminique-expression-fields.js';
import { expressionAllowed } from './reminique-expression.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { createUsePatterns, setupUsePatterns } from './reminique-use-patterns.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';

const lifetime=90*86400000;
export const resultTopics={
  image:{shape:'imageShape'},video:{shape:'direction',seconds:'duration',generateAudio:'sound'},
  music:{bpm:'tempo',seconds:'musicLength'},voice:{voice:'voiceRequest',instruction:'voiceRequest'},sfx:{seconds:'sfxLength'},
};
const invalid=statusCode=>Object.assign(new Error('Invalid or expired result review.'),{statusCode});

// A work's latest correction can postdate a completed run. Migrate only rows
// whose applied settings still predate the attachment. Never infer an earlier
// decision from a later edit or choose between ambiguous output slots.
function upgradeRunSettings(db){
  if(db.prepare("SELECT 1 FROM pragma_table_info('memory_result_runs') WHERE name='accepted'").get())return;
  db.exec('SAVEPOINT result_settings');
  try{
    db.exec(`ALTER TABLE memory_result_runs ADD COLUMN kind TEXT;
      ALTER TABLE memory_result_runs ADD COLUMN scene TEXT;
      ALTER TABLE memory_result_runs ADD COLUMN proposed TEXT;
      ALTER TABLE memory_result_runs ADD COLUMN outcome TEXT;
      ALTER TABLE memory_result_runs ADD COLUMN accepted INTEGER;
      ALTER TABLE memory_result_links ADD COLUMN slot INTEGER;
      ALTER TABLE memory_result_feedback ADD COLUMN actual TEXT;
      ALTER TABLE memory_result_feedback ADD COLUMN checked INTEGER;
      CREATE INDEX memory_run_expiry ON memory_result_runs(accepted);
      UPDATE memory_result_runs AS r SET (kind,scene,proposed,outcome,accepted)=(o.kind,o.scene,o.proposed,o.outcome,o.at)
        FROM memory_edit_outcomes o WHERE o.asset=r.owner AND o.field=r.field AND o.at<=r.at
        AND o.outcome IN ('automatic','kept','selected');
      UPDATE memory_result_links AS l SET slot=(SELECT min(r.slot) FROM memory_result_runs r
        WHERE r.run=l.run AND r.owner=l.owner AND r.field=l.field AND r.accepted IS NOT NULL HAVING count(*)=1);
      RELEASE result_settings;`);
  }catch(error){
    db.exec('ROLLBACK TO result_settings; RELEASE result_settings');
    throw error;
  }
}

export function setupResultFeedback(db){
  db.exec(`CREATE TABLE IF NOT EXISTS memory_result_feedback(
    asset TEXT NOT NULL,field TEXT NOT NULL,delivery TEXT NOT NULL,stamp TEXT NOT NULL,
    reused INTEGER NOT NULL DEFAULT 0,picked INTEGER NOT NULL DEFAULT 0,
    choice TEXT NOT NULL DEFAULT '' CHECK(choice IN ('','again','ask')),
    responded INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(asset,field)) WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS memory_drop_result_feedback AFTER DELETE ON memory_edit_outcomes BEGIN
      DELETE FROM memory_result_feedback WHERE asset=OLD.asset AND field=OLD.field;
    END;
    CREATE TABLE IF NOT EXISTS memory_result_runs(
      run TEXT NOT NULL,slot INTEGER NOT NULL,owner TEXT NOT NULL,field TEXT NOT NULL,
      scope TEXT NOT NULL,source TEXT NOT NULL,at INTEGER NOT NULL,
      PRIMARY KEY(run,slot,owner,field)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_runs_owner ON memory_result_runs(owner,field);
    CREATE TABLE IF NOT EXISTS memory_result_links(
      asset TEXT NOT NULL,field TEXT NOT NULL,owner TEXT NOT NULL,run TEXT NOT NULL,
      parent TEXT NOT NULL,PRIMARY KEY(asset,field)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_links_owner ON memory_result_links(owner,field);
    CREATE TRIGGER IF NOT EXISTS memory_drop_runs AFTER DELETE ON memory_edit_outcomes BEGIN
      DELETE FROM memory_result_runs WHERE owner=OLD.asset AND field=OLD.field;
      DELETE FROM memory_result_links WHERE owner=OLD.asset AND field=OLD.field;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_drop_link AFTER DELETE ON memory_result_links BEGIN
      DELETE FROM memory_result_feedback WHERE asset=OLD.asset AND field=OLD.field;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_exclude_link AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_result_runs WHERE run IN (SELECT run FROM memory_result_links WHERE asset=NEW.asset);
      DELETE FROM memory_result_links WHERE asset=NEW.asset OR parent=NEW.asset;
    END;`);
  upgradeRunSettings(db);
  if(!db.prepare("SELECT 1 FROM pragma_table_info('memory_result_runs') WHERE name='conditions'").get())
    db.exec('ALTER TABLE memory_result_runs ADD COLUMN conditions TEXT');
  // A direct run has no edit outcome to cascade when its source disappears.
  db.exec(`CREATE TRIGGER IF NOT EXISTS memory_drop_direct_run AFTER DELETE ON memory_result_runs
    WHEN OLD.outcome='direct' BEGIN
      DELETE FROM memory_result_links WHERE run=OLD.run AND slot=OLD.slot AND owner=OLD.owner AND field=OLD.field;
    END;`);
  setupUsePatterns(db);
}

// Use the server's own inspection. A time limit isn't an exact duration,
// and passing a voice setting to the reader doesn't establish voice identity.
function delivery({kind,field,value},review){
  if(!review||review.unavailable||(review.kind||'image')!==kind)return;
  const check=topic=>review.checks?.find(c=>c.topic===topic);
  const item=check(resultTopics[kind]?.[field]);
  if(!item)return;
  if(kind==='voice'||kind==='sfx'){
    const signal=check(kind+'Signal');
    if(signal?.state!=='match')return 'uncertain';
    if(kind==='voice')return item.state;
  }
  if(kind==='video'&&field==='seconds'){
    if(review.requested!==value||!(review.fps>0)||item.target!==review.frames/review.fps)return 'uncertain';
  }else if(item.target!==value)return 'uncertain';
  if(item.actual==null)return 'uncertain';
  return item.state;
}

// Home has no work run. Its own outcome is already scoped to one output.
export const linkedRunSql='LEFT JOIN memory_result_runs r ON r.run=l.run AND r.slot=l.slot AND r.owner=l.owner AND r.field=l.field';

// Keep only a measured scalar. A reader preset is verified by its receipt,
// not by identifying a speaker. Never save free text from a review.
function measured({kind,field},review){
  const topic=kind==='voice'?'voiceSignal':resultTopics[kind][field];
  const value=review.checks.find(c=>c.topic===topic)?.actual;
  if(Number.isFinite(value)||typeof value==='boolean'||
      ['portrait','landscape','square','present','silent','faint'].includes(value))return JSON.stringify(value);
  return null;
}

// Only the creation callback can bind an applied field to a saved result.
// No links based on dates, titles, latest jobs or the current draft.
export function createResultFeedback({open,settings,now,allowed,resultAsset,resultAssets,imageChoiceScope,voiceAllowed}){
  const permitted=(kind,field,blocked)=>field==='instruction'?kind==='voice'&&voiceAllowed(blocked):!blocked.has('medium')&&(isExpression(field)?expressionAllowed(kind,field,blocked):
    Object.hasOwn(resultTopics,kind)&&Object.hasOwn(resultTopics[kind],field)&&
    allowed(kind,field,blocked)&&!blocked.has(resultTopics[kind][field])&&!blocked.has(kind+'Signal'));
  const uses=createUsePatterns({now,settings,revision,revisions,permitted});
  function bind(db,row,review,blocked){
    if(!row.stamp||!permitted(row.kind,row.field,blocked)||delivery(row,review)!=='match')return 0;
    return uses.bind(db,row);
  }
  function stamp(asset,current){
    if(currentAsset(asset,current))
      return createHash('sha256').update(current.signature).digest('hex');
  }
  function revision(asset){
    try{
      return stamp(asset,resultAsset?.(asset));
    }catch{ /* No new association when the Library cannot verify this version. */ }
  }
  // The catalog can return entries in a different order or omit removed
  // files. Missing versions must never be matched by position.
  function revisions(ids){
    if(!resultAssets)return new Map(ids.map(id=>[id,revision(id)]));
    const found=new Map();
    for(const item of resultAssets(ids)){
      found.set(item.id,found.has(item.id)?undefined:stamp(item.id,item));
    }
    return found;
  }
  const tickets=new Map();
  function store(db,asset,outcome,review,stamp){
    if(!['automatic','kept','selected','direct'].includes(outcome.outcome))return false;
    const state=delivery(outcome,review);
    if(!['match','different','uncertain'].includes(state))return false;
    db.prepare('INSERT INTO memory_result_feedback(asset,field,delivery,stamp,actual,checked) VALUES(?,?,?,?,?,?)')
      .run(asset,outcome.field,state,stamp,measured(outcome,review),now());
    return state==='match';
  }
  function issue(asset,scope,parent,parentStamp){
    const time=now();
    for(const [key,row] of tickets)if(row.until<=time)tickets.delete(key);
    if(tickets.size>=32)tickets.delete(tickets.keys().next().value);
    const ticket=randomUUID();
    tickets.set(ticket,{asset,scope,parent,parentStamp,until:time+86400000});
    return ticket;
  }
  function observations(db,asset,blocked,time){
    const stamp=revision(asset);
    if(!stamp)return [];
    return db.prepare(`SELECT f.field,choice,version,stamp,l.owner,l.parent,f.actual,f.delivery,f.checked,r.scope,r.source,r.conditions,
      coalesce(r.kind,o.kind) AS kind,coalesce(r.scene,o.scene) AS scene,coalesce(r.proposed,o.proposed) AS proposed,
      coalesce(r.outcome,o.outcome) AS outcome,coalesce(r.accepted,o.at) AS at
      FROM memory_result_feedback f LEFT JOIN memory_result_links l USING(asset,field)
      LEFT JOIN memory_edit_outcomes o ON o.asset=coalesce(l.owner,f.asset) AND o.field=f.field
      ${linkedRunSql}
      WHERE f.asset=? AND stamp=? AND (o.asset IS NOT NULL OR r.outcome='direct')
      AND coalesce(r.accepted,o.at)>? AND coalesce(r.accepted,o.at)<=?
      AND NOT EXISTS(SELECT 1 FROM excluded WHERE asset=?) ORDER BY f.field`)
      .all(asset,stamp,time-lifetime,time,asset).filter(row=>allowed(row.kind,row.field,blocked)&&
        !blocked.has(resultTopics[row.kind]?.[row.field]));
  }

  function visible(db,asset,blocked,time){
    return observations(db,asset,blocked,time).filter(row=>row.outcome!=='direct'&&row.delivery==='match');
  }

  function respond(body){
    if(!isWorkspaceRequest())throw invalid(403);
    const {ticket,asset,field,choice,version}=body;
    const change=Object.hasOwn(body,'field');
    if(typeof ticket!=='string'||typeof asset!=='string'||Object.keys(body).length!==(change?6:3)||
        change&&(typeof field!=='string'||!['again','ask',''].includes(choice)||!Number.isSafeInteger(version)))throw invalid(400);
    const entry=tickets.get(ticket),time=now();
    if(!entry||entry.asset!==asset||entry.until<=time)throw invalid(409);
    const {scope,blocked}=settings();
    if(!scope||scope!==entry.scope||entry.parent&&revision(entry.parent)!==entry.parentStamp)throw invalid(409);
    const db=open();
    const rows=visible(db,asset,blocked,time);
    if(!rows.length)throw invalid(409);
    if(change){
      const row=rows.find(r=>r.field===field);
      if(!row||row.version!==version)throw invalid(409);
      if(row.choice!==choice){
        db.exec('BEGIN IMMEDIATE');
        try{
          if(!db.prepare(`UPDATE memory_result_feedback SET choice=?,responded=?,version=version+1
            WHERE asset=? AND field=? AND version=?`).run(choice,choice?time:0,asset,field,version).changes)throw invalid(409);
          db.exec('UPDATE memory_model_control SET revision=revision+1');
          db.exec('COMMIT');
          row.choice=choice;row.version++;
        }catch(error){db.exec('ROLLBACK');throw error;}
      }
    }
    return {fields:rows.map(({field,proposed,choice,version})=>({field,value:JSON.parse(proposed),choice,version}))};
  }

  // Count each signal once per delivered output. Neither one is a rating.
  function observe(kind,action,asset,was,added,owner,seq){
    if(!asset||!isWorkspaceRequest())return;
    const picked=action==='picked';
    if(!picked&&!inputUse(kind,action,was,added))return;
    const db=open(),current=settings();
    if(!current.active||current.blocked.has('medium'))return;
    const key=picked?'picked':'reused';
    const checked=db.prepare('SELECT 1 FROM memory_result_feedback WHERE asset=?').get(asset);
    const matches=checked?visible(db,asset,current.blocked,now()):[];
    // Existing results can predate use tracking. Start with their next real
    // use. Derivatives still need the original's stamp from reinspection.
    for(const r of matches){
      if(r.parent||!['automatic','selected','kept'].includes(r.outcome)||!permitted(r.kind,r.field,current.blocked))continue;
      uses.bind(db,{...r,asset,owner:r.owner||asset,scope:current.scope,value:JSON.parse(r.proposed)});
    }
    let changed=uses.observe(db,asset,picked,owner,current,checked);
    for(const {field} of matches){
      changed+=db.prepare('UPDATE memory_result_feedback SET '+key+'=1 WHERE asset=? AND field=? AND '+key+'=0')
        .run(asset,field).changes;
    }
    changed+=observePairUse(db,{asset,key,seq,scope:imageChoiceScope,was,resultAsset})||0;
    if(changed)db.exec('UPDATE memory_model_control SET revision=revision+1');
  }
  return {revision,permitted,observations,store,issue,respond,observe,bind,uses,clear(){tickets.clear();}};
}
