import { keyOf, receiptKey } from './reminique-keys.mjs';
import { canvasEdits } from './reminique-canvas-activity.mjs';
import { recentChanges, trackedFields } from './reminique-work-activity.mjs';
import { createHistoryRecovery, historyTransaction } from './reminique-history-recovery.mjs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { creationGraph } from './reminique-creation.mjs';
import { filmImageReferences, linkRoles, liveWork, videoProjects } from './reminique-references.mjs';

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

export function createMemoryHistory({dataDir}) {
  let db, closed=false;
  const recovery=createHistoryRecovery(dataDir);
  const started=new Date().toISOString();
  function open() {
    if (closed) throw new Error('History closed.');
    if (db) return db;
    const connection=new DatabaseSync(join(dataDir,'reminique.sqlite'), { timeout: 1000 });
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
        CREATE UNIQUE INDEX IF NOT EXISTS memory_source ON memory_events(owner,action,asset,anchor)
          WHERE action IN ('saved','indexed','attached','preview');
        CREATE TABLE IF NOT EXISTS memory_omitted(asset TEXT PRIMARY KEY);
      `);
      connection.prepare('INSERT OR IGNORE INTO memory_control VALUES(1,?,1)').run(started);
      db=connection;
      return db;
    } catch (error) { connection.close(); throw error; }
  }
  const control=()=>open().prepare('SELECT * FROM memory_control WHERE id=1').get();
  function status(force=false) {
    const row=control();
    recovery.recover(db,row,append,force);
    return {recording:!!row.recording,started:row.started,...recovery.status()};
  }
  // A zero-row insert is safe only for a deliberate exclusion or the
  // original receipt covered by one of the journal's unique indexes.
  function expectedSkip(owner,action,asset,anchor){
    if(db.prepare('SELECT 1 FROM excluded WHERE asset=?').get(asset))return true;
    if(action==='film')return db.prepare("SELECT 1 FROM memory_events WHERE action='film' AND anchor=?").get(anchor);
    return ['saved','indexed','attached','preview'].includes(action)&&
      db.prepare('SELECT 1 FROM memory_events WHERE owner=? AND action=? AND asset=? AND anchor=?').get(owner,action,asset,anchor);
  }
  // Both live and delayed writes share the same exclusion and uniqueness rules.
  function append(entries) {
    const insert=db.prepare(`INSERT INTO memory_events(at,owner,action,asset,was,now,anchor)
      SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM excluded WHERE asset=?)
      ON CONFLICT DO NOTHING`);
    let added=0;
    for(const {at,owner,action,asset='',was='',now='',anchor=''} of entries) {
      if(insert.run(at,owner,action,asset,was,now,anchor,asset).changes)added++;
      else if(!expectedSkip(owner,action,asset,anchor))throw new Error('Missing history entry.');
    }
    return added;
  }
  // Journal failures must never fail a work save or trigger another generation.
  function record(build) {
    let settings,entries;
    const at=new Date().toISOString();
    try {
      settings=status();
      if(!settings.recording)return;
      entries=build(settings.started).map(e=>({...e,at}));
      if(!entries.length)return;
      // Later actions wait behind the failed batch to preserve journal order.
      if(!settings.recovery?.pending&&!settings.recovery?.blocked){
        historyTransaction(db,()=>append(entries));
        return;
      }
    }catch{ /* Retain only facts from a successfully projected save below. */ }
    if(entries){
      try{
        const excluded=db.prepare('SELECT 1 FROM excluded WHERE asset=?');
        entries=entries.filter(e=>!excluded.get(e.asset||''));
        if(!entries.length)return;
      }catch{entries=undefined;}
    }
    recovery.retain(settings?.started,at,entries);
  }
  // Invalidate in-flight work reads even on an unrecorded or failed save.
  let workVersion=0;
  function commit(kind,before,after,resolve,madeFrom) {
    workVersion++;
    record(since=>changes(kind,project(kind,before,resolve),project(kind,after,resolve),since,resolve,madeFrom));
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
    record(()=>[{owner:'a:'+asset,action:output?'saved':'indexed',asset,anchor:receipt ? receiptKey(receipt) : ''}]);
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
    workVersion++;
    return status(true);
  }
  // Called in the very same transaction as the exclusion in the live index.
  function exclude(connection,asset) {
    workVersion++;
    const condition=' WHERE asset=? OR owner=?';
    connection.prepare('DELETE FROM memory_events'+condition).run(asset,'a:'+asset);
    recovery.purge(connection,condition,asset);
    connection.prepare('INSERT OR IGNORE INTO memory_omitted VALUES(?)').run(asset);
  }

  return { commit, message, saved, status, recording:()=>!!control().recording, setRecording, acknowledgeGap, exclude,
    workVersion:()=>workVersion, recentChanges:(work,members,resolve)=>recentChanges(open(),work,members,resolve),
    withPending:recovery.withPending,
    close(){ closed=true; recovery.close(); db?.close(); } };
}
