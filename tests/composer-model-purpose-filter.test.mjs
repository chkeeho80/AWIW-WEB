import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { createComposerModelPurposeFilter } from '../backend/composer-model-purpose-filter.mjs';
import { inspectModelStructure } from '../backend/model-structure.mjs';
import { lotusHeader, samHeader, upsamplerHeader } from './helpers/model-structure-fixtures.mjs';

const signature=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(':');
async function fixture(t){
  const temporary=await fs.realpath(tmpdir()),root=await fs.mkdtemp(path.join(temporary,'awiw-model-purpose-filter-'));
  t.after(async()=>{const relative=path.relative(temporary,root);assert.ok(relative&&!path.isAbsolute(relative)&&!relative.startsWith('..')&&path.basename(root).startsWith('awiw-model-purpose-filter-'));await fs.rm(root,{recursive:true,force:true});});
  const primary=path.join(root,'checkpoints'),extra=path.join(root,'extra');await fs.mkdir(primary);await fs.mkdir(extra);
  const proofs=[],bundles=[];
  const put=async(name,{purpose='music',bundleRole='musicGeneration',componentRole='checkpoints',folder=primary,index=true}={})=>{
    const filename=path.join(folder,...name.split('/')),bytes=Buffer.from(name+' model fixture '+purpose+bundleRole);
    await fs.mkdir(path.dirname(filename),{recursive:true});await fs.writeFile(filename,bytes);
    const sha256=createHash('sha256').update(bytes).digest('hex'),proof={path:filename,sha256,signature:signature(await fs.lstat(filename,{bigint:true})),sizeBytes:bytes.length,hashStatus:'ready'};
    if(index)proofs.push(proof);
    bundles.push({id:String(bundles.length),purposes:[purpose],role:bundleRole,components:[{id:'main',role:componentRole,variants:[{id:'one',sha256,sizeBytes:bytes.length}]}]});return proof;
  };
  const environment={id:'fixture',url:'http://127.0.0.1:8188/',root};let lookup;
  const options={getContext:async()=>({environment}),getLocalModels:async query=>{lookup=query;return proofs;},resolvePaths:async()=>({folders:{checkpoints:[{path:primary},{path:extra}],diffusion_models:[{path:primary}]}}),catalog:{bundles}};
  const run=(patch={},filter={})=>createComposerModelPurposeFilter({...options,...patch}).filter('fixture',{purpose:'image',role:'checkpoints',names:['image.safetensors','ace.safetensors','renamed-yue.pt','sam3.safetensors','unknown.safetensors'],bundleRoles:['generation'],...filter});
  return{root,primary,extra,proofs,bundles,put,run,options,environment,lookup:()=>lookup};
}

test('Composer excludes only verified incompatible purposes or operations and keeps generation models',async t=>{
  const f=await fixture(t);await f.put('image.safetensors',{purpose:'image',bundleRole:'generation'});await f.put('ace.safetensors');await f.put('renamed-yue.pt');await f.put('sam3.safetensors',{purpose:'image',bundleRole:'dependency'});
  assert.deepEqual(await f.run(),['image.safetensors','unknown.safetensors']);
  assert.ok(f.lookup().sha256s.length===4);assert.equal(f.lookup().sizeBytes,undefined,'No filename or size-only identity lookup.');
});

test('same names, unverified hashes and replaced bytes never exclude an unknown model',async t=>{
  const f=await fixture(t),ace=await f.put('ace.safetensors'),yue=await f.put('renamed-yue.pt');ace.hashStatus='idle';
  await fs.rename(yue.path,yue.path+'.old');await fs.writeFile(yue.path,Buffer.alloc(yue.sizeBytes,8));
  await f.put('sam3.safetensors',{purpose:'image',bundleRole:'dependency',index:false});
  assert.deepEqual(await f.run(),['image.safetensors','ace.safetensors','renamed-yue.pt','sam3.safetensors','unknown.safetensors']);
});

test('the same filename in multiple configured roots is ambiguous even if one file has proof',async t=>{
  const f=await fixture(t);await f.put('ace.safetensors');await f.put('ace.safetensors',{folder:f.extra,index:false,purpose:'image',bundleRole:'generation'});
  assert.ok((await f.run()).includes('ace.safetensors'));
});

test('a shared verified file remains offered when any published use matches the operation',async t=>{
  const f=await fixture(t),proof=await f.put('ace.safetensors');f.bundles.push({id:'shared',purposes:['image'],role:'generation',components:[{id:'main',role:'checkpoints',variants:[{id:'shared',sha256:proof.sha256,sizeBytes:proof.sizeBytes}]}]});
  assert.ok((await f.run()).includes('ace.safetensors'));
});

test('role and nested loader names resolve only against configured paths without basename guessing',async t=>{
  const f=await fixture(t);await f.put('nested/ace.safetensors');
  assert.deepEqual(await f.run({}, {role:'diffusion_models',names:['nested\\ace.safetensors','ace.safetensors','../nested/ace.safetensors']}),['ace.safetensors','../nested/ace.safetensors']);
});

test('an image encoder does not become a checkpoint merely because it was copied into that directory',async t=>{
  const f=await fixture(t);await f.put('encoder.safetensors',{purpose:'image',bundleRole:'generation',componentRole:'text_encoders'});
  assert.deepEqual(await f.run({}, {names:['encoder.safetensors']}),[]);
});

test('remote installations, missing context, inspection errors and failed identity lookup preserve inputs',async t=>{
  const f=await fixture(t);await f.put('ace.safetensors');
  for(const patch of [
    {getContext:async()=>({environment:{...f.environment,url:'https://example.com/'}})},
    {getContext:async()=>{throw new Error('No active context');}},
    {resolvePaths:async()=>{throw new Error('Cannot inspect paths');}},
    {getLocalModels:async()=>{throw new Error('Identity unavailable');}},
  ])assert.ok((await f.run(patch)).includes('ace.safetensors'));
});

test('cached family evidence uses the same Assets purpose classifier after checking the current exact file',async t=>{
  const f=await fixture(t),image=await f.put('custom.safetensors',{index:false});
  const family={...image,sha256:'',hash:'',hashStatus:'idle',group:'diffusion',family:'ANI',familySource:'tensor',availability:'available'};
  const getPurposeCandidates=async({names})=>{assert.deepEqual(names,['custom.safetensors']);return[family];};
  assert.deepEqual(await f.run({getPurposeCandidates},{purpose:'video',names:['custom.safetensors']}),[]);
  assert.deepEqual(await f.run({getPurposeCandidates},{purpose:'image',names:['custom.safetensors']}),['custom.safetensors']);
  family.familySource='unknown';assert.deepEqual(await f.run({getPurposeCandidates},{purpose:'video',names:['custom.safetensors']}),['custom.safetensors']);
  family.familySource='tensor';await fs.writeFile(image.path,Buffer.alloc(image.sizeBytes,18));
  assert.deepEqual(await f.run({getPurposeCandidates},{purpose:'video',names:['custom.safetensors']}),['custom.safetensors'],'Changed bytes cannot inherit cached family evidence.');
});

test('a shared catalog identity takes precedence over contradictory cached family evidence',async t=>{
  const f=await fixture(t),proof=await f.put('shared.safetensors',{purpose:'image',bundleRole:'generation'});
  f.bundles.push({id:'shared-video',purposes:['video'],role:'videoGeneration',components:[{id:'main',role:'checkpoints',variants:[{id:'one',sha256:proof.sha256,sizeBytes:proof.sizeBytes}]}]});
  assert.deepEqual(await f.run({getPurposeCandidates:async()=>[{...proof,group:'diffusion',family:'ANI',familySource:'tensor'}]},{purpose:'video',bundleRoles:['videoGeneration'],names:['shared.safetensors']}),['shared.safetensors']);
});

test('current structural evidence excludes processing, selection and upscale weights from generation without guessing renamed files',async t=>{
  const f=await fixture(t);
  for (const [header, purpose, bundleRoles] of [[lotusHeader(),'image',['generation']],[samHeader(),'image',['generation']],[upsamplerHeader(),'video',['videoGeneration']]]) {
    const proof=await f.put(`renamed-${purpose}-${bundleRoles[0]}.safetensors`,{index:false}), name=path.basename(proof.path);
    const candidate={...proof,sha256:'',hash:'',hashStatus:'idle',group:'diffusion',family:'OTHER',familySource:'unknown',availability:'available',modelStructure:inspectModelStructure(header)};
    const getPurposeCandidates=async()=>[candidate];
    assert.deepEqual(await f.run({getPurposeCandidates},{purpose,bundleRoles,names:[name]}),[]);
    const structure=candidate.modelStructure;candidate.modelStructure={...structure,evidence:structure.evidence.slice(1)};
    assert.deepEqual(await f.run({getPurposeCandidates},{purpose,bundleRoles,names:[name]}),[name],'Incomplete structure cannot remove an unknown input.');
    candidate.modelStructure=structure;await fs.writeFile(proof.path,Buffer.alloc(proof.sizeBytes,19));
    assert.deepEqual(await f.run({getPurposeCandidates},{purpose,bundleRoles,names:[name]}),[name],'Replaced bytes cannot inherit cached structure.');
  }
});

test('a shared published generation use remains available even when cached structure describes processing',async t=>{
  const f=await fixture(t),proof=await f.put('shared.safetensors',{purpose:'video',bundleRole:'videoGeneration'});
  assert.deepEqual(await f.run({getPurposeCandidates:async()=>[{...proof,modelStructure:inspectModelStructure(upsamplerHeader())}]},{purpose:'video',bundleRoles:['videoGeneration'],names:['shared.safetensors']}),['shared.safetensors']);
});
