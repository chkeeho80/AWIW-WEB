import { setupUseForecasts, registerUse, recordUse, useScores, enoughUses } from './reminique-use-forecast.mjs';
import { contextMatches } from './reminique-use-context.mjs';
import { keyOf } from './reminique-keys.mjs';
import { localDay } from '../shared/local-day.js';
import { isExpression, expressionLabel } from '../shared/reminique-expression-fields.js';
import { projectOf } from './reminique-preference-scope.mjs';

const day=86400000;
const pick='picked';
const pickRoom=owner=>owner?.startsWith('t:')?keyOf('pick',owner):undefined;
const destination=id=>id.startsWith('work:')?'w:'+id.split(':').at(-1):null;

export function setupUsePatterns(db){
  // A confirmed film use survives a later change to a draft timeline.
  if(!db.prepare("SELECT 1 FROM pragma_table_info('memory_result_feedback') WHERE name='film'").get())
    db.exec('ALTER TABLE memory_result_feedback ADD COLUMN film INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS memory_use_settings(
    asset TEXT NOT NULL,field TEXT NOT NULL,stamp TEXT NOT NULL,kind TEXT NOT NULL,
    scene TEXT NOT NULL,value TEXT NOT NULL,at INTEGER NOT NULL,scope TEXT NOT NULL,
    origin TEXT NOT NULL,parent TEXT NOT NULL,parentStamp TEXT NOT NULL,
    PRIMARY KEY(asset,field)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_use_age ON memory_use_settings(at);
    CREATE TABLE IF NOT EXISTS memory_use_context(
      asset TEXT NOT NULL,field TEXT NOT NULL,conditions TEXT NOT NULL,
      PRIMARY KEY(asset,field)) WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS memory_drop_use_context AFTER DELETE ON memory_use_settings BEGIN
      DELETE FROM memory_use_context WHERE asset=OLD.asset AND field=OLD.field;
    END;
    CREATE TABLE IF NOT EXISTS memory_use_pending(
      asset TEXT NOT NULL, stamp TEXT NOT NULL, scope TEXT NOT NULL,
      target TEXT NOT NULL, room TEXT NOT NULL, at INTEGER NOT NULL,
      blocked TEXT NOT NULL CHECK(json_valid(blocked) AND json_type(blocked)='array'),
      UNIQUE(asset,stamp,scope,target,room));
    CREATE TRIGGER IF NOT EXISTS memory_exclude_pending_use AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_use_pending WHERE asset=NEW.asset;
    END;
    CREATE TABLE IF NOT EXISTS memory_use_actions(
      asset TEXT NOT NULL,field TEXT NOT NULL,target TEXT NOT NULL,at INTEGER NOT NULL,
      PRIMARY KEY(asset,field,target)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_use_target ON memory_use_actions(target);
    CREATE INDEX IF NOT EXISTS memory_use_action_time ON memory_use_actions(at);
    CREATE TABLE IF NOT EXISTS memory_use_exports(
      target TEXT PRIMARY KEY,asset TEXT NOT NULL,output TEXT NOT NULL,stamp TEXT NOT NULL,
      work TEXT NOT NULL,at INTEGER NOT NULL) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_export_output ON memory_use_exports(output);
    CREATE TRIGGER IF NOT EXISTS memory_exclude_export AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_use_exports WHERE output=NEW.asset OR asset=NEW.asset;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_drop_export AFTER DELETE ON memory_use_exports BEGIN
      DELETE FROM memory_use_pending WHERE target=OLD.target;
      DELETE FROM memory_use_actions WHERE target=OLD.target;
    END;
    CREATE TABLE IF NOT EXISTS memory_use_pick_rooms(
      asset TEXT NOT NULL,field TEXT NOT NULL,room TEXT NOT NULL,
      PRIMARY KEY(asset,field,room)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_use_pick_room ON memory_use_pick_rooms(room);
    CREATE TRIGGER IF NOT EXISTS memory_drop_last_input AFTER DELETE ON memory_use_actions
      WHEN OLD.target<>'picked' AND NOT EXISTS(
        SELECT 1 FROM memory_use_actions WHERE asset=OLD.asset AND field=OLD.field AND target<>'picked')
      BEGIN
        UPDATE memory_result_feedback SET reused=film WHERE asset=OLD.asset AND field=OLD.field;
      END;
    CREATE TRIGGER IF NOT EXISTS memory_drop_pick_links AFTER DELETE ON memory_use_actions
      WHEN OLD.target='picked' BEGIN
      DELETE FROM memory_use_pick_rooms WHERE asset=OLD.asset AND field=OLD.field;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_drop_last_pick AFTER DELETE ON memory_use_pick_rooms
      WHEN NOT EXISTS(SELECT 1 FROM memory_use_pick_rooms WHERE asset=OLD.asset AND field=OLD.field)
       AND EXISTS(SELECT 1 FROM memory_use_actions WHERE asset=OLD.asset AND field=OLD.field AND target='picked') BEGIN
      DELETE FROM memory_use_actions WHERE asset=OLD.asset AND field=OLD.field AND target='picked';
      UPDATE memory_result_feedback SET picked=0 WHERE asset=OLD.asset AND field=OLD.field;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_drop_use AFTER DELETE ON memory_use_settings BEGIN
      DELETE FROM memory_use_actions WHERE asset=OLD.asset AND field=OLD.field;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_exclude_use AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_use_settings WHERE asset=NEW.asset OR parent=NEW.asset;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_drop_work_expression AFTER DELETE ON memory_result_links
      WHEN NOT EXISTS(SELECT 1 FROM memory_result_links WHERE asset=OLD.asset) BEGIN
      DELETE FROM memory_use_settings WHERE asset=OLD.asset;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_drop_verified_use AFTER DELETE ON memory_result_feedback BEGIN
      DELETE FROM memory_use_settings WHERE asset=OLD.asset AND field=OLD.field;
    END;`);
  setupUseForecasts(db);
}

// Only the first use of one output in one destination counts. A pick can
// reinforce that output, but it is never a second output or a second work.
export function createUsePatterns({now,settings,revision,revisions,permitted}){
  // Only the journal's live, authorized path can add an early use. Never
  // reconstruct it from history: the permissions at that time would be lost.
  function prunePending(db,time){
    db.prepare('DELETE FROM memory_use_pending WHERE at<=? OR at>?').run(time-day,time);
  }
  function insert(db,row,event){
    const {asset,field,stamp,kind,at,origin,scope,parent,parentStamp}=row;
    if(event.stamp!==stamp||event.scope!==scope||event.time<at||event.target===destination(origin)||
       !permitted(kind,field,event.blocked)||parent&&revision(parent)!==parentStamp)return 0;
    const added=db.prepare('INSERT OR IGNORE INTO memory_use_actions VALUES(?,?,?,?)')
      .run(asset,field,event.target,event.time).changes;
    // Preserve one vote and its original time across rooms. An older
    // unattributed vote must not be assigned to the next room that picks it.
    if(event.room)db.prepare(`INSERT OR IGNORE INTO memory_use_pick_rooms
      SELECT ?,?,? WHERE ? OR EXISTS(SELECT 1 FROM memory_use_pick_rooms WHERE asset=? AND field=?)`)
      .run(asset,field,event.room,added,asset,field);
    if(added&&!event.exported&&event.target!==pick){
      try{recordUse(db,row,event,now(),revisions);}catch{ /* Offline verification cannot block reuse. */ }
    }
    return added;
  }
  // Only checked settings and corroborated directions get a basis. Recording one is not a vote.
  function bind(db,input){
    const {conditions,asset,field,stamp,kind,scene,value,at,scope,owner=asset,parent='',parentStamp=''}=input;
    const origin=projectOf(owner);
    if(!origin||!scope||!stamp)return 0;
    const added=db.prepare(`INSERT OR IGNORE INTO memory_use_settings
      SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM excluded WHERE asset IN (?,?))`)
      .run(asset,field,stamp,kind,scene,JSON.stringify(value),at,scope,origin,parent,parentStamp,asset,parent).changes;
    if(!added)return 0;
    registerUse(db,input);
    if(conditions&&conditions!=='{}')db.prepare('INSERT INTO memory_use_context VALUES(?,?,?)').run(asset,field,conditions);
    const time=now();
    const early=db.prepare(`SELECT target,room,at AS time,blocked FROM memory_use_pending
      WHERE asset=? AND stamp=? AND scope=? AND at>? AND at<=? ORDER BY at,rowid`);
    for(const use of early.iterate(asset,stamp,scope,time-day,time)){
      const event={...use,stamp,scope,blocked:new Set(JSON.parse(use.blocked))};
      if(insert(db,{asset,field,stamp,kind,at,scope,origin,parent,parentStamp},event)){
        // Exports require a live output check on every read. Never copy their
        // provisional credit into the unconditional draft feedback flag.
        if(db.prepare('SELECT 1 FROM memory_use_exports WHERE target=?').get(event.target))continue;
        const key=event.target===pick?'picked':'reused';
        db.prepare('UPDATE memory_result_feedback SET '+key+'=1 WHERE asset=? AND field=?').run(asset,field);
      }
    }
    return added;
  }
  function observe(db,asset,picked,owner,{scope,blocked},checked,exported=false){
    if(!scope||!picked&&!/^w:[a-f0-9]{64}$/.test(owner))return 0;
    const target=picked?pick:owner,time=now();
    const rows=db.prepare('SELECT * FROM memory_use_settings WHERE asset=? AND scope=? AND at>?')
      .all(asset,scope,time-90*day);
    // A confirmed mismatch or unknown outcome is not a pending delivery.
    if(!rows.length&&(checked||!db.prepare('SELECT 1 FROM memory_result_runs WHERE scope=? AND at>? LIMIT 1').get(scope,time-90*day)))return 0;
    const stamp=revision(asset);
    if(!stamp)return 0;
    const room=picked?pickRoom(owner):undefined;
    if(!rows.length){
      prunePending(db,time);
      // Keep the first timestamp and vetoes. A repeat cannot refresh either.
      const added=db.prepare(`INSERT INTO memory_use_pending(asset,stamp,scope,target,room,at,blocked)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`)
        .run(asset,stamp,scope,target,room||'',time,JSON.stringify([...blocked])).changes;
      if(added)db.exec(`DELETE FROM memory_use_pending WHERE rowid IN
        (SELECT rowid FROM memory_use_pending ORDER BY at DESC,rowid DESC LIMIT -1 OFFSET 128)`);
      return 0;
    }
    const event={exported,target,stamp,time,scope,blocked,room};
    return rows.reduce((n,r)=>n+insert(db,r,event),0);
  }
  // Keep the saved copy separate from its editable timeline. Both identify
  // one destination, but losing either must not withdraw the other.
  function exportAudio(db,asset,output,work,current) {
    const stamp=revision(output);
    if (!stamp || db.prepare('SELECT 1 FROM excluded WHERE asset IN (?,?)').get(asset,output)) return;
    const target='w:'+keyOf('export',[asset,output,stamp,work]);
    db.exec('SAVEPOINT audio_export');
    try {
      const checked=db.prepare('SELECT 1 FROM memory_result_feedback WHERE asset=?').get(asset);
      const added=observe(db,asset,false,target,current,checked,true);
      if (added || db.prepare('SELECT 1 FROM memory_use_pending WHERE target=?').get(target)) {
        db.prepare('INSERT OR IGNORE INTO memory_use_exports VALUES(?,?,?,?,?,?)')
          .run(target,asset,output,stamp,work,now());
        db.exec('UPDATE memory_model_control SET revision=revision+1');
      }
      db.exec('RELEASE audio_export');
    } catch(error) {
      db.exec('ROLLBACK TO audio_export; RELEASE audio_export');
      throw error;
    }
  }
  function withdraw(db,asset,target){
    const pending=db.prepare('DELETE FROM memory_use_pending WHERE asset=? AND target=?').run(asset,target);
    return pending.changes+db.prepare('DELETE FROM memory_use_actions WHERE asset=? AND target=?').run(asset,target).changes;
  }
  function forgetTarget(db,target){
    const room=pickRoom(target);
    if(room){
      db.prepare('DELETE FROM memory_use_pending WHERE room=?').run(room);
      return db.prepare('DELETE FROM memory_use_pick_rooms WHERE room=?').run(room).changes;
    }
    db.prepare('DELETE FROM memory_use_pending WHERE target=?').run(target);
    return db.prepare('DELETE FROM memory_use_actions WHERE target=?').run(target).changes;
  }
  function read(db,blocked,time,kind,scene,verifyDirection,conditions){
    const {scope}=settings();
    if(!scope)return [];
    const params=[scope,time-90*day,time-30*day,time];
    if(kind)params.push(kind,scene);
    const rows=db.prepare(`SELECT s.asset,s.field,s.kind,s.scene,s.value,s.origin,s.stamp,s.parent,s.parentStamp,
      c.conditions,coalesce(e.work,a.target) AS target,a.at AS used,e.output,e.stamp AS exportStamp
      FROM memory_use_actions a LEFT JOIN memory_use_exports e ON e.target=a.target
      JOIN memory_use_settings s ON s.asset=a.asset AND s.field=a.field
      LEFT JOIN memory_use_context c ON c.asset=a.asset AND c.field=a.field
      WHERE s.scope=? AND s.at>? AND a.at>? AND a.at<=? AND a.at>=s.at`+
      (verifyDirection?" AND s.field='instruction'":" AND s.field<>'instruction'")+(kind?' AND s.kind=? AND s.scene=?':'')+' ORDER BY a.at').iterate(...params);
    // Keep a single snapshot only for this read. Confirmation after the
    // user's click gets fresh versions even when the scope has not changed.
    const stamps=new Map(),groups=new Map(),ids=new Set(),pendingRows=[],permissions=new Map();
    const sibling=db.prepare(`SELECT value FROM memory_use_settings
      WHERE asset=? AND field=? AND kind=? AND scene=? AND stamp=? AND scope=? AND origin=?
      AND parent=? AND parentStamp=?`);
    function include(r){
      if(stamps.get(r.asset)!==r.stamp||r.parent&&stamps.get(r.parent)!==r.parentStamp)return;
      if(r.output && (stamps.get(r.output)!==r.exportStamp || blocked.has('sound') ||
          !['music','voice','sfx'].includes(r.kind) || r.target===destination(r.origin)))return;
      if(verifyDirection&&!verifyDirection(r.asset,JSON.parse(r.value)))return;
      const key=JSON.stringify([r.kind,r.scene,r.field,r.value]);
      if(!groups.has(key))groups.set(key,{kind:r.kind,scene:r.scene,field:r.field,value:JSON.parse(r.value),
        picks:new Set(),sources:new Set(),works:new Set(),dates:new Set(),firstDays:new Set(),assets:new Set()});
      const g=groups.get(key);
      if(r.target===pick){g.picks.add(r.asset);return;}
      const date=localDay(r.used);
      if(!g.sources.has(r.origin))g.firstDays.add(date);
      g.sources.add(r.origin);
      g.assets.add(r.asset);
      g.works.add(r.target);
      g.dates.add(date);
    }
    function flush(){
      if(ids.size){
        const current=revisions([...ids]);
        for(const id of ids)stamps.set(id,current.get(id));
        ids.clear();
      }
      for(const row of pendingRows)include(row);
      pendingRows.length=0;
    }
    try{
      for(const r of rows){
        if(kind&&conditions!==undefined&&!contextMatches(r,conditions,key=>{
          if(!permitted(r.kind,key,blocked))return;
          const other=sibling.get(r.asset,key,r.kind,r.scene,r.stamp,scope,r.origin,r.parent,r.parentStamp);
          if(other)return JSON.parse(other.value);
        }))continue;
        const topic=r.kind+'/'+r.field;
        if(!permissions.has(topic))permissions.set(topic,permitted(r.kind,r.field,blocked));
        if(!permissions.get(topic))continue;
        if(!stamps.has(r.asset))ids.add(r.asset);
        if(r.parent&&!stamps.has(r.parent))ids.add(r.parent);
        if(r.output&&!stamps.has(r.output))ids.add(r.output);
        pendingRows.push(r);
        // A derivative, its source and a saved export can share the page.
        if(ids.size>=498||pendingRows.length>=4096)flush();
      }
      flush();
    }catch{ return []; } // An incomplete snapshot could hide a competing value.
    const result=[];
    for(const {picks,sources,works,dates,firstDays,assets,...g} of groups.values()){
      if(!assets.size||isExpression(g.field)&&!expressionLabel(g))continue;
      const picked=[...picks].some(asset=>assets.has(asset));
      result.push({...g,picked,sources:sources.size,works:works.size,days:dates.size,firstDays:firstDays.size});
    }
    for(const row of result)if(verifyDirection||isExpression(row.field))row.state=useState(result,row);
    return result;
  }
  // Cheap upper bound only. Permission checks, independent dates, current
  // asset versions and contradictory evidence still require a full read.
  function recentScenes(db,scope,kind,time){
    const rows=db.prepare(`SELECT s.scene FROM memory_use_actions a
      JOIN memory_use_settings s USING(asset,field)
      LEFT JOIN memory_use_exports e ON e.target=a.target WHERE a.at>? AND a.at<=? AND a.target<>'picked'
      AND s.scope=? AND s.kind=? AND s.at>? GROUP BY s.scene,s.field,s.value
      HAVING count(DISTINCT s.origin)>=2 AND count(DISTINCT coalesce(e.work,a.target))>=2`)
      .all(time-30*day,time,scope,kind,time-90*day);
    return new Set(rows.map(r=>r.scene));
  }
  function scores(db,scope,blocked,time){
    try{return useScores(db,scope,blocked,time,permitted,revisions);}catch{return [];}
  }
  return {scores,bind,observe,exportAudio,withdraw,read,recentScenes,forgetTarget,prunePending};
}

function useState(rows,{kind,scene,field,value,firstDays,works,picked}){
  if(rows.some(r=>r.kind===kind&&r.scene===scene&&r.field===field&&r.value!==value))return 'mixed';
  // Count an origin only on its first day, even when reused tomorrow.
  return enoughUses(firstDays,works,picked)?'suggest':'watch';
}

// An indirect pattern can only fill an open field with a suggestion.
// Never turn reuse into a manual edit, release a hold or create a pair.
export function useSuggestions(rows,direct,groups,outcomes,topics){
  const suggestions=[];
  for(const row of rows){
    const {kind,scene,field,value}=row;
    const same=r=>r.kind===kind&&r.scene===scene&&r.field===field;
    const edit=direct.find(same);
    row.topic=topics[kind][field];
    const observed=groups.get([kind,scene,field].join('/'));
    // Only the old value that was explicitly corrected may predate the
    // successful change. A later disagreement still blocks the suggestion.
    const conflict=observed&&[...observed.dates.values()].some(d=>[...d.counts].some(([v,{at}])=>
      v!==value&&!(row.correction&&at<row.correction.at&&JSON.stringify(v)===row.correction.from)));
    const reaction=outcomes.get([kind,scene,field,JSON.stringify(value)].join('/'))?.row;
    if(edit?.value!==undefined||edit?.singleWork||conflict||reaction?.changed||reaction?.revised){
      row.state='direct';
      continue;
    }
    row.state=useState(rows,row);
    if(row.state!=='suggest'||suggestions.some(same))continue;
    suggestions.push({kind,scene,field,value,topic:row.topic,state:'observed'});
  }
  return suggestions;
}
