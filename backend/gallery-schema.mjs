import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { initializeGalleryProductionLinks } from './gallery-production-links.mjs';
import { initializeGalleryOrigins } from './gallery-origins.mjs';

// The catalog owns persisted source/image records. Search, presence, relations
// and preparation issues keep their derived schemas in their existing modules.
export function initializeGallerySchema(db) {
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  // A failed additive migration must not leave only some columns installed.
  db.exec('SAVEPOINT gallery_schema_initialize');
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY,path TEXT NOT NULL,path_key TEXT UNIQUE NOT NULL,name TEXT NOT NULL,identity TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'idle',error TEXT NOT NULL DEFAULT '',scan TEXT,last_scan_at TEXT);
      CREATE TABLE IF NOT EXISTS images(id TEXT PRIMARY KEY,source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,relative_path TEXT NOT NULL,relative_key TEXT NOT NULL,file TEXT NOT NULL,folder TEXT NOT NULL,format TEXT NOT NULL,size INTEGER NOT NULL,modified TEXT NOT NULL,signature TEXT NOT NULL,availability TEXT NOT NULL DEFAULT 'available',seen_token TEXT NOT NULL,metadata TEXT,metadata_revision INTEGER DEFAULT 0,width INTEGER DEFAULT 0,height INTEGER DEFAULT 0,favorite INTEGER DEFAULT 0,annotation TEXT NOT NULL DEFAULT '{}',UNIQUE(source_id,relative_key));
      CREATE INDEX IF NOT EXISTS images_source ON images(source_id,folder);
      CREATE INDEX IF NOT EXISTS images_modified ON images(modified);
      CREATE INDEX IF NOT EXISTS images_recent_page ON images(modified DESC,id ASC);
      CREATE INDEX IF NOT EXISTS images_favorite_count ON images(favorite);
      CREATE TABLE IF NOT EXISTS collections(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS collection_images(collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,PRIMARY KEY(collection_id,image_id));
      CREATE TABLE IF NOT EXISTS preparation(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,signature TEXT NOT NULL,metadata_state TEXT NOT NULL DEFAULT 'pending',thumbnail_state TEXT NOT NULL DEFAULT 'pending',error TEXT NOT NULL DEFAULT '');
      CREATE TABLE IF NOT EXISTS gallery_deletion_receipts(operation_id TEXT PRIMARY KEY,image_id TEXT NOT NULL,delete_metadata INTEGER NOT NULL,result TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS gallery_move_receipts(operation_id TEXT PRIMARY KEY,image_id TEXT NOT NULL,result TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS preparation_pending ON preparation(metadata_state,thumbnail_state,source_id);
      CREATE INDEX IF NOT EXISTS preparation_thumbnails ON preparation(thumbnail_state,source_id);
      CREATE INDEX IF NOT EXISTS preparation_source ON preparation(source_id);
      CREATE INDEX IF NOT EXISTS preparation_metadata_queue ON preparation(source_id,metadata_state);
      CREATE INDEX IF NOT EXISTS preparation_thumbnail_queue ON preparation(source_id,thumbnail_state);
      CREATE INDEX IF NOT EXISTS preparation_progress ON preparation(source_id,metadata_state,thumbnail_state,image_id);
      CREATE INDEX IF NOT EXISTS images_progress_availability ON images(id,availability);`);
    db.exec('CREATE INDEX IF NOT EXISTS images_progress_media_availability ON images(id,availability,format)');
    const sourceColumns = new Set(db.prepare('PRAGMA table_info(sources)').all().map(column => column.name));
    if (!sourceColumns.has('watch_enabled')) db.exec('ALTER TABLE sources ADD COLUMN watch_enabled INTEGER NOT NULL DEFAULT 0');
    if (!sourceColumns.has('watch_error')) db.exec("ALTER TABLE sources ADD COLUMN watch_error TEXT NOT NULL DEFAULT ''");
    if (!sourceColumns.has('progress')) db.exec('ALTER TABLE sources ADD COLUMN progress TEXT');
    if (!sourceColumns.has('paused')) db.exec('ALTER TABLE sources ADD COLUMN paused INTEGER NOT NULL DEFAULT 0');
    const imageColumns = new Set(db.prepare('PRAGMA table_info(images)').all().map(column => column.name));
    if (!imageColumns.has('summary')) db.exec("ALTER TABLE images ADD COLUMN summary TEXT NOT NULL DEFAULT '{}'");
    if (!imageColumns.has('metadata_signature')) db.exec("ALTER TABLE images ADD COLUMN metadata_signature TEXT NOT NULL DEFAULT ''; UPDATE images SET metadata_signature=signature WHERE metadata IS NOT NULL");
    if (!imageColumns.has('thumbnail_signature')) db.exec("ALTER TABLE images ADD COLUMN thumbnail_signature TEXT NOT NULL DEFAULT ''");
    initializeGalleryProductionLinks(db); initializeGalleryOrigins(db);
    db.exec('RELEASE gallery_schema_initialize');
  } catch (cause) {
    try { db.exec('ROLLBACK TO gallery_schema_initialize; RELEASE gallery_schema_initialize'); }
    catch (error) { throw new AggregateError([cause, error], 'Gallery schema initialization and rollback failed.', { cause }); }
    throw cause;
  }
}

export function openGalleryDatabase(dataDir) {
  const db = new DatabaseSync(path.join(dataDir, 'gallery.sqlite3'));
  try {
    initializeGallerySchema(db);
    return db;
  } catch (cause) {
    try { db.close(); }
    catch (error) { throw new AggregateError([cause, error], 'Gallery database initialization and cleanup failed.', { cause }); }
    throw cause;
  }
}
