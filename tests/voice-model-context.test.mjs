import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {attachVoiceModelContexts} from '../backend/voice-model-context.mjs';

test('Voice locates model owners in external registered folders and native snapshots',()=>{
  const catalog={tts:{modelPath:resolve('shared-models/tts/custom')},asr:{modelPath:resolve('native/models/asr/qwen')}};
  attachVoiceModelContexts(catalog,[
    {environment:{id:'external',name:'External Comfy',root:resolve('external')},folders:{tts:[{path:resolve('shared-models/tts')}]}},
    {environment:{id:'native',name:'Built-in Comfy',root:resolve('native')},folders:{asr:[{path:resolve('native/models/asr')}]}}
  ]);
  assert.equal(catalog.tts.environmentId,'external');
  assert.equal(catalog.tts.environmentName,'External Comfy');
  assert.equal(catalog.asr.environmentId,'native');
});

test('Voice prefers the most specific folder and does not match sibling prefixes',()=>{
  const catalog={whisper:{modelPath:resolve('shared/asr/whisper')},tts:{modelPath:resolve('shared-other/tts/model')}};
  attachVoiceModelContexts(catalog,[
    {environment:{id:'broad',root:resolve('shared')},folders:{}},
    {environment:{id:'specific',root:resolve('comfy')},folders:{asr:[{path:resolve('shared/asr')}]}}
  ]);
  assert.equal(catalog.whisper.environmentId,'specific');
  assert.equal(catalog.tts.environmentId,undefined);
});

test('each selectable TTS receives the owner of its own model directory',()=>{
  const tts={modelPath:resolve('native/models/tts/default')},tts06={modelPath:resolve('external/models/tts/low-memory')},cosy={modelPath:resolve('native/models/tts/reference')};
  const catalog={tts,tts06,cosy,ttsModels:[{...tts},{...tts06},{...cosy}]};
  attachVoiceModelContexts(catalog,[{environment:{id:'native',root:resolve('native')},folders:{}},{environment:{id:'external',root:resolve('external')},folders:{}}]);
  assert.equal(catalog.tts.environmentId,'native');assert.equal(catalog.tts06.environmentId,'external');assert.equal(catalog.cosy.environmentId,'native');assert.equal(catalog.ttsModels[1].environmentId,'external');
});
