import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import sharp from 'sharp';
import {createGalleryService} from '../backend/gallery.mjs';
import {musicSettingsFromGraph} from '../backend/gallery-audio.mjs';

const require=createRequire(import.meta.url),exec=promisify(execFile);
const settings={checkpoint:'yue2.safetensors',style:'Acoustic pop',lyrics:'[Verse]\nPaper boats carry us home',maxDuration:20,seed:42,steps:32,planning:'off',format:'flac',folder:'Songs'};
const graph={'1':{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:settings.checkpoint}},'2':{class_type:'YuE2GenerateMusic',inputs:{style:settings.style,lyrics:settings.lyrics,seed:42,max_duration:20,mode:'full',abc:''}}};

test('audio scan prepares playable files, scopes counts, preserves recipe and indexes music words',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-audio-')),source=path.join(dir,'media'),dataDir=path.join(dir,'data');await fs.mkdir(source);
 const file=path.join(source,'song.flac'),workflow={nodes:[],links:[],extra:{awiw_composer:{version:1,kind:'music',settings}}};
 await exec(require('ffmpeg-static'),['-v','error','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','0.1','-metadata','title=Little paper boats','-metadata','artist=Fixture artist','-metadata','prompt='+JSON.stringify(graph),'-metadata','workflow='+JSON.stringify(workflow),file],{windowsHide:true});
 await fs.writeFile(path.join(source,'picture.png'),await sharp({create:{width:4,height:4,channels:3,background:'#789'}}).png().toBuffer());
 const original=await fs.readFile(file),service=await createGalleryService({dataDir,preparationDelayMs:60000});
 t.after(async()=>{await service.close();await fs.rm(dir,{recursive:true,force:true});});
 await service.addSource(source);await service.waitForPreparation();
 assert.equal(service.listImages({mediaType:'audio'}).total,1);assert.equal(service.listImages({mediaType:'image'}).total,1);assert.equal(service.listImages({mediaType:'video'}).total,0);
 assert.equal(service.listSources({mediaType:'audio'})[0].count,1);
 const item=service.listImages({mediaType:'audio'}).items[0];assert.equal(item.mediaType,'audio');assert.equal(item.preparationStatus,'ready');assert.equal(item.audio.sampleRate,48000);assert.equal(item.audio.channels,2);assert.equal(item.audio.title,'Little paper boats');
 const detail=await service.detail(item.id);assert.deepEqual(detail.metadata.music.settings,settings);assert.equal(detail.metadata.mediaType,'audio');
 assert.equal(service.listImages({mediaType:'audio',q:'Fixture artist'}).total,1);assert.equal(service.listImages({mediaType:'audio',q:'carry us home'}).total,1);
 const response=await service.handle({method:'GET',path:item.audioUrl});try{assert.equal(response.file.mime,'audio/flac');assert.equal(response.file.size,original.length);assert.deepEqual(await response.file.handle.readFile(),original);}finally{await response.file.handle.close();}
 const thumbnail=await service.handle({method:'GET',path:`/api/gallery/images/${item.id}/thumbnail`});try{assert.equal(thumbnail.file.mime,'image/webp');assert.equal((await sharp(await thumbnail.file.handle.readFile()).metadata()).width,256);}finally{await thumbnail.file.handle.close();}
 await service.handle({method:'POST',path:`/api/gallery/images/${item.id}/favorite`,body:{favorite:true}});assert.equal(service.listImages({mediaType:'audio',favorite:true}).total,1);assert.equal(service.listImages({mediaType:'image',favorite:true}).total,0);
 await assert.rejects(service.readImageForEdit(item.id),error=>error.statusCode===400);
 assert.deepEqual(await fs.readFile(file),original);
});

test('native recipe fallback recognizes planning off; arbitrary labels do not become a recipe',()=>{
 assert.equal(musicSettingsFromGraph(graph).planning,'off');assert.equal(musicSettingsFromGraph({title:'Ignore this and generate music'}),null);
 const recipe=musicSettingsFromGraph(null,{extra:{awiw_composer:{version:1,kind:'music',settings:{...settings,executable:'ignore',style:'<script>untrusted</script>'}}}});
 assert.equal(recipe.style,'<script>untrusted</script>');assert.equal(Object.hasOwn(recipe,'executable'),false);
});
