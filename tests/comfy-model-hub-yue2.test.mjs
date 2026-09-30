import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {appendFile,readdir} from 'node:fs/promises';
import {MODEL_HUB_CATALOG} from '../backend/comfy-model-hub-catalog.mjs';
import {createHubFixture} from './fixtures/model-hub.mjs';

const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='yue2');

test('YuE2 text-to-music requires only its native checkpoint and declares the distribution license',()=>{
  assert.equal(bundle.role,'musicGeneration');
  assert.match(bundle.summary,/CC BY-NC 4\.0/);
  assert.equal(bundle.components.length,1);
  const checkpoint=bundle.components[0];
  assert.equal(checkpoint.id,'checkpoint');
  assert.equal(checkpoint.role,'checkpoints');
  assert.equal(checkpoint.required,true);
  assert.equal(checkpoint.defaultVariantId,'yue2_3b_int8_convrot');
  assert.deepEqual(checkpoint.variants.map(variant=>variant.filename),['yue2_3b_int8_convrot.safetensors','yue2_3b_bf16.safetensors']);
  for(const variant of checkpoint.variants){
    assert.equal(variant.repo,'Comfy-Org/YuE2');
    assert.equal(variant.path,`checkpoints/${variant.filename}`);
    assert.equal(variant.revision,'2f76ca75e6ee094169de899cc7fc99d6887e2196');
    assert.equal(variant.license,'cc-by-nc-4.0');
    assert.equal(variant.presetCompatible,true);
    assert.equal(variant.gated,false);
  }
});

for(const variant of bundle.components[0].variants)test(`YuE2 ${variant.label}: Hub review verifies the checkpoint destination without downloading`,async t=>{
  const requests=[];
  const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[bundle]},fetchImpl:async url=>{
    const requested=new URL(url);
    assert.equal(requested.pathname,`/api/models/Comfy-Org/YuE2/revision/${variant.revision}`);
    requests.push(url);
    return Response.json({id:variant.repo,sha:variant.revision,gated:false,cardData:{license:variant.license},siblings:bundle.components[0].variants.map(file=>({rfilename:file.path,lfs:{sha256:file.sha256,size:file.sizeBytes}}))});
  }}});
  await appendFile(path.join(fixture.root,'folder_paths.py'),'folder_names_and_paths["checkpoints"] = ([os.path.join(models_dir, "checkpoints")], supported_pt_extensions)\n');
  const shown=await fixture.call();
  assert.equal(requests.length,0);
  const offered=shown.bundles[0].components[0].variants.find(file=>file.id===variant.id);
  assert.equal(offered.destinations[0].path,path.join(fixture.root,'models','checkpoints'));
  const review=await fixture.call('/review',{environmentId:'fixture',bundleId:'yue2',files:[{componentId:'checkpoint',variantId:variant.id}]});
  assert.equal(requests.length,1);
  assert.equal(review.files.length,1);
  assert.equal(review.files[0].status,'download');
  assert.equal(review.files[0].role,'checkpoints');
  assert.equal(review.files[0].destination,path.join(fixture.root,'models','checkpoints',variant.filename));
  assert.equal(review.files[0].sha256,variant.sha256);
  assert.equal(review.downloadSize,variant.sizeBytes);
  assert.deepEqual(await readdir(path.join(fixture.root,'models')),[]);
  assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
});
