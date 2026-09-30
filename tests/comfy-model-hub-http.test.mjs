import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {createApp} from '../server.mjs';

function tensor(){const json=Buffer.from(JSON.stringify({__metadata__:{'modelspec.title':'Hub fixture'},weight:{dtype:'F32',shape:[1],data_offsets:[0,4]}})),length=Buffer.alloc(8);length.writeBigUInt64LE(BigInt(json.length));return Buffer.concat([length,json,Buffer.alloc(4)]);}
async function until(read,predicate){for(let i=0;i<300;i++){const value=await read();if(predicate(value))return value;await delay(10);}assert.fail('Hub fixture did not finish.');}
async function setup(t){
 const temp=await mkdtemp(path.join(tmpdir(),'awiw-hub-http-')),root=path.join(temp,'ComfyUI'),dataDir=path.join(temp,'data');
 await mkdir(root);await writeFile(path.join(root,'main.py'),'# synthetic installation');await writeFile(path.join(root,'folder_paths.py'),'folder_names_and_paths["checkpoints"] = ([os.path.join(models_dir, "checkpoints")], supported_pt_extensions)');
 const bytes=tensor(),revision='a'.repeat(40),sha256=createHash('sha256').update(bytes).digest('hex'),variant={id:'fixture',filename:'fixture.safetensors',label:'Fixture',repo:'fixture/official',path:'fixture.safetensors',revision,sha256,sizeBytes:bytes.length};
 const catalog={bundles:[{id:'fixture',name:'Official fixture',components:[{id:'model',role:'checkpoints',required:true,variants:[variant]}]}]};let metadataCalls=0,downloadCalls=0,gated=false;
 const app=await createApp({dataDir,hashEnrichmentOptions:{idleMs:60000,pollMs:60000},civitaiOptions:{fetchImpl:async()=>{throw new Error('No Civitai requests expected.');}},modelHubOptions:{catalog,fetchImpl:async url=>{
  if(String(url).startsWith('https://huggingface.co/api/models/')){metadataCalls++;return Response.json({id:variant.repo,sha:revision,gated,siblings:[{rfilename:variant.path,lfs:{sha256,size:bytes.length}}]});}
  assert.equal(String(url),'https://huggingface.co/fixture/official/resolve/'+revision+'/fixture.safetensors');downloadCalls++;return new Response(bytes,{headers:{'Content-Length':String(bytes.length)}});
 }}});
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 // http.request also handles ephemeral ports forbidden by browser fetch.
 const request=(url,method='GET',body)=>new Promise((resolve,reject)=>{const req=http.request({host:'127.0.0.1',port:app.server.address().port,path:url,method,headers:{'Content-Type':'application/json','X-AWIW-Request':'1'}},res=>{let text='';res.setEncoding('utf8');res.on('data',s=>text+=s);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(text)}));});req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));});
 t.after(async()=>{await app.close();const relative=path.relative(path.resolve(tmpdir()),path.resolve(temp));assert.ok(relative&&!path.isAbsolute(relative)&&!relative.startsWith('..')&&path.basename(temp).startsWith('awiw-hub-http-'));await rm(temp,{recursive:true,force:true});});
 const environment=(await request('/api/comfy/environments','POST',{name:'Hub fixture',url:'http://127.0.0.1:8188/',root})).body;
 return {app,request,root,bytes,environment,selection:{environmentId:environment.id,bundleId:'fixture',files:[{componentId:'model',variantId:'fixture'}]},get metadataCalls(){return metadataCalls;},get downloadCalls(){return downloadCalls;},gate(){gated=true;}};
}

test('Model Hub HTTP review and verified publication register assets and shared activity without starting ComfyUI',async t=>{
 const f=await setup(t),catalog=await f.request('/api/comfy/model-hub?environmentId='+f.environment.id);
 assert.equal(catalog.status,200);assert.equal(catalog.body.bundles.length,1);assert.equal(f.metadataCalls,0,'opening Hub performs only local inventory');
 const review=await f.request('/api/comfy/model-hub/review','POST',f.selection);assert.equal(review.status,200);assert.equal(review.body.downloadSize,f.bytes.length);assert.equal(f.downloadCalls,0);
 const start=await f.request('/api/comfy/model-hub/downloads','POST',{reviewId:review.body.reviewId});assert.equal(start.status,202);
 const jobs=await until(async()=>(await f.request('/api/comfy/model-hub/jobs')).body.jobs,items=>items.some(j=>['complete','failed'].includes(j.status)));
 assert.equal(jobs[0].status,'complete',jobs[0].error);assert.equal(jobs[0].warning,'');assert.deepEqual(await readFile(path.join(f.root,'models','checkpoints','fixture.safetensors')),f.bytes);assert.equal(f.downloadCalls,1);
 const models=await until(async()=>(await f.request('/api/models')).body,body=>body.total===1);assert.equal(models.items[0].file,'fixture.safetensors');
 assert.equal(models.items[0].hash,createHash('sha256').update(f.bytes).digest('hex'),'publication immediately shares the verified download SHA with Assets');assert.equal(models.items[0].hashes[0].source,'verified-cache');
 const history=(await f.request('/api/activity?scope=comfy-model-downloads')).body;assert.ok(history.items.some(item=>item.action==='model-download'&&item.status==='complete'&&item.route==='#comfy/model-hub'));
 const checked=await f.request('/api/comfy/model-hub/review','POST',f.selection);assert.equal(checked.body.files[0].status,'existing');assert.equal(checked.body.downloadSize,0);assert.equal(f.downloadCalls,1);
});

test('Model Hub HTTP preserves actionable provider errors without starting a download',async t=>{
 const f=await setup(t);f.gate();const response=await f.request('/api/comfy/model-hub/review','POST',f.selection);
 assert.equal(response.status,403);assert.equal(response.body.error.code,'hf-gated');assert.match(response.body.error.sourceUrl,/^https:\/\/huggingface\.co\/fixture\/official\/blob\//);assert.equal(f.downloadCalls,0);
});

test('Model Hub uses unchanged library SHA for renamed files in Launcher extra paths without remote calls or downloads',async t=>{
 const f=await setup(t),extra=path.join(f.root,'external-models'),folder=path.join(extra,'checkpoints');
 await mkdir(folder,{recursive:true});const renamed=path.join(folder,'my-renamed-model.safetensors');await writeFile(renamed,f.bytes);
 await writeFile(path.join(f.root,'extra_model_paths.yaml'),`owned:\n  base_path: ${JSON.stringify(extra)}\n  checkpoints: checkpoints\n`);
 const source=await f.app.library.addSource(folder);await f.app.library.scanSource(source.id);
 await until(()=>f.app.library.listSources().find(s=>s.id===source.id),s=>s.status==='ready');
 const model=f.app.library.listModels({limit:10}).items[0];
 let candidates=f.app.library.findModelIdentityCandidates({sizeBytes:[f.bytes.length]});
 assert.equal(candidates.length,1);assert.equal(candidates[0].path,renamed);assert.equal(candidates[0].sha256,'','unhashed size candidates are not identity proof');
 await f.app.library.hashModel(model.id,{profile:'sha256'});await f.app.library.waitForHash(model.id);
 const hash=f.app.library.getModel(model.id).hash;
 candidates=f.app.library.findModelIdentityCandidates({sha256s:[hash.toUpperCase()]});
 assert.equal(candidates.length,1);assert.equal(candidates[0].sha256,hash);
 const info=await stat(renamed,{bigint:true});assert.equal(candidates[0].signature,[info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].map(String).join(':'));
 let shown=(await f.request('/api/comfy/model-hub?environmentId='+f.environment.id)).body;
 const variant=shown.bundles[0].components[0].variants[0];assert.equal(variant.status,'verified');assert.deepEqual(variant.verifiedPaths,[renamed]);
 assert.ok(shown.inventory.folders.some(item=>item.path===folder));assert.equal(shown.inventory.configSource,'preset');assert.equal(shown.inventory.presetName,'ComfyUI defaults');
 assert.equal(f.metadataCalls,0);assert.equal(f.downloadCalls,0);
 await writeFile(renamed,Buffer.alloc(f.bytes.length,42));
 shown=(await f.request('/api/comfy/model-hub?environmentId='+f.environment.id)).body;
 assert.notEqual(shown.bundles[0].components[0].variants[0].status,'verified','same size replacement invalidates cached SHA proof');
 assert.equal(f.metadataCalls,0);assert.equal(f.downloadCalls,0);
});

test('Model Hub folder check finds renamed owned bytes outside Comfy paths without silently reconfiguring Launcher',async t=>{
 const f=await setup(t),folder=path.join(f.root,'separate-library');await mkdir(folder);
 const file=path.join(folder,'different-name.safetensors');await writeFile(file,f.bytes);
 const checked=await f.request('/api/comfy/model-hub/inventory/check','POST',{...f.selection,folderPath:folder});
 assert.equal(checked.status,200);const variant=checked.body.bundle.components[0].variants[0];
 assert.equal(variant.status,'outside-paths');assert.ok(variant.matches.some(item=>item.path===file&&item.match==='sha256'&&!item.configured));
 assert.ok(!checked.body.inventory.folders.some(item=>item.path===folder));assert.ok(checked.body.inventory.manualFolders.some(item=>item.path===folder));
 assert.equal(f.metadataCalls,0);assert.equal(f.downloadCalls,0);assert.deepEqual(await readFile(file),f.bytes);
 const review=await f.request('/api/comfy/model-hub/review','POST',f.selection);assert.equal(review.status,409);assert.equal(review.body.error.code,'existing-outside-model-paths');
 assert.equal(f.downloadCalls,0);
});
