import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, lstat, rename } from 'node:fs/promises';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { after, test } from 'node:test';
import { inspectModel, MODEL_EXTENSIONS } from '../backend/metadata.mjs';

const directory = await mkdtemp(join(tmpdir(), 'awiw-metadata-test-'));
after(async () => {
  const target = resolve(directory);
  const inside = relative(resolve(tmpdir()), target);
  assert.ok(inside && !isAbsolute(inside) && !inside.startsWith('..') && basename(target).startsWith('awiw-metadata-test-'));
  await rm(target, { recursive: true, force: true });
});
let sequence = 0;
function tensor(start = 0, length = 2) { return { dtype: 'F16', shape: [length / 2], data_offsets: [start, start + length] }; }
async function fixture(header, bytes = 0, suffix = '.safetensors') {
  const encoded = Buffer.isBuffer(header) ? header : Buffer.from(typeof header === 'string' ? header : JSON.stringify(header));
  const prefix = Buffer.alloc(8); prefix.writeBigUInt64LE(BigInt(encoded.length));
  const path = join(directory, `fixture-${sequence++}${suffix}`);
  await writeFile(path, Buffer.concat([prefix, encoded, Buffer.alloc(bytes)]));
  return path;
}

test('six supported extensions; unknown bare filenames do not imply checkpoint or base', async () => {
  assert.deepEqual([...MODEL_EXTENSIONS], ['.safetensors', '.ckpt', '.pt', '.pth', '.bin', '.gguf']);
  for (const extension of MODEL_EXTENSIONS) {
    const path = extension === '.safetensors' ? await fixture({weight: tensor()}, 2) : join(directory, `not-read-unknown${extension}`);
    const result = await inspectModel(path);
    assert.equal(result.group, 'other'); assert.equal(result.base, 'Unknown'); assert.equal(result.metadataError, null);
  }
});

test('metadata and LoRA tensor evidence classify model and extract explicit trigger phrases', async () => {
  const path = await fixture({__metadata__: {ss_base_model_version: 'sdxl_base_v1-0', ss_network_module: 'networks.lora', trigger_words: '["moss-light","MOSS-LIGHT","forest tone"]', ss_tag_frequency: '{"dataset":{"not-a-trigger":100}}'}, 'lora_unet.layer.lora_down.weight': tensor()}, 2);
  const result = await inspectModel(path, {relativePath:'checkpoints/model.safetensors'});
  assert.equal(result.group, 'loras'); assert.equal(result.kind, 'LoRA'); assert.equal(result.base, 'SDXL');
  assert.deepEqual(result.triggerWords, ['moss-light','forest tone']); assert.equal(result.metadataError, null);
});

test('tensor evidence distinguishes checkpoint, diffusion, LoRA and unknown', async () => {
  const complete = await fixture({'model.diffusion_model.weight':tensor(0), 'cond_stage_model.weight':tensor(2), 'first_stage_model.weight':tensor(4)}, 6);
  assert.equal((await inspectModel(complete)).group, 'checkpoints');
  assert.equal((await inspectModel(await fixture({'double_blocks.0.weight':tensor()}, 2))).group, 'diffusion');
  assert.equal((await inspectModel(await fixture({'layer.lora_A.weight':tensor()}, 2))).group, 'loras');
  assert.equal((await inspectModel(await fixture({weight:tensor()}, 2))).group, 'other');
});

test('H3 paired projections supply tensor evidence and preserve declared metadata precedence', async () => {
  for (const prefix of ['', 'diffusion_model.', 'model.diffusion_model.']) {
    const file = await fixture({[prefix+'video_patch_proj.weight']:tensor(0),[prefix+'audio_patch_proj.weight']:tensor(2)},4);
    const result = await inspectModel(file);
    assert.equal(result.group,'diffusion'); assert.equal(result.base,'MiniMax H3');
    assert.equal(result.baseSource,'tensor'); assert.equal(result.baseConfidence,'inferred');
    assert.equal(result.metadataSummary.architecture,'MiniMax H3');
    assert.equal(result.metadataSummary.architectureSource,'tensor');
    assert.deepEqual(result.metadata,{});
  }
  const lone = await inspectModel(await fixture({'video_patch_proj.weight':tensor()},2));
  assert.equal(lone.group,'other'); assert.equal(lone.base,'Unknown');
  const mismatched = await inspectModel(await fixture({'model.diffusion_model.video_patch_proj.weight':tensor(0),'audio_patch_proj.weight':tensor(2)},4));
  assert.equal(mismatched.base,'Unknown');
  const declared = await inspectModel(await fixture({__metadata__:{base_model:'MiniMaxAI/MiniMax-H3'},'video_patch_proj.weight':tensor(0),'audio_patch_proj.weight':tensor(2)},4));
  assert.equal(declared.base,'MiniMax H3'); assert.equal(declared.baseSource,'embedded');
});

test('nearest named folder classifies opaque formats without deserializing them', async () => {
  const path = join(directory, 'absent.ckpt');
  assert.equal((await inspectModel(path, {relativePath:'loras/checkpoints/a.ckpt'})).group, 'checkpoints');
  assert.equal((await inspectModel(path, {relativePath:'diffusion_models/a.ckpt'})).group, 'diffusion');
  assert.equal((await inspectModel(path, {relativePath:'models\\loras\\a.ckpt'})).group, 'loras');
  assert.equal((await inspectModel(path, {relativePath:'vae/a.ckpt'})).kind, 'VAE');
});

test('declared base has priority; path hints are explicitly marked inferred', async () => {
  for (const [value, expected] of [['stable-diffusion-xl-v1-base/lora','SDXL'], ['flux.1-dev/lora','FLUX.1'], ['sd_v1','SD 1.x'], ['stable-diffusion-v1-5','SD 1.5'], ['sd3.5_large','SD 3.5'], ['unfamiliar-model','Unknown']]) {
    const result = await inspectModel(await fixture({__metadata__: {'modelspec.architecture':value}}));
    assert.equal(result.base, expected, value);
  }
  const hint = await inspectModel(await fixture({}), {relativePath:'SDXL/model.safetensors'});
  assert.equal(hint.base, 'SDXL'); assert.equal(hint.baseConfidence, 'inferred'); assert.equal(hint.baseSource, 'path'); assert.equal(hint.baseEvidence, 'SDXL');
  const declared = await inspectModel(await fixture({__metadata__:{base_model:'flux.1-dev'}}), {relativePath:'SDXL/model.safetensors'});
  assert.equal(declared.base, 'FLUX.1'); assert.equal(declared.baseConfidence, 'declared'); assert.equal(declared.baseSource, 'embedded');
});

test('malformed files return per-file metadata errors and retain folder classification', async () => {
  const invalid = [Buffer.from([0xff]), '{', '[]', '{"__metadata__":{"base_model":42}}', '{"x":{"dtype":"F16","shape":[1],"data_offsets":[0,2]},"x":{"dtype":"F16","shape":[1],"data_offsets":[0,2]}}'];
  for (const source of invalid) {
    const result = await inspectModel(await fixture(source), {relativePath:'loras/broken.safetensors'});
    assert.equal(result.group, 'loras'); assert.ok(result.metadataError); assert.deepEqual(result.metadata, {});
  }
  const badUtf8 = Buffer.from([0x7b,0x22,0xff,0x22,0x3a,0x30,0x7d]);
  assert.match((await inspectModel(await fixture(badUtf8))).metadataError, /UTF-8/);
  const results = await Promise.all([inspectModel(await fixture('{')), inspectModel(await fixture({__metadata__:{base_model:'sdxl'}}))]);
  assert.ok(results[0].metadataError); assert.equal(results[1].base, 'SDXL');
});

test('header bounds reject huge uint64 values and truncated headers before allocation', async () => {
  for (const size of [8n * 1024n * 1024n + 1n, (1n << 64n) - 1n, 100n]) {
    const path = join(directory, `length-${size}.safetensors`); const prefix = Buffer.alloc(8); prefix.writeBigUInt64LE(size); await writeFile(path, prefix);
    assert.ok((await inspectModel(path)).metadataError);
  }
  const path=join(directory,'short.safetensors'); await writeFile(path,Buffer.alloc(4));
  assert.ok((await inspectModel(path)).metadataError);
  assert.ok((await inspectModel(join(directory,'missing.safetensors'))).metadataError);
});

test('shape dtype and ranges reject truncation, gaps, overlaps, and surplus data', async () => {
  const cases = [
    [{x:{dtype:'BAD',shape:[1],data_offsets:[0,2]}},2],
    [{x:{dtype:'F16',shape:[-1],data_offsets:[0,2]}},2],
    [{x:{dtype:'F16',shape:[2],data_offsets:[0,2]}},2],
    [{x:tensor()},1],
    [{x:tensor(2)},4],
    [{x:tensor(),y:tensor()},2],
    [{x:tensor()},4],
  ];
  for (const [header, size] of cases) assert.ok((await inspectModel(await fixture(header,size))).metadataError);
  assert.equal((await inspectModel(await fixture({x:{dtype:'F4',shape:[2],data_offsets:[0,1]}},1))).metadataError,null);
  assert.equal((await inspectModel(await fixture({x:{dtype:'F32',shape:[],data_offsets:[0,4]}},4))).metadataError,null);
  assert.equal((await inspectModel(await fixture({x:{dtype:'F32',shape:[0],data_offsets:[0,0]}}))).metadataError,null);
});

test('metadata strings and trigger lists stay bounded and do not mutate prototypes', async () => {
  const metadata = Object.fromEntries(Array.from({length:160},(_,i)=>[`field_${i}`,'a'.repeat(6000)]));
  metadata.trigger_words = Array.from({length:100},(_,i)=>`word${i}`).join(',');
  metadata.ss_base_model_version='sdxl';
  const result=await inspectModel(await fixture({__metadata__:metadata}));
  assert.equal(result.metadataError,null); assert.equal(result.base,'SDXL');
  assert.ok(Object.keys(result.metadata).length<=128); assert.ok(Object.values(result.metadata).every(v=>v.length<=4096));
  assert.ok(Object.entries(result.metadata).reduce((n,[k,v])=>n+k.length+v.length,0)<=64*1024);
  assert.equal(result.triggerWords.length,64);
  const pollution=await inspectModel(await fixture('{"__metadata__":{"__proto__":"unsafe","constructor":"unsafe","name":"safe"}}'));
  assert.deepEqual(pollution.metadata,{name:'safe'}); assert.equal({}.unsafe,undefined);
});

test('expected signature binds metadata reads to the indexed descriptor identity', async () => {
  const path = await fixture({__metadata__: {base_model:'sdxl'}, weight:tensor()}, 2);
  const info = await lstat(path, {bigint:true});
  const expectedSignature = [info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].map(String).join(':');
  const matching = await inspectModel(path, {expectedSignature});
  assert.equal(matching.metadataError,null); assert.equal(matching.base,'SDXL');

  await rename(path, path + '.original');
  const replacement = await fixture({__metadata__: {base_model:'flux.1-dev',private_note:'must not be returned'}, weight:tensor()}, 2);
  await rename(replacement,path);
  const changed = await inspectModel(path, {relativePath:'loras/model.safetensors',expectedSignature});
  assert.match(changed.metadataError,/changed before reading/);
  assert.equal(changed.group,'loras'); assert.equal(changed.base,'Unknown');
  assert.deepEqual(changed.metadata,{}); assert.deepEqual(changed.triggerWords,[]);

  // A stale identity fails before reading/parsing even a corrupt replacement header.
  await writeFile(path,Buffer.alloc(8,0xff));
  const corrupt = await inspectModel(path,{expectedSignature});
  assert.match(corrupt.metadataError,/changed before reading/);
});

test('Civitai sidecars provide bounded human metadata without claiming a verified hash match', async () => {
  const file = await fixture({weight:tensor()}, 2);
  const sidecar = file.replace(/\.safetensors$/, '.civitai.info');
  await writeFile(sidecar, JSON.stringify({id:42, name:'Version two', baseModel:'Pony', trainedWords:['brush style'], description:'<p>Painted <strong>light</strong></p>', model:{id:7,name:'Brush model',type:'LORA',creator:{username:'artist'},tags:['art']}, files:[{id:9,name:basename(file),metadata:{fp:'fp16'},hashes:{SHA256:'A'.repeat(64),AutoV2:'A'.repeat(10)}}]}));
  const result = await inspectModel(file, {sourceRoot:directory});
  assert.equal(result.group,'loras'); assert.equal(result.base,'Pony'); assert.equal(result.baseSource,'civitai-sidecar'); assert.equal(result.baseConfidence,'declared');
  assert.equal(result.metadataSummary.title,'Brush model'); assert.equal(result.metadataSummary.version,'Version two'); assert.equal(result.metadataSummary.creator,'artist');
  assert.equal(result.metadataSummary.description,'Painted light'); assert.equal(result.metadataSummary.precision,'fp16');
  assert.deepEqual(result.triggerWords,['brush style']); assert.deepEqual(result.metadataSummary.tags,['art']);
  assert.equal(result.declaredHashes.length,2); assert.ok(result.declaredHashes.every(item=>item.source==='civitai-sidecar'));
  assert.equal(result.hash,undefined); assert.equal(result.hashes,undefined);
  assert.equal(result.metadataSources.find(item=>item.kind==='civitai-sidecar').status,'ready');
});

test('family hints refine a broad SDXL architecture and retain declared architecture evidence', async () => {
  const file = await fixture({__metadata__:{'modelspec.architecture':'stable-diffusion-xl-v1-base/lora'}});
  const result = await inspectModel(file,{relativePath:'loras/PONY/painting.safetensors'});
  assert.equal(result.base,'Pony'); assert.equal(result.baseSource,'path'); assert.equal(result.baseConfidence,'inferred'); assert.equal(result.baseEvidence,'PONY');
  assert.equal(result.metadataSummary.architecture,'stable-diffusion-xl-v1-base/lora');
  assert.equal(result.metadataSummary.baseModel,'stable-diffusion-xl-v1-base/lora');
  const other = await inspectModel(await fixture({__metadata__:{base_model:'flux.1-dev'}}),{relativePath:'loras/PONY/model.safetensors'});
  assert.equal(other.base,'FLUX.1'); assert.equal(other.baseConfidence,'declared');
});

test('local sidecar errors remain visible and do not discard embedded metadata', async () => {
  const file = await fixture({__metadata__:{base_model:'sdxl','modelspec.title':'Embedded title'}});
  const sidecar = file.replace(/\.safetensors$/, '.metadata.json');
  await writeFile(sidecar,'{"broken":');
  const invalid = await inspectModel(file);
  assert.equal(invalid.metadataSummary.title,'Embedded title'); assert.equal(invalid.base,'SDXL'); assert.equal(invalid.metadataError,null);
  assert.equal(invalid.metadataSources.find(item=>item.kind==='local-sidecar').status,'error');
  await writeFile(sidecar,' '.repeat(2*1024*1024+1));
  const oversized = await inspectModel(file);
  assert.match(oversized.metadataSources.find(item=>item.kind==='local-sidecar').error,/2 MiB/);
});

test('filename hints are visibly inferred and training-base hashes are not current-file hashes', async () => {
  const file = await fixture({__metadata__:{ss_new_sd_model_hash:'B'.repeat(64),ss_sd_model_hash:'12345678'}});
  const renamed = file.replace(/\.safetensors$/, '-flux.1-dev.safetensors'); await rename(file,renamed);
  const result = await inspectModel(renamed);
  assert.equal(result.base,'FLUX.1'); assert.equal(result.baseConfidence,'inferred'); assert.equal(result.baseSource,'filename');
  assert.deepEqual(result.declaredHashes,[]); assert.equal(result.metadata.ss_new_sd_model_hash,'B'.repeat(64));
});

test('generic embedded architecture does not mask an explicit recognized base field', async () => {
  const result = await inspectModel(await fixture({__metadata__:{'modelspec.architecture':'lora',ss_base_model_version:'sdxl_base_v1-0'}}));
  assert.equal(result.base,'SDXL'); assert.equal(result.baseSource,'embedded'); assert.equal(result.metadataSummary.architecture,'lora');
});

test('sidecar file hashes require a matching filename even when it contains only one file', async () => {
  const file=await fixture({});
  await writeFile(file.replace(/\.safetensors$/,'.civitai.info'),JSON.stringify({baseModel:'SDXL',model:{name:'Version metadata'},files:[{name:'different-model.safetensors',hashes:{SHA256:'A'.repeat(64)},metadata:{fp:'fp16'}}]}));
  const result=await inspectModel(file);
  assert.equal(result.metadataSummary.title,'Version metadata');assert.deepEqual(result.declaredHashes,[]);assert.equal(result.metadataSummary.precision,'');
});

test('sidecar descriptor replacement is rejected before replacement metadata is read',async()=>{
  const file=await fixture({});const sidecar=file.replace(/\.safetensors$/,'.civitai.info');
  await writeFile(sidecar,JSON.stringify({model:{name:'Original'}}));
  const original=fs.open;
  fs.open=async(candidate,...options)=>{
    if(resolve(candidate)===resolve(sidecar)){
      await rename(sidecar,`${sidecar}.original`);
      await writeFile(sidecar,JSON.stringify({model:{name:'Replacement must not appear'},baseModel:'Pony'}));
    }
    return original(candidate,...options);
  };
  try{
    const result=await inspectModel(file,{sourceRoot:directory});
    assert.equal(result.metadataSummary.title,'');assert.equal(result.base,'Unknown');
    assert.match(result.metadataSources.find(item=>item.kind==='civitai-sidecar').error,/changed before reading/);
  }finally{fs.open=original;}
});
