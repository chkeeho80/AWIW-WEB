// A mark that moves only when a picture is added, removed, moved, replaced or its availability changes, or when what a
// production made (film, video, music receipts) is recorded. What production links read from the library is exactly that.
// Background preparation (thumbnails, generation details, search) writes the catalog constantly but leaves this mark alone,
// so the production answer kept in server.mjs is reused while the library is still being prepared.
const WATCHED={
  images:['source_id','relative_path','file','format','signature','availability'],
  sources:['path','status'],
  gallery_director_films:['provenance'],
  gallery_video_generations:['signature','generation'],
  gallery_music_generations:['signature','generation'],
};

export function createGalleryPlacementRevision(db){
  db.exec('CREATE TABLE IF NOT EXISTS gallery_placement_revision(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL); INSERT OR IGNORE INTO gallery_placement_revision VALUES(1,0)');
  // Made fresh at each start, so a change to what is watched takes effect on the next start.
  for(const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'placement_rev_%'").all())db.exec(`DROP TRIGGER IF EXISTS "${name}"`);
  for(const [table,wanted] of Object.entries(WATCHED)){
    if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))continue;
    const have=new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(row=>row.name)),columns=wanted.filter(name=>have.has(name));
    if(!columns.length)continue;
    for(const event of ['INSERT','DELETE','UPDATE']){
      const of=event==='UPDATE'?' OF '+columns.join(','):'';
      const when=event==='UPDATE'?' WHEN '+columns.map(name=>`old.${name} IS NOT new.${name}`).join(' OR '):'';
      db.exec(`CREATE TRIGGER placement_rev_${table}_${event.toLowerCase()} AFTER ${event}${of} ON ${table}${when} BEGIN UPDATE gallery_placement_revision SET revision=revision+1 WHERE id=1; END`);
    }
  }
  const read=db.prepare('SELECT revision FROM gallery_placement_revision WHERE id=1');
  return()=>String(read.get()?.revision??0);
}
