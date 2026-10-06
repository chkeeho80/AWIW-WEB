import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGallerySearch } from '../backend/gallery-search.mjs';
import { createGalleryRelationsIndex, GALLERY_RELATIONS_REVISION } from '../backend/gallery-relations-index.mjs';
import { galleryMetadataRevision, GALLERY_METADATA_REVISION } from '../backend/gallery-metadata.mjs';
import { createCivitaiService } from '../backend/civitai.mjs';
import { modelHashes, referenceHashes, hashMatch, nameMatch } from '../backend/resource-evidence.mjs';

const hash = 'a'.repeat(64), otherHash = 'b'.repeat(64);
const model = (id = 'model', overrides = {}) => ({ id, file: 'Style.safetensors', name: 'Style', kind: 'lora', availability: 'available', hashStatus: 'ready', hashes: [{ algorithm: 'SHA256', digest: hash, status: 'ready' }], ...overrides });
const ref = (overrides = {}) => ({ kind: 'lora', name: 'Style.safetensors', algorithm: 'SHA256', hash, ...overrides });

async function fixture(t, { realResolver = false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'awiw-relations-index-'));
  let db = new DatabaseSync(join(dir, 'gallery.db')), calls = 0, catalog = { models: [model()], versions: [] }, fail = false, duringResolve = null;
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE sources(id TEXT PRIMARY KEY,status TEXT NOT NULL DEFAULT 'ready',paused INTEGER NOT NULL DEFAULT 0);
    INSERT INTO sources(id) VALUES('source');
    CREATE TABLE images(id TEXT PRIMARY KEY,source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,file TEXT,folder TEXT DEFAULT '',metadata TEXT,metadata_revision INTEGER DEFAULT 2,metadata_signature TEXT DEFAULT 'stable',signature TEXT DEFAULT 'stable',format TEXT DEFAULT 'png',annotation TEXT DEFAULT '{}',summary TEXT DEFAULT '{}',width INTEGER DEFAULT 512,height INTEGER DEFAULT 512,favorite INTEGER DEFAULT 0,availability TEXT DEFAULT 'available',modified TEXT DEFAULT '2026-01-01');
    CREATE TABLE preparation(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,signature TEXT,metadata_state TEXT DEFAULT 'pending');`);
  const civitai=realResolver?await createCivitaiService({dataDir:join(dir,'provider'),library:{listModels:()=>({items:structuredClone(catalog.models),total:catalog.models.length}),listSources:()=>[]},fetchImpl:async()=>{assert.fail('Relation projection must not use the network');}}):null;
  const resolver = async references => {
    calls++;
    if (fail) throw new Error('Fixture resolver unavailable');
    if (duringResolve) { const action = duringResolve; duringResolve = null; await action(); }
    if(civitai)return civitai.resolveResources(references,{remote:false});
    return references.map(reference => {
      if (reference.name === 'malformed') return { reference, status: 'error', error: 'Invalid metadata identifier', candidates: [] };
      const available = catalog.models.filter(m => m.availability === 'available').map(m => ({ ...m, values: modelHashes(m) }));
      const hashes = referenceHashes(reference, available);
      const candidates = available.flatMap(m => {
        if (reference.versionId && m.provider?.versionId === reference.versionId) return [{ id: m.id, confidence: 'resource', basis: 'Civitai version/file' }];
        if (reference.hash || reference.hashes?.length) return hashMatch(hashes, m.values) ? [{ id: m.id, confidence: 'exact', basis: 'SHA256' }] : [];
        return nameMatch(reference.name, m) ? [{ id: m.id, confidence: 'candidate', basis: 'filename' }] : [];
      });
      return { reference, candidates, status: candidates.length ? 'matched' : 'unresolved', remote: null };
    });
  };
  let search = createGallerySearch(db), index = createGalleryRelationsIndex(db, { resolveResources: resolver });
  index.updateCatalog(catalog);
  t.after(async () => { await civitai?.close();db.close(); await rm(dir, { recursive: true, force: true }); });
  return {
    get db() { return db; }, get index() { return index; }, get calls() { return calls; }, get search() { return search; },
    set fail(value) { fail = value; }, set duringResolve(value) { duringResolve = value; },
    add(id, references = [ref()], options = {}) {
      db.prepare('INSERT INTO images(id,source_id,file,metadata,modified) VALUES(?,?,?,?,?)').run(id, options.source || 'source', id + '.png', JSON.stringify({ references, raw: { ignored: 'x'.repeat(options.rawBytes || 0) } }), options.modified || '2026-01-01');
    },
    updateCatalog(value) { catalog = { versions: [], ...value }; return index.updateCatalog(catalog); },
    async ready(options = {}) {
      for (let i = 0; i < 1000; i++) { const result = search.step(options); if (!result.more) break; }
      for (let i = 0; i < 1000; i++) { const result = await index.step(options); if (!result.more) return; }
      throw new Error('Relation index did not become idle.');
    },
    reopen() {
      db.close(); db = new DatabaseSync(join(dir, 'gallery.db')); db.exec('PRAGMA foreign_keys=ON');
      search = createGallerySearch(db); index = createGalleryRelationsIndex(db, { resolveResources: resolver }); index.updateCatalog(catalog);
    },
  };
}

test('cold background build is bounded, memoizes repeated references, and serves paginated persistent relations without resolution', async t => {
  const f = await fixture(t);
  for (let i = 0; i < 70; i++) f.add('image_' + String(i).padStart(3, '0'), [ref()], { rawBytes: 32768, modified: '2026-01-' + String(i % 28 + 1).padStart(2, '0') });
  assert.deepEqual(f.index.counts(), { total: 70, completed: 0, pending: 70, failed: 0, partial: true });
  while (f.search.step().more) { /* Search publication precedes relationship preparation. */ }
  const first = await f.index.step(); assert.ok(first.processed > 0 && first.processed <= 8);
  assert.equal(f.index.counts().completed, first.processed);
  f.reopen(); assert.equal(f.index.counts().completed, first.processed, 'A restart retains completed batches.');
  await f.ready(); const before = f.calls;
  const page = f.index.forModel('model', { limit: 12, offset: 12 });
  assert.equal(page.total, 70); assert.equal(page.items.length, 12); assert.ok(page.items.every(r => r.confidence === 'exact' && !r.stale));
  assert.equal(page.items[0].imageId, 'image_021');
  f.reopen(); assert.equal(f.index.forModel('model').total, 70); assert.equal(f.index.hasWork(), false); await f.ready();
  assert.equal(f.calls, before, 'Reopening and reading a complete projection never calls the resolver.');
  assert.ok(before <= 2, 'Repeated reference sets resolve only once per running index/catalog.');
});

test('relation revision upgrades persisted filename candidates from stored references without reparsing image metadata',async t=>{
  const f=await fixture(t,{realResolver:true});f.add('name',[{kind:'lora',name:'old/path/STYLE.safetensors'}],{rawBytes:65536});await f.ready();
  assert.equal(f.index.forImage('name').relations[0].candidates[0].confidence,'resource');
  const old=f.index.forImage('name').relations;old[0].status='candidate';old[0].candidates[0].confidence='candidate';
  f.db.prepare('UPDATE gallery_relation_documents SET revision=?,relations=?').run(GALLERY_RELATIONS_REVISION-1,JSON.stringify(old));
  f.db.prepare("UPDATE gallery_model_relations SET confidence='candidate',rank=2").run();
  f.db.prepare('UPDATE gallery_relation_state SET revision=?,complete=1').run(GALLERY_RELATIONS_REVISION-1);
  const imageRows=f.db.prepare('SELECT * FROM images').all(),searchRows=f.db.prepare('SELECT * FROM gallery_search_docs').all(),calls=f.calls;
  f.reopen();assert.equal(f.index.forImage('name').stale,true);assert.equal(f.index.forModel('model').items[0].stale,true);assert.equal(f.index.counts().pending,1);
  await f.ready();const detail=f.index.forImage('name'),reverse=f.index.forModel('model');
  assert.equal(detail.stale,false);assert.equal(detail.relations[0].candidates[0].confidence,'resource');assert.equal(detail.relations[0].candidates[0].basis,'filename');
  assert.equal(reverse.items[0].confidence,'resource');assert.equal(reverse.items[0].basis,'filename');assert.equal(reverse.items[0].stale,false);
  assert.equal(f.calls,calls+1);assert.deepEqual(f.db.prepare('SELECT * FROM images').all(),imageRows);assert.deepEqual(f.db.prepare('SELECT * FROM gallery_search_docs').all(),searchRows);
  f.reopen();await f.ready();assert.equal(f.calls,calls+1,'Current projection is reused after another restart');
});

test('Generation Archive aliases persist as one exact diffusion relation without changing raw metadata', async t => {
  const f = await fixture(t, { realResolver: true });
  const sha256 = '78BBF8F4165EDA19CEA3CB06C78089221932A39E2EED8AF9DA741F942C47FFB3';
  const filename = 'KR2\\krea2_turbo_bf16.safetensors';
  const hashes = [{ algorithm: 'SHA256', digest: sha256 }, { algorithm: 'AutoV2', digest: sha256.slice(0, 10) }];
  f.updateCatalog({ models: [model('krea2', { kind: 'Diffusion', file: filename, name: 'Krea 2 Turbo', hashes })] });
  f.add('image102042_Generation', [
    { kind: 'checkpoint', name: 'krea2_turbo_bf16', algorithm: 'AutoV2', hash: '78bbf8f416' },
    { kind: 'diffusion', name: filename },
    { kind: 'diffusion', name: filename, algorithm: 'SHA256', hash: sha256, hashes },
  ], { rawBytes: 65536 });
  const metadataBefore = f.db.prepare('SELECT metadata FROM images WHERE id=?').get('image102042_Generation').metadata;
  await f.ready();

  const detail = f.index.forImage('image102042_Generation');
  assert.equal(detail.stale, false);
  assert.equal(detail.relations.length, 1, 'The stem-only compatibility reference must not remain as a second unidentified model.');
  assert.equal(detail.relations[0].reference.kind, 'diffusion');
  assert.equal(detail.relations[0].candidates.length, 1);
  assert.equal(detail.relations[0].candidates[0].id, 'krea2');
  assert.equal(detail.relations[0].candidates[0].confidence, 'exact');
  assert.equal(detail.relations[0].candidates[0].basis, 'SHA256');
  const reverse = f.index.forModel('krea2');
  assert.equal(reverse.total, 1);
  assert.equal(reverse.items[0].imageId, 'image102042_Generation');
  assert.equal(reverse.items[0].confidence, 'exact');
  assert.equal(reverse.items[0].stale, false);
  assert.equal(f.db.prepare('SELECT metadata FROM images WHERE id=?').get('image102042_Generation').metadata, metadataBefore);

  const calls = f.calls;
  f.reopen();
  await f.ready();
  assert.deepEqual(f.index.forImage('image102042_Generation').relations, detail.relations);
  assert.equal(f.index.forModel('krea2').total, 1);
  assert.equal(f.calls, calls, 'The reconciled relation is persisted and reused after restart.');
  assert.equal(f.db.prepare('SELECT metadata FROM images WHERE id=?').get('image102042_Generation').metadata, metadataBefore);
});

test('metadata updates retain explicitly stale rows until current search publication and then replace them', async t => {
  const f = await fixture(t); f.add('one'); await f.ready();
  f.db.prepare('UPDATE images SET metadata=? WHERE id=?').run(JSON.stringify({ references: [ref({ hash: otherHash })] }), 'one');
  assert.equal(f.index.forModel('model').items[0].stale, true); assert.equal(f.index.forImage('one').state, 'pending');
  assert.equal(f.index.hasWork(), false, 'Pending search documents must not drive a busy relation loop.');
  assert.equal((await f.index.step()).processed, 0);
  await f.ready(); assert.equal(f.index.forModel('model').total, 0); assert.equal(f.index.counts().completed, 1);
  f.db.prepare('UPDATE images SET metadata=? WHERE id=?').run(JSON.stringify({ references: [ref()] }), 'one'); await f.ready();
  f.db.prepare("UPDATE images SET availability='missing' WHERE id='one'").run(); assert.equal(f.index.forModel('model').total, 0);
  await f.ready(); assert.deepEqual(f.index.forImage('one').relations, []);
  f.db.prepare("UPDATE images SET availability='available' WHERE id='one'").run(); await f.ready(); assert.equal(f.index.forModel('model').total, 1);
  f.db.prepare("UPDATE sources SET status='error' WHERE id='source'").run(); assert.equal(f.index.forModel('model').total, 0);
  f.db.prepare("DELETE FROM sources WHERE id='source'").run(); assert.equal(f.index.counts().total, 0); assert.equal(f.db.prepare('SELECT count(*) AS n FROM gallery_model_relations').get().n, 0);
});

test('added duplicate hashes invalidate previous exact matches, and model removal restores the sole match', async t => {
  const f = await fixture(t); f.add('matching'); f.add('unrelated', [ref({ hash: otherHash, name: 'Unrelated.safetensors' })]); await f.ready();
  assert.equal(f.index.forModel('model').items[0].confidence, 'exact');
  f.updateCatalog({ models: [model(), model('duplicate', { file: 'Different.safetensors', name: 'Different' })] });
  assert.equal(f.index.counts().pending, 1, 'Hash overlap invalidates affected references, not the entire image catalog.');
  assert.equal(f.index.forModel('model').items[0].stale, true); await f.ready();
  assert.equal(f.index.forModel('model').items[0].confidence, 'candidate'); assert.equal(f.index.forModel('duplicate').total, 1);
  f.updateCatalog({ models: [model('duplicate', { file: 'Different.safetensors', name: 'Different' })] }); await f.ready();
  assert.equal(f.index.forModel('model').total, 0); assert.equal(f.index.forModel('duplicate').items[0].confidence, 'exact');
  f.updateCatalog({ models: [model('duplicate', { availability: 'missing' })] }); await f.ready(); assert.equal(f.index.forModel('duplicate').total, 0);
});

test('provider identity changes target AIR/version references and persisted snapshots avoid restart requeue', async t => {
  const f = await fixture(t);
  f.add('provider', [ref({ name: '', hash: '', versionId: 10 })]); f.add('unrelated', [ref({ hash: otherHash, name: 'Unrelated' })]); await f.ready();
  assert.equal(f.index.forModel('model').total, 0);
  f.updateCatalog({ models: [model('model', { provider: { versionId: 10, modelId: 5, fileId: 3 } })], versions: [{ id: 10, modelId: 5, type: 'LORA', files: [{ id: 3, hashes: { SHA256: hash } }] }] });
  assert.equal(f.index.counts().pending, 1); await f.ready(); assert.equal(f.index.forModel('model').items[0].confidence, 'resource');
  f.reopen(); assert.equal(f.index.counts().pending, 0);
  f.updateCatalog({ models: [model('model', { provider: { versionId: 11, modelId: 5, fileId: 4 } })] }); await f.ready(); assert.equal(f.index.forModel('model').total, 0);
});

test('empty, malformed, and unresolved metadata are completed without counting the image as a failed job', async t => {
  const f = await fixture(t); f.add('empty', []); f.add('unknown', [ref({ hash: otherHash })]); f.add('mixed', [ref({ name: 'malformed' }), ref()]); await f.ready();
  assert.deepEqual(f.index.counts(), { total: 3, completed: 3, pending: 0, failed: 0, partial: false });
  assert.equal(f.index.forModel('model').total, 1); assert.equal(f.index.forModel('model').items[0].imageId, 'mixed');
});

test('resolver failures persist without dropping cached rows and an explicit retry recovers', async t => {
  const f = await fixture(t); f.add('one'); await f.ready();
  f.updateCatalog({ models: [model('model', { name: 'Updated name' })] }); f.fail = true; await f.ready();
  assert.equal(f.index.counts().failed, 1); assert.equal(f.index.forModel('model').items[0].stale, true); assert.match(f.index.forImage('one').error, /Fixture resolver/);
  f.reopen(); assert.equal(f.index.counts().failed, 1); assert.equal(f.index.hasWork(), false);
  f.fail = false; f.index.retry('source'); await f.ready(); assert.equal(f.index.counts().failed, 0); assert.equal(f.index.forModel('model').items[0].stale, false);
});

test('paused sources and unavailable metadata do not spin or fabricate completed relationships', async t => {
  const f = await fixture(t); f.add('paused'); f.db.exec("UPDATE sources SET paused=1; INSERT INTO sources(id) VALUES('other')"); f.add('waiting', [ref()], { source: 'other' });
  f.db.exec("UPDATE images SET metadata_signature='' WHERE id='waiting'"); await f.ready();
  assert.equal(f.index.counts('source').pending, 1); assert.equal(f.index.counts('other').pending, 1); assert.equal(f.index.hasWork(), false);
  await f.ready({ includePaused: true }); assert.equal(f.index.counts('source').completed, 1); assert.equal(f.index.counts('other').pending, 1);
  f.db.exec("UPDATE images SET metadata_signature=signature WHERE id='waiting'"); await f.ready(); assert.equal(f.index.counts('other').completed, 1);
});

test('current audio metadata completes persisted relation jobs while legacy audio waits for metadata refresh', async t => {
  const f = await fixture(t), formats = ['flac', 'mp3', 'wav', 'ogg', 'oga', 'opus', 'm4a', 'aac'];
  for (const format of formats) {
    f.add(format, format === 'flac' ? [ref()] : []);
    f.db.prepare('UPDATE images SET file=?,format=?,metadata_revision=? WHERE id=?').run(`track.${format}`, format, galleryMetadataRevision(format), format);
  }
  f.add('legacy');
  f.db.prepare("UPDATE images SET file='old.flac',format='flac',metadata_revision=? WHERE id='legacy'").run(GALLERY_METADATA_REVISION);
  f.reopen();
  while (f.search.step().more) { /* Search is ready before relation preparation. */ }
  await f.index.step({ maxItems: 1 });
  assert.equal(f.index.hasWork(), true, 'Current audio is eligible for work even when no metadata task remains.');
  await f.ready();
  assert.deepEqual(f.index.counts(), { total: 9, completed: 8, pending: 1, failed: 0, partial: true });
  assert.equal(f.index.forModel('model').items[0].imageId, 'flac');
  for (const format of formats) assert.equal(f.index.forImage(format).state, 'ready');
  assert.equal(f.index.forImage('legacy').state, 'pending');
  assert.equal(f.index.hasWork(), false, 'Legacy audio must wait without repeatedly scheduling relation work.');
  f.db.prepare("UPDATE images SET metadata_revision=? WHERE id='legacy'").run(galleryMetadataRevision('flac'));
  await f.ready();
  assert.deepEqual(f.index.counts(), { total: 9, completed: 9, pending: 0, failed: 0, partial: false });
  f.reopen();
  assert.equal(f.index.hasWork(), false);
  assert.equal(f.index.counts().pending, 0);
});

test('an asynchronous catalog/metadata change cannot publish stale evidence as current', async t => {
  const f = await fixture(t); f.add('one');
  f.duringResolve = () => f.updateCatalog({ models: [model(), model('duplicate')] }); await f.ready();
  assert.equal(f.index.forModel('model').items[0].confidence, 'candidate'); assert.equal(f.index.counts().pending, 0);
  f.updateCatalog({ models: [model('model', { name: 'Changed' })] });
  f.duringResolve = () => f.db.prepare('UPDATE images SET metadata=? WHERE id=?').run(JSON.stringify({ references: [] }), 'one');
  await f.index.step(); assert.equal(f.index.forModel('model').items[0].stale, true);
  await f.ready(); assert.equal(f.index.forModel('model').total, 0);
});

test('indexing excludes support-model roles from generation-related images', async t => {
  const f = await fixture(t); f.updateCatalog({ models: [model('vae', { kind: 'vae' }), model('model', { hashes: [{ algorithm: 'SHA256', digest: otherHash }] })] });
  f.add('one', [ref({ kind: 'vae' }), ref({ kind: 'model' })]); await f.ready(); assert.equal(f.index.forModel('vae').total, 0);
});

test('terminal metadata dependency failure or skip does not leave relationship indexing pending forever', async t => {
  const f = await fixture(t); f.add('failed'); f.add('skipped'); f.add('pending');
  f.db.exec("UPDATE images SET metadata_signature='',metadata_revision=0; INSERT INTO preparation(image_id,signature) SELECT id,signature FROM images; UPDATE preparation SET metadata_state='failed' WHERE image_id='failed'; UPDATE preparation SET metadata_state='skipped' WHERE image_id='skipped'");
  await f.ready(); assert.deepEqual(f.index.counts(), { total: 3, completed: 2, pending: 1, failed: 0, partial: true });
  assert.equal(f.index.hasWork(), false); assert.equal(f.index.forModel('model').total, 0);
  f.db.exec("UPDATE preparation SET metadata_state='skipped' WHERE image_id='pending'"); await f.ready();
  assert.equal(f.index.counts().pending, 0);
});

test('same hashes with a different physical model revision invalidate its existing relationships', async t => {
  const f = await fixture(t); f.updateCatalog({ models: [model('model', { path: '/arbitrary/Style.safetensors', sizeBytes: 100, modifiedAt: 'old' })] }); f.add('one'); await f.ready();
  f.updateCatalog({ models: [model('model', { path: '/arbitrary/Style.safetensors', sizeBytes: 100, modifiedAt: 'new' })] });
  assert.equal(f.index.forModel('model').items[0].stale, true); await f.ready(); assert.equal(f.index.counts().pending, 0);
});

test('failed search publication completes dependent relations without hiding the search error and retries after recovery', async t => {
  const f = await fixture(t); f.add('one'); await f.ready();
  assert.equal(f.index.forModel('model').total, 1);
  // An annotation-only update keeps reference JSON identical. Recovery must
  // still rebuild an empty terminal-dependency result when publication succeeds.
  f.db.exec("CREATE TRIGGER fail_search BEFORE UPDATE ON gallery_search_docs BEGIN SELECT RAISE(ABORT,'Fixture search publication failed'); END; UPDATE images SET annotation='{\"notes\":\"new annotation\"}' WHERE id='one'");
  await f.ready();
  assert.deepEqual(f.index.counts(), { total: 1, completed: 1, pending: 0, failed: 0, partial: false });
  assert.equal(f.index.hasWork(), false); assert.equal(f.index.forModel('model').total, 0);
  assert.equal(f.search.counts().failed, 1, 'The original search failure remains actionable in search progress.');
  assert.match(f.db.prepare("SELECT error FROM gallery_search_queue WHERE image_id='one'").get().error, /publication failed/);
  f.db.exec('DROP TRIGGER fail_search'); f.search.retry('source'); await f.ready();
  assert.equal(f.search.counts().failed, 0); assert.equal(f.index.forModel('model').total, 1); assert.equal(f.index.forImage('one').stale, false);
});

test('first catalog publication defers affected-image lookup to paged backfill, while a later first model refreshes ready empty relations', async t => {
  const f = await fixture(t);
  f.updateCatalog({ models: [] }); f.add('one'); await f.ready();
  assert.equal(f.index.forModel('model').total, 0); assert.equal(f.index.counts().completed, 1);
  f.updateCatalog({ models: [model()] }); assert.equal(f.index.counts().pending, 1); await f.ready();
  assert.equal(f.index.forModel('model').total, 1, 'An empty catalog with existing completed documents still needs targeted invalidation.');

  // A clean relation projection must perform no candidate SELECTs for each of
  // hundreds of model versions. Existing metadata remains deferred to batches.
  f.db.exec('DELETE FROM gallery_relation_catalog; DELETE FROM gallery_relation_documents; DELETE FROM gallery_model_relations; DELETE FROM gallery_relation_queue');
  const queries = [], observed = { exec: sql => f.db.exec(sql), prepare(sql) { queries.push(sql); return f.db.prepare(sql); } };
  const index = createGalleryRelationsIndex(observed, { resolveResources: async () => [] });
  index.updateCatalog({ models: Array.from({ length: 700 }, (_, i) => model('model_' + i)) });
  assert.equal(queries.filter(sql => sql.includes('INSERT INTO gallery_relation_queue(image_id) SELECT image_id FROM (')).length, 0);
  assert.equal(index.counts().pending, 1); assert.equal(index.hasWork(), true);
  const plan = f.db.prepare("EXPLAIN QUERY PLAN SELECT DISTINCT image_id FROM gallery_search_references INDEXED BY gallery_relation_unknown_provider WHERE provider=1 AND version_id='' AND model_id='' AND file_id=''").all().map(row => row.detail).join('\n');
  assert.match(plan, /gallery_relation_unknown_provider/); assert.doesNotMatch(plan, /gallery_relation_reference_file|TEMP B-TREE/);
});
