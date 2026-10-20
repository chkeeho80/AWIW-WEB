import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createComfyVideoRelaySource } from '../backend/comfy-video-relay-source.mjs';

const revision = 'a'.repeat(64), bytes = Buffer.from('owned, revision-pinned video bytes');
const source = { promptId: 'accepted-take', fileIndex: 1, sourceRevision: revision };
const clone = value => structuredClone(value);
const failure = message => Object.assign(Error(message), { statusCode: 409 });
// Exercise the production QA frame policy without running AI or a video job.
// The helper must resume from QA's actual last visible frame, not its own
// separately copied rounding formula.
const inspectorSource = readFileSync(new URL('../backend/director-take-inspector.mjs', import.meta.url), 'utf8');
const visibleFramesBody = /function visibleFrames\(probe, take\) \{([\s\S]*?)\r?\n\}/u.exec(inspectorSource)?.[1];
assert.ok(visibleFramesBody, 'The displayed QA frame selector must remain available to this regression');
const qaVisibleFrames = new Function('probe', 'take', 'fail', visibleFramesBody);
function fixture(options = {}) {
  const calls = { probes: [], opens: [], uploads: [], environmentIds: [], stats: 0, reads: 0, closes: 0 };
  const stamp = { dev: 1, ino: 2, size: bytes.length, mtimeMs: 100, ctimeMs: 100, isFile: () => true };
  const media = {
    async probe(environmentId, input) {
      calls.probes.push({ environmentId, input });
      if (input.source?.kind === 'path' || input.path || input.url) throw failure('An owned video source is required');
      if (input.sourceRevision && input.sourceRevision !== revision) throw failure('The selected take revision changed');
      await options.onProbe?.(calls.probes.length, input);
      return { fps: 24, duration: 5, revision, ...options.info,
        ...(calls.probes.length > 1 ? options.currentInfo : {}) };
    },
    async openSource(environmentId, input) {
      calls.opens.push({ environmentId, input });
      if (options.openError) throw options.openError;
      return { filename: options.filename || 'accepted.mp4', mimeType: 'video/mp4', handle: {
        async stat() { calls.stats++; return { ...stamp, ...(calls.stats > 1 ? options.afterStat : options.beforeStat) }; },
        async readFile() { calls.reads++; await options.onRead?.(); return options.bytes || bytes; },
        async close() { calls.closes++; },
      } };
    },
  };
  const prepare = createComfyVideoRelaySource({ media, maxBytes: options.maxBytes,
    getEnvironment(id) { calls.environmentIds.push(id); return { id }; },
    async request(environment, path, requestOptions) {
      calls.uploads.push({ environment, path, options: requestOptions });
      await options.onUpload?.(requestOptions);
      const file = requestOptions.formData.get('image');
      return { subfolder: 'awiw_relay_history', type: 'input', name: file.name, ...options.uploaded };
    } });
  return { calls, prepare };
}

test('Relay history uploads only the owned take bytes and preserves their revision, destination and source identity', async () => {
  const f = fixture(), result = await f.prepare('running-engine', 'stored-owner', source, { endSeconds: 4.01 });
  const hash = createHash('sha256').update(bytes).digest('hex');
  assert.deepEqual(result, { video: `awiw_relay_history/accepted_${hash}.mp4`, endFrame: 97, sha256: hash,
    sourceId: 'job:stored-owner:accepted-take:1' });
  assert.equal(f.calls.probes.length, 2); assert.equal(f.calls.opens.length, 1); assert.equal(f.calls.uploads.length, 1);
  assert.ok(f.calls.probes.every(call => call.environmentId === 'stored-owner' && call.input.sourceRevision === revision));
  assert.equal(f.calls.opens[0].environmentId, 'stored-owner'); assert.equal(f.calls.opens[0].input.sourceRevision, revision);
  const upload = f.calls.uploads[0]; assert.deepEqual(upload.environment, { id: 'running-engine' });
  assert.equal(upload.path, 'upload/image'); assert.equal(upload.options.method, 'POST');
  assert.equal(upload.options.formData.get('type'), 'input'); assert.equal(upload.options.formData.get('overwrite'), 'true');
  assert.equal(upload.options.uploadKind, 'relay-video');
  assert.equal(upload.options.formData.get('subfolder'), 'awiw_relay_history');
  assert.deepEqual(Buffer.from(await upload.options.formData.get('image').arrayBuffer()), bytes);
  assert.equal(f.calls.closes, 1);
});

test('Relay history pins the reader-proven revision even when the selected caller source has no revision hint', async () => {
  const f = fixture(), value = { source: { kind: 'job', promptId: 'accepted-take', fileIndex: 0, environmentId: 'media-owner' } };
  const original = clone(value), result = await f.prepare('engine', 'storage', value, { startSeconds: 1, endSeconds: 4 });
  assert.equal(f.calls.opens[0].input.sourceRevision, revision); assert.equal(f.calls.probes[1].input.sourceRevision, revision);
  assert.equal(result.sourceId, 'job:media-owner:accepted-take:0'); assert.equal(result.endFrame, 96);
  assert.deepEqual(value, original, 'Uploading history cannot mutate the selected take or source selector');
});

test('the displayed exclusive end frame follows the exact 24fps interval and floating point boundary tolerance', async t => {
  for (const [endSeconds, expected] of [[4, 96], [4.01, 97], [4 + 1 / 24, 97], [4 - 1e-9, 96],
    [4 + 1e-9, 96], [4 + 1e-6, 97], [10, 240], [10 + 1e-9, 240], [10 + 5e-7, 240]]) await t.test(String(endSeconds), async () => {
    const startSeconds = (expected - 18) / 24, f = fixture({ info: { duration: 10 } });
    const result = await f.prepare('engine', 'owner', source, { startSeconds, endSeconds });
    const displayed = qaVisibleFrames({ fps: 24, duration: 10, width: 32, height: 32, revision }, { trimStart: startSeconds, trimEnd: endSeconds }, failure);
    assert.equal(result.endFrame, expected);
    assert.equal(displayed.last, expected - 1, 'QA must inspect the same final frame Relay carries forward');
    assert.equal(result.endFrame, displayed.last + 1);
    assert.equal(displayed.first, expected - 18, 'The start trim retains its ceil convention');
    assert.equal(displayed.indices.at(-1), result.endFrame - 1);
  });
});

test('a fractional start cannot supply a hidden frame to the 18-frame Relay history', async () => {
  const f = fixture();
  await assert.rejects(f.prepare('engine', 'owner', source, { startSeconds: 4 - 18 / 24 + 1e-6, endSeconds: 4 }), /at least 18 frames/);
  assert.equal(f.calls.opens.length, 0); assert.equal(f.calls.uploads.length, 0);
});

test('invalid or unavailable displayed intervals fail before reading or uploading media', async t => {
  const cases = [
    { name: 'missing endpoint', interval: {} },
    { name: 'negative start', interval: { startSeconds: -1, endSeconds: 4 } },
    { name: 'reversed range', interval: { startSeconds: 4, endSeconds: 3 } },
    { name: 'nonfinite end', interval: { endSeconds: Infinity } },
    { name: 'too little visible history', interval: { startSeconds: 4 - 17 / 24, endSeconds: 4 } },
    { name: 'wrong frame rate', interval: { endSeconds: 4 }, options: { info: { fps: 25 } } },
    { name: 'beyond recorded file', interval: { endSeconds: 5.1 } },
  ];
  for (const item of cases) await t.test(item.name, async () => {
    const f = fixture(item.options); await assert.rejects(f.prepare('engine', 'owner', source, item.interval), { code: 'director_relay_source_invalid' });
    assert.equal(f.calls.opens.length, 0); assert.equal(f.calls.uploads.length, 0);
  });
});

test('invalid caller sources and obsolete source revisions remain subject to the owned media reader', async t => {
  for (const value of [{ source: { kind: 'path', path: 'C:/outside/video.mp4' } }, { path: 'C:/outside/video.mp4' },
    { url: 'https://outside/video.mp4' }, { ...source, sourceRevision: 'b'.repeat(64) }]) await t.test(JSON.stringify(value), async () => {
    const f = fixture(); await assert.rejects(f.prepare('engine', 'owner', value, { endSeconds: 4 }), /owned video source|revision changed/);
    assert.equal(f.calls.opens.length, 0); assert.equal(f.calls.uploads.length, 0);
  });
});

test('Relay history detects handle mutation and truncated reads while always closing the owned file', async t => {
  for (const [name, options] of [
    ['changed size', { afterStat: { size: bytes.length + 1 } }],
    ['changed modification time', { afterStat: { mtimeMs: 101 } }],
    ['changed inode', { afterStat: { ino: 9 } }],
    ['short read', { bytes: bytes.subarray(0, bytes.length - 1) }],
    ['not a file', { beforeStat: { isFile: () => false } }],
    ['empty file', { beforeStat: { size: 0 } }],
    ['upload size limit', { maxBytes: bytes.length - 1 }],
  ]) await t.test(name, async () => {
    const f = fixture(options); await assert.rejects(f.prepare('engine', 'owner', source, { endSeconds: 4 }), { code: 'director_relay_source_invalid' });
    assert.equal(f.calls.closes, 1); assert.equal(f.calls.uploads.length, 0);
  });
});

test('a changed current media revision prevents history upload even after the owned file read completed', async () => {
  const f = fixture({ currentInfo: { revision: 'b'.repeat(64) } });
  await assert.rejects(f.prepare('engine', 'owner', source, { endSeconds: 4 }), /changed before its history/);
  assert.equal(f.calls.closes, 1); assert.equal(f.calls.probes.length, 2); assert.equal(f.calls.uploads.length, 0);
});

test('unsupported file types and failed owned opens cannot become arbitrary Comfy input uploads', async t => {
  for (const options of [{ filename: 'accepted.png' }, { openError: failure('Owned take disappeared') }]) await t.test(JSON.stringify(options), async () => {
    const f = fixture(options); await assert.rejects(f.prepare('engine', 'owner', source, { endSeconds: 4 }));
    assert.equal(f.calls.uploads.length, 0); assert.equal(f.calls.closes, options.openError ? 0 : 1);
  });
});

test('Relay history rejects unsafe or misdirected Comfy upload replies', async t => {
  for (const uploaded of [
    { subfolder: '../awiw_relay_history' }, { type: 'output' }, { name: '../accepted.mp4' },
    { name: 'nested/accepted.mp4' }, { name: 'C:\\accepted.mp4' }, { name: 'accepted.png' },
    { name: 'a'.repeat(129) + '.mp4' },
  ]) await t.test(JSON.stringify(uploaded), async () => {
    const f = fixture({ uploaded }); await assert.rejects(f.prepare('engine', 'owner', source, { endSeconds: 4 }), { statusCode: 502, code: 'director_relay_source_invalid' });
    assert.equal(f.calls.closes, 1);
  });
});

test('cancellation before or during history preparation prevents subsequent work and closes any opened handle', async t => {
  for (const phase of ['before', 'first-probe', 'read', 'second-probe', 'upload']) await t.test(phase, async () => {
    const controller = new AbortController(), reason = Object.assign(Error('Stop the selected production'), { name: 'AbortError' });
    const cancel = () => controller.abort(reason), f = fixture({
      onProbe: count => { if (phase === 'first-probe' && count === 1 || phase === 'second-probe' && count === 2) cancel(); },
      onRead: () => { if (phase === 'read') cancel(); }, onUpload: () => { if (phase === 'upload') cancel(); },
    });
    if (phase === 'before') cancel();
    await assert.rejects(f.prepare('engine', 'owner', source, { endSeconds: 4, signal: controller.signal }), error => error === reason);
    assert.equal(f.calls.closes, ['read', 'second-probe', 'upload'].includes(phase) ? 1 : 0);
    assert.equal(f.calls.uploads.length, phase === 'upload' ? 1 : 0);
    assert.ok(f.calls.probes.every(call => call.input.signal === controller.signal));
  });
});

test('the owned upload receives the production cancellation signal instead of leaving an uninterruptible request', async () => {
  const controller = new AbortController(), f = fixture();
  await f.prepare('engine', 'owner', source, { endSeconds: 4, signal: controller.signal });
  assert.equal(f.calls.uploads[0].options.signal, controller.signal);
});

test('missing, nonfinite or nonpositive measured FPS and duration cannot admit a Relay history interval', async t => {
  for (const info of [{ fps: undefined }, { fps: NaN }, { duration: undefined }, { duration: NaN }, { duration: Infinity }]) await t.test(String(info.fps ?? info.duration), async () => {
    const f = fixture({ info }); await assert.rejects(f.prepare('engine', 'owner', source, { endSeconds: 4 }), { code: 'director_relay_source_invalid' });
    assert.equal(f.calls.opens.length, 0); assert.equal(f.calls.uploads.length, 0);
  });
});
