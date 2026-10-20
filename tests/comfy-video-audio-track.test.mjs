import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAudioTrack } from '../backend/comfy-video-audio-track.mjs';

const source = { kind: 'asset', assetId: 'audio-one' };
test('audio track defaults retain only opaque sources and editing settings', () => {
  assert.equal(normalizeAudioTrack(undefined), null); assert.equal(normalizeAudioTrack(null), null);
  const input = { source, sourceInfo: { revision: 'a'.repeat(64), duration: 9999, path: 'C:/untrusted.wav' } };
  assert.deepEqual(normalizeAudioTrack(input), { source, trimStart: 0, trimEnd: null, offset: 0, volumeDb: -12, fadeIn: 0, fadeOut: 0, originalVolumeDb: 0 });
  assert.deepEqual(normalizeAudioTrack({ source: { kind: 'upload', uploadId: 'upload-one' } }).source, { kind: 'upload', uploadId: 'upload-one' });
  const result = normalizeAudioTrack(input); result.source.assetId = 'changed'; assert.equal(input.source.assetId, 'audio-one');
});

test('audio track bounds and trusted source duration prevent invalid trims and overlapping fades', () => {
  assert.equal(normalizeAudioTrack({ source, trimStart: 1, trimEnd: 6, offset: 2, fadeIn: 2, fadeOut: 3 }, { duration: 10 }).trimEnd, 6);
  for (const input of [
    { trimStart: -1 }, { trimStart: Infinity }, { trimStart: '0' }, { trimEnd: 0 }, { trimStart: 3, trimEnd: 2 },
    { offset: 3601 }, { offset: NaN }, { fadeIn: -1 }, { fadeOut: Infinity },
    { volumeDb: -61 }, { volumeDb: 1 }, { originalVolumeDb: '0' }, { originalVolumeDb: 1 },
    { trimStart: 10 }, { trimEnd: 11 }, { fadeIn: 6, fadeOut: 5 },
  ]) assert.throws(() => normalizeAudioTrack({ source, ...input }, { duration: 10 }), { statusCode: 400 });
  assert.throws(() => normalizeAudioTrack({ source, trimStart: 3, trimEnd: 5, fadeIn: 2, fadeOut: 1 }), /without overlapping/);
  for (const duration of [0, -1, NaN, Infinity, '10', 3601]) assert.throws(() => normalizeAudioTrack({ source }, { duration }), { statusCode: 400 });
});

test('audio track validation rejects injected paths, alternate source revisions and malformed source pins', () => {
  for (const input of [
    { source: { kind: 'asset', assetId: '../outside' } }, { source: { kind: 'upload', uploadId: '' } },
    { source: { kind: 'job', promptId: 'audio' } }, { source: { ...source, path: 'C:/file.wav' } },
    { source, sourceRevision: 'v1' }, { source, sourceInfo: [] }, { source, sourceInfo: { revision: '' } },
    { source, sourceInfo: { revision: 'v1\nsecret' } }, { source, sourceInfo: { revision: 1 } },
    ...['v1', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64)].map(revision => ({ source, sourceInfo: { revision } })),
  ]) assert.throws(() => normalizeAudioTrack(input), { statusCode: 400 });
});

test('original mute is a strict optional boolean and false keeps the legacy receipt shape',()=>{
  const legacy=normalizeAudioTrack({source});
  assert.deepEqual(normalizeAudioTrack({source,originalMuted:false}),legacy);
  assert.equal(Object.hasOwn(legacy,'originalMuted'),false);
  assert.equal(normalizeAudioTrack({source,originalMuted:true}).originalMuted,true);
  for(const originalMuted of [null,0,1,'false','true',{},[]])assert.throws(()=>normalizeAudioTrack({source,originalMuted}),{statusCode:400});
});
