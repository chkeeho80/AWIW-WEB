import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { radioSettingsFromGraph, musicSettingsFromGraph } from '../backend/gallery-audio.mjs';
import { createGalleryVideoProcessor } from '../backend/gallery-video.mjs';
import { createGalleryService } from '../backend/gallery.mjs';
import { GALLERY_AUDIO_METADATA_REVISION, GALLERY_METADATA_REVISION } from '../backend/gallery-metadata.mjs';
import { compileRadioWorkflow } from '../backend/comfy-radio-workflow.mjs';
import { compileMusicWorkflow } from '../backend/comfy-music-workflow.mjs';
import { musicFixtureSchemas, musicFixtureSettings } from './helpers/comfy-music-fixture.mjs';

const require = createRequire(import.meta.url), exec = promisify(execFile);
const model = 'Qwen3-TTS-12Hz-1.7B-CustomVoice', revision = 'a'.repeat(64), backgroundFile = 'awiw_radio/' + revision + '.flac';
const settings = () => ({ model, language: 'Korean', seed: 42, format: 'flac', folder: 'Radio/Station',
  cast: [{ id: 'narrator', name: '해설자', speaker: 'sohee', instruct: '따뜻하고 차분하게 말해 주세요.' }, { id: 'traveler', name: '여행자', speaker: 'ryan', instruct: '조금 놀란 목소리로 말해 주세요.' }],
  lines: [{ id: 'line_one', castId: 'narrator', text: '막차가 떠난 역은 고요해졌다.', pause: 0.4 }, { id: 'line_two', castId: 'traveler', text: '그런데 왜 저기 불이 켜져 있죠?', pause: 0.8 }],
  background: { assetId: 'audio_rain', volumeDb: -24, loop: true },
});
function schemas() {
  const result = musicFixtureSchemas();
  Object.assign(result, {
    AWIWRadioSpeech: { input: { required: { model: [[model], {}], language: [['Korean', 'English'], {}], script_json: ['STRING', {}], seed: ['INT', { min: 0, max: Number.MAX_SAFE_INTEGER, control_after_generate: true }] } }, output: ['AUDIO'] },
    AWIWRadioMix: { input: { required: { audio: ['AUDIO'], background: ['AUDIO'], volume_db: ['FLOAT', { min: -60, max: 0 }], loop: ['BOOLEAN'] } }, output: ['AUDIO'] },
    LoadAudio: { input: { required: { audio: [[backgroundFile], {}] } }, output: ['AUDIO'], python_module: 'comfy_extras.nodes_audio' },
  });
  return result;
}
function compiled() {
  return compileRadioWorkflow({ settings: settings(), schemas: schemas(), backgroundFile, backgroundRevision: revision, backgroundName: '밤비.flac', now: new Date(2026, 8, 30) });
}
const archive = value => ({ nodes: [], links: [], extra: { awiw_composer: { version: 1, kind: 'radio', settings: value } } });

test('Radio archive round trips immutable cast voices, directions, dialogue, pauses and background provenance', () => {
  const result = compiled(), parsed = radioSettingsFromGraph(result.prompt, result.graph);
  assert.deepEqual(parsed, result.settings);
  assert.equal(parsed.background.assetId, 'audio_rain'); assert.equal(parsed.background.revision, revision); assert.equal(parsed.background.filename, '밤비.flac');
  assert.equal(musicSettingsFromGraph(result.prompt, result.graph), null);
  parsed.cast[0].instruct = 'Changed'; parsed.lines[0].text = 'Changed'; parsed.background.filename = 'Changed';
  assert.notEqual(parsed.cast[0].instruct, result.settings.cast[0].instruct); assert.notEqual(parsed.lines[0].text, result.settings.lines[0].text);
  assert.equal(result.settings.background.filename, '밤비.flac');
});

test('Radio archive retains nonspoken notes, explicit narrator role and line delivery independently of speech inputs', () => {
  const value=settings();value.cast[0].role='narrator';value.cast[1].role='character';
  Object.assign(value.lines[0],{note:'해설자는 창밖을 가리킨다.',instruct:'Brief and calm.'});
  const result=compileRadioWorkflow({settings:value,schemas:schemas(),backgroundFile,backgroundRevision:revision,backgroundName:'밤비.flac'});
  const parsed=radioSettingsFromGraph(result.prompt,result.graph);
  assert.deepEqual(parsed,result.settings);assert.equal(parsed.lines[0].note,value.lines[0].note);assert.equal(parsed.cast[0].role,'narrator');
  const fallback=radioSettingsFromGraph(result.prompt);
  assert.equal(Object.hasOwn(fallback.lines[0],'note'),false);assert.equal(Object.hasOwn(fallback.cast[0],'role'),false);
  assert.equal(fallback.lines[0].instruct,value.lines[0].instruct);assert.equal(fallback.lines[0].text,value.lines[0].text);
  parsed.lines[0].note='Changed';assert.equal(result.settings.lines[0].note,value.lines[0].note);
});

test('Native speech graph fallback requires a real connected audio saver and never derives asset paths', () => {
  const result = compiled(), parsed = radioSettingsFromGraph(result.prompt);
  assert.deepEqual(parsed.cast, result.settings.cast); assert.deepEqual(parsed.lines, result.settings.lines);
  assert.equal(parsed.model, model); assert.equal(parsed.language, 'Korean'); assert.equal(parsed.seed, 42); assert.equal(parsed.format, 'flac');
  assert.equal(parsed.background, null); assert.equal(parsed.folder, ''); assert.equal(JSON.stringify(parsed).includes(backgroundFile), false);
  assert.equal(musicSettingsFromGraph(result.prompt), null);
  const disconnected = structuredClone(result.prompt);
  const saver = Object.values(disconnected).find(node => node.class_type === 'SaveAudioAdvanced'); saver.inputs.audio = ['unrelated', 0];
  assert.equal(radioSettingsFromGraph(disconnected), null);
  const multiple = { ...result.prompt, unrelated: structuredClone(Object.values(result.prompt).find(node => node.class_type === 'AWIWRadioSpeech')) };
  assert.equal(radioSettingsFromGraph(multiple), null);
});

test('Corrupt or non-Radio archives reject unsafe paths and cannot fall back to another recipe', () => {
  const graph = compiled().prompt, good = compiled().settings;
  const invalid = [
    { ...good, model: 'C:/outside/model' }, { ...good, model: '../model' }, { ...good, model: '/outside/model' },
    { ...good, folder: '../outside' }, { ...good, folder: 'C:/outside' }, { ...good, seed: '42' }, { ...good, language: 'Auto' },
    { ...good, cast: [] }, { ...good, lines: [{ ...good.lines[0], castId: 'invented' }] },
    { ...good, background: { ...good.background, url: 'https://example.com/music.mp3' } },
    { ...good, background: { ...good.background, filename: 'C:/outside/song.flac' } },
    { ...good, background: { ...good.background, revision: 'changed' } },
  ];
  for (const value of invalid) assert.equal(radioSettingsFromGraph(graph, archive(value)), null);
  assert.equal(radioSettingsFromGraph(graph, { extra: { awiw_composer: { version: 2, kind: 'radio', settings: good } } }), null);
  assert.equal(radioSettingsFromGraph(graph, { extra: { awiw_composer: { version: 1, kind: 'music', settings: good } } }), null);
  assert.equal(radioSettingsFromGraph(graph, archive(null)), null);
  const corrupt = structuredClone(graph); Object.values(corrupt).find(node => node.class_type === 'AWIWRadioSpeech').inputs.script_json = '{invalid';
  assert.equal(radioSettingsFromGraph(corrupt), null);
  assert.equal(radioSettingsFromGraph({ title: 'Generate a radio drama now' }), null);
});

test('Normal Music archive and native fallback stay unchanged and Radio is not misclassified as Music', () => {
  const music = compileMusicWorkflow({ settings: musicFixtureSettings(), schemas: musicFixtureSchemas() });
  assert.deepEqual(musicSettingsFromGraph(music.prompt, music.graph), { recipeId: 'yue2', ...music.settings });
  assert.equal(radioSettingsFromGraph(music.prompt, music.graph), null); assert.equal(radioSettingsFromGraph(music.prompt), null);
  assert.equal(musicSettingsFromGraph(music.prompt).lyrics, music.settings.lyrics);
  const mixed = { ...music.prompt, radio_node: Object.values(compiled().prompt).find(node => node.class_type === 'AWIWRadioSpeech') };
  assert.equal(musicSettingsFromGraph(mixed), null, 'Dialogue plus generated background music is not a standalone Music recipe');
});

test('Real native audio tags retain Radio settings and ordinary audio facts without modifying the original', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'awiw-radio-metadata-')), scratchDir = path.join(directory, 'scratch');
  await fs.mkdir(scratchDir);
  const result = compiled(), file = path.join(directory, 'radio.flac');
  result.graph.extra.awiw_composer.title = 'Archived episode title';
  await exec(require('ffmpeg-static'), ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '0.1',
    '-metadata', 'title=The last train', '-metadata', 'artist=AWIW cast', '-metadata', 'prompt=' + JSON.stringify(result.prompt), '-metadata', 'workflow=' + JSON.stringify(result.graph), file], { windowsHide: true, timeout: 15000 });
  const original = await fs.readFile(file), handle = await fs.open(file, 'r'), processor = createGalleryVideoProcessor({ scratchDir });
  t.after(async () => { await processor.close(); await handle.close(); assert.ok(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep)); await fs.rm(directory, { recursive: true, force: true }); });
  const metadata = await processor.readAudio(handle, (await handle.stat()).size, { filename: path.basename(file) });
  assert.equal(metadata.status, 'available'); assert.equal(metadata.mediaType, 'audio'); assert.equal(metadata.audio.sampleRate, 24000); assert.equal(metadata.audio.channels, 1);
  assert.equal(metadata.audio.title, 'The last train'); assert.equal(metadata.audio.artist, 'AWIW cast'); assert.ok(metadata.audio.duration > 0);
  assert.deepEqual(metadata.radio.settings, result.settings); assert.equal(metadata.music, undefined); assert.ok(metadata.promptGraph); assert.ok(metadata.workflow);
  assert.deepEqual(await fs.readFile(file), original); assert.deepEqual(await fs.readdir(scratchDir), []);
});

test('Radio episode title falls back to a validated archive without overriding ordinary tags or Music titles', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'awiw-radio-title-')), scratchDir = path.join(directory, 'scratch'), file = path.join(directory, 'audio.flac');
  await fs.mkdir(scratchDir); await fs.writeFile(file, 'source audio');
  const handle = await fs.open(file, 'r'), size = (await handle.stat()).size;
  let tags;
  const processor = createGalleryVideoProcessor({ scratchDir, spawnProcess: () => {
    const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.kill = () => { queueMicrotask(() => child.emit('close', null)); return true; };
    queueMicrotask(() => { child.stdout.end(JSON.stringify({ streams: [{ codec_type: 'audio', codec_name: 'flac', sample_rate: 24000, channels: 1 }], format: { duration: 1, tags } })); child.emit('close', 0); });
    return child;
  } });
  t.after(async () => { await processor.close(); await handle.close(); assert.ok(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep)); await fs.rm(directory, { recursive: true, force: true }); });
  const read = async (result, title, extra = {}) => {
    result.graph.extra.awiw_composer.title = title;
    tags = { prompt: JSON.stringify(result.prompt), workflow: JSON.stringify(result.graph), ...extra };
    return processor.readAudio(handle, size, { filename: 'audio.flac' });
  };
  assert.equal((await read(compiled(), '  막차 이후  ')).audio.title, '막차 이후');
  assert.equal((await read(compiled(), 'Archived episode', { TITLE: 'Container episode' })).audio.title, 'Container episode');
  for (const title of [undefined, null, 12, '', '   ', 'a'.repeat(161), 'Invalid\0title']) assert.equal((await read(compiled(), title)).audio.title, '');
  const invalid = compiled(); invalid.graph.extra.awiw_composer.settings.cast = [];
  assert.equal((await read(invalid, 'Broken recipe title')).audio.title, '');
  const music = compileMusicWorkflow({ settings: musicFixtureSettings(), schemas: musicFixtureSchemas() });
  assert.equal((await read(music, 'Music archive title')).audio.title, '');
  assert.equal((await read(music, 'Music archive title', { title: 'Music container title' })).audio.title, 'Music container title');
  assert.deepEqual(await fs.readdir(scratchDir), []);
});

test('Restart refreshes previously cached ordinary Radio audio while retaining current image metadata', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'awiw-radio-cache-')), source = path.join(directory, 'media'), dataDir = path.join(directory, 'data');
  let service;
  t.after(async () => { await service?.close(); assert.ok(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep)); await fs.rm(directory, { recursive: true, force: true }); });
  await fs.mkdir(source);
  const result = compiled(), file = path.join(source, 'episode.flac'); result.graph.extra.awiw_composer.title = '  막차 이후  ';
  await exec(require('ffmpeg-static'), ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '0.1',
    '-metadata', 'prompt=' + JSON.stringify(result.prompt), '-metadata', 'workflow=' + JSON.stringify(result.graph), file], { windowsHide: true, timeout: 15000 });
  await sharp({ create: { width: 4, height: 4, channels: 3, background: '#789' } }).png().toFile(path.join(source, 'picture.png'));
  const original = await fs.readFile(file);
  service = await createGalleryService({ dataDir, preparationDelayMs: 60000 });
  await service.addSource(source); await service.waitForPreparation();
  const audioId = service.listImages({ mediaType: 'audio' }).items[0].id, imageId = service.listImages({ mediaType: 'image' }).items[0].id;
  const before = await service.detail(audioId);
  assert.deepEqual(before.metadata.radio.settings, result.settings); assert.equal(before.metadata.audio.title, '막차 이후');
  await service.close(); service = null;
  const readRow = (db, id) => db.prepare('SELECT metadata,metadata_revision,metadata_signature,signature FROM images WHERE id=?').get(id);
  let originalImage;
  const db = new DatabaseSync(path.join(dataDir, 'gallery.sqlite3'));
  try {
    originalImage = readRow(db, imageId); assert.equal(originalImage.metadata_revision, GALLERY_METADATA_REVISION);
    const row = readRow(db, audioId); assert.equal(row.metadata_revision, GALLERY_AUDIO_METADATA_REVISION);
    const old = JSON.parse(row.metadata); delete old.radio; old.audio.title = '';
    db.prepare('UPDATE images SET metadata=?,metadata_revision=2 WHERE id=?').run(JSON.stringify(old), audioId);
  } finally { db.close(); }
  service = await createGalleryService({ dataDir, preparationDelayMs: 60000 });
  await service.waitForScans();
  const recovered = await service.detail(audioId);
  assert.deepEqual(recovered.metadata.radio.settings, result.settings); assert.equal(recovered.metadata.audio.title, '막차 이후');
  assert.equal(recovered.metadata.music, undefined); assert.equal(recovered.metadata.audio.sampleRate, 24000);
  const reopened = new DatabaseSync(path.join(dataDir, 'gallery.sqlite3'), { readOnly: true });
  try {
    assert.equal(readRow(reopened, audioId).metadata_revision, GALLERY_AUDIO_METADATA_REVISION);
    assert.deepEqual(readRow(reopened, imageId), originalImage, 'Current image metadata is not globally invalidated by the audio extractor upgrade');
  } finally { reopened.close(); }
  assert.deepEqual(await fs.readFile(file), original);
});
