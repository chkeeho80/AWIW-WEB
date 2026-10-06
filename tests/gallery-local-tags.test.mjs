import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, relative, sep, isAbsolute } from 'node:path';
import { crc32 } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { createGalleryService } from '../backend/gallery.mjs';
import { createGallerySearch, GALLERY_SEARCH_REVISION } from '../backend/gallery-search.mjs';
import { galleryMetadataRevision } from '../backend/gallery-metadata.mjs';

// One real 16x16 VP8 frame. Metadata is cached in the catalog below, so tests
// neither start ffmpeg/ffprobe nor depend on video preparation timing.
const videoBytes = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIMEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHoTbuMU6uEElTDZ1OsggEuTbuMU6uEHFO7a1OsggH27AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmwirXsYMPQkB7qY1FbWJlZGRlZCBjbGlwTYCNTGF2ZjYwLjE2LjEwMFdBjUxhdmY2MC4xNi4xMDBEiYhAj0AAAAAAABZUrmvBrgEAAAAAAAA414EBc8WITa1tUTTI9jGcgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4Q7msoA4ImwgRC6gRCagQISVMNn/HNzoGPAgGfImkWjh0VOQ09ERVJEh41MYXZmNjAuMTYuMTAwc3PWY8CLY8WITa1tUTTI9jFnyKFFo4dFTkNPREVSRIeUTGF2YzYwLjMxLjEwMiBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAxLjAwMDAwMDAwMAAfQ7Z1wueBAKO9gQAAgLACAJ0BKhAAEAAARwiFhYiZhIgCAgJ1qgP4Agz9+wD+/00S//xKp/Eqn8Sqf/Eqn/0Yfww/hh/eEBxTu2uRu4+zgQC3iveBAfGCAa/wgQM=', 'base64');

function pngText(key, text) {
  const data = Buffer.from(key + '\0' + text), type = Buffer.from('tEXt');
  const head = Buffer.alloc(4), tail = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  tail.writeUInt32BE(crc32(Buffer.concat([type, data])));
  return Buffer.concat([head, type, data, tail]);
}

async function fixture(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'awiw-gallery-local-tags-'));
  const dataDir = join(dir, 'data');
  let gallery = await createGalleryService({ dataDir, preparationDelayMs: 60000, ...options });
  const db = new DatabaseSync(join(dataDir, 'gallery.sqlite3'));
  db.exec('PRAGMA foreign_keys=ON');
  const source = join(dir, 'unavailable originals');
  db.prepare(`INSERT INTO sources(id,path,path_key,name,identity,status,paused,progress)
    VALUES('source',?,?,'Tag fixture','fixture','ready',1,?)`)
    .run(source, source, JSON.stringify({ status: 'paused', phase: 'preparing', metadata: {}, thumbnails: {} }));
  const insert = db.prepare(`INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token,metadata,metadata_revision,metadata_signature,width,height,annotation,summary)
    VALUES(?,'source',?,?,?,'',?,100,'2026-01-01','stable','',?,?,'stable',16,16,?,?)`);
  function add(id, { format = 'png', metadata = {}, annotation = {} } = {}) {
    const file = `${id}.${format}`;
    const cached = {
      status: 'available', source: 'fixture', positive: '', negative: '', references: [], parameters: [],
      width: 16, height: 16, workflow: null, promptGraph: null, keys: [], raw: {}, ...metadata,
    };
    insert.run(id, file, file, file, format, JSON.stringify(cached), galleryMetadataRevision(format), JSON.stringify(annotation), JSON.stringify({ metadataStatus: 'available', hasWorkflow: false, hasPromptGraph: false }));
  }
  t.after(async () => {
    await gallery.close();
    db.close();
    const target = relative(resolve(tmpdir()), resolve(dir));
    assert.ok(target && target !== '..' && !target.startsWith('..' + sep) && !isAbsolute(target));
    await rm(dir, { recursive: true, force: true });
  });
  return {
    dir, db, add,
    get gallery() { return gallery; },
    async restart() {
      await gallery.close();
      gallery = await createGalleryService({ dataDir, preparationDelayMs: 60000, ...options });
    },
    ready() { return gallery.waitForSearch({ includePaused: true }); },
    async save(id, body) {
      return (await gallery.handle({ method: 'POST', path: `/api/gallery/images/${id}/annotation`, body })).data;
    },
    async page(query = {}) {
      return (await gallery.handle({ method: 'GET', path: '/api/gallery/images', query: new URLSearchParams(query) })).data;
    },
    tags(id) {
      return db.prepare('SELECT tag,label FROM gallery_search_tags WHERE image_id=? ORDER BY tag').all(id)
        .map(({ tag, label }) => ({ tag, label }));
    },
  };
}

test('tag saves preserve prompt edits and notes, normalize labels and publish immediately while paused', async t => {
  const f = await fixture(t);
  f.add('image', { metadata: { positive: 'original positive', negative: 'original negative', tags: ['Embedded'] }, annotation: { positive: 'edited positive', negative: 'edited negative', notes: 'Keep these notes' } });
  await f.ready();
  const edited = await f.save('image', { tags: ['  Ｃａｔ  ', 'cat', 'CAＴ', 'Café', 'Cafe\u0301', '서울', '', ' ', '\u3000'] });
  assert.deepEqual(edited.annotation, { positive: 'edited positive', negative: 'edited negative', notes: 'Keep these notes', tags: ['Cat', 'Café', '서울'] });
  assert.equal(edited.metadata.positive, 'edited positive');
  assert.equal(edited.metadata.negative, 'edited negative');
  assert.equal(edited.originalMetadata.positive, 'original positive');
  assert.deepEqual(edited.originalMetadata.tags, ['Embedded']);
  assert.equal(f.gallery.listSources()[0].paused, true);
  for (const query of [{ tag: '  ｃＡＴ  ' }, { tag: 'CAFÉ' }, { tag: 'Cafe\u0301' }, { tag: '서울' }, { q: 'café' }, { q: 'edited positive' }, { q: 'Keep these notes' }]) {
    assert.deepEqual((await f.page(query)).items.map(item => item.id), ['image'], JSON.stringify(query));
  }
  assert.deepEqual(f.tags('image'), [
    { tag: 'café', label: 'Café' }, { tag: 'cat', label: 'Cat' }, { tag: 'embedded', label: 'Embedded' }, { tag: '서울', label: '서울' },
  ]);
  assert.equal(f.gallery.listImages().searchIndex.pending, 0);

  const noteEdit = await f.save('image', { notes: 'Updated note' });
  assert.deepEqual(noteEdit.annotation, { positive: 'edited positive', negative: 'edited negative', notes: 'Updated note', tags: ['Cat', 'Café', '서울'] });
  const promptEdit = await f.save('image', { positive: '', negative: 'new negative' });
  assert.deepEqual(promptEdit.annotation, { positive: '', negative: 'new negative', notes: 'Updated note', tags: ['Cat', 'Café', '서울'] });
  assert.equal(promptEdit.metadata.positive, '');
  assert.deepEqual((await f.page({ tag: 'cat' })).items.map(item => item.id), ['image']);
});

test('an older detail read returns the latest saved tags and effective prompts after concurrent annotation edits', { timeout: 5000 }, async t => {
  let deferNext = false, enterResolver, releaseResolver;
  const entered = new Promise(resolve => { enterResolver = resolve; });
  const released = new Promise(resolve => { releaseResolver = resolve; });
  t.after(() => releaseResolver());
  const f = await fixture(t, {
    resolveResources: async () => {
      if (deferNext) {
        deferNext = false;
        enterResolver();
        await released;
      }
      return [];
    },
  });
  f.add('one', {
    metadata: { positive: 'Original positive', negative: 'Original negative', tags: ['Embedded'], raw: { parameters: 'Unchanged original metadata' } },
    annotation: { positive: 'Old positive', negative: 'Old negative', notes: 'Old notes', tags: ['Old tag'] },
  });
  await f.ready();
  const original = (await f.gallery.detail('one')).originalMetadata;
  const storedMetadata = f.db.prepare('SELECT metadata FROM images WHERE id=?').get('one').metadata;
  deferNext = true;
  const olderRead = f.gallery.handle({ method: 'GET', path: '/api/gallery/images/one' });
  await entered;
  const latest = { positive: 'New positive', negative: 'New negative', notes: 'New notes', tags: ['New tag'] };
  try {
    const edited = await f.save('one', latest);
    assert.deepEqual(edited.annotation, latest);
  } finally {
    releaseResolver();
  }
  const result = (await olderRead).data;
  assert.deepEqual(result.annotation, latest);
  assert.equal(result.metadata.positive, latest.positive);
  assert.equal(result.metadata.negative, latest.negative);
  assert.deepEqual(result.originalMetadata, original);
  assert.equal(f.db.prepare('SELECT metadata FROM images WHERE id=?').get('one').metadata, storedMetadata);
  assert.equal((await f.page({ tag: 'New tag' })).total, 1);
  assert.equal((await f.page({ tag: 'Old tag' })).total, 0);
});

test('exact tags combine embedded and local values without substring or SQL query interpretation', async t => {
  const f = await fixture(t);
  f.add('one', { metadata: { tags: ['Landscape', 'Clouds'] } });
  f.add('substring', { metadata: { positive: 'Landscape in the prompt', tags: ['Landscapes'] }, annotation: { tags: ['under a Long Field'] } });
  f.add('unrelated');
  await f.ready();
  const literals = ['Long Field', '50%_off', 'a"b', 'x!y', "' OR 1=1 --"];
  await f.save('one', { tags: literals });
  for (const tag of ['landscape', 'ＣＬＯＵＤＳ', ...literals]) {
    assert.deepEqual((await f.page({ tag })).items.map(item => item.id), ['one'], tag);
  }
  for (const q of ['Clouds', ...literals.filter(tag => tag !== 'Long Field')]) {
    assert.deepEqual((await f.page({ q })).items.map(item => item.id), ['one'], q);
  }
  for (const tag of ['land', 'Long', '%', '_', '50%_', '" OR *', "' OR 1=1 -- extra"]) {
    assert.equal((await f.page({ tag })).total, 0, tag);
  }
  assert.deepEqual((await f.page({ q: 'Long Field' })).items.map(item => item.id).sort(), ['one', 'substring']);
  assert.deepEqual((await f.page({ tag: 'Long Field', q: '50%_off' })).items.map(item => item.id), ['one']);
  assert.equal((await f.page({ tag: 'Landscape', q: 'missing' })).total, 0);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM images').get().n, 3);
});

test('replacing, removing and resetting local tags retain embedded tags and clear stale search matches', async t => {
  const f = await fixture(t);
  f.add('one', { metadata: { positive: 'original phrase', negative: 'original negative', tags: ['Shared', 'Embedded Only'] }, annotation: { positive: 'edited phrase', negative: 'local negative', notes: 'local note' } });
  await f.ready();
  await f.save('one', { tags: ['Shared', 'Old Local'] });
  await f.save('one', { tags: ['New Local'] });
  assert.equal((await f.page({ tag: 'Old Local' })).total, 0);
  assert.equal((await f.page({ q: 'Old Local' })).total, 0);
  assert.equal((await f.page({ tag: 'New Local' })).total, 1);
  assert.equal((await f.page({ tag: 'Shared' })).total, 1);

  const cleared = await f.save('one', { tags: [] });
  assert.deepEqual(cleared.annotation.tags, []);
  assert.equal(cleared.annotation.positive, 'edited phrase');
  assert.equal(cleared.annotation.notes, 'local note');
  assert.equal((await f.page({ tag: 'New Local' })).total, 0);
  assert.equal((await f.page({ q: 'New Local' })).total, 0);
  assert.deepEqual(f.tags('one'), [{ tag: 'embedded only', label: 'Embedded Only' }, { tag: 'shared', label: 'Shared' }]);

  await f.save('one', { tags: ['Reset Local'] });
  const reset = await f.save('one', { reset: true });
  assert.deepEqual(reset.annotation, {});
  assert.equal(reset.metadata.positive, 'original phrase');
  assert.equal(reset.metadata.negative, 'original negative');
  for (const q of ['Reset Local', 'edited phrase', 'local negative', 'local note']) assert.equal((await f.page({ q })).total, 0, q);
  assert.equal((await f.page({ tag: 'Embedded Only' })).total, 1);
  assert.equal((await f.page({ q: 'original phrase' })).total, 1);
});

test('local tags persist across restart with normalized derived labels and without original access', async t => {
  const f = await fixture(t);
  f.add('one', { metadata: { tags: ['Embedded'] }, annotation: { notes: 'Saved note' } });
  await f.ready();
  await f.save('one', { tags: ['  Ｐｏｒｔｒａｉｔ ', 'PORTRAIT', '새벽'] });
  const before = f.tags('one');
  await f.restart();
  const detail = (await f.gallery.handle({ method: 'GET', path: '/api/gallery/images/one' })).data;
  assert.deepEqual(detail.annotation, { notes: 'Saved note', tags: ['Portrait', '새벽'] });
  assert.deepEqual(f.tags('one'), before);
  for (const tag of ['portrait', '새벽', 'embedded']) assert.equal((await f.page({ tag })).total, 1, tag);
  assert.equal((await f.page({ q: 'Portrait' })).total, 1);
});

test('invalid local tags return 400 without changing annotations or their search projection', async t => {
  const f = await fixture(t);
  f.add('one', { annotation: { positive: 'Keep prompt', negative: 'Keep negative', notes: 'Keep notes', tags: ['Keep tag'] } });
  await f.ready();
  const before = f.db.prepare('SELECT annotation FROM images WHERE id=?').get('one').annotation;
  const indexed = f.tags('one');
  const invalid = [
    null, 'tag', {}, 1, [1], [true], [null], [{}], [[]], ['valid', undefined],
    Array(51).fill('duplicate'), ['x'.repeat(81)], ['😀'.repeat(81)], ['㍿'.repeat(21)],
    ['has\0nul'], ['has\ttab'], ['has\nnewline'], ['has\rcarriage'], ['has\u001fcontrol'], ['has\u007fdelete'], ['has\u0085control'],
    ['has\u2028separator'], ['has\u2029separator'], ['bad\ud800'], ['bad\udfff'],
  ];
  for (const tags of invalid) {
    await assert.rejects(f.save('one', { positive: 'Must not be saved', tags }), error => error.statusCode === 400, JSON.stringify(tags));
    assert.equal(f.db.prepare('SELECT annotation FROM images WHERE id=?').get('one').annotation, before);
    assert.deepEqual(f.tags('one'), indexed);
  }
  for (const body of [null, false, 0, '', [], ['tag'], 'tag', 1, true]) {
    await assert.rejects(f.save('one', body), error => error.statusCode === 400, JSON.stringify(body));
    assert.equal(f.db.prepare('SELECT annotation FROM images WHERE id=?').get('one').annotation, before);
    assert.deepEqual(f.tags('one'), indexed);
  }
  assert.equal((await f.page({ tag: 'Keep tag' })).total, 1);
  assert.equal((await f.page({ q: 'Must not be saved' })).total, 0);
});

test('exact tag filters validate labels and use the covering tag index without metadata JSON predicates', async t => {
  const f = await fixture(t);
  f.add('one', { metadata: { tags: ['Cat'] } });
  await f.ready();
  for (const tag of [null, [], {}, 1, true, 'bad\0label', 'bad\ud800', 'bad\u2028label', 'x'.repeat(81), '😀'.repeat(81), '㍿'.repeat(21)]) {
    assert.throws(() => f.gallery.listImages({ tag }), error => error.statusCode === 400, JSON.stringify(tag));
  }
  const captured = [], original = DatabaseSync.prototype.prepare;
  t.mock.method(DatabaseSync.prototype, 'prepare', function (sql, ...args) {
    captured.push(sql);
    return original.call(this, sql, ...args);
  });
  assert.equal(f.gallery.listImages({ tag: 'ＣＡＴ' }).total, 1);
  const count = captured.find(sql => sql.startsWith('SELECT COUNT(*) AS n FROM images i') && sql.includes('gallery_search_tags'));
  assert.ok(count, 'The production list query filters through the derived tag table.');
  assert.match(count, /gallery_search_tags WHERE tag=\?/);
  assert.doesNotMatch(count, /json_|i\.(?:metadata|annotation)\b/);
  const plan = original.call(f.db, 'EXPLAIN QUERY PLAN ' + count).all('cat').map(row => row.detail).join('\n');
  assert.match(plan, /SEARCH gallery_search_tags USING COVERING INDEX gallery_search_tag_value \(tag=\?\)/);
});

test('tag limits count raw entries and normalized Unicode codepoints while permitting exactly 50 labels', async t => {
  const f = await fixture(t);
  f.add('one');
  const tags = Array.from({ length: 50 }, (_, index) => `label ${index}`);
  assert.deepEqual((await f.save('one', { tags })).annotation.tags, tags);
  assert.equal(f.tags('one').length, 50);
  const emoji = '😀'.repeat(80), expanded = '㍿'.repeat(20).normalize('NFKC');
  const saved = await f.save('one', { tags: [emoji, expanded, '   ' + 'x'.repeat(80) + '   '] });
  assert.deepEqual(saved.annotation.tags, [emoji, expanded, 'x'.repeat(80)]);
  assert.equal((await f.page({ tag: emoji })).total, 1);
});

test('real image and video annotation APIs preserve embedded metadata and every original byte', async t => {
  const f = await fixture(t), source = join(f.dir, 'media');
  await mkdir(source);
  const base = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#123456' } }).png().toBuffer();
  const embedded = 'Embedded image prompt\nNegative prompt: Embedded negative\nSteps: 20, Seed: 13';
  const imageBytes = Buffer.concat([base.subarray(0, -12), pngText('parameters', embedded), base.subarray(-12)]);
  await writeFile(join(source, 'still.png'), imageBytes);
  await writeFile(join(source, 'clip.webm'), videoBytes);
  const registered = await f.gallery.addSource(source, { watch: false });
  await f.gallery.waitForScans();
  await f.gallery.pauseSource(registered.id);
  const items = f.gallery.listImages({ sourceId: registered.id }).items;
  assert.equal(items.length, 2);
  const originals = new Map([['still.png', imageBytes], ['clip.webm', videoBytes]]);
  for (const item of items) {
    const metadata = {
      status: 'available', source: 'fixture cache', positive: 'Embedded image prompt', negative: 'Embedded negative',
      references: [], parameters: [{ label: 'Seed', value: '13' }], width: 16, height: 16, tags: ['Embedded media'],
      raw: item.mediaType === 'video' ? { title: 'Embedded clip' } : { parameters: embedded }, workflow: null, promptGraph: null,
      ...(item.mediaType === 'video' ? { video: { duration: 1, frameRate: 1, hasAudio: false } } : {}),
    };
    f.db.prepare('UPDATE images SET metadata=?,metadata_revision=?,metadata_signature=signature WHERE id=?')
      .run(JSON.stringify(metadata), galleryMetadataRevision(item.format), item.id);
  }
  await f.ready();
  for (const item of items) {
    const originalMetadata = f.db.prepare('SELECT metadata FROM images WHERE id=?').get(item.id).metadata;
    await f.save(item.id, { positive: 'Local prompt', negative: 'Local negative', notes: 'Local notes' });
    const edited = await f.save(item.id, { tags: ['Review media'] });
    assert.deepEqual(edited.annotation, { positive: 'Local prompt', negative: 'Local negative', notes: 'Local notes', tags: ['Review media'] });
    assert.deepEqual(edited.originalMetadata.tags, ['Embedded media']);
    assert.equal(edited.metadata.positive, 'Local prompt');
    assert.equal(edited.mediaType, item.file === 'clip.webm' ? 'video' : 'image');
    assert.equal(f.db.prepare('SELECT metadata FROM images WHERE id=?').get(item.id).metadata, originalMetadata);
    assert.deepEqual(await readFile(join(source, item.file)), originals.get(item.file));
  }
  for (const mediaType of ['image', 'video']) {
    const page = await f.page({ tag: 'review media', mediaType });
    assert.equal(page.total, 1);
    assert.equal(page.items[0].mediaType, mediaType);
    assert.equal((await f.page({ tag: 'Embedded media', mediaType })).total, 1);
  }
});

test('search revision backfill rebuilds tag projection from saved metadata in bounded paused batches', async t => {
  const f = await fixture(t);
  for (let i = 0; i < 70; i++) f.add(`legacy_${i}`, { metadata: { tags: ['Embedded Legacy'], raw: { large: 'x'.repeat(4096) } }, annotation: { tags: ['Local Legacy'], notes: `saved ${i}` } });
  await f.ready();
  const before = f.db.prepare('SELECT id,metadata,annotation FROM images ORDER BY id').all();
  const previousRevision = GALLERY_SEARCH_REVISION - 1;
  f.db.prepare('UPDATE gallery_search_docs SET revision=?').run(previousRevision);
  f.db.prepare('UPDATE gallery_search_state SET revision=?').run(previousRevision);
  f.db.exec('DELETE FROM gallery_search_tags');
  await f.restart();
  assert.equal(f.gallery.listImages().searchIndex.pending, 70);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM gallery_search_tags').get().n, 0, 'Startup does not synchronously decode every cached document.');
  createGallerySearch(f.db).step({ includePaused: true });
  const partial = f.gallery.listImages().searchIndex;
  assert.ok(partial.completed > 0 && partial.completed <= 8, 'A background batch publishes at most eight documents.');
  assert.equal(partial.pending, 70 - partial.completed);
  await f.restart();
  assert.equal(f.gallery.listImages().searchIndex.completed, partial.completed);
  await f.ready();
  assert.equal((await f.page({ tag: 'embedded legacy' })).total, 70);
  assert.equal((await f.page({ tag: 'LOCAL LEGACY' })).total, 70);
  assert.equal((await f.page({ q: 'Local Legacy' })).total, 70);
  assert.equal(f.gallery.listImages().searchIndex.pending, 0);
  assert.equal(f.db.prepare('SELECT min(revision) AS revision FROM gallery_search_docs').get().revision, GALLERY_SEARCH_REVISION);
  assert.deepEqual(f.db.prepare('SELECT id,metadata,annotation FROM images ORDER BY id').all(), before);
});

test('annotation and tag search projection roll back together if synchronous index publication fails', async t => {
  const f = await fixture(t);
  f.add('one', { metadata: { tags: ['Embedded'] }, annotation: { positive: 'Keep prompt', notes: 'Keep notes', tags: ['Old tag'] } });
  await f.ready();
  const before = f.db.prepare('SELECT annotation FROM images WHERE id=?').get('one').annotation;
  const indexed = f.tags('one');
  f.db.exec("CREATE TRIGGER fail_local_tags BEFORE INSERT ON gallery_search_tags BEGIN SELECT RAISE(ABORT,'fixture tag publication failure'); END;");
  await assert.rejects(f.save('one', { tags: ['New tag'] }), /fixture tag publication failure/);
  assert.equal(f.db.prepare('SELECT annotation FROM images WHERE id=?').get('one').annotation, before);
  assert.deepEqual(f.tags('one'), indexed);
  assert.equal((await f.page({ tag: 'Old tag' })).total, 1);
  assert.equal((await f.page({ tag: 'New tag' })).total, 0);
  assert.equal((await f.page({ q: 'Old tag' })).total, 1);
  assert.equal((await f.page({ q: 'New tag' })).total, 0);
  f.db.exec('DROP TRIGGER fail_local_tags');
  await f.save('one', { tags: ['New tag'] });
  assert.equal((await f.page({ tag: 'New tag' })).total, 1);
  assert.equal((await f.page({ tag: 'Old tag' })).total, 0);
});
