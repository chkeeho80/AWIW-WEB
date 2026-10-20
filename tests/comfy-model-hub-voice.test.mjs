import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {attachVoiceHubAvailability} from '../backend/comfy-model-hub-voice.mjs';
import {VOICE_MODEL_DEFINITIONS,voiceModelFiles} from '../backend/voice-runtime.mjs';
import {hubBundleSummary} from '../backend/comfy-model-hub-projections.mjs';
import {createHubFixture} from './fixtures/model-hub.mjs';
import {MODEL_HUB_CATALOG} from '../backend/comfy-model-hub-catalog.mjs';

const definition=VOICE_MODEL_DEFINITIONS.find(item=>item.kind==='tts');
const root=path.resolve('voice-fixture'),modelPath=path.join(root,'external','models','tts',definition.directory),pythonPath=path.join(root,'external','python.exe');
function observed(patch={}) {return {modelId:definition.modelId,bundleId:definition.bundleId,modelReady:true,runtimeReady:true,ready:true,modelPath,modelRoot:path.dirname(modelPath),pythonPath,environmentId:'external',modelFiles:voiceModelFiles('tts').map(relativePath=>({relativePath,path:path.join(modelPath,...relativePath.split('/')),sizeBytes:120})),...patch};}
function bundle(status='missing') {return{id:definition.bundleId,name:'Qwen3-TTS',availabilityStatus:status,availability:{requiredCount:1,verifiedCount:0,foundCount:0,missingComponentIds:['config'],uncheckedComponentIds:[]},components:[{id:'config',role:'tts',variants:[{id:'official',path:'config.json',filename:'config.json',status}]}]};}
const context={environment:{id:'native'},folders:{tts:[{path:path.join(root,'native','models','tts')}]}};

test('Voice actual compatible installation is visible across environments without changing exact published-file status',()=>{
  const original=bundle(),result=attachVoiceHubAvailability(original,{tts:observed()},context,'2026-10-19T00:00:00Z');
  assert.equal(result.runtimeAvailability.ready,true);assert.equal(result.runtimeAvailability.inSelectedEnvironment,false);assert.equal(result.runtimeAvailability.modelPath,modelPath);
  assert.equal(result.availabilityStatus,'missing');assert.deepEqual(result.availability,original.availability);
  const file=result.components[0].variants[0];assert.equal(file.status,'missing');assert.equal(file.runtimePresence.path,path.join(modelPath,'config.json'));assert.equal(file.runtimePresence.present,true);assert.equal(file.runtimePresence.publishedIdentity,'not-checked');
  assert.equal(file.runtimePresence.sha256,undefined);assert.equal(original.runtimeAvailability,undefined);
});

test('runtime absence and an incomplete tokenizer cannot turn model availability into Voice readiness',()=>{
  const missingRuntime=attachVoiceHubAvailability(bundle(),{tts:observed({ready:false,runtimeReady:false,pythonPath:''})},context);
  assert.equal(missingRuntime.runtimeAvailability.ready,false);assert.equal(missingRuntime.runtimeAvailability.modelReady,true);assert.equal(missingRuntime.runtimeAvailability.status,'runtime-missing');
  const partial=observed();partial.modelFiles=partial.modelFiles.filter(file=>file.relativePath!=='speech_tokenizer/model.safetensors');
  const result=attachVoiceHubAvailability(bundle(),{tts:partial},context);assert.equal(result.runtimeAvailability.ready,false);assert.equal(result.runtimeAvailability.modelReady,false);
  const wrong=attachVoiceHubAvailability(bundle(),{tts:observed({modelId:'a-different-model'})},context);assert.equal(wrong.runtimeAvailability.ready,false);assert.equal(wrong.runtimeAvailability.status,'unknown');
});

test('malformed outside paths cannot masquerade as a complete compatible model file list',()=>{
  const partial=observed();partial.modelFiles=partial.modelFiles.map(file=>file.relativePath==='config.json'?{...file,path:path.join(root,'outside','config.json')}:file);
  const result=attachVoiceHubAvailability(bundle(),{tts:partial},context);assert.equal(result.runtimeAvailability.ready,false);assert.equal(result.runtimeAvailability.files.some(file=>file.relativePath==='config.json'),false);
});

test('Voice sharing configured extra folders counts as selected environment while file identity remains separate',()=>{
  const ctx={environment:{id:'native'},folders:{tts:[{path:path.dirname(modelPath)}]}};
  const result=attachVoiceHubAvailability(bundle('conflict'),{tts:observed()},ctx);assert.equal(result.runtimeAvailability.ready,true);assert.equal(result.runtimeAvailability.inSelectedEnvironment,true);assert.equal(result.availabilityStatus,'conflict');
  const summary=hubBundleSummary(result);assert.equal(summary.runtimeAvailability.ready,true);assert.equal(summary.runtimeAvailability.inSelectedEnvironment,true);assert.equal(summary.runtimeAvailability.modelPath,undefined);assert.equal(summary.runtimeAvailability.pythonPath,undefined);
});

test('ASR bundle identity is shared with Voice model definitions rather than confusing 06b with 0.6b',()=>{
  const asr=VOICE_MODEL_DEFINITIONS.find(item=>item.kind==='asr'),folder=path.join(root,'native','models','asr',asr.directory);
  const result=attachVoiceHubAvailability({id:asr.bundleId,components:[]},{asr:{...observed(),modelId:asr.modelId,bundleId:asr.bundleId,modelPath:folder,modelFiles:voiceModelFiles('asr').map(relativePath=>({relativePath,path:path.join(folder,relativePath),sizeBytes:40}))}},context);
  assert.equal(result.runtimeAvailability.modelId,'qwen3-asr-0.6b');assert.equal(result.runtimeAvailability.ready,true);
});

test('transcription summaries cannot shadow the complete inspected runtime in Hub',()=>{
  for(const kind of ['asr','whisper']) {
    const def=VOICE_MODEL_DEFINITIONS.find(item=>item.kind===kind),folder=path.join(root,'native','models','asr',def.directory);
    const entry={...observed(),modelId:def.modelId,modelPath:folder,modelFiles:voiceModelFiles(kind).map(relativePath=>({relativePath,path:path.join(folder,...relativePath.split('/')),sizeBytes:40})),models:[{id:def.modelId,ready:true,modelReady:true,runtimeReady:true}]};
    const result=attachVoiceHubAvailability({id:def.bundleId,components:[]},{[kind==='asr'?'stt':kind]:entry},context);
    assert.equal(result.runtimeAvailability.ready,true,kind);
    assert.equal(result.runtimeAvailability.files.length,voiceModelFiles(kind).length);
    entry.ready=false;entry.runtimeReady=false;entry.pythonPath='';
    assert.equal(attachVoiceHubAvailability({id:def.bundleId,components:[]},{[kind==='asr'?'stt':kind]:entry},context).runtimeAvailability.ready,false);
  }
});

test('Hub looks up current Voice inventory once per catalog and refreshes when the model becomes missing',async t=>{
  let calls=0,current=observed();
  const fixture=await createHubFixture(t,{serviceOptions:{getVoiceInventory:async()=>{calls++;return{tts:current};}}});
  fixture.catalog.bundles[0].id=definition.bundleId;
  const first=await fixture.call();assert.equal(calls,1);assert.equal(first.bundles[0].runtimeAvailability.ready,true);assert.equal(first.bundles[0].availabilityStatus,'missing');
  current=observed({ready:false,modelReady:false,modelPath:'',modelFiles:[]});
  const second=await fixture.call();assert.equal(calls,2);assert.equal(second.bundles[0].runtimeAvailability.ready,false);assert.equal(second.bundles[0].runtimeAvailability.status,'model-missing');assert.equal(fixture.calls.length,0);
});

test('Voice inspection failure does not erase exact Hub evidence or claim a model is ready',async t=>{
  const fixture=await createHubFixture(t,{serviceOptions:{getVoiceInventory:async()=>{throw new Error('Runtime read failed');}}});fixture.catalog.bundles[0].id=definition.bundleId;
  const result=await fixture.call();assert.equal(result.bundles[0].runtimeAvailability.status,'unknown');assert.equal(result.bundles[0].runtimeAvailability.ready,false);assert.equal(result.bundles[0].components[0].variants[0].status,'missing');
});

test('TTS alternatives use their own readiness rather than inheriting the default model',()=>{
  for(const id of ['qwen3-tts-0.6b-custom-voice','cosyvoice3-0.5b']){
    const def=VOICE_MODEL_DEFINITIONS.find(item=>item.modelId===id);assert.ok(def);
    const folder=path.join(root,'native','models','tts',def.directory),entry={...observed(),modelId:id,modelPath:folder,modelFiles:voiceModelFiles(def.kind).map(relativePath=>({relativePath,path:path.join(folder,...relativePath.split('/')),sizeBytes:100}))};
    const modelBundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id===def.bundleId);assert.ok(modelBundle);
    const installed=attachVoiceHubAvailability(modelBundle,{tts:observed(),ttsModels:[observed(),entry]},context);
    assert.equal(installed.runtimeAvailability.modelId,id);assert.equal(installed.runtimeAvailability.ready,true);
    const missing=attachVoiceHubAvailability(modelBundle,{tts:observed(),ttsModels:[observed(),{...entry,ready:false,modelReady:false,modelFiles:[]}]},context);
    assert.equal(missing.runtimeAvailability.ready,false);assert.equal(missing.runtimeAvailability.modelReady,false);
  }
});

for(const [id,count,total] of [['qwen3-tts-0.6b-custom-voice',11,2498383610],['cosyvoice3-0.5b',14,5427029152]]){
  test(`${id}: exact complete model tree uses the shared Hub review and publication flow`,async t=>{
    const modelBundle=MODEL_HUB_CATALOG.bundles.find(item=>item.id===id),specs=modelBundle.components.map(item=>item.variants[0]);
    assert.equal(specs.length,count);assert.equal(specs.reduce((n,item)=>n+item.sizeBytes,0),total);
    assert.ok(specs.every(item=>item.license==='apache-2.0'&&item.gated===false));
    const fixture=await createHubFixture(t,{serviceOptions:{catalog:{bundles:[modelBundle]},fetchImpl:async url=>{
      assert.equal(String(url),`https://huggingface.co/api/models/${specs[0].repo}/revision/${specs[0].revision}?blobs=true`);
      return Response.json({id:specs[0].repo,sha:specs[0].revision,gated:false,siblings:specs.map(item=>({rfilename:item.path,size:item.sizeBytes,...(item.gitBlobSha1?{blobId:item.gitBlobSha1}:{lfs:{sha256:item.sha256,size:item.sizeBytes}})}))});
    }}});
    const review=await fixture.call('/review',{environmentId:'fixture',bundleId:id,files:modelBundle.components.map(item=>({componentId:item.id,variantId:item.defaultVariantId}))});
    assert.equal(review.files.length,count);assert.equal(review.downloadSize,total);
    for(const file of review.files){const component=modelBundle.components.find(item=>item.id===file.componentId);assert.equal(file.destination,path.join(fixture.root,'models/tts',component.directory,file.filename));}
  });
}
