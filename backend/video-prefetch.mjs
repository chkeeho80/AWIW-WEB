// Optional model-cover preparation. Metadata synchronization stays complete
// regardless of this queue; a downloaded video uses the normal media cache.
export function createVideoPrefetch({db,listCandidates,prepare,isBusy=()=>false,canRun=()=>true,idleMs=5000,pollMs=500,retryBaseMs=30000,maxAttempts=3}={}){
  db.exec(`CREATE TABLE IF NOT EXISTS video_prefetch(media_id TEXT PRIMARY KEY,state TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,retry_at INTEGER NOT NULL DEFAULT 0,error TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS video_prefetch_pending ON video_prefetch(state,retry_at);
    CREATE TABLE IF NOT EXISTS video_prefetch_control(id INTEGER PRIMARY KEY CHECK(id=1),retry_at INTEGER NOT NULL DEFAULT 0);
    INSERT OR IGNORE INTO video_prefetch_control(id) VALUES(1);
    UPDATE video_prefetch SET state='pending' WHERE state IN ('running','complete');`);
  // Revisit completed entries once on startup: prepare validates/reuses disk
  // cache, and restores files removed from the cache while the app was closed.
  let closed=false,timer=null,ticking=null,active=null,dirty=true,lastActivity=Date.now();
  let candidates=new Map();
  const stamp=()=>new Date().toISOString();
  const busy=()=>Boolean(isBusy());
  function schedule(){if(closed||timer)return;timer=setTimeout(()=>{timer=null;void tick().catch(()=>{});},Math.max(1,pollMs));timer.unref?.();}
  function interrupt(){lastActivity=Date.now();active?.controller.abort();}
  function reconcile(){
    if(!dirty)return;const next=new Map();
    for(const item of listCandidates()){
      const group=next.get(item.id)||[];group.push(item);next.set(item.id,group);
      db.prepare('INSERT OR IGNORE INTO video_prefetch(media_id,updated_at) VALUES(?,?)').run(item.id,stamp());
    }
    for(const row of db.prepare('SELECT media_id FROM video_prefetch').all())if(!next.has(row.media_id))db.prepare('DELETE FROM video_prefetch WHERE media_id=?').run(row.media_id);
    candidates=next;dirty=false;
  }
  const eligible=id=>(candidates.get(id)||[]).some(canRun);
  function tick(){
    if(closed)return Promise.resolve();if(ticking)return ticking;
    ticking=Promise.resolve().then(()=>{
      if(closed)return;
      if(busy()){interrupt();return;}
      if(active){if(dirty)reconcile();if(!eligible(active.id))interrupt();return;}
      if(Date.now()-lastActivity<idleMs)return;
      reconcile();if(db.prepare('SELECT retry_at FROM video_prefetch_control WHERE id=1').get().retry_at>Date.now())return;
      const item=db.prepare("SELECT * FROM video_prefetch WHERE state='pending' AND retry_at<=? ORDER BY retry_at,media_id").all(Date.now()).find(row=>eligible(row.media_id));
      if(!item)return;
      const controller=new AbortController(),task={id:item.media_id,controller,promise:null};active=task;
      db.prepare("UPDATE video_prefetch SET state='running',updated_at=? WHERE media_id=?").run(stamp(),task.id);
      task.promise=(async()=>{
        try{
          await prepare(task.id,{signal:controller.signal});controller.signal.throwIfAborted();
          db.prepare("UPDATE video_prefetch SET state='complete',attempts=0,retry_at=0,error='',updated_at=? WHERE media_id=?").run(stamp(),task.id);
        }catch(error){
          if(controller.signal.aborted){
            db.prepare("UPDATE video_prefetch SET state='pending',updated_at=? WHERE media_id=?").run(stamp(),task.id);
          }else{
            const attempts=item.attempts+1,transient=[429,502,503,504].includes(error.statusCode)||error.name==='TimeoutError',retry=transient&&attempts<maxAttempts;
            const retryAt=Date.now()+Math.max(Number(error.retryAfterMs)||0,Math.min(900000,retryBaseMs*2**Math.min(attempts-1,5)));
            db.prepare('UPDATE video_prefetch SET state=?,attempts=?,retry_at=?,error=?,updated_at=? WHERE media_id=?').run(retry?'pending':'error',attempts,retry?retryAt:0,String(error.message||error).slice(0,1024),stamp(),task.id);
            if(error.statusCode===429)db.prepare('UPDATE video_prefetch_control SET retry_at=MAX(retry_at,?) WHERE id=1').run(retryAt);
          }
        }finally{if(active===task)active=null;schedule();}
      })();
    }).finally(()=>{ticking=null;schedule();});return ticking;
  }
  function getStatus(){const n=db.prepare("SELECT COUNT(*) AS total,SUM(state='complete') AS completed,SUM(state IN ('pending','running')) AS pending,SUM(state='error') AS failed FROM video_prefetch").get();return{status:active?'running':n.pending?'waiting':n.failed?'error':'idle',total:n.total,completed:n.completed||0,pending:n.pending||0,failed:n.failed||0,...(active?{mediaId:active.id}:{}),foregroundBusy:busy()};}
  schedule();
  return{getStatus,list:()=>db.prepare('SELECT media_id AS mediaId,state,attempts,retry_at AS retryAt,error FROM video_prefetch ORDER BY media_id').all(),
    wake({changed=true,busy:foreground=false}={}){if(closed)return;if(changed)dirty=true;if(foreground)interrupt();schedule();},
    async waitForIdle({ignoreIdle=false}={}){for(let n=0;n<10000;n++){if(ignoreIdle)lastActivity=0;await tick();if(active)await active.promise;if(busy()||db.prepare('SELECT retry_at FROM video_prefetch_control WHERE id=1').get().retry_at>Date.now())return getStatus();if(!dirty&&!db.prepare("SELECT media_id FROM video_prefetch WHERE state='pending' AND retry_at<=?").all(Date.now()).some(row=>eligible(row.media_id)))return getStatus();await new Promise(resolve=>setTimeout(resolve,Math.min(pollMs,5)));}throw Error('Video preparation did not become idle.');},
    async close(){if(closed)return;closed=true;if(timer)clearTimeout(timer);active?.controller.abort();await ticking;await active?.promise;},
  };
}
