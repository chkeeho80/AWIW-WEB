import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,open,readdir,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {createGalleryThumbnailRenderer} from '../backend/gallery-thumbnail.mjs';
import {THUMBNAIL_BUFFER_LIMIT,THUMBNAIL_INPUT_LIMIT,THUMBNAIL_PIXEL_LIMIT} from '../backend/gallery-preparation-issues.mjs';
import {createGalleryService} from '../backend/gallery.mjs';
import {DatabaseSync} from 'node:sqlite';

async function fixture(t,beforeCleanup=async()=>{}){const dir=await mkdtemp(join(tmpdir(),'awiw-large-thumbnail-'));t.after(async()=>{await beforeCleanup();await rm(dir,{recursive:true,force:true});});return dir;}

test('a valid square 8K PNG over both old limits produces WebP using bounded reads and leaves the original unchanged',async t=>{
  const dir=await fixture(t),filename=join(dir,'8k.png');
  // Compression level zero makes this a real 192 MiB encoded PNG, not a tiny
  // image padded with zeros. Its 67 million pixels also exceed the old cap.
  await sharp({create:{width:8192,height:8192,channels:3,background:'#285d72'}}).png({compressionLevel:0}).toFile(filename);
  const before=await stat(filename,{bigint:true});assert.ok(before.size>BigInt(THUMBNAIL_BUFFER_LIMIT));
  const original=await open(filename,'r');let largestRead=0,reads=0;
  const handle={read:async(buffer,...args)=>{largestRead=Math.max(largestRead,buffer.length);reads++;return original.read(buffer,...args);}};
  const render=createGalleryThumbnailRenderer({scratchDir:dir});
  try{
    const output=await render({handle,size:Number(before.size),width:8192,height:8192,assertCurrent:async()=>{const current=await original.stat({bigint:true});assert.equal(current.mtimeNs,before.mtimeNs);assert.equal(current.size,before.size);}});
    const metadata=await sharp(output).metadata();assert.equal(metadata.format,'webp');assert.equal(metadata.width,384);assert.equal(metadata.height,384);assert.ok(output.length<2*1024*1024);
  }finally{await original.close();}
  assert.ok(reads>64);assert.ok(largestRead<=1024*1024);assert.deepEqual(await readdir(dir),['8k.png']);
  const after=await stat(filename,{bigint:true});assert.equal(after.mtimeNs,before.mtimeNs);assert.equal(after.ctimeNs,before.ctimeNs);assert.equal(after.size,before.size);
});

test('large input safety limits are checked before reading and temporary files are cleaned after a decoder failure',async t=>{
  const dir=await fixture(t),render=createGalleryThumbnailRenderer({scratchDir:dir}),neverRead={read(){throw new Error('The input should not be read.');}};
  await assert.rejects(render({handle:neverRead,size:THUMBNAIL_INPUT_LIMIT+1}),error=>error.reasonCode==='thumbnail-input-limit'&&error.limitBytes===THUMBNAIL_INPUT_LIMIT);
  await assert.rejects(render({handle:neverRead,size:1,width:10001,height:10000}),error=>error.reasonCode==='thumbnail-pixel-limit');
  const bad=join(dir,'bad.png'),handle=await open(bad,'w+');await handle.truncate(THUMBNAIL_BUFFER_LIMIT+1);
  try{await assert.rejects(render({handle,size:THUMBNAIL_BUFFER_LIMIT+1}),/unsupported image format/);}finally{await handle.close();}
  assert.deepEqual(await readdir(dir),['bad.png']);
});

test('native decoding of large images is serialized while normal thumbnails can proceed',async t=>{
  const dir=await fixture(t);let largeActive=0,maxLargeActive=0,smallDuringLarge=false;
  let release,entered;const gate=new Promise(resolve=>{release=resolve;}),started=new Promise(resolve=>{entered=resolve;});let largeCalls=0;
  const fakeSharp=input=>({rotate(){return this;},resize(){return this;},webp(){return this;},async toBuffer(){
    if(input[0]===1){largeCalls++;largeActive++;maxLargeActive=Math.max(maxLargeActive,largeActive);entered();if(largeCalls===1)await gate;largeActive--;}
    else smallDuringLarge=largeActive>0;
    return Buffer.from('webp');
  }});
  const render=createGalleryThumbnailRenderer({scratchDir:dir,loadSharp:async()=>fakeSharp}),handle={async read(buffer){buffer.fill(1);return{bytesRead:buffer.length};}},small={async read(buffer){buffer.fill(0);return{bytesRead:buffer.length};}};
  const first=render({handle,size:1,width:8192,height:8192});await started;
  const second=render({handle,size:1,width:8192,height:8192});await render({handle:small,size:1,width:20,height:20});release();await Promise.all([first,second]);
  assert.equal(maxLargeActive,1);assert.equal(largeCalls,2);assert.equal(smallDuringLarge,true);
});

test('restart automatically resumes only formerly unsupported thumbnails, preserving metadata and completed cache',async t=>{
  let gallery;const dir=await fixture(t,()=>gallery?.close()),dataDir=join(dir,'data'),source=join(dir,'images');await mkdir(source);
  await writeFile(join(source,'image.png'),await sharp({create:{width:40,height:24,channels:3,background:'#456b38'}}).png().toBuffer());
  gallery=await createGalleryService({dataDir,preparationDelayMs:60000});
  await gallery.addSource(source,{watch:false});await gallery.waitForPreparation();const image=gallery.listImages().items[0];await gallery.close();
  let db=new DatabaseSync(join(dataDir,'gallery.sqlite3'));const prior=db.prepare('SELECT metadata,metadata_signature,thumbnail_signature FROM images WHERE id=?').get(image.id);
  const thumbs=join(dataDir,'gallery-thumbnails');for(const name of await readdir(thumbs))await rm(join(thumbs,name));
  db.prepare("UPDATE images SET thumbnail_signature='' WHERE id=?").run(image.id);
  db.prepare("UPDATE preparation SET thumbnail_state='skipped',thumbnail_error='This original exceeds the thumbnail input limit. Open the original image instead.',thumbnail_reason='thumbnail-input-limit',thumbnail_limit_bytes=? WHERE image_id=?").run(THUMBNAIL_BUFFER_LIMIT,image.id);db.close();
  gallery=await createGalleryService({dataDir,preparationDelayMs:60000});await gallery.waitForPreparation();
  assert.equal(gallery.listSources()[0].progress.thumbnails.completed,1);assert.equal(gallery.listImages().items[0].thumbnailStatus,'ready');
  assert.equal((await gallery.handle({method:'GET',path:'/api/gallery/preparation/issues'})).data.total,0);
  db=new DatabaseSync(join(dataDir,'gallery.sqlite3'),{readOnly:true});try{const after=db.prepare('SELECT metadata,metadata_signature,thumbnail_signature FROM images WHERE id=?').get(image.id);assert.equal(after.metadata,prior.metadata);assert.equal(after.metadata_signature,prior.metadata_signature);assert.equal(after.thumbnail_signature,prior.thumbnail_signature);}finally{db.close();}
  assert.ok(THUMBNAIL_PIXEL_LIMIT>=8192*8192);
});
