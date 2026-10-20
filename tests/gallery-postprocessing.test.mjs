import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { crc32 } from 'node:zlib';
import sharp from 'sharp';
import { createGalleryService } from '../backend/gallery.mjs';
import { embedPostprocessingMetadata } from '../backend/image-postprocessing.mjs';
import { imageGenerationSettings } from '../src/image-generation-settings.js';

const signature=info=>[info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].map(String).join(':');
const chunk=(key,text)=>{const payload=Buffer.from(key+'\0'+text),name=Buffer.from('tEXt'),head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(payload.length);tail.writeUInt32BE(crc32(Buffer.concat([name,payload])));return Buffer.concat([head,name,payload,tail]);};
async function png(color='red'){
  const bytes=await sharp({create:{width:64,height:48,channels:3,background:color}}).png().toBuffer();
  return Buffer.concat([bytes.subarray(0,-12),chunk('parameters','Original scene\nSteps: 4, Seed: 123'),chunk('awiw_postprocessing',JSON.stringify({version:1,sourceId:'source-original',crop:{width:64,height:48}})),bytes.subarray(-12)]);
}
async function fixture(t){
  const directory=await fs.mkdtemp(path.join(tmpdir(),'awiw-gallery-postprocessing-')),output=path.join(directory,'output'),dataDir=path.join(directory,'data');
  await fs.mkdir(output);let service=await createGalleryService({dataDir,preparationDelayMs:60000});
  t.after(async()=>{await service.close();assert.equal(path.dirname(path.resolve(directory)),path.resolve(tmpdir()));await fs.rm(directory,{recursive:true,force:true});});
  return{directory,output,get service(){return service;},async reopen(){await service.close();service=await createGalleryService({dataDir,preparationDelayMs:60000});}};
}
async function consume(result){try{return await result.file.handle.readFile();}finally{await result.file.handle.close();}}

test('postprocessed image indexes immediately, retains embedded original recipe and survives reopen without modifying files',async t=>{
  const f=await fixture(t),original=path.join(f.output,'original.png'),edited=path.join(f.output,'edited.png'),source=await png(),result=await png('blue');
  await fs.writeFile(original,source);await fs.writeFile(edited,result);
  const receipt=await f.service.indexImageAsset(edited,{outputRoot:f.output,expectedSignature:signature(await fs.lstat(edited,{bigint:true}))});
  assert.equal(f.service.listImages({mediaType:'image'}).total,1);assert.equal(f.service.listImages({mediaType:'video'}).total,0);
  const detail=await f.service.detail(receipt.assetId);assert.equal(detail.width,64);assert.equal(detail.height,48);assert.equal(detail.metadata.positive,'Original scene');
  assert.equal(JSON.parse(detail.metadata.raw.awiw_postprocessing).sourceId,'source-original');assert.equal(detail.videoGeneration,undefined);
  const repeated=await f.service.indexImageAsset(edited,{outputRoot:f.output});assert.equal(repeated.assetId,receipt.assetId);assert.equal(f.service.listSources().length,1);
  await f.reopen();assert.equal((await f.service.detail(receipt.assetId)).metadata.positive,'Original scene');
  assert.deepEqual((await f.service.readImageForEdit(receipt.assetId)).buffer,result);
  assert.deepEqual(await fs.readFile(original),source);assert.deepEqual(await fs.readFile(edited),result);
});

test('image indexing rejects stale signatures, non-images and previews outside the output root',async t=>{
  const f=await fixture(t),file=path.join(f.output,'edited.png');await fs.writeFile(file,await png());const stale=signature(await fs.lstat(file,{bigint:true}));
  await fs.writeFile(file,await png('blue'));
  await assert.rejects(f.service.indexImageAsset(file,{outputRoot:f.output,expectedSignature:stale}),e=>e.statusCode===409);
  assert.equal(f.service.listSources().length,0);
  await assert.rejects(f.service.indexImageAsset('relative.png'),e=>e.statusCode===400);
  await assert.rejects(f.service.indexImageAsset(path.join(f.output,'film.mp4')),e=>e.statusCode===400);
  const preview=path.join(f.directory,'private.png');await fs.writeFile(preview,await png('blue'));
  await assert.rejects(f.service.indexImageAsset(file,{outputRoot:f.output,previewPath:preview}),e=>e.statusCode===400);
  assert.equal(f.service.listImages().total,0);
});

test('HDR AVIF retains original bytes while thumbnail and edit reuse consume its matching SDR preview',async t=>{
  const f=await fixture(t),file=path.join(f.output,'hdr.avif'),previewFolder=path.join(f.output,'.awiw-image-previews'),preview=path.join(previewFolder,'hdr.png');
  await fs.mkdir(previewFolder);const original=await sharp({create:{width:64,height:48,channels:3,background:'red'}}).withExif({IFD0:{Model:'parameters:Original HDR source\nSteps: 4, Seed: 123'}}).avif({bitdepth:10}).toBuffer(),sdr=await png('blue');
  await fs.writeFile(file,original);await fs.writeFile(preview,sdr);
  const provenance={version:1,type:'hdr',colorSpace:'HDR',bitDepth:10,format:'avif',sourceAssetId:'original-asset'};
  const receipt=await f.service.indexImageAsset(file,{outputRoot:f.output,previewPath:preview,postprocessing:provenance});
  const detail=await f.service.detail(receipt.assetId);assert.equal(detail.format,'avif');assert.equal(detail.width,64);assert.equal(detail.height,48);assert.equal(detail.metadata.bitDepth,10);assert.equal(detail.metadata.positive,'Original scene');assert.equal(detail.metadata.raw.parameters,'Original HDR source\nSteps: 4, Seed: 123');assert.deepEqual(detail.postprocessing,provenance);
  const raw=await f.service.handle({method:'GET',path:`/api/gallery/images/${receipt.assetId}/file`});assert.equal(raw.file.mime,'image/avif');assert.deepEqual(await consume(raw),original);
  const editable=await f.service.readImageForEdit(receipt.assetId);assert.equal(editable.name,'hdr.png');assert.deepEqual(editable.buffer,sdr);
  const thumb=await consume(await f.service.handle({method:'GET',path:`/api/gallery/images/${receipt.assetId}/thumbnail`}));const pixel=await sharp(thumb).raw().toBuffer();assert.ok(pixel[2]>220&&pixel[0]<30,'SDR blue preview is used, not the red HDR AVIF pixels');
  await f.service.scanSource(receipt.sourceId);assert.equal(f.service.listImages().total,1,'The internal preview does not become a second user asset');
  await f.service.scanSource(receipt.sourceId,{paths:[path.relative(f.output,preview)],trigger:'watch'});assert.equal(f.service.listImages().total,1);
  await f.reopen();assert.deepEqual((await f.service.detail(receipt.assetId)).postprocessing,provenance);assert.deepEqual((await f.service.readImageForEdit(receipt.assetId)).buffer,sdr);assert.deepEqual(await fs.readFile(file),original);
});

test('generated PNG to HDR retains the creation workflow and exact reusable settings without treating conversion as generation',async t=>{
  const f=await fixture(t),file=path.join(f.output,'generated-HDR.avif'),folder=path.join(f.output,'.awiw-image-previews'),preview=path.join(folder,'generated.png');await fs.mkdir(folder);
  const settings={recipeId:'flux3-image-klein',prompt:'Original authored caption',negativePrompt:'',modelName:'flux3-image-klein-int8-convrot.safetensors',clipName1:'qwen3vl_4b_int8_convrot.safetensors',clipName2:'',vaeName:'flux2-vae.safetensors',width:64,height:48,generation:{seed:73,steps:16,cfg:1,sampler:'euler',scheduler:'simple'},loras:[],includeRefiner:false,includeUpscale:false,output:{format:'png',quality:95,pngCompression:4,embedWorkflow:true,subfolder:'Originals'}},workflow={nodes:[],extra:{awiw_composer:{version:1,kind:'image',settings}}};
  const parameters='Original authored caption\nSteps: 16, Seed: 73',originalGeneration={parameters,workflow:JSON.stringify(workflow)};
  const conversion={'1':{class_type:'LoadImage',inputs:{image:'already-created.png'}},'2':{class_type:'ImageSDRToHDR',inputs:{image:['1',0],algorithm:'lottes','algorithm.target_luminance':650}},'3':{class_type:'SaveImageAdvanced',inputs:{images:['2',0],format:'avif'}}};
  const avif=await sharp({create:{width:64,height:48,channels:3,background:'red'}}).withExif({IFD0:{Model:'prompt:'+JSON.stringify(conversion)}}).avif({bitdepth:10}).toBuffer();
  const sdr=embedPostprocessingMetadata(await png('blue'),originalGeneration);await fs.writeFile(file,avif);await fs.writeFile(preview,sdr);
  const receipt=await f.service.indexImageAsset(file,{outputRoot:f.output,previewPath:preview,postprocessing:{type:'hdr',originalGeneration,sourceAssetId:'original-generated-asset'}});
  for(let index=0;index<2;index++){
    const detail=await f.service.detail(receipt.assetId);assert.equal(detail.metadata.positive,'Original authored caption');assert.deepEqual(detail.metadata.workflow,workflow);assert.deepEqual(imageGenerationSettings(detail.metadata.workflow.extra.awiw_composer),settings);assert.equal(detail.metadata.format,'AVIF');assert.equal(detail.metadata.bitDepth,10);assert.equal(detail.metadata.generationSource,'sdr-preview-original-recipe');assert.deepEqual(detail.metadata.sourceGenerationRaw,originalGeneration);assert.deepEqual(JSON.parse(detail.metadata.raw.prompt),conversion);assert.equal(detail.metadata.promptGraph,null);
    if(index===0)await f.reopen();
  }
  assert.deepEqual(await fs.readFile(file),avif);
});

test('a replaced HDR original or preview cannot reuse an old SDR image or attach stale postprocessing',async t=>{
  const f=await fixture(t),file=path.join(f.output,'hdr.avif'),preview=path.join(f.output,'preview.png');
  await fs.writeFile(file,await sharp({create:{width:32,height:32,channels:3,background:'red'}}).avif({bitdepth:10}).toBuffer());await fs.writeFile(preview,await png('blue'));
  const receipt=await f.service.indexImageAsset(file,{outputRoot:f.output,previewPath:preview,postprocessing:{type:'hdr'}});
  await f.service.detail(receipt.assetId);
  await fs.writeFile(preview,await png('green'));await assert.rejects(f.service.readImageForEdit(receipt.assetId),e=>e.statusCode===409);
  await fs.writeFile(file,await sharp({create:{width:33,height:32,channels:3,background:'green'}}).avif({bitdepth:10}).toBuffer());
  assert.equal((await f.service.detail(receipt.assetId)).postprocessing,undefined);await assert.rejects(f.service.readImageForEdit(receipt.assetId),e=>e.statusCode===409);
  await f.service.scanSource(receipt.sourceId);assert.equal((await f.service.detail(receipt.assetId)).postprocessing,undefined);await assert.rejects(f.service.readImageForEdit(receipt.assetId),e=>e.statusCode===409);
});
