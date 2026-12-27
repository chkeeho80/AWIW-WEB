import { once } from 'node:events';
import { encoderRegistry, embeddingWidth as width } from './reminique-ai-models.mjs';
import { createCreatorKnowledge, setupCreatorKnowledge } from './reminique-creator-knowledge.mjs';
import { plainScene, sceneSimilarityGap } from './reminique-visual-evidence.mjs';
import { promptIndex, promptLead, setupPromptIndex } from './reminique-prompt-index.mjs';
import { validBuildRequest, visualBuild } from './reminique-visual-build.mjs';
import { wemmMemoryLow } from './reminique-wemm-session.mjs';
import { analysisPacing, analysisBatchSize, eligibleImage, maintenancePage, refreshCounts } from './reminique-asset-maintenance.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { revisionKey } from './reminique-evidence.mjs';
import { creatorQuestion } from './reminique-creator-analysis.mjs';
import { createWemm } from './reminique-wemm.mjs';

const fail = (statusCode,message) => Object.assign(new Error(message),{statusCode});
const validId = id => typeof id==='string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id);
// Rebuild only the old single-key table. SQLite rolls back both the rename
// and the copy on interruption, including a disk-full failure.
function setupEmbeddings(db) {
  const columns=db.prepare('PRAGMA table_info(embedding)').all();
  if (columns.some(c=>c.name==='model' && c.pk)) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (columns.length) db.exec('ALTER TABLE embedding RENAME TO previous_embedding');
    db.exec(`CREATE TABLE embedding(asset TEXT NOT NULL,revision TEXT NOT NULL,model TEXT NOT NULL,
      vector BLOB CHECK(length(vector) BETWEEN 4 AND 65536 AND length(vector)%4=0),
      retry INTEGER NOT NULL,preview INTEGER NOT NULL DEFAULT 0,managed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(asset,model));
      CREATE INDEX embedding_model ON embedding(model);`);
    if (columns.length) {
      const optional=name=>columns.some(c=>c.name===name)?name:'0';
      db.exec(`INSERT INTO embedding(rowid,asset,revision,model,vector,retry,preview,managed)
        SELECT rowid,asset,revision,model,vector,retry,${optional('preview')},${optional('managed')}
        FROM previous_embedding;
        DROP TABLE previous_embedding;`);
    }
    db.exec('COMMIT');
  } catch (error) {db.exec('ROLLBACK');throw error;}
}
const limit = 12;
const eligible = ` FROM catalog.images i JOIN catalog.sources s ON i.source_id=s.id WHERE ${eligibleImage}`;
const linked = ` FROM embedding e JOIN catalog.images i ON i.id=e.asset AND i.signature=e.revision
  JOIN catalog.sources s ON s.id=i.source_id WHERE e.model=? AND e.vector IS NOT NULL AND ${eligibleImage}`;

function normalized(values,dimension) {
  if (!Array.isArray(values) || values.length!==dimension || !values.every(Number.isFinite)) throw Error('Invalid embedding');
  const norm = Math.hypot(...values);
  if (!Number.isFinite(norm) || norm<1e-9) throw Error('Empty embedding');
  return Float32Array.from(values,n=>n/norm);
}

function cosine(query,vector) {
  let score=0;
  for (let i=0;i<query.length;i++) score+=vector[i]*query[i];
  return score;
}

function validate(body) {
  const {action,asset,text,enabled} = body || {};
  const count = Object.keys(body || {}).length;
  if (validBuildRequest(body,count)) return;
  if (action==='creator-analyze' && count===3 && validId(asset) && ['claude','codex'].includes(body.provider)) return;
  if (action==='status' && count===1) return;
  if ((action==='configure'||action==='refresh') && count===2 && typeof enabled==='boolean') return;
  if (action==='index' && (count===1 || (count===2 && validId(asset)))) return;
  if (action==='search' && count===2 && (validId(asset) || (typeof text==='string' && text.trim() && text.length<=240 &&
      !/<[|_]|<embedding>|\p{Cc}/u.test(text)))) return;
  throw fail(400,'Choose a local picture or a short search.');
}

// The writer owns only the rebuildable index and its own preference. The
// reader joins the live Gallery read-only. No memory log or model prompts.
export function createAssetKnowledge({dataDir,gallery,excluded,busy,making=busy,creatorSource,creatorCatalog,creatorAI,recording=()=>false,available,encoder=createWemm({busy:making}),alternatives=[]}) {
  const file = join(dataDir,'reminique-assets.sqlite');
  let writer, reader, build, prompts, active, snapshot, closed = false, epoch = 0;
  // Only fixed app examples have stable identities. Never cache a user's
  // question or the request fragments used to compare personal choices.
  let exampleVectors=new WeakMap();
  const unit=values=>normalized(values,width(encoder));
  const registry=encoderRegistry(encoder,alternatives);
  function checkWidth(target) {
    const size=width(target);
    const row=writer.prepare('SELECT length(vector) AS bytes FROM embedding WHERE model=? AND vector IS NOT NULL LIMIT 1').get(target.key);
    if (row && row.bytes!==size*4) throw Error('Encoder key reused with different dimension');
  }
  const allowed = id => validId(id) && !excluded.has(id);
  function openStore() {
    if (closed) throw fail(503,'Asset search closed.');
    if (writer) return;
    try {
      writer = new DatabaseSync(file);
      writer.exec(`PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL);`);
      setupEmbeddings(writer);
      if (!writer.prepare('PRAGMA table_info(settings)').all().some(c=>c.name==='refresh'))
        writer.exec('ALTER TABLE settings ADD COLUMN refresh INTEGER NOT NULL DEFAULT 0');
      if (!writer.prepare('PRAGMA table_info(settings)').all().some(c=>c.name==='encoder'))
        writer.exec('ALTER TABLE settings ADD COLUMN encoder TEXT');
      const selected=writer.prepare('SELECT encoder FROM settings WHERE id=1').get()?.encoder;
      const target=selected && registry.has(selected)?registry.get(selected):encoder;
      if (encoder!==target) {encoder=target;epoch++;exampleVectors=new WeakMap();}
      setupCreatorKnowledge(writer);
      setupPromptIndex(writer);
      for (const id of excluded) forgetCreator(id);
    } catch {
      writer?.close(); writer=null;
      throw fail(503,'Asset store unavailable.');
    }
  }
  function forgetCreator(id) {
    writer.prepare('DELETE FROM creator_knowledge WHERE asset=?').run(id);
  }
  function open() {
    openStore();
    if (reader) return;
    try {
      if (encoder.key) checkWidth(encoder);
      reader = new DatabaseSync(file,{readOnly:true});
      reader.prepare('ATTACH DATABASE ? AS catalog').run(join(dataDir,'gallery.sqlite3'));
      reader.function('allowed',id=>Number(allowed(id)));
      build=visualBuild({writer,reader,gallery,dataDir,pending});
      prompts=promptIndex({writer,reader});
      // Recover a missed invalidation (e.g. an exclusion while the index was offline).
      for (const id of excluded) remove(id);
    } catch {
      reader?.close(); reader=null;
      throw fail(503,'Asset index unavailable.');
    }
  }
  function enabled() {
    return writer.prepare('SELECT enabled FROM settings WHERE id=1').get()?.enabled!==0;
  }
  function canRecord() {
    try {return recording()===true;} catch {return false;}
  }
  function automatic() {
    return writer.prepare('SELECT refresh FROM settings WHERE id=1').get()?.refresh===1;
  }
  function creatorStore() {
    if (closed||!creatorSource||!canRecord()) return;
    openStore();
    return enabled()?writer:undefined;
  }
  const creatorKnowledge=createCreatorKnowledge({
    onPending:creatorAI&&scheduleCreator,
    source:creatorSource,catalog:creatorCatalog,busy,allowed,
    store:()=>!writer&&!existsSync(file)&&!creatorCatalog.page('',1).length?undefined:creatorStore(),
    access:id=>allowed(id)?creatorStore():undefined
  });
  let creatorTimer,creatorRunning=false;
  function scheduleCreator(delay=5000) {
    if (!creatorAI||closed||creatorTimer||creatorRunning) return;
    creatorTimer=setTimeout(async()=>{
      creatorTimer=null;
      creatorRunning=true;
      let next;
      try {
        if (!writer||!enabled()||!automatic()||!canRecord()) return;
        if (pacing.memoryLow()||await busy?.()||active) {next=15000;return;}
        if (closed) return;
        const id=creatorKnowledge.next();
        if (!id) return;
        const result=await withWorker(null,signal=>creatorAI.discover(signal,async(runtime,options)=>{
          const ticket=creatorKnowledge.begin(id);
          if (!ticket) return;
          const {schema,system,prompt,maxTokens}=creatorQuestion(ticket.text);
          const data=await runtime.generate({...options,schema,maxTokens,messages:[
            {role:'system',content:system},{role:'user',content:prompt}
          ]});
          options.signal.throwIfAborted();
          if (closed||!automatic()||await busy?.()||options.signal.aborted) return;
          return creatorKnowledge.finish(ticket,data,'local');
        }),true,true);
        next=result===true?5000:result?.result==='unavailable'?300000:60000;
      } catch {next=60000;}
      finally {
        creatorRunning=false;
        if (next) scheduleCreator(next);
      }
    },delay);
    creatorTimer.unref?.();
  }
  // Explicit workspace request, one asset and one pinned provider. No saved
  // consent, automatic fallback or retry on a subscription.
  async function paidCreator({asset,provider},signal) {
    if (!creatorAI||!creatorKnowledge.waiting(asset)||active||await busy?.()||closed)
      throw fail(409,'Creator analysis unavailable.');
    return withWorker(signal,async job=>{
      const ticket=creatorKnowledge.begin(asset);
      if (!ticket) throw fail(409,'Creator description unavailable.');
      const bound=AbortSignal.any([job,AbortSignal.timeout(120000)]);
      const {data}=await creatorAI.ask({...creatorQuestion(ticket.text),provider,expectedBrain:provider,signal:bound});
      bound.throwIfAborted();
      return {saved:creatorKnowledge.finish(ticket,data,provider)};
    },true,true);
  }

  function remove(id) {
    writer.exec('BEGIN');
    try {
      writer.prepare('DELETE FROM embedding WHERE asset=?').run(id);
      build.settle([{id}]);
      prompts.drop(id);
      writer.exec('COMMIT');
    } catch (error) {writer.exec('ROLLBACK');throw error;}
  }
  function forget(id) {
    creatorKnowledge.forget(id);
    snapshot=undefined;
    pauseRefresh();
    retryAt.delete(id);
    epoch++;
    if (!writer && !existsSync(file)) return;
    try {
      openStore();
      forgetCreator(id);
      open();
      remove(id);
    } catch {
      // Exclusion still takes effect via allowed(), even with a damaged index.
    }
  }
  function current(id) {
    return reader.prepare('SELECT i.id,i.signature,i.modified,i.file AS name'+eligible+' AND i.id=?').get(id);
  }
  function cached(id,original=false) {
    const row = reader.prepare('SELECT e.vector'+linked+' AND i.id=?'+(original?' AND e.preview=0':'')).get(encoder.key,id);
    return row && new Float32Array(row.vector.buffer,row.vector.byteOffset,width(encoder));
  }
  const pending = eligible+` AND NOT EXISTS (SELECT 1 FROM embedding e
    WHERE e.asset=i.id AND e.revision=i.signature AND e.model=? AND (e.vector IS NOT NULL OR e.retry>?))`;

  // Manual indexing keeps its original scope. A library batch also has
  // to pass the Gallery's current rules before it can occupy a result slot.
  function visibility(signal,visible,onError,options) {
    return async rows=>{
      const managed=rows.filter(r=>r.managed);
      let allowed;
      if (managed.length) {
        try {
          visible??=await build.membership(signal,undefined,options);
          allowed=visible(managed);
        } catch {
          signal.throwIfAborted();
          onError?.();
          visible=()=>new Set();
        }
      }
      return rows.filter(r=>!r.managed || allowed?.has(r.id));
    };
  }
  // The reader sees commits from both the index writer and Gallery. Gallery's
  // character projection and reviewed test list can also change without a commit.
  const indexVersion=()=>reader.prepare('PRAGMA data_version').get().data_version;
  function versions() {
    return [writer.prepare('PRAGMA data_version').get().data_version,
      reader.prepare('PRAGMA catalog.data_version').get().data_version,encoder.key,JSON.stringify([...excluded])].join(':');
  }
  function keepRecent(recent,rows) {
    recent.push(...rows);
    recent.sort((a,b)=>b.modified-a.modified || (a.id<b.id?-1:1));
    if (recent.length>limit) recent.length=limit;
  }
  const scopeKey=tests=>JSON.stringify([gallery.reminiqueScopeKey(),...tests]);
  async function counts(signal) {
    let scope,member;
    if (gallery?.reminiqueScopeKey) {
      try {
        member=await build.membership(signal,tests=>{scope=scopeKey(tests);});
      } catch {
        signal.throwIfAborted();
        member=()=>new Set();
        scope=undefined;
      }
    }
    const version=versions(),stamp=indexVersion(),now=Date.now();
    if (snapshot && snapshot.stamp===stamp && snapshot.version===version && scope===snapshot.scope && now<snapshot.until) return snapshot;
    snapshot=undefined;
    const visible=visibility(signal,member,()=>{scope=undefined;});
    const next=reader.prepare('SELECT e.rowid AS pos,e.asset AS id,e.managed,e.revision,i.modified'+linked+
      ' AND e.rowid>? ORDER BY e.rowid LIMIT 512');
    const recent=[];
    let indexed=0,cursor=0;
    for (;;) {
      signal.throwIfAborted();
      const rows=next.all(encoder.key,cursor);
      if (!rows.length) break;
      const batch=await visible(rows);
      indexed+=batch.length;
      keepRecent(recent,batch);
      if (rows.length<512) break;
      cursor=rows.at(-1).pos;
      await yieldTurn();
    }
    signal.throwIfAborted();
    const remaining=reader.prepare('SELECT count(*) AS n'+pending).get(encoder.key,now).n;
    const refresh=refreshCounts(reader,encoder.key);
    const until=reader.prepare('SELECT min(retry) AS deadline FROM embedding WHERE model=? AND retry>? AND vector IS NULL').get(encoder.key,now).deadline??Infinity;
    const result={recent,indexed,remaining,refresh,until,version,scope,stamp};
    if (scope!==undefined && version===versions() && stamp===indexVersion()) snapshot=result;
    return result;
  }

  async function status(signal) {
    if (!enabled()) return {enabled:false};
    const ready=await encoder.check(signal);
    signal.throwIfAborted();
    if (!enabled()) return {enabled:false};
    const {recent,indexed,remaining,refresh:totals}=await counts(signal);
    signal.throwIfAborted();
    const items=[];
    for (const row of recent) {
      const picture=current(row.id);
      if (picture?.signature===row.revision) items.push({id:row.id,name:picture.name});
    }
    const refresh={enabled:automatic(),recording:canRecord(),...totals};
    return {enabled:true,ready,indexed,remaining,items,refresh,build:build.status(),prompts:prompts.counts(encoder.key)};
  }

  async function prepare(row,signal,building,target) {
    if (building) {
      try {
        const bytes=await gallery.cachedPicturePreview?.({id:row.id,revision:row.signature},signal);
        signal.throwIfAborted();
        if (bytes) {
          const prepared=await target.prepare(bytes);
          row.preview=true;
          return prepared;
        }
      } catch { /* A missing or damaged thumbnail can still have a readable original. */ }
    }
    signal.throwIfAborted();
    const {buffer}=await gallery.readImageForEdit(row.id,{original:true});
    return target.prepare(buffer);
  }

  async function index(asset,signal,refreshRows,guard,building=false,target=encoder) {
    const model=target.key, staging=target!==encoder;
    const rows = refreshRows || (asset ? [current(asset)] : reader.prepare('SELECT i.id,i.signature'+pending+
      ' ORDER BY i.modified DESC,i.id LIMIT ?').all(model,Date.now(),analysisBatchSize));
    if (!rows[0] && asset) throw fail(404,'Picture unavailable.');
    if (!rows.length || (asset && cached(asset,true))) return {added:0,skipped:0};
    const pictures = [];
    const managed=building || rows.some(r=>r.managed);
    const visible=managed && (await build.membership(signal))(rows);
    for (const row of rows) {
      if ((building || row.managed) && !visible.has(row.id)) {
        if (!building && !staging) deferImage(row);
        continue;
      }
      if (guard) await guard();
      signal.throwIfAborted();
      if (current(row.id)?.signature!==row.signature || (refreshRows && !staging && cached(row.id))) continue;
      try {
        const prepared = await prepare(row,signal,building,target);
        if (current(row.id)?.signature===row.signature) {
          row.slot = pictures.length;
          pictures.push(prepared);
        }
      } catch {
        // One inaccessible or unsupported picture must not block the next batch.
      }
    }
    signal.throwIfAborted();
    if (guard) await guard();
    let vectors;
    try {
      vectors=pictures.length ? (await target.embed({dataDir,pictures,signal})).map(v=>normalized(v,width(target))) : [];
      if (vectors.length!==pictures.length) throw Error('Incomplete batch');
    } catch (error) {
      if (!guard) throw error;
      await guard();
      return {failed:true};
    }
    signal.throwIfAborted();
    if (guard) await guard();
    signal.throwIfAborted();
    let sameScope=true;
    const confirmed=managed && (await build.membership(signal,tests=>{
      if (snapshot) sameScope=snapshot.scope===scopeKey(tests);
    }))(rows);
    if (managed) await guard();
    signal.throwIfAborted();
    if (target.key!==model) throw Error('Encoder changed');
    let added = 0;
    const save = writer.prepare('INSERT OR REPLACE INTO embedding(asset,revision,model,vector,retry,preview,managed) VALUES(?,?,?,?,?,?,?)');
    // Only fresh, successful additions can be applied without knowing the
    // old contribution. A replacement, retry or external commit forces a recount.
    let delta=!staging && sameScope && snapshot && snapshot.stamp===indexVersion() && snapshot.version===versions() ? [] : null;
    const exists=delta && writer.prepare('SELECT 1 FROM embedding WHERE asset=?');
    writer.exec('BEGIN');
    try {
      for (const row of rows) {
        if ((building || row.managed) && !confirmed.has(row.id)) continue;
        const picture=current(row.id);
        if (picture?.signature!==row.signature) continue;
        const vector = vectors[row.slot];
        if (refreshRows && !vector) {
          if (!building && !staging && !cached(row.id)) deferImage(row);
          continue;
        }
        if (!vector && cached(row.id)) continue;
        if (delta) {
          if (!vector || exists.get(row.id)) delta=null;
          else delta.push({id:row.id,revision:row.signature,modified:picture.modified});
        }
        save.run(row.id,row.signature,model,vector ? Buffer.from(vector.buffer) : null,vector ? 0 : Date.now()+3600000,Number(!!row.preview),Number(building || !!row.managed));
        if (vector) {added++;row.saved=true;}
      }
      if (building) build.settle(rows);
      writer.exec('COMMIT');
    } catch (error) { writer.exec('ROLLBACK'); throw error; }
    if (delta) {
      snapshot.stamp=indexVersion();
      snapshot.indexed+=delta.length;
      snapshot.remaining-=delta.length;
      keepRecent(snapshot.recent,delta);
    } else snapshot=undefined;
    return {added,skipped:rows.length-added};
  }

  async function search({asset,text},signal) {
    const reference = asset && current(asset);
    if (asset && !reference) throw fail(404,'Picture unavailable.');
    let query = asset && cached(asset);
    if (!query) {
      let pictures;
      if (asset) {
        const {buffer} = await gallery.readImageForEdit(asset,{original:true});
        pictures = [await encoder.prepare(buffer)];
        if (current(asset)?.signature!==reference.signature) throw fail(409,'Picture changed.');
      }
      signal.throwIfAborted();
      query = unit((await encoder.embed({dataDir,pictures,text:text?.trim(),signal}))[0]);
    }
    const top = asset ? await nearest(query,asset,signal) : await earlierWorks(query,signal);
    if (asset && current(asset)?.signature!==reference.signature) throw fail(409,'Picture changed.');
    const items = [];
    for (const {id,revision} of top) {
      const picture = current(id);
      if (picture?.signature===revision) items.push({id,name:picture.name});
    }
    return {items,reference:reference ? {id:asset,name:reference.name} : null};
  }

  // Scan vectors sequentially. Only a candidate that can displace a verified
  // match needs the more expensive Gallery joins. A rejection never sets the
  // threshold, so even a whole page of hidden results cannot hide a valid one.
  async function nearest(query,asset,signal,groups,capacity=limit) {
    const target=groups?.get(asset)??asset, top=[];
    const model=encoder.key, visible=visibility(signal);
    const scan=reader.prepare(`SELECT rowid,asset AS id,revision,vector FROM embedding
      WHERE rowid>? AND model=? AND vector IS NOT NULL ORDER BY rowid LIMIT 1024`);
    const verify=reader.prepare('SELECT e.asset AS id,e.revision,e.managed'+linked+
      ' AND e.rowid IN (SELECT value FROM json_each(?))');
    const compare=(a,b)=>b.score-a.score || (a.id<b.id?-1:a.id>b.id?1:0);
    let cursor=0;
    for (;;) {
      signal.throwIfAborted();
      const page=scan.all(cursor,model);
      const candidates=[];
      for (const row of page) {
        if (!allowed(row.id) || (groups?.get(row.id)??row.id)===target) continue;
        const vector=new Float32Array(row.vector.buffer,row.vector.byteOffset,width(encoder));
        const score=cosine(query,vector);
        if (top.length===capacity && score<top.at(-1).score) continue;
        if (Number.isFinite(score)) candidates.push({rowid:row.rowid,id:row.id,revision:row.revision,score});
      }
      candidates.sort(compare);
      for (let i=0;i<candidates.length;i+=32) {
        if (top.length===capacity && compare(candidates[i],top.at(-1))>=0) break;
        const batch=candidates.slice(i,i+32);
        const live=await visible(verify.all(model,JSON.stringify(batch.map(x=>x.rowid))));
        const versions=new Map(live.map(x=>[x.id,x.revision]));
        for (const {id,revision,score} of batch) {
          if (versions.get(id)!==revision) continue;
          const item={id,revision,score};
          if (top.length===capacity && compare(item,top.at(-1))>=0) break;
          if (groups?.size) {
            const root=groups.get(id)??id;
            const prior=top.findIndex(x=>(groups.get(x.id)??x.id)===root);
            if (prior>=0) {
              if (compare(item,top[prior])>=0) continue;
              top.splice(prior,1);
            }
          }
          top.push(item);
          top.sort(compare);
          if (top.length>capacity) top.pop();
        }
      }
      if (page.length<1024) return top;
      cursor=page.at(-1).rowid;
      await yieldTurn();
    }
  }

  // The words a picture was made with say what it was meant to be, so they
  // come first. Looks alone fill in for pictures that kept no words. A
  // recommendation takes only what stays close to the best one.
  async function earlierWorks(query,signal,groups,recommend=false) {
    const works=await prompts.match(encoder.key,query,{capacity:limit,visible:visibility(signal),groups,offer:recommend});
    signal.throwIfAborted();
    if (recommend && works.length) return works;
    const seen=new Set(works.map(row=>groups?.get(row.id)??row.id));
    const looks=(await nearest(query,null,signal,groups)).filter((row,i,rows)=>
      !seen.has(groups?.get(row.id)??row.id) && (!recommend || row.score>=rows[0].score-sceneSimilarityGap));
    return [...works,...looks].slice(0,limit);
  }

  // Internal to the pairing reader. Never launch the encoder or start indexing
  // on a recommendation request. Recheck after async Gallery work, before use.
  async function nearby(asset,signal=new AbortController().signal,groups) {
    const start=epoch;
    try {
      signal.throwIfAborted();
      if (!writer && !existsSync(file)) return ()=>!closed && start===epoch ? {status:'start'} : undefined;
      open();
      if (!enabled()) return;
      const source=current(asset);
      if (!source) return;
      const query=cached(asset);
      const hasOther=reader.prepare('SELECT 1'+linked+' AND i.id<>? LIMIT 1').get(encoder.key,asset);
      const rows=query && hasOther ? await nearest(query,asset,signal,groups) : [];
      signal.throwIfAborted();
      return ()=>{
        if (closed || start!==epoch) return;
        try {
          if (!enabled() || current(asset)?.signature!==source.signature) return;
        } catch { return; }
        if (!hasOther) return {status:'start'};
        if (!query) return {status:'needed'};
        try {
          const valid=rows.filter(row=>current(row.id)?.signature===row.revision);
          return valid.length ? {status:'ranked',rows:valid} : {status:'start'};
        } catch { return; }
      };
    } catch {
      signal.throwIfAborted();
      // A missing or damaged optional index must not take down ordinary pairings.
    }
  }

  let retryPromptAt=0;
  // Composer sends a settled prompt. Read an existing index only, behind
  // foreground work. Back off after a failed start without retaining user text.
  const promptScene=async(text,signal,groups,current)=>plainScene(text)?
    settledPrompt(signal,current,job=>scene(text,job,groups)):undefined;
  // Everything made before from words that mean what is being written now.
  const promptWorks=(text,signal,current,options)=>settledPrompt(signal,current,async job=>{
    if (!prompts.counts(encoder.key).done) return [];
    const query=unit((await encoder.embed({dataDir,text:promptLead(text),signal:job}))[0]);
    return prompts.works(encoder.key,query,{capacity:60,visible:visibility(job,undefined,undefined,options)});
  });
  // Writing has begun, so a question is near. Start the model for it.
  function promptSoon(current) {
    void settledPrompt(undefined,current,async job=>{
      if (prompts.counts(encoder.key).done) await encoder.embed({dataDir,text:'scene',signal:job});
    });
  }
  async function settledPrompt(signal,current,run) {
    if (!reader || closed || active && !active.maintenance || !enabled() || Date.now()<retryPromptAt || wemmMemoryLow(available)) return;
    // Starting the model takes about three seconds, longer while the app itself
    // starts. Whoever asked may leave or stop waiting; the start goes on, so
    // the next question finds the model ready.
    const patience=AbortSignal.timeout(8000);
    const bound=signal?AbortSignal.any([signal,patience]):patience;
    const left=once(bound,'abort').then(()=>undefined);
    try {
      bound.throwIfAborted();
      if (await making?.()) return;
      while (active?.maintenance && !bound.aborted) {
        stepAside();
        await Promise.race([active.done,left]);
      }
      if (bound.aborted || active || closed || !current()) return;
      const limit=AbortSignal.timeout(30000);
      const work=withWorker(limit,run,true,true,true);
      work.catch(()=>{if (limit.aborted) retryPromptAt=Date.now()+60000;});
      return await Promise.race([work,left]);
    } catch {
      return;
    } finally {
      signal?.throwIfAborted();
    }
  }

  async function scene(text,signal,groups) {
    const start=epoch;
    let matches=[],vision='empty';
    if (prompts.counts(encoder.key).done || reader.prepare('SELECT 1'+linked+' LIMIT 1').get(encoder.key)) {
      try {
        const query=unit((await encoder.embed({dataDir,text:promptLead(text),signal}))[0]);
        matches=await earlierWorks(query,signal,groups,true);
        vision='searched';
      } catch {
        signal.throwIfAborted();
        vision='unavailable';
      }
    }
    signal.throwIfAborted();
    // Recheck access and image revisions before and after Composer checks.
    return ()=>{
      if (closed || start!==epoch || !enabled()) return;
      return {vision,matches:matches.filter(row=>current(row.id)?.signature===row.revision)};
    };
  }

  // Private bridge for already authorized comparisons. No filenames, search
  // results or embeddings are exposed by the HTTP API. Keep choice learning
  // on explicit full-resolution vectors or its own authorized temporary comparisons.
  function choiceSource() {
    if(closed)return;
    if(!writer&&existsSync(file))open();
    if(writer&&!enabled())return;
    const start=epoch;
    const model=encoder.key;
    const current=()=>!closed&&start===epoch&&encoder.key===model;
    function lookup(candidates) {
      const result=new Map();
      if(!reader||!current()||!candidates.length)return result;
      const versions=new Set(candidates.map(c=>c.version));
      const ids=JSON.stringify([...new Set(candidates.map(c=>c.id))]);
      const query=reader.prepare('SELECT e.asset,e.revision,e.vector'+linked+
        ' AND e.managed=0 AND e.asset IN (SELECT value FROM json_each(?))');
      for(const row of query.iterate(encoder.key,ids)){
        const version=revisionKey(row.asset,row.revision);
        if(!versions.has(version))continue;
        const v=new Float32Array(row.vector.buffer,row.vector.byteOffset,width(encoder));
        if(v.every(Number.isFinite)&&Math.abs(Math.hypot(...v)-1)<.01)result.set(version,v);
      }
      return result;
    }
    async function analyze(previews,signal) {
      if(!current()||active||!previews.length||previews.length>6)return;
      if(!await encoder.check(signal)||!current()||active)return;
      return withWorker(signal,async job=>{
        const pictures=[];
        for(const bytes of previews){
          job.throwIfAborted();
          pictures.push(await encoder.prepare(bytes));
        }
        const result=await encoder.embed({dataDir,pictures,signal:job});
        job.throwIfAborted();
        if(current()&&result.length===pictures.length)return result.map(unit);
      },true);
    }
    // Short local request fragments only. Share the background worker
    // with visual comparisons. A foreground search always has priority.
    async function compareExamples(text,examples,signal){
      if(!current()||active||wemmMemoryLow(available)||examples.length<1||examples.length>5)return;
      if(!await encoder.check(signal)||!current()||active)return;
      return withWorker(signal,async job=>{
        const saved=exampleVectors.get(examples);
        const cached=saved?.model===model?saved?.others:undefined;
        const input=cached?{text}:{phrases:[text,...examples]};
        const vectors=await encoder.embed({dataDir,...input,signal:job});
        job.throwIfAborted();
        if(!current()||vectors.length!==(cached?1:1+examples.length))return;
        const [query,...others]=vectors.map(unit);
        if(!cached&&Object.isFrozen(examples))exampleVectors.set(examples,{model,others});
        return (cached??others).map(vector=>cosine(query,vector));
      },true);
    }
    const compareRequests=(phrases,signal)=>Array.isArray(phrases)?
      compareExamples(phrases[0],phrases.slice(1),signal):undefined;
    return {model,current,lookup,analyze,compareRequests,compareExamples};
  }

  // Never create a search database or load WeMM on a timer for a new user.
  // data_version includes changes made by the Gallery while this service slept.
  let timer, cursor='', completed, sweep, nextCheck=0, isolateThrough='';
  const retryAt=new Map();
  const retryMs=15*60000;
  function deferImage({id,signature}) {
    retryAt.set(id,{signature,until:Date.now()+retryMs});
  }
  function waiting({id,signature}) {
    const entry=retryAt.get(id);
    if (entry?.signature===signature && Date.now()<entry.until) return true;
    retryAt.delete(id);
    return false;
  }
  const pacing=analysisPacing(available);
  function schedule(delay=30000) {
    if (closed || timer) return;
    pacing.resting();
    timer=setTimeout(async()=>{
      timer=null;
      let next=30000;
      try {
        const {size,delay}=pacing.next();
        if (!size) {
          if (!active) await encoder.release?.();
        } else if (await maintain(size)) next=delay;
      } catch { /* Unavailable optional services are retried on the next idle turn. */ }
      finally {schedule(next);}
    },delay);
    timer.unref?.();
  }
  function pauseRefresh() {
    if (active?.maintenance) active.controller.abort();
    cursor=''; completed=undefined; isolateThrough='';
  }
  async function idle(building) {
    if (closed || pacing.memoryLow()) return false;
    if (await busy?.()) {
      pacing.activity();
      return false;
    }
    return !closed && enabled() && (building?build.running():automatic()) && canRecord();
  }
  async function background(rows,model,building) {
    if (!await idle(building) || active || closed || model!==encoder.key) return;
    return withWorker(null,async signal=>{
      const guard=async()=>{
        signal.throwIfAborted();
        if (!await idle(building) || model!==encoder.key) throw Error('Refresh paused');
        signal.throwIfAborted();
      };
      await guard();
      if (!await encoder.check(signal)) throw Error('Encoder unavailable');
      await guard();
      // External queues and memory pressure can change during native inference.
      // A late poll must never cancel a subsequent foreground search.
      const worker=active;
      let polling=false;
      const monitor=setInterval(async()=>{
        if (polling) return;
        polling=true;
        try {await guard();}
        catch {if (active===worker) worker.controller.abort();}
        finally {polling=false;}
      },2000);
      try {return await index(null,signal,rows,guard,building);}
      finally {clearInterval(monitor);}
    },true,true);
  }
  const positions=new Map();
  // Internal only. Warm one interruptible batch at a time. Switching is
  // explicit and rechecks coverage after the last asynchronous readiness check.
  async function changeEncoder(key,activate,signal) {
    open();
    const target=registry.get(key),start=epoch;
    if (!target || target===encoder || key!==target.key) throw fail(409,'Invalid encoder selection.');
    return withWorker(signal,async job=>{
      const guard=async()=>{
        if (await busy?.() || closed || !enabled() || start!==epoch || key!==target.key ||
            (!activate && (!canRecord() || pacing.memoryLow())) ||
            ['running','paused'].includes(build.status().state)) throw fail(409,'Encoder change unavailable.');
        job.throwIfAborted();
      };
      await guard();
      checkWidth(target);
      if (!await target.check(job)) throw fail(503,'Encoder unavailable.');
      await guard();
      const missing=reader.prepare('SELECT e.rowid AS pos,e.asset AS id,e.revision AS signature,e.managed'+linked+
        ` AND e.rowid>? AND NOT EXISTS (SELECT 1 FROM embedding n WHERE n.asset=e.asset AND n.model=?
          AND n.revision=e.revision AND n.vector IS NOT NULL) ORDER BY e.rowid LIMIT 256`);
      const member=reader.prepare('SELECT 1 FROM embedding WHERE model=? AND managed=1 LIMIT 1').get(encoder.key)
        ? await build.membership(job) : null;
      await guard();
      // Walk past hidden items before limiting the batch. Resume after the last
      // batch for large libraries, but always recheck from zero on activation.
      const rows=[];
      let after=activate?0:positions.get(key)??0;
      const resume=after;
      for (;;) {
        const page=missing.all(encoder.key,after,key);
        const visible=member?.(page);
        for (const row of page) {
          after=row.pos;
          if (!row.managed || visible?.has(row.id)) rows.push(row);
          if (rows.length===analysisBatchSize) break;
        }
        if (rows.length===analysisBatchSize) break;
        if (page.length<256) {
          if (rows.length || !resume || !positions.delete(key)) break;
          after=0;
        }
      }
      if (!activate) {
        if (!rows.length) return {ready:true};
        const result=await index(null,job,rows,guard,false,target);
        if (result.added) positions.set(key,after);
        return result;
      }
      if (rows.length) throw fail(409,'Incomplete encoder index.');
      writer.prepare(`INSERT INTO settings(id,enabled,encoder) VALUES(1,1,?)
        ON CONFLICT(id) DO UPDATE SET encoder=excluded.encoder`).run(key);
      const previous=encoder;
      encoder=target;
      epoch++;
      snapshot=undefined;
      exampleVectors=new WeakMap();
      retryAt.clear();positions.clear();
      cursor='';completed=undefined;isolateThrough='';retryPromptAt=0;
      try {await previous.release?.();} catch { /* The switch is already committed. */ }
      return {model:key};
    },!activate,!activate);
  }

  async function advance(model,size) {
    if (!build.running() || !canRecord()) return;
    if (build.status().continuous) {
      if (!await idle(true) || active || closed) return;
      await withWorker(null,signal=>build.discover(model,signal,
        ()=>!closed && enabled() && canRecord() && build.running() && model===encoder.key),true,true);
      if (closed || !build.running()) return;
    }
    const rows=build.next(size);
    if (!rows.length) return;
    const result=await background(rows,model,true);
    if (!result || closed) return;
    build.finish(rows,result.failed);
    return build.running();
  }
  // Read the words pictures were made with, once each, while nothing else runs.
  async function readPrompts(size) {
    const calm=async()=>!closed && !pacing.memoryLow() && enabled() && canRecord() && !await busy?.();
    if (active || !await calm() || active) return;
    while (prompts.follow()) await yieldTurn();
    // Four texts take about as long as one picture, which the pace is set for.
    const model=encoder.key,rows=prompts.next(model,size*4);
    if (!rows.length) return;
    return withWorker(null,async signal=>{
      if (!await encoder.check(signal)) return;
      const worker=active;
      for (let i=0;i<rows.length;i++) {
        const {digest,text}=rows[i];
        try {
          const [vector]=await encoder.embed({dataDir,text,signal});
          signal.throwIfAborted();
          if (closed || model!==encoder.key) return;
          prompts.save(model,digest,unit(vector));
        } catch (error) {
          prompts.again(model,rows.slice(signal.aborted?i:i+1));
          throw error;
        }
        if (worker.aside || !await calm()) {
          prompts.again(model,rows.slice(i+1));
          return;
        }
      }
      return true;
    },true,true,true);
  }
  async function maintain(size=analysisBatchSize) {
    if (closed || active || !writer && !existsSync(file)) return;
    open();
    if (!enabled()) return;
    const model=encoder.key, auto=automatic() && canRecord();
    if (!cursor) {
      sweep=model+':'+auto+':'+reader.prepare('PRAGMA catalog.data_version').get().data_version;
      if (sweep===completed && Date.now()<nextCheck) return await readPrompts(size) || advance(model,size);
    }
    const limit=auto ? (isolateThrough?1:size) : 0;
    const {rows,next}=maintenancePage(reader,writer,model,cursor,limit,waiting);
    if (rows.length) {
      const result=await background(rows,model,false);
      if (!result || closed) return;
      // Retry only the affected batch one file at a time. Never let a bad
      // first picture prevent the rest of the catalog from being refreshed.
      if (result.failed) {
        if (rows.length>1) {
          isolateThrough=rows.at(-1).id;
          return;
        }
        deferImage(rows[0]);
      }
    }
    if (!next || next>=isolateThrough) isolateThrough='';
    cursor=next;
    if (!cursor) {
      completed=sweep;
      // Periodic fallback for skipped files, missing notifications and transient I/O.
      const now=Date.now();
      nextCheck=now+retryMs;
      for (const [id,entry] of retryAt) {
        nextCheck=Math.min(nextCheck,entry.until);
        if (entry.until<=now) retryAt.delete(id);
      }
    }
    if (rows.length) return !!next || build.running();
    return await readPrompts(size) || await advance(model,size) || !!next;
  }
  if (existsSync(file)) schedule(10000);

  // Someone is waiting. One text is soon read, and stopping there keeps the
  // model loaded for the question. A batch of pictures is broken off.
  function stepAside() {
    if (active.brief) active.aside=true;
    else active.controller.abort();
  }
  async function withWorker(signal,run,background=false,maintenance=false,brief=false) {
    if(active)throw fail(409,'Asset search busy.');
    const controller=new AbortController();
    let finish;
    active={controller,background,maintenance,brief,done:new Promise(resolve=>{finish=resolve;})};
    try {
      const job=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
      job.throwIfAborted();
      return await run(job);
    } finally {active=null;finish();}
  }

  async function request(body,signal,forScene=false,original,groups) {
    validate(body);
    if (body.action==='creator-analyze') return paidCreator(body,signal);
    try {
      if (body.action==='progress') {
        signal?.throwIfAborted();
        open();
        return enabled()?{build:build.status(),recording:canRecord()}:{enabled:false};
      }
      // Closing the worker and removing its temporary inputs may finish just
      // after a browser abort. A follow-up status read must see the final count.
      if(active?.maintenance || (active?.background && body.action!=='configure' && body.action!=='status' && body.action!=='refresh'))
        stepAside();
      if(active&&(active.background&&body.action!=='configure'||body.action==='status'))await active.done;
      signal?.throwIfAborted();
      open();
      schedule();
      if (['pause','resume','cancel'].includes(body.action)) {
        if (active || !enabled() || (body.action==='resume' && !canRecord())) throw fail(409,'Build unavailable.');
        const result=build.change(body);
        if (result.state==='running') {clearTimeout(timer);timer=null;schedule(1500);}
        return result;
      }
      if (body.action==='refresh') {
        if (!enabled()) throw fail(409,'Asset search disabled.');
        if (body.enabled) scheduleCreator();
        writer.prepare('INSERT INTO settings(id,enabled,refresh) VALUES(1,1,?) ON CONFLICT(id) DO UPDATE SET refresh=excluded.refresh').run(Number(body.enabled));
        pauseRefresh();
        clearTimeout(timer);timer=null;schedule(10000);
        return {enabled:body.enabled};
      }
      if (body.action==='configure') {
        writer.prepare('INSERT INTO settings(id,enabled) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled').run(Number(body.enabled));
        pauseRefresh();
        epoch++;
        creatorKnowledge.refresh();
        snapshot=undefined;
        if (!body.enabled) {
          active?.controller.abort();
          await encoder.release?.();
        }
        return {enabled:body.enabled};
      }
      if (active) throw fail(409,'Asset search busy.');
      if (body.action!=='status' && !enabled()) throw fail(409,'Asset search disabled.');
      return await withWorker(signal,async job=>{
        if (body.action==='status') return await status(job);
        if (body.action==='build') {
          const model=encoder.key, start=epoch;
          if (!canRecord() || !await encoder.check(job)) throw fail(409,'Build unavailable.');
          job.throwIfAborted();
          const result=await build.start(body.amount,model,job,()=>enabled() && canRecord() && start===epoch && model===encoder.key);
          clearTimeout(timer);timer=null;schedule(1500);
          return result;
        }
        if (body.action==='index') return await index(body.asset,job);
        // Compare an approved output directly. Never index it or search the
        // rest of the library. Share the same worker lock and opt-out signal.
        if (original) {
          const pictures=[await encoder.prepare(original)];
          job.throwIfAborted();
          const [query,picture]=await encoder.embed({dataDir,pictures,text:body.text,signal:job});
          job.throwIfAborted();
          return Math.round(1000*cosine(unit(query),unit(picture)))/1000;
        }
        if (forScene) return await scene(body.text.trim(),job,groups);
        return await search(body,job);
      });
    } catch (error) {
      if (signal?.aborted) signal.throwIfAborted();
      if (error.statusCode===409 || error.statusCode===404) throw fail(error.statusCode,'Asset search unavailable.');
      throw fail(503,'Could not run local asset search.');
    }
  }

  return {
    forget,
    creatorKnowledge,
    nearby,
    choiceSource,
    maintain,
    prepareEncoder:(key,signal)=>changeEncoder(key,false,signal),
    activateEncoder:(key,signal)=>changeEncoder(key,true,signal),
    activity() {
      pacing.activity();
      // Saving what is being written must not put out the model it is about to need.
      if (active?.maintenance) stepAside();
      encoder.activity?.();
    },
    promptScene,
    promptWorks,
    promptSoon,
    // A permission probe alone must never create an index or start WeMM.
    promptScope() {
      if (closed || (active && !active.maintenance)) return null;
      if (active?.maintenance) stepAside();
      if (!writer && !existsSync(file)) return epoch;
      open();
      return enabled() ? epoch : null;
    },
    request:(body,signal)=>request(body,signal),
    compare:(buffer,text,signal)=>request({action:'search',text},signal,false,buffer),
    scene:(text,signal,groups)=>request({action:'search',text},signal,true,undefined,groups),
    close() {
      closed=true;
      clearTimeout(creatorTimer);
      creatorKnowledge.close();
      clearTimeout(timer);
      active?.controller.abort();
      reader?.close(); writer?.close();
      return Promise.allSettled([...registry.values()].map(item=>item.release?.()));
    },
  };
}
