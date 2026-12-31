import { keyOf, receiptKey } from './reminique-keys.mjs';
import { creationPolicy } from './reminique-creation-policy.mjs';
import { createChoiceAdvisor } from './reminique-choice-advisor.mjs';
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { videoEditDirections, videoEvidence, videoExperience } from './reminique-video-experience.mjs';
import { memorySpace } from './reminique-space.mjs';
import { createPatternReader, patternControls } from './reminique-patterns.mjs';
import { evidenceSources, revisionKey, verifiedTests } from './reminique-evidence.mjs';
import { creativeBrief, referenceControls, externalReferences, knownDomain, externalContext } from './reminique-context.mjs';
import { creationGraph, mediaKind } from './reminique-creation.mjs';
import { applyReasons } from './reminique-reasons.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';
import { createDreams, nameless } from './reminique-dreams.mjs';
import { createMeaning } from './reminique-meaning.mjs';
import { createWorkReader } from './reminique-works.mjs';
import { createContinuity } from './reminique-continuity.mjs';
import { createEditMemory } from './reminique-edit-memory.mjs';
import { pictureReferences } from './reminique-references.mjs';
import { pictureSignals } from './reminique-lora-pairs.mjs';
import { readVisual } from './reminique-visual.mjs';
import { createAssetKnowledge } from './reminique-assets.mjs';
import { exampleChoice, pairChoice, preparePairDraft } from './reminique-pair-draft.mjs';
import { intentPairs } from './reminique-scene-pairs.mjs';
import { earlierSettings, earlierWorks } from './reminique-earlier-works.mjs';
import { describe, findAsked, madeThen } from './reminique-ask.mjs';
import { digestOf, promptLead } from './reminique-prompt-index.mjs';
import { createSpeaker } from './reminique-speak.mjs';
import { dayOf } from './reminique-friend.mjs';
import { isIntimate } from './reminique-known.mjs';
import { createPictureEvaluations } from './reminique-picture-evaluation.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const imageRoute = /^\/api\/reminique\/(images|assets)(?:\/([A-Za-z0-9][A-Za-z0-9_-]{0,199}))?$/;
const pageSize = 40;
const identity = link => JSON.stringify([link.asset, link.kind, link.owner, link.anchor]);

// Rebuildable reverse index. Text, prompts, paths and media stay with their
// owners. Only the selected image's live sources can supply display text.
export function createReminique({ dataDir, gallery, conversations, films, creations, libraryOrigin, jobAssets, jobEvidence, memoryHistory, videoWorks, aiBrain, dreamHost, pairHost }) {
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
  // What the talk window of before 2027 reckoned for itself. What the person had it write down (companion_memories) stays.
  const gone=/\b(?:companion_forecast\w*|dream_visits|dream_cards|dream_reflections|reflection_skip|personality_\w+|proposal_\w+|hidden_connections|star_reactions)\b/;
  const left=db.prepare("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND type IN ('trigger','table')").all().filter(({name,sql,type})=>gone.test(type==='table'?name:sql));
  for (const kind of ['trigger','table']) for (const {type,name} of left) if (type===kind) db.exec(`DROP ${kind} IF EXISTS "${name}"`);
  const controls = patternControls(db);
  const reference = referenceControls(db);
  const works=createWorkReader({films,creations,memoryHistory,resolveAssets:ids=>gallery.reminiqueAssets(ids)});
  const excluded = new Set(db.prepare('SELECT asset FROM excluded').all().map(row => row.asset));
  const assets = createAssetKnowledge({dataDir,gallery,excluded,busy:dreamHost?.busy,making:dreamHost?.making,
    creatorAI:pairHost?.creatorPage && {
      discover:(signal,run)=>dreams?.discover(signal,run),
      ask:options=>aiBrain.ask(options)
    },
    creatorCatalog:pairHost?.creatorPage && {page:pairHost.creatorPage,subscribe:pairHost.library.subscribe},
    creatorSource:pairHost?.creatorSource && (id=>{
      const model=pairHost.library.getModel(id);
      // Only a removed library record is null. An offline file or an
      // unverified provider match must keep its last analysis on disk.
      return model===null?null:pairHost.creatorSource(model);
    }),
    recording:memoryHistory?.recording});
  const editMemory=createEditMemory(db);
  const continuity=memoryHistory && createContinuity({db,reference,controls,memoryHistory,conversations});
  const dreams=continuity && createDreams({db,works,continuity,gallery,host:dreamHost,likes:()=>speak.likes()});
  const meaning=dreams && createMeaning({db,discover:dreams.discover,continuity,impressions:dreams.impressions});
  const sharing = memoryHistory && externalReferences(db,reference,memoryHistory);
  const advisor=createChoiceAdvisor(aiBrain,memoryHistory?.allowChoiceReview);
  const reviews=creationPolicy(db,advisor,conversations);
  const combinationScope=()=>memoryHistory?.modelExperience?.combinationScope?.();
  const evaluations=createPictureEvaluations({db,dataDir,scope:combinationScope,gallery,jobAssets,
    comfy:pairHost?.comfy,assets,host:dreamHost,excluded});
  const signals={db,conversations,creations,dataDir,excluded,editMemory,libraryOrigin,imageGroups:gallery?.reminiqueImageGroups,signalIds:gallery?.reminiqueSignalIds,
    imageChoiceScope:memoryHistory?.modelExperience?.imageChoiceScope,
    lessons:evaluations.lessons};
  dreamHost?.onYield?.(()=>{
    dreams?.yieldWork();
    evaluations.yieldWork();
    assets.activity();
  });
  const insert = db.prepare('INSERT OR IGNORE INTO links VALUES(?,?,?,?,?,?)');
  let fingerprint;
  let readingVision=false;
  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try { work(); db.exec('COMMIT'); }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function sync(records) {
    const rows = records.filter(row => !excluded.has(row.asset)).map(row =>
      [row.asset, row.kind, row.owner, row.anchor, row.revision || '', row.at]);
    // Async work providers can finish in a different order on every read.
    const next = hash(JSON.stringify(rows.map(row => JSON.stringify(row)).sort()));
    if (next === fingerprint) return;
    // Swap the whole snapshot atomically, so removed references cannot survive
    // trash, deletion, rewiring, or an interrupted refresh.
    transaction(() => {
      db.exec('DELETE FROM links');
      for (const row of rows) insert.run(...row);
    });
    fingerprint = next;
  }
  function image(id, imagesOnly = true) {
    const asset = gallery.getDeletionAsset(id);
    const media = mediaKind(asset.name);
    if ((imagesOnly && media !== 'image') || asset.availability !== 'available') throw fail(404, 'Asset unavailable.');
    return { name: asset.name, media, revision: hash(asset.signature) };
  }
  function exclude(id, value) {
    memoryHistory?.status();
    if (typeof value !== 'boolean') throw fail(400, 'Choose whether to exclude this picture.');
    const apply=()=>transaction(() => {
      if (value) {
        dreams?.impressions.remove(id);
        evaluations.forget(id);
        db.prepare('INSERT OR IGNORE INTO excluded VALUES(?)').run(id);
        db.prepare('DELETE FROM links WHERE asset=?').run(id);
        memoryHistory?.exclude(db,id);
      } else db.prepare('DELETE FROM excluded WHERE asset=?').run(id);
    });
    if(value&&memoryHistory?.withPending)memoryHistory.withPending(db,apply);
    else apply();
    if (value) excluded.add(id); else excluded.delete(id);
    if (value) assets.forget(id);
    fingerprint = null;
  }
  function page(id, picture, offset, talks, filmLinks, graph) {
    const cards = new Map(filmLinks.filter(row => row.asset === id).map(row => [identity(row), row]));
    const rows = db.prepare(`SELECT kind, owner, anchor, revision, at FROM links WHERE asset=? ORDER BY at DESC,kind,owner,anchor LIMIT ? OFFSET ?`)
      .all(id, pageSize + 1, offset);
    const items = rows.slice(0, pageSize).map(row => {
      const { revision, ...link } = row;
      if (row.kind === 'work') {
        const work = graph?.summaries.get(row.owner);
        return work && { kind:'work', work, roles:row.anchor.split(','), at:row.at };
      }
      const card = cards.get(identity({ ...row, asset: id }));
      if (card) return { ...link, title: card.title, label: card.label, connections: card.connections };
      if (link.kind !== 'attachment' && link.kind !== 'preview') return null;
      const excerpt = talks.reminiqueExcerpt(row.owner, row.anchor);
      return excerpt && { ...link, ...excerpt, previousVersion: Boolean(revision && revision !== picture.revision) };
    }).filter(Boolean);
    return { id, name: picture.name, media: graph?.assets.get(id)?.media || picture.media, excluded: false, items, next: rows.length > pageSize ? offset + pageSize : null };
  }
  function browse(graph, query, offset) {
    const work = query.get('work'), filter = query.get('media') || 'all';
    const q = (query.get('q') || '').trim().toLowerCase().slice(0,120);
    const matches = name => !q || name.toLowerCase().includes(q);
    const slice = (list, extra = {}) => ({ ...extra, items:list.slice(offset,offset + pageSize),
      next:list.length > offset + pageSize ? offset + pageSize : null });
    if (work) {
      const summary = graph.summaries.get(work);
      if (!summary) throw fail(404, 'The saved work is no longer linked.');
      const items = db.prepare("SELECT asset,anchor FROM links WHERE kind='work' AND owner=? ORDER BY asset").all(work)
        .map(row => ({ ...graph.assets.get(row.asset), roles:row.anchor.split(',') }));
      const rank = x => x.roles.includes('result') ? 0 : x.roles.includes('canonical') ? 1 : 2;
      // Sort by the saved timeline or export, never by async completion
      // or filename. Do not expose hidden positions or raw job identifiers.
      const sequence=graph.order.get(work);
      const position=item=>sequence?.get(item.id)?.[0].position ?? Infinity;
      items.sort((a,b) => rank(a)-rank(b) || position(a)-position(b) || a.name.localeCompare(b.name));
      return slice(items, { work:summary });
    }
    if (filter === 'works') {
      const items = [...graph.summaries.values()].filter(item => !item.receipt && matches(item.title));
      items.sort((a,b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key));
      return slice(items);
    }
    if (!['all','image','video','audio','voice'].includes(filter)) throw fail(400, 'Unknown media type.');
    const items = [];
    // Lead with work and input relationships. A lone receipt is still
    // searchable, but shouldn't bury the work behind pages of render history.
    const connected = new Set(graph.links.filter(row => row.anchor !== 'result' || graph.summaries.get(row.owner).total > 1).map(row => row.asset));
    const singles = [];
    for (const {asset, direct} of db.prepare("SELECT asset, max(kind!='work') direct FROM links GROUP BY asset ORDER BY max(at) DESC,asset").iterate()) {
      const row = graph.assets.get(asset);
      if (row && (filter === 'all' || row.media === filter || (filter === 'audio' && row.media === 'voice')) && matches(row.name)) {
        if (direct || connected.has(asset)) items.push(row);
        else singles.push(row);
      }
    }
    return slice(items.concat(singles));
  }
  function album(offset) {
    const items = [];
    let scanned = 0;
    for (const { asset } of db.prepare('SELECT asset FROM links GROUP BY asset ORDER BY max(at) DESC,asset LIMIT -1 OFFSET ?').iterate(offset)) {
      if (items.length === pageSize || scanned === 200) return { items, next: offset + scanned };
      scanned++;
      try { items.push({ id: asset, name: image(asset).name }); }
      catch (error) { if (error.statusCode !== 404) throw error; }
    }
    return { items, next: null };
  }
  function automaticRelationship(reasons){
    if(!continuity?.enabled())return null;
    const relationship=reasons?.relationship;
    return relationship&&!relationship.quietUntil?relationship:null;
  }
  // Permission to bring something up unasked. It is read again after every
  // wait, so nothing outlives a switch that was turned off meanwhile.
  async function unaskedScope(signal,revision) {
    if (!pairHost || !combinationScope() || !continuity?.enabled() || reference.readPace().pace==='manual') return;
    const {reasons}=await conversations();
    signal?.throwIfAborted();
    // Recheck the permission and current journal after reading history and
    // after resolving files. A manual search ticket is never interchangeable.
    const scope=()=>{
      const current=combinationScope();
      const {pace,paceRevision}=reference.readPace();
      if (!current || pace==='manual') return null;
      if (revision!==undefined && revision!==reference.read().revision) return null;
      const relationship=automaticRelationship(reasons.read());
      if (!relationship) return null;
      const epoch=assets.promptScope();
      return epoch==null ? null : JSON.stringify(['prompt',current,epoch,paceRevision,relationship.revision]);
    };
    return scope() ? scope : undefined;
  }
  // Works made before that are like what is being written, and the settings of one.
  // A card on a canvas (`canvas`) is offered what other canvases made as well.
  async function earlier(body,signal) {
    const asking=body?.asset!==undefined,soon=body?.soon===true;
    const canvas=canvasOf(body?.canvas);
    if (!body || typeof body!=='object' || Object.keys(body).length!==(canvas?2:1) ||
        (asking && (typeof body.asset!=='string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(body.asset))))
      throw fail(400,'Describe your picture or choose one.');
    const scope=await unaskedScope(signal);
    if (!scope) return {status:'paused'};
    if (soon) {
      const initial=scope();
      if (initial) assets.promptSoon(()=>initial===scope());
      return {status:'ready',items:[]};
    }
    const tests=await verifiedTests(dataDir);
    signal?.throwIfAborted();
    const readUsed=()=>gallery.reminiqueUsedSettings(excluded,tests,{canvas});
    if (!asking) return earlierWorks({text:body.text,signal,scope,assets,readUsed,canvas});
    image(body.asset);
    const {signature}=gallery.getDeletionAsset(body.asset);
    return earlierSettings({picture:{id:body.asset,revision:signature},signal,scope,readUsed,pairHost});
  }
  // A question is its own permission: the pace of bringing things up unasked
  // does not hold it back, only the switches for using the records do.
  function askedScope() {
    const current=pairHost && continuity?.enabled() && combinationScope(),epoch=current && assets.promptScope();
    return current && epoch!=null ? JSON.stringify(['asked',current,epoch]) : null;
  }
  const canvasOf=value=>typeof value==='string' && /^[A-Za-z0-9_-]{1,200}$/.test(value) ? value : '';
  async function ask(body,signal) {
    const canvas=canvasOf(body?.canvas);
    if (!body || typeof body!=='object' || typeof body.question!=='string' || !body.question.trim() || body.question.length>2000 ||
        typeof body.words!=='string' || Object.keys(body).length!==(canvas?3:2)) throw fail(400,'Ask in words.');
    const tests=await verifiedTests(dataDir);
    signal?.throwIfAborted();
    const readUsed=()=>gallery.reminiqueUsedSettings(excluded,tests,{canvas});
    return findAsked({question:body.question,words:body.words,canvas,signal,scope:askedScope,assets,readUsed,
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
  /** There is something of it to look at: a picture, or a film by its first moment. */
  const shown=id=>['image','video'].includes(image(id,false).media);
  // The newest works, with what the star may say of each and its newest picture here.
  async function lastWorks(count,signal) {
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
    return {thoughts:db.prepare('SELECT asset,stamp,content FROM impressions ORDER BY stamp DESC').all().map(({asset,stamp,content})=>({asset,at:stamp,text:JSON.parse(content).view||''})).filter(({text})=>text),
      dreams:db.prepare('SELECT id,stamp,refs,thought,idea FROM dream_journal ORDER BY stamp').all().map(({id,stamp,refs,thought,idea})=>({id,at:stamp,text:thought+' '+idea,
        pictures:JSON.parse(refs).map(({key})=>key.startsWith('s:')?key.slice(2):owners.get(key)).filter(Boolean)}))};
  }
  // What it could bring up by itself, the newest of each kind first, each with pictures that may be shown.
  async function musings(signal) {
    const state=await continuity.snapshot();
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
  // While nobody needs the computer: one thing at a time, and the next one when it is quiet again.
  async function quietTime(language,signal) {
    const steps=[()=>dreams.dream(language,signal),()=>dreams.impressions.look(language,signal),()=>dreams.impressions.wonder(language,signal),()=>meaning.search(language,signal)];
    for (const step of steps) {
      const {result}=await step();
      if (!['rest','empty','same'].includes(result)) return {result};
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
    db,aiBrain,runtime:dreamHost?.runtime,making:dreamHost?.making,unasked:unaskedScope,asked:askedScope,lastWork,readWords,
    showable:async()=>{const tests=await verifiedTests(dataDir);return id=>{try {return shown(id) && !excluded.has(id) && !tests.has(revisionKey(id,gallery.getDeletionAsset(id).signature));} catch {return false;}};},
    near:async({canvas='',...search})=>{
      const tests=await verifiedTests(dataDir);
      return earlierWorks({...search,assets,canvas,readUsed:()=>gallery.reminiqueUsedSettings(excluded,tests,{canvas})});
    },
    told:(ids,canvas)=>told({found:ids,canvas}),
    preview:(id,signal)=>{image(id);return gallery.cachedPicturePreview({id,revision:gallery.getDeletionAsset(id).signature},signal);}});
  async function promptPairs(body,signal,{recipesOnly=false,revision,onVerified}={}) {
    const scope=await unaskedScope(signal,revision);
    if (!scope) return {status:'paused'};
    if (body && typeof body==='object' && !Array.isArray(body) && !Object.keys(body).length)
      return {status:'allowed',pace:reference.readPace().pace};
    return intentPairs({body,signal,assets,gallery,excluded,pairHost,signals,scope,automatic:true,recipesOnly,onVerified});
  }
  return {
    close: () => {
      reviews.cancel();
      evaluations.close();
      const released=assets.close();
      dreams?.close();db.close();
      return released;
    },
    async pairRecipes(text,revision,signal) {
      if (!isWorkspaceRequest()) return [];
      const result=await promptPairs({text},signal,{revision,recipesOnly:true});
      return result.recipes||[];
    },
    // Internal only. The general MCP observation API remains aggregate-only.
    async audioSource(){
      if(!isWorkspaceRequest()||!continuity?.enabled())return;
      const {reasons}=await conversations();
      const relationship=()=>automaticRelationship(reasons.read(controls.hidden()));
      const initial=relationship(),source=initial&&assets.choiceSource();
      if(!source)return;
      return {model:source.model,revision:initial.revision,compareExamples:source.compareExamples,current:()=>{
        const latest=relationship();
        return !!latest&&latest.revision===initial.revision&&source.current();
      }};
    },
    creatorKnowledge:assets.creatorKnowledge,
    workMemory:continuity && {works,continuity,reference},
    async handle({ method, path, query, body, signal }) {
      if (path==='/api/reminique/asset-knowledge') {
        if (method!=='POST') throw fail(405,'Use POST.');
        if (!isWorkspaceRequest()) throw fail(403,'Use the local asset search.');
        if (query.size) throw fail(400,'Unexpected search parameters.');
        return {data:await assets.request(body,signal)};
      }
      if (path==='/api/reminique/picture-evaluation') {
        if (method!=='POST') throw fail(405,'Use POST.');
        if (!isWorkspaceRequest()) throw fail(403,'Use the local picture review.');
        if (query.size) throw fail(400,'Unexpected review parameters.');
        return {data:await evaluations.request(body,signal)};
      }
      if (path==='/api/reminique/ask') {
        if (method!=='POST') throw fail(405,'Use POST.');
        if (!isWorkspaceRequest()) throw fail(403,'Use the local asset search.');
        return {data:await ask(body,signal)};
      }
      if (path==='/api/reminique/speak' && speak) {
        if (method!=='POST') throw fail(405,'Use POST.');
        if (!isWorkspaceRequest()) throw fail(403,'The star speaks in the app itself.');
        if (query.size) throw fail(400,'Unexpected parameters.');
        return {data:await speak(body,signal)};
      }
      if (path==='/api/reminique/earlier-works') {
        if (method!=='POST') throw fail(405,'Use POST.');
        if (!isWorkspaceRequest()) throw fail(403,'Use the local asset search.');
        if (query.size) throw fail(400,'Unexpected search parameters.');
        return {data:await earlier(body,signal)};
      }
      const automatic=path==='/api/reminique/prompt-pairs';
      if (automatic || path==='/api/reminique/intent-pairs') {
        if (method!=='POST') throw fail(405,'Use POST.');
        if (!isWorkspaceRequest()) throw fail(403,'Use the local asset search.');
        if (query.size) throw fail(400,'Unexpected search parameters.');
        const review=body?.token&&body.review;
        if(review){body={...body};delete body.review;}
        let pair;
        const onVerified=value=>{pair=value;};
        const data=automatic?await promptPairs(body,signal,{onVerified}):
          await intentPairs({body,signal,assets,gallery,excluded,pairHost,signals,scope:combinationScope,onVerified});
        if(review&&pair&&data.status==='ready')data.reviewTicket=evaluations.issue(data,body.text,review,pair);
        return {data};
      }
      if (path==='/api/reminique/picture-adoption') {
        if (method!=='POST') throw fail(405,'Use POST.');
        if (!isWorkspaceRequest()) throw fail(403,'Use the local memory map.');
        const {asset,action,token,before:cursor}=body||{};
        const paged=action==='read'&&Number.isSafeInteger(cursor)&&cursor>0;
        if (query.size || typeof asset!=='string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(asset) ||
            !['read','confirm','clear'].includes(action) || Object.keys(body).length!==(action==='read'&&!paged?2:3) ||
            (action!=='read' && (typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))))
          throw fail(400,'Choose one edit version.');
        const available=()=>!excluded.has(asset) && memoryHistory?.recording?.();
        if (!available()) throw fail(409,'Edit memory is unavailable.');
        const before=image(asset).revision;
        const experience=await pictureSignals({...signals,signal});
        signal?.throwIfAborted();
        if (!available() || image(asset).revision!==before) throw fail(409,'Picture changed.');
        const memory=experience.decisions();
        const data=editMemory.review(memory,asset,action,token,cursor);
        if(action==='read')data.experience=memoryHistory.modelExperience?.imageExperience?.(memory,asset);
        return {data};
      }
      const draft=path==='/api/reminique/picture-draft';
      const combinations=draft || path==='/api/reminique/picture-combinations';
      const visual=path==='/api/reminique/picture-visual';
      if (visual || combinations || path==='/api/reminique/picture-knowledge') {
        if (method!=='POST') throw fail(405,'Use POST.');
        if (!isWorkspaceRequest()) throw fail(403,'Use the local memory map.');
        const id=body?.asset;
        const versioned=typeof body?.revision==='string' && /^[a-f0-9]{64}$/.test(body.revision);
        const withVision=visual && body?.action==='interpret' && versioned;
        const preview=!visual && !combinations && body?.action==='preview' && versioned;
        if (draft && (!['nearby','familiar','discovery','example'].includes(body?.slot) || typeof body.token!=='string' || !/^[0-9a-f]{64}$/.test(body.token)))
          throw fail(400,'Choose one recommended pair.');
        if (query.size || typeof id!=='string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id) || Object.keys(body).length!==((draft||withVision||preview)?3:1))
          throw fail(400,'Choose one picture.');
        if (excluded.has(id)) throw fail(404,'Picture unavailable.');
        const {revision}=image(id);
        signal?.throwIfAborted();
        if ((preview || withVision) && body.revision!==revision) throw fail(409,'Picture changed.');
        if (visual) {
          const validate=()=>{
            if (excluded.has(id) || revision!==image(id).revision) throw fail(409,'Picture changed.');
          };
          if (withVision && readingVision) return {data:{status:'busy'}};
          if (withVision) readingVision=true;
          try {
            const data=await readVisual({gallery,id,runtime:dreamHost?.runtime,signal:signal||new AbortController().signal,withVision,validate});
            signal?.throwIfAborted();
            validate();
            return {data:withVision ? data : {...data,revision}};
          } finally { if (withVision) readingVision=false; }
        }
        const scope=()=>memoryHistory?.modelExperience?.combinationScope?.();
        const initial=combinations && scope();
        const paused={data:{status:'paused'}};
        if (combinations && !initial) return paused;
        const choices=new Map();
        const read=async()=>{
          choices.clear();
          const experience=combinations ? await pictureSignals({...signals,signal}) : undefined;
          if (experience && initial===scope() && !excluded.has(id)) {
            experience.nearby=await assets.nearby(id,signal,experience.groups);
            experience.visualRecipe=gallery.reminiqueVisualRecipes?.(excluded,experience.tests);
            if (pairHost) experience.capture=(slot,base,lora,recipe)=>{
              const context=[id,revision,initial];
              if (recipe) context.push(recipe.card.id,recipe.revision);
              const choice=pairChoice(context,slot,base,lora);
              if (choice) choices.set(slot,choice);
              const example=exampleChoice(choice,recipe);
              if (example) choices.set('example',example);
            };
          }
          signal?.throwIfAborted();
          if (combinations && initial!==scope()) return;
          if (excluded.has(id)) throw fail(409,'Picture changed.');
          const data=await gallery.reminiquePicture(id,excluded,signal,experience,{preview,cachedExamples:pairHost?.cachedExamples,readTests:()=>verifiedTests(dataDir)});
          signal?.throwIfAborted();
          if (excluded.has(id) || revision!==image(id).revision) throw fail(409,'Picture changed.');
          if (combinations && initial!==scope()) return;
          return data;
        };
        const data=await read();
        if (!data) return paused;
        if (!draft) {
          if (data.recovery) data.recovery.revision=revision;
          if (choices.size) data.drafts=Object.fromEntries([...choices].map(([slot,pair])=>[slot,pair.token]));
          return {data};
        }
        const choice=choices.get(body.slot);
        const changed={data:{status:'changed'}};
        if (!choice || choice.token!==body.token) return changed;
        const result=await preparePairDraft(pairHost,choice,signal);
        if (result.status!=='ready') return {data:result};
        if (!await read()) return paused;
        return choices.get(body.slot)?.token===body.token ? {data:result} : changed;
      }
      if (path==='/api/reminique/model-experience' && memoryHistory?.modelExperience) {
        if (method!=='POST') throw fail(405,'Use POST.');
        const readStated=async()=>{
          const talks=await conversations();
          signal?.throwIfAborted();
          const info={hidden:controls.hidden(),items:[]};
          const reasons=talks.reasons?.read(info.hidden);
          if(!automaticRelationship(reasons))return null;
          applyReasons(info,reasons);
          return info.preferences||{};
        };
        if(body?.action==='reviewSettings'||body?.action==='reviewSave'){
          if(!isWorkspaceRequest())throw fail(403,'Use the local memory map.');
          return {data:await reviews.settings(body)};
        }
        if(body?.action==='review'){
          if(!isWorkspaceRequest())throw fail(403,'Use the local memory map.');
          const unavailable={data:{status:'unavailable'}};
          if(!advisor||Object.keys(body).length!==2||!body.request)return unavailable;
          try{
            const data=await reviews.review(body.request,memoryHistory.modelExperience,assets.choiceSource,signal,readStated);
            return data?{data}:unavailable;
          }catch{return unavailable;}
        }
        if(body?.action==='renders'){
          if(!isWorkspaceRequest())throw fail(403,'Use the local memory map.');
          const {asset,model}=body;
          const valid=Object.keys(body).length===1 || (Object.keys(body).length===2 &&
            (typeof asset==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(asset)||
             typeof model==='string'&&/^[a-f0-9]{64}$/.test(model)));
          if(query.size||!valid)throw fail(400,'Unexpected render parameters.');
          const version=memoryHistory.workVersion?.();
          const read=onImageWork=>pictureSignals({...signals,signal,onImageWork});
          const data=await memoryHistory.modelExperience.renders.read(read,signal,body);
          return {data:version===memoryHistory.workVersion?.()?data:{items:[],processes:[],partial:true}};
        }
        if(body?.action==='compose'){
          const readGrades=async(scene,now,readOriginal)=>{
            // A new draft can autosave while its references are being read.
            // Rebuild once from current owners, never combine two snapshots.
            const read=selectEdits=>pictureSignals({...signals,signal,selectEdits,now});
            for(let attempt=0;attempt<2;attempt++){
              const version=memoryHistory.workVersion();
              const edits=await editMemory.directions(scene,now,read,readOriginal);
              signal?.throwIfAborted();
              if(edits&&version===memoryHistory.workVersion())return edits;
            }
            return [];
          };
          const readVideoGrades=async(roots,blocked,time)=>{
            const version=memoryHistory.workVersion();
            const [talks,tests]=await Promise.all([conversations(),verifiedTests(dataDir)]);
            signal?.throwIfAborted();
            if (version!==memoryHistory.workVersion()) return [];
            const collector=creationGraph(),records=new Map();
            gallery.reminiqueReceipts((kind,id,info)=>{
              if (!info || !['video','musicVideo'].includes(kind)) return;
              records.set(id,info);
              collector.receipt(kind,id,info);
            },undefined,{tests});
            const graph=collector.finish({resolve:ids=>gallery.reminiqueAssets(ids,tests),excluded,other:[]});
            const lookup=id=>gallery.getDeletionAsset(id);
            const evidence=videoEvidence(db,records,talks.reminiqueReferences(),lookup);
            return videoEditDirections(graph,records,lookup,blocked,evidence,roots,time);
          };
          const data=await memoryHistory.modelExperience.recall(body,readStated,readGrades,assets.choiceSource,signal,readVideoGrades);
          return {data};
        }
        const readEdits=async (tests,editLinks)=>editMemory.resolve(await gallery.reminiqueImageGroups({excluded,tests,signal,editLinks}));
        const data=await memoryHistory.modelExperience.report(body,signal,readEdits);
        return {data};
      }
      if (path==='/api/reminique/quiet-time' && dreams) {
        if (method!=='POST') throw fail(405,'Use POST.');
        if (!isWorkspaceRequest()) throw fail(403,'Open Reminique in the app.');
        if (!body || Object.keys(body).length!==1 || !['ko','en'].includes(body.language)) throw fail(400,'Choose a language.');
        return {data:await quietTime(body.language,signal)};
      }
      if (path==='/api/reminique/continuity' && continuity) {
        const dreaming=()=>({dreaming:dreams.impressions.automatic()});
        if (method==='POST' && isWorkspaceRequest() && body?.action==='dreaming' && typeof body.on==='boolean' && Object.keys(body).length===2) {
          dreams.impressions.turn(body.on);
          if (!body.on) dreams.yieldWork();
          return {data:dreaming()};
        }
        const data=await continuity.handle({method,body,signal});
        if (body.action==='clear') {dreams.forget();dreams.impressions.forget();speak.forget();}
        if (body.action==='toggle' && !data.enabled) dreams.yieldWork();
        return {data:{...data,...dreaming()}};
      }
      if ((path==='/api/reminique/reasons' || path==='/api/reminique/relationship') && memoryHistory) {
        if (method!=='PUT') throw fail(405,'Unsupported method.');
        if (!isWorkspaceRequest()) throw fail(403,'Use the local memory map.');
        const talks=await conversations();
        signal?.throwIfAborted();
        const data=path==='/api/reminique/relationship'?talks.reasons.updateRelationship(body):talks.reasons.update(body);
        return {data};
      }
      if (path==='/api/reminique/video-choice' && memoryHistory && videoWorks) {
        if (method!=='POST') throw fail(405,'Unsupported method.');
        const {projectId,action,approach}=body||{};
        if (typeof projectId!=='string' || !/^[\w-]{1,200}$/.test(projectId) ||
            !['idea','revision','rewrite','undoIdea'].includes(action) || Object.keys(body).length!==3 ||
            !['','action','camera','atmosphere'].includes(approach))
          throw fail(400,'Choose a known video action.');
        if (memoryHistory.status().recording) {
          const works=creationGraph();
          await videoWorks(projectId,works.videos);
          const key=keyOf('video',projectId);
          if (!works.catalog.has(key)) throw fail(404,'Video work unavailable.');
          memoryHistory.choice({owner:'w:'+key,action,now:approach});
        }
        return {data:{ok:true}};
      }
      if (path==='/api/reminique/reference' && memoryHistory) {
        if (method!=='GET' && method!=='PUT') throw fail(405, 'Unsupported method.');
        const {recording}=memoryHistory.status();
        const result=method==='PUT'?reference.save(body):reference.read();
        return {data:{recording,reference:result}};
      }
      if (path==='/api/reminique/sharing' && sharing) {
        if (!['GET','PUT'].includes(method)) throw fail(405,'Unsupported method.');
        return {data:method==='PUT'?sharing.save(body):sharing.read()};
      }
      const external = path==='/api/reminique/external' && !!sharing;
      let domain,revision,autoRevision;
      if (external) {
        if (method!=='GET') throw fail(405,'Unsupported method.');
        domain=query.get('domain');
        if (query.size!==1 || !knownDomain(domain)) throw fail(400,'Choose one creative domain.');
        const settings=sharing.read();
        if (!settings.enabled || !settings.automatic || !settings.recording) return {data:{status:'unavailable'}};
        revision=settings.revision;
        autoRevision=reference.read().revision;
        query=new URLSearchParams(); // The owner's local day, independent of the requesting client.
      }
      const space = path === '/api/reminique/space';
      const flashback = path === '/api/reminique/flashback';
      const brief = external || path === '/api/reminique/brief';
      const trends = brief || path === '/api/reminique/patterns';
      const history = (trends || flashback || path === '/api/reminique/history') && !!memoryHistory;
      if(history && path==='/api/reminique/history' && method==='PUT' && body?.action==='acknowledgeGap'){
        if(!isWorkspaceRequest())throw fail(403,'Use the local memory map.');
        if(Object.keys(body).length!==3)throw fail(400,'Invalid recovery request.');
        return {data:memoryHistory.acknowledgeGap(body)};
      }
      if (history && !flashback && !brief && method==='PUT') {
        if (trends) return {data:controls.update(body||{})};
        const data=memoryHistory.setRecording(body?.recording);
        assets.creatorKnowledge.refresh();
        if (!data.recording) assets.activity();
        return {data};
      }
      const match = imageRoute.exec(path);
      if (!match && !space && !history) return null;
      const imagesOnly = match?.[1] === 'images', id = match?.[2], offset = Number(query.get('offset') || '0');
      if (!Number.isSafeInteger(offset) || offset < 0) throw fail(400, 'Invalid offset.');
      if (method !== 'GET' && !(method === 'PUT' && id)) throw fail(405, 'Unsupported method.');
      if (id && method === 'PUT') {
        image(id, imagesOnly);
        exclude(id, body?.excluded);
        return { data: { excluded: excluded.has(id) } };
      }
      let omitted,enabled;
      const samples=(asset,kind)=>{
        // Frame sampling is synchronous. Recheck consent on each new request.
        if (external || !(enabled??=continuity?.enabled())) return;
        omitted??=new Set([...reference.read().excluded,...controls.hidden()]);
        return dreams?.impressions.frameColors(asset,kind,omitted);
      };
      return readView(true);
      async function readView(canRetry) {
        const collector = !imagesOnly && creations ? creationGraph({identifyReceipts:flashback,videoInputs:libraryOrigin && 'all'}) : null;
        const tests=trends||collector ? await verifiedTests(dataDir) : null;
        const evidence = trends ? evidenceSources(tests,jobEvidence?.()) : null;
        const groups=trends ? await gallery.reminiqueImageGroups?.({excluded,tests,signal}) : undefined;
        const patterns = trends ? createPatternReader(query.get('timeZone'),Date.now(),samples,evidence,brief?null:reference.read().excluded,
          groups,picks=>editMemory.resolve(groups,picks,pictureReferences(collector?.catalog))) : null;
        const [talks, canvas, providers] = await Promise.all([conversations(), films(), collector && creations(collector)]);
        signal?.throwIfAborted();
        const picture = id && image(id, imagesOnly);
        if (id && excluded.has(id)) return { data: { id, name: picture.name, media:picture.media, excluded:true, items:[], next:null } };
        const pending = [];
        const filmLinks = canvas.reminiqueReferences(pending,collector?.film);
        if (!collector) {
          if (space || history) throw fail(503, 'Memory map is unavailable.');
          sync([...talks.reminiqueReferences(), ...filmLinks]);
          return { data: id ? page(id, picture, offset, talks, filmLinks) : album(offset) };
        }
        const focus=isWorkspaceRequest() && memoryHistory && !patterns && !flashback &&
          (picture?.media==='video' ? id : history && query.get('point')?.match(/^a:([\w-]+)$/)?.[1]);
        const videos=focus ? new Map() : null;
        gallery.reminiqueReceipts(patterns || videos ? (kind,id,info,modified)=>{
          collector.receipt(kind,id,info,modified);
          patterns?.receipt(kind,id,info);
          if (videos && info && ['video','film','musicVideo'].includes(kind)) videos.set(id,info);
        } : collector.receipt,evidence,{tests,earlier:history ? undefined : collector.earlier,includeFilmArchive:!history});
        const reads = await Promise.allSettled([collector.resolveOrigins(libraryOrigin,signal),collector.resolveJobs(jobAssets,signal,pending,filmLinks)]);
        const incomplete = reads.some(row => row.status === 'rejected');
        signal?.throwIfAborted();
        if (id && excluded.has(id)) return { data:{id,name:picture.name,media:picture.media,excluded:true,items:[],next:null} };
        // Model discovery may invalidate image groups during any of the awaits above.
        // Rebuild the related receipts and groups together before publishing links
        // or counting votes. Keep the original request's sharing revisions.
        const stale=trends && gallery.reminiqueImageGroups && !groups?.();
        if (stale && canRetry) return readView(false);
        const sources = [...talks.reminiqueReferences(), ...filmLinks];
        const resolve=ids=>gallery.reminiqueAssets(ids,tests);
        const graph = collector.finish({ resolve, excluded, other:sources,
          includeSingleFilms:space || history || (!id && Boolean(query.get('work'))) });
        // Only the library views consume links, and each refreshes them before use.
        if (!brief && !stale) sync([...sources.filter(item => graph.assets.has(item.asset)), ...graph.links]);
        const data = history ? memoryHistory.read({graph,sources,talks,excluded,resolve,query,flashback,brief,
          patterns,hidden:patterns && controls.hidden(),signatures:ids=>new Map(gallery.productionCatalog({assetIds:ids}).items
            .filter(a=>a.availability==='available' && a.signature).map(a=>{
              if (evidence?.checkRevisions) evidence.catalog(a);
              return [a.id,receiptKey(a.signature)];
            }))})
          : space ? memorySpace(graph, sources, talks)
          : id ? page(id, picture, offset, talks, filmLinks, graph) : browse(graph, query, offset);
        if (stale || incomplete || providers?.some(item => item?.status === 'rejected')) data.partial = true;
        if (videos && !data.partial && graph.assets.get(focus)?.media==='video') {
          const state=history?data:memoryHistory.status();
          if (state.recording && !state.incomplete) {
            const blocked=new Set([...reference.read().excluded,...controls.hidden()]);
            const lookup=id=>gallery.getDeletionAsset(id);
            const evidence=videoEvidence(db,videos,sources,lookup,history && state.started);
            const experience=videoExperience(focus,graph,videos,lookup,blocked,evidence);
            if (experience) data.experience=experience;
          }
        }
        if (patterns && (data.incomplete || data.partial)) {
          data.items=[];
          delete data.styleCombinations;
        }
        if (patterns && talks.reasons) {
          const reasons=talks.reasons.read(data.hidden,!brief);
          applyReasons(data,reasons);
          if (!brief) data.reasons=reasons;
        }
        if (external) {
          const settings=sharing.read(),prefs=reference.read();
          if (settings.revision!==revision || prefs.revision!==autoRevision || !settings.enabled || !settings.recording)
            return {data:{status:'unavailable'}};
          return {data:externalContext(data,domain,prefs)};
        }
        if (brief) return {data:{...creativeBrief(data),reference:reference.read()}};
        return { data };
      }
    },
  };
}
