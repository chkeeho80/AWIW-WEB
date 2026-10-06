import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { createApp } from '../server.mjs';

function safetensor() {
  const header=Buffer.from(JSON.stringify({__metadata__:{ss_base_model_version:'sdxl_base_v1-0',ss_network_module:'networks.lora',trigger_words:'soft light, fine texture'},'lora_unet_test.lora_down.weight':{dtype:'F32',shape:[1],data_offsets:[0,4]}}));
  const length=Buffer.alloc(8);length.writeBigUInt64LE(BigInt(header.length));return Buffer.concat([length,header,Buffer.alloc(4)]);
}
async function setup(t) {
  const temp=await mkdtemp(join(tmpdir(),'awiw-api-'));
  const source=join(temp,'models','loras'),dataDir=join(temp,'data');await mkdir(source,{recursive:true});
  let app,url;
  async function start(){app=await createApp({dataDir});await listenForFetch(app.server);url='http://127.0.0.1:'+app.server.address().port;}
  await start();
  t.after(async()=>{await app.close();const target=resolve(temp);assert.ok(target.startsWith(resolve(tmpdir())+sep));assert.ok(target.includes('awiw-api-'));await rm(target,{recursive:true,force:true});});
  return {source,temp,dataDir,get url(){return url;},async restart(){await app.close();await start();}};
}
async function api(ctx,path,method='GET',data){
  const response=await fetch(ctx.url+path,{method,headers:method==='GET'?{}:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:method==='GET'?undefined:JSON.stringify(data||{})});
  return {status:response.status,body:await response.json()};
}
async function waitSource(ctx,id){
  for(let i=0;i<200;i++){const {body}=await api(ctx,'/api/model-sources');const source=body.items.find(s=>s.id===id);if(source.status!=='scanning')return source;await new Promise(r=>setTimeout(r,20));}throw new Error('Scan did not finish');
}
test('HTTP library: registration, scan, metadata, hash, persistence, failure recovery and unregister',async t=>{
  const ctx=await setup(t);const original=safetensor(),file=join(ctx.source,'실제 파일 테스트.safetensors');await writeFile(file,original);
  // A real, tiny PNG is served by the model-specific preview endpoint.
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
  await writeFile(join(ctx.source,'실제 파일 테스트.preview.png'),png);
  let result=await api(ctx,'/api/model-sources','POST',{path:ctx.source});assert.equal(result.status,201);const sourceId=result.body.id;
  assert.equal((await api(ctx,'/api/model-sources','POST',{path:ctx.source})).status,409);
  assert.equal((await api(ctx,'/api/model-sources/'+sourceId+'/scan','POST')).status,202);
  assert.equal((await waitSource(ctx,sourceId)).status,'ready');
  result=await api(ctx,'/api/models?q='+encodeURIComponent('실제 파일')+'&group=loras&limit=1');assert.equal(result.status,200);assert.equal(result.body.total,1);assert.equal(result.body.items.length,1);
  const id=result.body.items[0].id;let detail=(await api(ctx,'/api/models/'+id)).body;
  assert.equal(detail.availability,'available');assert.equal(detail.file,'실제 파일 테스트.safetensors');assert.equal(detail.sizeBytes,original.length);assert.equal(detail.group,'loras');assert.equal(detail.hasPreview,true);
  const preview=await fetch(ctx.url+'/api/models/'+id+'/preview');assert.equal(preview.status,200);assert.equal(preview.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await preview.arrayBuffer()),png);
  assert.equal((await api(ctx,'/api/models/'+id+'/hash','POST')).status,202);
  for(let i=0;i<200;i++){detail=(await api(ctx,'/api/models/'+id)).body;if(detail.hashStatus!=='hashing')break;await new Promise(r=>setTimeout(r,10));}
  assert.equal(detail.hash,createHash('sha256').update(original).digest('hex'));
  await ctx.restart();assert.equal((await api(ctx,'/api/models/'+id)).body.hash,detail.hash);assert.equal((await api(ctx,'/api/model-sources')).body.items.length,1);
  const moved=ctx.source+'-offline';await rename(ctx.source,moved);
  await api(ctx,'/api/model-sources/'+sourceId+'/scan','POST');assert.equal((await waitSource(ctx,sourceId)).status,'error');
  assert.equal((await api(ctx,'/api/models/'+id)).body.availability,'unverified');
  await rename(moved,ctx.source);await api(ctx,'/api/model-sources/'+sourceId+'/scan','POST');assert.equal((await waitSource(ctx,sourceId)).status,'ready');
  assert.equal((await api(ctx,'/api/models/'+id)).body.availability,'available');
  assert.equal((await api(ctx,'/api/model-sources/'+sourceId,'DELETE')).status,200);
  assert.equal((await api(ctx,'/api/models')).body.total,0);assert.deepEqual(await readFile(file),original);
});

test('Local API rejects foreign origins, forged Host and unmarked writes; private files stay private',async t=>{
  const ctx=await setup(t);
  assert.equal((await fetch(ctx.url+'/api/model-sources',{headers:{Origin:'https://example.com'}})).status,403);
  assert.equal((await fetch(ctx.url+'/api/models',{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
  assert.equal((await fetch(ctx.url+'/api/model-sources',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:ctx.source})})).status,403);
  assert.equal((await fetch(ctx.url+'/api/model-sources',{method:'POST',headers:{'Content-Type':'text/plain','X-AWIW-Request':'1'},body:'{}'})).status,415);
  assert.equal((await fetch(ctx.url+'/api/model-sources',{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:'['})).status,400);
  const forged=await new Promise((resolveResponse,reject)=>{const req=http.get(ctx.url+'/api/models',{headers:{Host:'evil.example'}},res=>{res.resume();resolveResponse(res.statusCode);});req.on('error',reject);});assert.equal(forged,403);
  for(const path of ['/backend/library.mjs','/.awiw-data/library.sqlite','/server.mjs','/package.json'])assert.equal((await fetch(ctx.url+path)).status,404,path);
  assert.equal((await api(ctx,'/api/models?limit=-1')).status,400);
  assert.equal((await api(ctx,'/api/models/'+encodeURIComponent("' OR 1=1 --"))).status,404);
  assert.equal((await fetch(ctx.url+'/src/models.js')).status,200);
  const dirs=await api(ctx,'/api/directories?path='+encodeURIComponent(join(ctx.temp,'models')));assert.equal(dirs.status,200);assert.equal(dirs.body.items[0].name,'loras');
  assert.equal((await api(ctx,'/api/directories?path=relative')).status,400);
  assert.equal((await api(ctx,'/api/model-sources')).body.items.length,0);
});

test('HTTP details distinguish sidecar claims from computed hashes and expose base-family counts', async t => {
  const ctx=await setup(t);
  const original=safetensor();
  await writeFile(join(ctx.source,'studio.safetensors'),original);
  await writeFile(join(ctx.source,'studio.civitai.info'),JSON.stringify({
    name:'Version 2',baseModel:'Pony',trainedWords:['studio light'],
    model:{name:'Studio Portrait',type:'LORA',creator:{username:'Example creator'},tags:['portrait']},
    description:'<p>Local sidecar description.</p>',
    files:[{name:'studio.safetensors',metadata:{fp:'fp16'},hashes:{SHA256:'F'.repeat(64)}}],
  }));
  const registered=(await api(ctx,'/api/model-sources','POST',{path:ctx.source})).body;
  await api(ctx,`/api/model-sources/${registered.id}/scan`,'POST');
  assert.equal((await waitSource(ctx,registered.id)).status,'ready');
  const models=(await api(ctx,'/api/models?group=loras&base=Pony')).body;
  assert.equal(models.total,1);
  assert.ok(models.facets.baseGroups.some(row=>row.group==='loras'&&row.base==='Pony'&&row.count===1));
  const id=models.items[0].id;
  let detail=(await api(ctx,'/api/models/'+id)).body;
  assert.equal(detail.metadataSummary.title,'Studio Portrait');
  assert.equal(detail.metadataSummary.creator,'Example creator');
  assert.equal(detail.baseConfidence,'declared');
  assert.ok(detail.metadataSources.some(row=>row.kind==='civitai-sidecar'&&row.status==='ready'));
  assert.ok(detail.declaredHashes.some(row=>row.algorithm==='SHA256'&&row.digest==='F'.repeat(64)));
  assert.ok(detail.triggerWords.includes('studio light'));
  await api(ctx,`/api/models/${id}/hash`,'POST');
  for(let i=0;i<200;i++){detail=(await api(ctx,'/api/models/'+id)).body;if(detail.hashStatus!=='hashing')break;await new Promise(r=>setTimeout(r,10));}
  const computed=detail.hashes.filter(row=>row.status==='ready');
  assert.equal(computed.length,8);
  assert.ok(computed.every(row=>row.source==='computed'));
  assert.equal(computed.find(row=>row.algorithm==='SHA256').digest,createHash('sha256').update(original).digest('hex').toUpperCase());
  assert.notEqual(computed.find(row=>row.algorithm==='SHA256').digest,detail.declaredHashes[0].digest);
  await ctx.restart();
  assert.deepEqual((await api(ctx,'/api/models/'+id)).body.hashes,detail.hashes);
  assert.deepEqual(await readFile(join(ctx.source,'studio.safetensors')),original);
});
