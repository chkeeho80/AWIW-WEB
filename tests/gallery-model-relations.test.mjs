import test from 'node:test';
import assert from 'node:assert/strict';
import { filterGenerationModelRelations as filter } from '../backend/gallery-model-relations.mjs';

const ref = (kind,name,extra={}) => ({reference:{kind,name,...extra},candidates:[],remote:null,status:'unresolved'});
const remote = (relation,versionId,fileId,type='LORA') => ({...relation,remote:{modelId:1,versionId,fileId,type,confidence:'resource'},status:'matched'});
const local = (relation,id,confidence='exact') => ({...relation,candidates:[{id,confidence}],status:confidence==='candidate'?'candidate':'matched'});
const hash = digit => digit.repeat(64);
const permutations = values => values.length ? values.flatMap((value,index) => permutations(values.filter((_,i)=>i!==index)).map(rest=>[value,...rest])) : [[]];

test('generation model roles remain visible without remote or local metadata',()=>{
  const items=['checkpoint','diffusion','lora','LoCon','LyCORIS'].map(kind=>ref(kind,kind+'.safetensors'));
  assert.deepEqual(filter(items),items);
});
test('support files never become generation cards from their extension or provider match',()=>{
  const roles=['vae','Text encoder','clip','CLIP Vision','ControlNet','Upscaler','embedding','TextualInversion','IPAdapter','motion_module'];
  const items=roles.map(kind=>remote(ref(kind,kind+'.safetensors'),11,12));
  items.push(remote(ref('checkpoint','base.safetensors'),11,12,'VAE'));
  assert.deepEqual(filter(items),[]);
});
test('user folder names are not treated as authoritative model roles',()=>{
  const items=[ref('lora','vae/style.safetensors'),remote(ref('model','text_encoders/model.safetensors'),11,12,'Checkpoint')];
  assert.deepEqual(filter(items),items);
});
test('generic references require an allowed provider type or a confirmed local model role',()=>{
  const unknown=ref('model','m.safetensors'),provider=remote(unknown,11,12,'Diffusion'),exact=local(unknown,'m'),weak=local(unknown,'m','candidate'),support=local(unknown,'vae');
  const models=[{id:'m',kind:'Diffusion',availability:'available'},{id:'vae',kind:'VAE',availability:'available'}];
  assert.deepEqual(filter([unknown,weak,support],{models}),[]);
  assert.deepEqual(filter([provider]),[provider]);
  assert.deepEqual(filter([exact],{models}),[exact]);
  assert.deepEqual(filter([exact],{models:[{id:'m',kind:'Diffusion',availability:'missing'}]}),[]);
});
test('display duplicates retain the original strongest relation and do not upgrade weak evidence',()=>{
  const checkpoint=remote(ref('checkpoint','base',{hash:'a'.repeat(10),algorithm:'AUTOV2'}),11,12,'Checkpoint');
  const base=local(remote(ref('model','KR2/base.safetensors',{hash:hash('a'),algorithm:'SHA256'}),11,12,'Checkpoint'),'base');
  const weak=local(ref('lora','KR2/style.safetensors'),'style','candidate');
  const exact=local(remote(ref('lora','KR2/style.safetensors',{hash:hash('b'),algorithm:'SHA256'}),21,22),'style');
  const input=[checkpoint,ref('vae','image_vae.safetensors'),weak,base,exact],before=structuredClone(input);
  const result=filter(input,{models:[{id:'base',kind:'Diffusion'},{id:'style',kind:'LoRA'}]});
  assert.deepEqual(result,[base,exact]);assert.equal(result[0],base);assert.equal(result[1],exact);assert.deepEqual(input,before);
});
test('provider, filename and full-hash references collapse through their shared identity in every order',()=>{
  const short=remote(ref('checkpoint','base',{hash:'a'.repeat(10),algorithm:'AutoV2'}),11,12,'Checkpoint');
  const filename=local(ref('diffusion','folder/base.safetensors'),'base','resource');
  const exact=local(remote(ref('diffusion','folder/base.safetensors',{hash:hash('a'),algorithm:'SHA256'}),11,12,'Checkpoint'),'base');
  exact.remote.confidence='exact';
  for(const input of permutations([short,filename,exact])){
    const before=structuredClone(input),result=filter(input);
    assert.deepEqual(result,[exact]);assert.equal(result[0],exact);assert.deepEqual(input,before);
    assert.deepEqual(filter(result),result);
  }
});
test('transitive duplicate grouping preserves different local assets and conflicting provider identities',()=>{
  const short=remote(ref('checkpoint','base',{hash:'a'.repeat(10),algorithm:'AutoV2'}),11,12,'Checkpoint');
  const filename=local(ref('diffusion','folder/base.safetensors'),'base','resource');
  const exact=local(remote(ref('diffusion','folder/base.safetensors',{hash:hash('a'),algorithm:'SHA256'}),11,12,'Checkpoint'),'base');
  const other=local(ref('diffusion','folder/base.safetensors'),'other','resource');
  for(const input of permutations([short,filename,exact,other])){
    const result=filter(input);
    assert.equal(result.length,2);assert.ok(result.includes(exact));assert.ok(result.includes(other));
  }
  const conflict=local(remote(ref('diffusion','folder/base.safetensors',{hash:hash('a'),algorithm:'SHA256'}),21,22,'Checkpoint'),'other');
  for(const input of permutations([short,exact,conflict])){
    const result=filter(input);
    assert.equal(result.length,2);assert.ok(result.includes(exact));assert.ok(result.includes(conflict));
  }
});
test('same names do not merge different versions, files, hashes or explicit folder paths',()=>{
  const pairs=[
    [remote(ref('lora','style'),11,12),remote(ref('lora','style'),21,22)],
    [remote(ref('lora','style'),11,12),remote(ref('lora','style'),11,13)],
    [remote(ref('lora','style',{hash:hash('a'),algorithm:'SHA256'}),11,12),remote(ref('lora','style',{hash:hash('b'),algorithm:'SHA256'}),11,12)],
    [ref('lora','folder-a/style.safetensors'),remote(ref('lora','folder-b/style.safetensors'),11,12)],
  ];
  for(const pair of pairs)assert.deepEqual(filter(pair),pair);
});
test('a name-only reference stays separate when two resource versions could fit',()=>{
  const items=[ref('lora','style'),remote(ref('lora','style'),11,12),remote(ref('lora','style'),21,22)];
  assert.deepEqual(filter(items),items);
});
test('a version-only reference is not silently assigned to one of two different files',()=>{
  const items=[remote(ref('lora','style'),11,null),remote(ref('lora','style'),11,12),remote(ref('lora','style'),11,13)];
  assert.deepEqual(filter(items),items);
  assert.deepEqual(filter([items[1],items[0],items[2]]),[items[1],items[0],items[2]]);
});
test('AIR and ID conflicts cannot be hidden by a shared confirmed local candidate',()=>{
  const a=local(ref('lora','style',{air:'urn:air:sdxl:lora:civitai:1@11+12.safetensors'}),'m');
  const b=local(ref('lora','style',{versionId:11,fileId:13}),'m');
  assert.deepEqual(filter([a,b]),[a,b]);
});
test('explicit short SHA-derived hashes cannot merge with a conflicting full hash',()=>{
  const a=remote(ref('checkpoint','base',{hash:'a'.repeat(10),algorithm:'AUTOV2'}),11,12,'Checkpoint');
  const b=remote(ref('checkpoint','base',{hash:hash('b'),algorithm:'SHA256'}),11,12,'Checkpoint');
  assert.deepEqual(filter([a,b]),[a,b]);
});

test('archive compatibility metadata collapses into its exact diffusion resource without altering evidence',()=>{
  const sha='78BBF8F4165EDA19CEA3CB06C78089221932A39E2EED8AF9DA741F942C47FFB3';
  const short=ref('checkpoint','krea2_turbo_bf16',{hash:sha.slice(0,10).toLowerCase(),algorithm:'AUTOV2'});
  const graph=ref('diffusion','KR2\\krea2_turbo_bf16.safetensors');
  const exact=local(ref('diffusion',graph.reference.name,{hash:sha,algorithm:'SHA256',hashes:[{algorithm:'AutoV2',digest:sha.slice(0,10)}]}),'krea2');
  for(const input of [[short,graph,exact],[exact,graph,short],[graph,short,exact]]){
    const before=structuredClone(input),result=filter(input);
    assert.deepEqual(result,[exact]);assert.equal(result[0],exact);assert.deepEqual(input,before);
  }
});

test('only explicit SHA-derived prefixes collapse into an unambiguous same-name full hash',()=>{
  const full=ref('diffusion','folder/base.safetensors',{hash:hash('a'),algorithm:'SHA256'});
  for(const [algorithm,length] of [['AutoV2',10],['SHA256_12',12]]){
    const short=ref('checkpoint','base',{hash:'a'.repeat(length),algorithm});
    assert.deepEqual(filter([short,full]),[full]);
  }
  for(const [algorithm,length] of [['',10],['AutoV1',8],['AutoV3',12],['CRC32',8]]){
    const short=ref('checkpoint','base',{hash:'a'.repeat(length),algorithm});
    assert.deepEqual(filter([short,full]),[short,full]);
  }
});

test('a short hash cannot bridge different full hashes sharing its prefix',()=>{
  const short=ref('checkpoint','base',{hash:'a'.repeat(10),algorithm:'AutoV2'});
  const a=local(ref('diffusion','base.safetensors',{hash:hash('a'),algorithm:'SHA256'}),'a');
  const b=local(ref('diffusion','base.safetensors',{hash:'a'.repeat(10)+'b'.repeat(54),algorithm:'SHA256'}),'b');
  for(const input of [[short,a,b],[b,short,a],[a,b,short]])assert.deepEqual(filter(input),input);
});

test('conflicting short identities cannot claim a full hash by reference order',()=>{
  const short=ref('checkpoint','base',{hash:'a'.repeat(10),algorithm:'AutoV2'});
  const a={...short,reference:{...short.reference,versionId:11}};
  const b={...short,reference:{...short.reference,versionId:12}};
  const full=ref('diffusion','base.safetensors',{hash:hash('a'),algorithm:'SHA256'});
  for(const input of [[a,b,full],[b,a,full],[full,a,b],[full,b,a]])assert.deepEqual(filter(input),input);
});

test('short hash deduplication respects names, explicit folders, model roles and conflicting IDs',()=>{
  const short=ref('checkpoint','base',{hash:'a'.repeat(10),algorithm:'AutoV2'});
  const full=ref('diffusion','base.safetensors',{hash:hash('a'),algorithm:'SHA256'});
  const pairs=[
    [short,{...full,reference:{...full.reference,name:'other.safetensors'}}],
    [{...short,reference:{...short.reference,name:'a/base'}},{...full,reference:{...full.reference,name:'b/base.safetensors'}}],
    [{...short,reference:{...short.reference,kind:'lora'}},full],
    [{...short,reference:{...short.reference,versionId:11}},{...full,reference:{...full.reference,versionId:12}}],
    [{...short,error:'Lookup failed'},full],
    [local(short,'other','resource'),local(full,'base')],
  ];
  for(const pair of pairs)assert.deepEqual(filter(pair),pair);
});
