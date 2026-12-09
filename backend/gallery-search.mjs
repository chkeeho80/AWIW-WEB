// Derived search data is disposable; images remains the authoritative catalog.
// FTS5 trigrams narrow literal substrings, while instr verifies the normalized
// text (including quotes, percent signs and underscores) without query syntax.
import { galleryMediaTypeSql } from './gallery-media-types.mjs';
import { galleryTagKey, normalizeGalleryTags } from './gallery-tags.mjs';
export const normalizeSearch=value=>String(value??'').normalize('NFKC').toLowerCase().replaceAll('\0','');
export const GALLERY_SEARCH_REVISION=2;
const parse=(text,fallback)=>{try{return JSON.parse(text)??fallback;}catch{return fallback;}};
const scalar=value=>['string','number','boolean'].includes(typeof value)?String(value):'';
const basename=value=>String(value||'').trim().replaceAll('\\','/').split('/').at(-1);
const stem=value=>basename(value).replace(/\.[^.]+$/,'');
const fields=['file','folder','metadata','metadata_revision','metadata_signature','annotation','summary'];

export function createGallerySearch(db){
  db.function('awiw_search_normalize',{deterministic:true},normalizeSearch);
  db.exec(`
    CREATE TABLE IF NOT EXISTS gallery_search_docs(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,document TEXT NOT NULL,base_model TEXT NOT NULL DEFAULT '',references_json TEXT NOT NULL DEFAULT '[]');
    CREATE VIRTUAL TABLE IF NOT EXISTS gallery_search_fts USING fts5(document,content='gallery_search_docs',content_rowid='rowid',tokenize='trigram case_sensitive 1');
    CREATE INDEX IF NOT EXISTS gallery_search_base_model ON gallery_search_docs(base_model,image_id);
    CREATE TABLE IF NOT EXISTS gallery_search_queue(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,state TEXT NOT NULL DEFAULT 'pending',error TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS gallery_search_pending ON gallery_search_queue(state,image_id);
    CREATE TABLE IF NOT EXISTS gallery_search_state(id INTEGER PRIMARY KEY CHECK(id=1),cursor INTEGER NOT NULL DEFAULT 0,complete INTEGER NOT NULL DEFAULT 0);
    INSERT OR IGNORE INTO gallery_search_state(id) VALUES(1);
    CREATE TABLE IF NOT EXISTS gallery_search_references(image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,ordinal INTEGER NOT NULL,kind TEXT NOT NULL,name TEXT NOT NULL,name_stem TEXT NOT NULL,version_id TEXT NOT NULL,model_id TEXT NOT NULL,file_id TEXT NOT NULL,provider INTEGER NOT NULL,PRIMARY KEY(image_id,ordinal));
    CREATE INDEX IF NOT EXISTS gallery_search_reference_name ON gallery_search_references(name,image_id);
    CREATE INDEX IF NOT EXISTS gallery_search_reference_stem ON gallery_search_references(name_stem,image_id);
    CREATE INDEX IF NOT EXISTS gallery_search_reference_version ON gallery_search_references(version_id,image_id);
    CREATE INDEX IF NOT EXISTS gallery_search_reference_kind ON gallery_search_references(kind,image_id);
    CREATE INDEX IF NOT EXISTS gallery_search_reference_provider ON gallery_search_references(provider,image_id);
    CREATE TABLE IF NOT EXISTS gallery_search_hashes(image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,hash TEXT NOT NULL,PRIMARY KEY(image_id,hash));
    CREATE INDEX IF NOT EXISTS gallery_search_hash_value ON gallery_search_hashes(hash,image_id);
    CREATE TABLE IF NOT EXISTS gallery_search_tags(image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,tag TEXT NOT NULL,label TEXT NOT NULL,PRIMARY KEY(image_id,tag));
    CREATE INDEX IF NOT EXISTS gallery_search_tag_value ON gallery_search_tags(tag,image_id);
    CREATE INDEX IF NOT EXISTS images_dimensions ON images(width,height,id);
    CREATE INDEX IF NOT EXISTS images_search_readiness ON images(source_id,folder,format,favorite,id,metadata_signature,signature,metadata_revision);
    CREATE TRIGGER IF NOT EXISTS gallery_search_insert AFTER INSERT ON images BEGIN INSERT OR REPLACE INTO gallery_search_queue(image_id) VALUES(new.id); END;
    CREATE TRIGGER IF NOT EXISTS gallery_search_update AFTER UPDATE OF ${fields.join(',')} ON images WHEN ${fields.map(k=>`old.${k} IS NOT new.${k}`).join(' OR ')} BEGIN INSERT OR REPLACE INTO gallery_search_queue(image_id) VALUES(new.id); END;
    CREATE TRIGGER IF NOT EXISTS gallery_search_fts_insert AFTER INSERT ON gallery_search_docs BEGIN INSERT INTO gallery_search_fts(rowid,document) VALUES(new.rowid,new.document); END;
    CREATE TRIGGER IF NOT EXISTS gallery_search_fts_delete AFTER DELETE ON gallery_search_docs BEGIN INSERT INTO gallery_search_fts(gallery_search_fts,rowid,document) VALUES('delete',old.rowid,old.document); END;
    CREATE TRIGGER IF NOT EXISTS gallery_search_fts_update AFTER UPDATE OF document ON gallery_search_docs WHEN old.document IS NOT new.document BEGIN INSERT INTO gallery_search_fts(gallery_search_fts,rowid,document) VALUES('delete',old.rowid,old.document); INSERT INTO gallery_search_fts(rowid,document) VALUES(new.rowid,new.document); END;
  `);
  if(!db.prepare('PRAGMA table_info(gallery_search_docs)').all().some(c=>c.name==='revision'))db.exec('ALTER TABLE gallery_search_docs ADD COLUMN revision INTEGER NOT NULL DEFAULT 0');
  if(!db.prepare('PRAGMA table_info(gallery_search_state)').all().some(c=>c.name==='revision'))db.exec('ALTER TABLE gallery_search_state ADD COLUMN revision INTEGER NOT NULL DEFAULT 0');
  // Readiness polling needs only identity and state, never the prompt document.
  db.exec('CREATE INDEX IF NOT EXISTS gallery_search_revision_lookup ON gallery_search_docs(image_id,revision); CREATE INDEX IF NOT EXISTS gallery_search_state_lookup ON gallery_search_queue(image_id,state);');
  db.prepare('UPDATE gallery_search_state SET cursor=0,complete=0,revision=? WHERE revision<>?').run(GALLERY_SEARCH_REVISION,GALLERY_SEARCH_REVISION);
  // JSON projection is performed only once when deriving an updated document,
  // never for a search or related-image list. Embedded raw graphs are excluded.
  const read=db.prepare(`SELECT id,file,folder,annotation,summary,
    CASE WHEN json_valid(metadata) THEN json_extract(metadata,'$.positive') END AS positive,
    CASE WHEN json_valid(metadata) THEN json_extract(metadata,'$.negative') END AS negative,
    CASE WHEN json_valid(metadata) THEN json_extract(metadata,'$.parameters') END AS parameters,
    CASE WHEN json_valid(metadata) THEN json_extract(metadata,'$.references') END AS refs,
    CASE WHEN json_valid(metadata) THEN json_extract(metadata,'$.music.settings.style') END AS music_style,
    CASE WHEN json_valid(metadata) THEN json_extract(metadata,'$.music.settings.lyrics') END AS music_lyrics,
    CASE WHEN json_valid(metadata) THEN json_extract(metadata,'$.tags') END AS tags FROM images WHERE id=?`);
  const write=db.prepare(`INSERT INTO gallery_search_docs(image_id,document,base_model,references_json,revision) VALUES(?,?,?,?,${GALLERY_SEARCH_REVISION}) ON CONFLICT(image_id) DO UPDATE SET document=excluded.document,base_model=excluded.base_model,references_json=excluded.references_json,revision=excluded.revision`);
  const addRef=db.prepare('INSERT INTO gallery_search_references VALUES(?,?,?,?,?,?,?,?,?)');
  const addHash=db.prepare('INSERT OR IGNORE INTO gallery_search_hashes VALUES(?,?)');
  const addTag=db.prepare('INSERT INTO gallery_search_tags(image_id,tag,label) VALUES(?,?,?)');
  function update(id){
    const r=read.get(id);if(!r)return;
    const annotation=parse(r.annotation,{}),summary=parse(r.summary,{}),references=parse(r.refs,[]),parameters=parse(r.parameters,[]),tags=parse(r.tags,[]);
    const values=[r.file,r.folder,r.positive,r.negative,annotation.positive,annotation.negative,annotation.notes,annotation.title,summary.modelName,summary.baseModel,summary.audio?.title,summary.audio?.artist,summary.audio?.album,r.music_style,r.music_lyrics];
    for(const tag of Array.isArray(tags)?tags:[])values.push(scalar(tag));
    const tagLabels=normalizeGalleryTags([...normalizeGalleryTags(annotation.tags),...normalizeGalleryTags(tags)]);
    values.push(...tagLabels);
    for(const p of Array.isArray(parameters)?parameters:[])values.push(scalar(p?.label),scalar(p?.value));
    const refs=Array.isArray(references)?references.slice(0,200):[];
    for(const ref of refs){for(const k of ['kind','name','air','hash','algorithm','versionId','modelId','fileId','url'])values.push(scalar(ref?.[k]));for(const h of Array.isArray(ref?.hashes)?ref.hashes:[])values.push(scalar(h?.algorithm),scalar(h?.digest));}
    const document=[...new Set(values.map(scalar).filter(Boolean))].map(normalizeSearch).join('\n');
    db.exec('SAVEPOINT gallery_search_write');
    try{
      write.run(id,document,normalizeSearch(summary.baseModel),JSON.stringify(Array.isArray(references)?references:[]));
      db.prepare('DELETE FROM gallery_search_references WHERE image_id=?').run(id);db.prepare('DELETE FROM gallery_search_hashes WHERE image_id=?').run(id);
      db.prepare('DELETE FROM gallery_search_tags WHERE image_id=?').run(id);
      for(const label of tagLabels)addTag.run(id,galleryTagKey(label),label);
      for(const [ordinal,ref]of refs.entries()){
        const air=String(ref?.air||''),url=String(ref?.url||''),match=air.match(/^urn:air:[^:]+:[^:]+:civitai:(\d+)@(\d+)/i);
        const version=String(ref?.versionId||match?.[2]||''),model=String(ref?.modelId||match?.[1]||'');
        addRef.run(id,ordinal,normalizeSearch(ref?.kind),normalizeSearch(basename(ref?.name)),normalizeSearch(stem(ref?.name)),version,model,String(ref?.fileId||''),air||url||version||model?1:0);
        for(const h of [ref?.hash,...(Array.isArray(ref?.hashes)?ref.hashes.map(h=>h?.digest||h?.hash):[])])if(typeof h==='string'&&h)addHash.run(id,normalizeSearch(h.trim()));
      }
      db.prepare('DELETE FROM gallery_search_queue WHERE image_id=?').run(id);db.exec('RELEASE gallery_search_write');
    }catch(error){db.exec('ROLLBACK TO gallery_search_write; RELEASE gallery_search_write');throw error;}
  }
  function backfill(){
    const state=db.prepare('SELECT * FROM gallery_search_state WHERE id=1').get();if(state.complete)return false;
    const rows=db.prepare('SELECT rowid,id FROM images WHERE rowid>? ORDER BY rowid LIMIT 64').all(state.cursor);
    db.exec('SAVEPOINT gallery_search_backfill');try{
      const queue=db.prepare('INSERT OR IGNORE INTO gallery_search_queue(image_id) SELECT ? WHERE NOT EXISTS(SELECT 1 FROM gallery_search_docs WHERE image_id=? AND revision=?)');
      for(const r of rows)queue.run(r.id,r.id,GALLERY_SEARCH_REVISION);
      db.prepare('UPDATE gallery_search_state SET cursor=?,complete=? WHERE id=1').run(rows.at(-1)?.rowid||state.cursor,rows.length<64?1:0);
      db.exec('RELEASE gallery_search_backfill');
    }catch(error){db.exec('ROLLBACK TO gallery_search_backfill; RELEASE gallery_search_backfill');throw error;}
    return rows.length>0;
  }
  function step({includePaused=false}={}){
    const backfilled=backfill(),changed=new Set(),start=performance.now();let processed=0;
    // Each iteration returns to the event loop after at most eight documents.
    // Match the pending index order. Ordering by queue rowid would sort/join
    // every remaining item before each eight-row batch, making initial indexing
    // quadratic. Group writes into one short commit, with per-row savepoints
    // preserving the last good document when an individual projection fails.
    const rows=db.prepare(`SELECT q.image_id,i.source_id FROM gallery_search_queue q JOIN images i ON i.id=q.image_id JOIN sources s ON s.id=i.source_id WHERE q.state='pending' ${includePaused?'':'AND s.paused=0'} ORDER BY q.image_id LIMIT 8`).all();
    if(rows.length){db.exec('SAVEPOINT gallery_search_batch');try{
      for(const r of rows){try{update(r.image_id);}catch(error){db.prepare("UPDATE gallery_search_queue SET state='failed',error=? WHERE image_id=?").run(String(error.message).slice(0,1024),r.image_id);}changed.add(r.source_id);processed++;if(performance.now()-start>=12)break;}
      db.exec('RELEASE gallery_search_batch');
    }catch(error){db.exec('ROLLBACK TO gallery_search_batch; RELEASE gallery_search_batch');throw error;}}
    return{more:backfilled||processed>0,sources:[...changed]};
  }
  function counts(where='',args=[]){
    // SQLite otherwise prefers the unique image_id lookup followed by a heap
    // read for each document. Pin the small covering indexes for this aggregate.
    const r=db.prepare(`SELECT COUNT(*) AS total,SUM(d.revision=${GALLERY_SEARCH_REVISION} AND q.image_id IS NULL) AS completed,SUM(q.state='failed') AS failed FROM images i LEFT JOIN gallery_search_docs d INDEXED BY gallery_search_revision_lookup ON d.image_id=i.id LEFT JOIN gallery_search_queue q INDEXED BY gallery_search_state_lookup ON q.image_id=i.id ${where}`).get(...args);
    return{total:r.total,completed:r.completed||0,pending:r.total-(r.completed||0)-(r.failed||0),failed:r.failed||0};
  }
  function countsByMedia(sourceId){
    const rows=db.prepare(`SELECT ${galleryMediaTypeSql('i.')} AS mediaType,COUNT(*) AS total,
      SUM(d.revision=${GALLERY_SEARCH_REVISION} AND q.image_id IS NULL) AS completed,SUM(q.state='failed') AS failed
      FROM images i INDEXED BY images_search_readiness LEFT JOIN gallery_search_docs d INDEXED BY gallery_search_revision_lookup ON d.image_id=i.id
      LEFT JOIN gallery_search_queue q INDEXED BY gallery_search_state_lookup ON q.image_id=i.id WHERE i.source_id=? GROUP BY mediaType`).all(sourceId);
    return Object.fromEntries(rows.map(row=>{const completed=row.completed||0,failed=row.failed||0;return[row.mediaType,{total:row.total,completed,failed,pending:row.total-completed-failed}];}));
  }
  function retry(sourceId){db.prepare("UPDATE gallery_search_queue SET state='pending',error='' WHERE image_id IN(SELECT id FROM images WHERE source_id=?)").run(sourceId);}
  function query(value){
    const term=normalizeSearch(String(value).slice(0,512));
    if(!term)return{sql:'1',args:[]};
    // A quoted MATCH phrase gives punctuation literal meaning. A compact-text
    // instr check retains exact substring semantics after the trigram prefilter.
    const indexed=Array.from(term).length>=3;
    const sql=indexed?'SELECT d.image_id FROM gallery_search_fts f JOIN gallery_search_docs d ON d.rowid=f.rowid WHERE gallery_search_fts MATCH ? AND instr(d.document,?)>0':'SELECT d.image_id FROM gallery_search_docs d WHERE instr(d.document,?)>0';
    const args=indexed?['"'+term.replaceAll('"','""')+'"',term]:[term];
    // Newly discovered filenames can be found before their richer document is
    // prepared. Existing documents remain a stable searchable snapshot.
    const unindexed=`SELECT j.id FROM gallery_search_queue q JOIN images j ON j.id=q.image_id LEFT JOIN gallery_search_docs d ON d.image_id=j.id WHERE d.image_id IS NULL AND instr(awiw_search_normalize(j.file||char(10)||j.folder),?)>0`;
    const state=db.prepare('SELECT cursor,complete FROM gallery_search_state WHERE id=1').get();
    const pendingMigration=state.complete?'':` UNION SELECT j.id FROM images j WHERE j.rowid>? AND NOT EXISTS(SELECT 1 FROM gallery_search_docs d WHERE d.image_id=j.id) AND instr(awiw_search_normalize(j.file||char(10)||j.folder),?)>0`;
    return{sql:`i.id IN (${sql} UNION ${unindexed}${pendingMigration})`,args:[...args,term,...(state.complete?[]:[state.cursor,term])]};
  }
  function candidates(model){
    const names=[...new Set([model.file,model.name].filter(Boolean).map(v=>normalizeSearch(basename(v))))],stems=names.map(stem);
    const hashes=new Set((model.hashes||[]).filter(h=>!h.status||h.status==='ready').map(h=>normalizeSearch(h.digest?.trim())));
    if(model.hash)hashes.add(normalizeSearch(model.hash));
    // Short hash references are candidates only. Evidence validation below the
    // SQL prefilter still determines whether a match is trusted or ambiguous.
    for(const h of [...hashes])if(h.length>=64){hashes.add(h.slice(0,10));hashes.add(h.slice(0,12));}
    const parts=['SELECT image_id FROM gallery_search_references WHERE provider=1'],args=[];
    if(names.length){parts.push(`SELECT image_id FROM gallery_search_references WHERE name IN (${names.map(()=>'?').join(',')}) OR name_stem IN (${stems.map(()=>'?').join(',')})`);args.push(...names,...stems);}
    if(hashes.size){parts.push(`SELECT image_id FROM gallery_search_hashes WHERE hash IN (${[...hashes].map(()=>'?').join(',')})`);args.push(...hashes);}
    // Pending rows may have new references that are not published yet. Select
    // these conservatively; the caller projects only refs from cached metadata.
    parts.push('SELECT image_id FROM gallery_search_queue');
    const state=db.prepare('SELECT cursor,complete FROM gallery_search_state WHERE id=1').get();
    if(!state.complete){parts.push('SELECT id FROM images WHERE rowid>? AND NOT EXISTS(SELECT 1 FROM gallery_search_docs d WHERE d.image_id=images.id)');args.push(state.cursor);}
    return{sql:parts.join(' UNION '),args};
  }
  return{update,step,counts,countsByMedia,retry,query,candidates};
}
