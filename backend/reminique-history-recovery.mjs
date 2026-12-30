import { DatabaseSync } from 'node:sqlite';
import { statSync } from 'node:fs';
import { join } from 'node:path';

// A failed live transaction must leave neither half a batch nor a second
// generation. Replay only projected facts. Drafts, trials, prompts and the
// original work objects never go into the recovery database.
export function historyTransaction(db,work){
  db.exec('BEGIN IMMEDIATE');
  try{
    const value=work();
    db.exec('COMMIT');
    return value;
  }catch(error){
    if(db.isTransaction)db.exec('ROLLBACK');
    throw error;
  }
}

// Open lazily. In particular, a writer lock on reminique.sqlite must not
// prevent saving an already observed change, or delay an ordinary work save.
export function createHistoryRecovery(dataDir){
  const file=join(dataDir,'reminique-recovery.sqlite');
  const limit=8192;
  let queue,checked=false,blocked=false,unknown=0,pending=0,gaps=0,acknowledged=0,recovered=0,nextAttempt=0;
  function inspect(){
    pending=queue.prepare('SELECT count(*) AS n FROM pending').get().n;
    const row=queue.prepare('SELECT missing,acknowledged FROM recovery WHERE id=1').get();
    gaps=row.missing;
    acknowledged=row.acknowledged;
    blocked=false;
  }
  function open(){
    if(queue)return queue;
    const db=new DatabaseSync(file, { timeout: 1000 });
    try{
      db.exec(`CREATE TABLE IF NOT EXISTS recovery(id INTEGER PRIMARY KEY CHECK(id=1), missing INTEGER NOT NULL, acknowledged INTEGER NOT NULL);
        INSERT OR IGNORE INTO recovery VALUES(1,0,0);
        CREATE TABLE IF NOT EXISTS pending(
          seq INTEGER PRIMARY KEY, started TEXT NOT NULL, at TEXT NOT NULL,
          owner TEXT NOT NULL, action TEXT NOT NULL, asset TEXT NOT NULL, was TEXT NOT NULL,
          now TEXT NOT NULL, anchor TEXT NOT NULL, contextual INTEGER NOT NULL);`);
      queue=db;
      inspect();
      return db;
    }catch(error){db.close();queue=undefined;throw error;}
  }
  function check(){
    if(checked&&!blocked&&!unknown)return;
    try{
      if(queue)inspect();
      else if(unknown||statSync(file,{throwIfNoEntry:false}))open();
      if(unknown){
        queue.prepare('UPDATE recovery SET missing=missing+? WHERE id=1').run(unknown);
        unknown=0;
        inspect();
      }
      checked=true;
    }catch{blocked=true;}
  }
  function retain(started,at,events){
    try{
      const db=open();
      historyTransaction(db,()=>{
        // No consent snapshot or no projection: retain a count, not content.
        if(!started||!events?.length||pending+events.length>limit){
          db.exec('UPDATE recovery SET missing=missing+1 WHERE id=1');
          return;
        }
        const insert=db.prepare('INSERT INTO pending(started,at,owner,action,asset,was,now,anchor,contextual) VALUES(?,?,?,?,?,?,?,?,?)');
        for(const {owner,action,asset='',was='',now='',anchor='',contextual} of events){
          if(!insert.run(started,at,owner,action,asset,was,now,anchor,contextual?1:0).changes)
            throw new Error('Recovery entry unavailable.');
        }
      });
      inspect();
      checked=true;
    }catch{
      // Even the fallback store may be full. Never report a successful save.
      blocked=true;
      unknown++;
    }
    // Keep the first deadline even if autosaves arrive continuously.
    if(!nextAttempt)nextAttempt=Date.now()+5000;
  }
  // Use one SQLite transaction for both files. On failure the queued rows
  // survive; on success they disappear together with the journal commit.
  function withPending(db,work){
    check();
    if(blocked)throw new Error('Recovery storage unavailable.');
    if(!pending)return work(false);
    db.prepare('ATTACH DATABASE ? AS memory_retry').run(file);
    try{return work(true);}
    finally{
      db.exec('DETACH DATABASE memory_retry');
      inspect();
    }
  }
  function recover(db,control,write,force=false){
    check();
    if(db.isTransaction||!control.recording||(!pending&&!blocked)||(!force&&Date.now()<nextAttempt))return;
    nextAttempt=Date.now()+5000;
    try{
      const count=withPending(db,attached=>attached?historyTransaction(db,()=>{
        const current=db.prepare('SELECT started,recording FROM memory_control WHERE id=1').get();
        if(!current.recording||current.started!==control.started)return 0;
        const rows=db.prepare('SELECT * FROM memory_retry.pending ORDER BY seq').all();
        // Never import a detached queue from a different journal.
        if(rows.some(row=>row.started!==current.started))throw new Error('Journal identity mismatch.');
        const inserted=write(rows);
        if(db.prepare('DELETE FROM memory_retry.pending').run().changes!==rows.length)
          throw new Error('Incomplete recovery transaction.');
        return inserted;
      }):0);
      recovered+=count;
      if(!pending)nextAttempt=0;
    }catch{ /* Keep the queue intact and retry later. */ }
  }
  function status(){
    const missing=gaps+unknown;
    const incomplete=!!(pending||missing>acknowledged||blocked);
    return {incomplete,...(incomplete||missing||recovered?{recovery:{pending,missing,acknowledged,recovered,blocked}}:{})};
  }
  // Explicit consent to continue with a known gap is not a reconstruction.
  // A later gap blocks automatic use again. Never discard a retryable event.
  function acknowledge(count){
    if(blocked||unknown||pending||!queue||!Number.isSafeInteger(count)||count<=0)return false;
    const result=queue.prepare(`UPDATE recovery SET acknowledged=missing
      WHERE id=1 AND missing=? AND missing>acknowledged AND NOT EXISTS(SELECT 1 FROM pending)`).run(count);
    inspect();
    return !!result.changes;
  }
  function purge(db,condition,asset){
    if(!pending)return;
    const remove=()=>db.prepare('DELETE FROM memory_retry.pending'+condition).run(asset,'a:'+asset,asset);
    // Live exclusions attach before BEGIN. Standalone history callers have no surrounding transaction.
    if(db.isTransaction)remove();
    else withPending(db,remove);
  }
  return {retain,check,recover,withPending,purge,acknowledge,status,close(){queue?.close();}};
}
