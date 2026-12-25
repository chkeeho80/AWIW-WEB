import { registeredMediaRevision } from './comfy-video-asset-resolver.mjs';
import { keyOf, receiptKey } from './reminique-keys.mjs';
import { canvasEdits, cardReader } from './reminique-canvas-activity.mjs';
import { recentChanges, trackedFields } from './reminique-work-activity.mjs';
import { createHistoryRecovery, historyTransaction } from './reminique-history-recovery.mjs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { creationGraph } from './reminique-creation.mjs';
import { createFlashback } from './reminique-flashback.mjs';
import { filmImageReferences, linkRoles, liveWork, videoProjects } from './reminique-references.mjs';
import { independentChoice, independentEvents, setupContextualPicks } from './reminique-choice-origin.mjs';
import { choiceList, savedChoices } from './reminique-choices.mjs';
import { referenceControls } from './reminique-context.mjs';
import { patternControls } from './reminique-patterns.mjs';
import { createWorkSignals } from './reminique-signals.mjs';
import { createModelExperience, setupModelExperience } from './reminique-model-experience.mjs';
import { createVideoChoices } from './reminique-video-choices.mjs';
import { createMusicChoices } from './reminique-music-choices.mjs';
import { createVoiceChoices } from './reminique-voice-choices.mjs';
import { createSfxChoices } from './reminique-sfx-choices.mjs';
import { createImageChoices } from './reminique-image-choices.mjs';

const valid = id => typeof id==='string' && /^[\w-]{1,200}$/.test(id);
const hair = new Set(['black','darkBrown','brown','blonde','red','gray','silver']);
const failure = message => Object.assign(new Error(message),{statusCode:400});

// Project a committed state using the same explicit Library fields as the map.
// All comparisons of draft contents are transient. Only change codes leave here.
function project(kind, state, resolve) {
  const graph=creationGraph();
  const outputs=new Map();
  let items;
  if (kind==='character') {
    items=state;
    graph.characters(items);
  } else if (kind==='edit') {
    items=state.works;
    graph.edits(state);
  } else if (kind==='video') {
    items=videoProjects(state);
    graph.videos(items,resolve);
  } else if (kind==='canvas') {
    items=state?[state]:[];
    if (state) {
      graph.film(state);
      const pending=[];
      graph.films(filmImageReferences(items,resolve,pending));
      for (const {link} of pending) if (link.output) outputs.set(link.output,link.producedAt);
    }
  } else {
    items=state?.items||[];
    graph.composers({[kind]:{state}});
  }
  const result=new Map();
  for (const item of items) {
    const key=keyOf(kind,item.id);
    const record=graph.catalog.get(key);
    if (record) result.set(key,{...record,source:item,outputs});
    else if (!liveWork(item)) result.set(key,{deleted:true});
  }
  return result;
}

// These sections already account for link events. In a mixed save, keep
// separate edits (e.g. a rewritten draft alongside a new image source).
const linkFields={image:['editor'],music:['draft','engineDrafts'],motion:['base','ref'],
  video:['timeline','clips','audioTrack'],voice:['referenceChoice']};
function changedFields(kind,a,b,linked) {
  const inside=['image','music','motion','voice'].includes(kind);
  const first=inside?a.snapshot:a, second=inside?b.snapshot:b;
  return (trackedFields[kind]||[]).filter(key=>
    !(linked&&(key==='jobIds'||linkFields[kind]?.includes(key)))&&
    !isDeepStrictEqual(first?.[key],second?.[key])).join(',');
}

function changes(kind, previous, current, started, resolve, madeFrom) {
  const events=[];
  for (const [key,next] of current) {
    if (next.deleted) continue;
    const old=previous.get(key);
    let linked=false;
    events.push(...savedChoices(kind,old,next));
    const add=(action,asset='',was='',now='')=>{
      if(asset)linked=true;
      events.push({owner:'w:'+key,action,asset,was,now});
    };
    if (!old || old.deleted) add(old?'restored':'created');
    else {
      if (old.title!==next.title) add('renamed');
      const a=old.source, b=next.source;
      if (kind==='character') {
        const from=a.appearance?.hairColor, to=b.appearance?.hairColor;
        if (from!==to && hair.has(from) && hair.has(to)) add('hair','',from,to);
        else if (!isDeepStrictEqual(a.appearance,b.appearance)) add('appearance');
      }
      for (const [id,set] of old.members) {
        if (!next.members.has(id)) add('removed',id,linkRoles(set));
      }
    }
    for (const [id,set] of next.members) {
      const before=linkRoles(old?.members?.get(id)), after=linkRoles(set);
      if (before!==after) add(before?'role':'added',id,before,after);
    }
    // A Library ID may only become available after the board is committed.
    // Journal just the digest, then require the same visible output on read.
    for (const [anchor,at] of next.outputs) {
      if (at>=started && !old?.outputs?.has(anchor))
        events.push({owner:'w:'+key,action:'film',anchor});
    }
    if (old && !old.deleted) {
      // Ignore timestamps, tab order, active selections, preview and render progress.
      if(kind==='canvas'){
        canvasEdits(old.source,next.source,'w:'+key,events,resolve,madeFrom);
        continue;
      }
      const fields=changedFields(kind,old.source,next.source,linked);
      if (fields) add('edited','','',fields);
    }
  }
  return events;
}

export function createMemoryHistory({dataDir,registeredAsset,allowPictureSuggestion,resultAsset,resultAssets,workMedia,videoLibrary,musicLibrary,voiceLibrary,sfxLibrary}) {
  let db, closed=false;
  const recovery=createHistoryRecovery(dataDir);
  const signals=createWorkSignals();
  const modelExperience=createModelExperience({open,status,allowPictureSuggestion,resultAsset,resultAssets,workMedia});
  const imageChoices=createImageChoices({open,dataDir,resultAssets,allowPictureSuggestion,scope:modelExperience.imageChoiceScope});
  const videoChoices=createVideoChoices({open,dataDir,resultAssets,workMedia,libraryIds:videoLibrary,scope:modelExperience.videoChoiceScope});
  const musicChoices=createMusicChoices({open,dataDir,resultAssets,workMedia,libraryIds:musicLibrary,scope:modelExperience.musicChoiceScope});
  const voiceChoices=createVoiceChoices({open,dataDir,resultAssets,workMedia,libraryIds:voiceLibrary,scope:modelExperience.voiceChoiceScope});
  const sfxChoices=createSfxChoices({open,dataDir,resultAssets,workMedia,libraryIds:sfxLibrary,scope:modelExperience.sfxChoiceScope});
  const choices=new Map([['image',imageChoices],['video',videoChoices],['music',musicChoices],['voice',voiceChoices],['sfx',sfxChoices]]);
  const discardChoices=()=>{for(const engine of choices.values())engine.discard();};
  const started=new Date().toISOString();
  function open() {
    if (closed) throw new Error('History closed.');
    if (db) return db;
    const connection=new DatabaseSync(join(dataDir,'reminique.sqlite'));
    try {
      connection.exec(`
        CREATE TABLE IF NOT EXISTS excluded(asset TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS memory_control(
          id INTEGER PRIMARY KEY CHECK(id=1), started TEXT NOT NULL, recording INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS memory_events(
          seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, owner TEXT NOT NULL,
          action TEXT NOT NULL, asset TEXT NOT NULL, was TEXT NOT NULL, now TEXT NOT NULL,
          anchor TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS memory_by_owner ON memory_events(owner,seq);
        CREATE INDEX IF NOT EXISTS memory_by_card ON memory_events(owner,anchor,seq) WHERE action='edited' AND anchor<>'';
        CREATE INDEX IF NOT EXISTS memory_canvas_results ON memory_events(seq) WHERE action='canvasResult';
        CREATE INDEX IF NOT EXISTS memory_by_asset ON memory_events(asset,seq);
        CREATE UNIQUE INDEX IF NOT EXISTS memory_film_source ON memory_events(anchor) WHERE action='film';
        CREATE UNIQUE INDEX IF NOT EXISTS memory_picks ON memory_events(owner,anchor) WHERE action='picked';
        CREATE UNIQUE INDEX IF NOT EXISTS memory_cast ON memory_events(owner,anchor) WHERE action='cast';
        CREATE UNIQUE INDEX IF NOT EXISTS memory_edits ON memory_events(asset,anchor) WHERE action='refined';
        CREATE UNIQUE INDEX IF NOT EXISTS memory_source ON memory_events(owner,action,asset,anchor)
          WHERE action IN ('saved','indexed','attached','preview');
        CREATE TABLE IF NOT EXISTS memory_omitted(asset TEXT PRIMARY KEY);
      `);
      connection.prepare('INSERT OR IGNORE INTO memory_control VALUES(1,?,1)').run(started);
      setupContextualPicks(connection);
      const upgrade=connection.prepare(`SELECT count(*) FROM pragma_table_info('memory_result_feedback')
        HAVING count(*)>0 AND sum(name='film')=0`).get();
      db=connection;
      if(upgrade)historyTransaction(connection,()=>{
        setupModelExperience(connection);
        // Reconcile previously recorded targets once. Never create evidence
        // from historical events, or infer a removal from a missing file.
        const stale=connection.prepare(`WITH targets AS (
          SELECT asset,target FROM memory_use_actions WHERE target<>'picked'
          UNION SELECT asset,target FROM memory_use_pending WHERE target<>'picked'
          UNION SELECT e.asset,e.owner FROM memory_pair_uses u JOIN memory_events e USING(seq)
            WHERE e.action IN ('added','role'))
          SELECT e.* FROM targets t JOIN memory_events e ON e.seq=(
            SELECT seq FROM memory_events WHERE owner=t.target AND asset=t.asset
              AND action IN ('added','role','removed') ORDER BY seq DESC LIMIT 1)
          WHERE e.action IN ('removed','role')`).all();
        for(const e of stale)modelExperience.reuse(undefined,e.action,e.asset,e.was,e.now,e.owner,e.seq);
      });
      else setupModelExperience(connection);
      return db;
    } catch (error) { db=undefined;connection.close(); throw error; }
  }
  // Background eligibility checks must not initiate recovery of activity logs.
  const control=()=>open().prepare('SELECT * FROM memory_control WHERE id=1').get();
  function status(force=false,passive=false) {
    const row=control();
    if(passive)recovery.check();
    else recovery.recover(db,row,entries=>append(entries).length,force);
    return {recording:!!row.recording,started:row.started,...recovery.status()};
  }
  // A zero-row insert is safe only for a deliberate exclusion or the
  // original receipt covered by one of the journal's unique indexes.
  function expectedSkip(owner,action,asset,anchor){
    if(db.prepare('SELECT 1 FROM excluded WHERE asset IN (?,?)').get(asset,action==='refined'?anchor:''))return true;
    if(action==='film')return db.prepare("SELECT 1 FROM memory_events WHERE action='film' AND anchor=?").get(anchor);
    if(action==='refined')return db.prepare("SELECT 1 FROM memory_events WHERE action='refined' AND asset=? AND anchor=?").get(asset,anchor);
    if(action==='picked'||action==='cast')return db.prepare('SELECT 1 FROM memory_events WHERE action=? AND owner=? AND anchor=?').get(action,owner,anchor);
    return ['saved','indexed','attached','preview'].includes(action)&&
      db.prepare('SELECT 1 FROM memory_events WHERE owner=? AND action=? AND asset=? AND anchor=?').get(owner,action,asset,anchor);
  }
  // Both live and delayed writes share the same exclusion, uniqueness and
  // attribution rules. Replay never reruns model evaluations or notifications.
  function append(entries,live) {
    const {kind,trial}=live||{};
    const insert=db.prepare(`INSERT INTO memory_events(at,owner,action,asset,was,now,anchor)
      SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM excluded WHERE asset IN (?,?))
      ON CONFLICT DO NOTHING`);
    const saved=[];
    const restored=new Set(entries.filter(e=>e.action==='restored').map(e=>e.owner));
    for(const {at,owner,action,asset='',was='',now='',anchor='',contextual} of entries) {
      const added=insert.run(at,owner,action,asset,was,now,anchor,asset,action==='refined'?anchor:'');
      if(!added.changes){
        if(expectedSkip(owner,action,asset,anchor))continue;
        throw new Error('Missing history entry.');
      }
      if(action==='picked'&&contextual){
        const marker=db.prepare('INSERT INTO memory_contextual_picks(seq) VALUES(?)').run(added.lastInsertRowid);
        if(!marker.changes)throw new Error('Missing choice context.');
      }
      if(action==='picked'&&trial){
        try { choices.get(trial.domain)?.save(added.lastInsertRowid,trial); }
        catch { /* Optional predictions never block the real choice. */ }
      }
      saved.push({owner,action,asset,was,now,seq:added.lastInsertRowid});
      // Replay may revoke obsolete evidence, never grant a new use.
      if(!asset||contextual||restored.has(owner))continue;
      if(!live&&action!=='removed'&&action!=='role')continue;
      if(live&&!kind&&action!=='picked')continue;
      try { modelExperience.reuse(kind,action,asset,was,now,owner,added.lastInsertRowid); }
      catch(error){
        // Keep a failed withdrawal in the recovery queue with its journal entry.
        if(action==='removed'||action==='role')throw error;
      }
    }
    return saved;
  }
  // Journal failures must never fail a work save or trigger another generation.
  function record(build,kind,trial) {
    let settings,entries,saved;
    const at=new Date().toISOString();
    try {
      settings=status();
      if(!settings.recording)return;
      entries=build(settings.started).map(e=>({...e,at,
        contextual:e.action==='picked'&&!!(e.contextual||(trial&&!independentChoice(trial)))}));
      if(!entries.length)return;
      // Later actions wait behind the failed batch to preserve journal order.
      if(!settings.recovery?.pending&&!settings.recovery?.blocked)
        saved=historyTransaction(db,()=>append(entries,{kind,trial}));
    }catch{ /* Retain only facts from a successfully projected save below. */ }
    if(saved){
      if(kind)try{signals.observe(kind,saved);}catch{ /* Already committed. */ }
      return saved;
    }
    if(entries){
      try{
        const excluded=db.prepare('SELECT 1 FROM excluded WHERE asset IN (?,?)');
        entries=entries.filter(e=>!excluded.get(e.asset||'',e.action==='refined'?e.anchor:''));
        if(!entries.length)return;
      }catch{entries=undefined;}
    }
    recovery.retain(settings?.started,at,entries);
  }
  // Invalidate in-flight work reads even on an unrecorded or failed save.
  let workVersion=0,forecastCommit;
  function commit(kind,before,after,resolve,madeFrom) {
    workVersion++;
    const events=record(since=>{
      const previous=project(kind,before,resolve),current=project(kind,after,resolve);
      for(const [key,prior] of previous){
        if(!prior.deleted&&(!current.has(key)||current.get(key).deleted)){
          try{modelExperience.forgetTarget('w:'+key);}catch{ /* Optional use evidence. */ }
        }
      }
      return changes(kind,previous,current,since,resolve,madeFrom);
    },kind);
    if(events)try { forecastCommit?.(kind,before,after,events); }
    catch { /* A missing cue must never change the saved work or its journal. */ }
    try { modelExperience.commitControls(kind,before,after,resolve); }
    catch { /* A saved work remains valid even when optional preference storage fails. */ }
  }
  function choice(event,trial) {
    record(()=>[event],['revision','rewrite','idea','undoIdea'].includes(event.action)?'video':null,trial);
  }
  function message(item) {
    if (item.status!=='complete') return;
    const user=item.role==='user';
    const rows=user?item.attachments:item.role==='assistant'?item.mediaPreviews:null;
    if (!rows?.length) return;
    record(()=>rows.filter(p=>(user?p.origin:p.source)==='asset' && valid(p.assetId))
      .map(p=>({owner:'t:'+item.roomId,asset:p.assetId,action:user?'attached':'preview',anchor:item.id})));
  }
  function saved(asset,output=true,receipt) {
    if(!valid(asset))return;
    const added=record(()=>[{owner:'a:'+asset,action:output?'saved':'indexed',asset,
      anchor:receipt ? receiptKey(receipt) : ''}]);
    const track=receipt?.audioTrack;
    const edit=receipt?.kind==='video-edit';
    const work=edit?receipt.workId:receipt?.projectId;
    if (output && added?.length && registeredAsset && track?.source?.kind==='asset' &&
        valid(work) && valid(edit?receipt.jobId:receipt.exportId) && valid(track.source.assetId) && track.source.assetId!==asset) {
      try {
        const source=registeredAsset(track.source.assetId);
        if (source?.id===track.source.assetId && source.availability==='available' && source.signature &&
            track.sourceRevision===registeredMediaRevision(source))
          modelExperience.exportAudio(source.id,asset,'w:'+keyOf(edit?'edit':'video',work));
      } catch { /* An unavailable track must not prevent saving the film. */ }
    }
    modelExperience.resultReviews.wake();
  }
  // Only complete sets already recorded for this exact user turn are
  // eligible. Never infer a new set from a missing or excluded member.
  let referenceVersion=0;
  function choiceReferences(room,message,items){
    if(!Array.isArray(items)||items.length<2||items.length>6||
       items.some(x=>x?.origin!=='asset'||!valid(x.assetId)))return;
    const assets=items.map(x=>x.assetId);
    if(new Set(assets).size!==assets.length||!status().recording)return;
    const rows=open().prepare(`SELECT asset FROM memory_events
      WHERE owner=? AND action='attached' AND anchor=? AND asset IN (SELECT value FROM json_each(?))
      AND asset NOT IN (SELECT asset FROM excluded) AND asset NOT IN (SELECT asset FROM memory_omitted)`)
      .all('t:'+room,message,JSON.stringify(assets));
    if(rows.length===assets.length)return rows.map(row=>keyOf(room,row.asset));
  }
  function acknowledgeGap({started,missing}){
    const current=status();
    if(!current.recording||current.started!==started||!recovery.acknowledge(missing))
      throw failure('Check the current recovery status first.');
    return status();
  }
  function setRecording(value) {
    if (typeof value!=='boolean') throw failure('Choose a recording state.');
    open().prepare('UPDATE memory_control SET recording=? WHERE id=1').run(value?1:0);
    referenceVersion++;
    workVersion++;
    modelExperience.discardControls();
    discardChoices();
    signals.reset();
    for(const worker of [modelExperience.resultReviews,modelExperience.voiceReviews]){
      if(value)worker.wake();else worker.cancel();
    }
    return status(true);
  }
  function allowSituationAssets(ids){
    return !open().prepare(`SELECT 1 FROM json_each(?) WHERE value IN (SELECT asset FROM excluded)
      OR value IN (SELECT asset FROM memory_omitted) LIMIT 1`).get(JSON.stringify(ids));
  }
  // Called in the very same transaction as the exclusion in the live index.
  function exclude(connection,asset) {
    referenceVersion++;
    workVersion++;
    modelExperience.discardControls();
    discardChoices();
    signals.reset();
    // A library exclusion also removes snapshots tied to that asset, even
    // after its work changes. Keep the user's own decision or veto intact.
    if(connection.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='companion_memories'").get()){
      connection.prepare(`UPDATE companion_memories SET content=json_remove(content,'$.situation')
        WHERE kind IN ('pending','plan','solution','remedy','trial') AND json_type(content,'$.situation.assets')='array'
          AND EXISTS (SELECT 1 FROM json_each(content,'$.situation.assets') WHERE value=?)`)
        .run(keyOf('situation-asset',asset));
    }
    if(connection.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='companion_forecasts'").get()){
      connection.prepare('DELETE FROM companion_forecasts WHERE ? IN (SELECT value FROM json_each(assets))')
        .run(keyOf('situation-asset',asset));
    }
    if(connection.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='companion_forecast_readings'").get()){
      connection.prepare('DELETE FROM companion_forecast_readings WHERE ? IN (SELECT value FROM json_each(assets))')
        .run(keyOf('situation-asset',asset));
    }
    const condition=" WHERE asset=? OR owner=? OR (action='refined' AND anchor=?)";
    connection.prepare("DELETE FROM memory_events"+condition).run(asset,'a:'+asset,asset);
    recovery.purge(connection,condition,asset);
    connection.prepare('INSERT OR IGNORE INTO memory_omitted VALUES(?)').run(asset);
  }

  function read({graph,sources,talks,excluded,resolve,query,flashback=false,brief=false,patterns,hidden,signatures}) {
    const omitted=new Set(open().prepare('SELECT asset FROM memory_omitted').all().map(row=>row.asset));
    const replay=patterns || (flashback?createFlashback(graph,omitted):null);
    const settings=status(!query.get('before')&&!brief&&!patterns&&!flashback), scope=query.get('point')||'';
    if (scope && !/^(?:[at]:[\w-]{1,200}|w:[a-f0-9]{64})$/.test(scope)) throw failure('Invalid memory point.');
    const cursor=query.get('before')||'';
    if (replay && (cursor||scope)) throw failure('This view uses the complete visible history.');
    if (cursor && !/^[ep]\d{1,15}$/.test(cursor)) throw failure('Invalid history cursor.');
    const since=brief&&patterns?.since;
    const choices=!replay && query.get('view')==='choices'?choiceList(cursor?Number(cursor.slice(1)):Infinity):null;
    if (choices && cursor.startsWith('p')) throw failure('Invalid choice cursor.');
    const items=[], rooms=new Map(),card=cardReader(db);
    const conversations=new Map(), films=new Map();
    for (const s of sources) {
      if ((s.kind==='attachment'||s.kind==='preview') && graph.assets.has(s.asset))
        conversations.set([s.owner,s.anchor,s.asset].join('/'),s);
      if (s.output && s.producedAt && graph.assets.has(s.asset) && !omitted.has(s.asset))
        films.set(s.output,{owner:'w:'+keyOf('canvas',s.owner),asset:s.asset,at:s.producedAt,action:'film'});
    }
    const filmAssets=since&&films.size?new Set([...films.values()].map(row=>row.asset)):null;
    const assetScope=scope.startsWith('a:')?scope.slice(2):null;
    const matches=row=>!scope || scope===row.owner || (assetScope && assetScope===row.asset);
    function present(row,assets,prior=false,versions) {
      if (row.action==='film' && !prior) {
        const source=films.get(row.anchor);
        if (!source || source.owner!==row.owner || !matches(source)) return;
        row={...row,asset:source.asset};
      }
      if (row.asset && (excluded.has(row.asset)||!assets.has(row.asset))) return;
      if (row.action==='refined' && (excluded.has(row.anchor)||!assets.has(row.anchor))) return;
      if (row.action==='picked' && versions?.get(row.asset)!==row.was) return;
      const key=row.owner.slice(2);
      let point;
      if (row.owner.startsWith('w:')) {
        const work=graph.catalog.get(key);
        if (!work || (work.members.size && !graph.summaries.has(key))) return;
        point={id:row.owner,kind:'work',type:work.kind,name:work.title};
      } else if (row.owner.startsWith('t:')) {
        if (!conversations.has([key,row.anchor,row.asset].join('/'))) return;
        if (!rooms.has(key)) rooms.set(key,talks.reminiqueExcerpt(key,row.anchor)?.title);
        if (rooms.get(key)==null) return;
        point={id:row.owner,kind:'talk',name:rooms.get(key),message:row.anchor};
      } else {
        const output=assets.get(key);
        if (!output) return;
        point={id:row.owner,name:output.name,kind:output.media};
      }
      const item={at:row.at,point,action:row.action,was:row.action==='picked'?'':row.was||'',now:row.now||'',prior};
      if((row.action==='edited'||row.action==='canvasResult')&&row.anchor){
        const change=point.type==='canvas'&&card(row);
        if(!change)return;
        Object.assign(item,change,{was:''});
      }
      if (row.action==='cast') {
        const character=graph.summaries.get(row.anchor);
        if (character?.kind!=='character') return;
        if (!replay) item.character=character.title;
      }
      if (row.asset && row.owner!=='a:'+row.asset) {
        const a=assets.get(row.asset);
        item.asset={id:'a:'+row.asset,name:a.name,kind:a.media};
      }
      if (choices) choices.add(item,row);
      else if (replay) replay.add(item,row);
      else items.push(item);
    }
    // Keyset paging keeps consecutive pages stable during new saves. Resolve
    // unlinked assets against the live Library, never a historical name cache.
    if (!cursor.startsWith('p')) {
      let before=cursor && !choices?Number(cursor.slice(1)):Number.MAX_SAFE_INTEGER;
      let where=assetScope?" AND (asset=? OR action='film')":scope?' AND owner=?':'';
      if (choices) where+=" AND action IN ('picked','refined','cast','idea','revision','rewrite','undoIdea')";
      if(patterns)where+=independentEvents(db);
      const args=scope?[assetScope||scope]:[];
      if (since) {
        // A Library save takes precedence over a Film output of the same file,
        // even when that save predates the voting window. Keep the full origin
        // and receipt checks for old files picked again today.
        where+=" AND action IN ('picked','hair','saved','film') AND (at>=?";
        args.push(since);
        if (filmAssets) {
          where+=" OR action='film' OR (action='saved' AND asset IN (SELECT value FROM json_each(?)))";
          args.push(JSON.stringify([...filmAssets]));
        }
        where+=')';
      }
      const select=db.prepare('SELECT * FROM memory_events WHERE seq<?'+where+' ORDER BY seq DESC LIMIT 128');
      while (true) {
        const rows=select.all(before,...args);
        const ids=rows.flatMap(r=>r.action==='refined'?[r.asset,r.anchor]:[r.asset]);
        const extra=resolve([...new Set(ids.filter(id=>id && !excluded.has(id) && !graph.assets.has(id)))]);
        const picked=rows.filter(r=>r.action==='picked' && !excluded.has(r.asset)).map(r=>r.asset);
        const versions=picked.length?signatures?.([...new Set(picked)]):null;
        const assets=extra.size?new Map([...graph.assets,...extra]):graph.assets;
        for (const row of rows) {
          present(row,assets,false,versions);
          if (items.length>40) return {...settings,items:items.slice(0,40),next:'e'+(row.seq+1)};
          before=row.seq;
        }
        if (rows.length<128) break;
      }
    }
    if (choices) return choices.finish(settings);
    // Older evidence stays with its original owner. No inferred dates from
    // file mtimes, and no replay of actions from a paused recording interval.
    if (since && settings.started<=since && !filmAssets) return replay.finish(settings,hidden);
    const prior=[];
    const earlier=row=>{
      if (since && row.at<since && !filmAssets?.has(row.asset)) return;
      if (row.at && row.at<settings.started && !omitted.has(row.asset) && matches(row)) prior.push(row);
    };
    const seen=new Set(db.prepare("SELECT asset FROM memory_events WHERE action IN ('saved','indexed')").all().map(row=>row.asset));
    for (const work of graph.summaries.values()) {
      if (!work.receipt || seen.has(work.cover.id)) continue;
      seen.add(work.cover.id);
      earlier({owner:'a:'+work.cover.id,asset:work.cover.id,at:work.at,action:'saved'});
    }
    for (const row of films.values()) earlier(row);
    if (!since) for (const row of conversations.values()) earlier({owner:'t:'+row.owner,anchor:row.anchor,asset:row.asset,
      at:row.at,action:row.kind==='attachment'?'attached':'preview'});
    prior.sort((a,b)=>b.at.localeCompare(a.at)||a.owner.localeCompare(b.owner)||a.asset.localeCompare(b.asset));
    for (let i=cursor.startsWith('p')?Number(cursor.slice(1)):0;i<prior.length;i++) {
      present(prior[i],graph.assets,true);
      if (items.length>40) return {...settings,items:items.slice(0,40),next:'p'+i};
    }
    return replay?replay.finish(settings,hidden):{...settings,items,next:null};
  }
  let consent,patterns;
  function allowsReason(revision,topic,question=false) {
    const state=status();
    if (!state.recording || state.incomplete) return false;
    consent??=referenceControls(db);
    patterns??=patternControls(db);
    const prefs=consent.read();
    return prefs.enabled && prefs.revision===revision && (!question || prefs.style==='suggest') &&
      !prefs.excluded.includes(topic) && !patterns.hidden().includes(topic);
  }
  // A Synavique correction may address an earlier companion statement.
  // Only touch the matching fixed labels, never notes or work decisions.
  function clarifyCompanion({topic,value},at) {
    const connection=open();
    if(!connection.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='companion_memories'").get())return;
    connection.exec('BEGIN IMMEDIATE');
    try {
      const {changes}=connection.prepare("UPDATE companion_memories SET content=json_set(content,'$.cause','corrected') "+
        "WHERE kind='reason' AND at<=? AND json_extract(content,'$.topic')=? AND json_extract(content,'$.value')=? "+
        "AND json_extract(content,'$.cause') IN ('avoid','mismatch') AND (SELECT enabled FROM companion_control WHERE id=1)=1")
        .run(at,topic,value);
      if(changes)connection.prepare('UPDATE companion_control SET revision=revision+1 WHERE id=1').run();
      connection.exec('COMMIT');
    }catch(error){connection.exec('ROLLBACK');throw error;}
  }
  return { commit, message, saved, choice, status, read, recording:()=>!!control().recording, setRecording, acknowledgeGap, exclude, allowsReason, clarifyCompanion, signals,
    forecastAsset:resultAsset,forecastMedia:workMedia,onForecastCommit(fn){forecastCommit=fn;},
    allowSituationAssets,workVersion:()=>workVersion, recentChanges:(work,members,resolve,omitted,range)=>recentChanges(open(),work,members,resolve,omitted,range),
    withPending:recovery.withPending,choiceReferences,choiceReferenceVersion:()=>referenceVersion,
    allowChoiceReview:allowPictureSuggestion,modelExperience,imageChoices,videoChoices,musicChoices,voiceChoices,sfxChoices,
    close(){ closed=true; modelExperience.resultReviews.cancel(); modelExperience.voiceReviews.cancel(); modelExperience.renders.close(); modelExperience.discardControls(); discardChoices(); recovery.close(); db?.close(); } };
}
