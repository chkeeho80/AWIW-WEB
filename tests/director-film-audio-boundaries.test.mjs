import test from 'node:test';
import assert from 'node:assert/strict';
import { createDirectorMcpFilmMedia } from '../backend/director-mcp-film-media.mjs';
import { audioCuesMixPlan } from '../backend/comfy-video-audio-cues.mjs';

const revision = 'a'.repeat(64), audioRevision = 'b'.repeat(64);
const cue = changes => ({ cueId: 'music', source: { kind: 'asset', assetId: 'music_asset' }, sourceRevision: audioRevision,
  sourceIn: 0, sourceOut: .43, timelineStart: 0, gainDb: 0, fadeIn: 0, fadeOut: 0, ...changes });
const mix = changes => ({ schemaVersion: 1, original: { muted: true, gainDb: 0 }, cues: [cue(changes)] });
const snapshot = changes => ({ schemaVersion: 1, projectId: 'film', environmentId: 'env', renderPlanFingerprint: 'c'.repeat(64),
  clips: [{ placementId: 'placement', shotId: 'shot', candidateOperationId: 'b1021022-1234-4000-8000-000000000001',
    source: { kind: 'asset', assetId: 'video_asset' }, sourceRevision: revision, sourceIn: 0, sourceOut: .43 }],
  options: { format: 'mp4', fps: 24 }, audioMix: { ...mix(changes), cues: [{ ...cue(changes), role: 'music', provenance: { kind: 'registered-audio' } }] } });
async function fixture(t, sampleRate = 48000) {
  const calls = { assembly: 0, export: 0, prepared: 0 };
  const media = {
    async probe() { return { revision, width: 128, height: 96, fps: 24, duration: 1, hasAudio: false }; },
    async probeAudio() { return { revision: audioRevision, duration: 1, sampleRate, channels: 1 }; },
    async assemblyKey() { calls.assembly++; return 'd'.repeat(64); },
    async export() { calls.export++; throw Error('A preflight-only test must not dispatch an export.'); },
    async frame() {}, async get() {}, async saveFilm() {},
  };
  const adapter = createDirectorMcpFilmMedia({ media }); t.after(() => adapter.close());
  return { adapter, calls };
}

test('frame-rounded Film output refuses a nominally fitting cue before assembly admission or FFmpeg dispatch', async t => {
  const f = await fixture(t), selected = snapshot();
  assert.equal(audioCuesMixPlan(mix(), { audioSources: [{ duration: 1, sampleRate: 48000 }], videoDuration: .43 }).outputSampleCount, 20640);
  await assert.rejects(f.adapter.compileRender(selected), /inside the output sample grid/);
  assert.deepEqual(f.calls, { assembly: 0, export: 0, prepared: 0 });
  assert.equal(selected.audioMix.cues[0].sourceOut, .43, 'Rejected preflight does not shorten or rewrite the original cue.');
});

test('exact output boundaries survive 44.1k and 48k source grids while a measured one-sample overrun is rejected', async t => {
  for (const rate of [44100, 48000]) {
    const f = await fixture(t, rate), selected = snapshot({ sourceOut: 10 / 24 });
    const compiled = await f.adapter.compileRender(selected);
    assert.equal(compiled.measurement.duration, 10 / 24);
    assert.equal(compiled.audioTimeMap[0].sourceSampleEnd, Math.round(10 / 24 * rate));
    assert.equal(compiled.audioTimeMap[0].outputSampleEnd, 20000);
    const outside = snapshot({ sourceOut: (Math.round(10 / 24 * rate) + 1) / rate });
    await assert.rejects(f.adapter.compileRender(outside), /inside the output sample grid/);
    assert.equal(f.calls.assembly, 1); assert.equal(f.calls.export, 0);
  }
});

test('source trim and timeline rounding are checked as sample counts instead of only continuous seconds', () => {
  const duration = .10001, selected = mix({ sourceIn: .00001, sourceOut: .10002 });
  assert.ok(Math.abs(selected.cues[0].sourceOut - selected.cues[0].sourceIn - duration) < Number.EPSILON);
  for (const sampleRate of [44100, 48000]) {
    assert.throws(() => audioCuesMixPlan(selected, { audioSources: [{ duration: 1, sampleRate }], videoDuration: duration }), /inside the output sample grid/);
    const fitting = mix({ sourceIn: .00001, sourceOut: .1 });
    const plan = audioCuesMixPlan(fitting, { audioSources: [{ duration: 1, sampleRate }], videoDuration: duration });
    assert.ok(plan.timeMap[0].outputSampleEnd <= plan.outputSampleCount);
  }
});
