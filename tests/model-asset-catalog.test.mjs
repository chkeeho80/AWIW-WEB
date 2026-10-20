import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { createModelAssetCatalog } from '../backend/model-asset-catalog.mjs';
import { createLibrary } from '../backend/library.mjs';
import { MODEL_HUB_CATALOG } from '../backend/comfy-model-hub-catalog.mjs';

const root=path.resolve('fixture-models'),localRoot=path.resolve('fixture-local-ai');
const hash=MODEL_HUB_CATALOG.bundles.find(item=>item.id==='ace-step-1.5').components[0].variants[0].sha256;
function fixture(t,{catalog,cacheMs=1500}={}) {
  const rows=[
    {id:'image',name:'Image',file:'image.safetensors',group:'checkpoints',family:'XL',familySource:'metadata',modifiedAt:'2026-01-01'},
    {id:'video',name:'Video',file:'video.safetensors',group:'diffusion',family:'H3',familySource:'tensor',modifiedAt:'2026-01-02'},
    {id:'music',name:'Music',file:'renamed.safetensors',group:'checkpoints',family:'OTHER',hashStatus:'ready',hash,modifiedAt:'2026-01-03'},
    {id:'unknown',name:'Unknown',file:'llm.pt',group:'other',family:'OTHER',availability:'missing',modifiedAt:'2026-01-04'},
    {id:'voice-weight',name:'llm',file:'llm.pt',path:path.join(root,'cosy','llm.pt'),group:'other',family:'OTHER',domain:'voice',voicePackage:{modelId:'cosyvoice3-0.5b',path:path.join(root,'cosy')},modifiedAt:'2026-01-05'},
    {id:'encoder',name:'Encoder',file:'encoder.safetensors',group:'other',family:'OTHER',componentKind:'text-encoder',modifiedAt:'2026-01-06'},
  ].map(item=>({sourceId:'registered',folder:'',extension:path.extname(item.file),kind:'MODEL',sizeBytes:50,availability:'available',base:'',componentKind:'',path:path.join(root,item.file),metadataSummary:{},...item}));
  const voices={items:[{id:'cosyvoice3-0.5b',modelId:'cosyvoice3-0.5b',bundleId:'cosyvoice3-0.5b',label:'CosyVoice3',role:'tts',path:path.join(root,'cosy'),ready:false,modelReady:true,runtimeReady:false,presentCount:1,requiredCount:1,sizeBytes:50,files:[{path:'llm.pt',role:'model',present:true,sizeBytes:50}]}]};
  const locals={items:[{id:'qwen3-8b',modelId:'qwen3-8b',label:'Qwen3 8B',family:'Qwen3',sourceId:'local-ai-runtime',path:localRoot,modelReady:true,runtimeReady:true,ready:true,files:[{path:'qwen3-8b.gguf',absolutePath:path.join(localRoot,'qwen3-8b.gguf'),role:'model',present:true,sizeBytes:100}],manageRoute:'#composer/prompt'}],sources:[{id:'local-ai-runtime',name:'Local AI',path:localRoot,status:'ready',managed:true,readOnly:true,modelCount:1}]};
  let listener,voiceCalls=0,localCalls=0,summaryCalls=0,reads=[],time=0;
  const library={
    subscribe(fn){listener=fn;return()=>{listener=null;};},
    listSources:()=>[{id:'registered',name:'Registered',path:root,status:'ready',modelCount:rows.length}],
    listModels(query){let items=rows;if(query.q)items=items.filter(item=>item.name.toLowerCase().includes(query.q.toLowerCase()));if(query.metadata==='synced')items=items.filter(item=>item.id==='music');if(query.metadata==='missing')items=items.filter(item=>item.id!=='music');return{items:items.slice(query.offset,query.offset+query.limit),total:items.length};},
  };
  const modelQueries={read(id){reads.push(id);const row=rows.find(item=>item.id===id);if(!row)throw Object.assign(new Error('Not found'),{statusCode:404});return{...row,metadata:{huge:'full detail only'}};},decorateSummaries(items){summaryCalls++;return items.map(item=>({...item,summary:true}));}};
  const service=createModelAssetCatalog({library,modelQueries,catalog,cacheMs,clock:()=>time,getVoicePackages:async()=>{voiceCalls++;return voices;},getLocalAiPackages:async()=>{localCalls++;return locals;}});
  t.after(()=>service.close());
  return {service,rows,voices,locals,emit(){listener?.();},advance(){time+=2000;},counts:()=>({voiceCalls,localCalls,summaryCalls,reads})};
}

test('one logical model catalog merges music, voice and local AI without duplicate internal weights',async t=>{
  const f=fixture(t),value=await f.service.list();
  assert.equal(value.total,7);assert.equal(value.items.some(item=>item.id==='voice-weight'),false);
  for(const[id,purpose]of[['image','image'],['video','video'],['music','music'],['unknown','unknown'],['package:voice:cosyvoice3-0.5b','voice'],['package:local-ai:qwen3-8b','local-ai']])assert.deepEqual(value.items.find(item=>item.id===id).purposes,[purpose]);
  assert.equal(value.facets.total,7);assert.equal(value.facets.purposes.find(item=>item.id==='voice').count,1);
  const sources=await f.service.sources();assert.equal(sources.items.find(item=>item.id==='registered').modelCount,6);assert.equal(sources.items.find(item=>item.id==='local-ai-runtime').readOnly,true);
  assert.equal(value.facets.folders.reduce((total,item)=>total+item.count,0),7);
});

test('raw Voice file routes resolve the package while retaining original ID and file actions remain file-only',async t=>{
  const f=fixture(t),value=await f.service.read('voice-weight');
  assert.equal(value.id,'voice-weight');assert.equal(value.packageId,'package:voice:cosyvoice3-0.5b');assert.equal(value.requestedFileId,'voice-weight');assert.equal(value.package.files[0].assetId,'voice-weight');assert.equal(value.package.modelReady,true);assert.equal(value.package.runtimeReady,false);assert.equal(value.capabilities.fileActions,false);assert.equal(value.capabilities.selectable,false);
  const file=await f.service.read('music');assert.equal(file.id,'music');assert.equal(file.hash,hash);assert.equal(file.capabilities.fileActions,true);assert.equal(file.metadata.huge,'full detail only');
  assert.deepEqual(f.rows.find(item=>item.id==='voice-weight').voicePackage,{modelId:'cosyvoice3-0.5b',path:path.join(root,'cosy')});
});

test('common purpose, missing-file, type, family and source filters apply before pagination',async t=>{
  const f=fixture(t);
  const music=await f.service.list({purpose:'music',scope:'models',group:'checkpoints',limit:1});
  assert.deepEqual(music.items.map(item=>item.id),['music'],'An unknown family cannot change a known checkpoint type.');
  assert.equal(music.items[0].family,'OTHER');assert.equal(music.facets.groups.find(item=>item.id==='checkpoints').count,1);assert.equal(music.facets.groups.find(item=>item.id==='other').count,0);
  assert.equal((await f.service.list({purpose:'music',group:'other'})).total,0);
  assert.equal((await f.service.list({purpose:'voice',status:'available'})).total,1);
  assert.equal((await f.service.list({status:'missing'})).items[0].id,'unknown');
  assert.equal((await f.service.list({family:'H3'})).items[0].id,'video');
  assert.equal((await f.service.list({scope:'components'})).total,1);
  assert.equal((await f.service.list({scope:'models'})).total,6);
  const value=await f.service.list({sourceId:'local-ai-runtime'});assert.equal(value.total,1);assert.equal(value.facets.purposes.find(item=>item.id==='local-ai').count,1);
  const sources=await f.service.sources({purpose:'voice'});assert.equal(sources.items.length,1);assert.equal(sources.items[0].modelCount,1);
});

test('list and source calls coalesce inventories and decorate only the displayed summary page',async t=>{
  const f=fixture(t);
  const [page]=await Promise.all([f.service.list({sort:'name',offset:2,limit:1}),f.service.sources()]);
  assert.equal(page.items.length,1);assert.equal(page.items[0].summary,true);assert.deepEqual(f.counts(),{voiceCalls:1,localCalls:1,summaryCalls:1,reads:[]});
  f.emit();await f.service.sources();assert.equal(f.counts().voiceCalls,2);
  f.advance();await f.service.sources();assert.equal(f.counts().voiceCalls,3);
});

test('provider query and metadata matching use the existing indexed query rather than full record decoration',async t=>{
  const f=fixture(t);assert.deepEqual((await f.service.list({q:'Music',metadata:'synced'})).items.map(item=>item.id),['music']);
  assert.equal((await f.service.list({q:'Cosy'})).items[0].entryType,'package');
  assert.deepEqual(f.counts().reads,[]);
});

test('new catalog purposes appear in facets and filters with the unchanged common service',async t=>{
  const customHash='c'.repeat(64),catalog={purposes:[{id:'spatial',label:'Spatial'}],bundles:[{id:'space',purposes:['spatial'],components:[{id:'main',variants:[{id:'one',sha256:customHash}]}]}]};
  const f=fixture(t,{catalog});f.rows.push({...f.rows[0],id:'space',name:'Space',hashStatus:'ready',hash:customHash});
  const value=await f.service.list({purpose:'spatial'});assert.equal(value.total,1);assert.equal(value.items[0].id,'space');assert.equal(value.facets.purposes.find(item=>item.id==='spatial').count,1);
});

test('invalid filters and unknown package IDs fail explicitly without changing original file records',async t=>{
  const f=fixture(t),before=structuredClone(f.rows);
  for(const query of [{purpose:'not-supported'},{limit:0},{offset:-1},{folder:'../outside'},{metadata:'bad'}])await assert.rejects(f.service.list(query),{statusCode:400});
  await assert.rejects(f.service.read('package:voice:no-model'),{statusCode:404});assert.deepEqual(f.rows,before);
});

test('source projection respects real library scope while preserving empty main folders and logical package sources',async t=>{
  const temporary=await fs.mkdtemp(path.join(tmpdir(),'awiw-model-source-scope-'));
  const library=await createLibrary({dataDir:path.join(temporary,'data')});
  let service;
  t.after(async()=>{
    service?.close();await library.close();
    const relative=path.relative(path.resolve(tmpdir()),path.resolve(temporary));
    assert.ok(relative&&!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&path.basename(temporary).startsWith('awiw-model-source-scope-'));
    await fs.rm(temporary,{recursive:true,force:true});
  });
  const roots={};
  for(const name of ['mixed','components','empty-component','empty-main','voice']){
    roots[name]=path.join(temporary,name);await fs.mkdir(roots[name]);
  }
  await fs.mkdir(path.join(roots.mixed,'checkpoints'));await fs.mkdir(path.join(roots.mixed,'text_encoders'));
  async function weight(filename){
    const header=Buffer.from(JSON.stringify({__metadata__:{},weight:{dtype:'F16',shape:[1],data_offsets:[0,2]}}));
    const length=Buffer.alloc(8);length.writeBigUInt64LE(BigInt(header.length));
    await fs.writeFile(filename,Buffer.concat([length,header,Buffer.alloc(2)]));
  }
  await weight(path.join(roots.mixed,'checkpoints','image.safetensors'));
  await weight(path.join(roots.mixed,'text_encoders','encoder.safetensors'));
  await weight(path.join(roots.components,'vae.safetensors'));
  const registered={};
  for(const[name,folder]of Object.entries(roots))registered[name]=await library.addSource(folder);
  library.setComponentRoot(registered.mixed.id,path.join(roots.mixed,'text_encoders'),'text-encoder');
  for(const name of ['components','empty-component','voice'])library.setComponentRoot(registered[name].id,roots[name],'vae');
  for(const source of Object.values(registered)){await library.scanSource(source.id);await library.waitForScan(source.id);}
  const local={id:'local-runtime',name:'Local AI',path:path.join(temporary,'local-ai'),managed:true,readOnly:true};
  const emptyLocal={id:'empty-local-runtime',name:'Empty local AI',path:path.join(temporary,'empty-local-ai'),managed:true,readOnly:true};
  service=createModelAssetCatalog({library,modelQueries:{read:id=>library.getModel(id)},
    getVoicePackages:async()=>({items:[{modelId:'cosyvoice3-0.5b',label:'Voice',path:roots.voice,files:[],modelReady:true,runtimeReady:true}]}),
    getLocalAiPackages:async()=>({sources:[local,emptyLocal],items:[{modelId:'local-model',label:'Local model',sourceId:local.id,path:local.path,files:[],modelReady:true,runtimeReady:true}]})});
  const ids=value=>value.items.map(source=>source.id).sort();
  assert.deepEqual(ids(await service.sources({scope:'models'})),[registered.mixed.id,registered['empty-main'].id,registered.voice.id,local.id].sort());
  assert.deepEqual(ids(await service.sources({scope:'components'})),[registered.mixed.id,registered.components.id].sort());
  assert.deepEqual(ids(await service.sources({scope:'all'})),[...Object.values(registered).map(source=>source.id),local.id,emptyLocal.id].sort());
  assert.deepEqual(ids(await service.sources({scope:'models',purpose:'voice'})),[registered.voice.id]);
  assert.deepEqual(ids(await service.sources({scope:'models',purpose:'local-ai'})),[local.id]);
  assert.equal((await service.sources({scope:'models',purpose:'video'})).items.length,0);
  const main=await service.sources({scope:'models'});
  assert.equal(main.items.find(source=>source.id===registered.mixed.id).modelCount,1);
  assert.equal(main.items.find(source=>source.id===registered['empty-main'].id).modelCount,0);
  assert.equal(main.items.find(source=>source.id===local.id).readOnly,true);
  assert.equal(library.listSources().length,5,'Projection never registers or removes sources.');
  assert.equal(library.listModels().total,3,'Projection never changes indexed files.');
});
