import test from 'node:test';
import assert from 'node:assert/strict';
import {
  videoProjectPayload, videoProjectFingerprint, videoAuthoringFingerprint,
  mergeVideoProjectRefresh, recoverVideoProject, recoverVideoAudioTrack,
} from '../src/composer-video-project-state.js';
import { videoAudioTrackPayload } from '../src/composer-video-audio.js';
import { videoAudioTrackPayload as recordAudioPayload } from '../src/composer-video-audio-record.js';

const sourceKey = source => source?.kind === 'asset' ? 'asset:' + source.assetId : 'job:' + source?.promptId;
const clip = (id, revision = 'v1') => ({
  id, name: id, source: { kind: 'asset', assetId: 'asset-' + id },
  sourceInfo: { revision, url: '/server-owned/' + id, duration: 8 }, trimStart: 1, trimEnd: 6,
});
const project = () => ({
  name: 'Saved video', revision: 4, saveKind: 'manual', autoReleaseMemory: true,
  scenes: [{ id: 'scene', name: 'Scene', settings: { recipeId: 'ltx23', prompt: 'Original' }, random: false, candidates: [] }],
  clips: [clip('bin')], timeline: [clip('one')], clipNames: [], hiddenJobIds: [],
  audioTrack: { source: { kind: 'asset', assetId: 'music' }, trimStart: 2, volumeDb: -7, sourceInfo: { revision: 'audio-v1', url: '/private/audio', duration: 60 } },
});

test('video records keep pinned revisions while excluding hydrated file locations', () => {
  const value = project(), payload = videoProjectPayload(value);
  assert.deepEqual(payload.timeline[0].sourceInfo, { revision: 'v1' });
  assert.deepEqual(payload.clips[0].sourceInfo, { revision: 'v1' });
  assert.deepEqual(payload.audioTrack.sourceInfo, { revision: 'audio-v1' });
  assert.equal(payload.audioTrack.volumeDb, -7);
  assert.equal(payload.audioTrack.offset, 0);
  assert.equal(payload.audioTrack.trimEnd, null);
  assert.equal(JSON.stringify(payload).includes('/server-owned/'), false);
  assert.equal(JSON.stringify(payload).includes('/private/'), false);
  assert.notEqual(payload.timeline[0].source, value.timeline[0].source);
  assert.equal(videoAudioTrackPayload, recordAudioPayload, 'the existing widget export is the neutral serializer');
});

test('saved-work fingerprints distinguish authored changes from hydration and API key order', () => {
  const value = project(), original = videoProjectFingerprint(value), authored = videoAuthoringFingerprint(value);
  value.scenes[0].settings = { prompt: 'Original', recipeId: 'ltx23' };
  value.timeline[0].sourceInfo.url = '/refreshed/video';
  value.timeline[0].sourceInfo.duration = 10;
  assert.equal(videoProjectFingerprint(value), original);
  value.timeline[0].sourceInfo.revision = 'v2';
  assert.equal(videoProjectFingerprint(value), original, 'video hydration does not become a background edit');
  value.audioTrack.sourceInfo.revision = 'audio-v2';
  assert.notEqual(videoProjectFingerprint(value), original, 'the soundtrack revision stays pinned in the save payload');
  assert.equal(videoAuthoringFingerprint(value), authored, 'hydration alone does not convert a manual save into an authored edit');
  value.timeline[0].trimEnd = 5;
  assert.notEqual(videoAuthoringFingerprint(value), authored);
});

test('runtime refresh keeps local edits and identities while replacing only matching source hydration', () => {
  const local = project(), remote = project(), scenes = local.scenes, timeline = local.timeline;
  local.name = 'Local rename';
  local.scenes[0].settings.prompt = 'Local prompt';
  local.timeline[0].trimStart = 3;
  remote.revision = 8;
  remote.saveKind = 'manual';
  remote.scenes[0].candidates = [{ promptId: 'new-take' }];
  remote.timeline[0].sourceInfo.url = '/latest/same-source';
  remote.clips[0].source.assetId = 'different-asset';
  remote.clips[0].sourceInfo.url = '/wrong-source';
  remote.audioTrack.sourceInfo.revision = 'audio-v2';
  mergeVideoProjectRefresh(local, remote, { sourceKey, authoringChanged: true, preserveRevision: true });
  assert.equal(local.revision, 4);
  assert.equal(local.saveKind, 'auto');
  assert.equal(local.name, 'Local rename');
  assert.equal(local.scenes, scenes);
  assert.equal(local.timeline, timeline);
  assert.equal(local.scenes[0].settings.prompt, 'Local prompt');
  assert.deepEqual(local.scenes[0].candidates, [{ promptId: 'new-take' }]);
  assert.equal(local.timeline[0].trimStart, 3);
  assert.equal(local.timeline[0].sourceInfo.url, '/latest/same-source');
  assert.notEqual(local.clips[0].sourceInfo.url, '/wrong-source');
  assert.equal(local.audioTrack.sourceInfo.revision, 'audio-v1');
});

test('local recovery hydrates matching pinned media without substituting newer revisions', () => {
  const remote = project(), local = project();
  remote.timeline[0].sourceInfo.revision = 'v2';
  remote.timeline[0].sourceInfo.url = '/newer/video';
  local.name = 'Recovered name';
  local.scenes[0].settings.prompt = 'Recovered prompt';
  local.timeline[0].sourceInfo.url = '/pinned/video';
  local.timeline.push({ ...clip('second'), source: { ...remote.clips[0].source }, sourceInfo: { revision: 'v1' } });
  remote.scenes[0].candidates = [{ promptId: 'current-server-take' }];
  const recovered = recoverVideoProject(remote, local, sourceKey);
  assert.equal(recovered.name, 'Recovered name');
  assert.equal(recovered.scenes[0].settings.prompt, 'Recovered prompt');
  assert.deepEqual(recovered.scenes[0].candidates, remote.scenes[0].candidates);
  assert.equal(recovered.timeline[0].sourceInfo.url, '/pinned/video');
  assert.equal(recovered.timeline[1].sourceInfo.url, remote.clips[0].sourceInfo.url);
  assert.equal(remote.name, 'Saved video');
  remote.audioTrack.sourceInfo.revision = 'audio-v2';
  assert.equal(recoverVideoAudioTrack(local.audioTrack, remote.audioTrack).sourceInfo.revision, 'audio-v1');
  assert.equal(recoverVideoAudioTrack(null, remote.audioTrack), null, 'a local soundtrack removal is retained');
});
