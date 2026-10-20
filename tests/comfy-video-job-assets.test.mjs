import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffmpeg from 'ffmpeg-static';
import { createComfyVideoJobAssets } from '../backend/comfy-video-job-assets.mjs';
import { createComfyVideoDelivery } from '../backend/comfy-video-delivery.mjs';
import { createGalleryService } from '../backend/gallery.mjs';
import { createComfyService } from '../backend/comfy.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { setTimeout as pause } from 'node:timers/promises';

const run = promisify(execFile), signature = info => [info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].map(String).join(':');
async function eventually(check){for(let index=0;index<200;index++){const value=await check();if(value)return value;await pause(5);}assert.fail('Assets registration did not finish.');}
async function fixture(t, options = {}) {
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'awiw-video-job-assets-')), output = path.join(folder, 'output'), subfolder = 'AWIW/Video/Test', filename = 'Video_00001_.mp4';
  const file = path.join(output, subfolder, filename); await fs.mkdir(path.dirname(file), { recursive: true });
  await run(ffmpeg, ['-v','error','-f','lavfi','-i','color=c=blue:s=64x64:r=4','-t','0.5','-c:v','libx264','-pix_fmt','yuv420p','-threads','1',file], { windowsHide: true, timeout: 10000 });
  let gallery = await createGalleryService({dataDir:path.join(folder,'gallery'),preparationDelayMs:60000});
  const job = { environmentId:'env',promptId:'job-1',origin:'composer-video',status:'complete',outputsFinalized:true,recipeId:'ltx23',createdAt:'2026-10-16T00:00:00Z',settings:{recipeId:'ltx23',mode:'text',prompt:'A blue lake',width:64,height:64,frames:2,fps:4,seed:42,output:{format:'mp4'}},files:[{filename,subfolder,type:'output',url:'/api/comfy/environments/env/output?promptId=job-1&index=0'}] };
  let indexes=0, location={root:output,browseable:true};const cleanups=[];
  const service = createComfyVideoJobAssets({getJob:async (env,id)=>env===job.environmentId&&id===job.promptId?structuredClone(job):null,getOutputLocation:async()=>location,indexVideo:async (...args)=>{indexes++;return gallery.indexSavedFilm(...args);},onRegistration:async(env,id,index,registration)=>{assert.equal(env,job.environmentId);assert.equal(id,job.promptId);job.assetRegistrations={...job.assetRegistrations,[index]:structuredClone(registration)};},...options});
  t.after(async()=>{for(const cleanup of cleanups)await cleanup();await service.close();await gallery.close();const resolved=path.resolve(folder);assert.ok(resolved.startsWith(path.resolve(tmpdir())+path.sep));await fs.rm(resolved,{recursive:true,force:true});});
  return {folder,output,file,subfolder,filename,get gallery(){return gallery;},job,service,cleanup:fn=>cleanups.push(fn),indexes:()=>indexes,location(value){location=value;},async restart(){await gallery.close();gallery=await createGalleryService({dataDir:path.join(folder,'gallery'),preparationDelayMs:60000});}};
}

test('an existing native output is linked once under concurrent requests, preserves bytes and generation provenance, and returns a stable asset',async t=>{
  const f=await fixture(t),before=await fs.readFile(f.file),body={fileIndex:0},route='/api/comfy/environments/env/video/jobs/job-1/asset';
  const calls=await Promise.all(Array.from({length:5},()=>f.service.handle({method:'POST',path:route,body})));
  assert.equal(f.indexes(),1);for(const result of calls)assert.deepEqual(result,calls[0]);
  const connected=calls[0].data;assert.equal(connected.path,f.file);assert.equal(connected.fileIndex,0);assert.equal(f.gallery.listImages({mediaType:'video'}).total,1);
  const source=f.gallery.listSources()[0];assert.equal(source.watchEnabled,false);assert.equal(source.lastScanAt,null);
  const detail=await f.gallery.detail(connected.assetId);assert.deepEqual(detail.videoGeneration.settings,f.job.settings);assert.equal(detail.videoGeneration.environmentId,'env');assert.equal(detail.directorFilm,undefined);
  assert.deepEqual(await fs.readFile(f.file),before);const repeat=await f.service.connect('env','job-1',body);assert.equal(repeat.assetId,connected.assetId);assert.equal(f.gallery.listSources().length,1);
  assert.equal((await fs.readdir(path.dirname(f.file))).length,1);
});

test('completion automatically registers its existing original once and retains the native generation result',async t=>{
  const f=await fixture(t),before=await fs.readFile(f.file);
  await Promise.all(Array.from({length:5},()=>f.service.ensure(structuredClone(f.job))));
  assert.equal(f.indexes(),1);assert.equal(f.job.status,'complete');assert.equal(f.job.error,undefined);
  assert.equal(f.job.assetRegistrations[0].status,'complete');assert.ok(f.job.assetRegistrations[0].assetId);
  assert.deepEqual(await fs.readFile(f.file),before);
  assert.deepEqual((await f.gallery.detail(f.job.assetRegistrations[0].assetId)).videoGeneration.settings,f.job.settings);
  await f.service.ensure(structuredClone(f.job));assert.equal(f.indexes(),1);
});

test('H3 fast reconstruction assets retain the exact generation decoder independently of later work and client edits',async t=>{
  const f=await fixture(t),before=await fs.readFile(f.file);
  f.job.recipeId='minimax-h3';
  f.job.settings={...f.job.settings,recipeId:'minimax-h3',samplingProfileId:'lightx2v-fl2va-v1.2-4step',decodingProfileId:'lightvae-lite-int8',
    models:{primary:'H3/minimax_h3_fl2va_pruned_int8_convrot.safetensors',vae:'H3/minimax_h3_video_vae_int8_convrot.safetensors',
      videoDecoder:'LightVAE/lightvae-lite-h3-decoder-int8-convrot.safetensors'}};
  const original=structuredClone(f.job.settings),mutableDraft=structuredClone(original);
  const connected=await f.service.connect('env','job-1',{fileIndex:0});
  mutableDraft.decodingProfileId='standard';delete mutableDraft.models.videoDecoder;
  const detail=await f.gallery.detail(connected.assetId);
  assert.deepEqual(detail.videoGeneration.settings,original);
  detail.videoGeneration.settings.decodingProfileId='standard';detail.videoGeneration.settings.models.videoDecoder='changed-in-client.safetensors';
  assert.deepEqual((await f.gallery.detail(connected.assetId)).videoGeneration.settings,original);
  assert.deepEqual(f.job.settings,original);
  await f.restart();
  assert.deepEqual((await f.gallery.detail(connected.assetId)).videoGeneration.settings,original);
  assert.deepEqual(await fs.readFile(f.file),before);
});

test('registration failure leaves the saved video complete, is not retried by polling, and can be retried explicitly',async t=>{
  let unavailable=true,attempts=0;
  const f=await fixture(t,{indexVideo:async()=>{attempts++;if(unavailable)throw Error('Library is unavailable');return {assetId:'retried-video'};}}),before=await fs.readFile(f.file);
  assert.deepEqual(await Promise.all(Array.from({length:3},()=>f.service.ensure(structuredClone(f.job)))),[null,null,null]);
  assert.deepEqual(f.job.assetRegistrations[0],{status:'failed',fileIndex:0,error:'Library is unavailable'});
  assert.equal(f.job.status,'complete');assert.equal(f.job.error,undefined);assert.equal(f.job.files.length,1);
  await f.service.ensure(structuredClone(f.job));assert.equal(attempts,1);
  unavailable=false;const receipt=await f.service.connect('env','job-1',{fileIndex:0});
  assert.equal(attempts,2);assert.equal(receipt.assetId,'retried-video');assert.equal(f.job.assetRegistrations[0].status,'complete');
  assert.deepEqual(await fs.readFile(f.file),before);
});

test('automatic registration skips incomplete and Director jobs and records inaccessible remote folders separately',async t=>{
  const f=await fixture(t);
  for(const job of [{...f.job,status:'running'},{...f.job,outputsFinalized:false},{...f.job,purpose:'director-shot'},{...f.job,directorProjectId:'director'}])await f.service.ensure(job);
  assert.equal(f.indexes(),0);assert.equal(f.job.assetRegistrations,undefined);
  f.location({browseable:false,root:''});await f.service.ensure(structuredClone(f.job));
  assert.equal(f.indexes(),0);assert.equal(f.job.status,'complete');assert.match(f.job.assetRegistrations[0].error,/cannot be verified on this PC/);
  assert.equal(f.job.error,undefined);await f.service.ensure(structuredClone(f.job));
});

test('the Music registration configuration uses the same owner/path checks with only audio outputs and music provenance',async t=>{
  const indexed=[];
  const f=await fixture(t,{kind:'music',indexVideo:async(filename,options)=>{indexed.push({filename,options});return {assetId:'music-asset'};}});
  f.job.origin='composer-music';f.job.recipeId='yue2';
  f.job.settings={checkpoint:'yue2.safetensors',style:'Gentle piano',lyrics:'[Instrumental]',seed:42,steps:50,maxDuration:30,planning:'full',format:'wav',folder:'AWIW/Music'};
  const audio=path.join(f.output,f.subfolder,'Music_00001_.wav');
  await run(ffmpeg,['-v','error','-f','lavfi','-i','sine=frequency=440:sample_rate=8000','-t','0.1',audio],{windowsHide:true,timeout:10000});
  f.job.files=[{filename:path.basename(audio),subfolder:f.subfolder,type:'output'}];const before=await fs.readFile(audio);
  const receipt=await f.service.handle({method:'POST',path:'/api/comfy/environments/env/music/jobs/job-1/asset',body:{fileIndex:0}});
  assert.equal(receipt.data.assetId,'music-asset');assert.equal(indexed.length,1);assert.equal(indexed[0].filename,audio);
  assert.equal(indexed[0].options.videoGeneration,undefined);assert.equal(indexed[0].options.musicGeneration.recipeId,'yue2');
  assert.deepEqual(indexed[0].options.musicGeneration.settings,f.job.settings);assert.deepEqual(await fs.readFile(audio),before);
  assert.equal(await f.service.handle({method:'POST',path:'/api/comfy/environments/env/video/jobs/job-1/asset',body:{fileIndex:0}}),null);
  await assert.rejects(f.service.connect('other','job-1',{fileIndex:0}),error=>error.statusCode===404);
  f.job.files[0].filename=f.filename;await assert.rejects(f.service.connect('env','job-1',{fileIndex:0}),error=>error.statusCode===404);
  assert.equal(indexed.length,1);
});

test('Radio completion links the saved audio once and retains its own immutable episode recipe across Gallery restart',async t=>{
  const f=await fixture(t,{kind:'radio',indexVideo:(...args)=>f.gallery.indexGeneratedMusic(...args)});
  f.job.origin='composer-radio';f.job.recipeId='qwen3-tts-custom-voice';f.job.name='새로운 아침';
  f.job.settings={model:'Qwen3-TTS-12Hz-1.7B-CustomVoice',language:'Korean',seed:13,format:'wav',folder:'AWIW/Radio',
    cast:[{id:'narrator',name:'해설',speaker:'sohee',instruct:'따뜻하게',role:'narrator'}],
    lines:[{id:'line1',castId:'narrator',text:'새로운 아침이 시작된다.',pause:.4,note:'창이 열린다.',instruct:'차분하게'}],
    background:{assetId:'background',volumeDb:-18,loop:true,revision:'a'.repeat(64),filename:'piano.flac'}};
  const audio=path.join(f.output,f.subfolder,'Radio_00001_.wav');
  await run(ffmpeg,['-v','error','-f','lavfi','-i','sine=frequency=440:sample_rate=8000','-t','0.1',audio],{windowsHide:true,timeout:10000});
  f.job.files=[{filename:path.basename(audio),subfolder:f.subfolder,type:'output'}];
  const original=structuredClone(f.job.settings),before=await fs.readFile(audio);
  await Promise.all(Array.from({length:5},()=>f.service.ensure(structuredClone(f.job))));
  const receipt=f.job.assetRegistrations[0];assert.equal(receipt.status,'complete');assert.equal(receipt.path,audio);
  const reopened=await f.service.handle({method:'POST',path:'/api/comfy/environments/env/radio/jobs/job-1/asset',body:{fileIndex:0}});
  assert.equal(reopened.data.assetId,receipt.assetId);assert.equal(f.gallery.listImages({mediaType:'audio'}).total,1);
  let detail=await f.gallery.detail(receipt.assetId);
  assert.equal(detail.musicGeneration,undefined);assert.equal(detail.metadata.music?.settings,undefined);
  assert.deepEqual(detail.radioGeneration.settings,original);assert.deepEqual(detail.metadata.radio.settings,original);
  assert.equal(detail.radioGeneration.environmentId,'env');assert.equal(detail.radioGeneration.promptId,'job-1');assert.equal(detail.radioGeneration.kind,'radio');
  assert.equal(detail.metadata.audio.title,'새로운 아침');
  detail.metadata.radio.settings.lines[0].text='Changed client copy';assert.deepEqual(f.job.settings,original);
  await f.restart();detail=await f.gallery.detail(receipt.assetId);
  assert.deepEqual(detail.metadata.radio.settings,original);assert.deepEqual(detail.radioGeneration.settings,original);
  assert.deepEqual(await fs.readFile(audio),before);
  await fs.appendFile(audio,'replaced');detail=await f.gallery.detail(receipt.assetId);
  assert.equal(detail.radioGeneration,undefined);assert.equal(detail.metadata.radio?.settings,undefined);
  await assert.rejects(f.service.connect('env','job-1',{fileIndex:0}),error=>error.statusCode===409);
});

test('the exact original settings survive service restart while replaced media cannot inherit the old recipe even without a scan',async t=>{
  const f=await fixture(t),connected=await f.service.connect('env','job-1',{fileIndex:0});
  await f.gallery.waitForPreparation();
  const before=(await f.gallery.detail(connected.assetId)).videoGeneration;assert.equal(before.settings.seed,42);
  await f.restart();assert.deepEqual((await f.gallery.detail(connected.assetId)).videoGeneration,before);
  await fs.appendFile(f.file,Buffer.from('changed-media'));
  assert.equal((await f.gallery.detail(connected.assetId)).videoGeneration,undefined);
  await assert.rejects(f.service.connect('env','job-1',{fileIndex:0}),error=>error.statusCode===409);
  await f.gallery.scanSource(f.gallery.listSources()[0].id);await f.gallery.waitForScans();
  assert.equal((await f.gallery.detail(connected.assetId)).videoGeneration,undefined);
});

test('a completed ordinary Ref2VA output retains its reference recipe for asset reuse without copying or changing the file',async t=>{
  const f=await fixture(t),before=await fs.readFile(f.file);
  f.job.recipeId='minimax-h3-ref2va';
  f.job.settings={...f.job.settings,recipeId:'minimax-h3-ref2va',mode:'reference',samplingProfileId:'lightx2v-ref2va-4step',steps:4,
    referenceSourceIds:['reference-first','reference-second'],refImageSize:'max',guideSourceId:'opening-guide',
    models:{primary:'minimax_h3_ref2va_pruned_int8_convrot.safetensors'},
    loras:[{name:'minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors',strengthModel:1,strengthClip:0,phase:'both'}]};
  const settings=structuredClone(f.job.settings),connected=await f.service.connect('env','job-1',{fileIndex:0});
  const generation=(await f.gallery.detail(connected.assetId)).videoGeneration;
  assert.equal(generation.recipeId,'minimax-h3-ref2va');assert.deepEqual(generation.settings,settings);
  assert.deepEqual(await fs.readFile(f.file),before);assert.equal((await fs.readdir(path.dirname(f.file))).length,1);
  generation.settings.referenceSourceIds.reverse();generation.settings.guideSourceId='changed-client-copy';
  assert.deepEqual((await f.gallery.detail(connected.assetId)).videoGeneration.settings,settings);
  assert.deepEqual(f.job.settings,settings);await f.restart();
  assert.deepEqual((await f.gallery.detail(connected.assetId)).videoGeneration.settings,settings);
});

test('the endpoint refuses client paths, wrong owners, unfinished jobs, linked paths and unverified output roots without indexing',async t=>{
  const f=await fixture(t),reject=(env='env',id='job-1',body={fileIndex:0},status=400)=>assert.rejects(f.service.connect(env,id,body),error=>error.statusCode===status);
  for(const body of [{fileIndex:0,path:f.file},{fileIndex:0,url:'file:///x'},{fileIndex:-1},{fileIndex:0.5},{}])await reject('env','job-1',body);
  await reject('other','job-1',{fileIndex:0},404);await reject('env','missing',{fileIndex:0},404);
  f.job.status='running';await reject('env','job-1',{fileIndex:0},409);f.job.status='complete';
  for(const [name,value] of [['relay',{version:1}],['purpose','director-reference'],['director',{projectId:'film'}],['directorVerification',{required:true}],['directorProjectId','film']]){
    f.job[name]=value;await reject('env','job-1',{fileIndex:0},404);delete f.job[name];
  }
  f.location({root:f.output,browseable:false});await reject('env','job-1',{fileIndex:0},409);f.location({root:f.output,browseable:true});
  const original=f.job.files[0];for(const file of [{...original,filename:'../private.mp4'},{...original,subfolder:'../../private'},{...original,type:'temp'}]){f.job.files[0]=file;await assert.rejects(f.service.connect('env','job-1',{fileIndex:0}),error=>[403,404,409].includes(error.statusCode));}f.job.files[0]=original;
  const actual=path.join(f.folder,'actual');await fs.mkdir(actual);await fs.copyFile(f.file,path.join(actual,'linked.mp4'));
  try{await fs.symlink(actual,path.join(f.output,'link'),process.platform==='win32'?'junction':'dir');f.job.files[0]={...original,filename:'linked.mp4',subfolder:'link'};await reject('env','job-1',{fileIndex:0},403);}
  catch(error){if(!['EPERM','EACCES','ENOSYS'].includes(error.code))throw error;t.diagnostic('This host cannot create the directory link fixture.');}
  assert.equal(f.indexes(),0);
});

test('converted output uses only its existing verified local delivery and does not copy or convert it again',async t=>{
  const f=await fixture(t),converted=path.join(f.output,f.subfolder,'Video_00001_.webm');await fs.copyFile(f.file,converted);
  const before=await fs.readFile(converted);f.job.files.push({filename:path.basename(converted),subfolder:f.subfolder,type:'output',role:'download',localPath:converted});
  f.job.delivery={status:'complete',localSaved:true};
  const linked=await f.service.connect('env','job-1',{fileIndex:1});assert.equal(linked.path,converted);assert.deepEqual(await fs.readFile(converted),before);
  f.job.delivery.localSaved=false;await assert.rejects(f.service.connect('env','job-1',{fileIndex:1}),error=>error.statusCode===409);
  f.job.delivery.localSaved=true;f.job.files[1].localPath=path.join(f.folder,'outside.webm');await assert.rejects(f.service.connect('env','job-1',{fileIndex:1}),error=>error.statusCode===409);
});

test('read-only delivery view never starts a missing format conversion',async t=>{
  const f=await fixture(t);let conversions=0;
  const delivery=await createComfyVideoDelivery({directory:path.join(f.folder,'delivery'),media:{export(){conversions++;throw Error('must not convert');},open(){throw Error('must not read');}},getJob:async()=>f.job,getOutputLocation:async()=>({root:f.output,browseable:true})});
  f.cleanup(()=>delivery.close());const job={...f.job,settings:{...f.job.settings,output:{format:'webm'}}};assert.deepEqual(delivery.view(job),job);assert.equal(conversions,0);
});

test('Comfy HTTP dispatch connects only the persisted environment-owned job and never submits generation or downloads media',async t=>{
  const f=await fixture(t),calls=[];let committedRegistration;
  f.job.recipeId='minimax-h3-ref2va';
  f.job.settings={...f.job.settings,recipeId:'minimax-h3-ref2va',mode:'reference',samplingProfileId:'lightx2v-ref2va-4step',
    referenceSourceIds:['saved-reference-a','saved-reference-b'],refImageSize:'match',guideSourceId:'saved-guide'};
  const originalSettings=structuredClone(f.job.settings);
  const server=createServer((req,res)=>{calls.push(req.url);res.setHeader('Content-Type','application/json');if(req.url==='/system_stats')return res.end(JSON.stringify({system:{os:process.platform,argv:[path.join(f.folder,'main.py'),'--output-directory',f.output]},devices:[]}));if(req.url==='/queue')return res.end(JSON.stringify({queue_running:[],queue_pending:[]}));res.statusCode=404;res.end('{}');});
  let service; f.cleanup(async()=>{await service?.close();server.closeAllConnections();await new Promise(done=>server.close(done));});
  await listenForFetch(server);const dataDir=path.join(f.folder,'app-data');await fs.mkdir(path.join(dataDir,'comfy'),{recursive:true});
  await fs.writeFile(path.join(dataDir,'comfy','state.json'),JSON.stringify({environments:[{id:'env',name:'Fixture',url:`http://127.0.0.1:${server.address().port}/`,clientId:'fixture-client'}],workflows:[],jobs:[f.job]}));
  service=await createComfyService({dataDir,indexVideoAsset:(...args)=>f.gallery.indexSavedFilm(...args),resourceMonitor:{snapshot:async()=>({}),close:async()=>{}},
    onActivity:event=>{const registration=event.data?.assetRegistrations?.[0];if(event.kind==='comfy-job'&&event.data.environmentId==='env'&&event.data.promptId==='job-1'&&registration?.status==='complete')committedRegistration=structuredClone(registration);}});
  const listed=await eventually(async()=>{const value=await service.handle({method:'GET',path:'/api/comfy/environments/env/video/jobs'});return value.data.items[0].assetRegistrations?.[0]?.status==='complete'?value:null;});
  assert.equal(listed.data.items[0].status,'complete');assert.equal(listed.data.items[0].assetRegistrations[0].status,'complete');
  assert.equal(f.gallery.listImages({mediaType:'video'}).total,1);
  // The jobs snapshot is live; the existing post-commit event marks its durable receipt.
  await eventually(()=>committedRegistration?.assetId===listed.data.items[0].assetRegistrations[0].assetId);
  const persisted=JSON.parse(await fs.readFile(path.join(dataDir,'comfy','state.json'),'utf8'));
  assert.equal(persisted.jobs[0].assetRegistrations[0].assetId,listed.data.items[0].assetRegistrations[0].assetId);
  const response=await service.handle({method:'POST',path:'/api/comfy/environments/env/video/jobs/job-1/asset',body:{fileIndex:0}});
  const generation=(await f.gallery.detail(response.data.assetId)).videoGeneration;
  assert.equal(response.data.environmentId,'env');assert.equal(generation.promptId,'job-1');assert.deepEqual(generation.settings,originalSettings);
  assert.ok(calls.includes('/system_stats'));assert.ok(calls.every(url=>!url.startsWith('/view')&&!url.startsWith('/prompt')));
  await assert.rejects(service.handle({method:'POST',path:'/api/comfy/environments/env/video/jobs/foreign/asset',body:{fileIndex:0}}),error=>error.statusCode===404);
});

test('Music HTTP completion and explicit retry use persisted ownership and preserve the exact authored settings',async t=>{
  const f=await fixture(t),calls=[],indexed=[];f.job.origin='composer-music';f.job.recipeId='ace-step-1.5';
  f.job.settings={recipeId:'ace-step-1.5',style:'Instrumental piano',lyrics:'',seed:42,steps:8,duration:30,format:'wav',folder:'AWIW/Music'};
  const audio=path.join(f.output,f.subfolder,'Music_00001_.wav');await run(ffmpeg,['-v','error','-f','lavfi','-i','sine=frequency=440:sample_rate=8000','-t','0.1',audio],{windowsHide:true,timeout:10000});
  f.job.files=[{filename:path.basename(audio),subfolder:f.subfolder,type:'output'}];const before=await fs.readFile(audio),original=structuredClone(f.job.settings);
  const server=createServer((req,res)=>{calls.push(req.url);res.setHeader('Content-Type','application/json');if(req.url==='/system_stats')return res.end(JSON.stringify({system:{os:process.platform,argv:[path.join(f.folder,'main.py'),'--output-directory',f.output]},devices:[]}));if(req.url==='/queue')return res.end(JSON.stringify({queue_running:[],queue_pending:[]}));res.statusCode=404;res.end('{}');});
  let service;f.cleanup(async()=>{await service?.close();server.closeAllConnections();await new Promise(done=>server.close(done));});await listenForFetch(server);
  const dataDir=path.join(f.folder,'music-data');await fs.mkdir(path.join(dataDir,'comfy'),{recursive:true});
  await fs.writeFile(path.join(dataDir,'comfy','state.json'),JSON.stringify({environments:[{id:'env',name:'Fixture',url:`http://127.0.0.1:${server.address().port}/`,clientId:'fixture-client'}],workflows:[],jobs:[f.job]}));
  service=await createComfyService({dataDir,indexMusicAsset:async(filename,options)=>{indexed.push({filename,options});return {assetId:'music-registered'};},resourceMonitor:{snapshot:async()=>({}),close:async()=>{}}});
  const listed=await eventually(async()=>{const value=await service.handle({method:'GET',path:'/api/comfy/environments/env/music/jobs'});return value.data.items[0].assetRegistrations?.[0]?.status==='complete'?value:null;});
  assert.equal(indexed.length,1);assert.equal(indexed[0].filename,audio);assert.deepEqual(indexed[0].options.musicGeneration.settings,original);assert.equal(indexed[0].options.videoGeneration,undefined);
  assert.equal(listed.data.items[0].status,'complete');assert.equal(listed.data.items[0].assetRegistrations[0].assetId,'music-registered');
  const again=await service.handle({method:'GET',path:'/api/comfy/environments/env/music/jobs/job-1'});assert.equal(indexed.length,1);assert.equal(again.data.assetRegistrations[0].status,'complete');
  const manual=await service.handle({method:'POST',path:'/api/comfy/environments/env/music/jobs/job-1/asset',body:{fileIndex:0}});assert.equal(manual.data.assetId,'music-registered');
  await assert.rejects(service.handle({method:'POST',path:'/api/comfy/environments/other/music/jobs/job-1/asset',body:{fileIndex:0}}),error=>error.statusCode===404);
  assert.ok(calls.every(url=>!url.startsWith('/view')&&!url.startsWith('/prompt')));assert.deepEqual(await fs.readFile(audio),before);
});

test('Radio HTTP jobs automatically register the owned saved result, persist the receipt and expose an explicit retry without generation',async t=>{
  const f=await fixture(t),calls=[];f.job.origin='composer-radio';f.job.recipeId='qwen3-tts-custom-voice';
  f.job.settings={model:'Qwen3-TTS-12Hz-1.7B-CustomVoice',language:'Korean',cast:[{id:'host',name:'진행자',speaker:'sohee',instruct:''}],lines:[{id:'line1',castId:'host',text:'좋은 아침입니다.',pause:.4}],seed:42,format:'wav',folder:'AWIW/Radio',background:null};
  const audio=path.join(f.output,f.subfolder,'Radio_00002_.wav');await run(ffmpeg,['-v','error','-f','lavfi','-i','sine=frequency=440:sample_rate=8000','-t','0.1',audio],{windowsHide:true,timeout:10000});
  f.job.files=[{filename:path.basename(audio),subfolder:f.subfolder,type:'output'}];const original=structuredClone(f.job.settings),before=await fs.readFile(audio);
  const server=createServer((req,res)=>{calls.push(req.url);res.setHeader('Content-Type','application/json');if(req.url==='/system_stats')return res.end(JSON.stringify({system:{os:process.platform,argv:[path.join(f.folder,'main.py'),'--output-directory',f.output]},devices:[]}));if(req.url==='/queue')return res.end(JSON.stringify({queue_running:[],queue_pending:[]}));res.statusCode=404;res.end('{}');});
  let service;f.cleanup(async()=>{await service?.close();server.closeAllConnections();await new Promise(done=>server.close(done));});await listenForFetch(server);
  const dataDir=path.join(f.folder,'radio-data');await fs.mkdir(path.join(dataDir,'comfy'),{recursive:true});
  await fs.writeFile(path.join(dataDir,'comfy','state.json'),JSON.stringify({environments:[{id:'env',name:'Fixture',url:`http://127.0.0.1:${server.address().port}/`,clientId:'fixture-client'}],workflows:[],jobs:[f.job]}));
  service=await createComfyService({dataDir,indexMusicAsset:(...args)=>f.gallery.indexGeneratedMusic(...args),resourceMonitor:{snapshot:async()=>({}),close:async()=>{}}});
  const listed=await eventually(async()=>{const value=await service.handle({method:'GET',path:'/api/comfy/environments/env/radio/jobs'});return value.data.items[0].assetRegistrations?.[0]?.status==='complete'?value:null;});
  const registration=listed.data.items[0].assetRegistrations[0];assert.equal(listed.data.items[0].status,'complete');assert.equal(registration.path,audio);
  const again=await service.handle({method:'GET',path:'/api/comfy/environments/env/radio/jobs/job-1'});assert.equal(again.data.assetRegistrations[0].assetId,registration.assetId);
  const manual=await service.handle({method:'POST',path:'/api/comfy/environments/env/radio/jobs/job-1/asset',body:{fileIndex:0}});assert.equal(manual.data.assetId,registration.assetId);
  const detail=await f.gallery.detail(registration.assetId);assert.deepEqual(detail.metadata.radio.settings,original);assert.equal(detail.radioGeneration.environmentId,'env');assert.equal(detail.musicGeneration,undefined);
  const persisted=JSON.parse(await fs.readFile(path.join(dataDir,'comfy','state.json'),'utf8'));assert.equal(persisted.jobs[0].assetRegistrations[0].assetId,registration.assetId);
  assert.equal(f.gallery.listImages({mediaType:'audio'}).total,1);
  await assert.rejects(service.handle({method:'POST',path:'/api/comfy/environments/other/radio/jobs/job-1/asset',body:{fileIndex:0}}),error=>error.statusCode===404);
  await assert.rejects(service.handle({method:'POST',path:'/api/comfy/environments/env/music/jobs/job-1/asset',body:{fileIndex:0}}),error=>error.statusCode===404);
  assert.ok(calls.every(url=>!url.startsWith('/view')&&!url.startsWith('/prompt')));assert.deepEqual(await fs.readFile(audio),before);
});

test('a long Gallery scan cannot hold the completed jobs response and its later receipt arrives on the next poll',async t=>{
  const f=await fixture(t);let releaseScan,indexStarted=false;const scan=new Promise(resolve=>{releaseScan=resolve;});
  const server=createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.url==='/system_stats')return res.end(JSON.stringify({system:{os:process.platform,argv:[path.join(f.folder,'main.py'),'--output-directory',f.output]},devices:[]}));if(req.url==='/queue')return res.end(JSON.stringify({queue_running:[],queue_pending:[]}));res.statusCode=404;res.end('{}');});
  let service;f.cleanup(async()=>{releaseScan();await service?.close();server.closeAllConnections();await new Promise(done=>server.close(done));});await listenForFetch(server);
  const dataDir=path.join(f.folder,'scan-data');await fs.mkdir(path.join(dataDir,'comfy'),{recursive:true});
  await fs.writeFile(path.join(dataDir,'comfy','state.json'),JSON.stringify({environments:[{id:'env',name:'Fixture',url:`http://127.0.0.1:${server.address().port}/`,clientId:'fixture-client'}],workflows:[],jobs:[f.job]}));
  service=await createComfyService({dataDir,indexVideoAsset:async()=>{indexStarted=true;await scan;return {assetId:'after-scan'};},resourceMonitor:{snapshot:async()=>({}),close:async()=>{}}});
  let returned=false;const request=service.handle({method:'GET',path:'/api/comfy/environments/env/video/jobs'}).then(value=>{returned=true;return value;});
  await eventually(()=>indexStarted);assert.equal(returned,true,'Job polling must not await the Gallery scan');
  const first=await request;assert.equal(first.data.items[0].status,'complete');assert.equal(first.data.items[0].error,undefined);assert.equal(first.data.items[0].assetRegistrations,undefined);
  releaseScan();
  const later=await eventually(async()=>{const value=await service.handle({method:'GET',path:'/api/comfy/environments/env/video/jobs'});return value.data.items[0].assetRegistrations?.[0]?.status==='complete'?value:null;});
  assert.equal(later.data.items[0].assetRegistrations[0].assetId,'after-scan');assert.equal(later.data.items[0].status,'complete');
});
