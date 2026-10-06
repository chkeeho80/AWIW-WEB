import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm,readdir,stat,rename} from 'node:fs/promises';
import {join,resolve,relative,sep,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import ffmpeg from 'ffmpeg-static';
import sharp from 'sharp';
import {createGalleryService} from '../backend/gallery.mjs';
import {createApp} from '../server.mjs';

const run=promisify(execFile);
async function video(file,tags=[]){await run(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=128x96:rate=12','-t','1','-c:v','libx264','-pix_fmt','yuv420p','-threads','1',...tags.flatMap(([key,value])=>['-metadata',key+'='+value]),'-movflags','+use_metadata_tags',file],{windowsHide:true,timeout:20000});}
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'awiw-video-library-')),source=join(dir,'media'),dataDir=join(dir,'data');await mkdir(join(source,'videos only'),{recursive:true});
 await video(join(source,'videos only','clip.mp4'));await writeFile(join(source,'still.png'),await sharp({create:{width:20,height:30,channels:3,background:'#123456'}}).png().toBuffer());
 let service=await createGalleryService({dataDir,preparationDelayMs:60000,watchDebounceMs:40});const sourceDto=await service.addSource(source,{watch:false});await service.waitForScans();
 t.after(async()=>{await service.close();const rel=relative(resolve(tmpdir()),resolve(dir));assert.ok(rel&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep));await rm(dir,{recursive:true,force:true});});
 return{dir,source,dataDir,sourceDto,get service(){return service;},async restart(){await service.close();service=await createGalleryService({dataDir,preparationDelayMs:60000,watchDebounceMs:40});await service.waitForScans();}};
}
async function poster(service,id){const response=await service.handle({method:'GET',path:`/api/gallery/images/${id}/thumbnail`});try{return await response.file.handle.readFile();}finally{await response.file.handle.close();}}

test('video-only folders are indexed with mixed images, media filters and cached WebP posters',async t=>{
 const f=await fixture(t),all=f.service.listImages();assert.equal(all.total,2);assert.ok(all.folders.some(folder=>folder.folder==='videos only'&&folder.count===1));
 const clip=f.service.listImages({mediaType:'video'}).items[0];assert.equal(clip.format,'mp4');assert.equal(clip.mediaType,'video');assert.equal(clip.videoUrl,`/api/gallery/images/${clip.id}/file`);
 assert.equal(f.service.listImages({mediaType:'image'}).total,1);assert.equal(f.service.listImages({mediaType:'video',format:'webm'}).total,0);assert.equal(f.service.listImages({mediaType:'audio'}).total,0);assert.throws(()=>f.service.listImages({mediaType:'unsupported'}));
 const original=await readFile(join(f.source,'videos only','clip.mp4'));await f.service.waitForPreparation();const detail=await f.service.detail(clip.id);
 assert.equal(detail.metadata.status,'not_found');assert.equal(detail.width,128);assert.equal(detail.height,96);assert.ok(detail.duration>=0.9&&detail.duration<=1.1);assert.equal(detail.frameRate,12);assert.equal(detail.hasAudio,false);assert.equal(detail.preparationStatus,'ready');assert.equal(detail.hasWorkflow,false);
 const bytes=await poster(f.service,clip.id);assert.equal((await sharp(bytes).metadata()).format,'webp');assert.deepEqual(await readFile(join(f.source,'videos only','clip.mp4')),original);
 const cache=join(f.dataDir,'gallery-thumbnails'),before=await Promise.all((await readdir(cache)).filter(file=>file.endsWith('.webp')).map(async file=>[file,(await stat(join(cache,file))).mtimeMs]));
 await f.restart();assert.deepEqual(await poster(f.service,clip.id),bytes);for(const[file,mtime]of before)assert.equal((await stat(join(cache,file))).mtimeMs,mtime);
 assert.equal((await f.service.detail(clip.id)).duration,detail.duration);
});

test('separate media views share records while folder, source, favorite and collection counts stay scoped',async t=>{
 const f=await fixture(t),all=f.service.listImages(),image=all.items.find(item=>item.mediaType==='image'),clip=all.items.find(item=>item.mediaType==='video');
 assert.equal(clip.frameRate,null);assert.equal(clip.hasAudio,null);
 assert.equal(f.service.activityTarget('image',image.id).mediaType,'image');assert.equal(f.service.activityTarget('image',clip.id).mediaType,'video');
 await f.service.handle({method:'POST',path:`/api/gallery/images/${clip.id}/favorite`,body:{favorite:true}});
 const created=await f.service.handle({method:'POST',path:'/api/gallery/collections',body:{name:'Shared collection'}}),collectionId=created.data.id;
 for(const item of [image,clip])await f.service.handle({method:'POST',path:`/api/gallery/images/${item.id}/collections`,body:{ids:[collectionId]}});
 for(const mediaType of ['video','image','video','all']){
  const page=f.service.listImages({mediaType}),sources=await f.service.handle({method:'GET',path:'/api/gallery/sources',query:{mediaType}}),collections=await f.service.handle({method:'GET',path:'/api/gallery/collections',query:{mediaType}});
  assert.equal(page.total,mediaType==='all'?2:1);assert.equal(sources.data.items[0].count,page.total);assert.equal(collections.data.items[0].count,page.total);
  assert.equal(page.favorites,mediaType==='image'?0:1);assert.equal(page.folders.reduce((sum,folder)=>sum+folder.count,0),page.total);
  if(mediaType==='video')assert.deepEqual(page.folders.map(folder=>folder.folder),['videos only']);
  if(mediaType==='image')assert.deepEqual(page.folders.map(folder=>folder.folder),['']);
 }
 assert.equal(f.service.listImages({mediaType:'video',collectionId}).items[0].id,clip.id);
 assert.equal(f.service.listImages({mediaType:'image',collectionId}).items[0].id,image.id);
 for(const path of ['/api/gallery/sources','/api/gallery/collections']){
  const audio=await f.service.handle({method:'GET',path,query:{mediaType:'audio'}});assert.equal(audio.data.items[0].count,0);
  await assert.rejects(f.service.handle({method:'GET',path,query:{mediaType:'unsupported'}}),error=>error.statusCode===400);
 }
 // Reading a view never triggers preparation or registers another source.
 assert.equal(f.service.listSources().length,1);assert.equal(f.service.listImages({mediaType:'video'}).items[0].frameRate,null);
});

test('ComfyUI video tags supply workflow, generation graph and model references without image parsing',async t=>{
 const f=await fixture(t),workflow={nodes:[{id:1,type:'CheckpointLoaderSimple',widgets_values:['video_model.safetensors']}]},prompt={'1':{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:'video_model.safetensors'}}};
 await video(join(f.source,'tagged.mp4'),[['workflow',JSON.stringify(workflow)],['prompt',JSON.stringify(prompt)]]);await f.service.scanSource(f.sourceDto.id);await f.service.waitForScans();
 const clip=f.service.listImages({q:'tagged.mp4'}).items[0],detail=await f.service.detail(clip.id);assert.deepEqual(detail.metadata.workflow,workflow);assert.deepEqual(detail.metadata.promptGraph,prompt);assert.equal(detail.hasWorkflow,true);assert.equal(detail.metadata.status,'available');assert.ok(detail.generationReferences.some(ref=>ref.name==='video_model.safetensors'));assert.equal(detail.mediaType,'video');
});

test('folder watching reconciles video additions, deletions and new nested folders',async t=>{
 const f=await fixture(t);await f.service.handle({method:'POST',path:`/api/gallery/sources/${f.sourceDto.id}/watch`,body:{enabled:true}});
 const bytes=await readFile(join(f.source,'videos only','clip.mp4'));await mkdir(join(f.source,'new videos'));await writeFile(join(f.source,'new videos','new.mp4'),bytes);
 async function until(predicate){const end=Date.now()+8000;while(!predicate()&&Date.now()<end)await delay(30);assert.ok(predicate());}
 await until(()=>f.service.listImages({folder:'new videos'}).total===1);const id=f.service.listImages({q:'new.mp4'}).items[0].id;
 await rename(join(f.source,'new videos','new.mp4'),join(f.source,'new videos','hidden.txt'));await until(()=>f.service.listImages({q:'new.mp4'}).items[0]?.availability==='missing');assert.equal(f.service.listImages({q:'new.mp4'}).items[0].id,id);
});

test('local video files support browser byte ranges and preserve registered-root validation',async t=>{
 const f=await fixture(t);await f.service.close();const app=await createApp({dataDir:f.dataDir});let closed=false;t.after(()=>closed?undefined:app.close());await app.gallery.waitForScans();
 await listenForFetch(app.server);const base='http://127.0.0.1:'+app.server.address().port,item=app.gallery.listImages({mediaType:'video'}).items[0],bytes=await readFile(join(f.source,'videos only','clip.mp4'));
 const url=base+item.videoUrl,response=await fetch(url,{headers:{Range:'bytes=0-63'}});assert.equal(response.status,206);assert.equal(response.headers.get('content-type'),'video/mp4');assert.equal(response.headers.get('accept-ranges'),'bytes');assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes.subarray(0,64));
 const original=await fetch(url);assert.equal(original.status,200);assert.equal(Number(original.headers.get('content-length')),bytes.length);assert.deepEqual(Buffer.from(await original.arrayBuffer()),bytes,'A full download must preserve every original byte, including embedded metadata');
 await assert.rejects(app.studio.handle({method:'POST',path:'/api/civitai/studio/drafts',body:{imageIds:[item.id]}}),error=>error.statusCode===400&&/Video publishing/.test(error.message));
 const head=await fetch(url,{method:'HEAD'});assert.equal(head.status,200);assert.equal(Number(head.headers.get('content-length')),bytes.length);
 const impossible=await fetch(url,{headers:{Range:`bytes=${bytes.length}-`}});assert.equal(impossible.status,416);await impossible.arrayBuffer();
 await app.gallery.waitForPreparation();await rename(join(f.source,'videos only','clip.mp4'),join(f.source,'videos only','hidden.txt'));const missing=await fetch(url);assert.notEqual(missing.status,200);await missing.arrayBuffer();
 await app.close();closed=true;
});
