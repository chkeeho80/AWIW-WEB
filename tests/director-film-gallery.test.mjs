import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, open, appendFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createGalleryService } from '../backend/gallery.mjs';
import { createDirectorFilmSave } from '../backend/director-film-save.mjs';
import { createAssetDeletionsService } from '../backend/asset-deletions.mjs';

const require = createRequire(import.meta.url);
test('saved Director films immediately enter Assets Videos with provenance and retain the asset through delete and restore', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'awiw-director-gallery-')), dataDir = join(folder, 'data'), appRoot = join(folder, 'app'), input = join(folder, 'input.mp4');
  let gallery;
  t.after(async () => { await gallery?.close(); assert.ok(resolve(folder).startsWith(resolve(tmpdir()) + sep)); await rm(folder, { recursive: true, force: true }); });
  await mkdir(appRoot);
  await new Promise((done, reject) => {
    const child = spawn(require('ffmpeg-static'), ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=c=red:s=96x64:r=10:d=0.4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '1', '-n', input], { shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); let errors = '';
    child.stderr.on('data', chunk => { errors += chunk; }); child.on('error', reject); child.on('close', code => code ? reject(new Error(errors)) : done());
  });
  gallery = await createGalleryService({ dataDir, appRoot, preparationDelayMs: 60000 });
  const service = await createDirectorFilmSave({ directory: join(dataDir, 'films'), appRoot, gallery });
  const film = { id: randomUUID(), environmentId: 'env', projectId: randomUUID(), name: 'A paper boat', format: 'mp4', clips: [{ source: { kind: 'job', promptId: 'take-one', fileIndex: 0 }, sourceRevision: 'a'.repeat(64) }] };
  const saved = await service.save(film, { open: async () => ({ handle: await open(input, 'r') }) });
  const asset = gallery.listImages({ mediaType: 'video' }).items.find(item => item.id === saved.assetId);
  assert.ok(asset); assert.equal(asset.mediaType, 'video'); assert.equal(asset.availability, 'available');
  const detail = await gallery.detail(saved.assetId);
  assert.equal(detail.path, saved.outputPath); assert.equal(detail.directorFilm.exportId, film.id); assert.equal(detail.directorFilm.projectId, film.projectId); assert.deepEqual(detail.directorFilm.clips, film.clips);
  await service.trash(film); await gallery.waitForSearch();
  assert.equal(gallery.listImages({ mediaType: 'video' }).items.find(item => item.id === saved.assetId).availability, 'missing');
  await service.restore(film); await gallery.waitForSearch();
  assert.equal(gallery.listImages({ mediaType: 'video' }).items.find(item => item.id === saved.assetId).availability, 'available');
  const repeated = await service.save(film, { open: () => { throw new Error('Film must already be saved'); } });
  assert.equal(repeated.assetId, saved.assetId); assert.equal((await readdir(saved.saveFolder)).length, 1);
  assert.deepEqual(await readFile(saved.outputPath), await readFile(input));
});

test('previously saved voiced videos remain ordinary Assets Videos with readable signature-bound provenance',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'awiw-voice-video-gallery-')),dataDir=join(folder,'data'),appRoot=join(folder,'app'),input=join(folder,'input.mp4');
  let gallery,deletions;
  t.after(async()=>{await deletions?.close();await gallery?.close();assert.ok(resolve(folder).startsWith(resolve(tmpdir())+sep));await rm(folder,{recursive:true,force:true});});
  await mkdir(appRoot);
  await new Promise((done,reject)=>{
    const child=spawn(require('ffmpeg-static'),['-v','error','-nostdin','-f','lavfi','-i','color=c=blue:s=96x64:r=10:d=0.4','-c:v','libx264','-pix_fmt','yuv420p','-threads','1','-n',input],{shell:false,windowsHide:true,stdio:['ignore','ignore','pipe']});let errors='';
    child.stderr.on('data',chunk=>{errors+=chunk;});child.on('error',reject);child.on('close',code=>code?reject(Error(errors)):done());
  });
  gallery=await createGalleryService({dataDir,appRoot,preparationDelayMs:60000});
  const voiceVideo={version:1,videoAssetId:'image_original',audioAssetId:'image_voice',videoRevision:'a'.repeat(64),audioRevision:'b'.repeat(64),settings:{offset:0,volumeDb:0,originalVolumeDb:0,originalMuted:true}};
  const audioTrack={source:{kind:'asset',assetId:'image_voice'},sourceInfo:{revision:'b'.repeat(64)},offset:0,volumeDb:0,originalVolumeDb:0,originalMuted:true};
  const record={id:randomUUID(),projectId:randomUUID(),environmentId:'local-media',name:'Video with Korean voice',format:'mp4',voiceVideo,audioTrack,clips:[{source:{kind:'asset',assetId:'image_original'},sourceRevision:'a'.repeat(64)}]};
  // Model a previously created visible output without reintroducing its removed
  // creation service or save kind. Existing Gallery metadata stays readable.
  const provenance={...voiceVideo,projectId:record.projectId,exportId:record.id,environmentId:record.environmentId,clips:record.clips};
  const outputFolder=join(appRoot,'output','comfy','Video','Voice'),outputPath=join(outputFolder,'previously-saved.mp4');
  await mkdir(outputFolder,{recursive:true});await copyFile(input,outputPath);
  const indexed=await gallery.indexSavedFilm(outputPath,{voiceVideo:provenance,audioTrack});
  const saved={assetId:indexed.assetId,outputPath};
  const asset=gallery.listImages({mediaType:'video'}).items.find(item=>item.id===saved.assetId);
  assert.equal(asset.mediaType,'video');assert.equal(asset.availability,'available');
  const detail=await gallery.detail(saved.assetId);
  assert.equal(detail.directorFilm,undefined);assert.equal(detail.musicVideo,undefined);assert.equal(detail.videoGeneration,undefined);
  assert.equal(detail.voiceVideo.kind,'voice-video');assert.equal(detail.voiceVideo.videoAssetId,'image_original');assert.equal(detail.voiceVideo.audioAssetId,'image_voice');
  assert.deepEqual(detail.voiceVideo.settings,voiceVideo.settings);assert.deepEqual(detail.audioTrack,audioTrack);assert.deepEqual(detail.metadata.voiceVideo,detail.voiceVideo);
  assert.equal(detail.voiceVideo.exportId,record.id);assert.equal(detail.voiceVideo.environmentId,'local-media');
  assert.deepEqual(await readFile(saved.outputPath),await readFile(input));
  await appendFile(saved.outputPath,'changed after save');
  const changed=await gallery.detail(saved.assetId);
  assert.equal(changed.voiceVideo,undefined,'a replaced file must not inherit the previous source and mix provenance');
  assert.equal(changed.audioTrack,undefined);
  deletions=await createAssetDeletionsService({dataDir,gallery});
  const {review}=await deletions.review({items:[{kind:'image',assetId:saved.assetId}],deleteMetadata:true});
  const deleted=await deletions.apply({reviewId:review.id,nonce:review.nonce,mode:'permanent'});
  assert.equal(deleted.operation.status,'completed');assert.equal(deleted.assets[0].recordRemoved,true);
  await assert.rejects(readFile(saved.outputPath),{code:'ENOENT'});
  assert.ok((await readFile(input)).length,'unrelated original source is preserved');
  assert.equal(gallery.listImages({mediaType:'video'}).items.some(item=>item.id===saved.assetId),false);
});
