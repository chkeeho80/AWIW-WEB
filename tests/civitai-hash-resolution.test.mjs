import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {hashIdentity, fail} from '../backend/civitai-client.mjs';
import {resolveCivitaiHash} from '../backend/civitai-hash-resolution.mjs';
import {createCivitaiService} from '../backend/civitai.mjs';

const digest = 'A'.repeat(64), identity = hashIdentity('SHA256',digest);
const missing = () => Object.assign(fail(404,'No returned Civitai file has this exact hash.'),{reasonCode:'hash-not-found'});
const version = (id=11,hash=digest) => ({id,modelId:10,files:[{id:id+100,hashes:{SHA256:hash}}]});

test('successful hash lookup never reads fallback hints or re-fetches versions',async()=>{
  const expected={identity,versions:[version()],fileId:111};
  assert.equal(await resolveCivitaiHash({resolve:async()=>expected},identity,{knownVersionIds:()=>assert.fail('Not needed')}),expected);
});
test('withdrawn hash result recovers only through fresh full-hash verification',async()=>{
  const reads=[],client={resolve:async()=>{throw missing();},version:async id=>{reads.push(id);return version(id);}};
  const result=await resolveCivitaiHash(client,identity,{knownVersionIds:()=>[11,11]});
  assert.deepEqual(reads,[11]);assert.equal(result.fileId,111);assert.equal(result.versions[0].id,11);
});
test('cached filename or obsolete hash cannot force a matched result',async()=>{
  const original=missing(),client={resolve:async()=>{throw original;},version:async id=>version(id,'B'.repeat(64))};
  await assert.rejects(resolveCivitaiHash(client,identity,{knownVersionIds:()=>[11]}),error=>error===original);
});
test('missing known versions retain no-match; network, access and ambiguity errors remain errors',async()=>{
  const original=missing();
  await assert.rejects(resolveCivitaiHash({resolve:async()=>{throw original;},version:async()=>{throw fail(404,'Gone');}},identity,{knownVersionIds:()=>[11]}),error=>error===original);
  for(const status of [401,403,429,503]){
    const error=fail(status,'Provider refused verification');
    await assert.rejects(resolveCivitaiHash({resolve:async()=>{throw missing();},version:async()=>{throw error;}},identity,{knownVersionIds:()=>[11]}),value=>value===error);
    await assert.rejects(resolveCivitaiHash({resolve:async()=>{throw error;}},identity,{knownVersionIds:()=>assert.fail('Not a no-match')}),value=>value===error);
  }
});
test('multiple fresh matching files or excessive cached hints remain ambiguous',async()=>{
  const client={resolve:async()=>{throw missing();},version:async id=>version(id)};
  await assert.rejects(resolveCivitaiHash(client,identity,{knownVersionIds:()=>[11,12]}),{statusCode:409,reasonCode:'hash-ambiguous'});
  await assert.rejects(resolveCivitaiHash(client,identity,{knownVersionIds:()=>Array.from({length:9},(_,i)=>i+1)}),{statusCode:409,reasonCode:'hash-ambiguous'});
  await assert.rejects(resolveCivitaiHash({...client,version:async()=>({...version(),files:[version().files[0],{...version().files[0],id:999}]})},identity,{knownVersionIds:()=>[11]}),{statusCode:409,reasonCode:'hash-ambiguous'});
});
test('short hashes do not use full-hash fallback and cancellation prevents fallback I/O',async()=>{
  await assert.rejects(resolveCivitaiHash({resolve:async()=>{throw missing();}},hashIdentity('AutoV2','A'.repeat(10)),{knownVersionIds:()=>assert.fail('Short hashes are not exact')}),{statusCode:404});
  const controller=new AbortController();
  await assert.rejects(resolveCivitaiHash({resolve:async()=>{controller.abort();throw missing();}},identity,{signal:controller.signal,knownVersionIds:()=>assert.fail('Cancelled')}),{name:'AbortError'});
});
test('model synchronization recovers a known public file when by-hash returns an empty withdrawn version',async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-hash-fallback-'));let stale=false;const calls=[];
  const raw={...version(),name:'v2.1',files:[{id:111,name:'remote.safetensors',metadata:{format:'SafeTensor'},hashes:{SHA256:digest}}],images:[]};
  const item={id:'local',name:'local',file:'local.safetensors',path:join(dataDir,'local.safetensors'),sizeBytes:10,modifiedAt:'2026-10-03',hash:digest.toLowerCase(),hashStatus:'ready',availability:'available'};
  const library={getModel:()=>structuredClone(item),hashModel:async()=>{},listModels:()=>({items:[item],total:1}),listSources:()=>[]};
  const service=await createCivitaiService({dataDir,library,fetchImpl:async url=>{calls.push(url);if(url.includes('/by-hash/'))return Response.json(stale?{id:21,modelId:20,files:[]}:raw);if(url.endsWith('/model-versions/11'))return Response.json(raw);if(url.endsWith('/models/10'))return Response.json({id:10,name:'Verified current page',modelVersions:[raw]});return new Response('{}',{status:404});}});
  t.after(async()=>{await service.close();await rm(dataDir,{recursive:true,force:true});});
  await service.handle({method:'GET',path:'/api/civitai/versions/11'});stale=true;
  service.syncModels(['local']);
  for(let i=0;i<200&&service.jobs().some(job=>['queued','running'].includes(job.status));i++)await delay(5);
  const result=service.decorate(item);
  assert.equal(service.jobs()[0].status,'complete');assert.equal(result.civitai.status,'matched');assert.equal(result.civitai.fileId,111);assert.equal(result.civitai.version.id,11);assert.equal(result.displayName,'Verified current page');assert.equal(result.civitai.digest,digest);
  assert.equal(calls.filter(url=>url.includes('/by-hash/')).length,1);
  assert.equal(calls.filter(url=>url.endsWith('/model-versions/11')).length,2);
});
