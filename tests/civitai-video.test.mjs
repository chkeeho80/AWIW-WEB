import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createCivitaiService } from '../backend/civitai.mjs';
import { normalizeVersion, allowedMedia } from '../backend/civitai-client.mjs';
import { previewVariants, verifyMedia, VIDEO_RESPONSE_BYTES } from '../backend/civitai-media.mjs';

const sha='A'.repeat(64),edge='https://image.civitai.com/account/media-identifier/width=450/cover.mp4';
const jpeg=Buffer.from([255,216,255,224,0,2,255,217]);
const mp4=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(4),Buffer.from('isomiso2'),Buffer.from([0,0,0,8]),Buffer.from('mdat')]);
const webm=Buffer.from([0x1a,0x45,0xdf,0xa3,0x87,0x42,0x82,0x84,0x77,0x65,0x62,0x6d]);
const raw={id:11,modelId:10,name:'One',files:[{id:12,name:'model.safetensors',hashes:{SHA256:sha}}],images:[{type:'video',url:edge,width:784,height:1168},{type:'image',url:'https://image.civitai.com/second.jpg',width:512,height:512}]};

async function fixture(t,{automatic=false,seedLegacy=false,respond}={}){
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-video-')),calls=[];
  const current={id:'model',sourceId:'source',name:'Local',file:'local.safetensors',path:join(dataDir,'unopened.safetensors'),sizeBytes:10,modifiedAt:'original',fileRevision:'original',availability:'available',hash:sha,hashStatus:'ready'};
  const source={id:'source',name:'User folder',status:'ready',civitaiAutoSync:automatic};
  const library={getModel:()=>({...current}),hashModel:async()=>({...current}),listModels:()=>({items:[{...current}],total:1}),listSources:()=>[source],isSourceBusy:()=>false};
  if(seedLegacy){
    const db=new DatabaseSync(join(dataDir,'civitai.sqlite3')),version={...normalizeVersion(raw),checkedAt:'2026-01-01',images:normalizeVersion(raw).images.map(i=>({...i,previewUrl:'/api/civitai/media/'+createHash('sha256').update(i.url).digest('hex')}))};
    db.exec('CREATE TABLE media(id TEXT PRIMARY KEY,url TEXT NOT NULL,mime TEXT,path TEXT); CREATE TABLE versions(id INTEGER PRIMARY KEY,data TEXT NOT NULL,updated_at TEXT NOT NULL); CREATE TABLE matches(asset_id TEXT PRIMARY KEY,revision TEXT NOT NULL,data TEXT NOT NULL);');
    db.prepare('INSERT INTO versions VALUES(?,?,?)').run(11,JSON.stringify(version),'2026-01-01');
    db.prepare('INSERT INTO matches VALUES(?,?,?)').run(current.id,[current.id,current.path,current.sizeBytes,current.modifiedAt,current.hash].join('|'),JSON.stringify({status:'matched',version,checkedAt:'2026-01-01'}));
    db.close();
  }
  let custom=respond,service;
  const fetchImpl=async(url,options)=>{
    calls.push({url,options});assert.equal(options.headers.Authorization,undefined,'Media must not receive API credentials.');
    if(custom)return custom(url,options);
    if(url.includes('/by-hash/'))return Response.json(raw);
    if(url.endsWith('/models/10'))return Response.json({id:10,name:'Remote model'});
    if(url.includes('anim=false'))return new Response(jpeg,{headers:{'content-type':'image/jpeg'}});
    if(url.includes('transcode=true'))return new Response(mp4,{headers:{'content-type':'video/mp4'}});
    return new Response(jpeg,{headers:{'content-type':'image/jpeg'}});
  };
  const open=()=>createCivitaiService({dataDir,library,fetchImpl});service=await open();
  t.after(async()=>{await service.close();await rm(dataDir,{recursive:true,force:true});});
  return {dataDir,calls,current,get service(){return service;},set respond(value){custom=value;},async reopen(){await service.close();service=await open();},async read(route){const result=await service.handle({method:'GET',path:route});try{return {bytes:await result.file.handle.readFile(),mime:result.file.mime};}finally{await result.file.handle.close();}}};
}

test('official edge videos have still poster + bounded hover rendition; unfamiliar paths never gain guessed transforms',()=>{
  const variants=previewVariants(edge,'video');
  assert.match(variants.poster,/transcode=true,anim=false,width=1600\/media-identifier\.jpeg$/);
  assert.match(variants.fallback,/transcode=true,anim=false,width=450\/media-identifier\.jpeg$/);
  assert.match(variants.video,/transcode=true,width=450\/media-identifier\.mp4$/);
  for(const url of ['https://image.civitai.com/one.mp4','https://blobs-b2.civitai.com/file/blobs-managed-public/VIDEO123',edge+'?token=one'])assert.deepEqual(previewVariants(url,'video'),{poster:null,video:url,fallback:null});
  assert.equal(previewVariants('https://untrusted.invalid/file.mp4','video').video,null);
});

test('automatic model sync preserves video-first cover and fetches only its static poster',async t=>{
  const f=await fixture(t,{automatic:true});await f.service.waitForSourceSync();
  const item=f.service.decorate(f.current),cover=item.remoteMedia;
  assert.equal(cover.type,'video');assert.equal(cover.width,784);assert.equal(cover.height,1168);assert.equal(item.remotePreview,cover.posterUrl);
  assert.equal(item.civitai.version.images[0].previewUrl,cover.posterUrl);assert.equal(item.civitai.version.images[0].videoUrl,cover.videoUrl);
  const mediaCalls=f.calls.filter(c=>c.url.startsWith('https://image.civitai.com/'));
  assert.equal(mediaCalls.length,1);assert.match(mediaCalls[0].url,/anim=false/);assert.ok(!f.calls.some(c=>c.url.endsWith('second.jpg')));
  assert.equal((await f.read(cover.posterUrl)).mime,'image/jpeg');assert.equal(f.calls.length,3,'Static poster is already cached by sync.');
  assert.equal((await f.read(cover.videoUrl)).mime,'video/mp4');assert.equal(f.calls.length,4,'First explicit video read starts one video download.');
  await f.reopen();assert.equal((await f.read(cover.videoUrl)).mime,'video/mp4');assert.equal(f.calls.length,4,'Video survives server restart without refetch.');
});

test('old cached version and match upgrade offline without resetting checked timestamps or provider order',async t=>{
  const f=await fixture(t,{seedLegacy:true});
  const cover=f.service.decorate(f.current).remoteMedia;
  const result=(await f.service.handle({method:'GET',path:'/api/civitai/versions/11',query:new URLSearchParams({cached:'1'})})).data;
  assert.equal(result.checkedAt,'2026-01-01');assert.equal(result.images[0].type,'video');assert.equal(result.images[0].posterUrl,cover.posterUrl);assert.equal(result.images[0].videoUrl,cover.videoUrl);
  assert.notEqual(cover.videoUrl,'/api/civitai/media/'+createHash('sha256').update(edge).digest('hex'),'Video cannot share an old image registration.');
  assert.equal(f.calls.length,0);
  const db=new DatabaseSync(join(f.dataDir,'civitai.sqlite3'));assert.equal(db.prepare('SELECT updated_at FROM versions').get().updated_at,'2026-01-01');db.close();
});

test('video poster tries only the known same-media alternate when the CDN returns MP4 instead of a still',async t=>{
  let cancelled=false;
  const f=await fixture(t,{respond:async url=>url.includes('width=1600')?new Response(new ReadableStream({cancel(){cancelled=true;}}),{headers:{'content-type':'video/mp4'}}):new Response(jpeg,{headers:{'content-type':'image/jpeg'}})});
  const poster=f.service.storeVersion(normalizeVersion(raw)).images[0].posterUrl;
  assert.equal((await f.read(poster)).mime,'image/jpeg');assert.equal(cancelled,true,'A poster response declared as video is cancelled without reading the video body.');assert.equal(f.calls.length,2);assert.ok(f.calls.every(c=>c.url.includes('anim=false')));
  await f.read(poster);assert.equal(f.calls.length,2,'Successful fallback is cached under the poster route.');
});

test('MP4 and WebM require matching video MIME; image consumers cannot serve video bytes',async t=>{
  assert.equal(verifyMedia(mp4,'video','video/mp4'),'video/mp4');assert.equal(verifyMedia(webm,'video','video/webm'),'video/webm');
  for(const [bytes,type,mime]of [[mp4,'image','video/mp4'],[mp4,'video','image/jpeg'],[mp4,'video','video/webm'],[jpeg,'video','video/mp4'],[mp4,'video',''],[Buffer.from('html'),'video','video/mp4']])assert.throws(()=>verifyMedia(bytes,type,mime),/supported/);
  const f=await fixture(t,{respond:async()=>new Response(mp4,{headers:{'content-type':'video/mp4'}})});
  const imageRoute=f.service.mediaURL('https://image.civitai.com/image-consumer.jpg');await assert.rejects(f.read(imageRoute),/supported image/);
});

test('video download caps declared and streamed response sizes before caching',async t=>{
  const f=await fixture(t,{respond:async()=>new Response(mp4,{headers:{'content-type':'video/mp4','content-length':String(VIDEO_RESPONSE_BYTES+1)}})});
  const route=f.service.storeVersion(normalizeVersion(raw)).images[0].videoUrl;await assert.rejects(f.read(route),/too large/);
  f.respond=async()=>{let count=0;return new Response(new ReadableStream({pull(controller){controller.enqueue(Buffer.alloc(1024*1024));if(++count===65)controller.close();}}),{headers:{'content-type':'video/mp4'}});};
  await assert.rejects(f.read(route),/too large/);
  const db=new DatabaseSync(join(f.dataDir,'civitai.sqlite3'));assert.equal(db.prepare('SELECT path FROM media WHERE id=?').get(route.split('/').at(-1)).path,null);db.close();
});

test('video redirects keep host restrictions, deduplicate downloads, and never receive credentials',async t=>{
  const f=await fixture(t,{respond:async url=>url.includes('image.civitai.com')?new Response(null,{status:302,headers:{location:'https://blobs-b2.civitai.com/file/blobs-managed-public/VIDEO123'}}):new Response(webm,{headers:{'content-type':'video/webm'}})});
  const route=f.service.storeVersion(normalizeVersion(raw)).images[0].videoUrl;
  const pair=await Promise.all([f.read(route),f.read(route)]);assert.ok(pair.every(p=>p.mime==='video/webm'));assert.equal(f.calls.length,2);
  f.respond=async()=>new Response(null,{status:302,headers:{location:'http://127.0.0.1/private'}});
  const other=f.service.mediaURL('https://image.civitai.com/other.mp4',{type:'video'});await assert.rejects(f.read(other),/outside/);assert.ok(!f.calls.some(c=>c.url.startsWith('http://127.0.0.1')));
});

test('Civitai managed-public blob redirects accept known media suffixes without opening other storage paths',async t=>{
  const prefix='https://blobs-b2.civitai.com/file/blobs-managed-public/',actual=prefix+'0S8A1ECWPCFQG0YADPZF37Z570.mp4';
  for(const suffix of ['','.jpg','.jpeg','.png','.webp','.gif','.avif','.mp4','.webm'])assert.equal(allowedMedia(prefix+'PUBLIC_MEDIA-123'+suffix),prefix+'PUBLIC_MEDIA-123'+suffix);
  const denied=[prefix+'nested/VIDEO.mp4',prefix+'VIDEO.html',prefix+'VIDEO.mp4.exe',prefix+'VIDEO.svg',prefix+'../private/VIDEO.mp4',prefix+'%2e%2e/private/VIDEO.mp4',prefix+'nested/../VIDEO.mp4',prefix+'nested/%2e%2e/VIDEO.mp4',prefix+'VIDEO%2fsecret.mp4','https://blobs-b2.civitai.com/file/blobs-managed-private/VIDEO.mp4','https://blobs-b2.civitai.com/file/another-bucket/VIDEO.mp4','https://user:password@blobs-b2.civitai.com/file/blobs-managed-public/VIDEO.mp4','https://blobs-b2.civitai.com:8443/file/blobs-managed-public/VIDEO.mp4','https://blobs-b2.civitai.com.attacker.invalid/file/blobs-managed-public/VIDEO.mp4'];
  for(const url of denied)assert.equal(allowedMedia(url),null,url);
  const f=await fixture(t,{respond:async url=>url.includes('image.civitai.com')?new Response(null,{status:301,headers:{location:actual}}):new Response(mp4,{headers:{'content-type':'video/mp4'}})});
  const route=f.service.storeVersion(normalizeVersion(raw)).images[0].videoUrl;
  assert.equal((await f.read(route)).mime,'video/mp4');assert.equal(f.calls[1].url,actual);assert.equal(f.calls.length,2);
  await f.read(route);assert.equal(f.calls.length,2,'A valid extension-bearing redirect is cached.');
  f.respond=async()=>new Response(null,{status:301,headers:{location:prefix+'VIDEO.html'}});
  const invalid=f.service.mediaURL('https://image.civitai.com/invalid-redirect.mp4',{type:'video'});await assert.rejects(f.read(invalid),/outside/);assert.ok(!f.calls.some(c=>c.url.endsWith('.html')));
});

test('disabled online previews blocks both cached poster and video, and tampered video cache is rejected',async t=>{
  const f=await fixture(t,{seedLegacy:true}),cover=f.service.decorate(f.current).remoteMedia;
  await f.read(cover.posterUrl);await f.read(cover.videoUrl);const count=f.calls.length;
  await f.service.handle({method:'POST',path:'/api/civitai/settings',body:{mediaEnabled:false}});
  const disabled=f.service.decorate(f.current);assert.equal(disabled.remoteMedia,null);assert.equal(disabled.remotePreview,null);
  await assert.rejects(f.read(cover.posterUrl),/disabled/);await assert.rejects(f.read(cover.videoUrl),/disabled/);assert.equal(f.calls.length,count);
  await f.service.handle({method:'POST',path:'/api/civitai/settings',body:{mediaEnabled:true}});
  await writeFile(join(f.dataDir,'civitai-media',cover.videoUrl.split('/').at(-1)),jpeg);await assert.rejects(f.read(cover.videoUrl),/supported video/);assert.equal(f.calls.length,count);
});
