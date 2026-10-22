import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { parseAudioMeasurement, measureAudioFile } from '../backend/director-audio-measurement.mjs';

const require = createRequire(import.meta.url), ffmpegPath = require('ffmpeg-static');
const hash = value => createHash('sha256').update(value).digest('hex');
test('signal parser separates full-scale risk from peak counts and preserves unavailable values', () => {
  const value = parseAudioMeasurement('Overall\nPeak level dB: -inf\nRMS level dB: -inf\nPeak count: 48000\nNumber of samples: 48000\nSummary:\nI: -70.0 LUFS\nLRA: 0.0 LU\nPeak: -inf dBFS',
    { start: 2, sampleRate: 48000, sampleStart: 96000, sampleEnd: 144000 });
  assert.equal(value.coverage.complete, true); assert.equal(value.loudness.samplePeakDbfs, null);
  assert.equal(value.clipping.possible, null); assert.equal(value.clipping.clippedSampleCount, null);
  assert.equal(value.loudness.unavailableNonfiniteValues, true);
});
test('technical observations retain real sample coverage and source clock silence intervals', () => {
  const value = parseAudioMeasurement('silence_start: 0.1\nsilence_end: 0.5\nOverall\nPeak level dB: 0.0\nRMS level dB: -12.3\nNumber of samples: 24000\nSummary:\nI: -17.2 LUFS\nLRA: 1.0 LU\nPeak: 0.2 dBFS',
    { start: 2, sampleRate: 48000, sampleStart: 96000, sampleEnd: 144000 });
  assert.equal(value.coverage.complete, false); assert.equal(value.coverage.decodedDuration, 0.5);
  assert.equal(value.clipping.possible, true); assert.deepEqual(value.silence.intervals, [{ start: 2.1, end: 2.5, duration: 0.4 }]);
  assert.equal(value.loudness.integratedLufs, -17.2);
});
test('measurement rejects unbounded ranges and absent real sample metadata before process launch', async () => {
  const base = { path: join(tmpdir(), 'sample.wav'), ffmpegPath, sourceRevision: 'a'.repeat(64), duration: 1000, sampleRate: 48000, channels: 1 };
  for (const change of [{ range: { start: 0, end: 121 } }, { range: { start: 0, end: 1 }, sampleRate: null },
    { range: { start: 0, end: 1 }, path: 'relative.wav' }, { range: { start: 0, end: 1 }, sourceRevision: 'wrong' }])
    await assert.rejects(measureAudioFile({ ...base, ...change }), { statusCode: 400 });
});
test('existing CPU FFmpeg measures exact PCM samples without modifying source or claiming listening', async () => {
  const root = await mkdtemp(join(tmpdir(), 'awiw-signal-'));
  try {
    const path = join(root, 'synthetic.wav'), rate = 48000, samples = rate * 2, pcm = Buffer.alloc(44 + samples * 2);
    pcm.write('RIFF'); pcm.writeUInt32LE(pcm.length - 8, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16);
    pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22); pcm.writeUInt32LE(rate, 24); pcm.writeUInt32LE(rate * 2, 28);
    pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(samples * 2, 40);
    for (let i = rate / 2; i < samples; i++) pcm.writeInt16LE(Math.round(4000 * Math.sin(i / rate * 2 * Math.PI * 440)), 44 + i * 2);
    await writeFile(path, pcm); const revision = hash(pcm);
    const result = await measureAudioFile({ path, ffmpegPath, sourceRevision: revision, duration: 2,
      sampleRate: rate, channels: 1, range: { start: 0, end: 1 } });
    assert.equal(result.kind, 'signal-measurement'); assert.equal(result.coverage.decodedSamples, rate);
    assert.equal(result.coverage.complete, true); assert.equal(result.completed, false); assert.equal(result.reviewStatus, 'not-evaluated');
    assert.equal(result.audioAcceptancePolicy, 'pending-owner-review'); assert.equal(result.sourceRevision, revision);
    assert.equal(result.clipping.possible, false); assert.equal(result.clipping.clippedSampleCount, null);
    assert.ok(result.silence.intervals[0].duration >= 0.49); assert.ok(result.loudness.samplePeakDbfs < -10);
    assert.equal(hash(await readFile(path)), revision); assert.equal(JSON.stringify(result).includes(root), false);
    assert.match(result.observer.sha256, /^[a-f0-9]{64}$/);
    const stopped = new AbortController(); stopped.abort();
    await assert.rejects(measureAudioFile({ path, ffmpegPath, sourceRevision: revision, duration: 2,
      sampleRate: rate, channels: 1, range: { start: 0, end: 1 }, signal: stopped.signal }), { statusCode: 499 });
  } finally { await rm(root, { recursive: true, force: true }); }
});
