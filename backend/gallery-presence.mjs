// Small, disposable projections for Gallery presence filters. The original
// cached metadata can contain megabytes of graph data: project it on changes
// or once during the yielding backfill, never inside a filtered list query.
export function createGalleryPresence(db,{metadataRevisionSql}){
  const state=`CASE WHEN json_valid(summary) THEN CASE json_extract(summary,'$.metadataStatus') WHEN 'available' THEN 1 WHEN 'not_found' THEN 2 ELSE 0 END ELSE 0 END`;
  const flag=(name,jsonPath,type)=>`CASE WHEN (${state})<>0 THEN CASE WHEN json_valid(summary) AND json_type(summary,'$.${name}') IN ('true','false') THEN json_extract(summary,'$.${name}') WHEN json_valid(metadata) THEN COALESCE(json_type(metadata,'$.${jsonPath}')='${type}',0) ELSE NULL END ELSE NULL END`;
  const projection=`${state},${flag('hasWorkflow','workflow.nodes','array')},${flag('hasPromptGraph','promptGraph','object')}`;
  db.exec(`
    CREATE TABLE IF NOT EXISTS gallery_presence(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,metadata_state INTEGER NOT NULL,has_workflow INTEGER,has_prompt_graph INTEGER);
    CREATE INDEX IF NOT EXISTS gallery_presence_metadata ON gallery_presence(metadata_state,image_id);
    CREATE INDEX IF NOT EXISTS gallery_presence_workflow ON gallery_presence(has_workflow,has_prompt_graph,image_id);
    CREATE INDEX IF NOT EXISTS gallery_presence_graph ON gallery_presence(has_prompt_graph,image_id);
    CREATE INDEX IF NOT EXISTS images_presence_catalog ON images(id,source_id,folder,format,favorite,width,height,modified,file COLLATE NOCASE,size);
    CREATE TABLE IF NOT EXISTS gallery_presence_backfill(id INTEGER PRIMARY KEY CHECK(id=1),cursor INTEGER NOT NULL DEFAULT 0,complete INTEGER NOT NULL DEFAULT 0);
    INSERT OR IGNORE INTO gallery_presence_backfill(id) VALUES(1);
    CREATE TRIGGER IF NOT EXISTS gallery_presence_insert AFTER INSERT ON images BEGIN
      INSERT OR REPLACE INTO gallery_presence SELECT id,${projection} FROM images WHERE id=new.id;
    END;
    CREATE TRIGGER IF NOT EXISTS gallery_presence_update AFTER UPDATE OF summary,metadata ON images WHEN old.summary IS NOT new.summary OR old.metadata IS NOT new.metadata BEGIN
      INSERT OR REPLACE INTO gallery_presence SELECT id,${projection} FROM images WHERE id=new.id;
    END;
  `);
  const derive=db.prepare(`INSERT OR IGNORE INTO gallery_presence SELECT id,${projection} FROM images WHERE id=?`);
  function step(){
    const progress=db.prepare('SELECT cursor,complete FROM gallery_presence_backfill WHERE id=1').get();
    if(progress.complete)return{more:false};
    // Short transactions keep startup and foreground navigation responsive.
    // Paused sources are safe here: this only reads their existing cache.
    const rows=db.prepare('SELECT rowid,id FROM images WHERE rowid>? ORDER BY rowid LIMIT 32').all(progress.cursor);
    const started=performance.now();let cursor=progress.cursor,processed=0;
    db.exec('SAVEPOINT gallery_presence_backfill_batch');
    try{
      for(const row of rows){derive.run(row.id);cursor=row.rowid;processed++;if(performance.now()-started>=12)break;}
      const complete=processed===rows.length&&rows.length<32;
      db.prepare('UPDATE gallery_presence_backfill SET cursor=?,complete=? WHERE id=1').run(cursor,complete?1:0);
      db.exec('RELEASE gallery_presence_backfill_batch');
      return{more:!complete};
    }catch(error){db.exec('ROLLBACK TO gallery_presence_backfill_batch; RELEASE gallery_presence_backfill_batch');throw error;}
  }
  function pending(where='',args=[]){
    if(db.prepare('SELECT complete FROM gallery_presence_backfill WHERE id=1').get().complete)return 0;
    return db.prepare(`SELECT COUNT(*) AS n FROM images i LEFT JOIN gallery_presence gp ON gp.image_id=i.id WHERE gp.image_id IS NULL ${where?'AND '+where:''}`).get(...args).n;
  }
  return{step,pending,query:createGalleryPresenceQuery(metadataRevisionSql)};
}

export function createGalleryPresenceQuery(metadataRevisionSql){
  // Signature/revision live after the potentially huge metadata column in the
  // images record. Checking them on the outer row causes thousands of overflow
  // reads. All readiness checks must stay inside this narrow covering index.
  const current=`ci.metadata_signature<>'' AND ci.metadata_signature=ci.signature AND COALESCE(ci.metadata_revision,0)=${metadataRevisionSql('ci.')} AND NOT EXISTS(SELECT 1 FROM preparation fp INDEXED BY preparation_image_status WHERE fp.image_id=ci.id AND fp.signature=ci.signature AND fp.metadata_state IN ('failed','skipped'))`;
  const known=condition=>`i.id IN(SELECT ci.id FROM images ci INDEXED BY images_search_readiness WHERE ${current} AND ci.id IN(SELECT image_id FROM gallery_presence WHERE ${condition}))`;
  function query(kind,value){
    if(value==null||value===''||value==='all')return null;
    const choices=kind==='metadata'?{
      present:known('metadata_state=1'),absent:known('metadata_state=2'),unknown:`NOT (${known('metadata_state IN (1,2)')})`
    }:{
      present:known('has_workflow=1'),graph:known('has_prompt_graph=1'),absent:known('has_workflow=0 AND has_prompt_graph=0'),
      unknown:`NOT (${known('has_workflow IS NOT NULL AND has_prompt_graph IS NOT NULL')})`
    };
    if(!Object.hasOwn(choices,value))throw Object.assign(new Error(`Choose a valid ${kind} presence filter.`),{statusCode:400});
    return choices[value];
  }
  return query;
}
