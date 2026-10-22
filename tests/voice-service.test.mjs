import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { createVoiceService, normalizeVoiceRequest } from '../backend/voice-service.mjs';
import { createVoicePresets } from '../backend/voice-presets.mjs';

const httpError = code => error => error.statusCode === code;
const wav = () => { const data = Buffer.alloc(48); data.write('RIFF'); data.writeUInt32LE(40, 4); data.write('WAVE', 8); return data; };
const speech = (text = '안녕하세요.') => ({ kind: 'tts', settings: { text, language: 'Korean', speaker: 'sohee', instruct: '따뜻하게', seed: 12, format: 'wav' } });
const upload = () => ({ name: 'recording.wav', dataUrl: 'data:audio/wav;base64,' + wav().toString('base64') });
async function waitFor(owner, id, expected = 'complete') {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) { const run = owner.get(id); if (run.status === expected) return run; if (run.status === 'failed' && expected !== 'failed') assert.fail(run.error); await new Promise(resolve => setTimeout(resolve, 5)); }
  assert.fail('Voice run did not reach ' + expected);
}
async function fixture(t, changes = {}) {
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'awiw-voice-service-'));
  const calls = { speech: [], transcription: [], indexed: [], saved: [], activities: [] };
  const options = { directory: path.join(folder, 'private'), outputDirectory: path.join(folder, 'output'), presetDirectory: path.join(folder, 'presets'),
    runtime: { inspect: async () => ({ tts: { ready: true, modelId: 'qwen3-tts-custom-voice' }, stt: { ready: true, modelId: 'qwen3-asr-0.6b' } }),
      synthesize: async (input, { onProgress } = {}) => { calls.speech.push(structuredClone(input)); onProgress?.({ phase: 'generating', message: 'Generating speech' }); await fs.writeFile(input.outputPath, wav()); return { outputPath: input.outputPath, sampleRate: 24000, samples: 24000, duration: 1, modelId: input.modelId }; },
      transcribe: async input => { calls.transcription.push(structuredClone(input)); assert.deepEqual(await fs.readFile(input.inputPath), wav()); return { text: '안녕하세요. 음성 테스트입니다.', language: 'Korean', modelId: input.modelId, duration: 1 }; } },
    indexMusicAsset: async (file, metadata) => { calls.indexed.push({ file, metadata: structuredClone(metadata) }); return { assetId: 'image_voice', path: file }; },
    saveTranscript: async input => { calls.saved.push(structuredClone(input)); return { type:'voice-work',workId:'voice-transcript-'+input.runId,route:'#composer/voice' }; },
    onActivity: event => calls.activities.push(event), ...changes };
  const owners = [], open = async () => { const owner = await createVoiceService(options); owners.push(owner); return owner; };
  t.after(async () => { for (const owner of owners) await owner.close(); assert.equal(path.dirname(path.resolve(folder)), path.resolve(tmpdir())); assert.ok(path.basename(folder).startsWith('awiw-voice-service-')); await fs.rm(folder, { recursive: true, force: true }); });
  return { folder, options, calls, open, owner: await open() };
}

test('Voice speech uses its own thin settings, saves an exact WAV and durable generation-time recipe once', async t => {
  const x = await fixture(t), request = speech(), submitted = await x.owner.submit(request);
  request.settings.text = 'Changed after submit';
  const done = await waitFor(x.owner, submitted.id);
  assert.equal(done.settings.text, '안녕하세요.'); assert.equal(done.result.duration, 1);
  assert.equal(done.settings.voice, 'sohee'); assert.equal(done.settings.instruction, '따뜻하게');
  assert.equal(done.result.signature, undefined); assert.match(done.result.url, new RegExp('/runs/' + submitted.id + '/file$'));
  const opened = await x.owner.handle({ method: 'GET', path: done.result.url });
  assert.equal(opened.file.mime, 'audio/wav'); assert.deepEqual(await opened.file.handle.readFile(), wav()); await opened.file.handle.close();
  const [a, b] = await Promise.all([x.owner.save(done.id, { name: '한국어 목소리' }), x.owner.save(done.id, { name: 'another name' })]);
  assert.deepEqual(a, b); assert.equal(x.calls.indexed.length, 1);
  assert.equal(a.asset.assetId, 'image_voice'); assert.equal(a.asset.route, '#assets/music?asset=image_voice');
  assert.deepEqual(await fs.readFile(x.calls.indexed[0].file), wav());
  const recipe = x.calls.indexed[0].metadata.musicGeneration;
  assert.equal(recipe.kind, 'voice'); assert.equal(recipe.runId, done.id); assert.equal(recipe.settings.text, '안녕하세요.');
  assert.equal(recipe.settings.seed, 12); assert.equal(recipe.settings.modelId, 'qwen3-tts-custom-voice');
  await x.owner.close(); const reopened = await x.open();
  assert.equal(reopened.get(done.id).saved.assetId, 'image_voice');
  await reopened.save(done.id, { name: 'will not duplicate' }); assert.equal(x.calls.indexed.length, 1);
});

test('uploaded speech is privately stored and transcribed; edited text saves as a reusable Voice work', async t => {
  const x = await fixture(t), response = await x.owner.handle({ method: 'POST', path: '/api/voice/sources', body: upload() }), source = response.data.source;
  assert.equal(response.status, 201); assert.equal(source.uploadId, undefined); assert.match(source.url, /^\/api\/voice\/sources\//);
  const request = { kind: 'stt', sourceId: source.id, settings: { model: 'Qwen3-ASR-0.6B', language: 'Auto' } };
  const submitted = (await x.owner.handle({ method: 'POST', path: '/api/voice/runs', body: request })).data.run;
  const done = await waitFor(x.owner, submitted.id);
  assert.equal(done.result.text, '안녕하세요. 음성 테스트입니다.'); assert.equal(done.source.name, 'recording.wav'); assert.equal(done.source.uploadId, undefined);
  assert.equal(done.result.timing.status, 'unavailable');
  assert.equal(done.result.timing.scope, 'whole-input-duration-only');
  assert.equal(done.result.timing.reason, 'forced-aligner-not-configured');
  assert.equal(done.result.timing.wordTimestamps, false);
  assert.equal(x.calls.transcription[0].maxDuration, 600);
  const saved = await x.owner.save(done.id, { name: '받아쓰기', text: '직접 고친 받아쓰기.' });
  assert.equal(saved.work.workId, 'voice-transcript-'+done.id);assert.equal(saved.work.type,'voice-work');assert.equal(saved.asset,undefined); assert.equal(x.calls.saved[0].text, '직접 고친 받아쓰기.');
  assert.equal(x.calls.saved[0].settings.language, 'Auto'); assert.equal(x.calls.saved[0].source.revision, source.revision);
  assert.equal(x.owner.get(done.id).result.text, '안녕하세요. 음성 테스트입니다.');
  await x.owner.close(); const reopened = await x.open();
  const preview = await reopened.handle({ method: 'GET', path: source.url }); assert.deepEqual(await preview.file.handle.readFile(), wav()); await preview.file.handle.close();
  assert.deepEqual(reopened.get(done.id).result.timing, done.result.timing);
  await reopened.save(done.id, { text: 'another edit' }); assert.equal(x.calls.saved.length, 1);
  const summary=await reopened.handle({method:'GET',path:'/api/voice/runs',query:{view:'summary'}});
  assert.equal(summary.data.items[0].work.workId,saved.work.workId);assert.equal(summary.data.items[0].asset,undefined);assert.equal(summary.data.items[0].work.text,undefined);
});

test('registered audio is copied using its verified resolver and preserved after source changes', async t => {
  const x = await fixture(t), external = path.join(x.folder, 'external.wav'); await fs.writeFile(external, wav());
  let current = true, checks = 0;
  x.options.resolveAudioAsset = async id => { assert.equal(id, 'image_original'); return { path: external, filename: 'external.wav', mimeType: 'audio/wav', assertCurrent: async () => { checks++; if (!current) throw Object.assign(new Error('Changed'), { statusCode: 409 }); } }; };
  // Open an owner with the injected registered source resolver.
  await x.owner.close(); const owner = await x.open(), source = await owner.putSource({ assetId: 'image_original' });
  assert.equal(source.assetId, 'image_original'); assert.equal(checks, 2);
  current = false; await fs.writeFile(external, 'changed original');
  const run = await owner.submit({ kind: 'stt', settings: { language: 'Auto' }, sourceId: source.id });
  await waitFor(owner, run.id); assert.equal(x.calls.transcription.length, 1);
  assert.equal(await fs.readFile(external, 'utf8'), 'changed original');
});

test('queued runs serialize GPU execution and cancellation leaves original sources and earlier output intact', async t => {
  let release, started = 0, markStarted;const didStart=new Promise(resolve=>{markStarted=resolve;});
  const x = await fixture(t);
  x.options.runtime.synthesize = async (input, { signal }) => { started++;markStarted(); await new Promise((resolve, reject) => { release = resolve; signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }); }); await fs.writeFile(input.outputPath, wav()); return { outputPath: input.outputPath, duration: 1 }; };
  const first = await x.owner.submit(speech('First')), second = await x.owner.submit(speech('Second'));
  await waitFor(x.owner, first.id, 'running');await didStart; assert.equal(started, 1); assert.equal(x.owner.get(second.id).status, 'queued');
  await x.owner.cancel(second.id); assert.equal(x.owner.get(second.id).status, 'cancelled');
  await x.owner.cancel(first.id); await waitFor(x.owner, first.id, 'cancelled');
  assert.equal(started, 1); release?.(); assert.equal(x.owner.isBusy(), false);
});

test('invalid settings, arbitrary paths and unknown source IDs fail before runtime execution', async t => {
  const x = await fixture(t);
  for (const body of [speech(''), { ...speech(), settings: { ...speech().settings, model: 'custom unsafe model path' } }, { ...speech(), settings: { ...speech().settings, outputPath: 'C:\\secret.wav' } }, { kind: 'stt', settings: { language: 'Auto' }, sourceId: '../secret' }]) await assert.rejects(x.owner.submit(body), httpError(400));
  await assert.rejects(x.owner.putSource({ name: '../secret.wav', dataUrl: upload().dataUrl }), httpError(400));
  await assert.rejects(x.owner.handle({ method: 'GET', path: '/api/voice/runs/not-real/file' }), httpError(404));
  await assert.rejects(x.owner.handle({ method: 'POST', path: '/api/voice/runs', body: { kind: 'stt', settings: { language: 'Auto' }, sourceId: '2f4d0884-0e15-4d9d-9535-f89b98bdbb60' } }), httpError(404));
  assert.equal(x.calls.speech.length + x.calls.transcription.length, 0);
});

test('a successful copy with failed indexing is reused on retry without another file', async t => {
  const x = await fixture(t); let count = 0;
  x.options.indexMusicAsset = async file => { if (++count === 1) throw new Error('Temporary indexing failure'); return { assetId: 'saved_retry', path: file }; };
  await x.owner.close(); const owner = await x.open(), submitted = await owner.submit(speech()); await waitFor(owner, submitted.id);
  await assert.rejects(owner.save(submitted.id, { name: 'Keep one copy' }), /indexing failure/);
  assert.equal((await fs.readdir(x.options.outputDirectory)).length, 1);
  const result = await owner.save(submitted.id, { name: 'Changed retry name' }); assert.equal(result.asset.assetId, 'saved_retry');
  assert.equal((await fs.readdir(x.options.outputDirectory)).length, 1);
});

test('first edited transcript save is frozen across an adapter failure and retry', async t => {
  const x = await fixture(t); let count = 0; const inputs = [];
  x.options.saveTranscript = async input => { inputs.push(input); if (++count === 1) throw new Error('Voice work unavailable'); return {type:'voice-work',workId:'voice-transcript-'+input.runId,route:'#composer/voice'}; };
  await x.owner.close(); const owner = await x.open(), source = await owner.putSource(upload()), submitted = await owner.submit({ kind: 'stt', settings: { language: 'Auto' }, sourceId: source.id }); await waitFor(owner, submitted.id);
  await assert.rejects(owner.save(submitted.id, { text: 'First save intent.' }), /Voice work unavailable/);
  await owner.save(submitted.id, { text: 'Later unsaved edit.' });
  assert.equal(inputs[0].text, 'First save intent.'); assert.equal(inputs[1].text, 'First save intent.');
  assert.equal(inputs[0].runId, inputs[1].runId);
});

test('previously saved Prompt transcripts retain their exact receipt without a new work or import',async t=>{
  const x=await fixture(t),source=await x.owner.putSource(upload()),run=await x.owner.submit({kind:'stt',sourceId:source.id,settings:{language:'Korean'}});
  await waitFor(x.owner,run.id);await x.owner.close();
  const file=path.join(x.options.directory,'state.json'),state=JSON.parse(await fs.readFile(file,'utf8'));
  const legacy={assetId:'legacy_transcript',route:'#assets/prompts',type:'prompt',text:'Earlier saved words.',savedAt:'2026-10-18T00:00:00.000Z'};
  state.runs.find(row=>row.id===run.id).saved=legacy;await fs.writeFile(file,JSON.stringify(state));
  const reopened=await x.open(),result=await reopened.save(run.id,{text:'Do not migrate or overwrite.'});
  assert.deepEqual(result.asset,legacy);assert.equal(result.work,undefined);assert.equal(x.calls.saved.length,0);
});

test('Voice runtime preparation has visible status and does not run alongside generation', async t => {
  const x = await fixture(t); let finish;
  x.options.runtime.setup = async (kind, { onProgress }) => { assert.equal(kind, 'stt'); onProgress({ phase: 'installing', message: 'Installing speech runtime' }); await new Promise(resolve => { finish = resolve; }); };
  const result = await x.owner.handle({ method: 'POST', path: '/api/voice/setup', body: { kind: 'stt' } });
  assert.equal(result.status, 202); assert.equal(result.data.setup.status, 'running'); assert.equal(x.owner.isBusy(), true);
  assert.equal(x.owner.activityJobs().find(item=>item.operation==='setup').id,result.data.setup.id);
  await assert.rejects(x.owner.submit(speech()),httpError(409));
  await new Promise(resolve => setTimeout(resolve, 2));
  assert.equal((await x.owner.handle({ method: 'GET', path: '/api/voice/setup' })).data.setup.phase, 'installing');
  await assert.rejects(x.owner.handle({ method: 'POST', path: '/api/voice/setup', body: { kind: 'tts' } }), httpError(409));
  finish(); await new Promise(resolve => setTimeout(resolve, 2));
  assert.equal((await x.owner.catalog()).setupStatus.status, 'complete');
});

test('Voice request normalization accepts existing frontend model labels without executing arbitrary model names', () => {
  assert.equal(normalizeVoiceRequest({ ...speech(), settings: { ...speech().settings, model: 'Qwen3-TTS-12Hz-1.7B-CustomVoice' } }).settings.modelId, 'qwen3-tts-custom-voice');
  assert.throws(() => normalizeVoiceRequest({ ...speech(), settings: { ...speech().settings, seed: -1 } }), httpError(400));
  assert.equal(normalizeVoiceRequest({kind:'tts',settings:{text:'Hello'}}).settings.voice,'sohee');
});

test('runtime setup is cancellable through Tasks and shutdown aborts its actual process signal', async t => {
  const x=await fixture(t);let receivedSignal;
  x.options.runtime.setup=async (_,{signal})=>{receivedSignal=signal;await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));};
  const setup=(await x.owner.handle({method:'POST',path:'/api/voice/setup',body:{kind:'tts'}})).data.setup;
  await new Promise(resolve=>setTimeout(resolve,2));
  assert.equal(receivedSignal.aborted,false);
  await x.owner.handle({method:'POST',path:`/api/voice/runs/${setup.id}/cancel`,body:{}});
  await new Promise(resolve=>setTimeout(resolve,2));
  assert.equal(receivedSignal.aborted,true);assert.equal(x.owner.get(setup.id).status,'cancelled');assert.equal(x.owner.isBusy(),false);
  const second=(await x.owner.handle({method:'POST',path:'/api/voice/setup',body:{kind:'stt'}})).data.setup;
  await new Promise(resolve=>setTimeout(resolve,2));await x.owner.close();
  assert.equal(receivedSignal.aborted,true);assert.equal(x.owner.get(second.id).status,'cancelled');
});

test('shared GPU preparation runs before inference and a busy owner fails without mutating sources', async t => {
  const seen=[];
  const x=await fixture(t,{beforeRun:async({kind,signal})=>{seen.push(kind);assert.equal(signal.aborted,false);throw new Error('Comfy is busy');}});
  const run=await x.owner.submit(speech());await waitFor(x.owner,run.id,'failed');
  assert.deepEqual(seen,['tts']);assert.equal(x.calls.speech.length,0);assert.match(x.owner.get(run.id).error,/Comfy is busy/);
});

test('Whisper transcription keeps the chosen engine in generation, edited save and restored history', async t => {
  const x=await fixture(t);
  x.options.runtime.inspect=async()=>({tts:{ready:true},stt:{ready:true},whisper:{ready:true,modelId:'whisper-large-v3-turbo'}});
  const source=await x.owner.putSource(upload()),run=await x.owner.submit({kind:'stt',sourceId:source.id,settings:{modelId:'whisper-large-v3-turbo',language:'Korean'}});
  const done=await waitFor(x.owner,run.id);assert.equal(done.settings.modelId,'whisper-large-v3-turbo');assert.equal(done.result.modelId,'whisper-large-v3-turbo');
  assert.equal(done.result.timing.reason,'timestamp-output-not-enabled');assert.equal(done.result.timing.segmentTimestamps,false);assert.equal(done.result.timing.accuracy,'not-measured');
  assert.equal(x.calls.transcription[0].modelId,'whisper-large-v3-turbo');
  await x.owner.save(run.id,{text:'위스퍼 받아쓰기 수정본.'});assert.equal(x.calls.saved[0].settings.modelId,'whisper-large-v3-turbo');
  await x.owner.close();const restored=await x.open();assert.equal(restored.get(run.id).settings.modelId,'whisper-large-v3-turbo');assert.equal(restored.get(run.id).saved.text,'위스퍼 받아쓰기 수정본.');
});

test('unavailable Whisper never falls back to ready Qwen, and unavailable Qwen never falls back to Whisper', async t => {
  const x=await fixture(t),source=await x.owner.putSource(upload());
  x.options.runtime.inspect=async()=>({tts:{ready:true},stt:{ready:true},asr:{ready:true},whisper:{ready:false,reason:'Download Whisper first.'}});
  await assert.rejects(x.owner.submit({kind:'stt',sourceId:source.id,settings:{modelId:'whisper-large-v3-turbo',language:'Korean'}}),error=>error.statusCode===409&&/Whisper/.test(error.message));
  x.options.runtime.inspect=async()=>({tts:{ready:true},stt:{ready:false,reason:'Download Qwen first.'},asr:{ready:false},whisper:{ready:true}});
  await assert.rejects(x.owner.submit({kind:'stt',sourceId:source.id,settings:{language:'Auto'}}),error=>error.statusCode===409&&/Qwen/.test(error.message));
  assert.equal(x.calls.transcription.length,0);
});

test('runtime engine mismatch is surfaced instead of attaching incorrect provenance to a transcript', async t => {
  const x=await fixture(t),source=await x.owner.putSource(upload());
  x.options.runtime.inspect=async()=>({stt:{ready:true},whisper:{ready:true}});
  x.options.runtime.transcribe=async()=>({text:'Wrong engine answer',language:'Korean',modelId:'qwen3-asr-0.6b'});
  const run=await x.owner.submit({kind:'stt',sourceId:source.id,settings:{modelId:'whisper-large-v3-turbo',language:'Korean'}});
  await waitFor(x.owner,run.id,'failed');assert.match(x.owner.get(run.id).error,/different model/);assert.equal(x.owner.get(run.id).settings.modelId,'whisper-large-v3-turbo');
  await assert.rejects(x.owner.save(run.id),httpError(409));
});

test('transcription aliases cannot conflict or name an unsupported local model', () => {
  const sourceId='2f4d0884-0e15-4d9d-9535-f89b98bdbb60';
  assert.throws(()=>normalizeVoiceRequest({kind:'stt',sourceId,settings:{modelId:'whisper-large-v3-turbo',model:'Qwen3-ASR-0.6B'}}),httpError(400));
  assert.throws(()=>normalizeVoiceRequest({kind:'stt',sourceId,settings:{modelId:'C:\\private\\model'}}),httpError(400));
  assert.equal(normalizeVoiceRequest({kind:'stt',sourceId,settings:{model:'openai/whisper-large-v3-turbo'}}).settings.modelId,'whisper-large-v3-turbo');
});

const smallId='qwen3-tts-0.6b-custom-voice',cosyId='cosyvoice3-0.5b';
const profile=(modelId,patch={})=>({id:modelId,modelId,ready:true,modelReady:true,runtimeReady:true,languages:['Auto','Korean','English'],voices:modelId===cosyId?[]:[{id:'sohee'}],supportsInstruction:modelId==='qwen3-tts-custom-voice',requiresReference:modelId===cosyId,...patch});
const threeModels=(patch={})=>({tts:profile('qwen3-tts-custom-voice'),tts06:profile(smallId),cosy:profile(cosyId),ttsModels:[profile('qwen3-tts-custom-voice'),profile(smallId),profile(cosyId)],stt:{ready:true},...patch});
const smallSpeech=()=>({kind:'tts',settings:{modelId:smallId,text:'작은 모델로 말해요.',language:'Korean',voice:'sohee',instruction:'',seed:12,format:'wav'}});
const referenceSpeech=(id,patch={})=>({kind:'tts',referenceSourceId:id,settings:{modelId:cosyId,text:'참조 목소리로 새 문장을 말해요.',language:'Auto',instruction:'',referenceText:'안녕하세요. 참조 녹음입니다.',seed:12,format:'wav',...patch}});

test('Qwen low-memory choice preserves its own model and preset settings through generation, save and reopening',async t=>{
  const x=await fixture(t);x.options.runtime.inspect=async()=>threeModels();
  const request=smallSpeech(),submitted=await x.owner.submit(request);request.settings.modelId='qwen3-tts-custom-voice';
  const done=await waitFor(x.owner,submitted.id);assert.equal(done.settings.modelId,smallId);assert.equal(done.result.modelId,smallId);assert.equal(x.calls.speech[0].modelId,smallId);
  await x.owner.save(done.id,{name:'저용량 음성'});assert.equal(x.calls.indexed[0].metadata.musicGeneration.recipeId,smallId);assert.equal(x.calls.indexed[0].metadata.musicGeneration.settings.voice,'sohee');
  await x.owner.close();const restored=await x.open();assert.equal(restored.get(done.id).settings.modelId,smallId);assert.equal(restored.get(done.id).settings.instruction,'');
});

test('a missing low-memory or reference model never uses the ready default Qwen model',async t=>{
  const x=await fixture(t);x.options.runtime.inspect=async()=>threeModels({ttsModels:[profile('qwen3-tts-custom-voice'),profile(smallId,{ready:false,reason:'Download the 0.6B model.'}),profile(cosyId,{ready:false,reason:'Prepare CosyVoice3.'})]});
  await assert.rejects(x.owner.submit(smallSpeech()),error=>error.statusCode===409&&/0.6B/.test(error.message));
  const source=await x.owner.putSource(upload());await assert.rejects(x.owner.submit(referenceSpeech(source.id)),error=>error.statusCode===409&&/CosyVoice3/.test(error.message));assert.equal(x.calls.speech.length,0);
});

test('CosyVoice uses a verified private reference copy and saves its original transcript and revision for remix',async t=>{
  const x=await fixture(t);x.options.runtime.inspect=async()=>threeModels();
  const source=await x.owner.putSource(upload()),request=referenceSpeech(source.id),submitted=await x.owner.submit(request);request.settings.referenceText='Edited after dispatch';
  const done=await waitFor(x.owner,submitted.id),runtimeInput=x.calls.speech[0];
  assert.equal(runtimeInput.modelId,cosyId);assert.equal(runtimeInput.referenceText,'안녕하세요. 참조 녹음입니다.');assert.equal(runtimeInput.voice,undefined);assert.equal(runtimeInput.referenceSourceId,source.id);
  assert.equal(path.dirname(runtimeInput.referencePath),path.join(x.options.directory,'sources'));assert.deepEqual(await fs.readFile(runtimeInput.referencePath),wav());
  assert.equal(done.referenceSource.id,source.id);assert.equal(done.referenceSource.revision,source.revision);assert.equal(done.referenceSource.uploadId,undefined);assert.match(done.referenceSource.url,/^\/api\/voice\/sources\//);
  await x.owner.save(done.id,{name:'참조 음성'});const recipe=x.calls.indexed[0].metadata.musicGeneration;
  assert.equal(recipe.engine,'cosyvoice3');assert.equal(recipe.recipeId,cosyId);assert.equal(recipe.referenceSource.id,source.id);assert.equal(recipe.referenceSource.revision,source.revision);assert.equal(recipe.source.url,source.url);assert.equal(recipe.settings.referenceText,'안녕하세요. 참조 녹음입니다.');assert.equal(JSON.stringify(recipe).includes(x.folder),false);
  await x.owner.close();const restored=await x.open();assert.equal(restored.get(done.id).referenceSource.id,source.id);
  const remixed=await restored.submit({kind:'tts',settings:recipe.settings});await waitFor(restored,remixed.id);assert.equal(x.calls.speech[1].referencePath,runtimeInput.referencePath);assert.equal(x.calls.speech[1].referenceText,runtimeInput.referenceText);
});

test('missing or changed reference audio is explicit and cannot be silently replaced with a preset',async t=>{
  const x=await fixture(t);x.options.runtime.inspect=async()=>threeModels();
  const source=await x.owner.putSource(upload()),folder=path.join(x.options.directory,'sources'),file=(await fs.readdir(folder)).find(name=>name.endsWith('.wav'));
  await fs.unlink(path.join(folder,file));await assert.rejects(x.owner.submit(referenceSpeech(source.id)),error=>error.statusCode===409&&/reference voice recording is missing or changed/.test(error.message));assert.equal(x.calls.speech.length,0);
});

test('reference replacement during synthesis fails instead of publishing misleading saved settings',async t=>{
  const x=await fixture(t);x.options.runtime.inspect=async()=>threeModels();
  x.options.runtime.synthesize=async input=>{await fs.appendFile(input.referencePath,'changed');await fs.writeFile(input.outputPath,wav());return{outputPath:input.outputPath,modelId:cosyId,duration:1};};
  const source=await x.owner.putSource(upload()),submitted=await x.owner.submit(referenceSpeech(source.id));await waitFor(x.owner,submitted.id,'failed');await assert.rejects(x.owner.save(submitted.id),httpError(409));assert.equal(x.calls.indexed.length,0);
});

test('model capabilities reject unsupported directions, preset cloning and invalid languages before inference',async t=>{
  const x=await fixture(t);x.options.runtime.inspect=async()=>threeModels();const source=await x.owner.putSource(upload());
  await assert.rejects(x.owner.submit({...smallSpeech(),settings:{...smallSpeech().settings,instruction:'따뜻하게'}}),error=>error.statusCode===400&&/does not support voice direction/.test(error.message));
  await assert.rejects(x.owner.submit(referenceSpeech(source.id,{voice:'sohee'})),error=>error.statusCode===400&&/reference recording instead of a preset/.test(error.message));
  await assert.rejects(x.owner.submit(referenceSpeech(source.id,{referenceText:''})),error=>error.statusCode===400&&/exact words/.test(error.message));
  await assert.rejects(x.owner.submit(referenceSpeech(source.id,{language:'Hindi'})),error=>error.statusCode===400&&/language supported/.test(error.message));
  await assert.rejects(x.owner.submit(referenceSpeech(source.id,{referencePath:'C:\\private.wav'})),httpError(400));assert.equal(x.calls.speech.length,0);
});

test('model-specific runtime setup passes the selected TTS model while legacy default setup remains valid',async t=>{
  const x=await fixture(t),seen=[];x.options.runtime.setup=async(kind,{modelId})=>seen.push({kind,modelId});
  await x.owner.handle({method:'POST',path:'/api/voice/setup',body:{kind:'tts',modelId:cosyId}});await new Promise(resolve=>setTimeout(resolve,2));assert.deepEqual(seen,[{kind:'tts',modelId:cosyId}]);
  await x.owner.handle({method:'POST',path:'/api/voice/setup',body:{kind:'tts'}});await new Promise(resolve=>setTimeout(resolve,2));assert.equal(seen[1].modelId,'qwen3-tts-custom-voice');
});

test('CosyVoice reference accepts only one immutable source identity and Qwen presets cannot retain unused references',()=>{
  const id='2f4d0884-0e15-4d9d-9535-f89b98bdbb60';
  assert.throws(()=>normalizeVoiceRequest(referenceSpeech(id,{referenceSourceId:'dfead509-363e-45d0-a435-a4aa499da1da'})),httpError(400));
  assert.throws(()=>normalizeVoiceRequest({...smallSpeech(),referenceSourceId:id}),httpError(400));
  assert.throws(()=>normalizeVoiceRequest({kind:'tts',settings:{modelId:smallId,model:'qwen3-tts-custom-voice',text:'Conflicting models'}}),httpError(400));
});

test('reference transcript assistance reuses the selected ASR and immutable source without becoming a main TTS output',async t=>{
  const x=await fixture(t),source=await x.owner.putSource(upload()),request={kind:'stt',purpose:'reference',sourceId:source.id,settings:{modelId:'qwen3-asr-0.6b',language:'Auto'}};
  const submitted=(await x.owner.handle({method:'POST',path:'/api/voice/runs',body:request})).data.run;request.purpose='changed';request.sourceId='later-edit';
  const done=await waitFor(x.owner,submitted.id);assert.equal(done.kind,'stt');assert.equal(done.purpose,'reference');assert.equal(done.source.id,source.id);assert.equal(done.source.revision,source.revision);assert.equal(done.source.uploadId,undefined);assert.equal(done.result.text,'안녕하세요. 음성 테스트입니다.');assert.equal(x.calls.transcription[0].modelId,'qwen3-asr-0.6b');assert.equal(x.calls.transcription[0].purpose,'reference');assert.equal(x.calls.transcription[0].maxDuration,30);assert.equal(x.calls.speech.length,0);assert.equal(x.calls.indexed.length,0);assert.equal(x.calls.saved.length,0);
  assert.equal(x.owner.activityJobs().find(item=>item.id===done.id).purpose,'reference');assert.equal(x.owner.list().items.find(item=>item.id===done.id).purpose,'reference');
  await x.owner.close();const restored=await x.open();assert.equal(restored.get(done.id).purpose,'reference');assert.equal(restored.get(done.id).source.revision,source.revision);assert.equal(restored.get(done.id).result.text,done.result.text);
});

test('reference transcript assistance preserves exact Whisper selection and reports its unavailable state without fallback',async t=>{
  const x=await fixture(t),source=await x.owner.putSource(upload());x.options.runtime.inspect=async()=>({stt:{ready:true},whisper:{ready:true}});
  const request={kind:'stt',purpose:'reference',sourceId:source.id,settings:{modelId:'whisper-large-v3-turbo',language:'Korean'}},submitted=await x.owner.submit(request);const done=await waitFor(x.owner,submitted.id);
  assert.equal(done.result.modelId,'whisper-large-v3-turbo');assert.equal(done.purpose,'reference');assert.equal(x.calls.transcription[0].purpose,'reference');assert.equal(x.calls.transcription[0].maxDuration,30);
  x.options.runtime.inspect=async()=>({stt:{ready:true},whisper:{ready:false,reason:'Prepare Whisper first.'}});
  await assert.rejects(x.owner.submit(request),error=>error.statusCode===409&&/Whisper/.test(error.message));assert.equal(x.calls.transcription.length,1);
});

test('reference assistance purpose is restricted to ASR and does not change the legacy ordinary STT contract',()=>{
  const sourceId='2f4d0884-0e15-4d9d-9535-f89b98bdbb60',ordinary=normalizeVoiceRequest({kind:'stt',sourceId,settings:{language:'Auto'}});
  assert.equal(Object.hasOwn(ordinary,'purpose'),false);
  assert.throws(()=>normalizeVoiceRequest({...speech(),purpose:'reference'}),httpError(400));
  assert.throws(()=>normalizeVoiceRequest({kind:'stt',sourceId,purpose:'other-helper',settings:{language:'Auto'}}),httpError(400));
});

test('a queued reference transcript helper uses normal cancellation without touching the active speech or source',async t=>{
  let release;const gate=new Promise(resolve=>{release=resolve;});
  const x=await fixture(t,{beforeRun:async({kind})=>{if(kind==='tts')await gate;}}),source=await x.owner.putSource(upload()),speechRun=await x.owner.submit(speech());await waitFor(x.owner,speechRun.id,'running');
  const helper=await x.owner.submit({kind:'stt',purpose:'reference',sourceId:source.id,settings:{language:'Auto'}});assert.equal(helper.status,'queued');
  const cancelled=(await x.owner.handle({method:'DELETE',path:`/api/voice/runs/${helper.id}`})).data.run;assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.purpose,'reference');assert.equal(cancelled.source.revision,source.revision);
  release();await waitFor(x.owner,speechRun.id);assert.equal(x.calls.transcription.length,0);
  const preview=await x.owner.handle({method:'GET',path:source.url});assert.deepEqual(await preview.file.handle.readFile(),wav());await preview.file.handle.close();
});

const referenceWav=(duration=3)=>{
  const samples=16000*duration,bytes=Buffer.alloc(44+samples*2);bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVE',8);bytes.write('fmt ',12);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(16000,24);bytes.writeUInt32LE(32000,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(samples*2,40);return bytes;
};
async function writePresets(x,changes={}){
  const bytes=referenceWav(),preset={id:'ko-male',name:'한국어 남성',language:'Korean',gender:'male',file:'ko-male.wav',transcript:'이것은 미리 녹음된 한국어 문장입니다.',duration:3,sha256:createHash('sha256').update(bytes).digest('hex'),attribution:{dataset:'Test speech',creator:'Test recording author',license:'CC-BY-4.0',licenseUrl:'https://creativecommons.org/licenses/by/4.0/',sourceUrl:'https://example.com/test-recording.wav',sampleId:'2000',split:'test',config:'ko_kr'},...changes};
  await fs.mkdir(x.options.presetDirectory,{recursive:true});await fs.writeFile(path.join(x.options.presetDirectory,'ko-male.wav'),bytes);await fs.writeFile(path.join(x.options.presetDirectory,'manifest.json'),JSON.stringify({version:1,presets:[preset]}));return {bytes,preset};
}

test('bundled preset imports a verified immutable reference and preserves its transcript, attribution and exact recipe after save and restart',async t=>{
  const x=await fixture(t),{bytes,preset}=await writePresets(x);x.options.runtime.inspect=async()=>threeModels();
  const catalog=await x.owner.catalog();assert.equal(catalog.voicePresets.length,1);assert.equal(catalog.voicePresets[0].ready,true);assert.equal(catalog.voicePresets[0].referenceText,preset.transcript);assert.equal(catalog.voicePresets[0].file,undefined);
  const source=(await x.owner.handle({method:'POST',path:'/api/voice/sources',body:{presetId:'ko-male'}})).data.source;
  assert.equal(source.presetId,'ko-male');assert.equal(source.presetLabel,preset.name);assert.equal(source.referenceText,preset.transcript);assert.equal(source.sha256,source.revision);assert.deepEqual(source.attribution,preset.attribution);assert.equal(source.uploadId,undefined);assert.equal(source.path,undefined);
  // The reference already has an exact reviewed transcript; no helper ASR runs.
  const run=await x.owner.submit(referenceSpeech(source.id,{referenceText:source.referenceText})),done=await waitFor(x.owner,run.id);assert.equal(x.calls.transcription.length,0);assert.equal(x.calls.speech[0].referenceText,preset.transcript);assert.deepEqual(await fs.readFile(x.calls.speech[0].referencePath),bytes);assert.equal(done.referenceSource.presetId,'ko-male');
  await x.owner.save(run.id);const recipe=x.calls.indexed[0].metadata.musicGeneration;assert.equal(recipe.referenceSource.presetId,'ko-male');assert.equal(recipe.referenceSource.sha256,source.revision);assert.deepEqual(recipe.referenceSource.attribution,preset.attribution);assert.equal(recipe.settings.referenceText,preset.transcript);
  await x.owner.close();await fs.unlink(path.join(x.options.presetDirectory,'ko-male.wav'));const restored=await x.open(),saved=restored.get(run.id);assert.equal(saved.referenceSource.presetId,'ko-male');assert.equal(saved.settings.referenceText,preset.transcript);
  const preview=await restored.handle({method:'GET',path:saved.referenceSource.url});assert.deepEqual(await preview.file.handle.readFile(),bytes);await preview.file.handle.close();
  const again=await restored.submit(referenceSpeech(saved.referenceSource.id,{referenceText:saved.settings.referenceText}));await waitFor(restored,again.id);assert.equal(restored.get(again.id).referenceSource.revision,source.revision);
});

test('preset readiness follows current bytes and refuses corrupt, missing or ambiguous bundled input before adding a source',async t=>{
  const x=await fixture(t);await writePresets(x);
  assert.deepEqual((await x.owner.catalog()).voicePresets.map(row=>row.ready),[true]);
  await fs.writeFile(path.join(x.options.presetDirectory,'ko-male.wav'),referenceWav(4));
  const changed=(await x.owner.catalog()).voicePresets[0];assert.equal(changed.ready,false);assert.match(changed.reason,/reviewed recording/);
  await assert.rejects(x.owner.putSource({presetId:'ko-male'}),httpError(409));
  await assert.rejects(x.owner.putSource({presetId:'../../private.wav'}),httpError(400));
  await assert.rejects(x.owner.putSource({presetId:'ko-male',assetId:'image_other'}),httpError(400));
  await assert.rejects(x.owner.putSource({presetId:'ko-male',dataUrl:upload().dataUrl,name:'fake.wav'}),httpError(400));
  await fs.unlink(path.join(x.options.presetDirectory,'ko-male.wav'));assert.equal((await x.owner.catalog()).voicePresets[0].ready,false);await assert.rejects(x.owner.putSource({presetId:'ko-male'}),httpError(409));
  assert.equal(JSON.parse(await fs.readFile(path.join(x.options.directory,'state.json'),'utf8')).sources.length,0);
});

test('preset manifest paths cannot escape bundled resources and valid digest cannot disguise an invalid reference duration',async t=>{
  const x=await fixture(t),presets=createVoicePresets({directory:x.options.presetDirectory});assert.deepEqual(await presets.list(),[]);
  await writePresets(x,{file:'../outside.wav'});await assert.rejects(presets.load('ko-male'),httpError(500));
  const {preset}=await writePresets(x),bytes=referenceWav(2);preset.sha256=createHash('sha256').update(bytes).digest('hex');await fs.writeFile(path.join(x.options.presetDirectory,'ko-male.wav'),bytes);await fs.writeFile(path.join(x.options.presetDirectory,'manifest.json'),JSON.stringify({version:1,presets:[preset]}));
  assert.equal((await presets.list())[0].ready,false);await assert.rejects(presets.load('ko-male'),error=>error.statusCode===409&&/3 and 30/.test(error.message));
});

test('normalized speech processing metadata belongs to the exact preview file and survives saving and restored result',async t=>{
  const x=await fixture(t),processing={type:'loudness-normalization',version:1,status:'applied',target:{integratedLufs:-18,truePeakDbtp:-1,loudnessRangeLu:11},output:{integratedLufs:-18.04,truePeakDbtp:-1.1}};
  x.options.runtime.synthesize=async input=>{await fs.writeFile(input.outputPath,wav());return {outputPath:input.outputPath,modelId:input.modelId,duration:1,audioProcessing:processing};};
  const run=await x.owner.submit(speech());const done=await waitFor(x.owner,run.id);assert.deepEqual(done.result.audioProcessing,processing);processing.target.integratedLufs=-99;assert.equal(x.owner.get(run.id).result.audioProcessing.target.integratedLufs,-18);
  await x.owner.save(run.id);const recipe=x.calls.indexed[0].metadata.musicGeneration;assert.equal(recipe.audioProcessing.output.integratedLufs,-18.04);assert.equal(recipe.audioProcessing.target.integratedLufs,-18);
  await x.owner.close();const restored=await x.open();assert.deepEqual(restored.get(run.id).result.audioProcessing,recipe.audioProcessing);
});
