import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,open,mkdir,readFile} from 'node:fs/promises';
import {get} from 'node:http';
import {setTimeout as pause} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {createApp} from '../server.mjs';
import {singleByteRange} from '../backend/http-range.mjs';
import {createComfyVideoAssetResolver} from '../backend/comfy-video-asset-resolver.mjs';

test('Gallery clip previews cross the real server boundary with range, environment and pinned-revision checks',async t=>{
 const dataDir=await mkdtemp(join(tmpdir(),'awiw-video-source-http-')),folder=join(dataDir,'originals'),file=join(folder,'boat.mp4'),bytes=Buffer.from('fixture video bytes for source transport');
 await mkdir(folder);await writeFile(file,bytes);
 const app=await createApp({dataDir:join(dataDir,'app-data')});
 t.after(async()=>{await app.close();const target=resolve(dataDir);assert.ok(target.startsWith(resolve(tmpdir())+sep)&&target.includes('awiw-video-source-http-'));await rm(target,{recursive:true,force:true});});
 const env=(await app.comfy.handle({method:'POST',path:'/api/comfy/environments',body:{name:'Offline fixture',url:'http://127.0.0.1:9'}})).data;
 const source=await app.gallery.addSource(folder,{watch:false});await app.gallery.waitForScans();
 const asset=app.gallery.listImages({sourceId:source.id,mediaType:'video'}).items[0];assert.ok(asset);
 const resolved=await createComfyVideoAssetResolver({gallery:app.gallery}).resolve(asset.id);
 await new Promise(done=>app.server.listen(0,'127.0.0.1',done));const base='http://127.0.0.1:'+app.server.address().port;
 const route=`/api/comfy/environments/${env.id}/video/project-sources/asset/${asset.id}/file`,url=base+route+'?revision='+resolved.revision;
 const range=await fetch(url,{headers:{Range:'bytes=0-6'}});assert.equal(range.status,206);assert.equal(range.headers.get('content-type'),'video/mp4');assert.deepEqual(Buffer.from(await range.arrayBuffer()),bytes.subarray(0,7));
 const head=await fetch(url,{method:'HEAD'});assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),String(bytes.length));
 assert.equal((await fetch(base+route+'?revision='+'0'.repeat(64))).status,409);
 assert.equal((await fetch(base+route.replace(env.id,'missing-environment'))).status,404);
 assert.deepEqual(await readFile(file),bytes);
});

test('media byte ranges include bounded, open-ended, suffix and unsatisfiable requests without integer overflow',()=>{
  assert.deepEqual(singleByteRange('bytes=0-0',100),{start:0,end:0,length:1});
  assert.deepEqual(singleByteRange('bytes=8-12',100),{start:8,end:12,length:5});
  assert.deepEqual(singleByteRange('bytes=90-',100),{start:90,end:99,length:10});
  assert.deepEqual(singleByteRange('bytes=-12',100),{start:88,end:99,length:12});
  assert.deepEqual(singleByteRange('bytes=-999999999999999999999999',100),{start:0,end:99,length:100});
  assert.deepEqual(singleByteRange('bytes=90-99999999999999999999999',100),{start:90,end:99,length:10});
  for(const range of ['bytes=100-','bytes=999999999999999999999999-','bytes=-0'])assert.deepEqual(singleByteRange(range,100),{unsatisfiable:true});
  assert.deepEqual(singleByteRange('bytes=0-',0),{unsatisfiable:true});
  for(const range of [undefined,'','items=0-9','bytes=20-10','bytes=-','bytes=0-2,4-6','bytes=NaN-5'])assert.equal(singleByteRange(range,100),null);
});

test('cached Civitai video supports browser seeking, HEAD, range fallback and cache reuse over real HTTP',async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-video-http-'));
  const bytes=Buffer.concat([Buffer.from('000000206674797069736f6d0000020069736f6d69736f32617663316d703431','hex'),Buffer.alloc(120,0x37)]);
  bytes.writeUInt32BE(120,32);bytes.write('mdat',36,'ascii');
  let remoteCalls=0;
  const app=await createApp({dataDir,civitaiOptions:{fetchImpl:async()=>{remoteCalls++;return new Response(bytes,{headers:{'Content-Type':'video/mp4'}});}}});
  t.after(async()=>{await app.close();const target=resolve(dataDir);assert.ok(target.startsWith(resolve(tmpdir())+sep)&&target.includes('awiw-video-http-'));await rm(target,{recursive:true,force:true});});
  await new Promise(done=>app.server.listen(0,'127.0.0.1',done));
  const base='http://127.0.0.1:'+app.server.address().port;
  const version=app.civitai.storeVersion({id:81,modelId:80,images:[{type:'video',url:'https://image.civitai.com/range-fixture.mp4',width:200,height:300}],files:[]});
  const url=base+version.images[0].videoUrl;
  const first=await fetch(url,{headers:{Range:'bytes=0-31'}});
  assert.equal(first.status,206);assert.equal(first.headers.get('content-type'),'video/mp4');assert.equal(first.headers.get('content-range'),`bytes 0-31/${bytes.length}`);assert.equal(first.headers.get('content-length'),'32');assert.equal(first.headers.get('accept-ranges'),'bytes');assert.match(first.headers.get('content-security-policy'),/media-src 'self'/);assert.deepEqual(Buffer.from(await first.arrayBuffer()),bytes.subarray(0,32));
  for(const [range,start,end]of [['bytes=32-',32,bytes.length-1],['bytes=-10',bytes.length-10,bytes.length-1],['bytes=140-9999',140,bytes.length-1]]){
    const response=await fetch(url,{headers:{Range:range}});assert.equal(response.status,206);assert.equal(response.headers.get('content-range'),`bytes ${start}-${end}/${bytes.length}`);assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes.subarray(start,end+1));
  }
  const head=await fetch(url,{method:'HEAD',headers:{Range:'bytes=0-31'}});assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),String(bytes.length));assert.equal((await head.arrayBuffer()).byteLength,0);
  const etag=first.headers.get('etag');assert.ok(etag);
  const same=await fetch(url,{headers:{Range:'bytes=0-3','If-Range':etag}});assert.equal(same.status,206);assert.deepEqual(Buffer.from(await same.arrayBuffer()),bytes.subarray(0,4));
  const cached=await fetch(url,{headers:{'If-None-Match':etag}});assert.equal(cached.status,304);assert.equal((await cached.arrayBuffer()).byteLength,0);
  const outside=await fetch(url,{headers:{Range:'bytes=99999-'}});assert.equal(outside.status,416);assert.equal(outside.headers.get('content-range'),`bytes */${bytes.length}`);assert.equal((await outside.arrayBuffer()).byteLength,0);
  for(const headers of [{Range:'bytes=0-1,5-6'},{Range:'other=0-4'},{Range:'bytes=0-1','If-Range':'"old-version"'}]){const response=await fetch(url,{headers});assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);}
  assert.equal(remoteCalls,1,'Repeated seek requests must reuse the cached video, not download it again.');
});

test('HTTP preview disconnects explicitly close handles before media delivery, during stat and during streaming',async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-video-abort-')),path=join(dataDir,'synthetic.mp4');
  await writeFile(path,Buffer.alloc(4*1024*1024,0x37));
  const app=await createApp({dataDir,civitaiOptions:{fetchImpl:()=>{throw Error('This test must not use a remote connection.');}}});
  t.after(async()=>{await app.close();const target=resolve(dataDir);assert.ok(target.startsWith(resolve(tmpdir())+sep)&&target.includes('awiw-video-abort-'));await rm(target,{recursive:true,force:true});});
  await new Promise(done=>app.server.listen(0,'127.0.0.1',done));const base='http://127.0.0.1:'+app.server.address().port;
  const original=app.civitai.handle;
  const waitClosed=async handle=>{for(let i=0;i<100&&handle.fd!==-1;i++)await pause(5);assert.equal(handle.fd,-1,'The HTTP request must close the FileHandle without relying on garbage collection.');};
  for(const stage of ['media','stat','stream']){
    let release,entered;const gate=new Promise(done=>release=done),ready=new Promise(done=>entered=done),handle=await open(path,'r');
    if(stage==='stat'){const stat=handle.stat.bind(handle);handle.stat=async()=>{entered();await gate;return stat();};}
    const route='/api/civitai/abort-'+stage;
    app.civitai.handle=async request=>{if(request.path!==route)return original(request);if(stage==='media'){entered();await gate;}return{file:{handle,mime:'video/mp4',cacheKey:'abort-'+stage}};};
    let serverClosed;const closed=new Promise(done=>serverClosed=done);
    const observe=(request,response)=>{if(request.url===route)response.once('close',serverClosed);};app.server.on('request',observe);
    let client;
    const arrived=stage==='stream'?new Promise(done=>{client=get(base+route,response=>{response.once('data',()=>{response.pause();done();});});client.on('error',()=>{});}):ready;
    if(stage!=='stream'){client=get(base+route);client.on('error',()=>{});}
    await arrived;client.destroy();await closed;release();await waitClosed(handle);app.server.off('request',observe);
    assert.equal((await fetch(base+'/api/health')).status,200,'An aborted preview must leave the server available.');
  }
});
