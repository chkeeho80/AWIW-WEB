import assert from 'node:assert/strict';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { test } from 'node:test';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';
import { classifyModelFamily, effectiveModelFamily, FAMILY_ORDER, FAMILY_DESCRIPTIONS } from '../src/model-families.js';
import { createLibrary } from '../backend/library.mjs';
import { createApp } from '../server.mjs';

const family = args => classifyModelFamily(args).family;

test('short family vocabulary preserves Desktop order and splits Flux variants', () => {
  assert.deepEqual(FAMILY_ORDER.checkpoints, ['IL', 'PONY', 'NAI', 'XL', 'OTHER']);
  assert.deepEqual(FAMILY_ORDER.diffusion, ['ANI', 'CHR', 'ERN', 'F1D', 'F2K', 'H3', 'ID4', 'KR2', 'LTX', 'QWEN', 'QWEN21', 'WAN', 'ZIB', 'ZIT', 'OTHER']);
  assert.deepEqual(FAMILY_ORDER.loras, ['IL', 'PONY', 'NAI', 'XL', 'ANI', 'CHR', 'ERN', 'F1D', 'F1K', 'F1S', 'F2D', 'F2K', 'H3', 'ID4', 'KR2', 'LTX', 'QWEN', 'QWEN21', 'WAN', 'ZIB', 'ZIT', 'OTHER']);
  assert.equal(FAMILY_DESCRIPTIONS.ANI, 'Anima');
  for (const code of ['F1D', 'F1K', 'F1S', 'F2D', 'F2K']) {
    const result = classifyModelFamily({group:'loras', sourceRoot:'D:\\models\\loras', path:`D:\\models\\loras\\${code.toLowerCase()}\\weight.safetensors`, base:code.startsWith('F1') ? 'FLUX.1' : 'FLUX.2'});
    assert.equal(result.family, code); assert.equal(result.familySource, 'folder');
  }
  assert.equal(family({group:'diffusion', path:'/models/F1K/weight.bin'}), 'OTHER');
});

test('directory evidence includes the registered root, prefers nearest family, and respects boundaries', () => {
  assert.equal(family({group:'loras', sourceRoot:'/models/PONY', path:'/models/PONY/weight.safetensors', base:'SDXL'}), 'PONY');
  assert.equal(family({group:'loras', sourceRoot:'/models', path:'/models/PONY/IL/nested/weight.safetensors'}), 'IL');
  assert.equal(family({group:'loras', sourceRoot:'/PONY/models', path:'/PONY/models/weight.safetensors'}), 'OTHER');
  assert.equal(family({group:'loras', sourceRoot:'/models', path:'/models-extra/PONY/weight.safetensors'}), 'OTHER');
  assert.equal(family({group:'loras', sourceRoot:'/models', path:'/models/../PONY/weight.safetensors'}), 'OTHER');
  assert.equal(family({group:'loras', sourceRoot:'/models', path:'/models/PONY.safetensors'}), 'OTHER');
  assert.equal(family({group:'loras', sourceRoot:'C:\\models\\PONY', path:'C:\\models\\PONY-other\\weight.safetensors'}), 'OTHER');
  assert.equal(family({group:'other', path:'/models/PONY/vae.bin', base:'Pony'}), 'OTHER');
});

test('recognized specific metadata can fill a family but broad Flux names and filename guesses cannot', () => {
  for (const [base, expected] of [['Flux.1 D','F1D'], ['Flux.1 Krea','F1K'], ['Flux.1 S','F1S'], ['Flux.2 D','F2D'], ['Flux.2 Klein 9B-base','F2K'], ['Pony V7','PONY'], ['Anima','ANI'], ['ZImageTurbo','ZIT'], ['SDXL','XL']]) {
    const result = classifyModelFamily({group:'loras', path:'/models/weight.bin', metadataSummary:{baseModel:base}});
    assert.equal(result.family, expected); assert.equal(result.familySource, 'metadata'); assert.equal(result.familyEvidence, base);
  }
  for (const base of ['FLUX.1','FLUX.2','Unknown','SD 1.5','my-pony-model']) assert.equal(family({group:'loras', path:'/models/weight.bin', base}), 'OTHER');
  assert.equal(family({group:'loras', path:'/models/pony-version.safetensors', base:'Pony', baseSource:'filename'}), 'OTHER');
  assert.equal(family({group:'loras', path:'/models/weight.bin', metadata:{'modelspec.architecture':'stable-diffusion-xl-v1-base/lora'}}), 'XL');
  assert.equal(family({group:'loras', path:'/models/weight.bin', metadataSummary:{baseModel:'stable-diffusion-xl-v1-base'}, metadata:{base_model:'Pony'}}), 'PONY');
  assert.equal(family({group:'loras', path:'/models/F1S/weight.bin', metadataSummary:{baseModel:'Flux.1 D'}}), 'F1S');
});

test('current provider evidence fills only unknown families with exact supported aliases', () => {
  assert.deepEqual(effectiveModelFamily({group:'loras', family:'OTHER'}, 'Krea 2'), {family:'KR2', familySource:'civitai', familyEvidence:'Krea 2'});
  const local = {group:'loras', family:'PONY', familySource:'folder', familyEvidence:'PONY'};
  assert.deepEqual(effectiveModelFamily(local, 'NoobAI'), {family:'PONY', familySource:'folder', familyEvidence:'PONY'});
  assert.equal(effectiveModelFamily({group:'loras', family:'XL', familySource:'metadata'}, 'Pony').family, 'XL');
  for (const base of ['FLUX.1', 'unknown', 'Pony-ish', null, 42]) assert.equal(effectiveModelFamily({group:'loras', family:'OTHER'}, base).family, 'OTHER');
  assert.equal(effectiveModelFamily({group:'diffusion', family:'OTHER'}, 'Pony').family, 'OTHER');
  assert.equal(effectiveModelFamily({group:'other', family:'OTHER'}, 'Pony').family, 'OTHER');
});

test('MiniMax H3 aliases classify generation weights and LoRAs without promoting auxiliary files or filename guesses', () => {
  for (const group of ['diffusion','loras']) {
    for (const base of ['H3','MiniMax H3','MiniMax-H3','MiniMax H3 Video','MiniMaxAI/MiniMax-H3']) {
      assert.equal(family({group,path:'/models/renamed.safetensors',metadata:{base_model:base}}), 'H3');
    }
    assert.equal(family({group,sourceRoot:'/models',path:'/models/H3/renamed.safetensors'}), 'H3');
  }
  assert.equal(FAMILY_DESCRIPTIONS.H3, 'MiniMax H3 Video');
  assert.equal(family({group:'diffusion',path:'/models/minimax_h3_fl2va_pruned_int8_convrot.safetensors',base:'MiniMax H3',baseSource:'filename'}), 'OTHER');
  assert.equal(family({group:'other',path:'/models/H3/minimax_h3_video_vae_int8_convrot.safetensors',base:'MiniMax H3'}), 'OTHER');
  assert.equal(family({group:'checkpoints',path:'/models/H3/unknown.safetensors',metadata:{base_model:'MiniMax H3'}}), 'OTHER');
  assert.equal(effectiveModelFamily({group:'diffusion',family:'OTHER'},'MiniMax H3').family, 'H3');
});

async function context(t) {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'awiw-family-test-'));
  const folder = path.join(root, 'loras'), dataDir = path.join(root, 'data');
  await fs.mkdir(folder);
  const result = {root, folder, dataDir, library:await createLibrary({dataDir})};
  t.after(async () => {
    result.cache?.close();
    await result.app?.close();
    await result.library.close();
    const relative = path.relative(path.resolve(tmpdir()), path.resolve(root));
    assert.ok(relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`) && path.basename(root).startsWith('awiw-family-test-'));
    await fs.rm(root, {recursive:true, force:true});
  });
  return result;
}
async function writeModel(file, metadata = {}) {
  await fs.mkdir(path.dirname(file), {recursive:true});
  const header = Buffer.from(JSON.stringify({__metadata__:metadata, weight:{dtype:'F16', shape:[1], data_offsets:[0,2]}}));
  const prefix = Buffer.alloc(8); prefix.writeBigUInt64LE(BigInt(header.length));
  const bytes = Buffer.concat([prefix, header, Buffer.from([0,0])]);
  await fs.writeFile(file, bytes); return bytes;
}
async function until(read, done) {
  const started = Date.now();
  while (Date.now() - started < 10000) {
    const result = read(); if (done(result)) return result;
    await pause(5);
  }
  assert.fail('Background family fixture operation did not finish.');
}
async function scan(library, source) {
  await library.scanSource(source.id);
  const done = await until(() => library.listSources().find(row => row.id === source.id), row => row.status !== 'scanning');
  assert.equal(done.status, 'ready', done.error);
}

test('a real asset scan recognizes renamed H3 diffusion tensors while filename-only and component files stay unclassified', async t => {
  const ctx = await context(t), diffusionFolder = path.join(ctx.root, 'diffusion_models'), encoderFolder = path.join(ctx.root, 'text_encoders');
  await fs.mkdir(diffusionFolder); await fs.mkdir(encoderFolder);
  const primary = path.join(diffusionFolder, 'renamed-primary.safetensors');
  const header = Buffer.from(JSON.stringify({'video_patch_proj.weight':{dtype:'F16',shape:[1],data_offsets:[0,2]},'audio_patch_proj.weight':{dtype:'F16',shape:[1],data_offsets:[2,4]}}));
  const prefix = Buffer.alloc(8); prefix.writeBigUInt64LE(BigInt(header.length));
  await fs.writeFile(primary, Buffer.concat([prefix,header,Buffer.alloc(4)]));
  await writeModel(path.join(diffusionFolder, 'minimax_h3_fl2va_pruned_int8_convrot.safetensors'));
  await writeModel(path.join(encoderFolder, 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'));
  for (const folder of [diffusionFolder,encoderFolder]) { const source = await ctx.library.addSource(folder); await scan(ctx.library,source); }
  const h3 = ctx.library.listModels({group:'diffusion',family:'H3'});
  assert.equal(h3.total,1); assert.equal(h3.items[0].path,primary);
  assert.equal(h3.items[0].base,'MiniMax H3'); assert.equal(h3.items[0].baseSource,'tensor');
  assert.equal(h3.items[0].baseConfidence,'inferred'); assert.equal(h3.items[0].familySource,'tensor');
  assert.match(h3.items[0].familyEvidence,/video_patch_proj\.weight/);
  assert.equal(ctx.library.getModel(h3.items[0].id).family,'H3');
  assert.equal(ctx.library.listModels({group:'other'}).total,2);
  assertCategoryPartition(ctx.library);
});

function assertCategoryPartition(library, filters = {}) {
  const all = library.listModels({...filters, limit:500});
  const ids = [];
  assert.equal(all.facets.groups.reduce((sum, row) => sum + row.count, 0), all.facets.total);
  for (const group of ['checkpoints','diffusion','loras','other']) {
    const category = library.listModels({...filters, group, limit:500});
    if (!filters.status || filters.status === 'all') assert.equal(category.total, all.facets.groups.find(row => row.id === group).count);
    ids.push(...category.items.map(item => item.id));
    if (group !== 'other') assert.ok(category.items.every(item => item.group === group && item.family !== 'OTHER'));
    else assert.ok(category.items.every(item => item.group === 'other' || item.family === 'OTHER'));
  }
  assert.equal(ids.length, new Set(ids).size, 'An asset belongs to exactly one navigation category');
  assert.deepEqual(ids.sort(), all.items.map(item => item.id).sort(), 'The category union contains every All models asset');
}

test('scan, family filters, and facets keep subtypes separate while aggregating OTHER', async t => {
  const ctx = await context(t);
  for (const code of ['F1D','F1S','F2D','F2K']) await writeModel(path.join(ctx.folder, code, 'weight.safetensors'), {base_model:code.startsWith('F1')?'FLUX.1':'FLUX.2'});
  await writeModel(path.join(ctx.folder, 'unclassified.safetensors'));
  await writeModel(path.join(ctx.folder, 'legacy.safetensors'), {base_model:'SD 1.5'});
  const source = await ctx.library.addSource(ctx.folder); await scan(ctx.library, source);
  const all = ctx.library.listModels(); assert.equal(all.total, 6);
  assert.equal(ctx.library.listModels({base:'FLUX.1'}).total, 2);
  for (const code of ['F1D','F1S','F2D','F2K']) {
    const scoped = ctx.library.listModels({group:'loras', family:code.toLowerCase()});
    assert.equal(scoped.total, 1); assert.equal(scoped.items[0].family, code);
    assert.equal(scoped.items[0].familySource, 'folder');
    assert.equal(scoped.facets.familyGroups.find(row => row.family === 'OTHER').count, 2);
  }
  assert.equal(ctx.library.listModels({family:'OTHER'}).total, 2);
  const other = ctx.library.listModels({group:'other'});
  assert.equal(other.total, 2); assert.ok(other.items.every(item => item.group === 'loras' && item.family === 'OTHER'));
  assert.equal(other.facets.total, 6);
  assert.equal(other.facets.groups.find(row => row.id === 'other').count, 2);
  assert.equal(other.facets.groups.find(row => row.id === 'loras').count, 4);
  assert.equal(ctx.library.listModels({group:'loras',family:'OTHER'}).total, 0);
  assertCategoryPartition(ctx.library);
  assert.equal(ctx.library.listModels({family:'F1D', base:'FLUX.2'}).total, 0);
  assert.equal(ctx.library.listModels({family:'F1D', sourceId:'not-registered'}).facets.familyGroups.length, 0);
  assert.throws(() => ctx.library.listModels({family:'INVALID'}), /Unknown model family/);
  assert.throws(() => ctx.library.listModels({family:2}), /must be strings/);
  await writeModel(path.join(ctx.folder, 'unclassified.safetensors'), {base_model:'Chroma'});
  await scan(ctx.library, source);
  assert.equal(ctx.library.listModels({family:'CHR'}).total, 1);
  assert.equal(ctx.library.listModels({family:'OTHER'}).total, 1);
  assertCategoryPartition(ctx.library);
});

test('one Other category partitions unknown families from every model type without rewriting their types', async t => {
  const ctx = await context(t);
  for (const [folder, base] of [['checkpoints','Pony'], ['diffusion_models','Anima'], ['loras','Krea 2']]) {
    const root = path.join(ctx.root, folder);
    await writeModel(path.join(root, 'known.safetensors'), {base_model:base});
    await writeModel(path.join(root, 'unknown.safetensors'));
    const source = await ctx.library.addSource(root); await scan(ctx.library, source);
  }
  const componentRoot = path.join(ctx.root, 'vae');
  await writeModel(path.join(componentRoot, 'component.safetensors'));
  const componentSource = await ctx.library.addSource(componentRoot); await scan(ctx.library, componentSource);
  const all = ctx.library.listModels({limit:500});
  assert.equal(all.total, 7);
  assert.deepEqual(all.facets.groups.map(row => [row.id,row.count]), [['checkpoints',1],['diffusion',1],['loras',1],['other',4]]);
  const other = ctx.library.listModels({group:'other'});
  assert.deepEqual(other.items.map(item => item.group).sort(), ['checkpoints','diffusion','loras','other']);
  for (const group of ['checkpoints','diffusion','loras']) assert.equal(ctx.library.listModels({group,family:'OTHER'}).total, 0);
  assert.equal(ctx.library.listModels({family:'OTHER'}).total, 4);
  for (const item of other.items) assert.equal(ctx.library.getModel(item.id).group, item.group);
  assertCategoryPartition(ctx.library);
  assertCategoryPartition(ctx.library, {q:'unknown'});
  assertCategoryPartition(ctx.library, {sourceId:componentSource.id});
});

test('cached Civitai classification stays identical in cards, detail, family filters, and Other facets', async t => {
  const ctx = await context(t);
  const checkpointFolder = path.join(ctx.root, 'checkpoints'), componentFolder = path.join(ctx.root, 'vae');
  for (const name of ['A-unknown','B-remote','C-retained','D-stale']) await writeModel(path.join(ctx.folder, name + '.safetensors'));
  await writeModel(path.join(ctx.folder, 'PONY', 'E-local.safetensors'));
  for (const name of ['F-remote','G-unknown']) await writeModel(path.join(checkpointFolder, name + '.safetensors'));
  await writeModel(path.join(componentFolder, 'H-component.safetensors'));
  const sources = [];
  for (const folder of [ctx.folder, checkpointFolder, componentFolder]) {
    const source = await ctx.library.addSource(folder); sources.push(source); await scan(ctx.library, source);
  }
  const cache = ctx.cache = new DatabaseSync(path.join(ctx.dataDir, 'civitai.sqlite3'));
  cache.exec('CREATE TABLE matches(asset_id TEXT PRIMARY KEY, revision TEXT NOT NULL, data TEXT NOT NULL)');
  ctx.library.attachCivitaiMetadata();
  const indexed = ctx.library.listModels({limit:500}).items;
  const byName = name => indexed.find(item => item.name === name);
  async function match(name, baseModel, {status='matched', stale=false} = {}) {
    const id = byName(name).id;
    await ctx.library.hashModel(id, {profile:'sha256'}); await ctx.library.waitForHash(id);
    const item = ctx.library.getModel(id);
    const revision = [item.id,item.path,item.sizeBytes,item.modifiedAt,item.hash].join('|');
    cache.prepare('INSERT INTO matches VALUES(?,?,?) ON CONFLICT(asset_id) DO UPDATE SET revision=excluded.revision,data=excluded.data').run(id, revision + (stale ? '-old' : ''), JSON.stringify({status,version:{baseModel}}));
    return id;
  }
  const remote = await match('B-remote', 'Illustrious');
  await match('C-retained', 'Krea 2', {status:'unavailable'});
  const stale = await match('D-stale', 'Flux.1 D', {stale:true});
  const local = await match('E-local', 'NoobAI');
  await match('F-remote', 'SDXL 1.0');
  const all = ctx.library.listModels({sort:'name',limit:500});
  assert.equal(all.total, 8); assert.equal(all.facets.total, 8);
  assert.equal(all.facets.groups.find(row => row.id === 'other').count, 4);
  assert.equal(all.facets.groups.find(row => row.id === 'loras').count, 3);
  assert.equal(all.facets.groups.find(row => row.id === 'checkpoints').count, 1);
  assert.equal(all.facets.familyGroups.find(row => row.group === 'loras' && row.family === 'OTHER').count, 2);
  assert.equal(ctx.library.getModel(remote).family, 'IL');
  assert.equal(ctx.library.getModel(remote).familySource, 'civitai');
  assert.equal(ctx.library.getModel(remote).familyEvidence, 'Illustrious');
  assert.equal(ctx.library.getModel(local).family, 'PONY');
  assert.equal(ctx.library.getModel(local).familySource, 'folder');
  assert.equal(ctx.library.getModel(stale).family, 'OTHER');
  for (const item of all.items) assert.equal(item.family, ctx.library.getModel(item.id).family);
  const first = ctx.library.listModels({group:'other',sort:'name',limit:2});
  const second = ctx.library.listModels({group:'other',sort:'name',limit:2,offset:2});
  assert.equal(first.total, 4); assert.equal(first.facets.total, 8);
  assert.deepEqual([...first.items,...second.items].map(item => item.name), ['A-unknown','D-stale','G-unknown','H-component']);
  assert.deepEqual([...first.items,...second.items].map(item => item.group), ['loras','loras','checkpoints','other']);
  assert.equal(ctx.library.listModels({group:'loras',family:'OTHER'}).total, 0);
  assert.equal(ctx.library.listModels({family:'OTHER'}).total, 4);
  assertCategoryPartition(ctx.library);
  assertCategoryPartition(ctx.library, {metadata:'synced'});
  assertCategoryPartition(ctx.library, {metadata:'missing'});
  assert.equal(ctx.library.listModels({group:'loras',family:'IL',metadata:'synced',status:'available',sourceId:sources[0].id}).items[0].id, remote);
  assert.equal(ctx.library.listModels({family:'IL',metadata:'missing'}).total, 0);
  const searched = ctx.library.listModels({q:'IL',sourceId:sources[0].id});
  assert.equal(searched.total, 1); assert.equal(searched.items[0].id, remote); assert.equal(searched.facets.total, 1);
  assert.equal(ctx.library.listModels({group:'other',status:'missing'}).total, 0);
  assert.equal(ctx.library.listModels({group:'other',sourceId:sources[1].id}).total, 1);
  assert.equal(ctx.library.listModels({group:'other',sourceId:'absent'}).facets.total, 0);
  // Cache updates apply immediately, with no second asset scan or remote call.
  const lastScan = ctx.library.listSources().find(source => source.id === sources[0].id).lastScanAt;
  await match('D-stale', 'Flux.1 D');
  assert.equal(ctx.library.getModel(stale).family, 'F1D');
  assert.equal(ctx.library.listModels({group:'other'}).total, 3);
  assert.ok(!ctx.library.listModels({group:'other'}).items.some(item => item.id === stale));
  assert.ok(ctx.library.listModels({group:'loras'}).items.some(item => item.id === stale));
  assertCategoryPartition(ctx.library);
  assert.equal(ctx.library.listSources().find(source => source.id === sources[0].id).lastScanAt, lastScan);
  // Changed content must stop using the former remote family's cached evidence.
  await writeModel(byName('B-remote').path, {'modelspec.title':'Changed local content'});
  await scan(ctx.library, sources[0]);
  assert.equal(ctx.library.getModel(remote).family, 'OTHER');
  assert.equal(ctx.library.listModels({family:'IL'}).total, 0);
  assert.equal(ctx.library.listModels({group:'other'}).total, 4);
  assert.ok(!ctx.library.listModels({group:'loras'}).items.some(item => item.id === remote));
  assertCategoryPartition(ctx.library);
  // Unavailable roots preserve the record, but cannot project current remote evidence.
  const offline = path.join(ctx.root, 'offline'); await fs.rename(checkpointFolder, offline);
  await ctx.library.scanSource(sources[1].id);
  await until(() => ctx.library.listSources().find(source => source.id === sources[1].id), source => source.status !== 'scanning');
  assert.equal(ctx.library.getModel(byName('F-remote').id).family, 'OTHER');
  assert.equal(ctx.library.listModels({group:'other',status:'unverified'}).total, 2);
  assert.equal(ctx.library.listModels({family:'XL'}).total, 0);
  assertCategoryPartition(ctx.library, {status:'unverified'});
  await fs.rename(offline, checkpointFolder);
});

test('additive migration backfills cached paths without reading assets or changing IDs and hashes', async t => {
  const ctx = await context(t);
  const file = path.join(ctx.folder, 'F1S', 'weight.safetensors');
  const bytes = await writeModel(file, {base_model:'FLUX.1'});
  const source = await ctx.library.addSource(ctx.folder); await scan(ctx.library, source);
  const original = ctx.library.listModels().items[0];
  await ctx.library.hashModel(original.id);
  const hashed = await until(() => ctx.library.getModel(original.id), row => row.hashStatus !== 'hashing');
  assert.equal(hashed.hashStatus, 'ready');
  const lastScanAt = ctx.library.listSources()[0].lastScanAt;
  await ctx.library.close();
  const db = new DatabaseSync(path.join(ctx.dataDir, 'library.sqlite3'));
  db.exec('DROP INDEX models_family; ALTER TABLE models DROP COLUMN family; PRAGMA user_version=2;');
  const before = db.prepare('SELECT * FROM models WHERE id=?').get(original.id);
  const details = JSON.parse(before.metadata_details); delete details.familySource; delete details.familyEvidence;
  db.prepare('UPDATE models SET metadata_details=? WHERE id=?').run(JSON.stringify(details), original.id); db.close();
  // An unavailable root proves that opening the library performs no model rescan.
  const unavailable = path.join(ctx.root, 'offline'); await fs.rename(ctx.folder, unavailable);
  ctx.library = await createLibrary({dataDir:ctx.dataDir});
  const migrated = ctx.library.getModel(original.id);
  assert.equal(migrated.id, original.id); assert.equal(migrated.sourceId, source.id);
  assert.equal(migrated.family, 'F1S'); assert.equal(migrated.familySource, 'folder');
  assert.equal(migrated.base, original.base); assert.equal(migrated.hash, hashed.hash);
  assert.deepEqual(migrated.hashes, hashed.hashes); assert.deepEqual(migrated.metadata, original.metadata);
  assert.equal(ctx.library.listSources()[0].lastScanAt, lastScanAt);
  assert.equal(ctx.library.listModels({family:'F1S'}).total, 1);
  await fs.rename(unavailable, ctx.folder); assert.deepEqual(await fs.readFile(file), bytes);
  await ctx.library.close(); ctx.library = await createLibrary({dataDir:ctx.dataDir});
  assert.equal(ctx.library.getModel(original.id).family, 'F1S');
});

test('HTTP family query is forwarded and base query remains available', async t => {
  const ctx = await context(t);
  await writeModel(path.join(ctx.folder, 'F1D', 'first.safetensors'), {base_model:'FLUX.1'});
  await writeModel(path.join(ctx.folder, 'F1S', 'second.safetensors'), {base_model:'FLUX.1'});
  const source = await ctx.library.addSource(ctx.folder); await scan(ctx.library, source);
  await ctx.library.close(); ctx.app = await createApp({dataDir:ctx.dataDir});
  await listenForFetch(ctx.app.server);
  const url = `http://127.0.0.1:${ctx.app.server.address().port}`;
  const scoped = await fetch(`${url}/api/models?family=F1S`).then(response => response.json());
  assert.equal(scoped.total, 1); assert.equal(scoped.items[0].family, 'F1S');
  assert.equal(scoped.facets.familyGroups.length, 2);
  const oldQuery = await fetch(`${url}/api/models?base=FLUX.1`).then(response => response.json());
  assert.equal(oldQuery.total, 2);
  assert.equal((await fetch(`${url}/api/models?family=typo`)).status, 400);
});
