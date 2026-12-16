import { createHash } from 'node:crypto';

const digest=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const stale=()=>Object.assign(new Error('The comparison changed.'),{statusCode:409});
const ref=item=>({asset:item.id,stamp:item.stamp,name:item.name,kind:item.kind});
const seenIn=(dream,id)=>dream.sources.some(s=>s.assetId===id);

// A current wire and a dated output are grounds for a comparison, never proof
// that a suggestion was followed. Do not resolve a file by title or recency.
export function createReflections({db,jobAssets,visits}){
  db.exec(`
    CREATE TABLE IF NOT EXISTS dream_reflections(
      dream TEXT PRIMARY KEY, asset TEXT NOT NULL, observed INTEGER NOT NULL,
      link TEXT NOT NULL, stamp INTEGER NOT NULL, opinion TEXT NOT NULL, next TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reflection_skip(dream TEXT PRIMARY KEY);
    CREATE TRIGGER IF NOT EXISTS reflection_forget_dream AFTER DELETE ON dream_journal BEGIN
      DELETE FROM dream_reflections WHERE dream=old.id;
      DELETE FROM reflection_skip WHERE dream=old.id;
    END;
    CREATE TRIGGER IF NOT EXISTS reflection_forget_asset AFTER DELETE ON impressions BEGIN
      DELETE FROM dream_reflections WHERE asset=old.asset;
    END;
    CREATE TRIGGER IF NOT EXISTS reflection_replaced_asset AFTER INSERT ON impressions BEGIN
      DELETE FROM dream_reflections WHERE asset=new.asset AND observed<>new.stamp;
    END;
  `);
  const read=db.prepare('SELECT * FROM dream_reflections WHERE dream=?');
  const skip=db.prepare('SELECT 1 FROM reflection_skip WHERE dream=?');
  const pending=db.prepare('SELECT 1 FROM dream_cards c WHERE NOT EXISTS(SELECT 1 FROM reflection_skip s WHERE s.dream=c.dream) LIMIT 1');
  const any=db.prepare('SELECT 1 FROM dream_reflections LIMIT 1');
  const linked=db.prepare('SELECT * FROM dream_cards WHERE dream=? ORDER BY saved_at DESC');
  const hasSamples=db.prepare('SELECT 1 FROM impressions LIMIT 1');
  const possible=()=>!!(pending.get()&&hasSamples.get());
  const hasNotes=()=>!!any.get();
  const related=new WeakMap();
  const belongs=(reflection,work)=>related.get(reflection)===work;

  async function connections(dream,boards,samples,resolve){
    const candidates=[];
    for(const card of linked.all(dream.id)){
      const board=boards.get(card.work);
      if(!board)continue;
      for(const {to,result} of visits.outputs(dream,board,card)){
        const {kind,fileId,promptId,index,at}=result;
        if(!['audio','image','video'].includes(kind))continue;
        if(!fileId&&(!promptId||!Number.isSafeInteger(index)||index<0))continue;
        const key=fileId||promptId+':'+index;
        const asset=board.kept?.[key]||(!fileId && await resolve(board.environmentId,promptId,index));
        const item=samples.get(asset);
        if(!item||item.kind!==kind||seenIn(dream,asset)||item.stamp<Date.parse(at))continue;
        const link=digest([card.work,card.node,card.slot,card.saved_at,to,key,at,asset]);
        candidates.push({...ref(item),link,work:card.work,at:Date.parse(at)});
      }
    }
    return candidates.sort((a,b)=>b.at-a.at);
  }
  // Resolve original sources, current output, and the current impression on
  // every use, including after inference. Never expose board internals.
  async function attach(dreams,boards,items){
    if(!items.length || !dreams.length)return;
    const samples=new Map(items.map(item=>[item.id,item])),jobs=new Map();
    async function resolve(env,prompt,index){
      if(!env||!jobAssets)return;
      const key=JSON.stringify([env,prompt]);
      if(!jobs.has(key)){
        try{jobs.set(key,(await jobAssets(env,[prompt]))?.[0]||[]);}catch{jobs.set(key,[]);}
      }
      return jobs.get(key).find(a=>a.index===index)?.assetId;
    }
    for(const dream of dreams){
      const row=read.get(dream.id);
      const results=row?.link===''?[]:await connections(dream,boards,samples,resolve);
      const item=row&&samples.get(row.asset);
      if(item && item.stamp===row.observed && (!row.link||results.some(r=>r.link===row.link))){
        dream.reflection={...ref(item),when:row.stamp,connected:!!row.link,opinion:row.opinion,next:row.next};
        if(row.link)related.set(dream.reflection,results.find(r=>r.link===row.link).work);
      }else if(results.length){
        const choice=results[0];
        dream.outcome={...ref(samples.get(choice.asset)),link:choice.link};
      }
    }
  }
  function select(dreams,items,request){
    const automatic=request.action==='reflectIdle';
    const dream=automatic?dreams.find(d=>d.outcome&&!skip.get(d.id)):dreams.find(d=>d.id===request.id);
    if(!dream||dream.reflection)return;
    const target=automatic?dream.outcome:request;
    const item=items.find(i=>i.id===target.asset&&i.stamp===target.stamp);
    if(!item||seenIn(dream,item.id))return;
    const link=target.link||'';
    if(link && (dream.outcome?.link!==link||dream.outcome?.asset!==item.id))return;
    return {dream,item,link};
  }
  function save({dream,item,link},{opinion,next},stamp){
    db.prepare('INSERT OR REPLACE INTO dream_reflections VALUES(?,?,?,?,?,?,?)')
      .run(dream.id,item.id,item.stamp,link,stamp,opinion,next);
    return dream.id;
  }
  function forget(id,when){
    if(read.get(id)?.stamp!==when)throw stale();
    db.exec('BEGIN IMMEDIATE');
    try{
      db.prepare('INSERT OR IGNORE INTO reflection_skip VALUES(?)').run(id);
      db.prepare('DELETE FROM dream_reflections WHERE dream=?').run(id);
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  return {attach,possible,hasNotes,select,save,forget,belongs};
}
