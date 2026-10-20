import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createVoiceModelAssets } from '../backend/voice-model-assets.mjs';
import { VOICE_MODEL_DEFINITIONS, voiceModelFiles, classifyVoiceModelFile } from '../backend/voice-model-catalog.mjs';
import { VOICE_MODEL_DEFINITIONS as runtimeDefinitions, voiceModelFiles as runtimeFiles } from '../backend/voice-runtime.mjs';
import { MODEL_HUB_CATALOG } from '../backend/comfy-model-hub-catalog.mjs';

async function fixture(t) {
  const root=await fs.mkdtemp(path.join(tmpdir(),'awiw-voice-model-assets-'));
  t.after(async()=>{assert.equal(path.dirname(root),path.resolve(tmpdir())); assert.ok(path.basename(root).startsWith('awiw-voice-model-assets-')); await fs.rm(root,{recursive:true,force:true});});
  const rows=[],sources=[{id:'source',path:root}];
  const library={listSources:()=>sources,listModels:({offset,limit})=>({items:rows.slice(offset,offset+limit),total:rows.length})};
  async function file(directory,relativePath,indexed=true) { const filename=path.join(root,directory,...relativePath.split('/')); await fs.mkdir(path.dirname(filename),{recursive:true}); await fs.writeFile(filename,'test'); if(indexed) {const classified=classifyVoiceModelFile(filename); rows.push({id:'file-'+rows.length,path:filename,availability:'available',domain:'voice',voicePackage:{modelId:classified.modelId,path:classified.packagePath,relativePath:classified.relativePath,role:classified.role}});} return filename; }
  return{root,rows,sources,library,file};
}
test('runtime and Hub expose the same canonical package definitions and exact file manifests',()=>{
  assert.equal(runtimeDefinitions,VOICE_MODEL_DEFINITIONS); assert.equal(runtimeFiles,voiceModelFiles);
  for(const definition of VOICE_MODEL_DEFINITIONS){ const bundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id===definition.bundleId); assert.ok(bundle,definition.bundleId); const files=bundle.components.flatMap(component=>component.variants.map(variant=>variant.path)); assert.deepEqual(new Set(files),new Set(voiceModelFiles(definition.kind))); }
});
test('partial weights and tokenizer are one package; file count alone never claims compatibility/readiness',async t=>{
  const f=await fixture(t),directory='Qwen3-TTS-12Hz-1.7B-CustomVoice';
  await f.file(directory,'model.safetensors'); await f.file(directory,'speech_tokenizer/model.safetensors');
  const result=await createVoiceModelAssets({library:f.library}).list();
  assert.equal(result.total,1); const item=result.items[0]; assert.equal(item.id,'qwen3-tts-custom-voice'); assert.equal(item.ready,false); assert.equal(item.modelReady,false); assert.equal(item.presentCount,2);
  assert.equal(item.files.find(file=>file.path==='model.safetensors').role,'model'); assert.equal(item.files.find(file=>file.path==='speech_tokenizer/model.safetensors').role,'tokenizer');
});
test('config-only partial downloads are visible, and absent models do not produce placeholders',async t=>{
  const f=await fixture(t); await f.file('Qwen3-ASR-0.6B','config.json',false);
  const result=await createVoiceModelAssets({library:f.library}).list();
  assert.equal(result.total,1); assert.equal(result.items[0].modelId,'qwen3-asr-0.6b'); assert.equal(result.items[0].presentCount,1); assert.equal(result.items[0].ready,false);
});
test('compatible full bundles use runtime readiness and retain multiple local locations',async t=>{
  const f=await fixture(t),definition=VOICE_MODEL_DEFINITIONS.find(item=>item.kind==='asr');
  for(const relative of voiceModelFiles('asr'))await f.file(definition.directory,relative,false);
  const selected=path.join(f.root,definition.directory);
  const second=path.join(f.root,'backup',definition.directory); await fs.mkdir(second,{recursive:true});
  f.rows.push({id:'retained',path:path.join(second,'model.safetensors'),availability:'missing',voicePackage:{modelId:definition.modelId,path:second}});
  const state={modelId:definition.modelId,modelPath:selected,modelReady:true,runtimeReady:false,ready:false,reason:'Set up the local Voice runtime.',locations:[{modelPath:selected,compatible:true}]};
  const service=createVoiceModelAssets({library:f.library,getInventory:async()=>({asr:state})});
  let result=await service.list(); assert.equal(result.total,1); assert.equal(result.items[0].locations.length,2); assert.equal(result.items[0].modelReady,true); assert.equal(result.items[0].ready,false);
  state.runtimeReady=true; state.ready=true; result=await service.list(); assert.equal(result.items[0].ready,true); assert.equal(result.items[0].path,selected);
  await fs.unlink(path.join(selected,'model.safetensors')); result=await service.list(); assert.equal(result.items[0].modelReady,false); assert.equal(result.items[0].ready,false,'A stale ready inventory cannot override a missing file.');
});
test('missing retained bundles stay inspectable and inventory failures cannot label them ready',async t=>{
  const f=await fixture(t),directory='Fun-CosyVoice3-0.5B-2512',filename=await f.file(directory,'llm.pt'); await fs.unlink(filename);
  const result=await createVoiceModelAssets({library:f.library,getInventory:async()=>{throw new Error('Inspection failed');}}).list();
  assert.equal(result.total,1); assert.equal(result.items[0].presentCount,0); assert.equal(result.items[0].ready,false); assert.equal(result.items[0].reason,'Inspection failed');
});
