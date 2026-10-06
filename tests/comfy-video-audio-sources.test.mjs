import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createVideoAudioSources, VIDEO_AUDIO_UPLOAD_JSON_LIMIT } from '../backend/comfy-video-audio-sources.mjs';

const status = code => error => error.statusCode === code;
const upload = (name = 'soundtrack.wav', bytes = Buffer.from('audio is decoded by the media service')) => ({ name, dataUrl: `data:audio/wav;base64,${bytes.toString('base64')}` });
async function fixture(t) {
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'awiw-video-audio-input-'));
  const directory = path.join(folder, 'private'), owners = [];
  const open = async () => { const owner = await createVideoAudioSources({ directory }); owners.push(owner); return owner; };
  t.after(async () => {
    await Promise.all(owners.map(owner => owner.close()));
    assert.equal(path.dirname(path.resolve(folder)), path.resolve(tmpdir()));
    assert.ok(path.basename(folder).startsWith('awiw-video-audio-input-'));
    await fs.rm(folder, { recursive: true, force: true });
  });
  return { folder, directory, open, owner: await open() };
}

test('external audio is privately copied, environment-bound and restored across owner restarts', async t => {
  const x = await fixture(t), bytes = Buffer.from('unchanged original sound');
  const original = path.join(x.folder, 'original.wav'); await fs.writeFile(original, bytes);
  const saved = await x.owner.put('env_one', upload('  soundtrack.wav  ', bytes));
  assert.deepEqual(Object.keys(saved).sort(), ['filename', 'mimeType', 'revision', 'size', 'source'].sort());
  assert.equal(saved.filename, 'soundtrack.wav'); assert.match(saved.revision, /^[a-f0-9]{64}$/);
  const source = await x.owner.resolve('env_one', saved.source.uploadId);
  assert.equal(path.dirname(source.path), await fs.realpath(x.directory));
  assert.match(path.basename(source.path), /^[a-f0-9-]{36}\.wav$/);
  assert.deepEqual(await fs.readFile(source.path), bytes);
  await source.assertCurrent();
  await assert.rejects(x.owner.resolve('env_two', saved.source.uploadId), status(404));
  await x.owner.close();
  const reopened = await x.open(), restored = await reopened.resolve('env_one', saved.source.uploadId);
  assert.equal(restored.revision, saved.revision); await restored.assertCurrent();
  assert.deepEqual(await fs.readFile(original), bytes);
});

test('path injection, unsupported files and malformed or oversized base64 fail without stored artifacts', async t => {
  const x = await fixture(t);
  for (const body of [upload('../sound.wav'), upload('C:\\sound.wav'), upload('https://site/sound.wav'), upload('song.mp4'),
    { ...upload(), dataUrl: 'data:video/mp4;base64,YQ==' }, { ...upload(), dataUrl: 'data:audio/wav;base64,YQ=' },
    { ...upload(), dataUrl: 'data:audio/wav;base64,YR==' }, { ...upload(), path: 'C:\\secret.wav' }]) {
    await assert.rejects(x.owner.put('env_one', body), status(400));
  }
  await assert.rejects(x.owner.put('env_one', { ...upload(), dataUrl: 'x'.repeat(VIDEO_AUDIO_UPLOAD_JSON_LIMIT + 1) }), status(413));
  await assert.rejects(x.owner.put('../env', upload()), status(400));
  assert.deepEqual(await fs.readdir(x.directory), []);
});

test('changed and removed uploads cannot satisfy the originally selected source', async t => {
  const x = await fixture(t), saved = await x.owner.put('env_one', upload());
  const source = await x.owner.resolve('env_one', saved.source.uploadId);
  await fs.appendFile(source.path, 'changed');
  await assert.rejects(source.assertCurrent(), status(409));
  await assert.rejects(x.owner.resolve('env_one', saved.source.uploadId), status(409));
  await assert.rejects(x.owner.discard('env_one', saved.source.uploadId), status(409));
  await fs.unlink(source.path);
  await assert.rejects(source.assertCurrent(), status(409));
});

test('failed new uploads can be discarded without deleting an external original', async t => {
  const x = await fixture(t), original = path.join(x.folder, 'original.wav');
  await fs.writeFile(original, 'original');
  const saved = await x.owner.put('env_one', upload());
  await assert.rejects(x.owner.discard('env_two', saved.source.uploadId), status(404));
  await x.owner.discard('env_one', saved.source.uploadId);
  await assert.rejects(x.owner.resolve('env_one', saved.source.uploadId), status(404));
  assert.deepEqual(await fs.readdir(x.directory), []);
  assert.equal(await fs.readFile(original, 'utf8'), 'original');
});

test('unfinished metadata and records with unsafe identities are not restored', async t => {
  const x = await fixture(t), saved = await x.owner.put('env_one', upload()); await x.owner.close();
  const metadata = path.join(x.directory, saved.source.uploadId + '.json');
  const damaged = JSON.parse(await fs.readFile(metadata, 'utf8')); delete damaged.extension; delete damaged.mimeType;
  await fs.writeFile(metadata, JSON.stringify(damaged));
  await fs.writeFile(path.join(x.directory, '00000000-0000-0000-0000-000000000000.json'), '{"version":1}');
  await fs.writeFile(path.join(x.directory, '00000000-0000-0000-0000-000000000001.json.tmp'), '{}');
  const reopened = await x.open();
  await assert.rejects(reopened.resolve('env_one', saved.source.uploadId), status(404));
  await assert.rejects(reopened.resolve('env_one', '00000000-0000-0000-0000-000000000000'), status(404));
  await assert.rejects(reopened.resolve('env_one', '../sound.wav'), status(404));
  await reopened.close();
  await assert.rejects(reopened.put('env_one', upload()), status(503));
});

test('browser Ogg and unspecified binary MIME uploads retain the filename audio type', async t => {
  const x = await fixture(t);
  for (const mime of ['application/ogg', 'application/octet-stream', '']) {
    const saved = await x.owner.put('env_one', { name: 'track.ogg', dataUrl: `data:${mime};base64,YQ==` });
    assert.equal(saved.mimeType, 'audio/ogg');
    assert.equal((await x.owner.resolve('env_one', saved.source.uploadId)).mimeType, 'audio/ogg');
  }
});

test('replacing private storage with a junction never exposes the redirected file', async t => {
  const x = await fixture(t), saved = await x.owner.put('env_one', upload());
  const moved = path.join(x.folder, 'moved'); await fs.rename(x.directory, moved);
  try { await fs.symlink(moved, x.directory, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (error.code === 'EPERM') { t.skip('Directory links are unavailable'); return; } throw error; }
  await assert.rejects(x.owner.resolve('env_one', saved.source.uploadId), status(403));
  assert.ok((await fs.readdir(moved)).length > 0);
});
