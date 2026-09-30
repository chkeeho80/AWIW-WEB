import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createCivitaiFilenameLookup,filenameSearchQueries} from '../backend/civitai-filename-lookup.mjs';

const ref = {kind:'checkpoint',name:'Fanta_B.safetensors'};
const version = (overrides = {}) => ({id:22,modelId:11,type:'Checkpoint',modelName:'Fanta B',name:'V1',files:[{id:33,name:'Fanta_B.safetensors',type:'Model',hashes:{SHA256:'A'.repeat(64)}}],...overrides});
const page = (...versions) => ({items:[{versions}],nextCursor:null});
function fixture(t, options = {}) {
  const db = new DatabaseSync(':memory:'), versions = new Map(), calls = [], events = [];
  let scans = 0, now = 1000, instance;
  const client = {search:async filters => {calls.push(['search',filters]);return page(version());},version:async id => {calls.push(['version',id]);return version();},...options.client};
  const args = {db,getVersions:() => {scans++;return [...versions.values()];},storeVersion:value => versions.set(value.id,value),onChange:(reference,result) => events.push({reference,result}),clock:() => now,...options,client};
  instance = createCivitaiFilenameLookup(args);
  t.after(async () => {await instance.close();db.close();});
  return {db,versions,calls,events,client,get engine(){return instance;},scans:() => scans,advance:amount => {now += amount;},async reopen(){await instance.close();instance = createCivitaiFilenameLookup(args);}};
}

test('cached exact filename and omitted extension resolve synchronously without network or DB writes',async t => {
  const f = fixture(t);f.versions.set(22,version());
  for (const reference of [ref,{kind:'diffusion',name:'folder\\FANTA_B.SAFETENSORS'},{kind:'checkpoint',name:'Fanta_B'}]) {
    const result = f.engine.inspect(reference);
    assert.equal(result.status,'matched');assert.equal(result.versionId,22);assert.equal(result.fileId,33);assert.equal(result.basis,'filename');
  }
  for (let i = 0;i < 1000;i++)f.engine.inspect(ref);
  assert.equal(f.scans(),1);assert.equal(f.calls.length,0);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM civitai_filename_lookups').get().n,0);
  f.versions.set(23,version({id:23}));f.engine.invalidateCatalog();assert.equal(f.engine.inspect(ref).status,'ambiguous');assert.equal(f.scans(),2);
});

test('catalog refresh can invalidate the prior snapshot while a new filename index is being built',async t => {
  let engine;
  const f = fixture(t,{getVersions:() => {engine.invalidateCatalog();return [version()];}});engine = f.engine;
  assert.equal(engine.inspect(ref).status,'matched');engine.invalidateCatalog();assert.equal(engine.inspect(ref).status,'matched');
});

test('stronger identifiers, unsupported roles, invalid names and support files never fall back to filenames',async t => {
  const f = fixture(t);f.versions.set(22,version({files:[{id:33,name:ref.name,type:'Training Data'}]}));
  assert.equal(f.engine.inspect(ref).status,'idle');
  for (const extra of [{hash:'invalid'},{hashes:[{algorithm:'SHA256',digest:'A'.repeat(64)}]},{hashes:{AutoV2:'a'.repeat(10)}},{versionId:22},{fileId:33},{modelId:11},{air:'abc'},{url:'https://civitai.com/models/11'},{kind:'vae'},{name:'bad\nname'},{name:'..'}])assert.equal(f.engine.request({...ref,...extra}).status,'unsupported');
  assert.equal(f.calls.length,0);
});

test('requests deduplicate by filename and family, verify the final version, and persist only shared IDs',async t => {
  const f = fixture(t);
  assert.equal(f.engine.request(ref).status,'queued');
  for (let i = 0;i < 200;i++)assert.equal(f.engine.request({kind:'diffusion',name:'sub/Fanta_B.safetensors'}).status,'queued');
  await f.engine.waitForIdle();
  assert.equal(f.calls.filter(call => call[0] === 'search').length,1);assert.equal(f.calls.filter(call => call[0] === 'version').length,1);
  assert.equal(f.engine.inspect(ref).status,'matched');assert.equal(f.events.length,1);
  const rows = f.db.prepare('SELECT * FROM civitai_filename_lookups').all();assert.equal(rows.length,1);assert.equal(rows[0].version_id,22);assert.equal(rows[0].file_id,33);assert.ok(!Object.hasOwn(rows[0],'metadata'));
  await f.reopen();assert.equal(f.engine.inspect(ref).status,'matched');assert.equal(f.engine.request(ref).status,'matched');assert.equal(f.calls.length,2);
});

test('a completed exact primary search does not broaden to less specific search terms',async t => {
  const specific = {...ref,name:'exampleRealism_v30.safetensors'}, matched = version({files:[{id:33,name:specific.name,type:'Model'}]});
  const queries = [];
  const f = fixture(t,{client:{search:async filters => {queries.push(filters.q);return page(matched);},version:async () => matched}});
  assert.ok(filenameSearchQueries(specific.name).length > 1);
  f.engine.request(specific);await f.engine.waitForIdle();assert.equal(queries.length,1);assert.equal(f.engine.inspect(specific).status,'matched');
});

test('fallback search remains exact and supports Civitai Diffusion and LoCon aliases',async t => {
  const queries = [], match = version({type:'Diffusion',files:[{id:33,name:'exampleRealism_v30.safetensors',type:'Model'}]});
  const f = fixture(t,{client:{search:async filters => {queries.push(filters);return queries.length === 1 ? page(version()) : page(match);},version:async () => match}});
  const target = {kind:'diffusion',name:'exampleRealism_v30.safetensors'};
  f.engine.request(target);await f.engine.waitForIdle();assert.equal(f.engine.inspect(target).status,'matched');assert.ok(queries.length <= 3);assert.ok(queries.every(query => !query.type));
  f.versions.set(44,version({id:44,type:'LoCon'}));f.engine.invalidateCatalog();assert.equal(f.engine.inspect({kind:'lora',name:ref.name}).versionId,44);
});

test('a result on a first page is never accepted until pagination has completed',async t => {
  let requests = 0, rechecks = 0;
  const f = fixture(t,{client:{search:async () => {requests++;return {...page(version()),nextCursor:'more-' + requests};},version:async () => {rechecks++;return version();}}});
  f.engine.request(ref);await f.engine.waitForIdle();assert.equal(requests,2);assert.equal(rechecks,0);assert.equal(f.engine.inspect(ref).status,'incomplete');
  f.versions.set(22,version());f.engine.invalidateCatalog();assert.equal(f.engine.inspect(ref).status,'incomplete');
  f.advance(24 * 60 * 60 * 1000 + 1);assert.equal(f.engine.inspect(ref).status,'idle');
});

test('complete pagination deduplicates the same file and rechecks its version only once',async t => {
  let requests = 0, rechecks = 0;
  const f = fixture(t,{client:{search:async filters => {requests++;assert.equal(filters.cursor,requests === 1 ? undefined : 'next');return {...page(version()),nextCursor:requests === 1 ? 'next' : null};},version:async () => {rechecks++;return version();}}});
  f.engine.request(ref);await f.engine.waitForIdle();assert.equal(requests,2);assert.equal(rechecks,1);assert.equal(f.engine.inspect(ref).status,'matched');
});

test('duplicate exact files across pages are ambiguous, repeated cursors remain incomplete',async t => {
  let requests = 0;
  const f = fixture(t,{client:{search:async () => ++requests === 1 ? {...page(version()),nextCursor:'next'} : page(version({id:23}))}});
  f.engine.request(ref);await f.engine.waitForIdle();assert.equal(f.engine.inspect(ref).status,'ambiguous');assert.equal(f.versions.size,0);
  requests = 0;f.client.search = async () => {requests++;return {...page(version()),nextCursor:'same'};};
  f.engine.request(ref,{force:true});await f.engine.waitForIdle();assert.equal(requests,2);assert.equal(f.engine.inspect(ref).status,'incomplete');
});

test('a stale search snapshot cannot connect a version whose file changed before revalidation',async t => {
  const f = fixture(t,{client:{search:async () => page(version()),version:async () => version({files:[{id:33,name:'replacement.safetensors',type:'Model'}]})}});
  f.engine.request(ref);await f.engine.waitForIdle();assert.equal(f.engine.inspect(ref).status,'not-found');assert.equal(f.versions.size,0);
});

test('name mismatches, wrong types and support files are not accepted; negative cache survives restart',async t => {
  let requests = 0;
  const f = fixture(t,{negativeTtlMs:100,client:{search:async () => {requests++;return page(version({type:'VAE'}),version({type:'LORA'}),version({files:[{id:33,name:'Fanta_B_v2.safetensors',type:'Model'}]}),version({files:[{id:33,name:ref.name,type:'Training Data'}]}));},version:async () => {assert.fail('No candidate should be rechecked');}}});
  f.engine.request(ref);await f.engine.waitForIdle();assert.equal(f.engine.inspect(ref).status,'not-found');assert.ok(requests <= 3);
  const before = requests;await f.reopen();assert.equal(f.engine.request(ref).status,'not-found');await f.engine.waitForIdle();assert.equal(requests,before);
  f.advance(101);assert.equal(f.engine.request(ref).status,'queued');await f.engine.waitForIdle();assert.ok(requests > before);
});

test('ordinary transport errors retain a short retry window and never retry automatically',async t => {
  let requests = 0;
  const f = fixture(t,{errorTtlMs:100,client:{search:async () => {requests++;throw new Error('secret-network-description');}}});
  f.engine.request(ref);await f.engine.waitForIdle();const result = f.engine.inspect(ref);assert.equal(result.status,'error');assert.equal(result.retryAt,1100);assert.ok(!result.error.includes('secret'));
  assert.equal(f.engine.request(ref).status,'error');assert.equal(requests,1);f.advance(101);assert.equal(f.engine.request(ref).status,'queued');await f.engine.waitForIdle();assert.equal(requests,2);
});

test('unfinished persisted jobs are eligible for a fresh bounded request after restart',async t => {
  let busy = true;
  const f = fixture(t,{isBusy:() => busy});f.engine.request(ref);await f.reopen();assert.equal(f.engine.inspect(ref).status,'idle');busy = false;assert.equal(f.engine.request(ref).status,'queued');await f.engine.waitForIdle();assert.equal(f.engine.inspect(ref).status,'matched');
});

test('busy work defers the queue without starting provider requests',async t => {
  let busy = true;
  const f = fixture(t,{isBusy:() => busy,busyPollMs:2});
  f.engine.request(ref);await new Promise(resolve => setTimeout(resolve,10));assert.equal(f.calls.length,0);assert.equal(f.engine.inspect(ref).status,'queued');
  busy = false;await f.engine.waitForIdle();assert.equal(f.engine.inspect(ref).status,'matched');
});

test('429 pauses the shared queue and failed references do not loop retry or leak error URLs',async t => {
  let requests = 0;
  const f = fixture(t,{rateLimitMs:5,busyPollMs:2,client:{search:async () => {requests++;throw Object.assign(new Error('https://secret.invalid/?token=private'),{statusCode:429,retryAfterMs:5});},version:async () => version()}});
  f.engine.request(ref);f.engine.request({...ref,name:'other.safetensors'});
  await new Promise(resolve => setTimeout(resolve,10));assert.equal(requests,1);const failure = f.engine.inspect(ref);assert.equal(failure.status,'error');assert.ok(!failure.error.includes('secret'));
  f.advance(10);await f.engine.waitForIdle();assert.equal(requests,2);assert.equal(f.engine.inspect({...ref,name:'other.safetensors'}).status,'error');
  await new Promise(resolve => setTimeout(resolve,10));assert.equal(requests,2);
});

test('provider Retry-After survives restart and an explicit force retry cannot bypass it',async t => {
  let requests = 0;
  const f = fixture(t,{rateLimitMs:30,busyPollMs:2,client:{search:async () => {
    requests++;
    if (requests === 1)throw Object.assign(new Error('Rate limited'),{statusCode:429,retryAfterMs:100});
    return page(version());
  },version:async () => version()}});
  f.engine.request(ref);await f.engine.waitForIdle();assert.equal(requests,1);assert.equal(f.engine.inspect(ref).retryAt,1100);
  await f.reopen();assert.equal(f.engine.request(ref,{force:true}).status,'queued');
  await new Promise(resolve => setTimeout(resolve,10));assert.equal(requests,1);
  f.advance(101);await f.engine.waitForIdle();assert.equal(requests,2);assert.equal(f.engine.inspect(ref).status,'matched');
});

test('shutdown cancels an uncooperative request and prevents cache writes or notifications',async t => {
  let finish, started;
  const began = new Promise(resolve => {started = resolve;});
  const f = fixture(t,{client:{search:async () => {started();return new Promise(resolve => {finish = resolve;});},version:async () => version()}});
  f.engine.request(ref);const keepAlive = setTimeout(() => {},1000);await began;clearTimeout(keepAlive);
  await f.engine.close();finish(page(version()));await new Promise(resolve => setTimeout(resolve,1));assert.equal(f.versions.size,0);assert.equal(f.events.length,0);
});
