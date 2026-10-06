import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { promises as filesystem } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, relative, sep, isAbsolute } from 'node:path';
import { crc32 } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { createGalleryService } from '../backend/gallery.mjs';

const marker = '__awiwGalleryMetadata';
const positive = 'cobalt waterfall under golden evening light';
const negative = 'magenta noise and blurred detail';
const graph = {
  '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'landscape.safetensors' } },
  '2': { class_type: 'CLIPTextEncode', inputs: { text: positive, clip: ['1', 1] } },
  '3': { class_type: 'CLIPTextEncode', inputs: { text: negative, clip: ['1', 1] } },
  '4': { class_type: 'EmptyLatentImage', inputs: { width: 24, height: 32, batch_size: 1 } },
  '5': { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0], seed: 123, steps: 20, cfg: 7, sampler_name: 'euler', scheduler: 'normal', denoise: 1 } },
  '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
  '7': { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'fixture' }, _meta: { title: 'raw graph label excluded from search '.repeat(100) } },
};
const workflow = {
  nodes: [
    { id: 1, type: 'CheckpointLoaderSimple', pos: [0, 0], widgets_values: ['landscape.safetensors'] },
    { id: 5, type: 'KSampler', pos: [320, 0], widgets_values: [123, 'fixed', 20, 7, 'euler', 'normal', 1] },
    { id: 7, type: 'SaveImage', pos: [640, 0], widgets_values: ['fixture'] },
  ],
  links: [[1, 1, 0, 5, 0, 'MODEL']],
  extra: { notes: 'Preserve this exact authoring graph, including its notes. '.repeat(120) },
};
const raw = { Workflow: '\n' + JSON.stringify(workflow, null, 2) + '\n', Prompt: JSON.stringify(graph, null, 4) + '\n' };
const flags = value => [value.hasWorkflow, value.hasPromptGraph];

function pngText(key, text) {
  const data = Buffer.from(key + '\0' + text), type = Buffer.from('tEXt');
  const head = Buffer.alloc(4), tail = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  tail.writeUInt32BE(crc32(Buffer.concat([type, data])));
  return Buffer.concat([head, type, data, tail]);
}

async function fixture(t, files = ['compact.png'], options = {}, imageBytes) {
  const dir = await mkdtemp(join(tmpdir(), 'awiw-gallery-metadata-storage-'));
  const source = join(dir, 'images'), dataDir = join(dir, 'data');
  await mkdir(source);
  const base = await sharp({ create: { width: 24, height: 32, channels: 3, background: '#528066' } }).png().toBuffer();
  const original = imageBytes || Buffer.concat([base.subarray(0, -12), ...Object.entries(raw).map(([key, value]) => pngText(key, value)), base.subarray(-12)]);
  for (const file of files) await writeFile(join(source, file), original);
  const model = { id: 'landscape-model', name: 'Landscape', file: 'landscape.safetensors', kind: 'checkpoint', availability: 'available', hashStatus: 'ready', hash: 'a'.repeat(64), hashes: [{ algorithm: 'SHA256', digest: 'A'.repeat(64), status: 'ready' }] };
  const library = { listModels: () => ({ items: [model], total: 1 }), listResourceModels: () => [model], getModel: id => id === model.id ? model : null };
  let service = await createGalleryService({ dataDir, preparationDelayMs: 60000, library, ...options });
  t.after(async () => {
    await service.close();
    const target = relative(resolve(tmpdir()), resolve(dir));
    assert.ok(target && target !== '..' && !target.startsWith('..' + sep) && !isAbsolute(target));
    await rm(dir, { recursive: true, force: true });
  });
  await service.addSource(source, { watch: false });
  await service.waitForPreparation();
  const ids = Object.fromEntries(service.listImages().items.map(item => [item.file, item.id]));
  return {
    source, dataDir, original, model, ids,
    get service() { return service; },
    async reopen() {
      await service.close();
      service = await createGalleryService({ dataDir, preparationDelayMs: 60000, library, ...options });
      await service.waitForScans();
      await service.waitForSearch();
      await service.waitForRelations();
    },
    database() { return new DatabaseSync(join(dataDir, 'gallery.sqlite3')); },
  };
}

test('new metadata stores each graph once while public details, exact raw text, browsing and model relations stay complete', async t => {
  const f = await fixture(t), id = f.ids['compact.png'];
  assert.deepEqual(flags(f.service.listImages().items[0]), [true, true], 'Workflow badges are ready before opening a detail');
  assert.equal(f.service.listImages({ metadata: 'present' }).total, 1);
  assert.equal(f.service.listImages({ workflow: 'present' }).total, 1);
  assert.equal(f.service.listImages({ workflow: 'graph' }).total, 1);
  const result = await f.service.handle({ method: 'GET', path: `/api/gallery/images/${id}` });
  const details = result.data, metadata = details.originalMetadata;
  assert.deepEqual(metadata.raw, raw);
  assert.deepEqual(metadata.workflow, workflow);
  assert.deepEqual(metadata.promptGraph, graph);
  assert.equal(metadata.positive, positive);
  assert.equal(metadata.negative, negative);
  assert.ok(metadata.references.some(reference => reference.kind === 'checkpoint' && reference.name === 'landscape.safetensors'));
  assert.ok(metadata.parameters.some(parameter => parameter.label === 'Seed' && parameter.value === '123'));
  assert.ok(!Object.hasOwn(metadata, marker) && !Object.hasOwn(details.metadata, marker), 'Storage markers do not appear in public metadata');

  const db = f.database();
  let saved;
  try {
    saved = db.prepare('SELECT metadata,summary FROM images WHERE id=?').get(id);
    const stored = JSON.parse(saved.metadata), summary = JSON.parse(saved.summary);
    assert.equal(stored[marker].version, 1);
    assert.deepEqual(stored[marker].graphs, { workflow: 'Workflow', promptGraph: 'Prompt' });
    assert.equal(stored.workflow, null);
    assert.equal(stored.promptGraph, null);
    assert.deepEqual(stored.raw, raw);
    assert.ok(Buffer.byteLength(saved.metadata, 'utf8') < Buffer.byteLength(JSON.stringify(metadata), 'utf8') * 0.75, 'Duplicate graph payloads are removed from the saved metadata');
    assert.deepEqual(flags(summary), [true, true], 'Compact metadata and its workflow flags are committed together');
  } finally { db.close(); }

  const item = f.service.listImages().items[0];
  assert.deepEqual(flags(item), [true, true]);
  assert.equal(f.service.listImages({ q: 'cobalt waterfall' }).items[0].id, id);
  assert.equal(f.service.listImages({ q: 'landscape.safetensors' }).items[0].id, id);
  assert.equal(f.service.listImages({ q: 'raw graph label excluded from search' }).total, 0);
  assert.ok(details.relations.some(relation => relation.candidates.some(candidate => candidate.id === f.model.id && candidate.confidence === 'resource')));
  const related = await f.service.relatedImages(f.model.id);
  assert.equal(related.total, 1);
  assert.equal(related.items[0].id, id);

  const editable = await f.service.readImageForEdit(id);
  assert.equal(editable.name, 'compact.png');
  assert.deepEqual(editable.buffer, f.original, 'Editing receives the untouched original PNG rather than its compact cache representation');
  const after = f.database();
  try { assert.equal(after.prepare('SELECT metadata FROM images WHERE id=?').get(id).metadata, saved.metadata); }
  finally { after.close(); }
});

test('annotation edits change the effective prompt without changing compact original graphs or raw metadata', async t => {
  const f = await fixture(t), id = f.ids['compact.png'], db = f.database();
  try {
    const before = db.prepare('SELECT metadata FROM images WHERE id=?').get(id).metadata;
    const edited = await f.service.handle({ method: 'POST', path: `/api/gallery/images/${id}/annotation`, body: { positive: 'silver river at dawn', negative: 'green distortion', notes: 'Local composition idea' } });
    assert.equal(edited.data.metadata.positive, 'silver river at dawn');
    assert.equal(edited.data.metadata.negative, 'green distortion');
    assert.equal(edited.data.originalMetadata.positive, positive);
    assert.equal(edited.data.originalMetadata.negative, negative);
    assert.deepEqual(edited.data.originalMetadata.raw, raw);
    assert.deepEqual(edited.data.metadata.workflow, workflow);
    assert.deepEqual(edited.data.metadata.promptGraph, graph);
    assert.equal(f.service.listImages({ q: 'silver river at dawn' }).items[0].id, id);
    assert.equal(f.service.listImages({ q: 'green distortion' }).items[0].id, id);
    assert.equal(db.prepare('SELECT metadata FROM images WHERE id=?').get(id).metadata, before);
    const reset = await f.service.handle({ method: 'POST', path: `/api/gallery/images/${id}/annotation`, body: { reset: true } });
    assert.equal(reset.data.metadata.positive, positive);
    assert.equal(reset.data.metadata.negative, negative);
    assert.equal(f.service.listImages({ q: 'silver river at dawn' }).total, 0);
    assert.equal(db.prepare('SELECT metadata FROM images WHERE id=?').get(id).metadata, before);
  } finally { db.close(); }
});

test('manual model link and unlink validate references decoded from compact cache without rewriting original metadata', async t => {
  const version = { id: 22, modelId: 11, type: 'Checkpoint', modelName: 'Landscape', name: 'Version one', files: [{ id: 33, name: 'landscape.safetensors', type: 'Model', hashes: { SHA256: 'A'.repeat(64) } }] };
  const f = await fixture(t, ['compact.png'], { getCachedVersion: id => id === version.id ? version : null });
  const id = f.ids['compact.png'], before = await f.service.detail(id);
  const reference = before.relations.find(relation => relation.reference.kind === 'checkpoint');
  assert.equal(reference.canLink, true);
  const db = f.database();
  try {
    const metadataBody = db.prepare('SELECT metadata FROM images WHERE id=?').get(id).metadata;
    assert.ok(Object.hasOwn(JSON.parse(metadataBody), marker));
    const linked = (await f.service.handle({ method: 'POST', path: `/api/gallery/images/${id}/model-links`, body: { referenceKey: reference.referenceKey, modelLinksRevision: before.modelLinksRevision, versionId: 22, fileId: 33 } })).data;
    assert.deepEqual(linked.relations.find(relation => relation.referenceKey === reference.referenceKey).userLink, { versionId: 22, fileId: 33, linkedAt: db.prepare('SELECT linked_at FROM gallery_model_links WHERE image_id=?').get(id).linked_at });
    assert.notEqual(linked.modelLinksRevision, before.modelLinksRevision);
    assert.deepEqual(linked.generationReferences, before.generationReferences);
    assert.deepEqual(linked.originalMetadata, before.originalMetadata);
    assert.equal(db.prepare('SELECT metadata FROM images WHERE id=?').get(id).metadata, metadataBody);
    const unlinked = (await f.service.handle({ method: 'DELETE', path: `/api/gallery/images/${id}/model-links`, body: { referenceKey: reference.referenceKey, modelLinksRevision: linked.modelLinksRevision } })).data;
    assert.equal(unlinked.relations.find(relation => relation.referenceKey === reference.referenceKey).userLink, undefined);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM gallery_model_links WHERE image_id=?').get(id).n, 0);
    assert.deepEqual(unlinked.originalMetadata, before.originalMetadata);
    assert.equal(db.prepare('SELECT metadata FROM images WHERE id=?').get(id).metadata, metadataBody);
  } finally { db.close(); }
});

test('restart reads mixed compact and legacy plain cache without opening originals or migrating stored metadata', async t => {
  const f = await fixture(t, ['compact.png', 'legacy.png']);
  const legacyId = f.ids['legacy.png'], compactId = f.ids['compact.png'];
  const expected = (await f.service.detail(legacyId)).originalMetadata;
  const legacyBody = JSON.stringify(expected, null, 2), db = f.database();
  let compactBody;
  try {
    compactBody = db.prepare('SELECT metadata FROM images WHERE id=?').get(compactId).metadata;
    assert.ok(Object.hasOwn(JSON.parse(compactBody), marker));
    db.prepare('UPDATE images SET metadata=? WHERE id=?').run(legacyBody, legacyId);
  } finally { db.close(); }
  await f.reopen();
  const open = filesystem.open;
  const interception = t.mock.method(filesystem, 'open', async function (file, ...args) {
    const target = relative(f.source, String(file));
    assert.ok(target === '..' || target.startsWith('..' + sep) || isAbsolute(target), 'A cached detail must not reopen its original image');
    return open.call(this, file, ...args);
  });
  try {
    for (const id of [compactId, legacyId, compactId, legacyId]) {
      const detail = (await f.service.handle({ method: 'GET', path: `/api/gallery/images/${id}` })).data;
      assert.deepEqual(detail.originalMetadata, expected);
      assert.deepEqual(flags(detail), [true, true]);
      assert.ok(!Object.hasOwn(detail.originalMetadata, marker));
    }
    assert.equal(f.service.listImages({ metadata: 'present', workflow: 'graph', q: 'cobalt waterfall' }).total, 2);
    const after = f.database();
    try {
      assert.equal(after.prepare('SELECT metadata FROM images WHERE id=?').get(legacyId).metadata, legacyBody, 'Plain legacy JSON is not migrated during startup or detail reads');
      assert.equal(after.prepare('SELECT metadata FROM images WHERE id=?').get(compactId).metadata, compactBody, 'Compact cache is not rewritten during startup or detail reads');
    } finally { after.close(); }
  } finally { interception.mock.restore(); }
});

test('existing native WebP details recover erased prompts from compact and plain cache without rereading files', async t => {
  const bytes = await readFile(new URL('./fixtures/native-generation-archive.webp', import.meta.url));
  const f = await fixture(t, ['native-compact.webp', 'native-plain.webp'], {}, bytes);
  const expected = (await f.service.detail(f.ids['native-compact.webp'])).originalMetadata;
  assert.equal(expected.positive, '고요한 숲의 작은 호수 🌲\n부드러운 아침빛, 수채화');
  const stored = new Map(), db = f.database();
  try {
    for (const [file, id] of Object.entries(f.ids)) {
      const metadata = file.includes('compact') ? JSON.parse(db.prepare('SELECT metadata FROM images WHERE id=?').get(id).metadata) : structuredClone(expected);
      metadata.positive = '';metadata.negative = '';
      const body = JSON.stringify(metadata);stored.set(id, body);
      db.prepare('UPDATE images SET metadata=? WHERE id=?').run(body, id);
    }
  } finally { db.close(); }
  await f.reopen();
  const open = filesystem.open;
  const interception = t.mock.method(filesystem, 'open', async function (file, ...args) {
    const target = relative(f.source, String(file));
    assert.ok(target === '..' || target.startsWith('..' + sep) || isAbsolute(target), 'Recovery must use saved metadata, without reopening the WebP');
    return open.call(this, file, ...args);
  });
  try {
    for (const id of Object.values(f.ids)) {
      const detail = (await f.service.handle({ method: 'GET', path: `/api/gallery/images/${id}` })).data;
      assert.deepEqual(detail.originalMetadata, expected);
      assert.equal(detail.metadata.positive, expected.positive);
    }
    const after = f.database();
    try { for (const [id, body] of stored) assert.equal(after.prepare('SELECT metadata FROM images WHERE id=?').get(id).metadata, body); }
    finally { after.close(); }
  } finally { interception.mock.restore(); }
});
