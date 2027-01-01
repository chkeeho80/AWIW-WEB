import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { revisionKey, verifiedTests } from './reminique-evidence.mjs';
import { creationGraph, mediaKind } from './reminique-creation.mjs';
import { isWorkspaceRequest } from './workspace-request.mjs';
import { createMind } from './reminique-mind.mjs';
import { createDreams, nameless } from './reminique-dreams.mjs';
import { createMeaning } from './reminique-meaning.mjs';
import { createWorkReader } from './reminique-works.mjs';
import { createContinuity } from './reminique-continuity.mjs';
import { createWorkSearch } from './reminique-search.mjs';
import { habitsIn } from './reminique-habits.mjs';
import { earlierCard, earlierSettings, earlierWorks } from './reminique-earlier-works.mjs';
import { describe, findAsked, madeThen } from './reminique-ask.mjs';
import { digestOf, promptLead } from './reminique-prompt-index.mjs';
import { createSpeaker } from './reminique-speak.mjs';
import { dayOf } from './reminique-friend.mjs';
import { isIntimate } from './reminique-known.mjs';
import { createSharing } from './reminique-sharing.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const assetId = value => typeof value==='string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);

// What the app remembers of what was made: which assets belong to which works (a reverse index that can be built again), the star that
// lives on it, and the search by meaning. Text, prompts, paths and media stay with their owners.
export function createReminique({ dataDir, gallery, films, creations, libraryOrigin, jobAssets, memoryHistory, aiBrain, dreamHost, pairHost }) {
  const db = new DatabaseSync(join(dataDir, 'reminique.sqlite'), { timeout: 1000 });
  db.exec(`
    CREATE TABLE IF NOT EXISTS excluded(asset TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS links(
      asset TEXT NOT NULL, kind TEXT NOT NULL, owner TEXT NOT NULL, anchor TEXT NOT NULL,
      revision TEXT NOT NULL, at TEXT NOT NULL,
      PRIMARY KEY(asset,kind,owner,anchor)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS links_by_image ON links(asset,at DESC);
  `);
  // What was reckoned here before 2027: by the talk window of then, and by the counting of choices that the star took over.
  // What the person had it write down (companion_memories) stays where there is any.
  const gone=/\b(?:companion_forecast\w*|dream_visits|dream_cards|dream_reflections|reflection_skip|personality_\w+|proposal_\w+|hidden_connections|star_reactions|synavique_reference|memory_(?!control\b|events\b|omitted\b|by_|film_source\b|source\b|canvas_results\b)\w+)\b/;
  const left=db.prepare("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND type IN ('trigger','index','table')").all().filter(({name,sql,type})=>gone.test(type==='trigger'?sql:name));
  for (const kind of ['trigger','index','table']) for (const {type,name} of left) if (type===kind) db.exec(`DROP ${kind} IF EXISTS "${name}"`);
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='companion_memories'").get() && !db.prepare('SELECT 1 FROM companion_memories LIMIT 1').get()) db.exec('DROP TABLE companion_memories');
  const works=createWorkReader({films,creations,memoryHistory,resolveAssets:ids=>gallery.reminiqueAssets(ids)});
  const excluded = new Set(db.prepare('SELECT asset FROM excluded').all().map(row => row.asset));
  const search = createWorkSearch({dataDir,gallery,excluded,busy:dreamHost?.busy,making:dreamHost?.making,recording:memoryHistory?.recording});
  const continuity=memoryHistory && createContinuity({db,memoryHistory});
  const mind=createMind(aiBrain);
  const dreams=continuity && createDreams({db,works,continuity,gallery,mind,host:dreamHost,likes:()=>speak.likes()});
  const meaning=dreams && createMeaning({db,mind,continuity,impressions:dreams.impressions});
  dreamHost?.onYield?.(()=>{dreams?.impressions.stop();search.activity();});
  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try { work(); db.exec('COMMIT'); }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  // --- which assets belong to which works -----------------------------------------------------
  const insert = db.prepare('INSERT OR IGNORE INTO links VALUES(?,?,?,?,?,?)');
  let fingerprint,linking,linkedAt=0,linkedVersion;
  /** Read again from the works themselves when one was saved since, and now and then for what was made elsewhere. */
  async function link() {
    const version=memoryHistory?.workVersion();
    if (version===linkedVersion && Date.now()-linkedAt<60_000) return;
    await (linking??=readLinks().then(()=>{linkedVersion=version;linkedAt=Date.now();}).finally(()=>{linking=undefined;}));
  }
  async function readLinks() {
    const collector=creationGraph({videoInputs:libraryOrigin && 'all'}),tests=await verifiedTests(dataDir);
    const [canvas,providers]=await Promise.all([films(),creations?.(collector)]),pending=[],cards=canvas.reminiqueReferences(pending,collector.film);
    gallery.reminiqueReceipts(collector.receipt,{tests,earlier:collector.earlier});
    const reads=await Promise.allSettled([collector.resolveOrigins(libraryOrigin),collector.resolveJobs(jobAssets,undefined,pending,cards)]);
    // A list that could not be read whole does not take away what is known.
    if ([...reads,...(providers||[])].some(row=>row?.status==='rejected') && fingerprint) return;
    const graph=collector.finish({resolve:ids=>gallery.reminiqueAssets(ids,tests),excluded,other:cards,includeSingleFilms:true});
    const rows=[...cards.filter(item=>graph.assets.has(item.asset)),...graph.links].filter(row=>!excluded.has(row.asset)).map(row=>[row.asset,row.kind,row.owner,row.anchor,row.revision||'',row.at]);
    // Async work providers can finish in a different order on every read.
    const next=hash(JSON.stringify(rows.map(row=>JSON.stringify(row)).sort()));
    if (next===fingerprint) return;
    // The whole at once, so that nothing that was deleted or taken out survives a read that broke off.
    transaction(()=>{db.exec('DELETE FROM links');for (const row of rows) insert.run(...row);});
    fingerprint=next;
  }
  function image(id, imagesOnly = true) {
    const asset = gallery.getDeletionAsset(id);
    const media = mediaKind(asset.name);
    if ((imagesOnly && media !== 'image') || asset.availability !== 'available') throw fail(404, 'Asset unavailable.');
    return { name: asset.name, media, revision: hash(asset.signature) };
  }
  /** Kept from the star and from everything it says, or let in again. */
  function exclude(id, value) {
    memoryHistory?.status();
    if (typeof value !== 'boolean') throw fail(400, 'Choose whether to keep this from Remi.');
    const apply=()=>transaction(() => {
      if (value) {
        dreams?.impressions.remove(id);
        db.prepare('INSERT OR IGNORE INTO excluded VALUES(?)').run(id);
        db.prepare('DELETE FROM links WHERE asset=?').run(id);
        memoryHistory?.exclude(db,id);
      } else db.prepare('DELETE FROM excluded WHERE asset=?').run(id);
    });
    if(value&&memoryHistory?.withPending)memoryHistory.withPending(db,apply);
    else apply();
    if (value) excluded.add(id); else excluded.delete(id);
    if (value) search.forget(id);
    linkedVersion=undefined;
  }
  /** The way of one picture: what it was made from, and the works it was used in. */
  async function path(id,signal) {
    image(id);
    const [found]=await Promise.all([gallery.reminiquePicture(id,excluded,signal,()=>verifiedTests(dataDir)),link()]),names=await works.catalog();
    signal?.throwIfAborted();
    const ids=new Map();await works.catalog((key,_,{id})=>ids.set(key,id));
    const used=db.prepare("SELECT owner,anchor FROM links WHERE asset=? AND kind='work' ORDER BY at DESC").all(id).flatMap(({owner,anchor})=>{
      const work=names.get(owner);
      return work?.title?[{kind:work.kind,id:ids.get(owner),title:work.title,roles:anchor.split(',')}]:[];
    });
    return {...found,used};
  }

  // --- when it may bring something up -----------------------------------------------------------
  // Permission to do so unasked. It is read again after every wait, so nothing outlives a switch that was turned off meanwhile.
  function unaskedScope() {
    const scope=()=>{
      if (!continuity?.enabled()) return null;
      const {pace,paceRevision}=continuity.pace();
      return pace==='manual'?null:JSON.stringify(['unasked',search.epoch(),continuity.snapshot().revision,paceRevision]);
    };
    return scope() ? scope : undefined;
  }
  // A question is its own permission: being asked to be quiet does not hold it back, only the switches for remembering do.
  const askedScope=()=>continuity?.enabled() ? JSON.stringify(['asked',search.epoch(),continuity.snapshot().revision]) : null;
  const canvasOf=value=>typeof value==='string' && /^[A-Za-z0-9_-]{1,200}$/.test(value) ? value : '';

  // Works made before that are like what is being written, and the settings of one.
  // A card on a canvas (`canvas`) is offered what other canvases made as well.
  async function earlier(body,signal) {
    const asking=body?.asset!==undefined,soon=body?.soon===true;
    const canvas=canvasOf(body?.canvas);
    if (!body || typeof body!=='object' || Object.keys(body).length!==(canvas?2:1) ||
        (asking && (typeof body.asset!=='string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(body.asset))))
      throw fail(400,'Describe your picture or choose one.');
    const scope=unaskedScope();
    if (!scope) return {status:'paused'};
    if (soon) {
      const initial=scope();
      if (initial) search.soon(()=>initial===scope());
      return {status:'ready',items:[]};
    }
    const tests=await verifiedTests(dataDir);
    signal?.throwIfAborted();
    const readUsed=()=>gallery.reminiqueUsedSettings(excluded,tests,{canvas});
    if (!asking) return earlierWorks({text:body.text,signal,scope,search,readUsed,canvas});
    image(body.asset);
    const {signature}=gallery.getDeletionAsset(body.asset);
    return earlierSettings({picture:{id:body.asset,revision:signature},signal,scope,readUsed,pairHost});
  }
  async function ask(body,signal) {
    const canvas=canvasOf(body?.canvas);
    if (!body || typeof body!=='object' || typeof body.question!=='string' || !body.question.trim() || body.question.length>2000 ||
        typeof body.words!=='string' || Object.keys(body).length!==(canvas?3:2)) throw fail(400,'Ask in words.');
    const tests=await verifiedTests(dataDir);
    signal?.throwIfAborted();
    const readUsed=()=>gallery.reminiqueUsedSettings(excluded,tests,{canvas});
    return findAsked({question:body.question,words:body.words,canvas,signal,scope:askedScope,search,readUsed,
      made:span=>madeThen(gallery.reminiquePicturesMade({...span,excluded,canvas}),readUsed())});
  }
  // What the AI is told of the pictures that were found. Only those that may still be used.
  async function askedPictures({found=[],near=[],canvas=''}) {
    return askedScope() ? told({found,near,canvas}) : [];
  }
  async function told({found=[],near=[],canvas=''}) {
    if (!found.length && !near.length) return [];
    const read=gallery.reminiqueUsedSettings(excluded,await verifiedTests(dataDir),{canvas});
    return [...found,...near].flatMap(id=>{
      let used;
      try {used=read({id,revision:gallery.getDeletionAsset(id).signature});} catch { /* Deleted meanwhile. */ }
      return used ? [describe({id,like:near.includes(id),used})] : [];
    });
  }
  /** What they always do with work like this, as against what it has now (reminique-habits.mjs). */
  async function habits({words,values,making,canvas=''},signal) {
    if (!['image','video'].includes(making)) return [];
    const found=await search.works(words,signal,undefined,{canvas,media:making});
    if (!found?.length) return [];
    const read=gallery.reminiqueUsedSettings(excluded,await verifiedTests(dataDir),{canvas}),rows=[];
    for (const {pictures} of found) {
      for (const {id,revision,width,height,modified,seconds} of pictures) {
        const used=making==='image' && rows.length<400 ? read({id,revision},false) : undefined;
        rows.push({id,at:Date.parse(modified),width,height,...(seconds?{seconds}:{}),...(used?{model:used.base.name,loras:used.loras.map(row=>row.name)}:{})});
      }
      await yieldTurn();
      signal?.throwIfAborted();
    }
    // A model or a LoRA is taken from the newest picture that has it, as an earlier picture's settings are.
    return habitsIn(rows,values).flatMap(habit=>{
      if (!['model','lora'].includes(habit.what)) return [habit];
      const {id}=habit.pictures[0],used=read({id,revision:gallery.getDeletionAsset(id).signature}),item=used && earlierCard({id,used});
      return item?.ready?[{...habit,item}]:[];
    });
  }
  /** There is something of it to look at: a picture, or a film by its first moment. */
  const shown=id=>['image','video'].includes(image(id,false).media);
  // The newest works, with what the star may say of each and its newest picture here.
  async function lastWorks(count,signal) {
    await link();
    const named=new Map(),rows=[...(await works.catalog((key,_,{id})=>named.set(key,id))).values()].filter(row=>row.title && !nameless.test(row.title) && row.at).sort((a,b)=>b.at-a.at).slice(0,count);
    signal?.throwIfAborted();
    const tests=await verifiedTests(dataDir),linked=db.prepare("SELECT DISTINCT asset FROM links WHERE kind='work' AND owner=? ORDER BY at DESC LIMIT 12");
    return rows.map(row=>({...row,work:{kind:row.kind,id:named.get(row.key)},picture:linked.all(row.key).map(({asset})=>asset).find(asset=>{
      if (excluded.has(asset)) return false;
      try {return shown(asset) && !tests.has(revisionKey(asset,gallery.getDeletionAsset(asset).signature));} catch {return false;} // Deleted meanwhile.
    })}));
  }
  async function lastWork(signal) {
    const [latest]=await lastWorks(1,signal);
    if (!latest) return;
    const {kind,title,cards,done,clips,picture:id,work}=latest;
    return {work,...(id?{picture:id}:{}),told:{kind,title,...(cards?{cards,done}:{}),...(clips?{clips}:{}),...(kind==='image'?{hasResult:!!id}:{})}};
  }
  // The words the person made pictures with, each once with its newest picture. Checked outputs of tests are nobody's taste.
  async function readWords(signal) {
    const tests=await verifiedTests(dataDir),found=new Map();
    for (const page of gallery.reminiqueWordsWritten({excluded})) {
      for (const {id,signature,modified,words:raw} of page) {
        const words=promptLead(raw),key=digestOf(words),at=Date.parse(modified);
        if (key && !tests.has(revisionKey(id,signature)) && !(found.get(key)?.at>=at)) found.set(key,{id,at,words});
      }
      await yieldTurn();
      signal?.throwIfAborted();
    }
    return [...found.values()];
  }
  // What it thought of their works and what it dreamt, as it is kept.
  async function journal() {
    const owners=new Map((await lastWorks(500)).map(({key,picture})=>['w:'+key,picture]));
    return {thoughts:db.prepare('SELECT asset,stamp,language,content FROM impressions ORDER BY stamp DESC').all().map(({asset,stamp,language,content})=>({asset,at:stamp,language,text:JSON.parse(content).view||''})).filter(({text})=>text),
      dreams:db.prepare('SELECT id,stamp,language,refs,thought,idea FROM dream_journal ORDER BY stamp').all().map(({id,stamp,language,refs,thought,idea})=>({id,at:stamp,language,text:thought+' '+idea,
        pictures:JSON.parse(refs).map(({key})=>key.startsWith('s:')?key.slice(2):owners.get(key)).filter(Boolean)}))};
  }
  // What it could bring up by itself, the newest of each kind first, each with pictures that may be shown.
  async function musings(signal) {
    const state=continuity.snapshot();
    if (!state.active) return [];
    const list=dreams.impressions.list(state),{reasons,questions}=dreams.impressions.profile(list),{thoughts,dreams:nights}=await journal(),tests=await verifiedTests(dataDir);
    signal?.throwIfAborted();
    const may=id=>{try {return shown(id) && !excluded.has(id) && !tests.has(revisionKey(id,gallery.getDeletionAsset(id).signature));} catch {return false;}};
    const why=new Map(reasons.map(row=>[row.id,row.reason])),known=new Set(list.map(row=>row.id));
    return [
      ...nights.slice(-3).reverse().map(({at,text,pictures})=>({kind:'dream',at,text,pictures})),
      ...questions.filter(row=>row.question).slice(0,2).map(row=>({kind:'wonder',at:row.start.when,text:[row.question,row.thought].filter(Boolean).join(' '),pictures:[row.later,row.exception,row.start].filter(Boolean).map(({id})=>id)})),
      ...meaning.list(state).slice(0,2).map(({at,title,reason,pictures})=>({kind:'alike',at,text:title+': '+reason,pictures})),
      ...thoughts.filter(({asset})=>known.has(asset)).slice(0,3).map(({asset,at,text})=>({kind:'thought',at,text:[text,why.get(asset)].filter(Boolean).join(' '),pictures:[asset]})),
    ].map(row=>({...row,pictures:row.pictures.filter(may)})).filter(({pictures})=>pictures.length);
  }
  // While nobody is here: one thing at a time, and the next one when it is quiet again. It thinks of what it has seen first once there is a handful of it.
  async function quietTime(language,signal) {
    const {impressions}=dreams,state=continuity.snapshot(),much=state.active && impressions.due(state)>=10;
    const steps=[...(much?[()=>impressions.reflect(language)]:[]),()=>dreams.dream(language),()=>impressions.look(language,signal),()=>impressions.reflect(language),
      ()=>impressions.wonder(language),()=>meaning.search(language)];
    for (const step of steps) {
      const {result}=await step();
      if (!['rest','empty','same','unavailable'].includes(result) || signal?.aborted) return {result};
    }
    return {result:'empty'};
  }
  /** Since when they have known each other. */
  const met=()=>Math.min(statSync(join(dataDir,'reminique.sqlite')).birthtimeMs,db.prepare('SELECT min(stamp) at FROM dream_journal').get().at??Infinity,db.prepare('SELECT min(stamp) at FROM impressions').get().at??Infinity);
  const speak=continuity && createSpeaker({journal,met,musings,pictures:askedPictures,
    works:async count=>(await lastWorks(count)).flatMap(({title,at,kind,cards,done,clips,picture,work})=>{
      const name=title.replace(/^\s*\[[^\]]*\]\s*/,'').replace(/[[\]]/g,'');
      return name && !isIntimate(name)?[{day:dayOf(at),at,kind,title:name,...(cards?{cards,done}:{}),...(clips?{clips}:{}),picture,work}]:[];
    }),
    db,aiBrain,think:mind.think,runtime:dreamHost?.runtime,making:dreamHost?.making,unasked:unaskedScope,asked:askedScope,lastWork,readWords,
    showable:async()=>{const tests=await verifiedTests(dataDir);return id=>{try {return shown(id) && !excluded.has(id) && !tests.has(revisionKey(id,gallery.getDeletionAsset(id).signature));} catch {return false;}};},
    near:async({canvas='',...query})=>{
      const tests=await verifiedTests(dataDir);
      return earlierWorks({...query,search,canvas,readUsed:()=>gallery.reminiqueUsedSettings(excluded,tests,{canvas})});
    },
    habits,
    told:(ids,canvas)=>told({found:ids,canvas}),
    preview:(id,signal)=>{image(id);return gallery.cachedPicturePreview({id,revision:gallery.getDeletionAsset(id).signature},signal);}});
  const sharing=continuity && createSharing({db,continuity,told:()=>speak.told(),habits:async media=>{
    const rows=gallery.reminiqueRecent({media,excluded});
    if (media==='image') {
      const read=gallery.reminiqueUsedSettings(excluded,await verifiedTests(dataDir),{});
      for (const [at,row] of rows.slice(0,400).entries()) {row.model=read({id:row.id,revision:row.revision},false)?.base.name;if (at%40===39) await yieldTurn();}
    }
    return habitsIn(rows);
  }});
  const exact=(body,...keys)=>body && typeof body==='object' && Object.keys(body).length===keys.length && keys.every(key=>Object.hasOwn(body,key));
  // `own`: only for the app's own window.
  const routes={
    ask:{own:true,POST:({body,signal})=>ask(body,signal)},
    speak:speak && {own:true,POST:({body,signal})=>speak(body,signal)},
    'earlier-works':{own:true,POST:({body,signal})=>earlier(body,signal)},
    // The library's search by meaning. It is the same for everybody, with or without the star.
    find:{own:true,async POST({body,signal}) {
      if (!exact(body,'text') || typeof body.text!=='string' || !body.text.trim() || body.text.length>400) throw fail(400,'Describe what you look for.');
      const found=await search.find(body.text.trim(),signal);
      return found?{status:'ready',items:found.map(({id})=>id)}:{status:'busy',items:[]};
    }},
    path:{own:true,POST({body,signal}) {if (!exact(body,'asset') || !assetId(body.asset)) throw fail(400,'Choose one picture.');return path(body.asset,signal);}},
    'quiet-time':dreams && {own:true,POST({body,signal}) {if (!exact(body,'language') || !['ko','en'].includes(body.language)) throw fail(400,'Choose a language.');return quietTime(body.language,signal);}},
    continuity:continuity && {POST({method,body}) {
      const dreaming=()=>({dreaming:dreams.impressions.automatic()});
      if (isWorkspaceRequest() && body?.action==='dreaming' && typeof body.on==='boolean' && exact(body,'action','on')) {dreams.impressions.turn(body.on);return dreaming();}
      const data=continuity.handle({method,body});
      if (body.action==='clear') {dreams.forget();dreams.impressions.forget();speak.forget();}
      if (body.action==='toggle' && !data.enabled) {dreams.impressions.stop();mind.stop();}
      return {...data,...dreaming()};
    }},
    history:memoryHistory && {GET:()=>memoryHistory.status(true),PUT({body}) {
      if (body?.action==='acknowledgeGap') {
        if (!isWorkspaceRequest()) throw fail(403,'Open Reminique in the app.');
        if (Object.keys(body).length!==3) throw fail(400,'Invalid recovery request.');
        return memoryHistory.acknowledgeGap(body);
      }
      return memoryHistory.setRecording(body?.recording);
    }},
    sharing:sharing && {GET:()=>sharing.read(),PUT:({body})=>sharing.save(body)},
    external:sharing && {GET:({query})=>{if (query.size) throw fail(400,'Unexpected parameters.');return sharing.context();}},
  };
  return {
    close() {const released=search.close();dreams?.close();db.close();return released;},
    workMemory:continuity && {works,continuity},
    async handle({ method, path:address, query, body, signal }) {
      const picked=/^\/api\/reminique\/images\/([A-Za-z0-9][A-Za-z0-9_-]{0,199})$/.exec(address)?.[1];
      if (picked) {
        if (!['GET','PUT'].includes(method)) throw fail(405,'Unsupported method.');
        image(picked,false);
        if (method==='PUT') exclude(picked,body?.excluded);
        return {data:{excluded:excluded.has(picked)}};
      }
      const name=/^\/api\/reminique\/([a-z-]+)$/.exec(address)?.[1],route=name && Object.hasOwn(routes,name) && routes[name];
      if (!route) return null;
      if (!['GET','POST','PUT'].includes(method) || !route[method]) throw fail(405,'Unsupported method.');
      if (route.own && !isWorkspaceRequest()) throw fail(403,'Open Reminique in the app.');
      if (name!=='external' && query?.size) throw fail(400,'Unexpected parameters.');
      return {data:await route[method]({method,query,body,signal})};
    },
  };
}
