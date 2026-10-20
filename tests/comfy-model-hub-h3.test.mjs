import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {readdir,appendFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {MODEL_HUB_CATALOG} from '../backend/comfy-model-hub-catalog.mjs';
import {createHubFixture} from './fixtures/model-hub.mjs';

const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='minimax-h3');
const refBundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='minimax-h3-ref2va');
const turboBundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='minimax-h3-fl2va-turbo');

test('H3 FL2VA Hub replaces v1.0 with the exact verified v1.2 adapter and its matching settings',()=>{
  assert.equal(turboBundle.components.length,1);
  const component=turboBundle.components[0],file=component.variants[0];
  assert.equal(component.required,true);assert.equal(component.role,'loras');
  assert.equal(component.variants.length,1);assert.equal(component.defaultVariantId,file.id);
  assert.equal(file.id,'minimax_h3_fl2v_turbo_4step_v1_2_768p');
  assert.equal(file.filename,'minimax_h3_fl2v_turbo_4step_v1.2_768p_comfyui_bf16.safetensors');
  assert.equal(file.path,file.filename);assert.equal(file.repo,'lightx2v/Minimax-h3-Turbo');
  assert.equal(file.revision,'2f015e66b37c585cea9dc4ae6f1850ea8788e742');
  assert.equal(file.sha256,'c8168ebc17bbacc4296103dda2fec1ba85b24392fa08cf2bfbcef0cff0dc3cc8');
  assert.equal(file.sizeBytes,1956193000);
  assert.equal(file.sourceUrl,`https://huggingface.co/${file.repo}/blob/${file.revision}/${file.path}`);
  assert.equal(file.presetCompatible,true);assert.equal(file.license,'apache-2.0');
  assert.match(file.note,/4 steps/);assert.match(file.note,/model weight 1, text weight 0/);
  assert.match(file.note,/Euler\/simple/);assert.match(file.note,/shifts 6\/3/);
  assert.ok(turboBundle.sources.some(source=>source.url==='https://huggingface.co/lightx2v/Minimax-h3-Turbo/discussions/52'));
  assert.ok(MODEL_HUB_CATALOG.bundles.flatMap(item=>item.components.flatMap(component=>component.variants))
    .every(file=>!/^minimax_h3_fl2v_turbo_.*v1\.0/.test(file.filename)),'No obsolete FL2VA v1.0 file remains offered');
});

test('Ref2VA single-video bundle keeps task-specific weights and the exact optional four-step adapter',()=>{
  assert.ok(refBundle);
  const primary=refBundle.components.find(item=>item.id==='primary').variants[0];
  const turbo=refBundle.components.find(item=>item.id==='turbo');
  assert.equal(primary.filename,'minimax_h3_ref2va_pruned_int8_convrot.safetensors');
  assert.equal(primary.sha256,'9255f52b6677845ad238f20dfaafa94727053694127ab7f255c048f0f9365779');
  assert.equal(turbo.required,false); assert.equal(turbo.role,'loras');
  assert.equal(turbo.variants[0].filename,'minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors');
  assert.equal(turbo.variants[0].sha256,'5b9ab5ade15d0775676d01a907268a69a1468dc6033b3b0d3ded5502f3ebb84c');
  assert.match(refBundle.summary,/single video in Video composer/);
  assert.match(turbo.variants[0].note,/Video composer/);
  assert.doesNotMatch(JSON.stringify(refBundle),/Director/);
  assert.match(turbo.variants[0].note,/shifts 12\/3/);
  assert.notEqual(turbo.variants[0].sha256,turboBundle.components[0].variants[0].sha256);
  assert.deepEqual(refBundle.components.filter(item=>['textEncoder','vae','videoDecoder','audioVae'].includes(item.id)),bundle.components.slice(1));
});

test('H3 v1.2 Hub review targets only the new LoRA without downloading base weights',async t=>{
  const component=turboBundle.components[0],file=component.variants[0],requests=[];
  const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[turboBundle]},fetchImpl:async url=>{
    requests.push(String(url));
    assert.equal(String(url),`https://huggingface.co/api/models/${file.repo}/revision/${file.revision}?blobs=true`);
    return Response.json({id:file.repo,sha:file.revision,gated:false,siblings:[{rfilename:file.path,lfs:{sha256:file.sha256,size:file.sizeBytes}}]});
  }}});
  await appendFile(path.join(fixture.root,'folder_paths.py'),'folder_names_and_paths["loras"] = ([os.path.join(models_dir, "loras")], supported_pt_extensions)\n');
  const review=await fixture.call('/review',{environmentId:'fixture',bundleId:turboBundle.id,files:[{componentId:component.id,variantId:component.defaultVariantId}]});
  assert.equal(requests.length,1);assert.equal(review.files.length,1);
  assert.equal(review.files[0].destination,path.join(fixture.root,'models/loras',file.filename));
  assert.equal(review.files[0].status,'download');assert.equal(review.downloadSize,file.sizeBytes);
  assert.deepEqual(await readdir(path.join(fixture.root,'models')),[]);
  assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
});

test('Hub recognizes installed v1.2 by identity and never substitutes the equal-size v1.0 file',async t=>{
  const localBundle=structuredClone(turboBundle),component=localBundle.components[0],file=component.variants[0];
  // Tiny payloads exercise real inventory hashing without creating a 2 GB test file.
  const payload=Buffer.from('new H3 adapter'),legacy=Buffer.from('old H3 adapter');
  file.sizeBytes=payload.length;file.sha256=createHash('sha256').update(payload).digest('hex');
  const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[localBundle]},fetchImpl:async()=>Response.json({id:file.repo,sha:file.revision,gated:false,siblings:[{rfilename:file.path,lfs:{sha256:file.sha256,size:file.sizeBytes}}]})}});
  await appendFile(path.join(fixture.root,'folder_paths.py'),'folder_names_and_paths["loras"] = ([os.path.join(models_dir, "loras")], supported_pt_extensions)\n');
  const folder=path.join(fixture.root,'models/loras');await mkdir(folder,{recursive:true});
  const oldPath=path.join(folder,'minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors');
  await writeFile(oldPath,legacy);
  const request={environmentId:'fixture',bundleId:localBundle.id,files:[{componentId:component.id,variantId:component.defaultVariantId}]};
  let checked=await fixture.call('/inventory/check',request);
  assert.equal(checked.bundle.components[0].variants[0].status,'missing');
  const newPath=path.join(folder,file.filename);await writeFile(newPath,payload);
  checked=await fixture.call('/inventory/check',request);
  assert.equal(checked.bundle.components[0].variants[0].status,'verified');
  assert.deepEqual(checked.bundle.components[0].variants[0].verifiedPaths,[newPath]);
  const review=await fixture.call('/review',request);
  assert.equal(review.files[0].status,'existing');assert.equal(review.files[0].destination,newPath);
  assert.equal(review.downloadSize,0);
  assert.deepEqual((await readdir(folder)).sort(),[path.basename(oldPath),file.filename].sort(),'Old user-owned files are preserved');
  assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
});

test('H3 catalog selects base FL2VA with an optional audio decoder and exposes upstream licensing',()=>{
  assert.equal(bundle.family,'h3'); assert.equal(bundle.role,'videoGeneration');
  assert.deepEqual(bundle.components.map(item=>[item.id,item.role,item.required]),[
    ['primary','diffusion_models',true],['textEncoder','text_encoders',true],['vae','vae',true],['videoDecoder','vae',false],['audioVae','vae',false],
  ]);
  const files=Object.fromEntries(bundle.components.map(item=>[item.id,item.variants.find(file=>file.id===item.defaultVariantId)]));
  assert.equal(files.primary.filename,'minimax_h3_fl2va_pruned_int8_convrot.safetensors');
  assert.ok(Object.entries(files).filter(([id])=>id!=='videoDecoder').every(([,file])=>file.repo==='Comfy-Org/MiniMax-H3'&&file.revision==='e5eb578a89295337b8ff433a035929ce0279e0b6'&&file.presetCompatible===true));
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
  const review=await fixture.call('/review',{environmentId:'fixture',bundleId:bundle.id,files:bundle.components.filter(item=>item.id!=='videoDecoder').map(item=>({componentId:item.id,variantId:item.defaultVariantId}))});
  assert.equal(review.files.length,4); assert.equal(requests.length,4);
  for(const file of review.files){assert.equal(file.status,'download');assert.equal(file.destination,path.join(fixture.root,'models',file.role,file.filename));}
  assert.equal(review.downloadSize,40073842159);
  assert.deepEqual(await readdir(path.join(fixture.root,'models')),[]);
  assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
});

test('Ref2VA Hub review places the optional acceleration adapter in LoRAs, separately from base model files',async t=>{
  const requests=[];
  const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[refBundle]},fetchImpl:async url=>{
    requests.push(String(url));
    return Response.json({id:'Comfy-Org/MiniMax-H3',sha:'e5eb578a89295337b8ff433a035929ce0279e0b6',gated:false,siblings:refBundle.components.flatMap(item=>item.variants).map(file=>({rfilename:file.path,lfs:{sha256:file.sha256,size:file.sizeBytes}}))});
  }}});
  await appendFile(path.join(fixture.root,'folder_paths.py'),'folder_names_and_paths["loras"] = ([os.path.join(models_dir, "loras")], supported_pt_extensions)\n');
  const shown=await fixture.call();
  assert.equal(shown.bundles[0].availability.requiredCount,3);
  assert.equal(requests.length,0);
  const review=await fixture.call('/review',{environmentId:'fixture',bundleId:refBundle.id,files:refBundle.components.filter(item=>item.id!=='videoDecoder').map(item=>({componentId:item.id,variantId:item.defaultVariantId}))});
  assert.equal(review.files.length,5);
  const adapter=review.files.find(file=>file.componentId==='turbo');
  assert.equal(adapter.role,'loras');
  assert.equal(adapter.destination,path.join(fixture.root,'models','loras','minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors'));
  assert.equal(review.files.find(file=>file.componentId==='primary').destination,path.join(fixture.root,'models','diffusion_models','minimax_h3_ref2va_pruned_int8_convrot.safetensors'));
  assert.ok(review.files.every(file=>file.status==='download'));
  assert.deepEqual(await readdir(path.join(fixture.root,'models')),[]);
  assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
});

test('Both H3 bundles offer only the pinned official LightVAE decoder as an optional fast restoration file',()=>{
  for(const current of [bundle,refBundle]){
    const component=current.components.find(item=>item.id==='videoDecoder'),file=component.variants[0];
    assert.equal(component.required,false);assert.equal(component.role,'vae');assert.equal(component.directory,'LightVAE');
    assert.equal(component.variants.length,1);assert.equal(component.defaultVariantId,file.id);
    assert.equal(file.filename,'lightvae-lite-h3-decoder-int8-convrot.safetensors');
    assert.equal(file.repo,'lightx2v/LightVAE');assert.equal(file.path,file.filename);
    assert.equal(file.revision,'4925ea978147b9de492d7a5fd4f9c6d1854ca1cc');
    assert.equal(file.sha256,'247de59ddd078d121ba9ba4bac1bcbf1285c2ce68304d9d78eaea3e5a947a7e8');
    assert.equal(file.sizeBytes,833732248);assert.equal(file.license,'apache-2.0');assert.equal(file.presetCompatible,true);
    assert.equal(file.sourceUrl,`https://huggingface.co/${file.repo}/blob/${file.revision}/${file.path}`);
    assert.match(file.note,/Requires ComfyUI 0\.41\.0 or later/);assert.match(file.note,/quality loss/);
    assert.match(file.note,/image and reference encoding continue to use the original H3 video VAE/);
    assert.equal(current.components.find(item=>item.id==='vae').required,true,'Full VAE stays required and separate from decoder');
    assert.equal(current.components.find(item=>item.id==='vae').defaultVariantId,'minimax_h3_video_vae_int8_convrot');
  }
});

for(const current of [bundle,refBundle])test(`${current.id}: targeted LightVAE review downloads only the decoder into the native VAE folder`,async t=>{
  const component=current.components.find(item=>item.id==='videoDecoder'),file=component.variants[0],requests=[];
  const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[current]},fetchImpl:async url=>{
    requests.push(String(url));
    assert.equal(String(url),`https://huggingface.co/api/models/${file.repo}/revision/${file.revision}?blobs=true`);
    return Response.json({id:file.repo,sha:file.revision,gated:false,siblings:[{rfilename:file.path,lfs:{sha256:file.sha256,size:file.sizeBytes}}]});
  }}});
  const shown=await fixture.call();assert.equal(shown.bundles[0].availability.requiredCount,3);
  const review=await fixture.call('/review',{environmentId:'fixture',bundleId:current.id,files:[{componentId:'videoDecoder',variantId:file.id}]});
  assert.equal(requests.length,1);assert.equal(review.files.length,1);assert.equal(review.downloadSize,file.sizeBytes);
  assert.equal(review.files[0].status,'download');assert.equal(review.files[0].role,'vae');
  assert.equal(review.files[0].destination,path.join(fixture.root,'models/vae/LightVAE',file.filename));
  assert.deepEqual(await readdir(path.join(fixture.root,'models')),[]);
  assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
});

test('Hub reuses a verified installed LightVAE without replacing the mandatory full VAE',async t=>{
  const localBundle=structuredClone(bundle),component=localBundle.components.find(item=>item.id==='videoDecoder'),file=component.variants[0];
  const payload=Buffer.from('official H3 LightVAE test fixture');
  file.sizeBytes=payload.length;file.sha256=createHash('sha256').update(payload).digest('hex');
  const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[localBundle]},fetchImpl:async()=>Response.json({id:file.repo,sha:file.revision,gated:false,siblings:[{rfilename:file.path,lfs:{sha256:file.sha256,size:file.sizeBytes}}]})}});
  const folder=path.join(fixture.root,'models/vae/LightVAE');await mkdir(folder,{recursive:true});
  const installed=path.join(folder,file.filename);await writeFile(installed,payload);
  const request={environmentId:'fixture',bundleId:localBundle.id,files:[{componentId:component.id,variantId:component.defaultVariantId}]};
  const checked=await fixture.call('/inventory/check',request);
  const decoder=checked.bundle.components.find(item=>item.id==='videoDecoder').variants[0];
  assert.equal(decoder.status,'verified');assert.deepEqual(decoder.verifiedPaths,[installed]);
  assert.equal(checked.bundle.components.find(item=>item.id==='vae').availabilityStatus,'missing');
  const review=await fixture.call('/review',request);
  assert.equal(review.files[0].status,'existing');assert.equal(review.files[0].destination,installed);assert.equal(review.downloadSize,0);
  assert.deepEqual((await fixture.call('/jobs')).jobs,[]);
});
