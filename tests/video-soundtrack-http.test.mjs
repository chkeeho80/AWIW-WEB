import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { createApp } from '../server.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const require = createRequire(import.meta.url), ffmpeg = require('ffmpeg-static'), ffprobe = require('@ffprobe-installer/ffprobe').path;
function execute(binary, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }), chunks = []; let errors = '';
    child.stdout.on('data', data => chunks.push(data)); child.stderr.on('data', data => { errors += data; }); child.on('error', reject);
    child.on('close', code => code ? reject(Error(errors)) : resolve(Buffer.concat(chunks)));
  });
}
async function media(folder) {
  const video = path.join(folder, 'clip.mp4'), audio = path.join(folder, 'soundtrack.wav');
  await execute(ffmpeg, ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=c=blue:s=96x64:r=10:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '1', '-n', video]);
  await execute(ffmpeg, ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000:duration=2', '-c:a', 'pcm_s16le', '-threads', '1', '-n', audio]);
  return { video, audio, audioBytes: await fs.readFile(audio) };
}
async function fixture(t) {
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'awiw-soundtrack-http-')), dataDir = path.join(folder, 'data'), external = [];
  let app, base;
  const start = async () => {
    app = await createApp({ dataDir, civitaiOptions: { fetchImpl: async url => { external.push(String(url)); throw Error('This integration test stays offline.'); } } });
    await listenForFetch(app.server); base = 'http://127.0.0.1:' + app.server.address().port;
  };
  await start();
  t.after(async () => {
    try { await app.close(); }
    finally {
      const target = path.resolve(folder); assert.equal(path.dirname(target), path.resolve(tmpdir())); assert.ok(path.basename(target).startsWith('awiw-soundtrack-http-'));
      await fs.rm(target, { recursive: true, force: true });
    }
    assert.deepEqual(external, [], 'Audio/project operations never contact a provider.');
  });
  async function request(route, { method = 'GET', body, marked = true } = {}) {
    const response = await fetch(base + route, { method, ...(['GET', 'HEAD'].includes(method) ? {} : {
      headers: { 'Content-Type': 'application/json', ...(marked ? { 'X-AWIW-Request': '1' } : {}) }, body: JSON.stringify(body ?? {}),
    }) });
    return { status: response.status, data: await response.json() };
  }
  const env = (await request('/api/comfy/environments', { method: 'POST', body: { name: 'Offline audio fixture', url: 'http://127.0.0.1:9' } })).data;
  const prefix = `/api/comfy/environments/${env.id}/video`;
  const upload = async bytes => request(prefix + '/audio/sources', { method: 'POST', body: { name: '외부 음악.wav', dataUrl: `data:audio/wav;base64,${bytes.toString('base64')}` } });
  const uploadDirectory = path.join(dataDir, 'comfy', 'video-audio-sources');
  return { folder, dataDir, env, prefix, request, upload, uploadDirectory, get app() { return app; }, get base() { return base; },
    async restart() { await app.close(); await start(); },
    async exported(projectId) {
      for (let attempt = 0; attempt < 200; attempt++) {
        const response = await request(prefix + '/projects/' + projectId); assert.equal(response.status, 200);
        if (response.data.exports.length && response.data.exports.every(record => record.status !== 'exporting')) return response.data;
        await pause(25);
      }
      assert.fail('The local soundtrack export did not finish.');
    },
  };
}

test('external audio crosses real HTTP upload/probe/range routes with guarded writes and pinned ownership', async t => {
  const f = await fixture(t), files = await media(f.folder);
  const denied = await f.request(f.prefix + '/audio/sources', { method: 'POST', marked: false,
    body: { name: 'soundtrack.wav', dataUrl: `data:audio/wav;base64,${files.audioBytes.toString('base64')}` } });
  assert.equal(denied.status, 403); assert.deepEqual(await fs.readdir(f.uploadDirectory), []);
  const accepted = await f.upload(files.audioBytes); assert.equal(accepted.status, 201, JSON.stringify(accepted.data));
  const track = accepted.data; assert.equal(track.source.kind, 'upload'); assert.equal(track.duration, 2); assert.equal(track.filename, '외부 음악.wav'); assert.equal(track.mimeType, 'audio/wav'); assert.match(track.revision, /^[a-f0-9]{64}$/);
  const probe = await f.request(f.prefix + '/audio/probe', { method: 'POST', body: { source: track.source, sourceRevision: track.revision } });
  assert.equal(probe.status, 200); assert.equal(probe.data.duration, track.duration); assert.equal(probe.data.revision, track.revision);
  const range = await fetch(f.base + track.url, { headers: { Range: 'bytes=0-43' } }); assert.equal(range.status, 206);
  assert.equal(range.headers.get('content-type'), 'audio/wav'); assert.equal(range.headers.get('content-range'), `bytes 0-43/${files.audioBytes.length}`);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()), files.audioBytes.subarray(0, 44));
  const head = await fetch(f.base + track.url, { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(head.headers.get('content-length'), String(files.audioBytes.length)); assert.equal((await head.arrayBuffer()).byteLength, 0);
  const wrongRevision = new URL(track.url, f.base); wrongRevision.searchParams.set('revision', '0'.repeat(64)); assert.equal((await fetch(wrongRevision)).status, 409);
  assert.equal((await fetch(f.base + track.url.replace(f.env.id, 'missing-environment'))).status, 404);
  const another = (await f.request('/api/comfy/environments', { method: 'POST', body: { name: 'Other environment', url: 'http://127.0.0.1:10' } })).data;
  assert.equal((await fetch(f.base + track.url.replace(f.env.id, another.id))).status, 404, 'An uploaded source belongs to its registered environment.');
  assert.deepEqual(await fs.readFile(files.audio), files.audioBytes);
  assert.deepEqual(f.app.comfy.activityJobs(), [], 'Importing audio does not submit a Comfy job.');
});

test('project soundtrack saves, reloads and exports through HTTP with actual audio, including after server restart', async t => {
  const f = await fixture(t), originals = path.join(f.folder, 'originals'); await fs.mkdir(originals); const files = await media(originals);
  const gallerySource = await f.app.gallery.addSource(originals, { watch: false }); await f.app.gallery.waitForScans();
  const video = f.app.gallery.listImages({ sourceId: gallerySource.id, mediaType: 'video' }).items[0]; assert.ok(video);
  const uploaded = (await f.upload(files.audioBytes)).data;
  const created = await f.request(f.prefix + '/projects', { method: 'POST', body: { name: '실제 사운드트랙',
    timeline: [{ id: 'clip-one', name: 'Clip one', source: { kind: 'asset', assetId: video.id }, trimStart: 0, trimEnd: 1 }],
    audioTrack: { source: uploaded.source, sourceInfo: { revision: uploaded.revision, duration: 999, filename: 'forged.wav' }, trimStart: .5, trimEnd: 1.5, offset: 0, volumeDb: -12, fadeIn: .1, fadeOut: .1, originalVolumeDb: -6 },
  } });
  assert.equal(created.status, 201, JSON.stringify(created.data)); let project = created.data;
  assert.equal(project.audioTrack.sourceInfo.duration, 2); assert.equal(project.audioTrack.sourceInfo.filename, '외부 음악.wav');
  const saved = await f.request(f.prefix + `/projects/${project.id}/save`, { method: 'POST', body: { revision: project.revision, audioTrack: { ...project.audioTrack, volumeDb: -6 } } });
  assert.equal(saved.status, 200); project = saved.data;
  const started = await f.request(f.prefix + `/projects/${project.id}/export`, { method: 'POST', body: { revision: project.revision, format: 'mp4' } });
  assert.equal(started.status, 202, JSON.stringify(started.data)); project = await f.exported(project.id); const record = project.exports.at(-1);
  assert.equal(record.status, 'complete', record.error); assert.equal(record.hasAudio, true); assert.equal(record.duration, 1); assert.equal(record.audioTrack.volumeDb, -6);
  const download = await fetch(f.base + record.url); assert.equal(download.status, 200); assert.equal(download.headers.get('content-type'), 'video/mp4');
  const downloadFile = path.join(f.folder, 'download.mp4'); await fs.writeFile(downloadFile, Buffer.from(await download.arrayBuffer()));
  const decoded = JSON.parse((await execute(ffprobe, ['-v', 'error', '-show_streams', '-of', 'json', downloadFile])).toString());
  assert.equal(decoded.streams.find(stream => stream.codec_type === 'audio').codec_name, 'aac');
  assert.deepEqual(f.app.comfy.activityJobs(), [], 'CPU assembly can run without starting ComfyUI.');
  await f.restart();
  const restored = await f.request(f.prefix + '/projects/' + project.id); assert.equal(restored.status, 200); assert.deepEqual(restored.data.audioTrack, project.audioTrack); assert.equal(restored.data.exports.at(-1).hasAudio, true);
  const replay = await fetch(f.base + uploaded.url, { headers: { Range: 'bytes=0-15' } }); assert.equal(replay.status, 206); await replay.arrayBuffer();
  const restoredVideo = await fetch(f.base + record.url, { headers: { Range: 'bytes=0-31' } }); assert.equal(restoredVideo.status, 206); await restoredVideo.arrayBuffer();
  const cleared = await f.request(f.prefix + `/projects/${project.id}/save`, { method: 'POST', body: { revision: restored.data.revision, audioTrack: null } }); assert.equal(cleared.status, 200); assert.equal(cleared.data.audioTrack, null);
  assert.equal((await fetch(f.base + uploaded.url, { method: 'HEAD' })).status, 200, 'Clearing a project does not erase an existing uploaded source.');
});

test('registered music assets can be probed and attached, while changed or wrong-kind files are rejected', async t => {
  const f = await fixture(t), originals = path.join(f.folder, 'originals'); await fs.mkdir(originals); const files = await media(originals);
  const source = await f.app.gallery.addSource(originals, { watch: false }); await f.app.gallery.waitForScans();
  const audio = f.app.gallery.listImages({ sourceId: source.id, mediaType: 'audio' }).items[0], video = f.app.gallery.listImages({ sourceId: source.id, mediaType: 'video' }).items[0]; assert.ok(audio && video);
  const probe = await f.request(f.prefix + '/audio/probe', { method: 'POST', body: { source: { kind: 'asset', assetId: audio.id } } }); assert.equal(probe.status, 200, JSON.stringify(probe.data));
  assert.equal(probe.data.duration, 2); assert.match(probe.data.url, new RegExp(`project-audio-sources/asset/${audio.id}/file`));
  const audioSource = { kind: 'asset', assetId: audio.id }, project = await f.request(f.prefix + '/projects', { method: 'POST', body: { audioTrack: { source: audioSource, sourceInfo: probe.data } } });
  assert.equal(project.status, 201); assert.deepEqual(project.data.audioTrack.source, audioSource);
  assert.equal((await f.request(f.prefix + '/audio/probe', { method: 'POST', body: { source: { kind: 'asset', assetId: video.id } } })).status, 400);
  assert.equal((await f.request(f.prefix + '/audio/probe', { method: 'POST', body: { source: { kind: 'asset', assetId: audio.id, path: files.audio } } })).status, 400);
  const before = await fs.readFile(files.audio); await fs.appendFile(files.audio, Buffer.from([0]));
  assert.equal((await fetch(f.base + probe.data.url)).status, 409, 'Pinned registered audio never silently plays a changed original.');
  const rejected = await f.request(f.prefix + '/projects', { method: 'POST', body: { audioTrack: { source: audioSource, sourceInfo: probe.data } } }); assert.equal(rejected.status, 409);
  await fs.writeFile(files.audio, before);
});

test('malformed or silent-video uploads fail without leaving private audio files behind', async t => {
  const f = await fixture(t), files = await media(f.folder), route = f.prefix + '/audio/sources';
  const invalid = [
    { name: 'bad.wav', dataUrl: 'data:audio/wav;base64,!!!!' },
    { name: '../bad.wav', dataUrl: `data:audio/wav;base64,${files.audioBytes.toString('base64')}` },
    { name: 'bad.wav', dataUrl: 'data:audio/wav;base64,' + Buffer.from('This is not audio').toString('base64') },
    { name: 'silent.m4a', dataUrl: 'data:audio/mp4;base64,' + (await fs.readFile(files.video)).toString('base64') },
  ];
  for (const body of invalid) {
    const response = await f.request(route, { method: 'POST', body }); assert.ok([400, 422].includes(response.status), JSON.stringify(response));
    assert.deepEqual(await fs.readdir(f.uploadDirectory), [], 'A failed upload must discard both its bytes and metadata.');
  }
  assert.equal((await fetch(f.base + '/api/health')).status, 200);
});

test('audio upload HTTP limit allows files larger than the common JSON cap while enforcing its dedicated limit', async t => {
  const f = await fixture(t), sampleBytes = 18 * 1024 ** 2, bytes = Buffer.alloc(44 + sampleBytes);
  bytes.write('RIFF', 0); bytes.writeUInt32LE(36 + sampleBytes, 4); bytes.write('WAVEfmt ', 8); bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(2, 22); bytes.writeUInt32LE(48000, 24); bytes.writeUInt32LE(192000, 28); bytes.writeUInt16LE(4, 32); bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(sampleBytes, 40);
  const accepted = await f.upload(bytes); assert.equal(accepted.status, 201, JSON.stringify(accepted.data)); assert.ok(Math.abs(accepted.data.duration - sampleBytes / 192000) < .01);
  const head = await fetch(f.base + accepted.data.url, { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(head.headers.get('content-length'), String(bytes.length));
  const before = await fs.readdir(f.uploadDirectory), tooBig = Buffer.alloc(32 * 1024 ** 2 + 1);
  const rejected = await f.upload(tooBig); assert.equal(rejected.status, 413, JSON.stringify(rejected.data)); assert.match(rejected.data.error.message, /32 MiB/);
  assert.deepEqual(await fs.readdir(f.uploadDirectory), before, 'The over-limit payload creates no source record or file.');
});
