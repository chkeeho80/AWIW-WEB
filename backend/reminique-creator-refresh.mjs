// The durable queue is the difference between current matches and verified
// analyses. Only IDs live here. Reconcile after restart without loading WeMM.
export function createCreatorRefresh({catalog,store,check,cancel,busy,onPending}) {
  const needed=new Set(),dirty=new Set();
  let timer,closed=false,running=false,cursor=null,restart=false;
  const pageSize=16;
  function schedule(delay=150) {
    if (closed||timer||running) return;
    timer=setTimeout(tick,delay);
    timer.unref?.();
  }
  function rescan() {
    if (closed) return;
    if (cursor!==null) restart=true;
    else cursor='';
    schedule();
  }
  function change(id) {
    if (closed||!id) return;
    dirty.add(id);
    schedule();
  }
  function discard(id) {
    dirty.delete(id);
    needed.delete(id);
    cancel(id);
  }
  function reset() {
    cancel();
    dirty.clear();
    needed.clear();
    cursor=null;
    restart=false;
    rescan();
  }
  function step() {
    const db=store();
    if (!db) {
      dirty.clear();
      needed.clear();
      cursor=null;
      restart=false;
      return;
    }
    let page;
    if (dirty.size) {
      page=[];
      for (const id of dirty) {
        page.push(id);
        if (page.length===pageSize) break;
      }
    } else if (cursor!==null) {
      const stored=db.prepare('SELECT asset FROM creator_knowledge WHERE asset>? ORDER BY asset LIMIT ?')
        .all(cursor,pageSize).map(r=>r.asset);
      page=[...new Set([...stored,...catalog.page(cursor,pageSize)])].sort().slice(0,pageSize);
      if (!page.length) {
        cursor=restart?'':null;
        restart=false;
        return;
      }
    } else return;
    const scanning=!dirty.size;
    for (const id of page) {
      if (check(db,id)) needed.add(id);
      else needed.delete(id);
      dirty.delete(id);
      if (scanning) cursor=id;
    }
    if (needed.size) onPending?.();
  }
  async function tick() {
    timer=null;
    running=true;
    let delay=35;
    try {
      if (await busy?.()) delay=2000;
      else if (!closed) step();
    } catch {
      // Keep the failed ID/cursor for retry. Errors are never deletions.
      delay=10000;
    } finally {
      running=false;
      if (cursor!==null||dirty.size) schedule(delay);
    }
  }
  const unsubscribe=catalog.subscribe(event=>{
    if (event.type==='model-record-removed') {
      discard(event.modelId);
      change(event.modelId);
    } else if (event.type==='hash-finished') change(event.modelId);
    else if (['source-removed','source-excluded','file-action','scan-finished'].includes(event.type)) {
      // Some removed entries may have had no stored row yet.
      needed.clear();
      rescan();
    }
  });
  rescan();
  return {
    change,discard,reset,
    complete:id=>needed.delete(id),
    waiting:id=>needed.has(id),
    defer:id=>needed.delete(id),
    next() {
      const [id]=this.pending(1);
      if (id) {
        needed.delete(id);
        needed.add(id);
      }
      return id;
    },
    pending(limit=16) {
      const ids=[];
      if (closed||!Number.isInteger(limit)||limit<1||limit>64||!needed.size) return ids;
      const db=store();
      if (!db) return ids;
      for (const id of needed) {
        if (check(db,id)) ids.push(id);
        else needed.delete(id);
        if (ids.length===limit) break;
      }
      return ids;
    },
    close() {
      closed=true;
      clearTimeout(timer);
      unsubscribe?.();
      dirty.clear();
      needed.clear();
    }
  };
}
