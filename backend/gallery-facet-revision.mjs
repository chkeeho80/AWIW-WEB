import { initializeGalleryOrigins } from './gallery-origins.mjs';
// A classification cache depends on these projections, not on thumbnail jobs,
// waveform progress or unrelated Gallery writes. Triggers also observe writes
// from other connections. No user metadata is rewritten or discarded.
export function createGalleryFacetRevision(db,{readOnly=false}={}) {
  if(!readOnly){
    initializeGalleryOrigins(db);
    db.exec('CREATE TABLE IF NOT EXISTS gallery_facet_revision(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL); INSERT OR IGNORE INTO gallery_facet_revision VALUES(1,0)');
    const dependencies={
      images:['source_id','folder','format','favorite','signature','metadata_signature','metadata_revision'],
      gallery_search_docs:['base_model','revision'],gallery_search_queue:null,
      gallery_relation_documents:['relations','signature','metadata_revision','revision'],gallery_relation_queue:null,
      gallery_presence:null,gallery_production_links:null,
      // A picture placed in a section (a test, the Set studio, earlier work) leaves the general library's counts.
      gallery_origin:null,
      preparation:['signature','metadata_state'],gallery_music_generations:null,
    };
    for(const [table,columns] of Object.entries(dependencies)){
      if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))continue;
      for(const event of ['INSERT','DELETE','UPDATE']){
        const of=event==='UPDATE'&&columns?' OF '+columns.join(','):'';
        const when=event==='UPDATE'&&columns?' WHEN '+columns.map(name=>`old.${name} IS NOT new.${name}`).join(' OR '):'';
        db.exec(`CREATE TRIGGER IF NOT EXISTS facet_${table}_${event.toLowerCase()} AFTER ${event}${of} ON ${table}${when} BEGIN UPDATE gallery_facet_revision SET revision=revision+1 WHERE id=1; END`);
      }
    }
  }
  const statement=db.prepare('SELECT revision FROM gallery_facet_revision WHERE id=1');
  return()=>statement.get()?.revision??0;
}
