import test from 'node:test';
import assert from 'node:assert/strict';
import { createMusicVideoSource } from '../backend/music-video-source.mjs';

const assetId = 'image_music_recording', revision = 'a'.repeat(64);
function fixture(patch = {}) {
  const detail = { id: assetId, name: 'A real saved song', file: 'saved.flac', mediaType: 'audio', availability: 'available', duration: 999,
    annotation: { positive: 'An unrelated edited annotation' }, metadata: { music: { settings: { recipeId: 'yue2', style: 'Old cached style', lyrics: 'Old cached lyrics' } } },
    musicGeneration: { environmentId: 'original_environment', promptId: 'original_prompt', settings: { recipeId: 'ace-step-1.5', style: 'Bright acoustic pop, warm piano', lyrics: '[Verse]\n창문을 열고 오늘을 노래해', maxDuration: 120, seed: 52, steps: 8, bpm: 90, language: 'ko' } } };
  const info = { duration: 12.00003, revision, url: `/api/comfy/environments/video_env/video/project-audio-sources/asset/${assetId}/file?revision=${revision}`, filename: 'saved.flac', mimeType: 'audio/flac' };
  const calls = [], gallery = { async detail(id) { calls.push(['detail', id]); return detail; } };
  const probeAudio = async (...args) => { calls.push(['probe', ...args]); return info; };
  return { detail, info, calls, inspect: createMusicVideoSource({ gallery, probeAudio, getEnvironmentId: () => 'video_env', ...patch }) };
}

test('reads actual generation provenance and measured audio duration without using later draft values', async () => {
  const f = fixture(), before = structuredClone(f.detail), value = await f.inspect(assetId);
  assert.equal(value.assetId, assetId); assert.equal(value.name, 'A real saved song'); assert.equal(value.duration, 12.00003);
  assert.equal(value.style, before.musicGeneration.settings.style); assert.equal(value.lyrics, before.musicGeneration.settings.lyrics);
  assert.deepEqual(value.settings, before.musicGeneration.settings); assert.equal(value.settings.recipeId, 'ace-step-1.5');
  assert.equal(value.environmentId, 'original_environment'); assert.equal(value.promptId, 'original_prompt'); assert.equal(value.revision, revision);
  assert.deepEqual(f.calls, [['detail', assetId], ['probe', 'video_env', { source: { kind: 'asset', assetId } }]]);
  value.settings.seed = 9; assert.deepEqual(f.detail, before, 'The returned snapshot cannot mutate the Gallery provenance.');
});

test('falls back to recorded embedded Music settings, never generic asset prompt annotations', async () => {
  const f = fixture(); delete f.detail.musicGeneration;
  const value = await f.inspect(assetId);
  assert.equal(value.lyrics, 'Old cached lyrics'); assert.equal(value.style, 'Old cached style');
  assert.equal(value.environmentId, undefined); assert.equal(value.promptId, undefined);
  delete f.detail.metadata.music;
  const imported = await f.inspect(assetId); assert.equal(imported.style, ''); assert.equal(imported.lyrics, ''); assert.equal(imported.settings, undefined);
});

test('instrumental and imported audio remain usable without inventing lyrics or generation settings', async () => {
  const f = fixture(); f.detail.musicGeneration.settings.lyrics = ''; f.detail.musicGeneration.settings.style = 'Instrumental jazz';
  const value = await f.inspect(assetId); assert.equal(value.lyrics, ''); assert.equal(value.style, 'Instrumental jazz');
});

test('unavailable, unverified and non-audio assets fail before audio probing', async () => {
  for (const patch of [{ availability: 'missing' }, { availability: 'unverified' }, { mediaType: 'video' }, { mediaType: 'image' }, { id: 'another_asset' }]) {
    const f = fixture(); Object.assign(f.detail, patch); await assert.rejects(f.inspect(assetId)); assert.equal(f.calls.filter(row => row[0] === 'probe').length, 0);
  }
  const f = fixture(); await assert.rejects(f.inspect('../../recording.flac'), { statusCode: 400 }); assert.equal(f.calls.length, 0);
});

test('stale embedded metadata cannot pass as the current song lyrics and style', async () => {
  const f = fixture(); delete f.detail.musicGeneration; f.detail.stale = true;
  await assert.rejects(f.inspect(assetId), error => error.statusCode === 409 && /Refresh/.test(error.message));
  assert.equal(f.calls.filter(row => row[0] === 'probe').length, 0);
});

test('measured duration, revision and same-asset local preview are required', async () => {
  for (const patch of [
    { duration: 0 }, { duration: NaN }, { duration: 3601 }, { revision: 'unverified' }, { mimeType: 'video/mp4' },
    { url: 'https://example.com/song.flac' }, { url: '//example.com/song.flac' },
    { url: `/api/comfy/environments/video_env/video/project-audio-sources/asset/another/file?revision=${revision}` },
    { url: `/api/comfy/environments/another/video/project-audio-sources/asset/${assetId}/file?revision=${revision}` },
    { url: `/api/comfy/environments/video_env/video/project-audio-sources/asset/${assetId}/file?revision=${'b'.repeat(64)}` },
  ]) {
    const f = fixture(); Object.assign(f.info, patch); await assert.rejects(f.inspect(assetId), { statusCode: 409 });
  }
});

test('music settings are copied before an asynchronous audio probe permits other draft edits', async () => {
  const f = fixture(); let resolveProbe;
  const inspect = createMusicVideoSource({ gallery: { detail: async () => f.detail }, getEnvironmentId: async () => 'video_env', probeAudio: () => new Promise(resolve => { resolveProbe = resolve; }) });
  const pending = inspect(assetId); while (!resolveProbe) await new Promise(resolve => setImmediate(resolve));
  f.detail.musicGeneration.settings.style = 'Later edited draft'; f.detail.musicGeneration.settings.lyrics = 'Later edited lyrics'; f.detail.musicGeneration.settings.seed = 1000;
  resolveProbe(f.info); const value = await pending;
  assert.equal(value.style, 'Bright acoustic pop, warm piano'); assert.match(value.lyrics, /창문/); assert.equal(value.settings.seed, 52);
});

test('malformed or oversized recorded settings are reported without silently truncating the saved song', async () => {
  for (const patch of [{ lyrics: null }, { style: 'x'.repeat(4001) }, { lyrics: 'x'.repeat(64001) }]) {
    const f = fixture(); Object.assign(f.detail.musicGeneration.settings, patch); await assert.rejects(f.inspect(assetId), { statusCode: 409 });
  }
});

test('the probe environment is resolved at call time and does not require the original generator to be running', async () => {
  const f = fixture(); let environmentId = 'video_env';
  const inspect = createMusicVideoSource({ gallery: { detail: async () => f.detail }, getEnvironmentId: () => environmentId, probeAudio: async (environment, selected) => ({ ...f.info, url: `/api/comfy/environments/${environment}/video/project-audio-sources/asset/${selected.source.assetId}/file?revision=${revision}` }) });
  await inspect(assetId); environmentId = 'different_environment'; const value = await inspect(assetId);
  assert.match(value.url, /different_environment/); assert.equal(value.environmentId, 'original_environment');
});
