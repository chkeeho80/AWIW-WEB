import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server.mjs';
import { createModelQueries } from '../backend/model-queries.mjs';
import { modelSummary } from '../backend/model-summary.mjs';
import { inspectModelStructure } from '../backend/model-structure.mjs';
import { lotusHeader, upsamplerHeader } from './helpers/model-structure-fixtures.mjs';

const revision = model => [model.id, model.path, model.sizeBytes, model.modifiedAt, model.hash].join('|');
const bytes = value => Buffer.byteLength(JSON.stringify(value));
const reject400 = error => error.statusCode === 400;

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'awiw-model-queries-'));
  const folder = path.join(root, 'loras'), dataDir = path.join(root, 'data');
  await mkdir(folder);
  const originalMetadata = { ss_base_model_version: 'sdxl_base_v1-0', ss_network_module: 'networks.lora', trigger_words: 'soft light', notes: 'embedded-data-'.repeat(10000) };
  const header = Buffer.from(JSON.stringify({ __metadata__: originalMetadata, 'lora_unet_test.lora_down.weight': { dtype: 'F32', shape: [1], data_offsets: [0, 4] } }));
  const length = Buffer.alloc(8); length.writeBigUInt64LE(BigInt(header.length));
  for (const name of ['alpha', 'beta']) await writeFile(path.join(folder, name + '.safetensors'), Buffer.concat([length, header, Buffer.alloc(4)]));
  let remoteCalls = 0;
  const app = await createApp({ dataDir, civitaiOptions: { fetchImpl: async () => { remoteCalls++; assert.fail('Model queries must remain offline.'); } } });
  app.activity.stop();
  await listenForFetch(app.server);
  const url = 'http://127.0.0.1:' + app.server.address().port;
  const source = await app.library.addSource(folder);
  await app.library.scanSource(source.id); await app.library.waitForScan(source.id);
  const models = app.library.listModels({ sort: 'name' }).items;
  const version = app.civitai.storeVersion({ id: 101, modelId: 100, name: 'Version one', modelName: 'Catalog title', creator: 'Creator', baseModel: 'SDXL', type: 'LoRA', triggerWords: ['remote trigger'], tags: ['portrait'], description: 'long-description-'.repeat(10000),
    files: [{ id: 102, name: 'alpha.safetensors', format: 'SafeTensor', hashes: { SHA256: 'A'.repeat(64) }, metadata: { note: 'file-metadata-'.repeat(5000) } }],
    images: Array.from({ length: 12 }, (_, index) => ({ type: index ? 'image' : 'video', url: `https://image.civitai.com/example-${index}/width=450/image.jpeg`, width: 512, height: 768, meta: { prompt: 'image-prompt-'.repeat(5000) } })),
  });
  const db = new DatabaseSync(path.join(dataDir, 'civitai.sqlite3'));
  const match = { status: 'matched', checkedAt: '2026-09-30T00:00:00Z', modelId: 100, versionId: 101, fileId: 102, version };
  const saveMatch = (model, value = match, fileRevision = revision(model)) => db.prepare('INSERT INTO matches VALUES(?,?,?) ON CONFLICT(asset_id) DO UPDATE SET revision=excluded.revision,data=excluded.data').run(model.id, fileRevision, JSON.stringify(value));
  saveMatch(models[0]);
  t.after(async () => {
    db.close(); await app.close();
    assert.equal(path.dirname(root), tmpdir()); assert.ok(path.basename(root).startsWith('awiw-model-queries-'));
    await rm(root, { recursive: true, force: true });
  });
  return { app, models, source, version, match, saveMatch, db, originalMetadata, get remoteCalls() { return remoteCalls; },
    async get(route) { const response = await fetch(url + route); return { status: response.status, data: await response.json() }; } };
}

test('shared model queries and HTTP preserve full records while summary pages avoid inspection payloads', async t => {
  const f = await fixture(t);
  const before = f.app.activity.store.list({ limit: 100 });
  const full = f.app.modelQueries.list({ sort: 'name' });
  assert.deepEqual((await f.get('/api/models?sort=name')).data, full);
  assert.deepEqual((await f.get('/api/models?sort=name&view=full')).data, full);
  const summary = f.app.modelQueries.list({ sort: 'name', view: 'summary' });
  assert.deepEqual((await f.get('/api/models?sort=name&view=summary')).data, summary);
  assert.deepEqual(summary.items, full.items.map(modelSummary));
  assert.deepEqual(summary.facets, full.facets);
  assert.equal(summary.total, full.total);
  assert.ok(bytes(summary) < bytes(full) / 20, 'The summary must substantially reduce the real large-provider fixture.');
  const [item] = summary.items;
  assert.equal(item.metadata, undefined); assert.equal(item.metadataSources, undefined); assert.equal(item.metadataSummary.description, undefined);
  assert.equal(item.civitai.version.images, undefined); assert.equal(item.civitai.version.files, undefined);
  assert.equal(item.path, full.items[0].path); assert.equal(item.fileRevision, full.items[0].fileRevision);
  assert.equal(item.displayName, 'Catalog title'); assert.equal(item.metadataSummary.version, 'Version one');
  assert.deepEqual(item.remoteMedia, full.items[0].remoteMedia);
  const detail = f.app.modelQueries.read(item.id);
  assert.deepEqual((await f.get('/api/models/' + item.id)).data, detail);
  assert.deepEqual(detail.metadata, f.models[0].metadata); assert.equal(detail.civitai.version.images.length, 12);
  assert.ok(detail.metadataSummary.description.length > 100000);
  assert.deepEqual(f.app.activity.store.list({ limit: 100 }), before, 'Read operations must not create or update activities.');
  assert.equal(f.remoteCalls, 0); assert.deepEqual(f.app.civitai.jobs(), []);
});

test('summary and full queries use identical filtering, categories, paging and validation', async t => {
  const f = await fixture(t);
  for (const query of [{}, { sort: 'name', limit: 1 }, { sort: 'name', offset: 1, limit: 1 }, { q: 'Catalog title' }, { sourceId: f.source.id }, { group: 'loras' }, { family: 'XL' }, { metadata: 'synced' }, { metadata: 'missing' }, { scope: 'components' }]) {
    const full = f.app.modelQueries.list(query), summary = f.app.modelQueries.list({ ...query, view: 'summary' });
    assert.equal(summary.total, full.total); assert.deepEqual(summary.facets, full.facets);
    assert.deepEqual(summary.items, full.items.map(modelSummary));
  }
  for (const query of [{ view: 'unknown' }, { limit: 0 }, { offset: -1 }, { limit: 1.5 }, { sort: 'unknown' }, { offset: false }, { limit: true }, { offset: null }, { limit: [] }]) assert.throws(() => f.app.modelQueries.list(query), reject400);
  for (const input of [null, [], 'invalid', 42]) assert.throws(() => f.app.modelQueries.list(input), reject400);
  for (const id of [undefined, null, '', ' ', {}, [], 42]) assert.throws(() => f.app.modelQueries.read(id), reject400);
  for (const query of ['view=unknown', 'limit=0', 'offset=-1', 'limit=1.5', 'sort=unknown']) assert.equal((await f.get('/api/models?' + query)).status, 400);
  assert.deepEqual(f.app.modelQueries.list({ offset: '', q: '', sort: '' }), f.app.modelQueries.list());
  assert.deepEqual((await f.get('/api/models?offset=&q=&sort=')).data, f.app.modelQueries.list());
  assert.throws(() => f.app.modelQueries.list({ limit: '' }), reject400);
  assert.equal((await f.get('/api/models?limit=')).status, 400);
  assert.equal((await f.get('/api/models/not-found')).status, 404);
  assert.throws(() => f.app.modelQueries.read('not-found'), error => error.statusCode === 404);
  const db = new DatabaseSync(path.join(path.dirname(path.dirname(f.models[0].path)), 'data', 'library.sqlite3'));
  try { db.prepare('UPDATE models SET metadata_details=? WHERE id=?').run('{malformed', f.models[1].id); } finally { db.close(); }
  const legacyFull = f.app.modelQueries.list({ sort: 'name' }), legacySummary = f.app.modelQueries.list({ sort: 'name', view: 'summary' });
  assert.deepEqual(legacySummary.items, legacyFull.items.map(modelSummary), 'Malformed cached details retain the legacy empty fallback.');
});

test('summary decoration preserves unavailable/stale matches, disabled media and legacy first covers', async t => {
  const f = await fixture(t), model = f.models[0];
  for (const value of [{ ...f.match, status: 'unavailable' }, { ...f.match, refreshStatus: 'error', refreshError: 'Provider offline' }, { ...f.match, version: { ...f.version, images: [{ url: 'https://image.civitai.com/legacy/width=450/image.jpeg', width: 640, height: 960 }] } }, { ...f.match, version: { ...f.version, images: [{ type: 'video', url: 'https://image.civitai.com/legacy/width=450/image.jpeg', previewUrl: '/api/civitai/media/old-poster', width: 640, height: 960 }] } }]) {
    f.saveMatch(model, value);
    const [summary] = f.app.modelQueries.list({ sort: 'name', view: 'summary' }).items;
    assert.deepEqual(summary, modelSummary(f.app.modelQueries.read(model.id)));
  }
  f.saveMatch(model, f.match, 'changed-file-revision');
  let [summary] = f.app.modelQueries.list({ sort: 'name', view: 'summary' }).items;
  assert.equal(summary.civitai.status, 'stale'); assert.equal(summary.displayName, undefined); assert.equal(summary.remotePreview, undefined);
  assert.deepEqual(summary, modelSummary(f.app.modelQueries.read(model.id)));
  f.saveMatch(model);
  await f.app.civitai.handle({ method: 'POST', path: '/api/civitai/settings', body: { mediaEnabled: false } });
  [summary] = f.app.modelQueries.list({ sort: 'name', view: 'summary' }).items;
  assert.equal(summary.remoteMedia, null); assert.equal(summary.remotePreview, null);
  assert.deepEqual(summary, modelSummary(f.app.modelQueries.read(model.id)));
  assert.equal(f.remoteCalls, 0);
});

test('summary projection follows provenance decoration and never exposes its large metadata', () => {
  const base = { id: 'model', name: 'Local', path: 'C:\\models\\model.safetensors', metadataSummary: {} };
  const decorated = { ...base, displayName: 'Archive title', metadataSummary: { title: 'Archive title', version: 'Archived version', description: 'x'.repeat(100000) }, remotePreviewSource: 'civarchive', remotePreview: '/api/asset-provenance/media/cover', remoteMedia: { type: 'image', previewUrl: '/api/asset-provenance/media/cover', meta: { prompt: 'x'.repeat(100000) } }, provenancePrimary: { id: 'primary', provider: 'civarchive', verified: true } };
  const queries = createModelQueries({ library: { listModels: () => ({ items: [base], total: 1, facets: {} }), getModel: () => base }, hashEnrichment: { decorateModel: item => item }, civitai: { decorate: item => item, decorateSummaries: items => items }, assetProvenance: { decorate: () => decorated } });
  assert.deepEqual(queries.read('model'), decorated);
  const [summary] = queries.list({ view: 'summary' }).items;
  assert.equal(summary.displayName, 'Archive title'); assert.equal(summary.metadataSummary.version, 'Archived version');
  assert.equal(summary.metadataSummary.description, undefined); assert.equal(summary.remoteMedia.meta, undefined);
  assert.equal(summary.path, base.path); assert.deepEqual(summary.provenancePrimary, decorated.provenancePrimary);
});

test('structural purpose evidence survives identical full and summary reads without raw inspection metadata', async t => {
  const f=await fixture(t),dataDir=path.join(path.dirname(path.dirname(f.models[0].path)),'data');
  const db=new DatabaseSync(path.join(dataDir,'library.sqlite3'));
  try {
    for(const header of [lotusHeader(),upsamplerHeader()]) {
      const structure=inspectModelStructure(header),row=db.prepare('SELECT metadata_details FROM models WHERE id=?').get(f.models[0].id);
      db.prepare('UPDATE models SET metadata_details=? WHERE id=?').run(JSON.stringify({...JSON.parse(row.metadata_details),modelStructure:structure,rawInspection:'private'.repeat(10000)}),f.models[0].id);
      const full=f.app.modelQueries.list({sort:'name'}),summary=f.app.modelQueries.list({sort:'name',view:'summary'});
      assert.deepEqual(summary.items,full.items.map(modelSummary));
      assert.deepEqual(summary.items[0].modelStructure,structure);
      assert.equal(summary.items[0].rawInspection,undefined);assert.equal(summary.items[0].metadata,undefined);
    }
  } finally {db.close();}
});

test('HTTP model folder selection reaches the shared query and preserves complete folder navigation',async t=>{
  const f=await fixture(t),dataDir=path.join(path.dirname(path.dirname(f.models[0].path)),'data');
  const db=new DatabaseSync(path.join(dataDir,'library.sqlite3'));
  try{db.prepare('UPDATE models SET folder=? WHERE id=?').run('Nested_%!',f.models[0].id);db.prepare('UPDATE models SET folder=? WHERE id=?').run(path.join('Nested_%!','Child'),f.models[1].id);}finally{db.close();}
  const query={scope:'models',sourceId:f.source.id,folder:'Nested_%!',sort:'name',limit:1,view:'summary'},page=f.app.modelQueries.list(query);
  assert.equal(page.total,2);assert.equal(page.items.length,1);assert.equal(page.facets.folders.length,2);
  const http=await f.get('/api/models?'+new URLSearchParams(query));assert.equal(http.status,200);assert.deepEqual(http.data,page);
  const child=await f.get('/api/models?'+new URLSearchParams({...query,folder:path.join('Nested_%!','Child')}));
  assert.equal(child.status,200);assert.equal(child.data.total,1);assert.equal(child.data.items[0].id,f.models[1].id);
  assert.deepEqual(child.data.facets.folders,page.facets.folders);
  for(const folder of ['',undefined])assert.equal(f.app.modelQueries.list({...query,folder}).total,2);
  assert.equal((await f.get('/api/models?folder='+encodeURIComponent('../outside'))).status,400);
  assert.equal(f.remoteCalls,0);
});
