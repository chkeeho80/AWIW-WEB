import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep, isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initializeGallerySchema, openGalleryDatabase } from '../backend/gallery-schema.mjs';
import { createGalleryService } from '../backend/gallery.mjs';

async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), 'awiw-gallery-schema-'));
  t.after(async () => {
    const target = relative(resolve(tmpdir()), resolve(dir));
    assert.ok(target && target !== '..' && !target.startsWith('..' + sep) && !isAbsolute(target));
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
}

function legacyDatabase(dir) {
  const db = new DatabaseSync(join(dir, 'gallery.sqlite3'));
  db.exec(`
    CREATE TABLE sources(id TEXT PRIMARY KEY,path TEXT NOT NULL,path_key TEXT UNIQUE NOT NULL,name TEXT NOT NULL,identity TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'idle',error TEXT NOT NULL DEFAULT '',scan TEXT,last_scan_at TEXT);
    CREATE TABLE images(id TEXT PRIMARY KEY,source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,relative_path TEXT NOT NULL,relative_key TEXT NOT NULL,file TEXT NOT NULL,folder TEXT NOT NULL,format TEXT NOT NULL,size INTEGER NOT NULL,modified TEXT NOT NULL,signature TEXT NOT NULL,availability TEXT NOT NULL DEFAULT 'available',seen_token TEXT NOT NULL,metadata TEXT,metadata_revision INTEGER DEFAULT 0,width INTEGER DEFAULT 0,height INTEGER DEFAULT 0,favorite INTEGER DEFAULT 0,annotation TEXT NOT NULL DEFAULT '{}',UNIQUE(source_id,relative_key));
    CREATE TABLE collections(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,created TEXT NOT NULL);
    CREATE TABLE collection_images(collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,PRIMARY KEY(collection_id,image_id));
    CREATE TABLE gallery_deletion_receipts(operation_id TEXT PRIMARY KEY,image_id TEXT NOT NULL,delete_metadata INTEGER NOT NULL,result TEXT NOT NULL);
    CREATE TABLE gallery_move_receipts(operation_id TEXT PRIMARY KEY,image_id TEXT NOT NULL,result TEXT NOT NULL);
  `);
  db.prepare('INSERT INTO sources(id,path,path_key,name,identity,scan,last_scan_at) VALUES(?,?,?,?,?,?,?)')
    .run('source-preserved', 'offline-originals', 'offline-originals', 'My originals', 'device:inode', '{"added":2}', '2026-01-02T03:04:05Z');
  const insert = db.prepare(`INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token,metadata,metadata_revision,width,height,favorite,annotation)
    VALUES(?,'source-preserved',?,?,?,'','png',64,'2026-01-01T00:00:00Z',?,'scan-preserved',?,4,512,768,?,?)`);
  insert.run('image-cached', 'cached.png', 'cached.png', 'cached.png', 'cached-signature', '{"positive":"Keep this prompt","raw":{"workflow":"original graph"}}', 1, '{"notes":"user note"}');
  insert.run('image-unread', 'unread.png', 'unread.png', 'unread.png', 'unread-signature', null, 0, '{}');
  db.prepare('INSERT INTO collections VALUES(?,?,?)').run('collection-preserved', 'Favorites to revisit', '2026-01-02');
  db.prepare('INSERT INTO collection_images VALUES(?,?)').run('collection-preserved', 'image-cached');
  db.prepare('INSERT INTO gallery_deletion_receipts VALUES(?,?,?,?)').run('delete-preserved', 'gone-image', 0, '{"removed":true}');
  db.prepare('INSERT INTO gallery_move_receipts VALUES(?,?,?)').run('move-preserved', 'image-cached', '{"moved":true}');
  return db;
}

test('fresh Gallery catalog keeps its pragmas, constraints, defaults and covering indexes', async t => {
  const dir = await directory(t), db = openGalleryDatabase(dir);
  try {
    assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    assert.equal(db.prepare('PRAGMA busy_timeout').get().timeout, 5000);
    const indexes = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all().map(row => row.name));
    for (const name of ['images_recent_page', 'images_favorite_count', 'preparation_metadata_queue', 'preparation_thumbnail_queue', 'preparation_progress', 'images_progress_media_availability']) assert.ok(indexes.has(name), name);
    db.prepare('INSERT INTO sources(id,path,path_key,name,identity) VALUES(?,?,?,?,?)').run('s', 'originals', 'originals', 'Originals', 'identity');
    const source = db.prepare('SELECT * FROM sources WHERE id=?').get('s');
    assert.deepEqual([source.status, source.watch_enabled, source.watch_error, source.progress, source.paused], ['idle', 0, '', null, 0]);
    const insert = db.prepare(`INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token) VALUES(?,'s','one.png','one.png','one.png','','png',64,'2026-01-01','sig','scan')`);
    insert.run('one');
    assert.throws(() => insert.run('duplicate'), /UNIQUE constraint failed/);
    const image = db.prepare('SELECT * FROM images').get();
    assert.deepEqual([image.favorite, image.annotation, image.summary, image.metadata_signature, image.thumbnail_signature], [0, '{}', '{}', '', '']);
    db.prepare('INSERT INTO preparation(image_id,source_id,signature) VALUES(?,?,?)').run('one', 's', 'sig');
    db.prepare('DELETE FROM sources WHERE id=?').run('s');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM images').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM preparation').get().n, 0);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { db.close(); }
});

test('legacy additive schema initialization preserves IDs, cached metadata and user records and is repeatable', async t => {
  const dir = await directory(t), legacy = legacyDatabase(dir);
  const before = legacy.prepare('SELECT * FROM images ORDER BY id').all();
  const records = ['sources', 'collections', 'collection_images', 'gallery_deletion_receipts', 'gallery_move_receipts']
    .map(table => [table, legacy.prepare(`SELECT * FROM ${table}`).all()]);
  legacy.close();
  const db = openGalleryDatabase(dir);
  try {
    const after = db.prepare('SELECT * FROM images ORDER BY id').all();
    for (let i = 0; i < before.length; i++) {
      for (const [name, value] of Object.entries(before[i])) assert.equal(after[i][name], value, `${after[i].id}:${name}`);
      assert.equal(after[i].metadata_signature, before[i].metadata ? before[i].signature : '');
      assert.equal(after[i].thumbnail_signature, '');
      assert.equal(after[i].summary, '{}');
    }
    for (const [table, rows] of records) {
      const after = db.prepare(`SELECT * FROM ${table}`).all();
      for (let i = 0; i < rows.length; i++) for (const [name, value] of Object.entries(rows[i])) assert.equal(after[i][name], value, `${table}:${name}`);
    }
    db.exec('CREATE TABLE audit_updates(id TEXT); CREATE TRIGGER audit_image_update AFTER UPDATE ON images BEGIN INSERT INTO audit_updates VALUES(new.id); END;');
    initializeGallerySchema(db);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM audit_updates').get().n, 0, 'Reopening the current catalog does not rewrite cached images');
    assert.deepEqual(db.prepare('SELECT * FROM images ORDER BY id').all(), after);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { db.close(); }
});

test('failed additive migration rolls back schema and cached signatures, closes its connection and can retry', async t => {
  const dir = await directory(t), legacy = legacyDatabase(dir);
  const beforeSchema = legacy.prepare('SELECT type,name,sql FROM sqlite_master ORDER BY name').all();
  const beforeRows = legacy.prepare('SELECT * FROM images ORDER BY id').all();
  legacy.close();
  const expected = new Error('Injected final migration failure'), original = DatabaseSync.prototype.exec;
  let failedConnection;
  const interception = t.mock.method(DatabaseSync.prototype, 'exec', function (sql) {
    if (sql.startsWith('ALTER TABLE images ADD COLUMN thumbnail_signature')) { failedConnection = this; throw expected; }
    return original.call(this, sql);
  });
  assert.throws(() => openGalleryDatabase(dir), error => error === expected);
  assert.throws(() => failedConnection.prepare('SELECT 1'), /database is not open/);
  interception.mock.restore();
  const unchanged = new DatabaseSync(join(dir, 'gallery.sqlite3'));
  try {
    assert.deepEqual(unchanged.prepare('SELECT type,name,sql FROM sqlite_master ORDER BY name').all(), beforeSchema);
    assert.deepEqual(unchanged.prepare('SELECT * FROM images ORDER BY id').all(), beforeRows);
  } finally { unchanged.close(); }
  const retry = openGalleryDatabase(dir);
  try { assert.equal(retry.prepare('SELECT metadata_signature FROM images WHERE id=?').get('image-cached').metadata_signature, 'cached-signature'); }
  finally { retry.close(); }
});

test('thumbnail cache startup failure closes the catalog before workers start and allows a clean retry', async t => {
  const dir = await directory(t), cachePath = join(dir, 'gallery-thumbnails');
  await writeFile(cachePath, 'A file is blocking the cache directory.');
  const original = DatabaseSync.prototype.close, closed = [];
  const interception = t.mock.method(DatabaseSync.prototype, 'close', function () {
    closed.push(this);
    return original.call(this);
  });
  await assert.rejects(createGalleryService({ dataDir: dir }), error => ['EEXIST', 'ENOTDIR'].includes(error.code));
  assert.equal(closed.length, 1);
  assert.throws(() => closed[0].prepare('SELECT 1'), /database is not open/);
  interception.mock.restore();
  await unlink(cachePath);
  const service = await createGalleryService({ dataDir: dir, preparationDelayMs: 60000 });
  try { assert.deepEqual(service.listSources(), []); }
  finally { await service.close(); }
});
