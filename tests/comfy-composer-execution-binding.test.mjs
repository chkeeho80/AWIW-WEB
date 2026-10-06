import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { createComfyImageService } from '../backend/comfy-image-service.mjs';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { createComfyMusicService } from '../backend/comfy-music-service.mjs';
import { createComfyRadioService } from '../backend/comfy-radio-service.mjs';
import { createComfyImageEditService } from '../backend/comfy-image-edit-service.mjs';
import { imageFixtureSchemas, imageFixtureSnapshot } from './helpers/comfy-image-fixture.mjs';
import { videoFixtureSchemas, videoFixtureSettings } from './helpers/comfy-video-fixture.mjs';
import { musicFixtureSchemas, musicFixtureSettings } from './helpers/comfy-music-fixture.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';

const binding = () => ({ registryId:'comfy:studio',adapterId:'comfy',environmentId:'studio',identity:'installation-one',profile:{version:'fixture'} });
const replaced = () => Object.assign(new Error('The work belongs to another installation.'),{statusCode:409,code:'execution_binding_changed'});
const radioSettings = () => ({model:'FixtureSpeech',language:'English',seed:1,format:'flac',folder:'',background:null,
  cast:[{id:'host',name:'Host',speaker:'sohee',instruct:''}],lines:[{id:'line',castId:'host',text:'A new story begins.',pause:0.4}]});
function radioSchemas(){const schemas=musicFixtureSchemas();
  schemas.AWIWRadioSpeech={input:{required:{model:[['FixtureSpeech'],{}],language:[['English','Korean'],{}],script_json:['STRING'],seed:['INT',{min:0,max:Number.MAX_SAFE_INTEGER}]}},output:['AUDIO']};
  return schemas;}
const domains={
  image:{create:createComfyImageService,schemas:imageFixtureSchemas,settings:()=>({recipeId:'sdxl-checkpoint',modelName:'sdxl.safetensors',prompt:'A calm landscape.',negativePrompt:''})},
  video:{create:createComfyVideoService,schemas:videoFixtureSchemas,settings:()=>videoFixtureSettings('wan22-i2v')},
  music:{create:createComfyMusicService,schemas:musicFixtureSchemas,settings:musicFixtureSettings},
  radio:{create:createComfyRadioService,schemas:radioSchemas,settings:radioSettings},
};
function fixture(t,domain,extra={}){
  const definition=domains[domain],schemas=definition.schemas(),requests=[],uploads=[],posted=[],checks=[];
  const environment={id:'studio',url:'http://127.0.0.1:8188/'},current=binding();
  const validate=async(id,supplied)=>{checks.push({id,supplied});if(extra.reject||supplied&&supplied.identity!==current.identity)throw replaced();await extra.beforeValidate?.(supplied);return supplied||current;};
  const service=definition.create({getEnvironment:()=>environment,validateExecutionBinding:validate,
    check:async()=>({connection:'connected'}),request:async(_,path)=>{requests.push(path);await extra.beforeCatalog?.(path,current);return path==='object_info'?structuredClone(schemas):imageFixtureSnapshot();},
    submit:async(_,body)=>{if(body.executionBinding?.identity!==current.identity)throw replaced();posted.push(body);return{promptId:'fixture-job'};},
    sources:{get:async()=>({id:'source-1'}),upload:async(_,id,options)=>{await extra.beforeSourceUpload?.(current);await options?.beforeMutation?.();uploads.push(id);return'awiw_video_inputs/source.png';},handle:async()=>null,close:async()=>{}},
    audioAssets:{stage:async()=>{uploads.push('background');return{file:'awiw_radio/background.flac'};}},listJobs:async()=>({items:[]}),getJob:async()=>({})});
  t.after(()=>service.close?.());return{service,requests,uploads,posted,checks,current,settings:definition.settings()};
}

for(const domain of Object.keys(domains))test(`${domain}: stale installation binding fails before catalogs, uploads or native submission`,async t=>{
  const f=fixture(t,domain,{reject:true});
  await assert.rejects(f.service.generate('studio',{settings:f.settings,executionBinding:binding()}),error=>error.code==='execution_binding_changed');
  assert.deepEqual(f.requests,[]);assert.deepEqual(f.uploads,[]);assert.deepEqual(f.posted,[]);
});

for(const domain of Object.keys(domains))test(`${domain}: immutable prepared installation identity reaches native dispatch`,async t=>{
  const f=fixture(t,domain),supplied=binding();
  const prepared=await f.service.prepare('studio',{settings:f.settings,executionBinding:supplied});
  assert.deepEqual(prepared.executionBinding,supplied);assert.ok(Object.isFrozen(prepared.executionBinding));assert.ok(Object.isFrozen(prepared.executionBinding.profile));
  supplied.profile.version='caller-changed';assert.equal(prepared.executionBinding.profile.version,'fixture');
  await f.service.generate('studio',{settings:f.settings,executionBinding:binding()});
  assert.equal(f.posted[0].executionBinding.identity,'installation-one');assert.ok(Object.isFrozen(f.posted[0].executionBinding));
  assert.equal(f.checks[0].id,'studio');
});

for(const domain of ['video','music','radio'])test(`${domain}: replacement during live inspection fails before output preflight or native work`,async t=>{
  const f=fixture(t,domain,{beforeCatalog:async(path,current)=>{if(path==='object_info'){await Promise.resolve();current.identity='installation-two';}}});
  await assert.rejects(f.service.generate('studio',{settings:f.settings,executionBinding:binding()}),error=>error.code==='execution_binding_changed');
  assert.deepEqual(f.uploads,[]);assert.deepEqual(f.posted,[]);
});

test('video replacement during live inspection blocks the first starting-image upload',async t=>{
  const f=fixture(t,'video',{beforeCatalog:async(path,current)=>{if(path==='object_info')current.identity='installation-two';}});
  await assert.rejects(f.service.generate('studio',{settings:f.settings,executionBinding:binding()}),error=>error.code==='execution_binding_changed');
  assert.deepEqual(f.uploads,[]);assert.deepEqual(f.posted,[]);
});

test('Video preserves the recorded binding in the final source-upload guard after asynchronous source preparation',async t=>{
  const f=fixture(t,'video',{beforeSourceUpload:async current=>{await Promise.resolve();current.identity='installation-two';}});
  await assert.rejects(f.service.generate('studio',{settings:f.settings,executionBinding:binding()}),error=>error.code==='execution_binding_changed');
  assert.deepEqual(f.uploads,[]);assert.deepEqual(f.posted,[]);
});

test('image replacement after graph preparation is rejected at the native dispatch owner',async t=>{
  const f=fixture(t,'image',{beforeCatalog:async(path,current)=>{if(path.includes('model-studio'))current.identity='installation-two';}});
  await assert.rejects(f.service.generate('studio',{settings:f.settings,executionBinding:binding()}),error=>error.code==='execution_binding_changed');
  assert.deepEqual(f.posted,[]);
});

async function editFixture(t,{reject=false,replaceDuringCatalog=false}={}){
  const directory=await mkdtemp(join(tmpdir(),'awiw-edit-binding-'));
  const {schemas,snapshot}=imageEditFixture({nativeInpaint:true}),environment={id:'studio',url:'http://127.0.0.1:8188/'},current=binding(),requests=[],posted=[];
  const original=await sharp({create:{width:160,height:120,channels:3,background:'#4682b4'}}).png().toBuffer();
  const service=await createComfyImageEditService({directory,getEnvironment:()=>environment,
    validateExecutionBinding:async(_,supplied)=>{if(reject||supplied?.identity!==current.identity)throw replaced();return supplied;},
    check:async()=>({connection:'connected'}),request:async(_,path,options)=>{requests.push(path);
      if(path==='object_info'){if(replaceDuringCatalog)current.identity='installation-two';return schemas;}
      if(path.includes('model-studio'))return snapshot;
      if(path==='upload/image'){const form=options.formData;return{name:form.get('image').name,subfolder:form.get('subfolder'),type:form.get('type')};}
      throw new Error('Unexpected fixture request: '+path);},
    submit:async(_,body)=>{if(body.executionBinding?.identity!==current.identity)throw replaced();posted.push(body);return{prompt_id:'edit-fixture'};},
    readGalleryImage:async()=>({buffer:original,name:'Source.png'}),getJob:async()=>({}),readJobFile:async()=>({buffer:original})});
  t.after(async()=>{await service.close();await rm(directory,{recursive:true,force:true});});const source=await service.source('studio',{assetId:'source'});
  const mask=await sharp(Buffer.alloc(160*120,255),{raw:{width:160,height:120,channels:1}}).png().toBuffer();
  return{service,source,requests,posted,current,directory,maskDataUrl:'data:image/png;base64,'+mask.toString('base64')};
}

test('image editing rejects stale segment, guide and masked generation before inspection or upload',async t=>{
  const f=await editFixture(t,{reject:true});
  for(const action of ['segment','guide','generate']){
    const body={sourceId:f.source.id,executionBinding:binding(),points:[{x:70,y:50,label:1}],operation:'modify',replacementPrompt:'A different outfit.',maskDataUrl:f.maskDataUrl};
    await assert.rejects(f.service[action]('studio',body),error=>error.code==='execution_binding_changed');
  }
  assert.deepEqual(f.requests,[]);assert.deepEqual(f.posted,[]);
});

test('selection, guide, masked edit and standalone guided edit retain their binding through enqueue',async t=>{
  const f=await editFixture(t),base={sourceId:f.source.id,executionBinding:binding()};
  await f.service.segment('studio',{...base,points:[{x:70,y:50,label:1}]});
  await f.service.guide('studio',{...base,mode:'canny'});
  await f.service.generate('studio',{...base,operation:'modify',replacementPrompt:'A different outfit.',maskDataUrl:f.maskDataUrl});
  const gray=await f.service.guide('studio',{...base,mode:'grayscale'});
  await f.service.generate('studio',{...base,generationMode:'guided',engine:'native-inpaint',operation:'modify',replacementPrompt:'A colorful landscape.',structureGuide:{mode:'grayscale',guideId:gray.guide.id}});
  assert.deepEqual(f.posted.map(row=>row.image.purpose),['segment','guide','edit','guided']);
  for(const row of f.posted){assert.deepEqual(row.executionBinding,binding());assert.ok(Object.isFrozen(row.executionBinding));}
});

test('image editing replacement during catalog inspection prevents source data from reaching a new installation',async t=>{
  const f=await editFixture(t,{replaceDuringCatalog:true});
  await assert.rejects(f.service.segment('studio',{sourceId:f.source.id,executionBinding:binding(),points:[{x:70,y:50,label:1}]}),error=>error.code==='execution_binding_changed');
  assert.equal(f.requests.includes('upload/image'),false);assert.deepEqual(f.posted,[]);
});

test('Replacement during local guide preparation prevents publishing a guide for the old installation',async t=>{
  const f=await editFixture(t),before=(await readdir(f.directory)).sort();
  const pending=f.service.guide('studio',{sourceId:f.source.id,mode:'grayscale',executionBinding:binding()});
  queueMicrotask(()=>{f.current.identity='installation-two';});
  await assert.rejects(pending,error=>error.code==='execution_binding_changed');
  assert.deepEqual((await readdir(f.directory)).sort(),before);assert.deepEqual(f.posted,[]);
});
