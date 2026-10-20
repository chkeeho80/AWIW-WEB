import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initializeGallerySchema } from '../backend/gallery-schema.mjs';
import { createGalleryQueries } from '../backend/gallery-queries.mjs';
import { createGallerySearch } from '../backend/gallery-search.mjs';
import { createGalleryPresence } from '../backend/gallery-presence.mjs';
import { createGalleryPreparationIssues } from '../backend/gallery-preparation-issues.mjs';
import { galleryMetadataRevision, galleryMetadataRevisionSql, normalizeGeneration } from '../backend/gallery-metadata.mjs';
import { workflowPresence } from '../backend/gallery-records.mjs';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  initializeGallerySchema(db);
  const searchIndex = createGallerySearch(db);
  const presenceIndex = createGalleryPresence(db, { metadataRevisionSql: galleryMetadataRevisionSql });
  createGalleryPreparationIssues(db);
  const scanning = new Set(), watching = new Set();
  const queries = createGalleryQueries({ db, searchIndex, presenceIndex, isScanning: id => scanning.has(id), isWatching: id => watching.has(id) });
  const source = db.prepare("INSERT INTO sources(id,path,path_key,name,identity,status,progress) VALUES(?,?,?,?,'fixture','ready',?)");
  const progress = { status: 'running', phase: 'preparing', current: '', media: {
    image: { status: 'complete', phase: 'complete', total: 1 },
    video: { status: 'complete', phase: 'complete', total: 1 },
    audio: { status: 'running', phase: 'preparing', total: 1 },
  } };
  for (const id of ['first', 'second']) source.run(id, '/unused/' + id, '/unused/' + id, id, JSON.stringify(progress));
  const insert = db.prepare(`INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token,metadata,metadata_revision,metadata_signature,thumbnail_signature,summary,width,height,favorite,availability)
    VALUES(?,?,?,?,?,?,?,?,?,'stable','',?,?,'stable','stable',?,512,768,?,?)`);
  const prepare = db.prepare("INSERT INTO preparation(image_id,source_id,signature,metadata_state,thumbnail_state) VALUES(?,?,'stable',?,'ready')");
  function add(id, { sourceId = 'first', folder = '', format = 'png', size = 100, modified = '2026-01-01', favorite = false, availability = 'available', preparation = 'ready', metadata = normalizeGeneration({}) } = {}) {
    const file = id + '.' + format, relative = path.join(folder, file);
    const summary = { metadataStatus: metadata.status, ...workflowPresence(metadata) };
    insert.run(id, sourceId, relative, relative.toLowerCase(), file, folder, format, size, modified, JSON.stringify(metadata), galleryMetadataRevision(format), JSON.stringify(summary), Number(favorite), availability);
    prepare.run(id, sourceId, preparation);
  }
  function drain() {
    while (searchIndex.step({ includePaused: true }).more) { /* Fixture projection only. */ }
    while (presenceIndex.step().more) { /* Fixture projection only. */ }
  }
  return { db, queries, scanning, watching, add, drain };
}

for(const [mediaType,format] of [['image','png'],['video','mp4'],['audio','flac']])test(`${mediaType} file status filters the complete catalog before paging and combines with folder, search, favorites and collection`,t=>{
  const f=fixture(t);
  for(let index=0;index<70;index++)f.add('a-available-'+index.toString().padStart(2,'0'),{format,folder:'album',favorite:true});
  for(let index=0;index<65;index++)f.add('z-missing-'+index.toString().padStart(2,'0'),{format,folder:index===64?path.join('album','nested'):'album',favorite:true,availability:'missing'});
  f.add('other-source-missing',{format,sourceId:'second',availability:'missing'});
  f.add('other-folder-missing',{format,folder:'other',availability:'missing'});
  f.add('wrong-media-missing',{format:mediaType==='image'?'mp4':'png',folder:'album',availability:'missing'});
  f.db.exec("INSERT INTO collections VALUES('picked','Picked files','2026-01-01'); INSERT INTO collection_images SELECT 'picked',id FROM images WHERE id LIKE 'z-missing-%'");
  f.drain();const before=f.db.prepare('SELECT total_changes() AS n').get().n;
  const query={mediaType,availability:'missing',sourceId:'first',folder:'album',q:'z-missing',favorite:'true',collectionId:'picked',format,sort:'name'};
  const first=f.queries.listImages({...query,limit:60}),second=f.queries.listImages({...query,limit:60,offset:60});
  assert.equal(first.total,65);assert.equal(first.items.length,60);assert.equal(second.total,65);assert.equal(second.items.length,5);
  const items=[...first.items,...second.items];assert.equal(new Set(items.map(item=>item.id)).size,65);
  assert.equal(items.every(item=>item.mediaType===mediaType&&item.availability==='missing'),true);
  assert.equal(items.at(-1).folder,path.join('album','nested'));
  assert.equal(f.queries.listImages({mediaType,availability:'available'}).total,70);
  assert.equal(f.queries.listImages({mediaType,availability:'all'}).total,137);
  assert.equal(f.queries.listImages({mediaType}).total,137);
  assert.equal(f.db.prepare('SELECT total_changes() AS n').get().n,before,'Filtering only reads saved catalog state');
});

test('file status matches the shared visible availability and keeps unavailable folders in All rather than Missing or Available',t=>{
  const f=fixture(t);f.add('ready');f.add('missing',{availability:'missing'});
  f.add('unverified-present',{sourceId:'second'});f.add('unverified-missing',{sourceId:'second',availability:'missing'});f.drain();
  f.db.exec("UPDATE sources SET status='error' WHERE id='second'");
  const ids=query=>f.queries.listImages(query).items.map(item=>item.id).sort();
  assert.deepEqual(ids({availability:'available'}),['ready']);assert.deepEqual(ids({availability:'missing'}),['missing']);
  assert.equal(f.queries.listImages({availability:'all'}).items.filter(item=>item.availability==='unverified').length,2);
  f.db.exec("UPDATE sources SET status='paused' WHERE id='second'");
  assert.deepEqual(ids({availability:'available'}),['ready','unverified-present']);assert.deepEqual(ids({availability:'missing'}),['missing','unverified-missing']);
  for(const availability of [null,'unknown','unverified','available OR 1=1',false,{},[]])assert.throws(()=>f.queries.listImages({availability}),{statusCode:400});
});

test('Gallery read port scopes sources, collections and saved-media pages without writes or filesystem access', t => {
  const f = fixture(t);
  const workflow = normalizeGeneration({ workflow: JSON.stringify({ nodes: [{ id: 1, type: 'SaveImage' }] }) });
  f.add('picture', { metadata: workflow, folder: 'album', favorite: true });
  f.add('movie', { format: 'mp4', folder: 'album' });
  f.add('song', { format: 'flac', folder: 'tracks' });
  f.db.exec("INSERT INTO collections VALUES('collection','All media','2026-01-01'); INSERT INTO collection_images SELECT 'collection',id FROM images");
  f.drain();
  f.watching.add('first');
  const before = f.db.prepare('SELECT total_changes() AS n').get().n;
  for (const mediaType of ['image', 'video', 'audio']) {
    assert.equal(f.queries.listSources({ mediaType })[0].count, 1);
    assert.equal(f.queries.listSources({ mediaType })[0].watching, true);
    assert.equal(f.queries.listCollections({ mediaType })[0].count, 1);
    const page = f.queries.listImages({ mediaType, collectionId: 'collection' });
    assert.equal(page.total, 1);
    assert.equal(page.items[0].mediaType, mediaType);
    assert.equal(page.searchIndex.partial, false);
  }
  assert.equal(f.queries.listSources()[0].count, 3);
  assert.equal(f.queries.listCollections()[0].count, 3);
  const page = f.queries.listImages({ mediaType: 'image', sourceId: 'first' });
  assert.equal(page.favorites, 1);
  assert.equal(page.items[0].hasWorkflow, true);
  assert.equal(page.items[0].cacheState, 'ready');
  assert.equal(f.queries.listSources({ mediaType: 'image' })[0].progress.status, 'complete');
  f.scanning.add('first');
  assert.equal(f.queries.listSources({ mediaType: 'image' })[0].progress.scanScope, 'shared');
  assert.equal(f.db.prepare('SELECT total_changes() AS n').get().n, before, 'The read port must not prepare originals or update the catalog.');
});

test('Gallery folder facets retain media-scoped caches and refresh after explicit worker invalidation', t => {
  const f = fixture(t);
  f.add('picture', { folder: 'album' });
  f.add('movie', { format: 'mp4', folder: 'videos' });
  const images = f.queries.listImages({ mediaType: 'image' }).folders;
  assert.deepEqual(images.map(folder => [folder.folder, folder.count]), [['album', 1]]);
  assert.deepEqual(f.queries.listImages({ mediaType: 'video' }).folders.map(folder => [folder.folder, folder.count]), [['videos', 1]]);
  f.db.exec("UPDATE images SET folder='moved' WHERE id='picture'");
  f.queries.invalidateFolders();
  assert.deepEqual(f.queries.listImages({ mediaType: 'image' }).folders.map(folder => [folder.folder, folder.count]), [['moved', 1]]);
  f.db.exec("DELETE FROM sources WHERE id='first'");
  f.queries.invalidateFolders();
  assert.equal(f.queries.listImages().folders.length, 0);
  assert.equal(f.queries.listImages({ mediaType: 'video' }).folders.length, 0);
});

test('Gallery folder modification aggregates use media-scoped original file dates and refresh without writes', t => {
  const f = fixture(t);
  f.add('old-image', { folder: 'album/child', modified: '2020-01-02T00:00:00.000Z' });
  f.add('new-image', { folder: 'album/child', modified: '2026-10-01T00:00:00.000Z' });
  f.add('movie', { folder: 'album/child', format: 'mp4', modified: '2024-03-01T00:00:00.000Z' });
  f.add('song', { folder: 'album/child', format: 'flac', modified: '2023-04-01T00:00:00.000Z' });
  f.db.exec("UPDATE sources SET last_scan_at='2099-01-01T00:00:00.000Z'");
  const before = f.db.prepare('SELECT total_changes() AS n').get().n;
  const folder = mediaType => f.queries.listImages({ mediaType }).folders[0];
  assert.equal(folder('image').latestModified, '2026-10-01T00:00:00.000Z');
  assert.equal(folder('image').oldestModified, '2020-01-02T00:00:00.000Z');
  assert.equal(folder('video').latestModified, '2024-03-01T00:00:00.000Z');
  assert.equal(folder('audio').oldestModified, '2023-04-01T00:00:00.000Z');
  assert.equal(f.db.prepare('SELECT total_changes() AS n').get().n, before);
  f.db.exec("UPDATE images SET modified='2026-10-03T00:00:00.000Z' WHERE id='new-image'");
  f.queries.invalidateFolders();
  assert.equal(folder('image').latestModified, '2026-10-03T00:00:00.000Z');
  f.db.exec("DELETE FROM images WHERE id='old-image'"); f.queries.invalidateFolders();
  assert.equal(folder('image').oldestModified, '2026-10-03T00:00:00.000Z');
});

test('Gallery failed metadata counts preserve nonzero source, folder, favorite, collection and media scopes', t => {
  const f = fixture(t);
  f.add('bad-image', { folder: 'album', preparation: 'failed', favorite: true });
  f.add('bad-video', { folder: 'album', format: 'mp4', preparation: 'failed' });
  f.add('bad-audio', { folder: 'tracks', format: 'wav', preparation: 'failed' });
  f.add('other-source', { sourceId: 'second', preparation: 'failed', favorite: true });
  f.add('ready', { folder: 'album', favorite: true });
  f.db.exec("INSERT INTO collections VALUES('collection','Selected','2026-01-01'); INSERT INTO collection_images VALUES('collection','bad-image')");
  f.drain();
  const failed = query => f.queries.listImages(query).searchIndex.metadataFailed;
  assert.equal(failed({}), 4);
  assert.equal(failed({ sourceId: 'first' }), 3);
  assert.equal(failed({ sourceId: 'first', folder: 'album' }), 2);
  assert.equal(failed({ sourceId: 'first', mediaType: 'image' }), 1);
  assert.equal(failed({ mediaType: 'video' }), 1);
  assert.equal(failed({ mediaType: 'audio', folder: 'album' }), 0);
  assert.equal(failed({ favorite: true }), 2);
  assert.equal(failed({ collectionId: 'collection' }), 1);
  assert.equal(failed({ format: 'wav' }), 1);

  const captured = [], original = DatabaseSync.prototype.prepare;
  t.mock.method(DatabaseSync.prototype, 'prepare', function (sql, ...args) {
    captured.push(sql); return original.call(this, sql, ...args);
  });
  failed({ sourceId: 'first', mediaType: 'image', favorite: true });
  const sql = captured.find(sql => sql.includes("WHERE p.metadata_state='failed'"));
  const plan = original.call(f.db, 'EXPLAIN QUERY PLAN ' + sql).all('first', 'mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi', 'flac', 'mp3', 'wav', 'ogg', 'oga', 'opus', 'm4a', 'aac').map(row => row.detail).join('\n');
  assert.match(plan, /SEARCH p USING INDEX preparation_pending \(metadata_state=\?\)/);
  assert.match(plan, /SEARCH i USING COVERING INDEX images_presence_catalog \(id=\?/);
  assert.doesNotMatch(plan, /SCAN (?:i|p)\b/);
});

test('Scoped and non-date Gallery sorts select a bounded covering page before cached payload reads', t => {
  const f = fixture(t), metadata = normalizeGeneration({ workflow: JSON.stringify({ nodes: [{ id: 1, type: 'SaveImage' }], padding: 'x'.repeat(65536) }) });
  for (let index = 0; index < 72; index++) {
    f.add('image-' + String(index).padStart(3, '0'), { folder: index % 2 ? 'album' : 'other', size: index + 1, metadata });
  }
  f.drain();
  const captured = [], original = DatabaseSync.prototype.prepare;
  t.mock.method(DatabaseSync.prototype, 'prepare', function (sql, ...args) {
    captured.push(sql); return original.call(this, sql, ...args);
  });
  for (const query of [
    { sourceId: 'first' }, { folder: 'album' }, { sort: 'name' }, { sort: 'largest' }, { workflow: 'present' }, { availability:'available' }, { availability:'available',sort:'largest' },
  ]) {
    const offset = captured.length;
    const result = f.queries.listImages({ ...query, limit: 5, offset: 3 });
    assert.equal(result.items.length, 5);
    const page = captured.slice(offset).find(sql => sql.startsWith('WITH gallery_page AS MATERIALIZED'));
    assert.ok(page, 'The expensive path must select IDs before loading metadata.');
    assert.match(page, /gallery_page page CROSS JOIN images i ON i.id=page.id/);
    const cte = page.slice(0, page.indexOf(') SELECT i.id') + 1);
    assert.match(cte, /INDEXED BY images_presence_catalog/);
    assert.doesNotMatch(cte, /i\.(?:metadata|summary)(?:\W|$)/);
    const args = query.sourceId ? ['first'] : query.folder ? ['album', 'album' + path.sep + '%'] : query.availability ? [query.availability] : [];
    const plan = original.call(f.db, 'EXPLAIN QUERY PLAN ' + page).all(...args, 5, 3).map(row => row.detail);
    assert.match(plan.join('\n'), /MATERIALIZE gallery_page/);
    assert.match(plan.join('\n'), /USING COVERING INDEX images_presence_catalog/);
    if(query.availability)assert.match(plan.join('\n'),/USING COVERING INDEX images_progress_media_availability/,'File state lookup must avoid reading image metadata before LIMIT');
    const imageRead = plan.findIndex(detail => /SEARCH i USING INDEX sqlite_autoindex_images_1/.test(detail));
    assert.ok(imageRead > plan.findIndex(detail => /SCAN page/.test(detail)), 'The page stays before image payload lookups in the plan.');
    if (query.sort === 'largest') assert.deepEqual(result.items.map(item => item.size), [69, 68, 67, 66, 65]);
    else if (query.folder) assert.deepEqual(result.items.map(item => item.id), ['image-007', 'image-009', 'image-011', 'image-013', 'image-015']);
    else assert.deepEqual(result.items.map(item => item.id), ['image-003', 'image-004', 'image-005', 'image-006', 'image-007']);
  }
  for (const sort of ['recent', 'oldest']) {
    const offset = captured.length;
    f.queries.listImages({ sort });
    assert.ok(!captured.slice(offset).some(sql => sql.startsWith('WITH gallery_page AS MATERIALIZED')), 'Unscoped date ordering retains its fast direct path.');
  }
});

test('Gallery direct read operations reject malformed query inputs before reaching SQLite', t => {
  const f = fixture(t);
  for (const method of ['listImages', 'listSources', 'listCollections']) {
    for (const query of [null, [], 'image']) assert.throws(() => f.queries[method](query), { statusCode: 400 });
    assert.throws(() => f.queries[method]({ mediaType: 'unknown' }), { statusCode: 400 });
  }
  assert.throws(() => f.queries.listImages({ minWidth: 'fraction' }), { statusCode: 400 });
});
