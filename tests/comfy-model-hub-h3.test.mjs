import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {readdir} from 'node:fs/promises';
import {MODEL_HUB_CATALOG} from '../backend/comfy-model-hub-catalog.mjs';
import {createHubFixture} from './fixtures/model-hub.mjs';

const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='minimax-h3');

test('H3 catalog selects base FL2VA with an optional audio decoder and exposes upstream licensing',()=>{
  assert.equal(bundle.family,'h3'); assert.equal(bundle.role,'videoGeneration');
  assert.deepEqual(bundle.components.map(item=>[item.id,item.role,item.required]),[
    ['primary','diffusion_models',true],['textEncoder','text_encoders',true],['vae','vae',true],['audioVae','vae',false],
  ]);
  const files=Object.fromEntries(bundle.components.map(item=>[item.id,item.variants.find(file=>file.id===item.defaultVariantId)]));
  assert.equal(files.primary.filename,'minimax_h3_fl2va_pruned_int8_convrot.safetensors');
  assert.ok(Object.values(files).every(file=>file.repo==='Comfy-Org/MiniMax-H3'&&file.revision==='e5eb578a89295337b8ff433a035929ce0279e0b6'&&file.presetCompatible===true));
  assert.ok(Object.values(files).every(file=>!/(?:turbo|ref2v)/i.test(file.filename)));
  assert.equal(files.textEncoder.license,'apache-2.0');
  for(const id of ['primary','vae','audioVae'])assert.equal(files[id].license,'minimax-h3-community-license-agreement');
  assert.ok(bundle.sources.some(source=>source.url==='https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE'));
  assert.ok(bundle.sources.some(source=>source.url==='https://platform.minimax.io/h3-license'));
  assert.ok(bundle.dependencies.some(source=>/Republic of Korea/.test(source.label)));
});

test('H3 Hub review resolves four official files to their native loaders without creating a download',async t=>{
  const requests=[];
  const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[bundle]},fetchImpl:async url=>{
    assert.equal(String(url),'https://huggingface.co/api/models/Comfy-Org/MiniMax-H3/revision/e5eb578a89295337b8ff433a035929ce0279e0b6?blobs=true');
    requests.push(String(url));
    return Response.json({id:'Comfy-Org/MiniMax-H3',sha:'e5eb578a89295337b8ff433a035929ce0279e0b6',gated:false,siblings:bundle.components.flatMap(item=>item.variants).map(file=>({rfilename:file.path,lfs:{sha256:file.sha256,size:file.sizeBytes}}))});
  }}});
  const shown=await fixture.call(); assert.equal(requests.length,0);
  assert.equal(shown.bundles[0].availability.requiredCount,3);
  const review=await fixture.call('/review',{environmentId:'fixture',bundleId:bundle.id,files:bundle.components.map(item=>({componentId:item.id,variantId:item.defaultVariantId}))});
  assert.equal(review.files.length,4); assert.equal(requests.length,4);
  for(const file of review.files){assert.equal(file.status,'download');assert.equal(file.destination,path.join(fixture.root,'models',file.role,file.filename));}
  assert.equal(review.downloadSize,40073842159);
  assert.deepEqual(await readdir(path.join(fixture.root,'models')),[]);
  assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
});
