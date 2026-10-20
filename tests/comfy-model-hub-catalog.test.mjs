import test from 'node:test';
import assert from 'node:assert/strict';
import {MODEL_HUB_CATALOG} from '../backend/comfy-model-hub-catalog.mjs';
import {validateHubSource} from '../backend/comfy-model-hub-hf.mjs';
import {createMetadataWorkflowDraft} from '../src/comfy-metadata-workflow.js';
import {compileVideoWorkflow,inspectVideoCatalog} from '../backend/comfy-video-workflow.mjs';
import {videoFixtureSchemas,videoFixtureSettings} from './helpers/comfy-video-fixture.mjs';
import {createHubFixture} from './fixtures/model-hub.mjs';
import path from 'node:path';
import {appendFile,readdir} from 'node:fs/promises';
test('model catalog has exact immutable files, mandatory roles and compatible default variants',()=>{
  const bundles=MODEL_HUB_CATALOG.bundles;assert.equal(bundles.length,27);assert.equal(new Set(bundles.map(b=>b.id)).size,bundles.length);
  for(const b of bundles){assert.ok(b.components.length>0);for(const c of b.components){assert.ok(c.variants.some(v=>v.id===c.defaultVariantId));assert.ok(['checkpoints','diffusion_models','text_encoders','vae','model_patches','vae_approx','loras','tts','asr'].includes(c.role));for(const v of c.variants){validateHubSource(v);assert.match(v.sha256,/^[a-f0-9]{64}$/);assert.match(v.revision,/^[a-f0-9]{40}$/);assert.ok(v.sizeBytes>0);assert.equal(v.filename,v.path.split('/').at(-1));if(v.presetCompatible===false)assert.ok(v.note);}}}
});

test('FLUX.3 Klein offers distilled INT8 and BF16 with explicit source access and full-caption requirements',()=>{
  const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='flux3-image-klein');
  assert.equal(bundle.role,'generation');assert.equal(bundle.family,'Flux.3');
  assert.deepEqual(bundle.components.map(component=>component.id),['model','textEncoder','vae']);
  const [model,encoder,vae]=bundle.components;
  assert.deepEqual(model.variants.map(file=>file.filename),['flux3-image-klein-int8-convrot.safetensors','flux3-image-klein-bf16.safetensors']);
  assert.equal(model.defaultVariantId,'flux3-image-klein-int8-convrot');
  assert.equal(encoder.defaultVariantId,'qwen3vl_4b_int8_convrot');
  assert.ok(model.variants.every(file=>file.gated===true&&file.license==='flux-kommunity-license'&&file.presetCompatible===true));
  assert.ok(model.variants.every(file=>!file.filename.includes('-base-')&&!file.filename.includes('nvfp4')));
  const bflFiles=bundle.components.flatMap(component=>component.variants).filter(file=>file.repo==='black-forest-labs/flux-3-image-klein-comfy');
  assert.ok(bflFiles.every(file=>file.revision==='feef60b0aaf63a4773ace96636ebbcf43b881312'&&file.gated===true));
  assert.equal(encoder.variants[0].license,'apache-2.0');
  assert.equal(bundle.components.reduce((total,component)=>total+component.variants.find(file=>file.id===component.defaultVariantId).sizeBytes,0),11022645311);
  assert.match(JSON.stringify(bundle.dependencies),/16-step Euler sampling and CFG 1/);
  assert.match(JSON.stringify(bundle.dependencies),/full scene caption/);
  assert.match(JSON.stringify(bundle.dependencies),/another LLM/);
  assert.ok(!bundle.components.some(component=>component.id==='promptUpsampler'),'Already-expanded captions do not require downloading a separate 9B LLM');
  assert.match(model.variants[1].note,/higher memory use/i);
  assert.equal(vae.variants[0].filename,'flux2-vae.safetensors');
});

test('FLUX.3 shared files retain their original identities instead of relabeling similar local files',()=>{
  const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='flux3-image-klein');
  const encoder=bundle.components.find(component=>component.id==='textEncoder'),shared=encoder.variants.find(file=>file.id==='qwen3vl_4b_bf16_krea_shared');
  const krea=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='krea2').components.find(component=>component.id==='encoder').variants.find(file=>file.id==='qwen3vl_4b_bf16');
  for(const key of ['filename','repo','path','revision','sha256','sizeBytes','sourceUrl','gated','license'])assert.equal(shared[key],krea[key],key);
  const bfl=encoder.variants.find(file=>file.id==='qwen3vl_4b_bf16');
  assert.equal(shared.filename,bfl.filename);assert.notEqual(shared.sha256,bfl.sha256);assert.notEqual(shared.sizeBytes,bfl.sizeBytes);
  assert.match(shared.note,/not treated as identical/);assert.match(shared.note,/compatibility still needs verification/);
  const vae=bundle.components.find(component=>component.id==='vae').variants[0];
  const oldVae=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='ideogram4').components.find(component=>component.id==='vae').variants[0];
  assert.equal(vae.sha256,oldVae.sha256);assert.equal(vae.sizeBytes,oldVae.sizeBytes);
});

test('FLUX.3 review fails safely on gated access and never starts an unauthenticated transfer',async t=>{
  const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='flux3-image-klein'),model=bundle.components.find(component=>component.id==='model'),variant=model.variants[0],requests=[];
  const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[bundle]},fetchImpl:async url=>{
    requests.push(String(url));assert.equal(String(url),`https://huggingface.co/api/models/${variant.repo}/revision/${variant.revision}?blobs=true`);
    return Response.json({id:variant.repo,sha:variant.revision,gated:'auto',siblings:[{rfilename:variant.path,lfs:{sha256:variant.sha256,size:variant.sizeBytes}}]});
  }}});
  const shown=(await fixture.call()).bundles[0];assert.equal(shown.id,bundle.id);assert.equal(requests.length,0,'Opening Model Hub does not start remote checks or accept source conditions');
  await assert.rejects(fixture.call('/review',{environmentId:'fixture',bundleId:bundle.id,files:[{componentId:model.id,variantId:variant.id}]}),error=>error.code==='hf-gated'&&error.sourceUrl===variant.sourceUrl);
  assert.equal(requests.length,1);assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
  assert.deepEqual(await readdir(path.join(fixture.root,'models')),[]);
});

test('Radio TTS review preserves the complete pinned snapshot tree without installing a runtime or downloading weights',async t=>{
  const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='qwen3-tts-custom-voice');
  assert.equal(bundle.components.length,11);assert.ok(bundle.components.every(component=>component.required&&component.role==='tts'));
  assert.equal(bundle.components.reduce((total,component)=>total+component.variants[0].sizeBytes,0),4520159586);
  assert.match(JSON.stringify(bundle.dependencies),/runtime/i);
  const specs=bundle.components.map(component=>component.variants[0]);
  const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[bundle]},fetchImpl:async url=>{
    assert.equal(String(url),`https://huggingface.co/api/models/${specs[0].repo}/revision/${specs[0].revision}?blobs=true`);
    return Response.json({id:specs[0].repo,sha:specs[0].revision,gated:false,siblings:specs.map(spec=>({rfilename:spec.path,size:spec.sizeBytes,...(spec.gitBlobSha1?{blobId:spec.gitBlobSha1}:{lfs:{sha256:spec.sha256,size:spec.sizeBytes}})}))});
  }}});
  const review=await fixture.call('/review',{environmentId:'fixture',bundleId:bundle.id,files:bundle.components.map(component=>({componentId:component.id,variantId:component.defaultVariantId}))});
  assert.equal(review.files.length,11);assert.equal(review.downloadSize,4520159586);
  for(const file of review.files){const component=bundle.components.find(item=>item.id===file.componentId);assert.equal(file.destination,path.join(fixture.root,'models/tts',component.directory,file.filename));}
  assert.deepEqual(await readdir(path.join(fixture.root,'models')),[]);assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
});

test('SAM3 selection review uses the native checkpoint folder and never claims that downloading installs nodes',async t=>{
  const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='sam3-selection'),component=bundle.components[0],spec=component.variants[0];
  assert.equal(component.role,'checkpoints');assert.equal(spec.sizeBytes,1745546848);assert.equal(spec.license,'sam-license');
  assert.match(JSON.stringify(bundle.dependencies),/node/i);
  const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[bundle]},fetchImpl:async()=>Response.json({id:spec.repo,sha:spec.revision,gated:false,siblings:[{rfilename:spec.path,lfs:{sha256:spec.sha256,size:spec.sizeBytes}}]})}});
  await appendFile(path.join(fixture.root,'folder_paths.py'),'folder_names_and_paths["checkpoints"] = ([os.path.join(models_dir, "checkpoints")], supported_pt_extensions)\n');
  const review=await fixture.call('/review',{environmentId:'fixture',bundleId:bundle.id,files:[{componentId:component.id,variantId:spec.id}]});
  assert.equal(review.files[0].destination,path.join(fixture.root,'models/checkpoints',spec.filename));assert.equal(review.downloadSize,spec.sizeBytes);
  assert.deepEqual(await readdir(path.join(fixture.root,'models')),[]);assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
});

test('ACE-Step 1.5 review offers one Apache-2.0 native music checkpoint without split model dependencies',async t=>{
  const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='ace-step-1.5');
  assert.equal(bundle.role,'musicGeneration');assert.equal(bundle.family,'ACE-Step1.5');
  assert.equal(bundle.components.length,1);
  const component=bundle.components[0];assert.equal(component.role,'checkpoints');assert.equal(component.required,true);
  assert.equal(component.variants.length,1);
  const variant=component.variants[0];
  assert.equal(variant.id,component.defaultVariantId);assert.equal(variant.filename,'ace_step_1.5_turbo_aio.safetensors');
  assert.equal(variant.license,'apache-2.0');assert.equal(variant.presetCompatible,true);
  assert.ok(bundle.sources.some(source=>source.url==='https://github.com/Comfy-Org/workflow_templates/blob/main/templates/audio_ace_step_1_5_checkpoint.json'));
  let requests=0;
  const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[bundle]},fetchImpl:async url=>{
    requests++;assert.equal(String(url),`https://huggingface.co/api/models/${variant.repo}/revision/${variant.revision}?blobs=true`);
    return Response.json({id:variant.repo,sha:variant.revision,gated:false,siblings:[{rfilename:variant.path,lfs:{sha256:variant.sha256,size:variant.sizeBytes}}]});
  }}});
  await appendFile(path.join(fixture.root,'folder_paths.py'),'folder_names_and_paths["checkpoints"] = ([os.path.join(models_dir, "checkpoints")], supported_pt_extensions)\n');
  const review=await fixture.call('/review',{environmentId:'fixture',bundleId:bundle.id,files:[{componentId:component.id,variantId:variant.id}]});
  assert.equal(requests,1);assert.equal(review.files.length,1);assert.equal(review.downloadSize,variant.sizeBytes);
  assert.equal(review.files[0].destination,path.join(fixture.root,'models/checkpoints',variant.filename));
  assert.deepEqual(await readdir(path.join(fixture.root,'models')),[]);
  assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
});

test('Qwen Union review targets a native patch folder without downloading another base model',async t=>{
  const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='qwen-image-2.1-fun-union'),component=bundle.components[0],variant=component.variants[0];
  const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[bundle]},fetchImpl:async url=>{
    const expected=`https://huggingface.co/api/models/${variant.repo}/revision/${variant.revision}?blobs=true`;
    assert.equal(String(url),expected);
    return Response.json({id:variant.repo,sha:variant.revision,gated:false,siblings:[{rfilename:variant.path,lfs:{sha256:variant.sha256,size:variant.sizeBytes}}]});
  }}});
  const {writeFile}=await import('node:fs/promises');
  await writeFile(path.join(fixture.root,'folder_paths.py'),'folder_names_and_paths["model_patches"] = ([os.path.join(models_dir, "model_patches")], supported_pt_extensions)\n');
  const shown=(await fixture.call()).bundles[0];
  assert.equal(shown.role,'dependency');assert.equal(shown.components.length,1);assert.equal(component.role,'model_patches');
  const review=await fixture.call('/review',{environmentId:'fixture',bundleId:bundle.id,files:[{componentId:component.id,variantId:variant.id}]});
  assert.equal(review.files.length,1);assert.equal(review.downloadSize,variant.sizeBytes);
  assert.equal(review.files[0].destination,path.join(fixture.root,'models/model_patches',variant.filename));
  assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
});

for(const id of ['wan22-i2v','ltx23'])test(`${id}: Hub default files enter the native video loaders from their download destination roles`,()=>{
  const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id===id),schemas=videoFixtureSchemas();
  const defaults=Object.fromEntries(bundle.components.map(component=>[component.id,component.variants.find(variant=>variant.id===component.defaultVariantId)]));
  const names=role=>bundle.components.filter(component=>component.role===role).map(component=>defaults[component.id].filename);
  schemas.UNETLoader.input.required.unet_name[0]=names('diffusion_models');
  schemas.CLIPLoader.input.required.clip_name[0]=names('text_encoders');
  schemas.DualCLIPLoader.input.required.clip_name1[0]=names('text_encoders');
  schemas.DualCLIPLoader.input.required.clip_name2[0]=names('text_encoders');
  schemas.VAELoader.input.required.vae_name[0]=names('vae');
  const recipe=inspectVideoCatalog({schemas}).recipes.find(item=>item.id===id);
  assert.equal(bundle.role,'videoGeneration');assert.equal(recipe.available,true);assert.equal(recipe.setupRequired,false);
  for(const component of bundle.components){
    assert.equal(component.required,true);assert.equal(recipe.defaults.models[component.id],defaults[component.id].filename);
    assert.equal(component.role,['vae','audioVae'].includes(component.id)?'vae':['primary','secondary'].includes(component.id)?'diffusion_models':'text_encoders');
  }
  const compiled=compileVideoWorkflow({settings:videoFixtureSettings(id),schemas,sourceImage:'awiw_video_inputs/verified.png'});
  const prompt=Object.values(compiled.prompt);
  assert.deepEqual(prompt.filter(node=>node.class_type==='UNETLoader').map(node=>node.inputs.unet_name),names('diffusion_models'));
  assert.equal(prompt.find(node=>node.class_type==='VAELoader').inputs.vae_name,defaults.vae.filename);
  const encoder=prompt.find(node=>node.class_type===(id==='ltx23'?'DualCLIPLoader':'CLIPLoader'));
  assert.equal(encoder.inputs[id==='ltx23'?'clip_name1':'clip_name'],defaults.textEncoder.filename);
  if(id==='ltx23'){
    assert.equal(encoder.inputs.clip_name2,defaults.projection.filename);
    const withAudio=Object.values(compileVideoWorkflow({settings:{...recipe.defaults,prompt:'A paper boat floats, with water rippling.'},schemas}).prompt);
    assert.ok(withAudio.some(node=>node.class_type==='VAELoader'&&node.inputs.vae_name===defaults.audioVae.filename));
    assert.ok(withAudio.find(node=>node.class_type==='CreateVideo').inputs.audio);
  }
});

test('LTX distinguishes upstream weights and Comfy Gemma from Kijai community split conversions',()=>{
  const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='ltx23');
  assert.match(bundle.name,/community/i);assert.match(bundle.summary,/not official/);
  const files=Object.fromEntries(bundle.components.map(component=>[component.id,component.variants[0]]));
  assert.equal(files.primary.repo,'Lightricks/LTX-2.3-fp8');assert.equal(files.textEncoder.repo,'Comfy-Org/ltx-2');
  for(const id of ['projection','vae','audioVae']){
    assert.equal(files[id].repo,'Kijai/LTX2.3_comfy');assert.match(files[id].note,/not an official/);
    assert.match(bundle.components.find(component=>component.id===id).label,/community conversion/);
  }
  assert.ok(bundle.sources.some(source=>source.kind==='community'&&source.url==='https://huggingface.co/Kijai/LTX2.3_comfy'));
});

for(const id of ['wan22-i2v','ltx23'])test(`${id}: the real Hub review selects canonical loader destinations without downloading files`,async t=>{
  const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id===id),requests=[];
  const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[bundle]},fetchImpl:async url=>{
    const requested=new URL(url),match=requested.pathname.match(/^\/api\/models\/([^/]+\/[^/]+)\/revision\/([a-f0-9]{40})$/);
    assert.ok(match,`Only source metadata may be requested: ${url}`);requests.push(url);
    const [,repo,sha]=match;
    const siblings=bundle.components.flatMap(component=>component.variants).filter(file=>file.repo===repo&&file.revision===sha)
      .map(file=>({rfilename:file.path,lfs:{sha256:file.sha256,size:file.sizeBytes}}));
    assert.ok(siblings.length);return Response.json({id:repo,sha,gated:false,siblings});
  }}});
  const shown=await fixture.call();
  assert.equal(requests.length,0);
  for(const component of shown.bundles[0].components)assert.equal(component.variants[0].destinations[0].path,path.join(fixture.root,'models',component.role));
  const review=await fixture.call('/review',{environmentId:'fixture',bundleId:id,files:bundle.components.map(component=>({componentId:component.id,variantId:component.defaultVariantId}))});
  assert.equal(review.files.length,bundle.components.length);
  for(const file of review.files){assert.equal(file.status,'download');assert.equal(file.destination,path.join(fixture.root,'models',file.role,file.filename));}
  assert.equal(review.downloadSize,review.files.reduce((total,file)=>total+file.sizeBytes,0));
  assert.deepEqual(await readdir(path.join(fixture.root,'models')),[]);
  assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
});
test('Qwen 2.1 and old Qwen remain separate while Comfy FLUX checkpoint never masquerades as split diffusion weights',()=>{
  const bundles=MODEL_HUB_CATALOG.bundles,old=bundles.find(b=>b.id==='qwen-image'),next=bundles.find(b=>b.id==='qwen-image-2.1');assert.notEqual(old.components[2].variants[0].filename,next.components[2].variants[0].filename);assert.equal(next.components[0].variants[0].filename,'qwen_image_2.1_int8_convrot.safetensors');
  const checkpoint=bundles.find(b=>b.id==='flux1-dev-checkpoint').components[0],split=bundles.find(b=>b.id==='flux1-dev').components[0];
  assert.equal(checkpoint.role,'checkpoints');assert.equal(split.variants[0].repo,'black-forest-labs/FLUX.1-dev');
  assert.deepEqual(checkpoint.variants.map(variant=>variant.id),['flux1-dev-fp8']);
  assert.ok(checkpoint.variants.every(variant=>!split.variants.some(original=>original.sha256===variant.sha256)),'Diffusion-only bytes must not be offered as a complete checkpoint');
  assert.match(checkpoint.variants[0].note,/Checkpoint mode/);
});
test('every offered Qwen 2.1 variant supports its automatic preset and diffusion files can reconstruct the same recipe',()=>{
  const bundle=MODEL_HUB_CATALOG.bundles.find(b=>b.id==='qwen-image-2.1');
  const model=bundle.components.find(c=>c.id==='model'),encoder=bundle.components.find(c=>c.id==='encoder');
  assert.equal(model.defaultVariantId,'qwen_image_2.1_int8_convrot');
  assert.equal(encoder.defaultVariantId,'qwen3vl_8b_int8_convrot');
  for(const component of bundle.components){
    assert.equal(component.variants.find(v=>v.id===component.defaultVariantId)?.presetCompatible,true);
    for(const variant of component.variants)assert.equal(variant.presetCompatible,true,`${component.id}: ${variant.filename}`);
  }
  for(const component of [model,encoder]){
    const bf16=component.variants.find(v=>v.label==='BF16');
    assert.ok(bf16);assert.match(bf16.note,/memory/i);
  }
  for(const variant of model.variants){
    const name=`QWEN\\${variant.filename}`;
    const result=createMetadataWorkflowDraft({metadata:{references:[{kind:'diffusion',name}]}});
    assert.equal(result.recipeId,bundle.id,variant.filename);
    assert.equal(result.modelName,name);
  }
});
