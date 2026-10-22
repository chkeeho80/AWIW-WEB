import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDirectorFilmAudio, validateDirectorFilmAudio, directorMcpFilmAudioObservationSchema } from '../backend/director-mcp-film-audio.mjs';
import { directorFilmCriteria, directorFilmRenderFingerprint, directorFilmReviewProfile } from '../backend/director-mcp-film-policy.mjs';
import { directorFilmEditImpact } from '../backend/director-mcp-film-impact.mjs';
import { directorMcpExecutionDigest as digest } from '../backend/director-mcp-fingerprint.mjs';
const revision = 'a'.repeat(64);
const cue = (extra = {}) => ({ cueId: 'cue', role: 'music', source: { kind: 'asset', assetId: 'audio_asset' }, sourceRevision: revision,
  sourceIn: 1, sourceOut: 3, timelineStart: 0, provenance: { kind: 'registered-audio' }, ...extra });
const mix = (extra = {}) => normalizeDirectorFilmAudio({ schemaVersion: 1, cues: [cue()], ...extra });
const project = () => ({ id: 'film', revision: 1, environmentId: 'env', story: { characters: [{ id: 'cast' }] },
  plan: { shots: [{ id: 'shot', characterIds: ['cast'], dialogue: [{ characterId: 'cast', text: '안녕하세요.' }], sound: {} }] },
  authoring: { requirements: [{ id: 'bell', kind: 'required', text: '종소리', evidence: { modalities: ['audio'] } }],
    film: { editVersion: 1, placements: [], nextActions: [] } } });
const validate = (value, extra = {}) => validateDirectorFilmAudio({ project: project(), audioMix: value, duration: 4,
  probeAudio: async () => ({ sourceRevision: revision, duration: 4, sampleRate: 48000, channels: 2 }), ...extra });

test('audio contract preserves omitted legacy data and canonicalizes only explicit audio controls', () => {
  assert.equal(normalizeDirectorFilmAudio(undefined), undefined);
  assert.deepEqual(mix().original, { muted: false, gainDb: 0 });
  assert.equal(mix().cues[0].gainDb, 0);
  for (const invalid of [cue({ sourceOut: 0 }), cue({ fadeIn: 2, fadeOut: 2 }), cue({ source: { kind: 'asset', assetId: '../file' } }), cue({ gainDb: 50 }),
    cue({ sourceOut: 3601 }), cue({ requirementIds: ['bell', 'bell'] }), cue({ provenance: { kind: 'made-up-owner' } })])
    assert.throws(() => mix({ cues: [invalid] }), error => error.statusCode === 400);
  assert.throws(() => mix({ cues: [cue(), cue()] }));
});

test('registered cues pin actual audio duration and revision; source path and implicit clipping are rejected', async () => {
  assert.deepEqual(await validate(mix()), mix());
  await assert.rejects(validate(mix({ cues: [cue({ timelineStart: 3 })] })), /completely inside/);
  await assert.rejects(validate(mix(), { probeAudio: async () => ({ revision: 'b'.repeat(64), duration: 4 }) }), /changed/);
  await assert.rejects(validate(mix(), { probeAudio: async () => ({ revision, duration: 2 }) }), /trim/);
  await assert.rejects(validate(mix({ cues: [cue({ requirementIds: ['unknown'] })] })), /requirements/);
  await assert.rejects(validate(mix(), { probeAudio: undefined }), error => error.statusCode === 503);
});

test('Voice take attribution pins the saved cast and exact utterance without claiming that its provenance is measured', async () => {
  const value = mix({ cues: [cue({ role: 'dialogue', shotId: 'shot', dialogueIndex: 0, castId: 'cast', provenance: { kind: 'voice-take', workId: 'voice_work', takeId: 'take' } })] });
  const bound = await validate(value);
  assert.match(bound.cues[0].utteranceId, /^utterance_[a-f0-9]{32}$/);
  assert.equal((await validate(bound)).cues[0].utteranceId, bound.cues[0].utteranceId);
  const changed = project(); changed.plan.shots[0].dialogue[0].text = '다른 대사';
  await assert.rejects(validate(bound, { project: changed }), /utterance identity/);
  await assert.rejects(validate(mix({ cues: [cue({ role: 'dialogue' })] })), /exact saved shot/);
});

test('audio changes invalidate current render and delivery fingerprints but preserve legacy silent fingerprints', () => {
  const before = project();
  assert.equal(directorFilmRenderFingerprint(before), digest({ criteria: directorFilmCriteria(before), placements: [] }));
  const after = structuredClone(before); after.authoring.film.audioMix = mix(); after.authoring.film.editVersion++;
  assert.notEqual(directorFilmRenderFingerprint(before), directorFilmRenderFingerprint(after));
  const render = { id: 'render', snapshot: { renderPlanFingerprint: directorFilmRenderFingerprint(before) } };
  const delivery = { id: 'delivery', renderOperationId: 'render', renderPlanFingerprint: directorFilmRenderFingerprint(before), reviewIds: [] };
  const result = directorFilmEditImpact({ before, after, requestId: 'request', reason: 'Bind music', createdAt: 'now', renders: [render], deliveries: [delivery] });
  assert.ok(result.items.some(item => item.kind === 'audio-cue' && item.id === 'cue'));
  assert.ok(result.items.some(item => item.kind === 'render'));
  assert.ok(result.items.some(item => item.kind === 'delivery'));
  assert.equal(result.items.some(item => item.kind === 'placement'), false);
  assert.equal(before.authoring.film.audioMix, undefined);
});

test('cue mixing and observer schema success cannot lower audio or AV completion blockers', () => {
  const value = project(); value.authoring.film.audioMix = mix();
  const profile = directorFilmReviewProfile({ project: value, target: { kind: 'render', operationId: 'render' }, range: { start: 0, end: 4 }, measurement: { hasAudio: true } });
  const policy = profile.items.find(item => item.id === 'audio-acceptance-policy');
  assert.equal(policy.required, true); assert.equal(policy.serverCheck.result, 'unknown');
  assert.ok(profile.items.some(item => item.id === 'requirement:bell' && item.modality === 'audio'));
  assert.ok(profile.items.some(item => item.id === 'audio-overall' && item.modality === 'audio'));
  const observation = { kind: 'signal-measurement', sourceRevision: revision, range: { start: 0, end: 3 }, observer: { tool: 'ffmpeg', version: '6.1.1' },
    coverage: 'complete', timing: { unit: 'seconds', accuracy: 'measured' }, findings: 'Level only; no acting observation.' };
  assert.equal(directorMcpFilmAudioObservationSchema.safeParse(observation).success, true);
  assert.equal(directorMcpFilmAudioObservationSchema.safeParse({ ...observation, perceptionVerified: true }).success, false);
  value.authoring.film.audioMix = mix({ cues: [], original: { muted: true, gainDb: 0 } });
  const emptied = directorFilmReviewProfile({ project: value, target: { kind: 'render', operationId: 'render' }, range: { start: 0, end: 4 }, measurement: { hasAudio: false } });
  assert.equal(emptied.items.find(item => item.id === 'audio-acceptance-policy').serverCheck.result, 'unknown');
  assert.equal(emptied.items.find(item => item.id === 'requirement:bell').modality, 'audio');
});
