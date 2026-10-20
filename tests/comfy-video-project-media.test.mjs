import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import sharp from 'sharp';
import { createComfyVideoProjectMedia, validateAnimatedWebpExport } from '../backend/comfy-video-project-media.mjs';
import { createDirectorFilmSave } from '../backend/director-film-save.mjs';

const require = createRequire(import.meta.url), ffmpeg = require('ffmpeg-static');
async function temporary(t) {
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'awiw-project-media-'));
  t.after(async () => {
    const resolved = path.resolve(folder);
    assert.ok(resolved.startsWith(path.resolve(tmpdir()) + path.sep) && path.basename(resolved).startsWith('awiw-project-media-'));
    await fs.rm(resolved, { recursive: true, force: true });
  });
  return folder;
}
function process(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args, { shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); let text = '';
    child.stderr.on('data', data => { text += data; }); child.on('error', reject);
    child.on('close', code => code ? reject(new Error(text)) : resolve());
  });
}
async function color(filename, color, size, fps, duration) {
  await process(['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', `color=c=${color}:s=${size}:r=${fps}:d=${duration}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '1', '-n', filename]);
}
const status = code => error => error.statusCode === code;
test('job revisions pin the resolved owner consistently across take inspection and timeline continuation', async t => {
  const folder = await temporary(t), input = path.join(folder, 'take.mp4');
  await color(input, 'blue', '96x64', 12, 1);
  const resolutions = [];
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'media'), resolveJobFile: async environmentId => { resolutions.push(environmentId); return { path: input }; } });
  t.after(() => service.close());
  const implicit = { source: { kind: 'job', promptId: 'take', fileIndex: 0 } };
  const explicit = { source: { ...implicit.source, environmentId: 'execution-env' } };
  const inspected = await service.probe('execution-env', explicit);
  const timeline = await service.probe('execution-env', implicit);
  assert.equal(inspected.revision, timeline.revision);
  const endpoint = await service.frame('execution-env', { ...implicit, sourceRevision: inspected.revision, time: 0.5 });
  assert.ok(endpoint.dataUrl.startsWith('data:image/'));
  const fromOtherOwner = await service.probe('project-owner', explicit);
  assert.equal(fromOtherOwner.revision, inspected.revision);
  assert.notEqual((await service.probe('other-env', implicit)).revision, inspected.revision);
  assert.deepEqual(resolutions.slice(0, 4), Array(4).fill('execution-env'));
  await fs.appendFile(input, 'changed');
  await assert.rejects(service.frame('execution-env', { ...implicit, sourceRevision: inspected.revision, time: 0.5 }), status(409));
});
test('assembly identity pins actual source revisions and output options while ignoring authoring labels and placement IDs', async t => {
  const folder = await temporary(t), input = path.join(folder, 'input.mp4'); await fs.writeFile(input, 'fixture input');
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'media'), resolveJobFile: async () => ({ path: input }) }); t.after(() => service.close());
  const clip = { promptId: 'take', fileIndex: 0, timelineId: 'placement', trimStart: 0, trimEnd: 1 };
  const first = await service.assemblyKey('env', { name: 'First work', projectId: 'work', clips: [clip], format: 'mp4' });
  assert.equal(await service.assemblyKey('env', { name: 'Renamed work', projectId: 'other label', clips: [{ ...clip, timelineId: 'new-placement' }], format: 'mp4' }), first);
  for (const patch of [{ format: 'webm' }, { width: 640 }, { fps: 24 }, { clips: [{ ...clip, trimStart: .2 }] }]) assert.notEqual(await service.assemblyKey('env', { clips: [clip], format: 'mp4', ...patch }), first);
  const current = await service.openSource('env', { promptId: 'take', fileIndex: 0 }); await current.handle.close();
  await fs.writeFile(input, 'different source content');
  assert.notEqual(await service.assemblyKey('env', { clips: [clip], format: 'mp4' }), first);
  await assert.rejects(service.assemblyKey('env', { clips: [{ ...clip, sourceRevision: current.cacheKey.slice('project-source-'.length) }], format: 'mp4' }), status(409));
});

test('existing assemblies save offline and internal film, preview and visible output recover together after restart', async t => {
  const folder = await temporary(t), directory = path.join(folder, 'private', 'media'), id = randomUUID(), assetId = 'image_saved_film'; await fs.mkdir(directory, { recursive: true });
  const record = { version: 1, id, environmentId: 'env', projectId: 'project', name: 'Saved film', filename: 'Saved film.webm', format: 'webm', status: 'complete', hasPreview: true, clips: [{ promptId: 'take', fileIndex: 0 }], duration: 2.25 };
  const film = path.join(directory, id + '.webm'), preview = path.join(directory, id + '.preview.mp4');
  await fs.writeFile(path.join(directory, id + '.json'), JSON.stringify(record)); await fs.writeFile(film, 'film bytes'); await fs.writeFile(preview, 'preview bytes');
  const gallery = { async indexSavedFilm(path) { return { path, assetId }; }, async refreshSavedFilm() {} };
  const saveOptions = { directory: path.join(folder, 'private', 'saves'), appRoot: path.join(folder, 'app'), gallery };
  let filmSave = await createDirectorFilmSave(saveOptions);
  const options = { directory, resolveJobFile: () => { throw Error('Completed film save must work without resolving Comfy clips'); } };
  let service = await createComfyVideoProjectMedia({ ...options, filmSave }); t.after(() => service.close());
  const saved = await service.saveFilm('env', id);
  assert.equal(saved.saveStatus, 'saved'); assert.equal(saved.assetId, assetId); assert.equal(saved.duration, 2.25);
  const deleted = await service.trashExport('env', id); assert.ok(deleted.deletedAt); assert.equal(deleted.fileAvailable, false); assert.equal(deleted.outputAvailable, false);
  for (const file of [film, preview, saved.outputPath]) await assert.rejects(fs.readFile(file), { code: 'ENOENT' });
  await assert.rejects(service.open('env', id), status(404));
  await service.close(); filmSave = await createDirectorFilmSave(saveOptions); service = await createComfyVideoProjectMedia({ ...options, filmSave });
  assert.ok((await service.get('env', id)).deletedAt);
  await fs.writeFile(saved.outputPath, 'occupied by another film');
  await assert.rejects(service.restoreExport('env', id), status(409));
  assert.equal(await fs.readFile(saved.outputPath, 'utf8'), 'occupied by another film'); await assert.rejects(fs.readFile(film), { code: 'ENOENT' });
  await fs.unlink(saved.outputPath); const restored = await service.restoreExport('env', id);
  assert.equal(restored.deletedAt, null); assert.equal(restored.saveStatus, 'saved'); assert.equal(restored.assetId, assetId); assert.equal(restored.fileAvailable, true);
  assert.equal(await fs.readFile(film, 'utf8'), 'film bytes'); assert.equal(await fs.readFile(preview, 'utf8'), 'preview bytes'); assert.equal(await fs.readFile(saved.outputPath, 'utf8'), 'film bytes');
  await assert.rejects(service.trashExport('foreign', id), status(404));
});

test('restored exports expose only verified current storage paths and file sizes without rewriting receipts', async t => {
  const folder = await temporary(t), directory = path.join(folder, 'media'), id = randomUUID();
  await fs.mkdir(directory);
  const filename = path.join(directory, id + '.mp4'), recordFile = path.join(directory, id + '.json');
  const record = { version: 1, id, environmentId: 'env', projectId: 'saved-project', name: 'Saved film', filename: 'Saved film.mp4', format: 'mp4', status: 'complete',
    clips: [{ promptId: 'saved-clip', fileIndex: 0 }], storagePath: 'C:/old-installation/film.mp4', storageFolder: 'C:/old-installation', sizeBytes: 999 };
  const saved = JSON.stringify(record), bytes = Buffer.from('saved-output');
  await fs.writeFile(recordFile, saved); await fs.writeFile(filename, bytes);
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile: async () => { throw Error('Storage metadata must not rerun source resolution.'); } });
  t.after(() => service.close());
  const current = await service.get('env', id), root = await fs.realpath(directory);
  assert.equal(current.storagePath, path.join(root, id + '.mp4')); assert.equal(current.storageFolder, root);
  assert.equal(current.sizeBytes, bytes.length); assert.equal(current.fileAvailable, true); assert.equal(current.filename, 'Saved film.mp4');
  assert.equal(await fs.readFile(recordFile, 'utf8'), saved);
  const opened = await service.open('env', id); assert.equal(opened.path, current.storagePath); await opened.handle.close();
  await assert.rejects(service.get('foreign-env', id), status(404));
  await assert.rejects(service.open('foreign-env', id), status(404));
  await fs.unlink(filename);
  const missing = await service.get('env', id);
  assert.equal(missing.status, 'complete'); assert.equal(missing.fileAvailable, false);
  for (const key of ['storagePath', 'storageFolder', 'sizeBytes']) assert.equal(key in missing, false);
  await fs.mkdir(filename);
  assert.equal((await service.get('env', id)).fileAvailable, false, 'A directory must never be reported as a saved video file');
  assert.equal(await fs.readFile(recordFile, 'utf8'), saved);
});

test('timeline sources retain each generated clip environment while assembly stays in its project', async t => {
  const folder=await temporary(t),input=path.join(folder,'mixed-origin.mp4'),calls=[];
  await color(input,'blue','96x64',10,.4);
  const service=await createComfyVideoProjectMedia({directory:path.join(folder,'media'),resolveJobFile:async(env,promptId,index)=>{calls.push({env,promptId,index});return{path:input};}});
  t.after(()=>service.close());
  const source={kind:'job',promptId:'new-engine-job',fileIndex:0,environmentId:'execution-target'};
  const info=await service.probe('authoring-owner',{source});assert.match(info.url,/\/environments\/execution-target\/video\/project-sources\/job\/new-engine-job/);
  const result=await service.export('authoring-owner',{projectId:'mixed-project',clips:[{source}]});
  assert.equal(result.environmentId,'authoring-owner');assert.ok(calls.length>=2);assert.ok(calls.every(row=>row.env==='execution-target'));
  assert.ok((await fs.stat(input)).size>0);
  await assert.rejects(service.probe('authoring-owner',{source:{...source,environmentId:'../../outside'}}),status(400));
});
test('AI export restores each clip once, keeps original trimmed audio and commits upscale provenance', async t => {
  const folder = await temporary(t), input = path.join(folder, 'source.mp4'), directory = path.join(folder, 'media');
  await process(['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=c=red:s=96x64:r=10:d=1', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-threads', '1', '-n', input]);
  const settings = { engine: 'seedvr2', model: 'seedvr2_7b_fp8_e4m3fn.safetensors', vae: 'seedvr2_ema_vae_fp16.safetensors', scale: 2 }, calls = [], progress = [], owners = [], targets = [];
  const binding = { environmentId: 'live-engine', identity: 'live-installation' };
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile: async env => { owners.push(env); return { path: input }; }, upscale: {
    validate: async (env, value) => { targets.push(env); return structuredClone(value); }, run: async (env, operation, signal, options) => { targets.push(env); assert.deepEqual(options.executionBinding, binding); calls.push('run'); return operation(); },
    async processClip(value) {
      targets.push(value.environmentId);
      calls.push(value.index); assert.equal(value.input.path, input); assert.deepEqual(value.settings, settings);
      const output = path.join(value.scratch, 'restored-' + value.index + '.mp4');
      await color(output, 'blue', '192x128', 10, .4); return { path: output };
    },
  } }); t.after(() => service.close());
  const before = await fs.readFile(input);
  const record = await service.export('env', { projectId: 'upscale-test', executionEnvironmentId: 'live-engine', executionBinding: binding, clips: [{ promptId: 'tone', fileIndex: 0, trimStart: .2, trimEnd: .6 }, { promptId: 'tone', fileIndex: 0, trimStart: .6, trimEnd: 1 }], upscale: settings, onProgress: async value => progress.push(value) });
  assert.deepEqual(calls, ['run', 0, 1]); assert.equal(record.width, 192); assert.equal(record.height, 128); assert.equal(record.fps, 10);
  assert.equal(record.hasAudio, true); assert.deepEqual(record.upscale, { ...settings, windowFrames: 9 });
  assert.equal(record.environmentId, 'env'); assert.equal(record.executionEnvironmentId, 'live-engine'); assert.deepEqual(record.executionBinding, binding);
  assert.ok(owners.length >= 2 && owners.every(env => env === 'env')); assert.deepEqual(targets, ['live-engine', 'live-engine', 'live-engine', 'live-engine']);
  const output = await service.open('env', record.id); await output.handle.close();
  const samples = await audioSamples(output.path); assert.ok(soundAt(samples, .15).rms > .02); assert.ok(soundAt(samples, .6).rms > .02);
  // Inspect the published stream directly; the upscale hook supplies blue frames.
  const raw = await capture(ffmpeg, ['-v', 'error', '-i', output.path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
  assert.ok(raw[2] > raw[0] + 100); assert.ok(progress.some(value => value.stage === 'encoding'));
  assert.deepEqual(await fs.readFile(input), before); assert.ok(!(await fs.readdir(directory)).some(name => name.startsWith('work-')));
  await assert.rejects(service.export('env', { projectId: 'test', clips: [{ promptId: 'tone', fileIndex: 0 }], upscale: settings, width: 192 }), status(400));
});
test('AI export rejects imported sources above 60 FPS before processing any clip', async t => {
  const folder = await temporary(t), fast = path.join(folder, '120fps.mp4'), normal = path.join(folder, '24fps.mp4'), directory = path.join(folder, 'media');
  await color(fast, 'red', '96x64', 120, .25); await color(normal, 'blue', '96x64', 24, .25);
  const settings = { engine: 'seedvr2', model: 'seedvr2_7b_fp8_e4m3fn.safetensors', vae: 'seedvr2_ema_vae_fp16.safetensors', scale: 2 };
  let processed = 0;
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile: async () => { throw Error('Imported asset test must not resolve job files.'); },
    resolveAssetFile: async id => ({ path: id === 'fast' ? fast : normal }), upscale: {
      validate: async (_, value) => structuredClone(value), run: async (_, operation) => operation(),
      processClip: async () => { processed++; throw Error('Unsupported FPS must be rejected before any native processing.'); },
    } }); t.after(() => service.close());
  const fastClip = { source: { kind: 'asset', assetId: 'fast' } }, normalClip = { source: { kind: 'asset', assetId: 'normal' } };
  const before = await fs.readFile(fast);
  for (const clips of [[fastClip], [normalClip, fastClip], [fastClip, normalClip]]) {
    await assert.rejects(service.export('env', { projectId: 'high-fps', clips, upscale: settings }), error => error.statusCode === 400 && /up to 60 FPS/.test(error.message));
    assert.equal(processed, 0); assert.deepEqual(await fs.readdir(directory), []);
  }
  assert.deepEqual(await fs.readFile(fast), before);
  const ordinary = await service.export('env', { projectId: 'ordinary', clips: [fastClip] });
  assert.equal(ordinary.fps, 60, 'Ordinary assembly retains its existing explicit normalization behavior.');
  assert.equal(processed, 0);
});
async function pixel(dataUrl, x, y) {
  return [...await sharp(Buffer.from(dataUrl.split(',')[1], 'base64')).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer()];
}
function capture(binary, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }), chunks = []; let errors = '';
    child.stdout.on('data', data => chunks.push(data)); child.stderr.on('data', data => { errors += data; }); child.on('error', reject);
    child.on('close', code => code ? reject(Error(errors)) : resolve(Buffer.concat(chunks)));
  });
}
const streams = async file => JSON.parse((await capture(require('@ffprobe-installer/ffprobe').path, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file])).toString());
const audioSamples = file => capture(ffmpeg, ['-v', 'error', '-nostdin', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1']);
function soundAt(bytes, start, duration = .12) {
  let squares = 0, crossings = 0, previous = 0, count = 0;
  for (let index = Math.round(start * 48000); index < Math.round((start + duration) * 48000); index++) {
    assert.ok(index * 4 + 4 <= bytes.length, 'The exported audio must cover every video segment.');
    const sample = bytes.readFloatLE(index * 4); squares += sample * sample;
    if (previous < 0 && sample >= 0) crossings++; previous = sample; count++;
  }
  return { rms: Math.sqrt(squares / count), frequency: crossings / duration };
}

test('mixed timelines preserve trimmed audio, insert silence and align audio with every video boundary in MP4, WebM and AVI', async t => {
  const folder = await temporary(t), tone = path.join(folder, 'tone.mp4'), silent = path.join(folder, 'silent.mp4'), directory = path.join(folder, 'media');
  await process(['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=c=red:s=96x64:r=10:d=2', '-f', 'lavfi', '-i', 'aevalsrc=0.2*sin(2*PI*if(lt(t\\,1)\\,440\\,880)*t):s=48000:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-threads', '1', '-n', tone]);
  await color(silent, 'blue', '96x64', 10, 1);
  const originals = [await fs.readFile(tone), await fs.readFile(silent)];
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile: async (_, id) => ({ path: id === 'tone' ? tone : silent }) }); t.after(() => service.close());
  assert.equal((await service.probe('env', { promptId: 'tone', fileIndex: 0 })).hasAudio, true);
  const records = [];
  for (const [format, codec] of [['mp4', 'aac'], ['webm', 'opus'], ['avi', 'pcm_s16le']]) {
    const record = await service.export('env', { projectId: 'audio', format, width: 96, height: 64, fps: 10, clips: [
      { promptId: 'tone', fileIndex: 0, trimStart: .7, trimEnd: 1.3 },
      { promptId: 'silent', fileIndex: 0, trimStart: .15, trimEnd: .55 },
      { promptId: 'tone', fileIndex: 0, trimStart: 1.2, trimEnd: 1.7 },
    ] });
    records.push(record); assert.equal(record.hasAudio, true); assert.ok(Math.abs(record.duration - 1.5) < .04, `${format} duration: ${record.duration}`);
    const output = await service.open('env', record.id); await output.handle.close();
    const info = await streams(output.path), audio = info.streams.find(item => item.codec_type === 'audio');
    assert.equal(audio.codec_name, codec); assert.equal(Number(audio.sample_rate), 48000); assert.equal(audio.channels, 2);
    const samples = await audioSamples(output.path); assert.ok(Math.abs(samples.length / 4 / 48000 - 1.5) < .05);
    for (const [at, frequency] of [[.1, 440], [.4, 880], [1.15, 880]]) {
      const result = soundAt(samples, at); assert.ok(result.rms > .04, `${format}: tone missing at ${at}`);
      assert.ok(Math.abs(result.frequency - frequency) < 20, `${format}: incorrect trimmed tone ${result.frequency} at ${at}`);
    }
    assert.ok(soundAt(samples, .73).rms < .003, `${format}: the silent clip must not borrow audio from its neighbors`);
    if (record.previewUrl) { const preview = await service.open('env', record.id, 'preview'); await preview.handle.close(); assert.equal(record.previewHasAudio, true); assert.ok((await streams(preview.path)).streams.some(item => item.codec_type === 'audio')); }
  }
  assert.deepEqual(await fs.readFile(tone), originals[0]); assert.deepEqual(await fs.readFile(silent), originals[1]);
  await service.close(); const restored = await createComfyVideoProjectMedia({ directory, resolveJobFile: async () => ({ path: tone }) }); t.after(() => restored.close());
  for (const record of records) assert.equal((await restored.get('env', record.id)).hasAudio, true);
  assert.ok((await fs.readdir(directory)).every(name => !name.startsWith('work-')));
});

test('delayed short audio keeps its offset and pads its end instead of shifting or shortening the video', async t => {
  const folder = await temporary(t), input = path.join(folder, 'offset.mp4');
  await process(['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=c=green:s=96x64:r=10:d=1', '-itsoffset', '0.3', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=0.3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-threads', '1', '-n', input]);
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'media'), resolveJobFile: async () => ({ path: input }) }); t.after(() => service.close());
  const result = await service.export('env', { projectId: 'offset', clips: [{ promptId: 'a', fileIndex: 0, trimStart: .1, trimEnd: .9 }] });
  assert.equal(result.hasAudio, true); assert.ok(Math.abs(result.duration - .8) < .01);
  const output = await service.open('env', result.id); await output.handle.close(); const samples = await audioSamples(output.path);
  assert.ok(soundAt(samples, .03, .1).rms < .003); assert.ok(soundAt(samples, .28, .1).rms > .03); assert.ok(soundAt(samples, .62, .1).rms < .003);
  const afterAudio = await service.export('env', { projectId: 'late', clips: [{ promptId: 'a', fileIndex: 0, trimStart: .7, trimEnd: .9 }] });
  const late = await service.open('env', afterAudio.id); await late.handle.close();
  assert.ok(soundAt(await audioSamples(late.path), .02, .1).rms < .003, 'A trim entirely after the audio ends remains silent and exportable.');
});

test('single-scene audio conversion avoids extra video encoding; WebP alone is silent and companion MP4 retains sound', async t => {
  const folder = await temporary(t), input = path.join(folder, 'source.mp4'), commands = [];
  await process(['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc=size=96x64:rate=12:duration=1', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-threads', '1', '-n', input]);
  const original = await fs.readFile(input);
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'media'), resolveJobFile: async () => ({ path: input }), spawnProcess(binary, args, options) { commands.push(args); return spawn(binary, args, options); } }); t.after(() => service.close());
  for (const format of ['webm', 'avi', 'webp']) {
    commands.length = 0; const result = await service.export('env', { projectId: 'delivery', format, clips: [{ promptId: 'source', fileIndex: 0 }] });
    assert.equal(result.hasAudio, format !== 'webp'); assert.equal(commands.filter(args => args.includes('-c:v')).length, 1);
    assert.ok(commands.every(args => !args.includes('libx264') && !args.includes('concat')));
    const output = await service.open('env', result.id); await output.handle.close();
    if (format !== 'webp') assert.ok(soundAt(await audioSamples(output.path), .2).rms > .03);
    else { const info = await sharp(await fs.readFile(output.path), { animated: true }).metadata(); assert.equal(info.pages, 12); assert.equal(result.mimeType, 'image/webp'); }
    if (result.previewUrl) { assert.equal(result.previewHasAudio, true); const preview = await service.open('env', result.id, 'preview'); assert.deepEqual(await preview.handle.readFile(), original); await preview.handle.close(); }
    assert.deepEqual(await fs.readFile(input), original);
  }
});

test('unchanged native MP4 export preserves encoded video and audio packets with explicit UI settings and removes source metadata', async t => {
  const folder = await temporary(t), input = path.join(folder, 'source.mp4'), commands = [], directory = path.join(folder, 'media');
  await process(['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc2=size=96x64:rate=12:duration=1', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', '-metadata', 'comment=original generation workflow', '-threads', '1', '-n', input]);
  const original = await fs.readFile(input), generation = { width: 96, height: 64, frames: 12, fps: 12 };
  const resolveJobFile = async () => ({ path: input, generation });
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile, spawnProcess(binary, args, options) { commands.push(args); return spawn(binary, args, options); } }); t.after(() => service.close());
  const packets = async file => JSON.parse((await capture(require('@ffprobe-installer/ffprobe').path, ['-v', 'error', '-show_packets', '-show_data_hash', 'sha256', '-show_entries', 'packet=stream_index,data_hash', '-of', 'json', file])).toString()).packets;
  for (const explicit of [false, true]) {
    commands.length = 0;
    const record = await service.export('env', { projectId: 'native', format: 'mp4', ...(explicit ? { width: 96, height: 64, fps: 12 } : {}), clips: [{ promptId: 'native', fileIndex: 0 }] });
    const output = await service.open('env', record.id); await output.handle.close();
    assert.deepEqual(await packets(output.path), await packets(input), 'Remuxing must keep every encoded video/audio packet.');
    assert.equal(commands.filter(args => args.includes('libx264') || args.includes('aac')).length, 0);
    assert.equal(commands.filter(args => args.includes('-c:v')).length, 1);
    assert.equal((await streams(output.path)).format.tags?.comment, undefined);
    assert.equal(record.duration, 1); assert.equal(record.fps, 12); assert.equal(record.hasAudio, true);
    assert.deepEqual(record.clips, [{ promptId: 'native', fileIndex: 0, trimStart: 0, trimEnd: 1 }]);
    await assert.rejects(service.export('env', { projectId: 'native', exportId: record.id, clips: [{ promptId: 'native', fileIndex: 0 }] }), status(409));
  }
  assert.deepEqual(await fs.readFile(input), original); assert.ok((await fs.readdir(directory)).every(name => !name.startsWith('work-')));
  await service.close(); const restored = await createComfyVideoProjectMedia({ directory, resolveJobFile }); t.after(() => restored.close());
  assert.ok((await Promise.all((await fs.readdir(directory)).filter(name => name.endsWith('.json')).map(async name => (await restored.get('env', name.slice(0, -5))).hasAudio))).every(Boolean));
});

test('edits, imports and unverified native frame counts retain normal video export processing', async t => {
  const folder = await temporary(t), input = path.join(folder, 'source.mp4'), commands = [];
  await color(input, 'red', '96x64', 12, 1);
  let generation = { width: 96, height: 64, frames: 12, fps: 12 };
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'media'), resolveJobFile: async () => ({ path: input, generation }),
    resolveAssetFile: async () => ({ path: input, generation }), spawnProcess(binary, args, options) { commands.push(args); return spawn(binary, args, options); } }); t.after(() => service.close());
  for (const settings of [
    { clips: [{ promptId: 'native', fileIndex: 0, trimStart: .25, trimEnd: .75 }] },
    { width: 128, clips: [{ promptId: 'native', fileIndex: 0 }] },
    { fps: 24, clips: [{ promptId: 'native', fileIndex: 0 }] },
    { clips: [{ source: { kind: 'asset', assetId: 'imported' } }] },
  ]) {
    commands.length = 0; const record = await service.export('env', { projectId: 'edits', ...settings });
    assert.ok(commands.some(args => args.includes('libx264')));
    assert.equal(record.width, settings.width || 96); assert.equal(record.fps, settings.fps || 12);
    assert.ok(Math.abs(record.duration - (settings.clips[0].trimStart ? .5 : 1)) < .001);
  }
  for (const info of [undefined, { ...generation, frames: 13 }]) {
    generation = info; commands.length = 0;
    await service.export('env', { projectId: 'unknown', clips: [{ promptId: 'native', fileIndex: 0 }] });
    assert.ok(commands.some(args => args.includes('libx264')));
  }
});

test('native MP4 stream copy still normalizes delayed and short audio without changing its offset', async t => {
  const folder = await temporary(t), input = path.join(folder, 'offset.mp4'), commands = [];
  await process(['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=c=green:s=96x64:r=10:d=1', '-itsoffset', '0.3', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=24000:duration=0.3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-threads', '1', '-n', input]);
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'media'), resolveJobFile: async () => ({ path: input, generation: { width: 96, height: 64, fps: 10, frames: 10 } }),
    spawnProcess(binary, args, options) { commands.push(args); return spawn(binary, args, options); } }); t.after(() => service.close());
  const record = await service.export('env', { projectId: 'offset', clips: [{ promptId: 'native', fileIndex: 0 }] });
  const output = await service.open('env', record.id); await output.handle.close();
  assert.ok(commands.every(args => !args.includes('libx264'))); assert.equal(record.duration, 1);
  const info = await streams(output.path), audio = info.streams.find(item => item.codec_type === 'audio');
  assert.equal(Number(audio.sample_rate), 48000); assert.equal(audio.channels, 2);
  const samples = await audioSamples(output.path);
  assert.ok(soundAt(samples, .04, .1).rms < .003); assert.ok(soundAt(samples, .4, .1).rms > .03); assert.ok(soundAt(samples, .8, .1).rms < .003);
});

test('real timeline export trims, contains mixed aspect ratios, fixes FPS and survives a restart', async t => {
  const folder = await temporary(t), directory = path.join(folder, 'media');
  const red = path.join(folder, 'red.mp4'), blue = path.join(folder, 'blue.mp4');
  await color(red, 'red', '160x90', 10, 2); await color(blue, 'blue', '80x120', 15, 1);
  const files = { red, blue }; let exported;
  const resolveJobFile = async (environmentId, promptId, fileIndex) => {
    assert.equal(environmentId, 'env'); assert.equal(fileIndex, 0);
    if (promptId === 'export') return { path: exported.path };
    return { path: files[promptId], filename: `${promptId}.mp4`, mimeType: 'video/mp4' };
  };
  const commands = []; let processes = 0, peakProcesses = 0;
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile, spawnProcess: (binary, args, options) => {
    commands.push({ binary, args, options }); peakProcesses = Math.max(peakProcesses, ++processes);
    const child = spawn(binary, args, options); child.once('close', () => { processes--; }); return child;
  } }); t.after(() => service.close());
  const metadata = await service.probe('env', { promptId: 'red', fileIndex: 0 });
  assert.deepEqual({ width: metadata.width, height: metadata.height, fps: metadata.fps }, { width: 160, height: 90, fps: 10 });
  const end = await service.frame('env', { promptId: 'red', fileIndex: 0 });
  assert.match(end.dataUrl, /^data:image\/png;base64,/); assert.equal(end.width, 160); assert.equal(end.height, 90); assert.ok(end.time < metadata.duration);
  const record = await service.export('env', { projectId: 'project-one', name: 'Two scenes', clips: [
    { sceneId: 'one', promptId: 'red', fileIndex: 0, trimStart: 0.5, trimEnd: 1.5 },
    { sceneId: 'two', promptId: 'blue', fileIndex: 0, trimStart: 0.2, trimEnd: 0.7 },
  ], width: 160, height: 120, fps: 12 });
  assert.equal(record.status, 'complete'); assert.equal(record.fps, 12); assert.equal(record.width, 160); assert.equal(record.height, 120);
  assert.equal(record.hasAudio, false, 'An entirely silent timeline does not gain an unnecessary audio track.');
  assert.ok(Math.abs(record.duration - 1.5) < 1 / 12); assert.equal(record.clips.length, 2);
  assert.match(record.url, new RegExp(`/video/project-exports/${record.id}/file$`));
  exported = await service.open('env', record.id); await exported.handle.close();
  const first = await service.frame('env', { promptId: 'export', fileIndex: 0, time: 0.2 });
  const firstCenter = await pixel(first.dataUrl, 80, 60), top = await pixel(first.dataUrl, 80, 2);
  assert.ok(firstCenter[0] > 200 && firstCenter[1] < 30 && firstCenter[2] < 30, 'First scene must remain red after trimming.');
  assert.ok(top.every(channel => channel < 10), 'Landscape source must be contained with black bars, not stretched.');
  const last = await service.frame('env', { promptId: 'export', fileIndex: 0 });
  const lastCenter = await pixel(last.dataUrl, 80, 60), side = await pixel(last.dataUrl, 2, 60);
  assert.ok(lastCenter[2] > 200 && lastCenter[0] < 30 && lastCenter[1] < 30, 'Sequence must finish with the blue scene.');
  assert.ok(side.every(channel => channel < 10), 'Portrait source must be contained with side bars.');
  assert.equal(peakProcesses, 1, 'Normalize, concat and frame extraction must run sequentially.');
  assert.equal(commands.filter(command => command.args.includes('libx264')).length, 2);
  assert.ok(commands.every(command => command.options.windowsHide && command.options.shell === false));
  assert.ok(commands.every(command => !command.args.some(arg => /cuda|nvenc|hwaccel|qsv|amf/.test(arg))), 'Project assembly must not claim GPU resources.');
  await service.close();
  const restored = await createComfyVideoProjectMedia({ directory, resolveJobFile }); t.after(() => restored.close());
  const response = await restored.handle({ method: 'HEAD', path: record.url });
  assert.equal(response.file.mime, 'video/mp4'); assert.ok(response.file.size > 0); await response.file.handle.close();
  await assert.rejects(restored.open('another-env', record.id), status(404));
  await assert.rejects(restored.export('env', { projectId: 'project-one', exportId: record.id, clips: [{ promptId: 'red', fileIndex: 0 }] }), status(409));
  assert.deepEqual((await fs.readdir(directory)).sort(), [`${record.id}.json`, `${record.id}.mp4`].sort(), 'Temporary encoded clips must be removed after success.');
});

test('project media rejects arbitrary paths, URLs, invalid ownership references and empty clips', async t => {
  const folder = await temporary(t); let calls = 0;
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'media'), resolveJobFile: async () => { calls++; throw new Error('Resolver must not run.'); } }); t.after(() => service.close());
  for (const value of [{ path: 'C:/private.mp4' }, { url: 'https://example.com/a.mp4' }, { promptId: '../private', fileIndex: 0 }, { promptId: 'a', fileIndex: -1 }, { promptId: 'a', fileIndex: 0, path: 'C:/private.mp4' },
    { source: { kind: 'asset', assetId: '../clip' } }, { source: { kind: 'asset', assetId: 'image_one', path: 'C:/private.mp4' } },
    { source: { kind: 'job', promptId: 'a', fileIndex: 0 }, promptId: 'b', fileIndex: 0 }, { source: { kind: 'asset', assetId: 'image_one' }, sourceRevision: '../file' }]) {
    await assert.rejects(service.probe('env', value), status(400));
    await assert.rejects(service.export('env', { projectId: 'p', clips: [value] }), status(400));
  }
  await assert.rejects(service.export('env', { projectId: 'p', clips: [] }), status(400));
  await assert.rejects(service.export('env', { projectId: 'p', clips: [{ promptId: 'a', fileIndex: 0 }], format: '../../file' }), status(400));
  await assert.rejects(service.export('env', { projectId: 'p', clips: [{ promptId: 'a', fileIndex: 0 }], exportId: '../elsewhere' }), status(400));
  await assert.rejects(service.open('env', '../elsewhere'), status(404));
  assert.equal(calls, 0);
});

test('mixed asset/job timeline clips export in instance order, retain independent trims and revision-pinned playback', async t => {
  const folder = await temporary(t), directory = path.join(folder, 'media');
  const red = path.join(folder, 'red.mp4'), blue = path.join(folder, 'blue.mp4');
  await color(red, 'red', '96x64', 10, 1); await color(blue, 'blue', '96x64', 10, 1);
  const originalRed = await fs.readFile(red), originalBlue = await fs.readFile(blue);
  let assetRevision = 'a'.repeat(64), resolveCalls = 0, jobCalls = 0;
  const resolveAssetFile = async assetId => {
    resolveCalls++; assert.equal(assetId, 'image_blue');
    return { path: blue, filename: 'blue.mp4', mimeType: 'video/mp4', revision: assetRevision };
  };
  const resolveJobFile = async (env, promptId, fileIndex) => {
    jobCalls++; if (env !== 'env') throw Object.assign(Error('Foreign result'), { statusCode: 404 });
    assert.equal(fileIndex, 0); return { path: promptId === 'export' ? exportedPath : red, filename: 'red.mp4', mimeType: 'video/mp4' };
  };
  let exportedPath;
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile, resolveAssetFile }); t.after(() => service.close());
  const blueRef = { kind: 'asset', assetId: 'image_blue' }, redRef = { kind: 'job', promptId: 'red', fileIndex: 0 };
  const metadata = await service.probe('env', { source: blueRef });
  assert.equal(metadata.filename, 'blue.mp4'); assert.equal(metadata.mimeType, 'video/mp4'); assert.equal(metadata.revision, assetRevision);
  const playbackUrl = new URL(metadata.url, 'http://localhost');
  assert.match(playbackUrl.pathname, /\/project-sources\/asset\/image_blue\/file$/);
  const preview = await service.handle({ method: 'HEAD', path: playbackUrl.pathname, query: playbackUrl.searchParams });
  assert.equal(preview.file.mime, 'video/mp4'); assert.equal(preview.file.size, originalBlue.length);
  assert.deepEqual(await preview.file.handle.readFile(), originalBlue); await preview.file.handle.close();
  const lastFrame = await service.frame('env', { source: blueRef, sourceRevision: metadata.revision });
  assert.ok((await pixel(lastFrame.dataUrl, 48, 32))[2] > 200);
  const clips = [
    { timelineId: 'first', source: blueRef, sourceRevision: metadata.revision, trimStart: 0, trimEnd: 0.2 },
    { timelineId: 'second', source: redRef, trimStart: 0.2, trimEnd: 0.5 },
    { timelineId: 'repeated-blue', source: blueRef, sourceRevision: metadata.revision, trimStart: 0.5, trimEnd: 0.9 },
  ];
  const record = await service.export('env', { projectId: 'mixed', clips, width: 96, height: 64, fps: 10 });
  assert.ok(Math.abs(record.duration - 0.9) < 0.11, `Expected 0.9 seconds, got ${record.duration}`);
  assert.deepEqual(record.clips.map(clip => clip.timelineId), ['first', 'second', 'repeated-blue']);
  assert.deepEqual(record.clips.map(clip => [clip.trimStart, clip.trimEnd]), [[0, 0.2], [0.2, 0.5], [0.5, 0.9]]);
  assert.deepEqual(record.clips[0].source, blueRef); assert.deepEqual(record.clips[1].source, redRef);
  const opened = await service.open('env', record.id); exportedPath = opened.path; await opened.handle.close();
  for (const [time, channel] of [[0.05, 2], [0.3, 0], [0.8, 2]]) {
    const frame = await service.frame('env', { promptId: 'export', fileIndex: 0, time });
    assert.ok((await pixel(frame.dataUrl, 48, 32))[channel] > 180, `Expected timeline color channel ${channel} at ${time}`);
  }
  assert.deepEqual(await fs.readFile(red), originalRed); assert.deepEqual(await fs.readFile(blue), originalBlue);
  await assert.rejects(service.openSource('foreign-env', { source: redRef }), status(404));
  assetRevision = 'b'.repeat(64);
  await assert.rejects(service.handle({ method: 'GET', path: playbackUrl.pathname, query: playbackUrl.searchParams }), status(409));
  await assert.rejects(service.export('env', { projectId: 'stale', clips: [clips[0]] }), status(409));
  assert.equal((await fs.readdir(directory)).some(name => name.startsWith('work-')), false);
  await service.close();
  const restored = await createComfyVideoProjectMedia({ directory, resolveJobFile, resolveAssetFile }); t.after(() => restored.close());
  const preserved = await restored.get('env', record.id);
  assert.deepEqual(preserved.clips, record.clips);
  preserved.clips[0].source.assetId = 'changed-in-caller';
  assert.equal((await restored.get('env', record.id)).clips[0].source.assetId, 'image_blue');
  assert.ok(resolveCalls > 0 && jobCalls > 0);
});

test('unavailable Gallery callback and asset disappearance are reported without publishing outputs', async t => {
  const folder = await temporary(t), directory = path.join(folder, 'media');
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile: async () => { throw Error('Unexpected job lookup'); } }); t.after(() => service.close());
  await assert.rejects(service.probe('env', { source: { kind: 'asset', assetId: 'image_one' } }), status(503));
  const missing = await createComfyVideoProjectMedia({ directory: path.join(folder, 'missing'), resolveJobFile: async () => {}, resolveAssetFile: async () => ({ path: path.join(folder, 'missing.mp4') }) }); t.after(() => missing.close());
  await assert.rejects(missing.export('env', { projectId: 'p', clips: [{ source: { kind: 'asset', assetId: 'image_one' } }] }), status(409));
  assert.deepEqual(await fs.readdir(path.join(folder, 'missing')), []);
});

test('real WebM, AVI and animated WebP exports retain trim order and expose usable previews after restart', async t => {
  const folder = await temporary(t), directory = path.join(folder, 'media');
  const red = path.join(folder, 'red.mp4'), blue = path.join(folder, 'blue.mp4');
  await color(red, 'red', '96x64', 12, 1); await color(blue, 'blue', '64x96', 12, 1);
  const paths = { red, blue };
  const resolveJobFile = async (environmentId, promptId) => ({ path: paths[promptId] });
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile }); t.after(() => service.close());
  const results = [];
  for (const [format, mime] of [['webm', 'video/webm'], ['avi', 'video/x-msvideo'], ['webp', 'image/webp']]) {
    const record = await service.export('env', { projectId: 'project', name: 'Sequence', format, width: 96, height: 96, fps: 12, clips: [
      { promptId: 'red', fileIndex: 0, trimStart: 0.25, trimEnd: 0.75 },
      { promptId: 'blue', fileIndex: 0, trimStart: 0.25, trimEnd: 0.75 },
    ] });
    results.push(record); assert.equal(record.format, format); assert.equal(record.mimeType, mime); assert.equal(record.filename, `Sequence.${format}`);
    assert.ok(Math.abs(record.duration - 1) < 0.09, `${format} export must preserve the one-second trimmed sequence.`);
    const original = await service.handle({ method: 'GET', path: record.url }); assert.equal(original.file.mime, mime);
    const bytes = await original.file.handle.readFile(); await original.file.handle.close();
    if (format === 'webp') {
      assert.equal(bytes.toString('ascii', 0, 4), 'RIFF'); assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
      const info = await sharp(bytes, { animated: true }).metadata(); assert.ok(info.pages >= 2, 'The download must be an actual animation, not its first frame.');
      assert.equal(info.width, 96); assert.equal(info.pageHeight, 96); assert.equal(info.loop, 0);
      const first = await sharp(bytes, { page: 0 }).extract({ left: 48, top: 48, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
      const last = await sharp(bytes, { page: info.pages - 1 }).extract({ left: 48, top: 48, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
      assert.ok(first[0] > 180 && last[2] > 180, 'Animated WebP must retain the red-then-blue scene order.');
      assert.equal(record.animationFrames, info.pages);
    } else {
      if (format === 'avi') assert.equal(bytes.toString('ascii', 8, 12), 'AVI ');
      else assert.equal(bytes.subarray(0, 4).toString('hex'), '1a45dfa3');
      paths[format] = original.file.path;
      const metadata = await service.probe('env', { promptId: format, fileIndex: 0 }); assert.equal(metadata.width, 96); assert.equal(metadata.height, 96); assert.equal(metadata.fps, 12);
      const first = await service.frame('env', { promptId: format, fileIndex: 0, time: 0.1 }), last = await service.frame('env', { promptId: format, fileIndex: 0 });
      assert.ok((await pixel(first.dataUrl, 48, 48))[0] > 180 && (await pixel(last.dataUrl, 48, 48))[2] > 180);
    }
    if (format === 'avi' || format === 'webp') {
      assert.match(record.previewUrl, /\/preview$/); const preview = await service.handle({ method: 'HEAD', path: record.previewUrl });
      assert.equal(preview.file.mime, 'video/mp4'); assert.ok(preview.file.size > 0); await preview.file.handle.close();
      await assert.rejects(service.open('another-env', record.id, 'preview'), status(404));
    } else assert.equal(record.previewUrl, undefined);
  }
  await service.close(); const reopened = await createComfyVideoProjectMedia({ directory, resolveJobFile }); t.after(() => reopened.close());
  for (const record of results) {
    const original = await reopened.open('env', record.id); assert.equal(original.mime, record.mimeType); await original.handle.close();
    if (record.previewUrl) { const preview = await reopened.open('env', record.id, 'preview'); assert.equal(preview.mime, 'video/mp4'); await preview.handle.close(); }
  }
  assert.ok((await fs.readdir(directory)).every(name => !name.startsWith('work-') && !name.endsWith('.tmp')));
});

test('animated WebP rejects excessive duration, frames and memory instead of silently reducing output settings', () => {
  const reasonable = { width: 640, height: 384, fps: 24, durations: [2, 2] };
  assert.doesNotThrow(() => validateAnimatedWebpExport(reasonable));
  assert.throws(() => validateAnimatedWebpExport({ ...reasonable, durations: [21] }), status(413));
  assert.throws(() => validateAnimatedWebpExport({ ...reasonable, fps: 60, durations: [12] }), status(413));
  assert.throws(() => validateAnimatedWebpExport({ ...reasonable, width: 4096 }), status(413));
  assert.throws(() => validateAnimatedWebpExport({ ...reasonable, width: 1920, height: 1080, durations: [5] }), error => error.statusCode === 413 && /memory budget/.test(error.message));
  assert.deepEqual(reasonable, { width: 640, height: 384, fps: 24, durations: [2, 2] });
});

test('single full-scene format delivery encodes once directly and preserves original frames and MP4 preview bytes', async t => {
  const folder = await temporary(t), input = path.join(folder, 'source.mp4');
  await process(['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc=size=96x64:rate=12:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '1', '-n', input]);
  const originalBytes = await fs.readFile(input), commands = [];
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'media'), resolveJobFile: async () => ({ path: input, filename: 'source.mp4', mimeType: 'video/mp4' }),
    spawnProcess(binary, args, options) { commands.push(args); return spawn(binary, args, options); } }); t.after(() => service.close());
  const countFrames = file => new Promise((resolve, reject) => {
    const child = spawn(require('@ffprobe-installer/ffprobe').path, ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'json', file], { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', errors = ''; child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { errors += data; }); child.on('error', reject);
    child.on('close', code => code ? reject(Error(errors)) : resolve(Number(JSON.parse(output).streams[0].nb_read_frames)));
  });
  for (const format of ['webm', 'avi', 'webp']) {
    commands.length = 0;
    const result = await service.export('env', { projectId: 'delivery', format, clips: [{ promptId: 'source', fileIndex: 0 }] });
    assert.equal(result.width, 96); assert.equal(result.height, 64); assert.equal(result.fps, 12); assert.ok(Math.abs(result.duration - 1) < 0.01);
    assert.equal(commands.filter(args => args.includes('-c:v')).length, 1, `${format} delivery must use only its final encoder.`);
    assert.ok(commands.every(args => !args.includes('libx264') && !args.includes('concat')), 'An unchanged single scene must bypass H.264 normalization and concat.');
    const converted = await service.open('env', result.id); await converted.handle.close();
    if (format === 'webp') {
      const info = await sharp(await fs.readFile(converted.path), { animated: true }).metadata(); assert.equal(info.pages, 12);
    } else assert.equal(await countFrames(converted.path), 12);
    if (result.previewUrl) {
      const preview = await service.open('env', result.id, 'preview');
      assert.deepEqual(await preview.handle.readFile(), originalBytes, 'The companion preview must keep the original MP4 bytes.'); await preview.handle.close();
    }
    assert.deepEqual(await fs.readFile(input), originalBytes, 'Direct conversion never changes or removes its original.');
  }
  commands.length = 0;
  const trimmed = await service.export('env', { projectId: 'trimmed', format: 'webm', clips: [{ promptId: 'source', fileIndex: 0, trimStart: 0.25, trimEnd: 0.75 }] });
  assert.ok(commands.some(args => args.includes('libx264')), 'A trimmed scene still takes the normalization path.');
  assert.ok(Math.abs(trimmed.duration - 0.5) < 0.01); const output = await service.open('env', trimmed.id); await output.handle.close(); assert.equal(await countFrames(output.path), 6);
});

test('failed trims leave no export or scratch files and preserve the source video', async t => {
  const folder = await temporary(t), input = path.join(folder, 'red.mp4'), directory = path.join(folder, 'media');
  await color(input, 'red', '80x80', 10, 1); const before = await fs.readFile(input);
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile: async () => ({ path: input }) }); t.after(() => service.close());
  for (const range of [{ trimStart: -1 }, { trimStart: 0.8, trimEnd: 0.2 }, { trimEnd: 20 }, { trimEnd: Infinity }]) {
    await assert.rejects(service.export('env', { projectId: 'p', clips: [{ promptId: 'a', fileIndex: 0, ...range }] }), status(400));
  }
  assert.deepEqual(await fs.readdir(directory), []); assert.deepEqual(await fs.readFile(input), before);
});

test('close kills an active decoder, rejects queued work and cleans only owned scratch files', async t => {
  const folder = await temporary(t), input = path.join(folder, 'input.mp4'), directory = path.join(folder, 'media');
  await fs.writeFile(input, 'private cached fixture'); const calls = []; let entered;
  const ready = new Promise(resolve => { entered = resolve; });
  const spawnProcess = (binary, args, options) => {
    const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.kill = signal => { calls.push(signal); queueMicrotask(() => child.emit('close', 1)); return true; };
    assert.equal(options.windowsHide, true); assert.equal(options.shell, false); assert.ok(args.includes('-protocol_whitelist'));
    entered(); return child;
  };
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile: async () => ({ path: input }), spawnProcess });
  const outside = path.join(folder, 'keep.txt'); await fs.writeFile(outside, 'keep');
  const active = service.export('env', { projectId: 'p', clips: [{ promptId: 'a', fileIndex: 0 }] });
  const activeCheck = assert.rejects(active, status(503)); await ready;
  const queued = service.frame('env', { promptId: 'a', fileIndex: 0 }); const queuedCheck = assert.rejects(queued, status(503));
  await service.close(); await Promise.all([activeCheck, queuedCheck]);
  assert.deepEqual(calls, ['SIGKILL']); assert.deepEqual(await fs.readdir(directory), []); assert.equal(await fs.readFile(outside, 'utf8'), 'keep');
  await assert.rejects(service.probe('env', { promptId: 'a', fileIndex: 0 }), status(503));
});

test('abort signals cancel queued requests without canceling unrelated work', async t => {
  const folder = await temporary(t), input = path.join(folder, 'input.mp4'); await fs.writeFile(input, 'fixture');
  let entered, killed = 0; const ready = new Promise(resolve => { entered = resolve; });
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'media'), resolveJobFile: async () => ({ path: input }), spawnProcess: () => {
    const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.kill = () => { killed++; queueMicrotask(() => child.emit('close', 1)); }; entered(); return child;
  } });
  const running = service.probe('env', { promptId: 'a', fileIndex: 0 }); const runningCheck = assert.rejects(running, status(503)); await ready;
  const controller = new AbortController();
  const waiting = service.frame('env', { promptId: 'a', fileIndex: 0, signal: controller.signal });
  const waitingCheck = assert.rejects(waiting, status(499)); controller.abort(); await waitingCheck; assert.equal(killed, 0);
  await service.close(); await runningCheck; assert.equal(killed, 1);
});

test('an active export abort kills its process and removes its private temporary clips', async t => {
  const folder = await temporary(t), input = path.join(folder, 'input.mp4'), directory = path.join(folder, 'media'); await fs.writeFile(input, 'fixture');
  let entered, killed = 0; const ready = new Promise(resolve => { entered = resolve; });
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile: async () => ({ path: input }), spawnProcess: () => {
    const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.kill = () => { killed++; queueMicrotask(() => child.emit('close', 1)); }; entered(); return child;
  } }); t.after(() => service.close());
  const controller = new AbortController();
  const work = service.export('env', { projectId: 'p', clips: [{ promptId: 'a', fileIndex: 0 }], signal: controller.signal });
  const rejected = assert.rejects(work, status(499)); await ready; controller.abort(); await rejected;
  assert.equal(killed, 1); assert.deepEqual(await fs.readdir(directory), []); assert.equal(await fs.readFile(input, 'utf8'), 'fixture');
});

test('incomplete or foreign metadata never exposes arbitrary files', async t => {
  const folder = await temporary(t), directory = path.join(folder, 'media'); await fs.mkdir(directory);
  const id = randomUUID(); await fs.writeFile(path.join(directory, `${id}.json`), JSON.stringify({ version: 1, id, environmentId: 'env', status: 'complete', clips: [{ path: '../private.mp4' }] }));
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile: async () => { throw Error('unused'); } }); t.after(() => service.close());
  await assert.rejects(service.open('env', id), status(404));
});
