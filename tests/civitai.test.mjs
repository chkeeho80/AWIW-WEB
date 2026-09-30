import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,mkdir,writeFile,rename,symlink,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as pause} from 'node:timers/promises';
import {parseIdentity,hashIdentity,createCivitaiClient,normalizeVersion,allowedMedia,readBounded} from '../backend/civitai-client.mjs';
import {createCivitaiService} from '../backend/civitai.mjs';

const sha='A'.repeat(64),short='A'.repeat(10);
const raw={id:11,modelId:10,name:'Version one',air:'urn:air:sdxl:lora:civitai:10@11',baseModel:'Pony',trainedWords:['actual trigger'],files:[{id:12,name:'real.safetensors',metadata:{format:'SafeTensor',fp:'fp16'},hashes:{SHA256:sha,AutoV2:short}}],images:[{url:'https://image.civitai.com/example/width=450/preview.jpg'}]};
const model={id:10,name:'Catalog title',creator:{username:'creator'},description:'<p>Real model</p>',tags:['style'],modelVersions:[raw]};
function transport(state={}){return async(url,options={})=>{state.calls??=[];state.calls.push({url,options});if(state.error)return new Response('{}',{status:state.error});if(url.includes('/by-hash/'))return Response.json(state.raw||raw);if(url.includes('/model-versions/11'))return Response.json(state.raw||raw);if(url.endsWith('/models/10'))return Response.json(model);if(url.includes('/models?'))return Response.json({items:[model],metadata:{}});return new Response('{}',{status:404});};}
test('Civitai identities distinguish hashes, AIR, IDs, URLs and text; ambiguous short hashes stay explicit',()=>{
  assert.equal(parseIdentity(sha).algorithm,'SHA256');assert.equal(parseIdentity('version:11').versionId,11);
  assert.deepEqual(parseIdentity('urn:air:sdxl:lora:civitai:10@11+12.safetensors'),{kind:'air',air:'urn:air:sdxl:lora:civitai:10@11+12.safetensors',modelId:10,versionId:11,fileId:12,format:'safetensors'});
  assert.equal(parseIdentity('https://civitai.com/models/10/name?modelVersionId=11').versionId,11);
  assert.equal(parseIdentity('my model').kind,'text');assert.throws(()=>parseIdentity('DEADBEEF'),/explicit algorithm/);
  assert.throws(()=>parseIdentity('https://localhost/models/10'));assert.throws(()=>parseIdentity('urn:air:sdxl:lora:civitai:10+12'));
  assert.throws(()=>hashIdentity('SHA256','short'));assert.equal(allowedMedia('http://127.0.0.1/secret'),null);
});
test('Civitai lookup verifies returned file hashes and AIR model/version/file consistency',async()=>{
  const state={},client=createCivitaiClient({fetchImpl:transport(state)});
  const result=await client.resolve('hash:SHA256:'+sha);assert.equal(result.fileId,12);assert.equal(result.versions[0].creator,'creator');
  assert.equal((await client.resolve('urn:air:sdxl:lora:civitai:10@11+12.safetensors')).fileId,12);
  await assert.rejects(client.resolve('urn:air:sdxl:lora:civitai:9@11'),/disagree/);
  await assert.rejects(client.resolve('urn:air:sdxl:lora:civitai:10@11+99'),/does not belong/);
  for(const files of [[],[{...raw.files[0],hashes:{SHA256:'B'.repeat(64)}}],[{...raw.files[0],hashes:{}}]]){
    state.raw={...raw,files};const calls=state.calls.length;
    await assert.rejects(client.resolve(sha),{statusCode:404,reasonCode:'hash-not-found'});
    assert.equal(state.calls.length,calls+1,'Unmatched versions must not fetch or hydrate model metadata.');
  }
  state.raw={...raw,files:[raw.files[0],{...raw.files[0],id:13}]};await assert.rejects(client.resolve(sha),{statusCode:409,reasonCode:'hash-ambiguous'});
});
test('Civitai responses are bounded and untrusted markup/media are normalized',async()=>{
  await assert.rejects(readBounded(new Response('x'.repeat(33)),32),/too large/);
  const v=normalizeVersion({...raw,description:'<script>bad()</script><p>Readable</p>',images:[{url:'http://localhost/secret'},{url:'https://image.civitai.com/p.jpg'}]});assert.equal(v.description,'Readable');assert.equal(v.images.length,1);
});
async function fixture(t){const dataDir=await mkdtemp(join(tmpdir(),'awiw-civitai-'));const remote={};let current={id:'model_test',name:'local-name',file:'local-name.safetensors',path:join(dataDir,'local-name.safetensors'),sizeBytes:10,modifiedAt:'2026-01-01',hash:sha.toLowerCase(),hashStatus:'ready',hashes:[{algorithm:'SHA256',digest:sha},{algorithm:'AutoV2',digest:short}],availability:'available',metadataSummary:{creator:'local claim'}};
  const extraModels=[],library={getModel:id=>structuredClone([current,...extraModels].find(model=>model.id===id)||null),hashModel:async()=>current,listModels:()=>({items:structuredClone([current,...extraModels]),total:1+extraModels.length}),listSources:()=>[]};
  let service=await createCivitaiService({dataDir,library,fetchImpl:transport(remote)});t.after(async()=>{await service.close();await rm(dataDir,{recursive:true,force:true});});
  return {get service(){return service;},remote,dataDir,current,extraModels,async reopen(){await service.close();service=await createCivitaiService({dataDir,library,fetchImpl:transport(remote)});return service;}};
}
async function finish(service){for(let n=0;n<200;n++){if(!service.jobs().some(j=>['queued','running'].includes(j.status)))return;await pause(5);}assert.fail('Job did not finish');}
test('Cached version detail stays offline, survives restart, and respects preview settings',async t=>{
  const f=await fixture(t),query=new URLSearchParams({cached:'1'});
  await assert.rejects(f.service.handle({method:'GET',path:'/api/civitai/versions/11',query}),/not been cached/);
  assert.equal(f.remote.calls,undefined);
  await f.service.handle({method:'GET',path:'/api/civitai/versions/11'});
  const count=f.remote.calls.length;f.remote.error=503;await f.reopen();
  const cached=(await f.service.handle({method:'GET',path:'/api/civitai/versions/11',query})).data;
  assert.equal(cached.modelName,'Catalog title');assert.match(cached.images[0].previewUrl,/^\/api\/civitai\/media\//);
  await f.service.handle({method:'POST',path:'/api/civitai/settings',body:{mediaEnabled:false}});
  assert.deepEqual((await f.service.handle({method:'GET',path:'/api/civitai/versions/11',query})).data.images,[]);
  assert.equal(f.remote.calls.length,count);
});

test('Sample authors preserve explicit image usernames without borrowing the model creator',()=>{
  const image = {url:'https://image.civitai.com/sample.jpg'};
  const v = normalizeVersion({...raw,images:[
    {...image,id:201,username:'image_author'},
    {...image,id:202,user:{username:'nested_author'}},
    {...image,id:203},
    {...image,id:204,username:{username:'not_a_string'},creator:{username:'unrelated_creator'}},
    {...image,id:205,username:'  ',user:{username:'fallback_author'}},
  ]},{...model,creator:{username:'model_author'}});
  assert.equal(v.creator,'model_author');
  assert.deepEqual(v.images.map(item=>[item.id,item.username]),[[201,'image_author'],[202,'nested_author'],[203,''],[204,''],[205,'fallback_author']]);
});
test('optional model enrichment propagates provider backoff while allowing missing optional metadata',async()=>{
  for(const status of [429,503,504]){const client=createCivitaiClient({fetchImpl:async url=>url.includes('/model-versions/')?Response.json(raw):new Response('{}',{status,headers:{'retry-after':'12'}})});
    await assert.rejects(client.resolve('hash:SHA256:'+sha),e=>e.statusCode===status&&e.retryAfterMs===12000);await assert.rejects(client.version(11),e=>e.statusCode===status&&e.retryAfterMs===12000);
  }
  const client=createCivitaiClient({fetchImpl:async url=>url.includes('/model-versions/')?Response.json(raw):new Response('{}',{status:404})});assert.equal((await client.resolve(sha)).fileId,12);assert.equal((await client.version(11)).id,11);
});
test('network diagnostics expose safe actionable codes from nested fetch failures without leaking request details',async()=>{
  const sensitive='https://private.invalid/secret-hash?token=private-token 192.168.5.10',denied=Object.assign(new Error(sensitive),{code:'EACCES',address:'192.168.5.10'}),timeout=Object.assign(new Error(sensitive),{code:'ETIMEDOUT'});
  const aggregate=new TypeError(sensitive,{cause:new AggregateError([timeout,new Error(sensitive,{cause:denied})],sensitive)});
  for(const [cause,code,pattern]of [[aggregate,'EACCES',/network access is blocked/],[Object.assign(new Error(sensitive),{code:'EPERM'}),'EPERM',/server was started/],[Object.assign(new Error(sensitive),{code:'ENOTFOUND'}),'ENOTFOUND',/resolve Civitai/],[new Error(sensitive,{cause:Object.assign(new Error(sensitive),{code:'CERT_HAS_EXPIRED'})}),'CERT_HAS_EXPIRED',/secure connection/],[new DOMException(sensitive,'TimeoutError'),'TIMEOUT',/timed out/],[Object.assign(new Error(sensitive),{code:sensitive}),'NETWORK_ERROR',/could not be reached/]]){
    const client=createCivitaiClient({tokenProvider:()=> 'private-token',fetchImpl:async()=>{throw cause;}});
    await assert.rejects(client.request('/api/v1/models?limit=1'),error=>{assert.equal(error.statusCode,503);assert.equal(error.networkCode,code);assert.match(error.message,pattern);assert.doesNotMatch(error.message+JSON.stringify(error),/private-token|private\.invalid|secret-hash|192\.168/);assert.equal(error.cause,undefined);return true;});
  }
  const controller=new AbortController();controller.abort();const cancelled=createCivitaiClient({fetchImpl:async()=>{throw aggregate;}});await assert.rejects(cancelled.request('/api/v1/models?limit=1',{signal:controller.signal}),error=>error.statusCode===499&&!error.networkCode);
});
test('Model sync stores exact metadata, keeps last known cache on failure and invalidates changed files',async t=>{
  const f=await fixture(t);f.service.syncModels(['model_test']);await finish(f.service);let item=f.service.decorate(f.current);assert.equal(item.displayName,'Catalog title');assert.equal(item.civitai.fileId,12);assert.equal(item.civitai.status,'matched');assert.match(item.remotePreview,/^\/api\/civitai\/media\//);assert.equal(f.current.name,'local-name');
  f.remote.error=503;f.service.syncModels(['model_test']);await finish(f.service);item=f.service.decorate(f.current);assert.equal(item.civitai.status,'matched');assert.equal(item.civitai.refreshStatus,'error');assert.equal(item.displayName,'Catalog title');
  f.remote.error=404;f.service.syncModels(['model_test']);await finish(f.service);assert.equal(f.service.decorate(f.current).civitai.status,'unavailable');
  await f.reopen();assert.equal(f.service.decorate(f.current).civitai.fileId,12);f.current.sizeBytes++;item=f.service.decorate(f.current);assert.equal(item.civitai.status,'stale');assert.equal(item.displayName,undefined);
});
test('Gallery resolver distinguishes unique filenames, short-hash candidates, exact files and remote resources',async t=>{
  const f=await fixture(t);const result=await f.service.resolveResources([{name:'local-name'},{algorithm:'AutoV2',hash:short},{algorithm:'SHA256',hash:sha},{air:'urn:air:sdxl:lora:civitai:10@11'}]);
  assert.equal(result[0].status,'matched');assert.equal(result[0].candidates[0].confidence,'resource');assert.equal(result[0].candidates[0].basis,'filename');assert.equal(result[1].candidates[0].confidence,'candidate');assert.equal(result[2].candidates[0].confidence,'exact');assert.equal(result[3].status,'unresolved');assert.equal(f.remote.calls,undefined);
  const [remote]=await f.service.resolveResources([{air:'urn:air:sdxl:lora:civitai:10@11'}],{remote:true});assert.equal(remote.remote.confidence,'resource');assert.equal(remote.remote.versionId,11);assert.equal(remote.candidates.length,0);
});
test('Credentials remain backend-only and saved drafts/feeds survive restart',async t=>{
  const f=await fixture(t);const result=await f.service.handle({method:'POST',path:'/api/civitai/settings',body:{apiKey:'test-secret-value'}});assert.equal(result.data.configured,true);assert.ok(!JSON.stringify(result).includes('test-secret-value'));
  f.service.saveRecord('curate',{name:'Real feed',username:'creator'});const draft=f.service.saveRecord('draft',{kind:'article',title:'Draft',content:'local only',remote:{id:999}});assert.equal(draft.remote,null);
  await f.reopen();assert.equal(f.service.settings().configured,true);assert.equal(f.service.record(draft.id,'draft').title,'Draft');
  assert.ok(!(await readFile(join(f.dataDir,'civitai.sqlite3'))).includes(Buffer.from('test-secret-value')));
  assert.throws(()=>f.service.saveRecord('draft',{id:'../arbitrary',title:'x'}));
});

test('Gallery resource hash arrays retain exact evidence and reject conflicting IDs and hashes',async t=>{
  const f=await fixture(t);f.service.syncModels(['model_test']);await finish(f.service);
  const [exact,conflict,wrongFile]=await f.service.resolveResources([{hashes:[{algorithm:'SHA-256',digest:sha}]},{air:'urn:air:sdxl:lora:civitai:10@11',hashes:[{algorithm:'SHA256',digest:'B'.repeat(64)}]},{air:'urn:air:sdxl:lora:civitai:10@11+99'}]);
  assert.equal(exact.remote.fileId,12);assert.equal(exact.candidates[0].confidence,'exact');assert.equal(conflict.remote,null);assert.equal(wrongFile.remote,null);
  f.current.modifiedAt='2026-02-02';const [stale]=await f.service.resolveResources([{algorithm:'SHA256',hash:sha}]);assert.equal(stale.candidates[0].provider,undefined);
  f.current.hashes=[{algorithm:'AutoV2',digest:short}];const [weak]=await f.service.resolveResources([{hashes:[{algorithm:'SHA256',digest:sha},{algorithm:'AutoV2',digest:short}]}]);assert.equal(weak.candidates[0].confidence,'candidate');assert.equal(weak.candidates[0].basis,'AutoV2');
});
test('manual sync completes no-match outcomes without importing mismatched metadata or treating them as matched',async t=>{
  const f=await fixture(t);
  for(const files of [[],[{...raw.files[0],hashes:{SHA256:'B'.repeat(64)}}]]){
    f.remote.raw={...raw,files};f.service.syncModels(['model_test']);await finish(f.service);
    const item=f.service.decorate(f.current),job=f.service.jobs()[0];
    assert.equal(item.civitai.status,'no-match');assert.equal(item.civitai.refreshStatus,'complete');
    assert.equal(item.civitai.reasonCode,'hash-not-found');assert.equal(item.civitai.error,'');
    assert.equal(item.civitai.version,undefined);assert.equal(item.displayName,undefined);assert.equal(item.remotePreview,null);
    assert.equal(job.status,'complete');assert.equal(job.results[0].status,'no-match');assert.equal(job.results[0].reasonCode,'hash-not-found');
    await assert.rejects(f.service.handle({method:'GET',path:'/api/civitai/versions/11',query:new URLSearchParams({cached:'1'})}),/not been cached/);
  }
  f.remote.raw={...raw,files:[raw.files[0],{...raw.files[0],id:13}]};f.service.syncModels(['model_test']);await finish(f.service);
  assert.equal(f.service.jobs()[0].status,'failed');assert.equal(f.service.jobs()[0].results[0].reasonCode,'hash-ambiguous');
  assert.equal(f.service.decorate(f.current).civitai.version,undefined);
});
test('an unmatched refresh preserves previously verified provenance without copying a new provider title',async t=>{
  const f=await fixture(t);f.service.syncModels(['model_test']);await finish(f.service);
  const verified=structuredClone(f.service.decorate(f.current).civitai.version);
  f.remote.raw={...raw,name:'Unverified replacement',files:[]};f.service.syncModels(['model_test']);await finish(f.service);
  const item=f.service.decorate(f.current);
  assert.equal(item.civitai.status,'unavailable');assert.equal(item.civitai.refreshStatus,'complete');assert.equal(item.civitai.reasonCode,'hash-not-found');
  assert.deepEqual(item.civitai.version,verified);assert.equal(item.civitai.fileId,12);assert.equal(item.displayName,'Catalog title');
  assert.equal(f.service.jobs()[0].status,'complete');assert.equal(f.service.jobs()[0].results[0].status,'matched');
});

test('Resource names use exact basenames, preserve dotted stems, and respect recorded model kind',async t=>{
  const f=await fixture(t);Object.assign(f.current,{name:'Catalog title',file:'Dream.v2.safetensors',kind:'LoRA'});
  const [pathName,stem,wrongSuffix,wrongKind]=await f.service.resolveResources([
    {name:'subfolder\\Dream.v2.safetensors',kind:'lora'},
    {name:'subfolder/Dream.v2',kind:'lora'}, {name:'Dream.v3'}, {name:'Dream.v2',kind:'checkpoint'}]);
  assert.equal(pathName.candidates[0].confidence,'resource');assert.equal(stem.candidates[0].basis,'filename');assert.equal(stem.candidates[0].confidence,'resource');
  assert.equal(wrongSuffix.candidates.length,0);assert.equal(wrongKind.candidates.length,0);
  assert.equal(f.remote.calls,undefined);
});

test('Local resource evidence distinguishes SHA256_12 from AutoV3 and infers unknown hashes only unambiguously',async t=>{
  const f=await fixture(t),prefix='123456789ABC';f.current.hashes=[{algorithm:'SHA256_12',digest:prefix},{algorithm:'AutoV3',digest:'F'.repeat(12)}];
  const [shaPrefix,tensor,unknown]=await f.service.resolveResources([{algorithm:'sha-256_12',hash:prefix},{algorithm:'AutoV3',hash:prefix},{hash:prefix}]);
  assert.equal(shaPrefix.candidates[0].basis,'SHA256_12');assert.equal(shaPrefix.candidates[0].confidence,'candidate');assert.equal(tensor.candidates.length,0);assert.equal(unknown.candidates[0].basis,'SHA256_12');
  f.current.hashes.push({algorithm:'AutoV3',digest:prefix});
  assert.equal((await f.service.resolveResources([{hash:prefix}]))[0].candidates.length,0);
  f.current.hashes=[{algorithm:'SHA256',digest:sha}];
  assert.equal((await f.service.resolveResources([{hash:sha}]))[0].candidates[0].confidence,'exact');
  f.current.hashStatus='error';
  assert.equal((await f.service.resolveResources([{algorithm:'SHA256',hash:sha}]))[0].candidates.length,0);
  assert.equal(f.remote.calls,undefined);
});

test('Filename resource matching is unique, case-insensitive, kind-aware and never uses a display title',async t=>{
  const f=await fixture(t);Object.assign(f.current,{name:'Human readable title',file:'Dream.v2.safetensors',kind:'LoRA'});
  const reference={name:'Older\\LoRAs\\DREAM.V2.SAFETENSORS',kind:'lora'};
  const [unique,title,fuzzy]=await f.service.resolveResources([reference,{name:'Human readable title'},{name:'Dream'}]);
  assert.equal(unique.candidates[0].confidence,'resource');assert.equal(unique.candidates[0].basis,'filename');
  assert.equal(title.candidates.length,0);assert.equal(fuzzy.candidates.length,0);
  f.extraModels.push({...f.current,id:'duplicate',file:'dream.v2.safetensors',path:'elsewhere/dream.v2.safetensors'});
  const [duplicate]=await f.service.resolveResources([reference]);assert.equal(duplicate.candidates.length,2);assert.ok(duplicate.candidates.every(value=>value.confidence==='candidate'));
  f.extraModels[0].availability='missing';assert.equal((await f.service.resolveResources([reference]))[0].candidates[0].confidence,'resource');
  f.extraModels[0].availability='available';f.extraModels[0].kind='checkpoint';assert.equal((await f.service.resolveResources([reference]))[0].candidates[0].confidence,'resource');
  const [unspecified]=await f.service.resolveResources([{name:'Dream.v2'}]);assert.equal(unspecified.candidates.length,2);assert.ok(unspecified.candidates.every(value=>value.confidence==='candidate'));
  assert.equal(f.remote.calls,undefined);
});

test('Filename matching cannot override embedded hashes or provider identifiers',async t=>{
  const f=await fixture(t),refs=[
    {algorithm:'SHA256',hash:'B'.repeat(64)}, {algorithm:'AutoV2',hash:short},
    {algorithm:'unknown',hash:'BADHASH'}, {hashes:[{algorithm:'SHA256',digest:'short'}]}, {hashes:{SHA256:'B'.repeat(64)}},
    {versionId:99}, {modelId:99}, {fileId:99}, {air:'urn:air:sdxl:lora:civitai:10@99'},
    {url:'https://civitai.com/models/99'}, {versionId:'broken'},
  ].map(value=>({name:'local-name.safetensors',...value}));
  for(const relation of await f.service.resolveResources(refs))assert.ok(relation.candidates.every(value=>value.confidence==='candidate'),JSON.stringify(relation));
  const [exact]=await f.service.resolveResources([{name:'different.safetensors',algorithm:'SHA256',hash:sha}]);assert.equal(exact.candidates[0].confidence,'exact');
  assert.equal(f.remote.calls,undefined);
});

test('A unique short-hash resource uses a current SHA256-verified owned provider file without claiming an exact image hash',async t=>{
  const f=await fixture(t),ref={name:'local-name.safetensors',algorithm:'AutoV2',hash:short};
  f.service.storeVersion(normalizeVersion(raw));
  assert.equal((await f.service.resolveResources([ref]))[0].candidates[0].confidence,'candidate','A cached file alone is not a verified local provider match');
  f.service.syncModels([f.current.id]);await finish(f.service);const requests=f.remote.calls.length;
  const [matched]=await f.service.resolveResources([ref]);assert.equal(matched.remote.fileId,12);assert.equal(matched.candidates[0].confidence,'resource');assert.equal(matched.candidates[0].basis,'AutoV2 + Civitai SHA256');
  assert.equal(matched.remote.confidence,'resource');assert.equal(f.remote.calls.length,requests);
  f.current.modifiedAt='changed';assert.equal((await f.service.resolveResources([ref]))[0].candidates[0].confidence,'candidate');
  f.current.modifiedAt='2026-01-01';f.current.hashes[0].digest='B'.repeat(64);assert.equal((await f.service.resolveResources([ref]))[0].candidates[0].confidence,'candidate');
  f.current.hashes[0].digest=sha;
  f.service.storeVersion(normalizeVersion({...raw,files:[{...raw.files[0],hashes:{...raw.files[0].hashes,SHA256:'B'.repeat(64)}}]}));
  assert.equal((await f.service.resolveResources([ref]))[0].candidates[0].confidence,'candidate','An old match cannot bridge a changed provider file');
  f.service.storeVersion(normalizeVersion({...raw,files:[raw.files[0],{...raw.files[0],id:13}]}));
  const [ambiguousFile]=await f.service.resolveResources([ref]);assert.equal(ambiguousFile.remote,null);assert.equal(ambiguousFile.candidates[0].confidence,'candidate');
  f.service.storeVersion(normalizeVersion(raw));f.service.storeVersion(normalizeVersion({...raw,id:21,modelId:20,files:[{...raw.files[0],id:22}]}));
  const [ambiguousVersion]=await f.service.resolveResources([ref]);assert.equal(ambiguousVersion.remote,null);assert.equal(ambiguousVersion.candidates[0].confidence,'candidate');
  const [wrongFile]=await f.service.resolveResources([{...ref,versionId:11,fileId:99}]);assert.equal(wrongFile.candidates.length,0);
  assert.equal(f.remote.calls.length,requests);
});

test('Cached AIR links to a current owned model as resource evidence, never as a byte-exact image reference',async t=>{
  const f=await fixture(t);f.service.syncModels(['model_test']);await finish(f.service);const requests=f.remote.calls.length;
  const [resource,wrongFormat,wrongVersion,contradiction]=await f.service.resolveResources([
    {air:'urn:air:sdxl:lora:civitai:10@11+12.safetensors'},
    {air:'urn:air:sdxl:lora:civitai:10@11+12.ckpt'},
    {versionId:99,algorithm:'SHA256',hash:sha},
    {air:'urn:air:sdxl:lora:civitai:10@11',modelId:99}]);
  assert.equal(resource.candidates[0].confidence,'resource');assert.equal(resource.candidates[0].provider.fileId,12);assert.equal(resource.remote.confidence,'resource');
  assert.equal(wrongFormat.remote,null);assert.equal(wrongFormat.candidates.length,0);
  assert.equal(wrongVersion.candidates.length,0);assert.equal(contradiction.status,'error');assert.equal(contradiction.candidates.length,0);
  assert.equal(f.remote.calls.length,requests);
  f.remote.error=503;const [offline]=await f.service.resolveResources([{air:'urn:air:sdxl:lora:civitai:10@11'}],{remote:true});
  assert.equal(offline.status,'error');assert.equal(offline.remote.versionId,11);assert.equal(offline.candidates[0].confidence,'resource');
  f.current.modifiedAt='2026-03-01';
  assert.equal((await f.service.resolveResources([{air:'urn:air:sdxl:lora:civitai:10@11'}]))[0].candidates.length,0);
});

test('Preview cache follows only supported redirects, deduplicates fetches and keeps independent handles',async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-media-'));const calls=[];let unsafe=false;
  const library={listModels:()=>({items:[],total:0})};
  const service=await createCivitaiService({dataDir,library,fetchImpl:async(url,options)=>{calls.push(url);assert.equal(options.headers.Authorization,undefined);if(url.endsWith('preview.jpg'))return new Response(null,{status:302,headers:{location:unsafe?'http://127.0.0.1/private':'https://blobs-b2.civitai.com/file/blobs-managed-public/PUBLICIMAGE123'}});return new Response(Buffer.from([255,216,255,224,0,2,255,217]));}});
  t.after(async()=>{await service.close();await rm(dataDir,{recursive:true,force:true});});
  const version=service.storeVersion(normalizeVersion(raw));const path=version.images[0].previewUrl;
  const results=await Promise.all([service.handle({method:'GET',path}),service.handle({method:'GET',path})]);assert.equal(calls.length,2);for(const result of results){assert.equal(result.file.mime,'image/jpeg');assert.equal((await result.file.handle.readFile()).length,8);await result.file.handle.close();}
  const cached=await service.handle({method:'GET',path});await cached.file.handle.close();assert.equal(calls.length,2);
  unsafe=true;const other=service.storeVersion(normalizeVersion({...raw,id:22,images:[{url:'https://image.civitai.com/other/preview.jpg'}]}));await assert.rejects(service.handle({method:'GET',path:other.images[0].previewUrl}),/outside/);assert.ok(!calls.some(url=>url.startsWith('http://127.0.0.1')));
});

async function cachedPreviewFixture(t){
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-cache-guard-'));let requests=0;
  const service=await createCivitaiService({dataDir,library:{listModels:()=>({items:[],total:0})},fetchImpl:async()=>{requests++;return new Response(Buffer.from([255,216,255,224,0,2,255,217]));}});
  t.after(async()=>{await service.close();await rm(dataDir,{recursive:true,force:true});});
  const route=service.storeVersion(normalizeVersion(raw)).images[0].previewUrl;
  const first=await service.handle({method:'GET',path:route});await first.file.handle.close();
  return {dataDir,cache:join(dataDir,'civitai-media'),id:route.split('/').at(-1),get requests(){return requests;},read:()=>service.handle({method:'GET',path:route})};
}
test('Preview cache rejects a replaced directory junction without reading its target',async t=>{
  const f=await cachedPreviewFixture(t),outside=join(f.dataDir,'outside-cache'),original=f.cache+'-original';
  await mkdir(outside);await writeFile(join(outside,f.id),'private fixture bytes');await rename(f.cache,original);
  try{await symlink(outside,f.cache,process.platform==='win32'?'junction':'dir');}
  catch(error){await rename(original,f.cache);if(['EPERM','ENOTSUP'].includes(error.code)){t.skip('Directory links unavailable on this host.');return;}throw error;}
  try{
    await assert.rejects(f.read(),error=>error.statusCode===409&&/cache directory changed/i.test(error.message));
    assert.equal(await readFile(join(outside,f.id),'utf8'),'private fixture bytes');assert.equal(f.requests,1);
  }finally{await unlink(f.cache);await rename(original,f.cache);}
});
test('Preview cache rejects an individual cached-file symlink and preserves the target',async t=>{
  const f=await cachedPreviewFixture(t),outside=join(f.dataDir,'private.txt'),cached=join(f.cache,f.id),original=cached+'.original';
  await writeFile(outside,'private fixture bytes');await rename(cached,original);
  try{await symlink(outside,cached,'file');}
  catch(error){await rename(original,cached);if(['EPERM','ENOTSUP'].includes(error.code)){t.skip('File symlinks unavailable on this host.');return;}throw error;}
  try{
    await assert.rejects(f.read(),error=>error.statusCode===409&&/not a regular file/i.test(error.message));
    assert.equal(await readFile(outside,'utf8'),'private fixture bytes');assert.equal(f.requests,1);
  }finally{await unlink(cached);await rename(original,cached);}
});

test('stored and cached version files expose every available SHA256 copy with its path, excluding missing copies',async t=>{
  const f=await fixture(t);
  // One legacy scalar hash and one indexed hash exercise both modelHashes paths.
  f.current.hashes=[];
  const indexed={...f.current,id:'model_indexed',path:join(f.dataDir,'second-folder','renamed.safetensors'),hash:'',hashes:[{algorithm:'SHA-256',digest:sha.toLowerCase(),status:'ready'}]};
  f.extraModels.push(indexed,{...indexed,id:'model_missing',path:join(f.dataDir,'missing.safetensors'),availability:'missing'});
  const expectedIds=[f.current.id,indexed.id],expectedCopies=[{id:f.current.id,path:f.current.path},{id:indexed.id,path:indexed.path}];
  const stored=f.service.storeVersion(normalizeVersion(raw));
  assert.deepEqual(stored.files[0].ownedIds,expectedIds);assert.deepEqual(stored.files[0].ownedCopies,expectedCopies);
  await f.reopen();
  const cached=(await f.service.handle({method:'GET',path:'/api/civitai/versions/11',query:new URLSearchParams({cached:'1'})})).data;
  assert.deepEqual(cached.files[0].ownedIds,expectedIds);assert.deepEqual(cached.files[0].ownedCopies,expectedCopies);
  // Ownership is projected from the current library rather than frozen in the cache.
  indexed.availability='missing';
  const changed=(await f.service.handle({method:'GET',path:'/api/civitai/versions/11',query:new URLSearchParams({cached:'1'})})).data;
  assert.deepEqual(changed.files[0].ownedIds,[f.current.id]);assert.deepEqual(changed.files[0].ownedCopies,[expectedCopies[0]]);
  assert.equal(f.remote.calls,undefined,'presence checks must not contact Civitai');
});
