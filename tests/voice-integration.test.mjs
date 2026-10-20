import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createPromptsService } from '../backend/prompts.mjs';
import { createVoiceTranscriptSaver, voiceAudioGeneration } from '../backend/voice-assets.mjs';
import { createComposerWorksService } from '../backend/composer-works.mjs';
import { categories } from '../src/shell-navigation.js';
import catalog from '../resources/model-hub/catalog.json' with {type:'json'};
import { describeSavedWork } from '../src/composer-work-summary.js';

test('Voice transcript saves a closed manual Voice work and preserves Prompt content and existing work edits',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'awiw-voice-assets-'));
  const prompts=await createPromptsService({dataDir:directory}),owners=[];
  const open=async()=>{const owner=await createComposerWorksService({dataDir:directory});owners.push(owner);return owner;};
  let works=await open();
  t.after(async()=>{await prompts.close();for(const owner of owners)await owner.close();await rm(directory,{recursive:true,force:true});});
  const read=()=>prompts.handle({method:'GET',path:'/api/prompts/state'});
  const before=(await read()).data;
  before.state.draft.title='Existing unsent authoring';
  await prompts.handle({method:'PUT',path:'/api/prompts/state',body:before});
  const promptBefore=(await read()).data;
  const existing={id:'existing-voice',title:'Keep existing draft',snapshot:{mode:'tts',draft:{text:'Unsent voice writing'}},updatedAt:'2026-10-18T00:00:00.000Z'};
  await works.handle({method:'PUT',path:'/api/composer/works/voice',body:{revision:0,state:{items:[existing],openIds:[existing.id],activeId:existing.id}}});
  let save=createVoiceTranscriptSaver({composerWorks:works});
  const input={runId:'run-1',title:'한국어 받아쓰기',text:'안녕하세요. 이 문장은 저장한 뒤 음성으로 다시 사용할 수 있어요.',language:'Korean',settings:{modelId:'qwen3-asr-0.6b',language:'Auto'},source:{id:'source-1',revision:'a'.repeat(64),url:'/api/voice/sources/source-1/file'}};
  const [result,repeated]=await Promise.all([save(input),save(input)]);
  assert.deepEqual(result,repeated);assert.equal(result.type,'voice-work');assert.equal(result.route,'#composer/voice');assert.equal(result.assetId,undefined);
  let collection=(await works.handle({method:'GET',path:'/api/composer/works/voice'})).data;
  const item=collection.state.items.find(row=>row.id===result.workId);
  assert.equal(collection.state.items.length,2);assert.deepEqual(collection.state.openIds,[existing.id]);assert.equal(collection.state.activeId,existing.id);
  assert.deepEqual(collection.state.items.find(row=>row.id===existing.id),existing);
  assert.equal(item.saveKind,'manual');assert.ok(item.savedAt);assert.equal(item.snapshot.mode,'stt');assert.equal(item.snapshot.transcript,input.text);assert.equal(item.snapshot.draft.text,input.text);assert.equal(item.snapshot.draft.model,'qwen3-tts-custom-voice');
  assert.equal(item.snapshot.draft.sttModel,input.settings.modelId);assert.deepEqual(item.snapshot.source,{id:input.source.id,name:'',url:input.source.url,revision:input.source.revision});assert.deepEqual(item.snapshot.jobIds,['run-1']);assert.equal(item.snapshot.transcripts['run-1'].text,input.text);
  item.snapshot.transcript='Later user edit must survive a lost save reply.';
  await works.handle({method:'PUT',path:'/api/composer/works/voice',body:collection});
  await works.close();works=await open();save=createVoiceTranscriptSaver({composerWorks:works});await save(input);
  collection=(await works.handle({method:'GET',path:'/api/composer/works/voice'})).data;
  assert.equal(collection.state.items.length,2);assert.equal(collection.state.items.find(row=>row.id===result.workId).snapshot.transcript,item.snapshot.transcript);
  assert.deepEqual((await read()).data,promptBefore);
});

test('Voice transcript publication does not resurrect a deleted work',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'awiw-voice-work-delete-')),works=await createComposerWorksService({dataDir:directory});
  t.after(async()=>{await works.close();await rm(directory,{recursive:true,force:true});});
  const save=createVoiceTranscriptSaver({composerWorks:works}),input={runId:'run-2',title:'Transcript',text:'Keep deletion.',language:'English',source:{id:'source-2'}},receipt=await save(input);
  const current=(await works.handle({method:'GET',path:'/api/composer/works/voice'})).data;
  current.state.items=[];current.state.tombstones=[{id:receipt.workId,deletedAt:new Date(Date.now()+1000).toISOString()}];
  await works.handle({method:'PUT',path:'/api/composer/works/voice',body:current});
  await assert.rejects(save(input),error=>error.statusCode===409);
  assert.deepEqual((await works.handle({method:'GET',path:'/api/composer/works/voice'})).data.state.items,[]);
});

test('Voice is an independent shared work collection and a concrete Composer destination',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'awiw-voice-works-'));
  const works=await createComposerWorksService({dataDir:directory});
  t.after(async()=>{await works.close();await rm(directory,{recursive:true,force:true});});
  const response=await works.handle({method:'GET',path:'/api/composer/works/voice'});
  assert.equal(response.data.revision,0);
  assert.deepEqual(response.data.state.items,[]);
  assert.ok(categories.find(c=>c.id==='composer').leaves.some(leaf=>leaf[0]==='voice'));
  assert.ok(categories.find(c=>c.id==='director').leaves.some(leaf=>leaf[0]==='radio'));
});

test('ASR model hub distributes one pinned official complete snapshot with verified file identities',()=>{
  const bundle=catalog.bundles.find(row=>row.id==='qwen3-asr-06b');
  assert.ok(bundle);
  const names=bundle.components.map(row=>row.variants[0].path);
  for(const name of ['config.json','model.safetensors','preprocessor_config.json','tokenizer_config.json','chat_template.json','merges.txt','vocab.json'])assert.ok(names.includes(name),name);
  for(const component of bundle.components){
    assert.equal(component.role,'asr');assert.equal(component.directory,'Qwen3-ASR-0.6B');
    const file=component.variants[0];
    assert.equal(file.repo,'Qwen/Qwen3-ASR-0.6B');
    assert.match(file.revision,/^[a-f0-9]{40}$/);assert.match(file.sha256,/^[a-f0-9]{64}$/);assert.ok(file.sizeBytes>0);
  }
});

test('saved Voice summaries describe the actual STT engine instead of the dormant TTS settings',()=>{
  const summary=describeSavedWork('voice',{snapshot:{mode:'stt',draft:{model:'qwen3-tts-custom-voice',sttModel:'whisper-large-v3-turbo'},transcript:'수정한 받아쓰기 결과'}});
  assert.match(summary.metadata,/Whisper large-v3-turbo/);assert.match(summary.metadata,/STT/);
  assert.doesNotMatch(summary.metadata,/Qwen3-TTS/);assert.equal(summary.summary,'수정한 받아쓰기 결과');
});

test('reference voice asset recipes keep original conditioning as reusable local identities instead of executable file paths',()=>{
  const source={id:'recording-id',name:'내 목소리.wav',revision:'a'.repeat(64),url:'/api/voice/sources/recording-id/file',assetId:'image_source'};
  const run={id:'run-reference',createdAt:'2026-10-19T00:00:00Z',settings:{modelId:'cosyvoice3-0.5b',text:'새로운 문장입니다.',language:'Auto',referenceSourceId:source.id,referenceText:'참조 음성의 실제 대사입니다.',seed:8,format:'wav'}};
  const recipe=voiceAudioGeneration(run,source);run.settings.referenceText='Later edits';source.name='Later rename';
  assert.equal(recipe.engine,'cosyvoice3');assert.equal(recipe.recipeId,'cosyvoice3-0.5b');assert.equal(recipe.settings.referenceText,'참조 음성의 실제 대사입니다.');assert.equal(recipe.referenceSource.name,'내 목소리.wav');assert.equal(recipe.referenceSource.assetId,'image_source');assert.equal(recipe.source.url,recipe.referenceSource.url);assert.equal(recipe.referenceSource.path,undefined);
  const original=voiceAudioGeneration({id:'old-qwen',createdAt:run.createdAt,settings:{text:'Legacy work'}});assert.equal(original.engine,'qwen3-tts');assert.equal(original.recipeId,'qwen3-tts-custom-voice');assert.equal(original.referenceSource,undefined);
});

test('bundled reference identity and applied loudness recipe remain independent reusable snapshots',()=>{
  const reference={id:'private-recording',revision:'b'.repeat(64),url:'/api/voice/sources/private-recording/file',presetId:'en-female',presetLabel:'English female',referenceText:'The original recorded words.',attribution:{dataset:'Google FLEURS',license:'CC-BY-4.0',sourceUrl:'https://huggingface.co/datasets/google/fleurs'}};
  const run={id:'preset-run',settings:{modelId:'cosyvoice3-0.5b',referenceSourceId:reference.id,referenceText:reference.referenceText,text:'A new spoken sentence.'},result:{audioProcessing:{type:'loudness-normalization',version:1,status:'applied',target:{integratedLufs:-18,truePeakDbtp:-1}}}};
  const recipe=voiceAudioGeneration(run,reference);reference.attribution.license='Changed';run.result.audioProcessing.target.integratedLufs=-99;
  assert.equal(recipe.referenceSource.presetId,'en-female');assert.equal(recipe.source.presetLabel,'English female');assert.equal(recipe.referenceSource.attribution.license,'CC-BY-4.0');assert.equal(recipe.audioProcessing.target.integratedLufs,-18);assert.equal(recipe.settings.referenceText,'The original recorded words.');
});
