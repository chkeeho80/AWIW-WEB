// A mark for the library table (gallery-table.mjs) that moves only when what the table shows can have changed: which
// pictures there are and their place, size, date, favourite and thumbnail, a source's name or state, or the base model a
// picture is filed under. Search and relation queues, presence checks, thumbnail jobs and every other write to the
// catalog leave it alone, so opening Images after them no longer rebuilds 40,000 rows and the far-tile sheets.
// Triggers also see writes from other connections (the catalog worker). Nothing the person made is rewritten.
import {randomUUID} from 'node:crypto';

const WATCHED={
  images:['id','source_id','file','folder','width','height','modified','favorite','availability','thumbnail_signature','summary','format'],
  sources:['name','path'],
  gallery_search_docs:['base_model','revision'],
  gallery_relation_documents:['relations','revision','metadata_revision'],
};

// Which list a picture stands in (the general list, a canvas, a section, a character) is decided after it is indexed.
// When that changes, the table is told once, so a picture a canvas or a character has claimed leaves the Images list.
export function bumpGalleryTableRevision(db){
  try{db.prepare('UPDATE gallery_table_revision SET revision=revision+1 WHERE id=1').run();}catch{/* no table list made yet */}
}
export function createGalleryTableRevision(db){
  db.exec('CREATE TABLE IF NOT EXISTS gallery_table_revision(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL); INSERT OR IGNORE INTO gallery_table_revision VALUES(1,0)');
  // Its own triggers are made fresh at each start, so a change to what is watched takes effect on the next start. Those of the memory map, which is gone, go too.
  for(const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND (name LIKE 'table_rev_%' OR name LIKE 'placement_rev_%')").all())db.exec(`DROP TRIGGER IF EXISTS "${name}"`);
  db.exec('DROP TABLE IF EXISTS gallery_placement_revision');
  const exists=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"),watched=new Set();
  const columnsOf=table=>new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(row=>row.name));
  // A table made later (a feature that starts after the library) is watched as soon as it exists.
  function watch(){
    for(const [table,wanted] of Object.entries(WATCHED)){
      if(watched.has(table)||!exists.get(table))continue;
      const have=columnsOf(table),columns=wanted.filter(name=>have.has(name));
      for(const event of ['INSERT','DELETE','UPDATE']){
        const of=event==='UPDATE'?' OF '+columns.join(','):'';
        const when=event==='UPDATE'?' WHEN '+columns.map(name=>`old.${name} IS NOT new.${name}`).join(' OR '):'';
        db.exec(`CREATE TRIGGER IF NOT EXISTS table_rev_${table}_${event.toLowerCase()} AFTER ${event}${of} ON ${table}${when} BEGIN UPDATE gallery_table_revision SET revision=revision+1 WHERE id=1; END`);
      }
      // A source scanning and finishing changes its status; the table only hides sources in error.
      if(table==='sources'&&have.has('status'))db.exec("CREATE TRIGGER IF NOT EXISTS table_rev_sources_error AFTER UPDATE OF status ON sources WHEN (old.status='error') IS NOT (new.status='error') BEGIN UPDATE gallery_table_revision SET revision=revision+1 WHERE id=1; END");
      watched.add(table);
    }
  }
  watch();
  // A catalog made anew starts counting from 0 again; its own random mark keeps a list saved for an earlier catalog from being taken for it.
  db.exec('CREATE TABLE IF NOT EXISTS gallery_table_epoch(id INTEGER PRIMARY KEY CHECK(id=1),token TEXT NOT NULL)');
  db.prepare('INSERT OR IGNORE INTO gallery_table_epoch VALUES(1,?)').run(randomUUID());
  const epoch=db.prepare('SELECT token FROM gallery_table_epoch WHERE id=1').get().token;
  const read=db.prepare('SELECT revision FROM gallery_table_revision WHERE id=1');
  return()=>{if(watched.size<Object.keys(WATCHED).length)watch();return epoch+'.'+(read.get()?.revision??0);};
}
