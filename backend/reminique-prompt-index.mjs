import { createHash } from 'node:crypto';
import { openSource } from './reminique-library-scope.mjs';

// Pictures found by the meaning of the words they were made with. One text
// is analyzed once, however many pictures came out of it. The index keeps a
// digest and a vector, never the words.
const quality=/\b(?:masterpiece|(?:best|high|highest|amazing) quality|absurdres|highres|very aesthetic|newest|score_\d(?:_up)?)\b[\s,.]*/gi;
export const promptLead=text=>String(text??'').replace(/<[^>]*>/g,' ').replace(/[\p{Cc}\p{Cf}<>|]+/gu,' ')
  .replace(quality,'').replace(/\s+/g,' ').trim().slice(0,400);
// An edit order describes a change to another picture, not a work.
const order=/^(?:make the requested change|(?:add|replace) the requested content|edit\b.{0,20}\bselection mask|the same (?:picture|image|scene), changed|change (?:to|the|only)\b)/i;
/** The same for the same words; empty for what is no description of a picture. */
export const digestOf=lead=>lead.length<12 || order.test(lead)?'':createHash('sha256').update(lead).digest('hex').slice(0,32);

// A film keeps its words with how it was made. One that a program ordered, or a test, is no work of the person.
const formats={image:"'png','jpeg','jpg','webp','avif'",video:"'mp4','webm','mov'"},film="(SELECT %s FROM catalog.gallery_video_generations g WHERE g.image_id=i.id AND g.signature=i.signature AND json_valid(g.generation) AND coalesce(json_extract(g.generation,'$.creationSource'),'') NOT IN ('test','automatic'))";
const of=media=>` AND i.format IN (${formats[media]})`,filmed=value=>film.replace('%s',value);
const eligible=` FROM catalog.images i JOIN catalog.sources s ON s.id=i.source_id WHERE i.availability='available' AND ${openSource} AND i.size>0
  AND i.format IN (${Object.values(formats)}) AND allowed(i.id)`;
const words=`substr(coalesce(nullif(json_extract(i.metadata,'$.positive'),''),${filmed("json_extract(g.generation,'$.settings.prompt')")}),1,4000)`;
const seconds=filmed("json_extract(g.generation,'$.settings.frames')*1.0/nullif(json_extract(g.generation,'$.settings.fps'),0)");
const version="i.signature||':'||i.metadata_revision";
const joined=eligible.replace(' WHERE ',' JOIN prompt_asset p ON p.asset=i.id WHERE ')+` AND p.revision=${version}`;
// Measured on 2026-12-27 with Korean requests against English prompts: right
// answers score 0.5 to 0.7, a scene that was never made stays under 0.5.
// Offering something unasked needs more certainty than answering a search.
const least={offer:0.5,search:0.42},gap=0.1,same=0.96;
// The same by words alone: how much of what is rare in the text is there. Texts that share nearly all their words are one.
const shared={offer:0.5,search:0.34,gap:0.25,same:0.85};
/** The words of a text, without what Korean ties to a noun. */
const terms=text=>new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).map(word=>/^[가-힣]{3,}$/.test(word)?word.replace(/(?:에서|으로|이랑|하고|에게|까지|부터|처럼|은|는|이|가|을|를|에|의|로|와|과|도)$/,''):word).filter(word=>word.length>2 || /^[가-힣]{2}$/.test(word)));

export function setupPromptIndex(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS prompt_asset(asset TEXT PRIMARY KEY,revision TEXT NOT NULL,digest TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS prompt_asset_digest ON prompt_asset(digest);
    CREATE TABLE IF NOT EXISTS prompt_vector(model TEXT NOT NULL,digest TEXT NOT NULL,vector BLOB NOT NULL,
      PRIMARY KEY(model,digest));
    CREATE TABLE IF NOT EXISTS prompt_reader(version TEXT NOT NULL);`);
}

export function promptIndex({writer,reader}) {
  let loaded,catalog,waiting,pass;
  const ready=reader.prepare("SELECT count(*) AS n FROM pragma_table_info('images','catalog') WHERE name IN ('metadata','metadata_revision')").get().n===2;
  const wordsRead=reader.prepare("SELECT 1 FROM catalog.sqlite_master WHERE name='gallery_maintenance'").get() && reader.prepare("SELECT value FROM catalog.gallery_maintenance WHERE name='words-read'");
  function transaction(work) {
    writer.exec('BEGIN');
    try {work();writer.exec('COMMIT');}
    catch (error) {writer.exec('ROLLBACK');throw error;}
  }
  // Walk the library in short pages, so a large one never holds up the app.
  // A change during a pass starts another one after it.
  function follow() {
    if (!ready) return false;
    if (!pass) {
      const now=reader.prepare('PRAGMA catalog.data_version').get().data_version;
      if (catalog===now) return false;
      pass={version:now,after:-1};
      // The library has found wording in pictures that had none (gallery-words): those are looked at once more.
      const read=wordsRead?.get()?.value;
      if (read && writer.prepare('SELECT version FROM prompt_reader').get()?.version!==read) transaction(()=>{
        writer.exec("DELETE FROM prompt_asset WHERE digest='';DELETE FROM prompt_reader");
        writer.prepare('INSERT INTO prompt_reader(version) VALUES(?)').run(read);
      });
    }
    const page=reader.prepare(`SELECT i.rowid AS pos FROM catalog.images i WHERE i.rowid>? ORDER BY i.rowid LIMIT 1 OFFSET 511`).get(pass.after);
    const rows=reader.prepare(`SELECT i.id,${version} AS revision,CASE WHEN json_valid(i.metadata) THEN ${words} END AS words
      ${eligible} AND i.rowid>? AND i.rowid<=? AND NOT EXISTS(SELECT 1 FROM prompt_asset p WHERE p.asset=i.id AND p.revision=${version})`)
      .all(pass.after,page?.pos??Number.MAX_SAFE_INTEGER);
    if (rows.length) {
      const save=writer.prepare('INSERT OR REPLACE INTO prompt_asset(asset,revision,digest) VALUES(?,?,?)');
      transaction(()=>{for (const row of rows) save.run(row.id,row.revision,digestOf(promptLead(row.words)));});
      waiting=undefined;
    }
    if (page) {pass.after=page.pos;return true;}
    const gone=reader.prepare('SELECT p.asset FROM prompt_asset p WHERE NOT EXISTS(SELECT 1 FROM catalog.images i WHERE i.id=p.asset)').all();
    if (gone.length) transaction(()=>{for (const {asset} of gone) drop(asset);});
    catalog=pass.version;
    pass=undefined;
    return false;
  }
  function drop(asset) {
    const digest=writer.prepare('SELECT digest FROM prompt_asset WHERE asset=?').get(asset)?.digest;
    if (digest===undefined) return;
    writer.prepare('DELETE FROM prompt_asset WHERE asset=?').run(asset);
    writer.prepare('DELETE FROM prompt_vector WHERE digest=? AND NOT EXISTS(SELECT 1 FROM prompt_asset WHERE digest=?)').run(digest,digest);
    waiting=undefined;
  }
  function unread(model) {
    const digests=reader.prepare(`SELECT DISTINCT digest FROM prompt_asset p WHERE digest<>''
      AND NOT EXISTS(SELECT 1 FROM prompt_vector v WHERE v.model=? AND v.digest=p.digest)`).all(model);
    if (!digests.length) return [];
    return reader.prepare(`SELECT p.digest,i.id,max(i.modified) AS modified ${joined}
      AND p.digest IN (SELECT value FROM json_each(?)) GROUP BY p.digest ORDER BY modified`).all(JSON.stringify(digests.map(row=>row.digest)));
  }
  // Newest work first: that is what comes up while creating.
  function next(model,limit) {
    if (!ready) return [];
    if (waiting?.model!==model) waiting={model,rows:unread(model)};
    const read=reader.prepare(`SELECT ${words} AS words ${joined} AND i.id=?`),found=[];
    while (waiting.rows.length && found.length<limit) {
      const {digest,id}=waiting.rows.pop(),text=promptLead(read.get(id)?.words);
      if (digestOf(text)===digest) found.push({digest,id,text});
    }
    return found;
  }
  // Texts that were taken but not read come next.
  function again(model,rows) {if (waiting?.model===model) waiting.rows.push(...rows.toReversed());}
  function save(model,digest,vector) {
    writer.prepare('INSERT OR REPLACE INTO prompt_vector(model,digest,vector) VALUES(?,?,?)').run(model,digest,Buffer.from(vector.buffer));
  }
  function counts(model) {
    return {...reader.prepare(`SELECT count(DISTINCT p.digest) AS total,
      (SELECT count(*) FROM prompt_vector WHERE model=?) AS done FROM prompt_asset p WHERE p.digest<>''`).get(model)};
  }
  function vectors(model) {
    const stamp=model+':'+reader.prepare('PRAGMA data_version').get().data_version;
    if (loaded?.stamp===stamp) return loaded.rows;
    const rows=reader.prepare('SELECT digest,vector FROM prompt_vector WHERE model=?').all(model)
      .map(({digest,vector})=>({digest,vector:new Float32Array(vector.buffer,vector.byteOffset,vector.byteLength/4)}));
    loaded={stamp,rows};
    return rows;
  }
  const near=(a,b)=>{let sum=0;for (let i=0;i<a.length;i++) sum+=a[i]*b[i];return sum;};
  let worded;
  /** Every text by its words, for a PC without the comparing engine. Kept until the texts change, so what can be shown just now is asked afterwards: a folder that can not be read hides its pictures for a while. */
  function texts() {
    const stamp=reader.prepare('PRAGMA data_version').get().data_version;
    if (worded?.stamp===stamp) return worded;
    const count=new Map(),rows=reader.prepare(`SELECT p.digest,${words} AS words FROM catalog.images i JOIN prompt_asset p ON p.asset=i.id WHERE p.revision=${version} AND p.digest<>'' GROUP BY p.digest`).all().map(({digest,words})=>({digest,terms:terms(promptLead(words))}));
    for (const row of rows) for (const term of row.terms) count.set(term,(count.get(term)||0)+1);
    return worded={stamp,rows,rare:term=>Math.log(1+rows.length/(count.get(term)||.5))};
  }
  function byWords(text,offer) {
    const {rows,rare}=texts(),wanted=[...terms(text)],whole=wanted.reduce((sum,term)=>sum+rare(term),0);
    if (!whole) return [];
    return rows.map(row=>({...row,score:wanted.reduce((sum,term)=>row.terms.has(term)?sum+rare(term):sum,0)/whole})).filter(row=>row.score>=shared[offer?'offer':'search']).sort((a,b)=>b.score-a.score);
  }
  const alike=(a,b)=>{if (a.vector) return near(a.vector,b.vector)>=same;let both=0;for (const term of a.terms) if (b.terms.has(term)) both++;return both/Math.max(a.terms.size,b.terms.size)>=shared.same;};
  const closest=({model,vector,words},offer)=>words!==undefined?byWords(words,offer):vectors(model).map(row=>({...row,score:near(row.vector,vector)}))
    .filter(row=>row.score>=least[offer?'offer':'search']).sort((a,b)=>b.score-a.score);
  const close=(query,row,best)=>row.score>=best.score-(query.words!==undefined?shared.gap:gap);
  // Every picture of the texts close enough to be offered, for telling apart
  // what they were made with. Texts that say nearly the same thing are one.
  async function works(query,{capacity,visible,media='image'}) {
    if (!ready) return [];
    const scored=closest(query,true),chosen=[];
    for (const row of scored) {
      if (!close(query,row,scored[0])) break;
      const other=chosen.find(other=>alike(other,row));
      if (other) other.digests.push(row.digest);
      else if (chosen.length<capacity) chosen.push({...row,digests:[row.digest]});
    }
    const pictures=reader.prepare(`SELECT i.id,i.signature AS revision,i.modified,i.width,i.height${media==='video'?','+seconds+' AS seconds':''} ${joined}${of(media)}
      AND p.digest IN (SELECT value FROM json_each(?)) ORDER BY i.favorite DESC,i.modified DESC LIMIT 200`);
    const found=[];
    for (const {score,digests} of chosen) {
      const rows=await visible(pictures.all(JSON.stringify(digests)));
      if (rows.length) found.push({score,pictures:rows.map(row=>({...row}))});
    }
    return found;
  }
  // One picture stands for each text, and texts that say nearly the same
  // thing count once, so a list shows different works.
  async function match(query,{capacity,visible}) {
    if (!ready) return [];
    const scored=closest(query,false),pictures=reader.prepare(`SELECT i.id ${joined}${of('image')} AND p.digest=? ORDER BY i.favorite DESC,i.modified DESC LIMIT 24`),chosen=[];
    for (const row of scored) {
      if (chosen.length===capacity || !close(query,row,scored[0])) break;
      if (chosen.some(other=>alike(other,row))) continue;
      const [picture]=await visible(pictures.all(row.digest));
      if (picture) chosen.push({...row,id:picture.id});
    }
    return chosen.map(({id,score})=>({id,score}));
  }
  return {follow,next,again,save,counts,match,works,drop};
}
