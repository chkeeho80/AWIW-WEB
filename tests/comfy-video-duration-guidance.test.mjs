import test from 'node:test';
import assert from 'node:assert/strict';
import { videoDurationGuidance, videoResourceSnapshot } from '../backend/comfy-video-duration-guidance.mjs';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { videoFixtureSchemas, videoFixtureSettings } from './helpers/comfy-video-fixture.mjs';

const GiB=1024**3,now=Date.parse('2026-10-17T09:00:00Z');
const binding=(environmentId='selected',identity='installation-one')=>({registryId:'comfy:'+environmentId,adapterId:'comfy',environmentId,identity,profileRevision:2,ownership:'external'});
function connection(extra={}){return {id:'selected',url:'http://remote-engine.invalid:8188/',connection:'connected',checkedAt:new Date(now).toISOString(),executionBinding:binding(),
  system:{system:{ram_total:48*GiB,ram_free:32*GiB},devices:[{name:'Selected RTX 3060',type:'cuda',index:1,vram_total:12*GiB,vram_free:8*GiB},{name:'Unused RTX 5090',type:'cuda',index:0,vram_total:32*GiB,vram_free:30*GiB}]},...extra};}
const settings=()=>({recipeId:'wan22-i2v',mode:'image',prompt:'Private authoring',sourceId:'source-private',lastSourceId:'ending-private',seed:123,width:640,height:384,frames:81,fps:16,steps:4,cfg:1,memoryMode:'conservative',generateAudio:false,
  models:{primary:'high.safetensors',secondary:'low.safetensors',textEncoder:'umt5.safetensors',vae:'vae.safetensors'},loras:[{name:'motion.safetensors',strengthModel:0.5,strengthClip:0,phase:'both'}]});
const completed=(extra={})=>({environmentId:'selected',promptId:'completed-1',origin:'composer-video',status:'complete',outputsFinalized:true,finishedAt:new Date(now-1000).toISOString(),settings:settings(),files:[{filename:'video.mp4',type:'output'}],...extra});
const capture=(value=connection())=>videoResourceSnapshot({environmentId:'selected',connection:value,now});
const guidance=(jobs,current=connection())=>videoDurationGuidance({environmentId:'selected',connection:current,jobs,now});

test('the execution device is the first Comfy device, never the largest GPU or this web server host',()=>{
  const snapshot=capture();assert.equal(snapshot.hardware.gpuName,'Selected RTX 3060');assert.equal(snapshot.hardware.deviceIndex,1);assert.equal(snapshot.hardware.vramBytes,12*GiB);assert.equal(snapshot.hardware.ramBytes,48*GiB);
  assert.equal(snapshot.environmentId,'selected');assert.deepEqual(snapshot.executionBinding,binding());assert.match(snapshot.hardware.fingerprint,/^[a-f0-9]{64}$/);
  const changed=connection();changed.system.devices[0].vram_free=2*GiB;changed.system.system.ram_free=4*GiB;changed.checkedAt=new Date(now-1000).toISOString();
  assert.equal(capture(changed).hardware.fingerprint,snapshot.hardware.fingerprint,'free memory and time do not redefine the machine');
  changed.system.devices[0].vram_total=16*GiB;assert.notEqual(capture(changed).hardware.fingerprint,snapshot.hardware.fingerprint);
});

test('missing, stale, conflicting and CPU data remain unknown instead of borrowing another machine or device',()=>{
  const missing=connection({system:{system:{},devices:[]}});assert.equal(capture(missing).hardware.vramBytes,null);assert.equal(capture(missing).hardware.ramBytes,null);assert.equal(capture(missing).hardware.fingerprint,null);
  assert.equal(capture(connection({id:'other'})).hardware.gpuName,null);
  assert.equal(videoResourceSnapshot({environmentId:'selected',connection:connection(),executionBinding:binding('other'),now}).hardware.fingerprint,null);
  assert.equal(capture(connection({checkedAt:new Date(now-61000).toISOString()})).hardware.fingerprint,null);
  assert.equal(capture(connection({checkedAt:new Date(now+61000).toISOString()})).hardware.fingerprint,null);
  const cpu=connection();cpu.system.devices[0]={name:'CPU',type:'cpu',index:0,vram_total:128*GiB};assert.equal(capture(cpu).hardware.vramBytes,null);assert.equal(capture(cpu).hardware.gpuName,'CPU');
  const invalid=connection();invalid.system.devices[0].vram_free=99*GiB;invalid.system.system.ram_free=-1;assert.equal(capture(invalid).hardware.vramFreeBytes,null);assert.equal(capture(invalid).hardware.ramFreeBytes,null);
});

test('a later catalog matches a real generation hardware receipt but legacy completion is only historical evidence',()=>{
  const sourceConnection=connection({checkedAt:new Date(now-5000).toISOString()}),resourceSnapshot=capture(sourceConnection);
  const rows=guidance([completed({resourceSnapshot}),completed({promptId:'legacy'})]).observations;
  assert.equal(rows.length,2);assert.equal(rows[0].hardwareMatch,true);assert.deepEqual(rows[0].hardware,resourceSnapshot.hardware);assert.equal(rows[0].seconds,81/16);
  assert.equal(rows[1].hardwareMatch,false);assert.equal(rows[1].hardware,null);
  for(const secret of ['prompt','sourceId','lastSourceId','seed'])assert.equal(Object.hasOwn(rows[0].settings,secret),false);
  for(const key of ['models','steps','cfg','loras','fps','generateAudio','width','height','memoryMode','mode'])assert.deepEqual(rows[0].settings[key],settings()[key]);
  assert.equal(guidance([completed({resourceSnapshot})],connection({executionBinding:binding('selected','different-installation')})).observations[0].hardwareMatch,false);
  assert.equal(guidance([completed({resourceSnapshot})],connection({executionBinding:{...binding(),profileRevision:3}})).observations[0].hardwareMatch,false);
});

test('remote machine history is scoped to its owner and forged or future hardware receipts cannot produce a match',()=>{
  const resourceSnapshot=capture();
  const variants=[{...resourceSnapshot,environmentId:'other'},{...resourceSnapshot,checkedAt:new Date(now+100000).toISOString()},{...resourceSnapshot,hardware:{...resourceSnapshot.hardware,vramBytes:24*GiB}},
    {...resourceSnapshot,executionBinding:binding('other')},{...resourceSnapshot,hardware:{...resourceSnapshot.hardware,fingerprint:'f'.repeat(64)}}];
  for(const value of variants)assert.equal(guidance([completed({resourceSnapshot:value})]).observations[0].hardwareMatch,false);
  const current=connection();current.system.devices[0]={...current.system.devices[0],name:'Remote RTX A5000',vram_total:24*GiB};assert.equal(guidance([completed({resourceSnapshot})],current).observations[0].hardwareMatch,false);
});

test('ordinary Ref2VA completion is hardware evidence while its authoring references remain private',()=>{
  const referenceSettings={...settings(),recipeId:'minimax-h3-ref2va',mode:'reference',samplingProfileId:'lightx2v-ref2va-4step',
    width:768,height:512,frames:362,fps:24,referenceSourceIds:['private-reference-one','private-reference-two'],refImageSize:'max',guideSourceId:'private-guide'};
  const job=completed({recipeId:'minimax-h3-ref2va',settings:referenceSettings,resourceSnapshot:capture()});
  const before=structuredClone(job),observed=guidance([job]).observations;
  assert.equal(observed.length,1);assert.equal(observed[0].recipeId,'minimax-h3-ref2va');assert.equal(observed[0].hardwareMatch,true);
  assert.equal(observed[0].settings.mode,'reference');assert.equal(observed[0].settings.samplingProfileId,'lightx2v-ref2va-4step');
  assert.equal(observed[0].seconds,362/24);assert.equal(observed[0].frames,362);
  for(const name of ['referenceSourceIds','guideSourceId','sourceId','prompt','seed'])assert.equal(Object.hasOwn(observed[0].settings,name),false);
  assert.deepEqual(job,before);
  for(const extra of [{purpose:'director-reference'},{relay:{engine:'h3-relay'}},{director:{projectId:'film'}},{directorVerification:{required:true}},{directorProjectId:'film'}]){
    assert.equal(guidance([{...job,...extra}]).observations.length,0);
  }
});

test('duration evidence retains the generation decoding profile and exact LightVAE file',()=>{
  const selected={...settings(),recipeId:'minimax-h3',decodingProfileId:'lightvae-lite-int8',
    models:{...settings().models,videoDecoder:'LightVAE/lightvae-lite-h3-decoder-int8-convrot.safetensors'}};
  const job=completed({settings:selected,resourceSnapshot:capture()}),before=structuredClone(job);
  const observed=guidance([job]).observations[0];
  assert.equal(observed.settings.decodingProfileId,'lightvae-lite-int8');
  assert.equal(observed.settings.models.videoDecoder,selected.models.videoDecoder);
  assert.deepEqual(job,before);
});

test('only completed ordinary video records with actual video outputs are observed, bounded to 100 without prompts',()=>{
  const base=completed();const invalid=[{...base,environmentId:'other'},{...base,origin:'composer-video-upscale'},{...base,origin:'director'}, {...base,status:'canceled'}, {...base,status:'failed'},
    {...base,outputsFinalized:false},{...base,purpose:'director-reference'},{...base,relay:{engine:'h3-relay'}},{...base,directorVerification:{required:true}},
    {...base,files:[{filename:'preview.png'}]},{...base,files:[{filename:'preview.mp4',type:'temp'}]},{...base,finishedAt:new Date(now+100000).toISOString()}];
  assert.equal(guidance(invalid).observations.length,0);
  const jobs=Array.from({length:120},(_,index)=>completed({promptId:'job-'+index,finishedAt:new Date(now-100000+index*100).toISOString()}));const observed=guidance(jobs).observations;
  assert.equal(observed.length,100);assert.equal(observed[0].promptId,'job-119');assert.equal(observed.at(-1).promptId,'job-20');
  const actual=guidance([completed({files:[{filename:'video.mp4',frameCount:85,duration:5.3125}]})]).observations[0];assert.equal(actual.frames,85);assert.equal(actual.seconds,5.3125);
});

test('catalog reuses its selected live check and a dedicated read-only job snapshot while generation attaches internal resource metadata',async t=>{
  let checks=0,reads=0,historyReads=0,schemaReads=0,submission;const schemas=videoFixtureSchemas();
  const live=()=>connection({checkedAt:new Date().toISOString()}),service=createComfyVideoService({getEnvironment:id=>({id,url:'http://selected.invalid/'}),check:async()=>{checks++;return live();},request:async()=>{schemaReads++;return schemas;},
    listJobs:async()=>{historyReads++;throw Error('Catalog must not start format delivery');},listDurationJobs:async id=>{reads++;assert.equal(id,'selected');return {items:[completed()]};},
    validateExecutionBinding:async(id,provided)=>{assert.equal(id,'selected');if(provided)assert.deepEqual(provided,binding());return binding();},
    sources:{get(){throw Error('No image needed');},upload(){throw Error('No input upload needed');},handle:async()=>null,close(){}},
    submit:async(environment,body)=>{assert.equal(environment.id,'selected');submission=body;return {job:{promptId:'new-job'}};}});
  t.after(()=>service.close());const catalog=await service.catalog('selected');assert.equal(checks,1);assert.equal(reads,1);assert.equal(historyReads,0);assert.equal(catalog.durationGuidance.environmentId,'selected');assert.equal(catalog.durationGuidance.hardware.gpuName,'Selected RTX 3060');
  const refreshed=await service.handle({method:'GET',path:'/api/comfy/environments/selected/video/guidance'});assert.equal(refreshed.data.hardware.fingerprint,catalog.durationGuidance.hardware.fingerprint);assert.equal(checks,2);assert.equal(reads,2);assert.equal(schemaReads,1,'guidance refresh does not reread object_info');assert.equal(historyReads,0);
  const input=videoFixtureSettings(),before=structuredClone(input),prepared=await service.prepare('selected',{settings:input,resourceSnapshot:{hardware:{vramBytes:999}}});
  assert.deepEqual(input,before);assert.deepEqual(prepared.resourceSnapshot.executionBinding,binding());assert.equal(prepared.resourceSnapshot.hardware.vramBytes,12*GiB);assert.equal(prepared.settings.resourceSnapshot,undefined);
  await service.generate('selected',{settings:input});assert.equal(submission.video.resourceSnapshot.hardware.gpuName,'Selected RTX 3060');assert.equal(submission.video.resourceSnapshot.environmentId,'selected');assert.equal(submission.video.settings.resourceSnapshot,undefined);
});
