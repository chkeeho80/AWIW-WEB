import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createVoiceRuntime, inspectVoiceModel } from '../../backend/voice-runtime.mjs';

async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-voice-test-'));
  t.after(async()=>{if(path.basename(root).startsWith('awiw-voice-test-'))await fs.rm(root,{recursive:true,force:true});});
  const put=async(name,value='')=>{const filename=path.join(root,name);await fs.mkdir(path.dirname(filename),{recursive:true});await fs.writeFile(filename,value);return filename;};
  return {root,put};
}
const weight=()=>{const head=Buffer.from(JSON.stringify({value:{dtype:'F32',shape:[1],data_offsets:[0,4]}}));const size=Buffer.alloc(8);size.writeBigUInt64LE(BigInt(head.length));return Buffer.concat([size,head,Buffer.alloc(4)]);};
const wave=()=>{
  const rate=24000,bytes=Buffer.alloc(44+rate*2);bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(rate*2,40);
  for(let frame=0;frame<rate;frame++)bytes.writeInt16LE(Math.round(120*Math.sin(frame/rate*440*Math.PI*2)),44+frame*2);
  return bytes;
};
async function ready(f,kind){
  const actualKind=kind==='whisper'?'asr':kind;
  const model=`runtimes/native/ComfyUI/models/${actualKind}/test-${kind}`;
  await f.put(`${model}/config.json`,JSON.stringify(kind==='tts'?{model_type:'qwen3_tts',tts_model_type:'custom_voice',tts_model_size:'1b7'}:kind==='whisper'?{model_type:'whisper',decoder_layers:4,d_model:1280}:{model_type:'qwen3_asr',thinker_config:{text_config:{hidden_size:1024}}}));
  for(const name of ['generation_config.json','preprocessor_config.json','tokenizer_config.json','vocab.json',...(kind==='tts'?['speech_tokenizer/config.json','speech_tokenizer/configuration.json','speech_tokenizer/preprocessor_config.json']:kind==='whisper'?['tokenizer.json','special_tokens_map.json','normalizer.json','added_tokens.json']:['chat_template.json'])])await f.put(`${model}/${name}`,'{}');
  await f.put(`${model}/merges.txt`,'#version:0.2');await f.put(`${model}/model.safetensors`,weight());
  if(kind==='tts')await f.put(`${model}/speech_tokenizer/model.safetensors`,weight());
  const venv=`runtimes/voice/${actualKind}`,site=process.platform==='win32'?`${venv}/Lib/site-packages`:`${venv}/lib/python3.13/site-packages`;
  await f.put(`${venv}/${process.platform==='win32'?'Scripts/python.exe':'bin/python'}`);
  for(const [name,version] of Object.entries(kind==='tts'?{qwen_tts:'0.1.1',transformers:'4.57.3',accelerate:'1.12.0'}:{qwen_asr:'0.0.6',transformers:'4.57.6',accelerate:'1.12.0'}))await f.put(`${site}/${name}-${version}.dist-info/METADATA`,'test');
  await f.put(`${site}/torch/__init__.py`);
  return path.join(f.root,model);
}

test('inspection never accepts incomplete weights or starts an installer',async t=>{
  const f=await fixture(t);let started=false;
  const runtime=createVoiceRuntime({appRoot:f.root,dataDir:path.join(f.root,'data'),runProcess:async()=>{started=true;}});
  assert.equal((await runtime.inspect()).stt.ready,false);assert.equal(started,false);
  const model=await ready(f,'asr');assert.equal(await inspectVoiceModel(model,'asr'),true);
  await fs.writeFile(path.join(model,'model.safetensors'),'version https://git-lfs.github.com/spec/v1');
  assert.equal(await inspectVoiceModel(model,'asr'),false);
});

test('speech preserves text and direction, publishes only completed new output',async t=>{
  const f=await fixture(t);await ready(f,'tts');const output=path.join(f.root,'saved/voice.wav');let request;
  const runtime=createVoiceRuntime({appRoot:f.root,dataDir:path.join(f.root,'data'),runProcess:async(_executable,args,options)=>{request=JSON.parse(await fs.readFile(args.at(-1),'utf8'));await fs.writeFile(request.output_path,wave());options.onLine(JSON.stringify({phase:'complete',result:{outputPath:request.output_path,modelId:'qwen3-tts-custom-voice',duration:1,sampleRate:24000}}));}});
  const result=await runtime.synthesize({text:'안녕',instruction:'차분하게',outputPath:output});
  assert.equal(request.text,'안녕');assert.equal(request.instruction,'차분하게');assert.equal(result.outputPath,output);assert.equal((await fs.readFile(output)).toString('ascii',0,4),'RIFF');assert.equal(result.audioProcessing.status,'applied');assert.equal(result.duration,1);assert.deepEqual(await fs.readdir(path.join(f.root,'data')),[]);
  await assert.rejects(runtime.synthesize({text:'덮어쓰기',outputPath:output}),/new absolute WAV/);
});

test('ASR normalizes privately with a duration bound and leaves source unchanged',async t=>{
  const f=await fixture(t);await ready(f,'asr');const input=await f.put('original.m4a','original audio');let decoding;
  const runtime=createVoiceRuntime({appRoot:f.root,dataDir:path.join(f.root,'data'),runProcess:async(_executable,args,options)=>{
    if(args.includes('-i')){decoding=args;await fs.writeFile(args.at(-1),'decoded wave');return;}
    const request=JSON.parse(await fs.readFile(args.at(-1),'utf8'));assert.notEqual(request.input_path,input);assert.equal(request.language,'Auto');options.onLine(JSON.stringify({phase:'complete',result:{text:'안녕하세요',language:'Korean',duration:1,modelId:'qwen3-asr-0.6b'}}));
  }});
  assert.equal((await runtime.transcribe({inputPath:input})).text,'안녕하세요');assert.equal(decoding[decoding.indexOf('-t')+1],'600.1');assert.equal(await fs.readFile(input,'utf8'),'original audio');assert.deepEqual(await fs.readdir(path.join(f.root,'data')),[]);
});

test('Whisper uses a distinct model choice with the existing ASR runtime',async t=>{
  const f=await fixture(t);await ready(f,'whisper');const input=await f.put('input.flac','original');let operation;
  const runtime=createVoiceRuntime({appRoot:f.root,dataDir:path.join(f.root,'data'),runProcess:async(_executable,args,options)=>{
    if(args.includes('-i')){await fs.writeFile(args.at(-1),'decoded');return;}
    const request=JSON.parse(await fs.readFile(args.at(-1),'utf8'));operation=request.operation;options.onLine(JSON.stringify({phase:'complete',result:{text:'안녕',language:'Korean',modelId:'whisper-large-v3-turbo'}}));
  }});
  const status=await runtime.inspect();assert.equal(status.whisper.ready,true);assert.equal(status.asr.ready,false);assert.equal(status.whisper.pythonPath,path.join(f.root,'runtimes/voice/asr',process.platform==='win32'?'Scripts/python.exe':'bin/python'));
  assert.equal((await runtime.transcribe({inputPath:input,modelId:'whisper-large-v3-turbo'})).modelId,'whisper-large-v3-turbo');assert.equal(operation,'whisper');
});

test('cancelled request never starts inference or leaves private decoded files',async t=>{
  const f=await fixture(t);await ready(f,'asr');const input=await f.put('input.wav','original');const controller=new AbortController();controller.abort();
  const runtime=createVoiceRuntime({appRoot:f.root,dataDir:path.join(f.root,'data')});
  await assert.rejects(runtime.transcribe({inputPath:input},{signal:controller.signal}),{name:'AbortError'});
  assert.equal(await fs.readFile(input,'utf8'),'original');assert.deepEqual(await fs.readdir(path.join(f.root,'data')),[]);
});

test('shared inventory keeps Voice source paths and all compatible registered locations together',async t=>{
  const f=await fixture(t),first=await ready(f,'asr');
  const extra=path.join(f.root,'external-models'),second=path.join(extra,'asr/renamed-compatible-snapshot');
  await fs.mkdir(path.dirname(second),{recursive:true});await fs.cp(first,second,{recursive:true});
  const runtime=createVoiceRuntime({appRoot:f.root,dataDir:path.join(f.root,'data'),getModelRoots:()=>[extra]});
  const catalog=await runtime.inspect();
  assert.equal(catalog.asr.modelPath,first);assert.equal(catalog.asr.bundleId,'qwen3-asr-06b');assert.equal(catalog.asr.compatibility,'local-structure');
  assert.deepEqual(catalog.asr.locations.map(location=>location.modelPath),[first,second]);
  assert.equal(catalog.asr.modelFiles.length,8);assert.equal(catalog.asr.modelFiles.find(file=>file.relativePath==='model.safetensors').path,path.join(first,'model.safetensors'));
  assert.equal(catalog.asr.locations[1].files.find(file=>file.relativePath==='config.json').path,path.join(second,'config.json'));
  assert.equal(catalog.asr.locations[1].compatible,true);assert.ok(catalog.asr.modelScope.roots.includes(extra));
  // Different local configuration revisions stay compatible, without being
  // mislabeled as a byte-for-byte curated snapshot by this runtime inventory.
  assert.equal(catalog.asr.locations[1].files.some(file=>Object.hasOwn(file,'sha256')),false);
});
