import { setImmediate as yieldTurn } from 'node:timers/promises';
import { verifiedTests } from './reminique-evidence.mjs';

const conflict=()=>Object.assign(Error('Visual build unavailable'),{statusCode:409});
export function validBuildRequest(body,count) {
  if (body?.action==='progress') return count===1;
  if (count!==2) return false;
  if (body.action==='build') return [12,100,1000,'all','continuous'].includes(body.amount);
  return ['pause','resume','cancel'].includes(body.action) && Number.isSafeInteger(body.job) && body.job>0;
}

// Only an explicit continuous job may add more revisions after the first selection.
export function visualBuild({writer,reader,gallery,dataDir,pending}) {
  writer.exec(`CREATE TABLE IF NOT EXISTS visual_build(
    id INTEGER PRIMARY KEY CHECK(id=1),job INTEGER NOT NULL,state TEXT NOT NULL,
    total INTEGER NOT NULL,added INTEGER NOT NULL,previews INTEGER NOT NULL,skipped INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS visual_queue(
      position INTEGER PRIMARY KEY,asset TEXT UNIQUE NOT NULL,revision TEXT NOT NULL);`);
  if (!writer.prepare('PRAGMA table_info(visual_build)').all().some(c=>c.name==='continuous'))
    writer.exec('ALTER TABLE visual_build ADD COLUMN continuous INTEGER NOT NULL DEFAULT 0');
  const read=writer.prepare('SELECT job,state,total,added,previews,skipped,continuous FROM visual_build WHERE id=1');
  const status=()=>read.get() || {state:'idle'};
  const running=()=>status().state==='running';
  const setState=writer.prepare('UPDATE visual_build SET state=? WHERE id=1');
  let isolate=0, failures=0, watermark=0, reviewAt=0;
  function change({action,job}) {
    const current=status();
    if (job!==current.job || !['running','paused'].includes(current.state)) throw conflict();
    if (action==='cancel') {
      writer.exec("BEGIN; DELETE FROM visual_queue; UPDATE visual_build SET state='cancelled'; COMMIT");
    } else {
      failures=0;reviewAt=0;
      setState.run(action==='pause'?'paused':'running');
    }
    return status();
  }

  // Use the Gallery owner's live production/character projections and the
  // same ordinary-library and reviewed-test rules as picture recommendations.
  async function membership(signal,inspect,options) {
    const [production,characters,tests]=await Promise.all([
      gallery.refreshProductionLinks(),gallery.refreshCharacterLinks(),verifiedTests(dataDir)
    ]);
    signal.throwIfAborted();
    if (!['ready','not-configured'].includes(production?.status) || characters===false) throw conflict();
    inspect?.(tests);
    return rows=>gallery.reminiqueSignalIds(rows.map(r=>r.id),tests,'image',options);
  }
  // The high-water mark catches new files while an older batch drains. A periodic
  // full pass recovers delayed source scans, reused rowids and changes in scope.
  async function select(amount,model,signal,permitted,after) {
    const continuous=amount==='continuous';
    const top=reader.prepare('SELECT coalesce(max(rowid),0) AS id FROM catalog.images').get().id;
    const allowed=await membership(signal);
    const page=reader.prepare('SELECT i.rowid AS pos,i.id,i.signature'+pending+
      (continuous ? ` AND NOT EXISTS (SELECT 1 FROM visual_queue q WHERE q.asset=i.id)
        AND NOT EXISTS (SELECT 1 FROM embedding old WHERE old.asset=i.id AND old.model=? AND (old.vector IS NOT NULL OR old.retry=0))` : '')+
      ' AND i.rowid>? AND i.rowid<=? ORDER BY i.rowid DESC LIMIT 512');
    const selected=[];
    let before=top;
    const now=Date.now();
    for (;;) {
      signal.throwIfAborted();
      if (!permitted()) throw conflict();
      const rows=page.all(model,now,...(continuous?[model]:[]),after,before);
      if (!rows.length) break;
      const visible=allowed(rows);
      for (const row of rows) {
        if (visible.has(row.id) && row.signature) selected.push([row.id,row.signature]);
        if (selected.length===amount) break;
      }
      if (selected.length===amount || rows.length<512) break;
      before=rows.at(-1).pos-1;
      await yieldTurn();
    }
    return {selected,top};
  }
  function enqueue(selected) {
    if (!selected.length) return;
    const first=writer.prepare('SELECT coalesce(min(position),0) AS pos FROM visual_queue').get().pos-selected.length;
    writer.prepare(`INSERT INTO visual_queue(position,asset,revision)
      SELECT ?+key,json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?)`).run(first,JSON.stringify(selected));
  }
  async function start(amount,model,signal,permitted) {
    if (['running','paused'].includes(status().state)) throw conflict();
    const continuous=amount==='continuous';
    const {selected,top}=await select(amount,model,signal,permitted,0);
    signal.throwIfAborted();
    if (!permitted()) throw conflict();
    writer.exec('BEGIN');
    try {
      writer.exec('DELETE FROM visual_queue');
      enqueue(selected);
      writer.prepare(`INSERT OR REPLACE INTO visual_build(id,job,state,total,added,previews,skipped,continuous)
        VALUES(1,?,?,?,0,0,0,?)`).run((status().job||0)+1,selected.length||continuous?'running':'complete',selected.length,+continuous);
      writer.exec('COMMIT');
    } catch (error) {writer.exec('ROLLBACK');throw error;}
    isolate=failures=0;
    watermark=top;reviewAt=Date.now()+300000;
    return status();
  }
  async function discover(model,signal,permitted) {
    const full=Date.now()>=reviewAt;
    if (!full && !reader.prepare('SELECT 1 FROM catalog.images WHERE rowid>? LIMIT 1').get(watermark)) return;
    const {selected,top}=await select('continuous',model,signal,permitted,full?0:watermark);
    signal.throwIfAborted();
    if (!permitted()) throw conflict();
    if (selected.length) {
      writer.exec('BEGIN');
      try {
        enqueue(selected);
        writer.prepare('UPDATE visual_build SET total=total+? WHERE id=1').run(selected.length);
        writer.exec('COMMIT');
      } catch (error) {writer.exec('ROLLBACK');throw error;}
    }
    watermark=top;
    if (full) reviewAt=Date.now()+300000;
  }

  // A disconnected drive stays pending without blocking other drives.
  function next(limit) {
    return reader.prepare(`SELECT q.asset AS id,q.revision AS signature FROM visual_queue q
      LEFT JOIN catalog.images i ON i.id=q.asset LEFT JOIN catalog.sources s ON s.id=i.source_id
      WHERE i.id IS NULL OR i.signature<>q.revision OR NOT allowed(q.asset)
        OR (i.availability='available' AND s.status='ready')
      ORDER BY q.position LIMIT ?`).all(isolate?1:limit);
  }
  // Direct comparisons and opt-out checks also work before Gallery is initialized.
  let offline;
  function unavailable(row) {
    offline??=reader.prepare(`SELECT 1 FROM catalog.images i LEFT JOIN catalog.sources s ON s.id=i.source_id
      WHERE i.id=? AND i.signature=? AND allowed(i.id) AND (i.availability IS NOT 'available' OR s.status IS NOT 'ready')`);
    return offline.get(row.id,row.signature);
  }
  // Called inside the vector transaction. A restart sees both writes or neither.
  function settle(rows) {
    const remove=writer.prepare('DELETE FROM visual_queue WHERE asset=?');
    let added=0,skipped=0,previews=0;
    for (const row of rows) {
      if (!row.saved && row.signature && unavailable(row)) continue;
      if (!remove.run(row.id).changes) continue;
      if (row.saved) {added++;if (row.preview) previews++;}
      else skipped++;
    }
    if (added+skipped) writer.prepare(`UPDATE visual_build SET added=added+?,previews=previews+?,skipped=skipped+?,
      state=CASE WHEN continuous=0 AND NOT EXISTS(SELECT 1 FROM visual_queue) THEN 'complete' ELSE state END`).run(added,previews,skipped);
  }
  function finish(rows,failed) {
    if (failed && rows.length>1) {isolate=rows.length;return;}
    if (isolate) isolate--;
    if (failed) {
      // Repeated encoder failure is likely a runtime problem. Retain the
      // remaining selection for an explicit resume instead of draining it.
      if (++failures>=3) {setState.run('paused');return;}
      writer.exec('BEGIN');
      try {settle(rows);writer.exec('COMMIT');}
      catch (error) {writer.exec('ROLLBACK');throw error;}
    } else failures=0;
  }
  return {start,discover,change,status,running,next,membership,settle,finish};
}
