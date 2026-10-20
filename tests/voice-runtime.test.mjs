import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createVoiceRuntime, inspectVoiceModel, voiceModelFiles, VOICE_SPEAKERS, VOICE_SPEAKER_METADATA, VOICE_TTS_MODEL, VOICE_TTS_SMALL_MODEL, VOICE_COSY_MODEL, VOICE_ASR_MODEL } from '../backend/voice-runtime.mjs';

function smallWeight() {
  const header = Buffer.from(JSON.stringify({ value: { dtype: 'F32', shape: [1], data_offsets: [0, 4] } }));
  const length = Buffer.alloc(8);
  length.writeBigUInt64LE(BigInt(header.length));
  return Buffer.concat([length, header, Buffer.alloc(4)]);
}

function quietWave() {
  const rate=24000,frames=rate,bytes=Buffer.alloc(44+frames*2);
  bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(frames*2,40);
  for(let index=0;index<frames;index++)bytes.writeInt16LE(Math.round(Math.sin(index/rate*440*Math.PI*2)*120),44+index*2);
  return bytes;
}

async function fixture(t, kind = 'asr', runner) {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'awiw-voice-runtime-'));
  t.after(async () => {
    assert.equal(path.dirname(path.resolve(temporary)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(temporary).startsWith('awiw-voice-runtime-'));
    await fs.rm(temporary, { recursive: true, force: true });
  });
  const appRoot = path.join(temporary, 'app');
  async function put(filename, contents = '') {
    await fs.mkdir(path.dirname(filename), { recursive: true });
    await fs.writeFile(filename, contents);
    return filename;
  }
  const qwenTts = ['tts','tts06'].includes(kind);
  const venv = path.join(appRoot, 'runtimes/voice', kind==='tts06'?'tts':kind==='whisper'?'asr':kind);
  const site = process.platform === 'win32' ? path.join(venv, 'Lib/site-packages') : path.join(venv, 'lib/python3.13/site-packages');
  await put(path.join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'));
  for (const [name, version] of Object.entries(qwenTts
    ? { qwen_tts: '0.1.1', transformers: '4.57.3', accelerate: '1.12.0' }
    : { qwen_asr: '0.0.6', transformers: '4.57.6', accelerate: '1.12.0' })) {
    await put(path.join(site, `${name}-${version}.dist-info/METADATA`), 'fixture');
  }
  await put(path.join(site, 'torch/__init__.py'));
  async function model(directory, size = kind==='tts06'?'0b6':'1b7') {
    const config = qwenTts
      ? { model_type: 'qwen3_tts', tts_model_type: 'custom_voice', tts_model_size: size }
      : kind === 'whisper' ? { model_type: 'whisper', decoder_layers: 4, d_model: 1280 }
      : { model_type: 'qwen3_asr', thinker_config: { text_config: { hidden_size: 1024 } } };
    await put(path.join(directory, 'config.json'), JSON.stringify(config));
    for (const filename of ['generation_config.json', 'preprocessor_config.json', 'tokenizer_config.json', 'vocab.json',
      ...(qwenTts ? ['speech_tokenizer/config.json', 'speech_tokenizer/configuration.json', 'speech_tokenizer/preprocessor_config.json'] : kind==='whisper' ? ['tokenizer.json','special_tokens_map.json','normalizer.json','added_tokens.json'] : ['chat_template.json'])]) {
      await put(path.join(directory, filename), '{}');
    }
    await put(path.join(directory, 'merges.txt'), '#version:0.2');
    await put(path.join(directory, 'model.safetensors'), smallWeight());
    if (qwenTts) await put(path.join(directory, 'speech_tokenizer/model.safetensors'), smallWeight());
    return directory;
  }
  let started = 0;
  const external = path.join(temporary, 'external/models');
  const runtime = createVoiceRuntime({ appRoot, dataDir: path.join(temporary, 'data'), getModelRoots: () => [external], runProcess: async (...args) => { started++; if(runner)return runner(...args);assert.fail('Inventory inspection must not install or run inference.'); } });
  return { temporary, appRoot, external, model, runtime, put, started: () => started };
}

test('Voice selects a complete renamed model from a registered external root', async t => {
  const f = await fixture(t, 'tts');
  const source = await f.model(path.join(f.external, 'tts/my-existing-custom-voice'));
  const status = (await f.runtime.inspect()).tts;
  assert.equal(status.ready, true);
  assert.equal(status.modelPath, source);
  assert.equal(status.modelRoot, path.dirname(source));
  assert.equal(status.bundleId, 'qwen3-tts-custom-voice');
  assert.equal(status.compatibility, 'local-structure');
  assert.equal(status.modelFiles.length, 11);
  assert.equal(status.modelFiles.find(file => file.relativePath === 'speech_tokenizer/model.safetensors').path, path.join(source, 'speech_tokenizer/model.safetensors'));
  assert.equal(f.started(), 0);
});

for (const kind of ['tts', 'tts06', 'asr', 'whisper']) {
  test(`${kind}: each shared manifest file is required before the runtime reports Ready`, async t => {
    const f = await fixture(t, kind), directory = await f.model(path.join(f.external, ['tts','tts06'].includes(kind) ? 'tts/complete-model' : 'asr/complete-model'));
    assert.equal((await f.runtime.inspect())[kind].ready, true);
    for (const relative of voiceModelFiles(kind)) {
      const filename = path.join(directory, ...relative.split('/')), original = await fs.readFile(filename);
      await fs.unlink(filename);
      assert.equal(await inspectVoiceModel(directory, kind), false, `${relative} cannot be omitted`);
      assert.equal((await f.runtime.inspect())[kind].ready, false, `${relative} missing must clear Ready`);
      await fs.writeFile(filename, original);
    }
    assert.equal((await f.runtime.inspect())[kind].ready, true);
    assert.equal(f.started(), 0);
  });
}

test('transcription model entries do not report Ready when only the model files are installed', async t => {
  const f = await fixture(t, 'asr');
  await f.model(path.join(f.external, 'asr/complete-model'));
  const python = path.join(f.appRoot, 'runtimes/voice/asr', process.platform==='win32' ? 'Scripts/python.exe' : 'bin/python');
  await fs.unlink(python);
  const state = (await f.runtime.inspect()).asr;
  assert.equal(state.modelReady, true);
  assert.equal(state.runtimeReady, false);
  assert.equal(state.ready, false);
  assert.equal(state.models[0].modelReady, true);
  assert.equal(state.models[0].runtimeReady, false);
  assert.equal(state.models[0].ready, false);
  assert.equal(f.started(), 0);
});

test('shared file inventory reports the selected source and every compatible location', async t => {
  const f = await fixture(t);
  const primary = await f.model(path.join(f.appRoot, 'runtimes/native/ComfyUI/models/asr/Qwen3-ASR-0.6B'));
  const alternative = await f.model(path.join(f.external, 'asr/another-compatible-snapshot'));
  const status = (await f.runtime.inspect()).asr;
  assert.equal(status.ready, true);
  assert.equal(status.modelPath, primary);
  assert.equal(status.bundleId, 'qwen3-asr-06b');
  assert.deepEqual(status.locations.map(location => location.modelPath), [primary, alternative]);
  assert.equal(status.modelFiles.length, 8);
  const config = status.modelFiles.find(file => file.relativePath === 'config.json');
  assert.equal(config.path, path.join(primary, 'config.json'));
  assert.equal(config.sizeBytes, (await fs.stat(config.path)).size);
  assert.equal(status.locations[1].registeredRoot, f.external);
  assert.equal(status.locations[1].files.find(file => file.relativePath === 'config.json').path, path.join(alternative, 'config.json'));
  assert.equal(status.locations[1].compatible, true);
  assert.ok(status.modelScope.roots.includes(f.external));
  assert.equal(status.modelFiles.some(file => Object.hasOwn(file, 'sha256')), false, 'structural compatibility must not claim a curated SHA identity');
});

test('a partial model is not ready even when its weight file is structurally valid', async t => {
  const f = await fixture(t);
  const source = await f.model(path.join(f.external, 'asr/partial-model'));
  await fs.unlink(path.join(source, 'tokenizer_config.json'));
  const status = (await f.runtime.inspect()).asr;
  assert.equal(status.runtimeReady, true);
  assert.equal(status.modelReady, false);
  assert.equal(status.ready, false);
  assert.equal(status.modelPath, '');
  assert.deepEqual(status.modelFiles, []);
  assert.deepEqual(status.locations, []);
  assert.ok((await fs.stat(path.join(source, 'model.safetensors'))).size > 0);
  assert.equal(f.started(), 0);
});

test('refresh drops stale Ready after source removal and restores it only when files return', async t => {
  const f = await fixture(t);
  const source = await f.model(path.join(f.external, 'asr/local-model'));
  assert.equal((await f.runtime.inspect()).asr.ready, true);
  const weight = path.join(source, 'model.safetensors');
  await fs.unlink(weight);
  const missing = (await f.runtime.inspect()).asr;
  assert.equal(missing.ready, false);
  assert.equal(missing.modelReady, false);
  assert.deepEqual(missing.locations, []);
  assert.deepEqual(missing.modelFiles, []);
  await fs.writeFile(weight, smallWeight());
  const restored = (await f.runtime.inspect()).asr;
  assert.equal(restored.ready, true);
  assert.equal(restored.modelPath, source);
  assert.equal(restored.modelFiles.find(file => file.relativePath === 'model.safetensors').path, weight);
  assert.equal(f.started(), 0);
});

test('small Qwen shares only the runtime, never the default model identity or settings', async t => {
  const f = await fixture(t, 'tts06');
  const small = await f.model(path.join(f.external,'tts/renamed-small-voice'));
  const status = await f.runtime.inspect();
  assert.equal(status.tts.ready,false,'0.6B must not satisfy the default 1.7B model');
  assert.equal(status.tts06.ready,true);
  assert.equal(status.tts06.modelPath,small);
  assert.equal(status.tts06.supportsInstruction,false);
  assert.equal(status.tts06.requiresReference,false);
  assert.equal(status.tts.supportsInstruction,true);
  assert.deepEqual(status.ttsModels.map(item=>item.modelId),[VOICE_TTS_MODEL,VOICE_TTS_SMALL_MODEL,VOICE_COSY_MODEL]);
  assert.ok(status.tts06.voices.some(item=>item.id==='sohee'));
  assert.equal(status.cosy.requiresReference,true);
  assert.equal(status.cosy.supportsInstruction,false);
  assert.deepEqual(status.cosy.voices,[]);
});

test('both Qwen sizes expose the official male/female presets without restricting spoken language',async t=>{
  const f=await fixture(t,'tts');
  const status=await f.runtime.inspect();
  for(const profile of [status.tts,status.tts06]){
    assert.deepEqual(profile.voices.map(item=>item.id),VOICE_SPEAKERS,'stable preset IDs and order remain unchanged');
    assert.deepEqual(profile.voices.filter(item=>item.gender==='male').map(item=>item.id),['uncle_fu','dylan','eric','ryan','aiden']);
    assert.deepEqual(profile.voices.filter(item=>item.gender==='female').map(item=>item.id),['vivian','serena','ono_anna','sohee']);
    assert.equal(profile.voices.find(item=>item.id==='sohee').nativeLanguage,'Korean');
    assert.equal(profile.voices.find(item=>item.id==='ryan').nativeLanguage,'English');
    assert.equal(profile.voices.find(item=>item.id==='dylan').nativeDialect,'Beijing');
    assert.equal(profile.voices.find(item=>item.id==='eric').nativeDialect,'Sichuan');
    assert.equal(profile.voices.some(item=>item.gender==='male'&&item.nativeLanguage==='Korean'),false,'do not invent a native Korean male preset');
    assert.ok(profile.languages.includes('Korean'),'male presets may still speak Korean');
  }
  assert.equal(status.cosy.requiresReference,true);
  assert.deepEqual(status.cosy.voices,[],'reference voice follows the recording without an invented gender toggle');
  assert.deepEqual(VOICE_SPEAKER_METADATA.map(item=>item.id),VOICE_SPEAKERS);
  assert.equal(f.started(),0);
});

test('synthesis executes the exact selected small model and preserves output without fallback', async t => {
  let request, workerOptions;
  const f = await fixture(t,'tts06',async (_executable,args,options)=>{
    request=JSON.parse(await fs.readFile(args.at(-1),'utf8'));workerOptions=options;
    assert.equal(request.operation,'tts06');
    await fs.writeFile(request.output_path,quietWave());
    options.onLine(JSON.stringify({phase:'complete',result:{modelId:VOICE_TTS_SMALL_MODEL,duration:1,sampleRate:24000}}));
  });
  const small=await f.model(path.join(f.external,'tts/selected-small'));
  const output=path.join(f.temporary,'result.wav');
  const result=await f.runtime.synthesize({modelId:VOICE_TTS_SMALL_MODEL,text:'안녕하세요',voice:'sohee',language:'Korean',seed:77,device:'cpu',outputPath:output});
  assert.equal(request.model_path,small);
  assert.equal(request.seed,77);
  assert.equal(request.voice,'sohee');
  assert.equal(workerOptions.env.CUDA_VISIBLE_DEVICES,'-1','CPU mask is set before Python imports Torch');
  assert.equal(result.modelId,VOICE_TTS_SMALL_MODEL);
  assert.equal((await fs.readFile(output)).toString('ascii',0,4),'RIFF');
  assert.equal(result.audioProcessing.status,'applied');
  assert.equal(result.audioProcessing.target.integratedLufs,-18);
  assert.equal(result.duration,1);
  assert.deepEqual(await fs.readdir(path.join(f.temporary,'data')),[],'only private transient files are cleaned');
  await assert.rejects(f.runtime.synthesize({modelId:VOICE_TTS_MODEL,text:'안녕',outputPath:path.join(f.temporary,'default.wav')}),/Download the complete model/);
  assert.equal(f.started(),1,'missing default cannot silently run the ready small model');
});

test('unsupported speech settings are rejected before starting an engine', async t => {
  const f=await fixture(t,'tts06');
  await f.model(path.join(f.external,'tts/small'));
  const outputPath=path.join(f.temporary,'unused.wav');
  await assert.rejects(f.runtime.synthesize({modelId:VOICE_TTS_SMALL_MODEL,text:'안녕',instruction:'차분하게',outputPath}),/does not support/);
  await assert.rejects(f.runtime.synthesize({modelId:VOICE_COSY_MODEL,text:'안녕',referenceText:'',outputPath}),/exact reference transcript/);
  await assert.rejects(f.runtime.synthesize({modelId:VOICE_COSY_MODEL,text:'안녕',referenceText:'참조 문장',voice:'sohee',outputPath}),/rather than a preset/);
  await assert.rejects(f.runtime.synthesize({modelId:VOICE_TTS_SMALL_MODEL,text:'안녕',referencePath:outputPath,outputPath}),/rather than a reference/);
  await assert.rejects(f.runtime.synthesize({modelId:'unknown',text:'안녕',outputPath}),/supported speech model/);
  assert.equal(f.started(),0);
});

test('a cancelled Cosy setup targets its own environment and leaves existing Qwen untouched',async t=>{
  const calls=[],abort=new AbortController();
  const f=await fixture(t,'tts',async (executable,args,options)=>{
    calls.push({executable,args});
    assert.equal(args[0],'-m');assert.equal(args[1],'venv');
    assert.equal(args[2],path.join(f.appRoot,'runtimes/voice/cosyvoice3'));
    assert.equal(options.signal,abort.signal);
    abort.abort();throw Object.assign(new Error('cancelled fixture'),{name:'AbortError'});
  });
  const base=path.join(f.appRoot,'runtimes/native/ComfyUI/venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
  await f.put(base,'comfy unchanged');
  const ttsPython=path.join(f.appRoot,'runtimes/voice/tts',process.platform==='win32'?'Scripts/python.exe':'bin/python');
  const before=await fs.readFile(ttsPython);
  await assert.rejects(f.runtime.setup('tts',{modelId:VOICE_COSY_MODEL,signal:abort.signal}),{name:'AbortError'});
  assert.equal(calls.length,1);
  assert.deepEqual(await fs.readFile(ttsPython),before);
  assert.equal(await fs.readFile(base,'utf8'),'comfy unchanged');
  assert.equal((await f.runtime.inspect()).cosy.runtimeReady,false,'partial setup never claims readiness');
});

for(const [purpose,limit] of [['reference','30.1'],[undefined,'600.1']]){
  test(`${purpose==='reference'?'automatic reference':'ordinary'} transcription applies its own decode bound`,async t=>{
    let request,decodeArgs;
    const f=await fixture(t,'asr',async(_executable,args,options)=>{
      if(args[0]==='-nostdin'){
        decodeArgs=args;
        await fs.writeFile(args.at(-1),'private decoded audio');
      }else{
        request=JSON.parse(await fs.readFile(args.at(-1),'utf8'));
        options.onLine(JSON.stringify({phase:'complete',result:{modelId:VOICE_ASR_MODEL,text:'참조 원문',duration:10}}));
      }
    });
    await f.model(path.join(f.external,'asr/selected'));
    const source=await f.put(path.join(f.temporary,'input.m4a'),'source untouched');
    const result=await f.runtime.transcribe({modelId:VOICE_ASR_MODEL,inputPath:source,purpose,maxDuration:99999});
    assert.equal(decodeArgs[decodeArgs.indexOf('-t')+1],limit,'caller maxDuration cannot expand the fixed purpose bound');
    assert.equal(request.purpose,purpose);
    assert.equal(request.operation,'asr');
    assert.equal(result.text,'참조 원문');
    assert.equal(await fs.readFile(source,'utf8'),'source untouched');
    assert.deepEqual(await fs.readdir(path.join(f.temporary,'data')),[]);
  });
}
