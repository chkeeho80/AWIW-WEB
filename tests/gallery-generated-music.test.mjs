import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffmpeg from 'ffmpeg-static';
import { createGalleryService } from '../backend/gallery.mjs';

const exec = promisify(execFile);
const signature = info => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].map(String).join(':');
const settings = () => ({ recipeId: 'ace-step-1.5', checkpoint: 'ACE/ace_step_1.5_turbo.safetensors', style: 'Warm piano, gentle percussion',
  lyrics: '[Instrumental]', maxDuration: 30, seed: 123456, steps: 8, planning: 'off', format: 'flac', folder: 'Music/Keep',
  bpm: 92, keyscale: 'D major', timesignature: '4/4', language: 'en', instrumental: true });
const generation = () => ({ environmentId: 'owner-environment', promptId: 'immutable-native-job', fileIndex: 1,
  recipeId: 'ace-step-1.5', origin: 'composer-music', createdAt: '2026-10-17T00:00:00.000Z', settings: settings() });
async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(tmpdir(), 'awiw-gallery-generated-music-')), output = path.join(directory, 'output'), dataDir = path.join(directory, 'data');
  await fs.mkdir(output);
  let service = await createGalleryService({ dataDir, preparationDelayMs: 60000 });
  t.after(async () => { await service.close(); assert.equal(path.dirname(path.resolve(directory)), path.resolve(tmpdir())); await fs.rm(directory, { recursive: true, force: true }); });
  const audio = async (filename = 'Music_00001_.flac', hz = 440) => {
    const file = path.join(output, filename); await fs.mkdir(path.dirname(file), { recursive: true });
    await exec(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=${hz}:sample_rate=24000`, '-t', '0.12', '-threads', '1', file], { windowsHide: true, timeout: 15000 });
    return file;
  };
  return { output, audio, get service() { return service; }, async reopen() { await service.close(); service = await createGalleryService({ dataDir, preparationDelayMs: 60000 }); } };
}

test('Voice speech retains its own recipe and never becomes a Music generation',async t=>{
  const f=await fixture(t),file=await f.audio('Voice/speech.wav');
  const recipe={kind:'voice',runId:'voice-run-1',promptId:'voice-run-1',fileIndex:0,settings:{modelId:'qwen3-tts-custom-voice',text:'안녕하세요.',language:'Korean',voice:'sohee',instruction:'Calm',seed:7}};
  const receipt=await f.service.indexGeneratedMusic(file,{musicGeneration:recipe,outputRoot:f.output});
  await f.reopen();
  const detail=await f.service.detail(receipt.assetId);
  assert.deepEqual(detail.voiceGeneration,recipe);
  assert.deepEqual(detail.metadata.voice.settings,recipe.settings);
  assert.equal(detail.musicGeneration,undefined);assert.equal(detail.metadata.music?.settings,undefined);
});

test('Cosy reference identity and exact transcript survive audio asset storage and reopen',async t=>{
  const f=await fixture(t),file=await f.audio('Voice/reference-voice.wav');
  const referenceSource={id:'reference-id',revision:'original-audio-sha',name:'My reference.wav',assetId:'original-asset',url:'/api/voice/sources/reference-id/file'};
  const settings={modelId:'cosyvoice3-0.5b',text:'새로운 문장을 읽어요.',language:'Korean',seed:7,format:'wav',referenceSourceId:referenceSource.id,referenceText:'참조 녹음의 정확한 대사입니다.'};
  const recipe={kind:'voice',engine:'cosyvoice3',recipeId:settings.modelId,runId:'voice-reference-run',promptId:'voice-reference-run',fileIndex:0,settings,source:referenceSource,referenceSource};
  const expected=structuredClone(recipe),receipt=await f.service.indexGeneratedMusic(file,{musicGeneration:recipe,outputRoot:f.output});
  settings.referenceText='Later editing must not change the asset';referenceSource.name='Changed only in the caller';
  await f.reopen();const detail=await f.service.detail(receipt.assetId);
  assert.deepEqual(detail.voiceGeneration,expected);assert.deepEqual(detail.metadata.voice.settings,expected.settings);assert.deepEqual(detail.metadata.voice.referenceSource,expected.referenceSource);
  assert.equal(detail.metadata.voice.settings.modelId,'cosyvoice3-0.5b');assert.equal(detail.metadata.music?.settings,undefined);
});

test('generated Music indexes the existing original, stores exact immutable settings and survives reopen', async t => {
  const f = await fixture(t), file = await f.audio(), bytes = await fs.readFile(file), original = generation();
  const expected = structuredClone(original); Object.freeze(original.settings); Object.freeze(original);
  const receipt = await f.service.indexGeneratedMusic(file, { musicGeneration: original, outputRoot: f.output,
    expectedSignature: signature(await fs.lstat(file, { bigint: true })) });
  assert.equal(receipt.path, file); assert.equal(f.service.listImages({ mediaType: 'audio' }).total, 1);
  assert.equal(f.service.listImages({ mediaType: 'video' }).total, 0); assert.equal(f.service.listImages({ mediaType: 'image' }).total, 0);
  const first = await f.service.detail(receipt.assetId);
  assert.equal(first.mediaType, 'audio'); assert.deepEqual(first.musicGeneration, expected);
  assert.deepEqual(first.metadata.music.settings, expected.settings); assert.equal(first.videoGeneration, undefined); assert.equal(first.directorFilm, undefined);
  assert.notStrictEqual(first.metadata.music.settings, first.musicGeneration.settings);
  first.musicGeneration.settings.seed = 1; first.metadata.music.settings.style = 'Changed only in caller';
  assert.deepEqual((await f.service.detail(receipt.assetId)).musicGeneration, expected); assert.deepEqual(original, expected);
  await f.reopen(); const restored = await f.service.detail(receipt.assetId);
  assert.deepEqual(restored.musicGeneration, expected); assert.deepEqual(restored.metadata.music.settings, expected.settings);
  assert.equal(restored.musicGeneration.environmentId, 'owner-environment'); assert.equal(restored.musicGeneration.promptId, 'immutable-native-job'); assert.equal(restored.musicGeneration.fileIndex, 1);
  assert.deepEqual(await fs.readFile(file), bytes); assert.deepEqual(await fs.readdir(f.output), [path.basename(file)]);
});

test('repeated indexing keeps the stable asset and input settings are detached from callers', async t => {
  const f = await fixture(t), file = await f.audio(), value = generation(), expected = structuredClone(value);
  const first = await f.service.indexGeneratedMusic(file, { musicGeneration: value, outputRoot: f.output });
  value.environmentId = 'different-owner'; value.promptId = 'different-job'; value.settings.lyrics = 'Changed draft';
  assert.deepEqual((await f.service.detail(first.assetId)).musicGeneration, expected);
  const second = await f.service.indexGeneratedMusic(file, { musicGeneration: structuredClone(expected), outputRoot: f.output });
  assert.equal(first.assetId, second.assetId); assert.equal(f.service.listImages({ mediaType: 'audio' }).total, 1);
  assert.equal(f.service.listSources().length, 1); assert.equal(f.service.listSources()[0].watchEnabled, false);
});

test('replacing audio invalidates its recipe without a watcher and the same old job cannot relink it', async t => {
  const f = await fixture(t), file = await f.audio(), original = generation();
  const receipt = await f.service.indexGeneratedMusic(file, { musicGeneration: original, outputRoot: f.output });
  await f.service.detail(receipt.assetId); await f.audio(path.basename(file), 880);
  const replaced = await f.service.detail(receipt.assetId);
  assert.equal(replaced.musicGeneration, undefined); assert.equal(replaced.metadata.music?.settings, undefined);
  await assert.rejects(f.service.indexGeneratedMusic(file, { musicGeneration: original, outputRoot: f.output }), error => error.statusCode === 409 && /replaced/.test(error.message));
  await f.reopen(); assert.equal((await f.service.detail(receipt.assetId)).musicGeneration, undefined);
  const next = generation(); next.promptId = 'new-native-job'; next.settings.seed = 987;
  const linked = await f.service.indexGeneratedMusic(file, { musicGeneration: next, outputRoot: f.output });
  assert.equal(linked.assetId, receipt.assetId); assert.deepEqual((await f.service.detail(linked.assetId)).musicGeneration, next);
  assert.equal(original.promptId, 'immutable-native-job'); assert.equal(original.settings.seed, 123456);
});

test('a changed expected file signature is rejected before registration and video paths remain separate', async t => {
  const f = await fixture(t), file = await f.audio(), stale = signature(await fs.lstat(file, { bigint: true }));
  await f.audio(path.basename(file), 660);
  await assert.rejects(f.service.indexGeneratedMusic(file, { musicGeneration: generation(), outputRoot: f.output, expectedSignature: stale }), error => error.statusCode === 409);
  assert.equal(f.service.listSources().length, 0); assert.equal(f.service.listImages({ mediaType: 'audio' }).total, 0);
  await assert.rejects(f.service.indexGeneratedMusic(path.join(f.output, 'video.mp4'), { musicGeneration: generation() }), error => error.statusCode === 400);
  await assert.rejects(f.service.indexSavedFilm(file, { videoGeneration: generation() }), error => error.statusCode === 400);
  await assert.rejects(f.service.indexGeneratedMusic('relative.flac', { musicGeneration: generation() }), error => error.statusCode === 400);
});

test('supported real audio containers retain their own saved format and legacy saved films still index', async t => {
  const f = await fixture(t);
  for (const format of ['wav', 'flac', 'mp3']) {
    const file = await f.audio('Music.' + format), value = generation(); value.settings.format = format; value.fileIndex = ['wav', 'flac', 'mp3'].indexOf(format);
    const receipt = await f.service.indexGeneratedMusic(file, { musicGeneration: value, outputRoot: f.output });
    const detail = await f.service.detail(receipt.assetId);
    assert.equal(detail.format, format); assert.equal(detail.metadata.music.settings.format, format);
    assert.deepEqual(detail.musicGeneration, value); assert.ok(detail.metadata.audio.duration > 0);
  }
  const video = path.join(f.output, 'Film.mp4');
  await exec(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:r=4', '-t', '0.25', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '1', video], { windowsHide: true, timeout: 15000 });
  const film = { projectId: 'old-project', filmId: 'old-film', source: 'Director' }, receipt = await f.service.indexSavedFilm(video, { film });
  const detail = await f.service.detail(receipt.assetId); assert.deepEqual(detail.directorFilm, film); assert.equal(detail.musicGeneration, undefined);
  assert.equal(f.service.listImages({ mediaType: 'audio' }).total, 3); assert.equal(f.service.listImages({ mediaType: 'video' }).total, 1);
});
