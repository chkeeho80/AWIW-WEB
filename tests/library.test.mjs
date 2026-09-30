import assert from 'node:assert/strict';
import { test } from 'node:test';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';
import { createLibrary } from '../backend/library.mjs';

async function fixture(t, name = 'checkpoints') {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'awiw-library-test-'));
  const folder = path.join(root, name), dataDir = path.join(root, 'data');
  await fs.mkdir(folder);
  const context = { root, folder, dataDir, library: await createLibrary({ dataDir }) };
  t.after(async () => {
    await context.library.close();
    const relative = path.relative(path.resolve(tmpdir()), path.resolve(root));
    assert.ok(relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`) && path.basename(root).startsWith('awiw-library-test-'));
    await fs.rm(root, { recursive: true, force: true });
  });
  return context;
}
async function model(file, metadata = {}) {
  const header = Buffer.from(JSON.stringify({ __metadata__: metadata, weight: { dtype: 'F16', shape: [1], data_offsets: [0, 2] } }));
  const length = Buffer.alloc(8); length.writeBigUInt64LE(BigInt(header.length));
  const bytes = Buffer.concat([length, header, Buffer.from([0, 0])]);
  await fs.writeFile(file, bytes);
  return bytes;
}
async function until(read, predicate, message = 'Background operation did not complete') {
  const start = Date.now();
  while (Date.now() - start < 10000) {
    const value = read();
    if (predicate(value)) return value;
    await pause(5);
  }
  assert.fail(message);
}
const waitSource = (library, id) => until(() => library.listSources().find(source => source.id === id), source => source.status !== 'scanning');
const waitHash = (library, id) => until(() => library.getModel(id), row => row.hashStatus !== 'hashing');
async function scan(library, source) { await library.scanSource(source.id); return waitSource(library, source.id); }
const status = code => cause => cause.statusCode === code;

test('registers real absolute folders only, rejects overlap, and never scans implicitly', async t => {
  const { library, folder, root } = await fixture(t);
  await model(path.join(folder, 'one.safetensors'));
  await fs.mkdir(path.join(folder, 'nested'));
  await assert.rejects(library.addSource('relative/folder'), status(400));
  await assert.rejects(library.addSource(path.join(folder, 'one.safetensors')), status(400));
  await assert.rejects(library.addSource(path.join(root, 'absent')), status(400));
  const source = await library.addSource(folder);
  assert.equal(source.status, 'idle'); assert.equal(source.modelCount, 0); assert.equal(source.scan, null);
  assert.equal(library.listModels().total, 0);
  await assert.rejects(library.addSource(folder), status(409));
  await assert.rejects(library.addSource(path.join(folder, 'nested')), status(409));
  await assert.rejects(library.addSource(root), status(409));
});

test('scans nested model files, exposes progress and metadata, and opens an actual preview', async t => {
  const { library, folder } = await fixture(t);
  await fs.mkdir(path.join(folder, 'nested'));
  await model(path.join(folder, 'Portrait.safetensors'), { 'modelspec.architecture': 'stable-diffusion-xl-v1-base', trigger_words: 'portrait light' });
  await fs.writeFile(path.join(folder, 'Portrait.preview.png'), Buffer.from([137, 80, 78, 71]));
  await fs.writeFile(path.join(folder, 'nested', 'Second.CKPT'), 'opaque: never deserialize');
  await fs.writeFile(path.join(folder, 'notes.txt'), 'ignore');
  const source = await library.addSource(folder);
  const starting = await library.scanSource(source.id);
  assert.equal(starting.status, 'scanning'); assert.equal(starting.scan.phase, 'scanning');
  assert.equal(starting.scan.visited, 0); assert.equal(starting.scan.found, 0);
  await assert.rejects(library.scanSource(source.id), status(409));
  await assert.rejects(library.removeSource(source.id), status(409));
  const done = await waitSource(library, source.id);
  assert.equal(done.status, 'ready', done.error); assert.ok(done.lastScanAt); assert.equal(done.modelCount, 2);
  const result = library.listModels({ sort: 'name' });
  assert.equal(result.total, 2); assert.deepEqual(result.items.map(row => row.name), ['Portrait', 'Second']);
  assert.deepEqual(library.listModels({group:'checkpoints'}).items.map(row => row.name), ['Portrait']);
  const unknown = library.listModels({group:'other'});
  assert.equal(unknown.total, 1); assert.equal(unknown.items[0].name, 'Second');
  assert.equal(unknown.items[0].group, 'checkpoints');
  const portrait = result.items[0];
  assert.equal(portrait.base, 'SDXL'); assert.deepEqual(portrait.triggerWords, ['portrait light']);
  assert.equal(portrait.availability, 'available'); assert.equal(portrait.sourceStatus, 'ready');
  assert.equal(portrait.hashStatus, 'idle'); assert.equal(portrait.hash, ''); assert.equal(portrait.hasPreview, true);
  assert.equal(result.items[1].folder, 'nested'); assert.equal(result.items[1].extension, '.ckpt');
  const preview = await library.previewFile(portrait.id);
  try { assert.equal(preview.mime, 'image/png'); assert.equal(preview.size, 4); assert.equal((await preview.handle.readFile()).length, 4); }
  finally { await preview?.handle.close(); }
  assert.equal(await library.previewFile('unknown'), null); assert.equal(library.getModel('unknown'), null);
});

test('stable IDs and cached hashes survive restart; changed and removed files invalidate hashes', async t => {
  const context = await fixture(t);
  const file = path.join(context.folder, 'one.safetensors');
  const bytes = await model(file, { trigger_words: 'first' });
  const source = await context.library.addSource(context.folder);
  await scan(context.library, source);
  const original = context.library.listModels().items[0];
  const hashing = await context.library.hashModel(original.id);
  assert.equal(hashing.hashStatus, 'hashing');
  await assert.rejects(context.library.removeSource(source.id), status(409));
  await assert.rejects(context.library.scanSource(source.id), status(409));
  const hashed = await waitHash(context.library, original.id);
  assert.equal(hashed.hashStatus, 'ready', hashed.hashError); assert.equal(hashed.hash, createHash('sha256').update(bytes).digest('hex'));
  await context.library.close();
  context.library = await createLibrary({ dataDir: context.dataDir });
  assert.equal(context.library.getModel(original.id).hash, hashed.hash);
  await scan(context.library, source);
  assert.equal(context.library.getModel(original.id).hash, hashed.hash);
  await context.library.hashModel(original.id);
  assert.equal((await waitHash(context.library, original.id)).hash, hashed.hash);
  await model(file, { trigger_words: 'changed-and-longer' });
  await scan(context.library, source);
  const changed = context.library.getModel(original.id);
  assert.equal(changed.id, original.id); assert.equal(changed.hash, ''); assert.equal(changed.hashStatus, 'idle');
  await fs.unlink(file);
  await scan(context.library, source);
  const missing = context.library.getModel(original.id);
  assert.equal(missing.availability, 'missing'); assert.equal(missing.hash, '');
  assert.equal(context.library.listModels({ status: 'missing' }).total, 1);
  await assert.rejects(context.library.hashModel(original.id), status(409));
});

test('an unavailable root retains indexed rows as unverified and removal preserves originals', async t => {
  const { library, root, folder } = await fixture(t);
  const file = path.join(folder, 'one.safetensors'); await model(file);
  const source = await library.addSource(folder); await scan(library, source);
  const id = library.listModels().items[0].id;
  const moved = path.join(root, 'temporarily-moved'); await fs.rename(folder, moved);
  const failed = await scan(library, source);
  assert.equal(failed.status, 'error'); assert.match(failed.error, /unavailable/);
  assert.equal(library.getModel(id).availability, 'unverified');
  assert.equal(library.listModels({ status: 'missing' }).total, 0);
  await fs.rename(moved, folder);
  assert.equal((await scan(library, source)).status, 'ready');
  assert.equal(library.getModel(id).availability, 'available');
  assert.equal(await library.removeSource(source.id), true);
  assert.equal(library.listModels().total, 0); assert.equal(library.listSources().length, 0);
  assert.ok((await fs.stat(file)).isFile());
});

test('partial traversal failure cannot mark unvisited records missing', async t => {
  const { library, folder } = await fixture(t);
  const blocked = path.join(folder, 'blocked'); await fs.mkdir(blocked);
  await model(path.join(folder, 'root.safetensors')); await model(path.join(blocked, 'retained.safetensors'));
  const source = await library.addSource(folder); await scan(library, source);
  const ids = library.listModels().items.map(row => row.id).sort();
  // Model a real directory read failure without relying on OS-specific ACL behavior.
  const original = fs.opendir;
  fs.opendir = async (directory, ...options) => {
    if (path.resolve(directory) === path.resolve(blocked)) throw Object.assign(new Error('Permission denied'), { code: 'EACCES' });
    return original(directory, ...options);
  };
  try {
    const failed = await scan(library, source);
    assert.equal(failed.status, 'error'); assert.match(failed.error, /incomplete.*EACCES/);
    assert.deepEqual(library.listModels().items.map(row => row.id).sort(), ids);
    assert.ok(library.listModels().items.every(row => row.availability === 'unverified'));
    assert.equal(library.listModels({ status: 'missing' }).total, 0);
  } finally { fs.opendir = original; }
  assert.equal((await scan(library, source)).status, 'ready');
});

test('quotes in registered paths and filters are data; pagination and facets stay bounded', async t => {
  const { library, folder } = await fixture(t, "checkpoints' quoted");
  await model(path.join(folder, "artist's model.safetensors")); await fs.writeFile(path.join(folder, 'other.gguf'), 'opaque');
  const source = await library.addSource(folder); await scan(library, source);
  assert.equal(library.listModels({ q: "artist's" }).total, 1);
  assert.equal(library.listModels({ q: "' OR 1=1 --" }).total, 0);
  assert.equal(library.listModels({ sourceId: "' OR 1=1 --" }).total, 0);
  assert.equal(library.listModels({ limit: 1 }).items.length, 1);
  assert.equal(library.listModels({ offset: 1, limit: 1 }).items.length, 1);
  assert.equal(library.listModels().facets.statuses.find(item => item.id === 'available').count, 2);
  assert.throws(() => library.listModels({ limit: 99999 }), status(400));
  assert.throws(() => library.listModels({ sort: 'm.name; DROP TABLE models' }), status(400));
  assert.equal(library.listModels().total, 2);
});

test('startup recovers interrupted scans and hashes with explicit unverified state', async t => {
  const context = await fixture(t);
  await model(path.join(context.folder, 'one.safetensors'));
  const source = await context.library.addSource(context.folder); await scan(context.library, source);
  const id = context.library.listModels().items[0].id;
  await context.library.close();
  const db = new DatabaseSync(path.join(context.dataDir, 'library.sqlite3'));
  db.prepare("UPDATE sources SET status='scanning', scan=? WHERE id=?").run(JSON.stringify({ phase: 'scanning', found: 1, visited: 1 }), source.id);
  db.prepare("UPDATE models SET hash_status='hashing' WHERE id=?").run(id); db.close();
  context.library = await createLibrary({ dataDir: context.dataDir });
  const recovered = context.library.listSources()[0];
  assert.equal(recovered.status, 'error'); assert.equal(recovered.scan, null); assert.match(recovered.error, /interrupted/);
  const row = context.library.getModel(id);
  assert.equal(row.availability, 'unverified'); assert.equal(row.hashStatus, 'error'); assert.match(row.hashError, /interrupted/);
  assert.equal((await scan(context.library, source)).status, 'ready');
  assert.equal(context.library.getModel(id).availability, 'available');
});

test('progress advances while scanning; close persists a resumable checkpoint', async t => {
  const context = await fixture(t);
  for (let index = 0; index < 35; index++) await model(path.join(context.folder, `${index}.safetensors`));
  const source = await context.library.addSource(context.folder);
  await context.library.scanSource(source.id);
  const progress = await until(() => context.library.listSources()[0], value => value.status !== 'scanning' || value.scan.visited > 0);
  assert.equal(progress.status, 'scanning'); assert.ok(progress.scan.visited > 0);
  await context.library.close();
  context.library = await createLibrary({ dataDir: context.dataDir });
  assert.equal(context.library.listSources()[0].status, 'paused');
  assert.equal(context.library.listSources()[0].progress.status, 'paused');
  await context.library.resumeScan(source.id);await waitSource(context.library,source.id);
  assert.equal(context.library.listSources()[0].status, 'ready'); assert.equal(context.library.listModels().total, 35);
});

test('file changes after scan are refused during hashing', async t => {
  const { library, folder } = await fixture(t);
  const file = path.join(folder, 'one.safetensors'); await model(file);
  const source = await library.addSource(folder); await scan(library, source);
  const id = library.listModels().items[0].id;
  await model(file, { trigger_words: 'changed after scan' });
  await library.hashModel(id);
  const failed = await waitHash(library, id);
  assert.equal(failed.hashStatus, 'error'); assert.equal(failed.hash, ''); assert.equal(failed.availability, 'unverified');
  assert.match(failed.hashError, /changed/);
});

test('directory junctions and escaped preview links are excluded', async t => {
  const { library, folder, root } = await fixture(t);
  const outside = path.join(root, 'outside'); await fs.mkdir(outside);
  await model(path.join(folder, 'one.safetensors')); await model(path.join(outside, 'outside.safetensors'));
  await fs.writeFile(path.join(outside, 'one.png'), 'outside image');
  const junction = path.join(folder, 'linked');
  try { await fs.symlink(outside, junction, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (cause) { if (['EPERM', 'EACCES'].includes(cause.code)) { t.skip('OS does not permit symlink fixtures'); return; } throw cause; }
  await assert.rejects(library.addSource(junction), status(400));
  const source = await library.addSource(folder); await scan(library, source);
  assert.equal(library.listModels().total, 1);
  const row = library.listModels().items[0];
  try { await fs.symlink(path.join(outside, 'one.png'), path.join(folder, 'one.png'), 'file'); }
  catch (cause) { if (['EPERM', 'EACCES'].includes(cause.code)) return; throw cause; }
  assert.equal((await scan(library, source)).status, 'ready');
  assert.equal(library.getModel(row.id).hasPreview, false); assert.equal(await library.previewFile(row.id), null);
});

test('preview replacement between validation and opening is refused', async t => {
  const { library, folder } = await fixture(t);
  await model(path.join(folder, 'one.safetensors'));
  const preview = path.join(folder, 'one.png'); await fs.writeFile(preview, 'indexed preview');
  const source = await library.addSource(folder); await scan(library, source);
  const id = library.listModels().items[0].id;
  const original = fs.open;
  fs.open = async (file, ...options) => {
    if (path.resolve(file) === path.resolve(preview)) {
      await fs.rename(preview, `${preview}.old`);
      await fs.writeFile(preview, 'replacement preview');
    }
    return original(file, ...options);
  };
  try { assert.equal(await library.previewFile(id), null); }
  finally { fs.open = original; }
});

test('on-demand hashing computes eight formats and rejects tensor hashes for opaque files', async t => {
  const {library,folder} = await fixture(t);
  const bytes = Buffer.alloc(1024*1024+64*1024+9);
  for(let index=0;index<bytes.length;index++)bytes[index]=index%251;
  await fs.writeFile(path.join(folder,'large.ckpt'),bytes);
  await fs.writeFile(path.join(folder,'empty.bin'),Buffer.alloc(0));
  await fs.writeFile(path.join(folder,'crc.bin'),'123456789');
  const source=await library.addSource(folder);await scan(library,source);
  for(const file of ['large.ckpt','empty.bin','crc.bin']){
    const row=library.listModels().items.find(item=>item.file===file);await library.hashModel(row.id);
    const result=await waitHash(library,row.id);assert.equal(result.hashStatus,'ready',result.hashError);assert.equal(result.hashProfileVersion,2);assert.equal(result.hashes.length,8);
    const hash=algorithm=>result.hashes.find(item=>item.algorithm===algorithm);
    assert.equal(hash('SHA256').digest,result.hash.toUpperCase());assert.equal(hash('AutoV2').digest,result.hash.slice(0,10).toUpperCase());assert.equal(hash('SHA256_12').digest,result.hash.slice(0,12).toUpperCase());
    assert.equal(hash('AutoV3').status,'unavailable');assert.equal(hash('AutoV3Full').digest,'');
    if(file==='large.ckpt')assert.equal(hash('AutoV1').digest,createHash('sha256').update(bytes.subarray(1024*1024,1024*1024+64*1024)).digest('hex').slice(0,8).toUpperCase());
    if(file==='empty.bin')assert.equal(hash('BLAKE3').digest,'AF1349B9F5F9A1A6A0404DEA36DCC9499BCB25C9ADC112B7CC9A93CAE41F3262');
    if(file==='crc.bin')assert.equal(hash('CRC32').digest,'CBF43926');
  }
});

test('AutoV3 hashes validated tensor bytes excluding the safetensors header',async t=>{
  const {library,folder}=await fixture(t);
  await model(path.join(folder,'valid.safetensors'),{'modelspec.title':'Hash fixture'});
  await fs.writeFile(path.join(folder,'invalid.safetensors'),'not a valid safetensors model');
  const source=await library.addSource(folder);await scan(library,source);
  const valid=library.listModels().items.find(item=>item.file==='valid.safetensors');await library.hashModel(valid.id);
  const result=await waitHash(library,valid.id);const expected=createHash('sha256').update(Buffer.from([0,0])).digest('hex').toUpperCase();
  assert.equal(result.hashes.find(item=>item.algorithm==='AutoV3Full').digest,expected);
  assert.equal(result.hashes.find(item=>item.algorithm==='AutoV3').digest,expected.slice(0,12));
  const invalid=library.listModels().items.find(item=>item.file==='invalid.safetensors');await library.hashModel(invalid.id);
  const failed=await waitHash(library,invalid.id);assert.equal(failed.hashStatus,'ready');assert.equal(failed.hashes.find(item=>item.algorithm==='AutoV3').status,'unavailable');assert.ok(failed.hashes.find(item=>item.algorithm==='AutoV3').error);
});

test('legacy SQLite migration preserves model IDs and SHA-256, then upgrades hashes on demand',async t=>{
  const context=await fixture(t);const bytes=await model(path.join(context.folder,'one.safetensors'));
  const source=await context.library.addSource(context.folder);await scan(context.library,source);
  const id=context.library.listModels().items[0].id;const sha=createHash('sha256').update(bytes).digest('hex');
  await context.library.close();
  const db=new DatabaseSync(path.join(context.dataDir,'library.sqlite3'));
  db.prepare("UPDATE models SET hash=?,hash_status='ready' WHERE id=?").run(sha,id);
  db.exec('ALTER TABLE models DROP COLUMN metadata_details; ALTER TABLE models DROP COLUMN hashes; ALTER TABLE models DROP COLUMN hash_profile_version; PRAGMA user_version=0;');db.close();
  context.library=await createLibrary({dataDir:context.dataDir});
  const migrated=context.library.getModel(id);assert.equal(migrated.hash,sha);assert.equal(migrated.hashProfileVersion,1);assert.equal(migrated.hashes.length,1);assert.equal(context.library.listSources()[0].id,source.id);
  await context.library.hashModel(id);const upgraded=await waitHash(context.library,id);assert.equal(upgraded.hash,sha);assert.equal(upgraded.hashProfileVersion,2);assert.equal(upgraded.hashes.length,8);
  await context.library.close();context.library=await createLibrary({dataDir:context.dataDir});assert.deepEqual(context.library.getModel(id).hashes,upgraded.hashes);
});

test('sidecar metadata and full-scope base hierarchy persist without mixing declared and computed hashes',async t=>{
  const context=await fixture(t,'loras');
  await fs.mkdir(path.join(context.folder,'PONY'));await model(path.join(context.folder,'PONY','one.safetensors'),{base_model:'sdxl'});
  await model(path.join(context.folder,'two.safetensors'));
  await fs.writeFile(path.join(context.folder,'two.civitai.info'),JSON.stringify({name:'Local version',baseModel:'FLUX.1 D',model:{name:'Local title',type:'LORA'},hashes:{SHA256:'A'.repeat(64)}}));
  const source=await context.library.addSource(context.folder);await scan(context.library,source);
  const rows=context.library.listModels({group:'loras',base:'Pony',limit:1});assert.equal(rows.total,1);assert.equal(rows.facets.baseGroups.length,2);assert.equal(rows.facets.baseGroups.reduce((total,item)=>total+item.count,0),2);
  const declared=context.library.listModels({base:'FLUX.1'}).items[0];assert.equal(declared.metadataSummary.title,'Local title');assert.equal(declared.declaredHashes.length,1);assert.equal(declared.hashes.length,0);assert.equal(declared.hash,'');
  await context.library.close();context.library=await createLibrary({dataDir:context.dataDir});assert.equal(context.library.getModel(declared.id).metadataSummary.version,'Local version');
});
