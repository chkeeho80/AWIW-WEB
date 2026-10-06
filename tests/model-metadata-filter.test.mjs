import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../server.mjs';

async function until(read, predicate) {
  for (let i = 0; i < 1000; i++) { const value = read(); if (predicate(value)) return value; await delay(10); }
  assert.fail('The synthetic model scan did not finish.');
}
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'awiw-metadata-filter-')), dataDir = path.join(root, 'data');
  const first = path.join(root, 'checkpoints'), second = path.join(root, 'loras');
  await mkdir(path.join(first, 'XL'), { recursive: true });
  await mkdir(path.join(second, 'PONY'), { recursive: true });
  const files = [];
  for (let i = 0; i < 70; i++) files.push(path.join(first, 'XL', `Fixture-${String(i).padStart(3, '0')}.${i === 2 ? 'safetensors' : 'ckpt'}`));
  files.push(path.join(first, 'XL', 'ZZZ-matched.ckpt'), path.join(first, 'XL', 'ZZZ-retained.ckpt'), path.join(second, 'PONY', 'ZZZ-other.ckpt'));
  await Promise.all(files.map(file => {
    if (!file.endsWith('.safetensors')) return writeFile(file, 'Synthetic model: ' + path.basename(file));
    const header = Buffer.from(JSON.stringify({ __metadata__: { 'modelspec.title': 'Local metadata only', 'modelspec.architecture': 'stable-diffusion-xl-v1-base' }, weight: { dtype: 'F16', shape: [1], data_offsets: [0, 2] } }));
    const length = Buffer.alloc(8); length.writeBigUInt64LE(BigInt(header.length));
    return writeFile(file, Buffer.concat([length, header, Buffer.from([0, 0])]));
  }));
  let calls = 0;
  const app = await createApp({ dataDir, civitaiOptions: { fetchImpl: async () => { calls++; throw new Error('This filter must not fetch remote data.'); } }, hashEnrichmentOptions: { idleMs: 60000, pollMs: 60000 } });
  let db;
  t.after(async () => {
    db?.close(); await app.close();
    const relative = path.relative(path.resolve(tmpdir()), path.resolve(root));
    assert.ok(relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep) && path.basename(root).startsWith('awiw-metadata-filter-'));
    await rm(root, { recursive: true, force: true });
  });
  const sources = [];
  for (const folder of [first, second]) {
    const source = await app.library.addSource(folder); sources.push(source);
    await app.library.scanSource(source.id);
    await until(() => app.library.listSources().find(item => item.id === source.id), item => item.status === 'ready');
  }
  db = new DatabaseSync(path.join(dataDir, 'civitai.sqlite3'));
  const all = app.library.listModels({ limit: 500, sort: 'name' }).items;
  const model = name => all.find(item => item.name === name);
  async function match(name, { status = 'matched', stale = false, version = true, refreshStatus = 'complete' } = {}) {
    const id = model(name).id;
    await app.library.hashModel(id, { profile: 'sha256' }); await app.library.waitForHash(id);
    const item = app.library.getModel(id);
    const revision = [item.id, item.path, item.sizeBytes, item.modifiedAt, item.hash].join('|');
    db.prepare('INSERT INTO matches VALUES(?,?,?) ON CONFLICT(asset_id) DO UPDATE SET revision=excluded.revision,data=excluded.data').run(id, stale ? revision + '-old' : revision, JSON.stringify({
      status, refreshStatus, ...(version ? { version: { id: 11, modelId: 10, modelName: 'Cached title ' + name, name: 'Version', baseModel: 'SDXL 1.0', images: [], triggerWords: [], tags: [] } } : {}),
    }));
    return id;
  }
  await listenForFetch(app.server);
  const url = 'http://127.0.0.1:' + app.server.address().port;
  return { app, db, dataDir, all, sources, model, match, get calls() { return calls; }, async request(query = '') {
    const response = await fetch(url + '/api/models?' + query);
    return { status: response.status, data: await response.json() };
  } };
}

test('verified archived metadata is searchable and counted before pagination without treating unverified links as synced', async t => {
  const f=await fixture(t),item=f.model('ZZZ-matched');
  await f.app.library.hashModel(item.id,{profile:'sha256'});await f.app.library.waitForHash(item.id);
  const hash=f.app.library.getModel(item.id).hash.toLowerCase(),db=new DatabaseSync(path.join(f.dataDir,'asset-provenance.sqlite3'));
  try{
    const source={id:'archived',sha256:hash,provider:'civarchive',url:'https://civarchive.com/sha256/'+hash,verified:false,status:'linked',metadata:{name:'Archived Brushworks',version:'Original LCM'}};
    const save=()=>db.prepare('INSERT INTO sources VALUES(?,?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(source.id,hash,source.provider,source.url,JSON.stringify(source));
    save();assert.equal((await f.request('metadata=synced')).data.total,0);
    source.verified=true;source.status='available';save();
    const result=(await f.request('metadata=synced&q=Brushworks&limit=1')).data;
    assert.equal(result.total,1);assert.equal(result.items[0].id,item.id);assert.equal(result.items[0].displayName,'Archived Brushworks');
    assert.equal((await f.request('metadata=missing&limit=120')).data.total,72);
    source.status='error';save();assert.equal((await f.request('metadata=synced')).data.total,1,'failed refresh retains verified historical metadata');
    db.prepare('UPDATE sources SET hidden=1 WHERE id=?').run(source.id);
    assert.equal((await f.request('metadata=synced')).data.total,0);assert.equal((await f.request('q=Brushworks')).data.total,0);
    assert.equal(f.calls,0);
  }finally{db.close();}
});

test('Civitai metadata filter spans the whole library before pagination and combines with model filters and facets', async t => {
  const f = await fixture(t);
  const matched = await f.match('ZZZ-matched'), retained = await f.match('ZZZ-retained', { status: 'unavailable' }), other = await f.match('ZZZ-other');
  const firstPage = (await f.request('sort=name')).data;
  assert.equal(firstPage.total, 73); assert.equal(firstPage.items.length, 60);
  assert.ok(!firstPage.items.some(item => [matched, retained, other].includes(item.id)), 'Matches deliberately lie beyond the first unfiltered page');
  const synced = (await f.request('metadata=synced&sort=name&limit=2')).data;
  assert.equal(synced.total, 3); assert.deepEqual(synced.items.map(item => item.id), [matched, other]);
  assert.equal(synced.facets.groups.find(item => item.id === 'checkpoints').count, 2);
  assert.equal(synced.facets.groups.find(item => item.id === 'loras').count, 1);
  assert.equal(synced.facets.familyGroups.find(item => item.group === 'checkpoints' && item.family === 'XL').count, 2);
  const last = (await f.request('metadata=synced&sort=name&limit=2&offset=2')).data;
  assert.equal(last.total, 3); assert.deepEqual(last.items.map(item => item.id), [retained]);
  const missing = (await f.request('metadata=missing&limit=120')).data;
  assert.equal(missing.total, 70); assert.ok(missing.items.every(item => ![matched, retained, other].includes(item.id)));
  assert.equal(missing.total + synced.total, firstPage.total);
  const combined = (await f.request(`metadata=synced&q=ZZZ&group=checkpoints&family=XL&status=available&sourceId=${f.sources[0].id}&sort=name&limit=1&offset=1`)).data;
  assert.equal(combined.total, 2); assert.deepEqual(combined.items.map(item => item.id), [retained]);
  assert.equal(combined.facets.groups.find(item => item.id === 'loras').count, 0);
  assert.equal((await f.request(`metadata=synced&base=${encodeURIComponent(f.model('ZZZ-matched').base)}`)).data.total, 2);
  assert.equal((await f.request('metadata=synced&group=loras&family=XL')).data.total, 0);
  assert.equal((await f.request('metadata=invalid')).status, 400);
  assert.equal(f.calls, 0);
});

test('model search finds displayed Civitai titles and versions before paging while excluding stale or invalid matches', async t => {
  const f = await fixture(t);
  const matched = await f.match('ZZZ-matched'), retained = await f.match('ZZZ-retained', { status: 'unavailable' });
  await f.match('ZZZ-other', { stale: true });
  await f.match('Fixture-000', { status: 'error' });
  const first = (await f.request('q=cAcHeD%20TiTlE&status=available&scope=models&sort=name&limit=1')).data;
  assert.equal(first.total, 2); assert.deepEqual(first.items.map(item => item.id), [matched]);
  assert.equal(first.items[0].displayName, 'Cached title ZZZ-matched');
  assert.equal(first.facets.groups.find(item => item.id === 'checkpoints').count, 2);
  const second = (await f.request('q=Cached%20title&sort=name&limit=1&offset=1')).data;
  assert.equal(second.total, 2); assert.deepEqual(second.items.map(item => item.id), [retained]);
  const version = (await f.request('q=Version&sort=name')).data;
  assert.equal(version.total, 2); assert.deepEqual(version.items.map(item => item.id), [matched, retained]);
  assert.equal((await f.request('q=Cached%20title%20ZZZ-other')).data.total, 0);
  assert.equal((await f.request('q=Cached%20title%20Fixture-000')).data.total, 0);
  assert.equal(f.calls, 0, 'Searching saved metadata never synchronizes or fetches remote data.');
});

test('Metadata filtering keeps valid retained results, excludes stale or local-only data, and immediately reflects cache changes', async t => {
  const f = await fixture(t);
  const matched = await f.match('ZZZ-matched', { refreshStatus: 'running' });
  const retained = await f.match('ZZZ-retained', { refreshStatus: 'error' });
  const stale = await f.match('ZZZ-other', { stale: true });
  const noMatch = await f.match('Fixture-000', { status: 'no-match', version: false });
  const checking = await f.match('Fixture-001', { status: 'checking', version: false });
  const local = f.model('Fixture-002');
  assert.equal(local.metadataSummary.title, 'Local metadata only');
  await f.app.library.hashModel(local.id, { profile: 'sha256' }); await f.app.library.waitForHash(local.id);
  assert.equal((await f.request('metadata=synced')).data.total, 2);
  const missing = (await f.request('metadata=missing&limit=120')).data;
  for (const id of [stale, noMatch, checking, local.id]) assert.ok(missing.items.some(item => item.id === id));
  assert.ok(!missing.items.some(item => [matched, retained].includes(item.id)));
  assert.equal(missing.items.find(item => item.id === stale).civitai.status, 'stale');
  // An already-open library connection must observe new provider writes without
  // rebuilding an in-memory ID list or waiting for another scan.
  await f.match('ZZZ-other');
  assert.equal((await f.request('metadata=synced')).data.total, 3);
  await writeFile(f.app.library.getModel(matched).path, 'The synthetic local file changed after its previous Civitai match.');
  await f.app.library.scanSource(f.sources[0].id);
  await until(() => f.app.library.listSources().find(item => item.id === f.sources[0].id), item => item.status === 'ready');
  const after = (await f.request('metadata=synced')).data;
  assert.equal(after.total, 2); assert.ok(!after.items.some(item => item.id === matched));
  assert.equal((await f.request('metadata=missing&q=ZZZ-matched')).data.items[0].civitai.status, 'stale');
  assert.equal(f.calls, 0);
});
