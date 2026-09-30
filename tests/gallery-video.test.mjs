import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createRequire} from 'node:module';
import sharp from 'sharp';
import {createGalleryVideoProcessor,videoGenerationTags} from '../backend/gallery-video.mjs';

const require=createRequire(import.meta.url),exec=promisify(execFile);
const graph={'1':{class_type:'UNETLoader',inputs:{unet_name:'video-model.safetensors'}},'2':{class_type:'LoraLoader',inputs:{lora_name:'motion.safetensors',strength_model:1,strength_clip:1}}};
const workflow={nodes:[{id:1,type:'UNETLoader'}],links:[]};
const probe=(tags={})=>({streams:[{codec_type:'video',codec_name:'h264',width:7680,height:4320,avg_frame_rate:'30000/1001'},{codec_type:'audio',codec_name:'aac'}],format:{duration:'15.25',format_name:'mov,mp4,m4a,3gp,3g2,mj2',tags}});
const webp=await sharp({create:{width:8,height:4,channels:3,background:'#486754'}}).webp().toBuffer();

async function fixture(t,options={}){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-video-')),scratchDir=path.join(directory,'scratch'),file=path.join(directory,'original.mp4');
  await fs.mkdir(scratchDir);await fs.writeFile(file,Buffer.from('original video bytes'));
  const handle=await fs.open(file,'r'),size=(await handle.stat()).size;
  const processor=createGalleryVideoProcessor({scratchDir,ffmpegPath:'ffmpeg-test',ffprobePath:'ffprobe-test',...options});
  t.after(async()=>{await processor.close();await handle.close();await fs.rm(directory,{recursive:true,force:true});});
  return{processor,handle,size,scratchDir,file,directory};
}
function fakeSpawn(perform){
  return(tool,args,options)=>{
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();
    child.kill=()=>{queueMicrotask(()=>child.emit('close',null));return true;};
    queueMicrotask(async()=>{try{await perform({tool,args,options,child});}catch(error){child.emit('error',error);}});
    return child;
  };
}
const success=value=>fakeSpawn(({child})=>{child.stdout.end(Buffer.isBuffer(value)?value:JSON.stringify(value));child.emit('close',0);});

test('Comfy direct video tags and VHS comment retain prompt/workflow but arbitrary titles do not imply generation metadata',()=>{
  const direct=videoGenerationTags(probe({PROMPT:JSON.stringify(graph),WORKFLOW:JSON.stringify(workflow),title:'holiday',encoder:'FFmpeg'}));
  assert.deepEqual(JSON.parse(direct.prompt),graph);assert.deepEqual(JSON.parse(direct.workflow),workflow);assert.equal(direct.title,undefined);
  const wrapped=videoGenerationTags(probe({comment:JSON.stringify({prompt:graph,workflow})}));
  assert.deepEqual(JSON.parse(wrapped.prompt),graph);assert.deepEqual(JSON.parse(wrapped.workflow),workflow);
  assert.deepEqual(Object.keys(videoGenerationTags(probe({comment:'A normal home video',title:'My prompt'}))),[]);
});

test('video probing keeps 8K geometry, duration/audio and generation model references in the shared metadata shape',async t=>{
  const {processor,handle,size,scratchDir}=await fixture(t,{spawnProcess:success(probe({comment:JSON.stringify({prompt:graph,workflow})}))});
  const metadata=await processor.read(handle,size,{filename:'clip.mp4'});
  assert.equal(metadata.status,'available');assert.equal(metadata.format,'MP4');assert.equal(metadata.mediaType,'video');assert.equal(metadata.width,7680);assert.equal(metadata.height,4320);
  assert.equal(metadata.video.duration,15.25);assert.equal(metadata.video.hasAudio,true);assert.equal(metadata.video.codec,'h264');assert.equal(metadata.references[0].name,'video-model.safetensors');assert.ok(metadata.workflow);assert.ok(metadata.promptGraph);
  assert.deepEqual(await fs.readdir(scratchDir),[]);
});

test('ordinary video without embedded generation information completes normally',async t=>{
  const {processor,handle,size}=await fixture(t,{spawnProcess:success(probe({encoder:'Lavf',comment:'Holiday memories'}))});
  const metadata=await processor.read(handle,size,{filename:'clip.webm'});
  assert.equal(metadata.status,'not_found');assert.equal(metadata.format,'WEBM');assert.equal(metadata.metadataFormat,'unknown');assert.deepEqual(metadata.references,[]);
});

test('poster reads only the verified handle, chunks disk staging, limits decoder protocols and leaves original untouched',async t=>{
  let maximumRead=0,readCount=0,inputBytes;
  const {processor,handle,scratchDir,file}=await fixture(t,{spawnProcess:fakeSpawn(async({tool,args,options,child})=>{
    assert.equal(tool,'ffmpeg-test');assert.equal(options.shell,false);assert.equal(options.windowsHide,true);
    assert.equal(args[args.indexOf('-protocol_whitelist')+1],'file,pipe');assert.match(args[args.indexOf('-format_whitelist')+1],/^mov,/);
    const input=args[args.indexOf('-i')+1];assert.ok(input.startsWith(scratchDir));assert.notEqual(input,file);inputBytes=await fs.readFile(input);
    child.stdout.end(webp);child.emit('close',0);
  })});
  await fs.writeFile(file,Buffer.alloc(2*1024*1024+32,7));
  const size=(await handle.stat()).size,verified={stat:()=>handle.stat(),read:(buffer,offset,length,position)=>{readCount++;maximumRead=Math.max(maximumRead,length);return handle.read(buffer,offset,length,position);}};
  const original=await fs.readFile(file),output=await processor.thumbnail({handle:verified,size,width:7680,height:4320,filename:'irrelevant../../other.mp4'});
  assert.deepEqual(output,webp);assert.deepEqual(inputBytes,original);assert.deepEqual(await fs.readFile(file),original);assert.equal(readCount,3);assert.equal(maximumRead,1024*1024);assert.deepEqual(await fs.readdir(scratchDir),[]);
});

test('source changes reject the result and remove its temporary copy',async t=>{
  let checks=0;
  const {processor,handle,size,scratchDir}=await fixture(t,{spawnProcess:success(probe())});
  await assert.rejects(processor.read(handle,size,{assertCurrent:async()=>{if(++checks===3)throw Object.assign(new Error('The video changed.'),{statusCode:409});}}),{statusCode:409});
  assert.deepEqual(await fs.readdir(scratchDir),[]);
});

test('missing decoder is actionable and distinct from corrupt media',async t=>{
  const {processor,handle,size,scratchDir}=await fixture(t,{spawnProcess:fakeSpawn(({child})=>child.emit('error',Object.assign(new Error('missing'),{code:'ENOENT'})))});
  await assert.rejects(processor.read(handle,size),{reasonCode:'video-tool-unavailable'});assert.deepEqual(await fs.readdir(scratchDir),[]);
});

test('decoder timeout and oversized output are bounded and cleaned up',async t=>{
  const first=await fixture(t,{processTimeoutMs:15,spawnProcess:fakeSpawn(()=>{})});
  await assert.rejects(first.processor.read(first.handle,first.size),{reasonCode:'video-process-timeout'});assert.deepEqual(await fs.readdir(first.scratchDir),[]);
  const second=await fixture(t,{spawnProcess:fakeSpawn(({child})=>child.stdout.write(Buffer.alloc(2*1024*1024+1)))});
  await assert.rejects(second.processor.thumbnail({handle:second.handle,size:second.size}),{reasonCode:'video-output-limit'});assert.deepEqual(await fs.readdir(second.scratchDir),[]);
});

test('close cancels the active decoder and pending queue without starting another process',async t=>{
  let started=0,signal;const ready=new Promise(resolve=>{signal=resolve;});
  const {processor,handle,size,scratchDir}=await fixture(t,{spawnProcess:fakeSpawn(()=>{started++;signal();})});
  const first=processor.read(handle,size),second=processor.thumbnail({handle,size});
  const results=Promise.allSettled([first,second]);await ready;await processor.close();
  assert.equal(started,1);assert.ok((await results).every(result=>result.status==='rejected'&&result.reason.reasonCode==='video-stopped'));assert.deepEqual(await fs.readdir(scratchDir),[]);
});

test('resource limits have explicit omission codes and 8K frame sizes remain supported',async t=>{
  const {processor,handle,size}=await fixture(t,{inputLimit:4,spawnProcess:success(webp)});
  await assert.rejects(processor.read(handle,size),{reasonCode:'video-input-limit'});
  await assert.rejects(processor.thumbnail({handle,size:1,width:20000,height:20000}),{reasonCode:'video-pixel-limit'});
  assert.throws(()=>videoGenerationTags(probe({workflow:'x'.repeat(1024*1024+1)})),{reasonCode:'video-metadata-limit'});
});

test('bundled FFmpeg produces real MP4 and WebM previews and preserves Comfy workflow metadata',async t=>{
  const ffmpegPath=require('ffmpeg-static'),ffprobePath=require('@ffprobe-installer/ffprobe').path;
  const {processor,scratchDir,directory}=await fixture(t,{ffmpegPath,ffprobePath});
  for(const format of ['mp4','webm']){
    const file=path.join(directory,'real.'+format),metadata=JSON.stringify({prompt:graph,workflow});
    const codec=format==='mp4'?['-c:v','libx264','-pix_fmt','yuv420p']:['-c:v','libvpx-vp9','-deadline','realtime'];
    await exec(ffmpegPath,['-v','error','-f','lavfi','-i','color=c=green:s=64x48:d=0.2:r=5',...codec,'-threads','1','-metadata','comment='+metadata,'-y',file],{windowsHide:true,timeout:15000});
    const handle=await fs.open(file,'r');
    try{
      const size=(await handle.stat()).size,result=await processor.read(handle,size,{filename:path.basename(file)}),poster=await processor.thumbnail({handle,size,width:result.width,height:result.height});
      assert.equal(result.status,'available');assert.ok(result.workflow);assert.ok(result.promptGraph);assert.equal(result.width,64);assert.equal(result.height,48);assert.ok(result.video.duration>0);
      const decoded=await sharp(poster).metadata();assert.equal(decoded.format,'webp');assert.equal(decoded.width,64);assert.equal(decoded.height,48);
    }finally{await handle.close();}
  }
  assert.deepEqual(await fs.readdir(scratchDir),[]);
});
