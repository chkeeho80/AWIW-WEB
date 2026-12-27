import { createHash } from 'node:crypto';
import { eligibleImage } from './reminique-asset-maintenance.mjs';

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

const eligible=` FROM catalog.images i JOIN catalog.sources s ON s.id=i.source_id WHERE ${eligibleImage}`;
const words="substr(json_extract(i.metadata,'$.positive'),1,4000)";
const version="i.signature||':'||i.metadata_revision";
const joined=eligible.replace(' WHERE ',' JOIN prompt_asset p ON p.asset=i.id WHERE ')+` AND p.revision=${version}`;
// Measured on 2026-12-27 with Korean requests against English prompts: right
// answers score 0.5 to 0.7, a scene that was never made stays under 0.5.
// Offering something unasked needs more certainty than answering a search.
const least={offer:0.5,search:0.42},gap=0.1,same=0.96;

export function setupPromptIndex(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS prompt_asset(asset TEXT PRIMARY KEY,revision TEXT NOT NULL,digest TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS prompt_asset_digest ON prompt_asset(digest);
    CREATE TABLE IF NOT EXISTS prompt_vector(model TEXT NOT NULL,digest TEXT NOT NULL,vector BLOB NOT NULL,
      PRIMARY KEY(model,digest));`);
}

export function promptIndex({writer,reader}) {
  let loaded,catalog,waiting,pass;
  const ready=reader.prepare("SELECT count(*) AS n FROM pragma_table_info('images','catalog') WHERE name IN ('metadata','metadata_revision')").get().n===2;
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
  const closest=(model,query,offer)=>vectors(model).map(row=>({...row,score:near(row.vector,query)}))
    .filter(row=>row.score>=least[offer?'offer':'search']).sort((a,b)=>b.score-a.score);
  // Every picture of the texts close enough to be offered, for telling apart
  // what they were made with. Texts that say nearly the same thing are one.
  async function works(model,query,{capacity,visible}) {
    if (!ready) return [];
    const scored=closest(model,query,true),chosen=[];
    for (const row of scored) {
      if (row.score<scored[0].score-gap) break;
      const alike=chosen.find(other=>near(other.vector,row.vector)>=same);
      if (alike) alike.digests.push(row.digest);
      else if (chosen.length<capacity) chosen.push({...row,digests:[row.digest]});
    }
    const pictures=reader.prepare(`SELECT i.id,i.signature AS revision,1 AS managed ${joined}
      AND p.digest IN (SELECT value FROM json_each(?)) ORDER BY i.favorite DESC,i.modified DESC LIMIT 200`);
    const found=[];
    for (const {score,digests} of chosen) {
      const rows=await visible(pictures.all(JSON.stringify(digests)));
      if (rows.length) found.push({score,pictures:rows.map(({id,revision})=>({id,revision}))});
    }
    return found;
  }
  // One picture stands for each text, and texts that say nearly the same
  // thing count once, so a list shows different works.
  async function match(model,query,{capacity,visible,groups,offer=false}) {
    if (!ready) return [];
    const scored=closest(model,query,offer);
    const pictures=reader.prepare(`SELECT i.id,i.signature AS revision,1 AS managed ${joined}
      AND p.digest=? ORDER BY i.favorite DESC,i.modified DESC LIMIT 24`);
    const chosen=[],roots=new Set();
    for (const row of scored) {
      if (chosen.length===capacity || row.score<scored[0].score-gap) break;
      if (chosen.some(other=>near(other.vector,row.vector)>=same)) continue;
      const picture=(await visible(pictures.all(row.digest))).find(({id})=>!roots.has(groups?.get(id)??id));
      if (!picture) continue;
      roots.add(groups?.get(picture.id)??picture.id);
      chosen.push({id:picture.id,revision:picture.revision,score:row.score,vector:row.vector});
    }
    return chosen.map(({id,revision,score})=>({id,revision,score}));
  }
  return {follow,next,again,save,counts,match,works,drop};
}
